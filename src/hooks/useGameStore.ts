import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_BRANCH,
  detectRepoFromLocation,
  isRepoConfigured
} from "../constants/platforms";
import {
  areGamesEqual,
  buildCommitMessage,
  computeDiffs,
  revertSingleDiff
} from "../domain/diff";
import { formatProgressLabel, getCategory } from "../domain/status";
import {
  GitHubApiError,
  commitGamesDocument,
  fetchGamesDocument,
  fetchStaticGames,
  verifyRepoAccess
} from "../services/github";
import {
  clearAllGamesCache,
  clearGamesCache,
  clearSavedRepoConfig,
  clearStoredToken,
  loadSavedRepoConfig,
  loadStoredToken,
  saveRepoConfig,
  saveStoredToken
} from "../services/storage";
import type {
  DiffItem,
  FiniteProgress,
  GameItem,
  GameProgress,
  RepoConfig,
  ToastMessage,
  TokenStorageScope,
  UndoEntry
} from "../types/game";

function areGameListsEqual(
  a: readonly GameItem[],
  b: readonly GameItem[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ga = a[i];
    const gb = b[i];
    if (!ga || !gb || !areGamesEqual(ga, gb)) return false;
  }
  return true;
}

function isSameRepoIdentity(a: RepoConfig, b: RepoConfig): boolean {
  return (
    a.owner.trim().toLowerCase() === b.owner.trim().toLowerCase() &&
    a.repo.trim().toLowerCase() === b.repo.trim().toLowerCase()
  );
}

function isSameRepoConfig(a: RepoConfig, b: RepoConfig): boolean {
  return (
    isSameRepoIdentity(a, b) &&
    (a.branch.trim() || DEFAULT_BRANCH) === (b.branch.trim() || DEFAULT_BRANCH)
  );
}

export function useGameStore() {
  const autoDetectedRepo = useMemo(() => detectRepoFromLocation(), []);
  const initialSavedRepo = useMemo(() => loadSavedRepoConfig(), []);
  const [repoConfig, setRepoConfig] = useState<RepoConfig>(
    () => initialSavedRepo ?? autoDetectedRepo
  );
  const [hasCustomRepo, setHasCustomRepo] = useState<boolean>(() =>
    Boolean(initialSavedRepo)
  );

  const [committedGames, setCommittedGames] = useState<GameItem[]>([]);
  const [games, setGames] = useState<GameItem[]>([]);
  const [sha, setSha] = useState<string | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(() =>
    (import.meta.env.DEV && import.meta.env.MODE !== "test") ||
    Boolean(
      loadStoredToken() &&
        isRepoConfigured(initialSavedRepo ?? autoDetectedRepo)
    )
  );
  const [loading, setLoading] = useState<boolean>(false);

  const [token, setToken] = useState<string | null>(null);
  const [tokenScope, setTokenScope] = useState<TokenStorageScope>("session");
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [committing, setCommitting] = useState<boolean>(false);
  const [pullingRemote, setPullingRemote] = useState<boolean>(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const diffs = useMemo(
    () => computeDiffs(committedGames, games),
    [committedGames, games]
  );

  const prevFiniteProgressRef = useRef<Map<string, FiniteProgress>>(new Map());
  const toastSeqRef = useRef<number>(0);
  const sessionEpochRef = useRef<number>(0);
  const authAbortRef = useRef<AbortController | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const commitSeqRef = useRef<number>(0);
  const notifiedRemoteShaRef = useRef<string | null>(null);

  // Refs for fresh reads inside async / event listeners
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const committedGamesRef = useRef(committedGames);
  committedGamesRef.current = committedGames;
  const diffsRef = useRef(diffs);
  diffsRef.current = diffs;
  const shaRef = useRef(sha);
  shaRef.current = sha;
  const committingRef = useRef(committing);
  committingRef.current = committing;
  const pullingRemoteRef = useRef(pullingRemote);
  pullingRemoteRef.current = pullingRemote;
  const syncingVisibilityRef = useRef(false);
  const isUnlockedRef = useRef(isUnlocked);
  isUnlockedRef.current = isUnlocked;
  const repoConfigRef = useRef(repoConfig);
  repoConfigRef.current = repoConfig;
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;

  const showToast = useCallback(
    (message: string, onUndo?: () => void, durationMs?: number) => {
      toastSeqRef.current += 1;
      setToast({
        id: toastSeqRef.current,
        message,
        onUndo,
        durationMs: durationMs ?? (onUndo ? 5500 : 2600)
      });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  // Strict privacy gate: NEVER fetch or expose game list unless a saved token verifies first
  useEffect(() => {
    const stored = loadStoredToken();
    const initialConfig = repoConfigRef.current;

    if (!stored || !isRepoConfigured(initialConfig)) {
      if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
        // Local Vite dev server preview only when no GitHub session is saved
        // (dead-code-eliminated in production builds)
        const controller = new AbortController();
        const epoch = sessionEpochRef.current;
        let active = true;
        setCheckingAuth(true);
        setLoading(true);
        void fetchStaticGames({ signal: controller.signal })
          .then((doc) => {
            if (!active || sessionEpochRef.current !== epoch) return;
            setCommittedGames(structuredClone(doc.games));
            setGames(structuredClone(doc.games));
            setIsUnlocked(true);
          })
          .catch((err) => {
            if (!active || sessionEpochRef.current !== epoch) return;
            if (err instanceof DOMException && err.name === "AbortError") return;
            setIsUnlocked(true);
            showToast("本地预览数据加载失败，已使用空列表", undefined, 4500);
          })
          .finally(() => {
            if (active && sessionEpochRef.current === epoch) {
              setLoading(false);
              setCheckingAuth(false);
            }
          });
        return () => {
          active = false;
          controller.abort();
        };
      }

      setCheckingAuth(false);
      return;
    }

    const controller = new AbortController();
    const epoch = sessionEpochRef.current;
    let active = true;
    let effectiveConfig: RepoConfig = initialConfig;

    async function resumeSession() {
      setCheckingAuth(true);
      try {
        const verified = await verifyRepoAccess(initialConfig, stored!.token, {
          signal: controller.signal
        });
        if (!active || sessionEpochRef.current !== epoch) return;

        // Adopt repository default_branch when user has not explicitly customized a branch
        const savedCfg = loadSavedRepoConfig();
        const effectiveBranch =
          savedCfg?.branch || verified.defaultBranch || DEFAULT_BRANCH;
        effectiveConfig = {
          owner: initialConfig.owner,
          repo: initialConfig.repo,
          branch: effectiveBranch
        };

        setLoading(true);

        const fetched = await fetchGamesDocument(effectiveConfig, {
          token: stored!.token,
          allowStaticFallback: false,
          signal: controller.signal
        });
        if (!active || sessionEpochRef.current !== epoch) {
          if (!isUnlockedRef.current) {
            clearGamesCache(effectiveConfig);
          }
          return;
        }

        setRepoConfig(effectiveConfig);
        setCommittedGames(structuredClone(fetched.document.games));
        setGames(structuredClone(fetched.document.games));
        setSha(fetched.sha);
        setToken(stored!.token);
        setTokenScope(stored!.scope);
        setIsUnlocked(true);
      } catch (err) {
        if (!active || sessionEpochRef.current !== epoch) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          err instanceof GitHubApiError &&
          (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")
        ) {
          clearStoredToken();
          clearGamesCache(initialConfig);
          clearGamesCache(effectiveConfig);
        }
      } finally {
        if (active) {
          setLoading(false);
          setCheckingAuth(false);
        }
      }
    }

    void resumeSession();
    return () => {
      active = false;
      controller.abort();
    };
  }, [showToast]);

  // Multi-device silent sync on tab focus (only when unlocked)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (!isUnlockedRef.current || !tokenRef.current) return;
      if (
        committingRef.current ||
        pullingRemoteRef.current ||
        syncingVisibilityRef.current
      ) {
        return;
      }
      const cfg = repoConfigRef.current;
      if (!isRepoConfigured(cfg)) return;

      const epoch = sessionEpochRef.current;
      const ctrl = new AbortController();
      syncAbortRef.current?.abort();
      syncAbortRef.current = ctrl;
      syncingVisibilityRef.current = true;
      void (async () => {
        try {
          const remote = await fetchGamesDocument(cfg, {
            token: tokenRef.current,
            allowStaticFallback: false,
            signal: ctrl.signal
          });
          if (
            ctrl.signal.aborted ||
            !isUnlockedRef.current ||
            sessionEpochRef.current !== epoch ||
            committingRef.current ||
            pullingRemoteRef.current ||
            !isSameRepoConfig(repoConfigRef.current, cfg)
          ) {
            if (!isUnlockedRef.current) {
              clearGamesCache(cfg);
            }
            return;
          }
          if (
            remote.source !== "github-api" &&
            remote.source !== "cache-304"
          ) {
            return;
          }

          const shaChanged =
            remote.sha !== null && remote.sha !== shaRef.current;
          const dataChanged = !areGameListsEqual(
            remote.document.games,
            committedGamesRef.current
          );
          if (!shaChanged && !dataChanged) return;

          if (diffsRef.current.length === 0) {
            setCommittedGames(structuredClone(remote.document.games));
            setGames(structuredClone(remote.document.games));
            setSha(remote.sha);
            setUndoStack([]);
            setConflictMessage(null);
            notifiedRemoteShaRef.current = null;
          } else {
            const remoteKey =
              remote.sha ?? `len:${remote.document.games.length}`;
            if (notifiedRemoteShaRef.current !== remoteKey) {
              notifiedRemoteShaRef.current = remoteKey;
              showToast(
                "检测到其他设备有新提交，请留意同步状态",
                undefined,
                4500
              );
            }
          }
        } catch {
          // Silent ignore on background sync errors
        } finally {
          if (syncAbortRef.current === ctrl) {
            syncAbortRef.current = null;
          }
          syncingVisibilityRef.current = false;
        }
      })();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      syncAbortRef.current?.abort();
      syncAbortRef.current = null;
    };
  }, [showToast]);

  // Warn before closing tab with uncommitted changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isUnlockedRef.current && diffsRef.current.length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  const unlockWithToken = useCallback(
    async (
      rawToken: string,
      scope: TokenStorageScope,
      inputConfig: RepoConfig
    ) => {
      const cleanToken = rawToken.trim();
      const normalizedInput: RepoConfig = {
        owner: inputConfig.owner.trim(),
        repo: inputConfig.repo.trim(),
        branch: inputConfig.branch.trim()
      };

      authAbortRef.current?.abort();
      const ctrl = new AbortController();
      authAbortRef.current = ctrl;

      const epoch = sessionEpochRef.current;
      const previousConfig = repoConfigRef.current;
      const wasUnlocked = isUnlockedRef.current;
      const hadToken = Boolean(tokenRef.current);

      setLoading(true);
      try {
        const verified = await verifyRepoAccess(normalizedInput, cleanToken, {
          signal: ctrl.signal
        });
        const finalBranch =
          normalizedInput.branch || verified.defaultBranch || DEFAULT_BRANCH;
        const finalConfig: RepoConfig = {
          owner: normalizedInput.owner,
          repo: normalizedInput.repo,
          branch: finalBranch
        };

        // Fetch live data BEFORE persisting credentials or mutating store state
        const fetched = await fetchGamesDocument(finalConfig, {
          token: cleanToken,
          bypassCache: true,
          allowStaticFallback: false,
          signal: ctrl.signal
        });

        if (ctrl.signal.aborted || sessionEpochRef.current !== epoch) {
          if (!isUnlockedRef.current) {
            clearGamesCache(finalConfig);
          }
          throw new DOMException("Unlock aborted", "AbortError");
        }

        if (wasUnlocked && !isSameRepoConfig(previousConfig, finalConfig)) {
          syncAbortRef.current?.abort();
          syncAbortRef.current = null;
          pullingRemoteRef.current = false;
          setPullingRemote(false);
          sessionEpochRef.current += 1;
        }

        saveStoredToken(cleanToken, scope);

        const matchesAuto =
          isRepoConfigured(autoDetectedRepo) &&
          autoDetectedRepo.owner.toLowerCase() ===
            finalConfig.owner.toLowerCase() &&
          autoDetectedRepo.repo.toLowerCase() ===
            finalConfig.repo.toLowerCase() &&
          finalConfig.branch === (verified.defaultBranch || DEFAULT_BRANCH);

        if (matchesAuto) {
          clearSavedRepoConfig();
          setHasCustomRepo(false);
        } else {
          saveRepoConfig(finalConfig);
          setHasCustomRepo(true);
        }

        setRepoConfig(finalConfig);
        setToken(cleanToken);
        setTokenScope(scope);
        setConflictMessage(null);
        notifiedRemoteShaRef.current = null;

        if (!wasUnlocked || diffsRef.current.length === 0) {
          setCommittedGames(structuredClone(fetched.document.games));
          setGames(structuredClone(fetched.document.games));
          setSha(fetched.sha);
          setUndoStack([]);
        } else {
          const sameBase =
            (!hadToken || isSameRepoConfig(previousConfig, finalConfig)) &&
            areGameListsEqual(
              fetched.document.games,
              committedGamesRef.current
            );
          if (sameBase) {
            setSha(fetched.sha);
          } else {
            setConflictMessage(
              "远程数据与本地基准不一致，本地改动已保留，建议先确认或拉取远程最新状态。"
            );
          }
        }

        setIsUnlocked(true);
        return { fullName: verified.fullName, branch: finalBranch };
      } finally {
        if (authAbortRef.current === ctrl) {
          authAbortRef.current = null;
          setLoading(false);
        }
      }
    },
    [autoDetectedRepo]
  );

  const lockAndClear = useCallback(() => {
    const hadToken = Boolean(tokenRef.current);
    sessionEpochRef.current += 1;
    commitSeqRef.current += 1;
    authAbortRef.current?.abort();
    authAbortRef.current = null;
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    committingRef.current = false;
    pullingRemoteRef.current = false;

    clearStoredToken();
    clearAllGamesCache();
    prevFiniteProgressRef.current.clear();
    notifiedRemoteShaRef.current = null;

    setToken(null);
    setIsUnlocked(false);
    setLoading(false);
    setCommitting(false);
    setPullingRemote(false);
    setCommittedGames([]);
    setGames([]);
    setSha(null);
    setUndoStack([]);
    setConflictMessage(null);
    showToast(hadToken ? "已锁定并清除本地凭证" : "已退出本地预览");
  }, [showToast]);

  const addGame = useCallback(
    (draft: GameItem) => {
      const title = draft.title.trim();
      if (!title) return;
      const clean: GameItem = {
        ...structuredClone(draft),
        id: draft.id || crypto.randomUUID(),
        title,
        priority: draft.progress === 0 ? draft.priority : null,
        note: draft.note.trim()
      };
      setGames((prev) => [clean, ...prev]);
      showToast(`已添加《${clean.title}》（尚未提交）`);
    },
    [showToast]
  );

  const updateGame = useCallback(
    (gameId: string, updater: (prev: GameItem) => GameItem) => {
      setGames((prev) =>
        prev.map((g) => (g.id === gameId ? updater(g) : g))
      );
    },
    []
  );

  const setGameProgress = useCallback(
    (gameId: string, nextProgress: GameProgress) => {
      const target = gamesRef.current.find((g) => g.id === gameId);
      if (!target || target.progress === nextProgress) return;

      const prevProgress = target.progress;
      const prevPriority = target.priority;
      const prevCat = getCategory(target);

      if (typeof prevProgress === "number") {
        prevFiniteProgressRef.current.set(gameId, prevProgress);
      }

      const updated: GameItem = {
        ...target,
        progress: nextProgress,
        priority: nextProgress !== 0 ? null : target.priority
      };
      const nextCat = getCategory(updated);

      setGames((prev) => prev.map((g) => (g.id === gameId ? updated : g)));

      if (prevCat !== nextCat) {
        showToast(
          `《${target.title}》→ ${formatProgressLabel(nextProgress)}`,
          () => {
            setGames((prev) =>
              prev.map((g) =>
                g.id === gameId
                  ? { ...g, progress: prevProgress, priority: prevPriority }
                  : g
              )
            );
          },
          4500
        );
      }
    },
    [showToast]
  );

  const toggleGameEndless = useCallback(
    (gameId: string) => {
      const target = gamesRef.current.find((g) => g.id === gameId);
      if (!target) return;
      if (target.progress === "endless") {
        const restored = prevFiniteProgressRef.current.get(gameId) ?? 0;
        setGameProgress(gameId, restored);
      } else {
        setGameProgress(gameId, "endless");
      }
    },
    [setGameProgress]
  );

  const setChildProgress = useCallback(
    (gameId: string, childId: string, nextProgress: FiniteProgress) => {
      setGames((prev) =>
        prev.map((g) => {
          if (g.id !== gameId) return g;
          return {
            ...g,
            children: g.children.map((c) =>
              c.id === childId ? { ...c, progress: nextProgress } : c
            )
          };
        })
      );
    },
    []
  );

  const addChildToGame = useCallback((gameId: string, rawTitle: string) => {
    const title = rawTitle.trim();
    if (!title) return;
    const child = {
      id: crypto.randomUUID(),
      title,
      progress: 0 as FiniteProgress
    };
    setGames((prev) =>
      prev.map((g) =>
        g.id === gameId ? { ...g, children: [...g.children, child] } : g
      )
    );
  }, []);

  const applyUndoEntry = useCallback(
    (entryId?: string) => {
      const stack = undoStackRef.current;
      if (stack.length === 0) return;

      const currentGames = gamesRef.current;
      const isApplicable = (entry: UndoEntry): boolean => {
        if (entry.kind === "delete-game") {
          return !currentGames.some((g) => g.id === entry.game.id);
        }
        const parent = currentGames.find((g) => g.id === entry.gameId);
        return Boolean(
          parent && !parent.children.some((c) => c.id === entry.child.id)
        );
      };

      let targetEntry: UndoEntry | null = null;
      const droppedIds = new Set<string>();

      if (entryId) {
        const candidate = stack.find((e) => e.id === entryId);
        if (!candidate) return;
        droppedIds.add(candidate.id);
        if (isApplicable(candidate)) {
          targetEntry = candidate;
        }
      } else {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          const candidate = stack[i];
          if (!candidate) continue;
          droppedIds.add(candidate.id);
          if (isApplicable(candidate)) {
            targetEntry = candidate;
            break;
          }
        }
      }

      if (droppedIds.size > 0) {
        setUndoStack((prev) => prev.filter((e) => !droppedIds.has(e.id)));
      }
      if (!targetEntry) return;

      if (targetEntry.kind === "delete-game") {
        const entry = targetEntry;
        setGames((prev) => {
          if (prev.some((g) => g.id === entry.game.id)) return prev;
          const next = [...prev];
          const insertAt = Math.min(entry.index, next.length);
          next.splice(insertAt, 0, structuredClone(entry.game));
          return next;
        });
        showToast(`已撤回删除《${entry.game.title}》`);
        return;
      }

      const entry = targetEntry;
      setGames((prev) =>
        prev.map((g) => {
          if (g.id !== entry.gameId) return g;
          if (g.children.some((c) => c.id === entry.child.id)) return g;
          const nextChildren = [...g.children];
          const insertAt = Math.min(entry.index, nextChildren.length);
          nextChildren.splice(insertAt, 0, structuredClone(entry.child));
          return { ...g, children: nextChildren };
        })
      );
      showToast(`已撤回移除「${entry.child.title}」`);
    },
    [showToast]
  );

  const deleteGameWithUndo = useCallback(
    (gameId: string) => {
      const idx = gamesRef.current.findIndex((g) => g.id === gameId);
      if (idx === -1) return;
      const target = gamesRef.current[idx];
      if (!target) return;

      const snapshot = structuredClone(target);
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        kind: "delete-game",
        game: snapshot,
        index: idx
      };

      setGames((prev) => prev.filter((g) => g.id !== gameId));
      setUndoStack((prev) => [...prev, entry]);
      showToast(
        `已删除《${snapshot.title}》（Ctrl+Z 可撤回）`,
        () => applyUndoEntry(entry.id),
        6500
      );
    },
    [applyUndoEntry, showToast]
  );

  const deleteChildWithUndo = useCallback(
    (gameId: string, childId: string) => {
      const parent = gamesRef.current.find((g) => g.id === gameId);
      if (!parent) return;
      const idx = parent.children.findIndex((c) => c.id === childId);
      if (idx === -1) return;
      const child = parent.children[idx];
      if (!child) return;

      const snapshot = structuredClone(child);
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        kind: "delete-child",
        gameId,
        child: snapshot,
        index: idx
      };

      setGames((prev) =>
        prev.map((g) =>
          g.id === gameId
            ? { ...g, children: g.children.filter((c) => c.id !== childId) }
            : g
        )
      );
      setUndoStack((prev) => [...prev, entry]);
      showToast(
        `已移除子项「${snapshot.title}」（Ctrl+Z 可撤回）`,
        () => applyUndoEntry(entry.id),
        6500
      );
    },
    [applyUndoEntry, showToast]
  );

  const revertDiff = useCallback(
    (diff: DiffItem) => {
      setGames((prev) => revertSingleDiff(committedGamesRef.current, prev, diff));
      setUndoStack((prev) =>
        prev.filter((entry) =>
          entry.kind === "delete-game"
            ? entry.game.id !== diff.id
            : entry.gameId !== diff.id
        )
      );
      showToast("已撤回该条改动");
    },
    [showToast]
  );

  const discardAllChanges = useCallback(() => {
    setGames(structuredClone(committedGamesRef.current));
    setUndoStack([]);
    setConflictMessage(null);
    notifiedRemoteShaRef.current = null;
    showToast("已放弃所有未提交改动");
  }, [showToast]);

  const commitChanges = useCallback(async (): Promise<{
    ok: boolean;
    error?: GitHubApiError;
  }> => {
    const currentDiffs = diffsRef.current;
    if (currentDiffs.length === 0 || committingRef.current) {
      return { ok: false };
    }
    if (!tokenRef.current) {
      const apiErr = new GitHubApiError(
        "当前为本地预览模式，尚未配置 GitHub Token，请先连接凭证后再提交。",
        401,
        "UNAUTHORIZED"
      );
      showToast(apiErr.message, undefined, 4500);
      return { ok: false, error: apiErr };
    }

    const epoch = sessionEpochRef.current;
    const commitId = commitSeqRef.current + 1;
    commitSeqRef.current = commitId;
    const snapshotConfig = repoConfigRef.current;
    const committedUndoIds = new Set(undoStackRef.current.map((e) => e.id));

    committingRef.current = true;
    setCommitting(true);
    setConflictMessage(null);

    try {
      const result = await commitGamesDocument({
        config: snapshotConfig,
        token: tokenRef.current,
        games: gamesRef.current,
        sha: shaRef.current,
        message: buildCommitMessage(currentDiffs)
      });

      if (sessionEpochRef.current !== epoch) {
        if (!isUnlockedRef.current) {
          clearGamesCache(snapshotConfig);
        }
        return { ok: false };
      }

      // Advance committed base without overwriting edits made while the request was in flight
      setCommittedGames(structuredClone(result.document.games));
      setSha(result.sha);
      setUndoStack((prev) => prev.filter((e) => !committedUndoIds.has(e.id)));
      setConflictMessage(null);
      notifiedRemoteShaRef.current = null;
      showToast(`已提交 ${currentDiffs.length} 处改动到 GitHub`);
      return { ok: true };
    } catch (err) {
      if (sessionEpochRef.current !== epoch) {
        return { ok: false };
      }
      const apiErr =
        err instanceof GitHubApiError
          ? err
          : new GitHubApiError(
              "提交失败，本地改动已保留。",
              0,
              "UNKNOWN"
            );

      if (apiErr.code === "CONFLICT") {
        setConflictMessage(apiErr.message);
      }
      showToast(apiErr.message, undefined, 5500);
      return { ok: false, error: apiErr };
    } finally {
      if (commitSeqRef.current === commitId) {
        committingRef.current = false;
        setCommitting(false);
      }
    }
  }, [showToast]);

  const pullRemoteLatest = useCallback(async () => {
    if (pullingRemoteRef.current || !tokenRef.current) return;
    const epoch = sessionEpochRef.current;
    const cfg = repoConfigRef.current;
    const ctrl = new AbortController();
    syncAbortRef.current?.abort();
    syncAbortRef.current = ctrl;

    pullingRemoteRef.current = true;
    setPullingRemote(true);
    try {
      const remote = await fetchGamesDocument(cfg, {
        token: tokenRef.current,
        bypassCache: true,
        allowStaticFallback: false,
        signal: ctrl.signal
      });
      if (
        ctrl.signal.aborted ||
        sessionEpochRef.current !== epoch ||
        !isUnlockedRef.current
      ) {
        if (!isUnlockedRef.current) {
          clearGamesCache(cfg);
        }
        return;
      }
      setCommittedGames(structuredClone(remote.document.games));
      setGames(structuredClone(remote.document.games));
      setSha(remote.sha);
      setUndoStack([]);
      setConflictMessage(null);
      notifiedRemoteShaRef.current = null;
      showToast("已拉取远程最新数据，可继续编辑");
    } catch (err) {
      if (
        ctrl.signal.aborted ||
        sessionEpochRef.current !== epoch ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      const message =
        err instanceof GitHubApiError
          ? err.message
          : "拉取远程数据失败，请检查网络连接";
      showToast(message, undefined, 4500);
    } finally {
      if (syncAbortRef.current === ctrl) {
        syncAbortRef.current = null;
        pullingRemoteRef.current = false;
        setPullingRemote(false);
      }
    }
  }, [showToast]);

  return {
    repoConfig,
    autoDetectedRepo,
    hasCustomRepo,
    committedGames,
    games,
    diffs,
    sha,
    checkingAuth,
    loading,
    isUnlocked,
    isLocalPreview: isUnlocked && !token,
    tokenScope,
    committing,
    pullingRemote,
    conflictMessage,
    undoStack,
    toast,
    showToast,
    dismissToast,
    unlockWithToken,
    lockAndClear,
    addGame,
    updateGame,
    setGameProgress,
    toggleGameEndless,
    setChildProgress,
    addChildToGame,
    deleteGameWithUndo,
    deleteChildWithUndo,
    applyUndoEntry,
    revertDiff,
    discardAllChanges,
    commitChanges,
    pullRemoteLatest
  };
}
