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
  verifyRepoAccess
} from "../services/github";
import {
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

export function useGameStore() {
  const autoDetectedRepo = useMemo(() => detectRepoFromLocation(), []);
  const [repoConfig, setRepoConfig] = useState<RepoConfig>(
    () => loadSavedRepoConfig() ?? autoDetectedRepo
  );
  const [hasCustomRepo, setHasCustomRepo] = useState<boolean>(() =>
    Boolean(loadSavedRepoConfig())
  );

  const [committedGames, setCommittedGames] = useState<GameItem[]>([]);
  const [games, setGames] = useState<GameItem[]>([]);
  const [sha, setSha] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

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

  // Initial load + silent verification of previously saved token (stays read-only until verified)
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function bootstrap() {
      setLoading(true);
      const stored = loadStoredToken();
      let initialConfig = repoConfigRef.current;

      try {
        const result = await fetchGamesDocument(initialConfig, {
          token: stored?.token ?? null,
          signal: controller.signal
        });
        if (!active) return;
        setCommittedGames(structuredClone(result.document.games));
        setGames(structuredClone(result.document.games));
        setSha(result.sha);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      } finally {
        if (active) setLoading(false);
      }

      if (stored && isRepoConfigured(initialConfig)) {
        try {
          const verified = await verifyRepoAccess(initialConfig, stored.token, {
            signal: controller.signal
          });
          if (!active) return;

          setToken(stored.token);
          setTokenScope(stored.scope);
          setIsUnlocked(true);

          // If using default fallback branch while repo's actual default_branch differs, sync to default_branch
          if (
            !loadSavedRepoConfig()?.branch &&
            verified.defaultBranch &&
            verified.defaultBranch !== initialConfig.branch
          ) {
            initialConfig = {
              ...initialConfig,
              branch: verified.defaultBranch
            };
            setRepoConfig(initialConfig);
            const refreshed = await fetchGamesDocument(initialConfig, {
              token: stored.token,
              bypassCache: true,
              signal: controller.signal
            });
            if (!active) return;
            setCommittedGames(structuredClone(refreshed.document.games));
            setGames(structuredClone(refreshed.document.games));
            setSha(refreshed.sha);
          }
        } catch (err) {
          if (!active) return;
          if (
            err instanceof GitHubApiError &&
            (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN")
          ) {
            clearStoredToken();
          }
        }
      }
    }

    void bootstrap();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Multi-device silent sync on tab focus (visibilitychange)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (committingRef.current) return;
      const cfg = repoConfigRef.current;
      if (!isRepoConfigured(cfg)) return;

      void (async () => {
        try {
          const remote = await fetchGamesDocument(cfg, {
            token: tokenRef.current
          });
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
            setConflictMessage(null);
          } else {
            showToast("检测到其他设备有新提交，请留意同步状态", undefined, 4500);
          }
        } catch {
          // Silent ignore on background sync errors
        }
      })();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [showToast]);

  // Warn before closing tab with uncommitted changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (diffsRef.current.length > 0) {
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

      const verified = await verifyRepoAccess(normalizedInput, cleanToken);
      const finalBranch =
        normalizedInput.branch || verified.defaultBranch || DEFAULT_BRANCH;
      const finalConfig: RepoConfig = {
        owner: normalizedInput.owner,
        repo: normalizedInput.repo,
        branch: finalBranch
      };

      saveStoredToken(cleanToken, scope);

      const matchesAuto =
        autoDetectedRepo.owner.toLowerCase() === finalConfig.owner.toLowerCase() &&
        autoDetectedRepo.repo.toLowerCase() === finalConfig.repo.toLowerCase() &&
        autoDetectedRepo.branch === finalConfig.branch;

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
      setIsUnlocked(true);
      setConflictMessage(null);

      // Refresh from GitHub API immediately using the verified token
      try {
        const fetched = await fetchGamesDocument(finalConfig, {
          token: cleanToken,
          bypassCache: true
        });
        if (diffsRef.current.length === 0) {
          setCommittedGames(structuredClone(fetched.document.games));
          setGames(structuredClone(fetched.document.games));
        }
        setSha(fetched.sha);
      } catch {
        // Keep current loaded state if fetch fails
      }

      showToast(`已解锁编辑（${verified.fullName} · ${finalBranch}）`);
      return { fullName: verified.fullName, branch: finalBranch };
    },
    [autoDetectedRepo, showToast]
  );

  const saveRepoSettings = useCallback(
    async (inputConfig: RepoConfig) => {
      const next: RepoConfig = {
        owner: inputConfig.owner.trim(),
        repo: inputConfig.repo.trim(),
        branch: inputConfig.branch.trim() || DEFAULT_BRANCH
      };

      if (!next.owner && !next.repo) {
        clearSavedRepoConfig();
        setHasCustomRepo(false);
        setRepoConfig(autoDetectedRepo);
        showToast("已恢复自动识别仓库配置");
        return;
      }

      saveRepoConfig(next);
      setHasCustomRepo(true);
      setRepoConfig(next);
      setConflictMessage(null);

      if (diffsRef.current.length > 0) {
        showToast("仓库配置已保存（存在未提交改动，未刷新当前列表）");
        return;
      }

      const fetched = await fetchGamesDocument(next, {
        token: tokenRef.current,
        bypassCache: true
      });
      setCommittedGames(structuredClone(fetched.document.games));
      setGames(structuredClone(fetched.document.games));
      setSha(fetched.sha);
      showToast(`已切换到 ${next.owner}/${next.repo}（${next.branch}）`);
    },
    [autoDetectedRepo, showToast]
  );

  const lockAndClear = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setIsUnlocked(false);
    setConflictMessage(null);
    showToast("已锁定并清除本地凭证");
  }, [showToast]);

  const addGame = useCallback(
    (draft: GameItem) => {
      const clean: GameItem = {
        ...structuredClone(draft),
        id: draft.id || crypto.randomUUID(),
        title: draft.title.trim(),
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

      const targetIndex = entryId
        ? stack.findIndex((e) => e.id === entryId)
        : stack.length - 1;
      if (targetIndex === -1) return;

      const entry = stack[targetIndex];
      if (!entry) return;

      setUndoStack((prev) => prev.filter((e) => e.id !== entry.id));

      if (entry.kind === "delete-game") {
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

      if (entry.kind === "delete-child") {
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
      }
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
      showToast("已撤回该条改动");
    },
    [showToast]
  );

  const discardAllChanges = useCallback(() => {
    setGames(structuredClone(committedGamesRef.current));
    setUndoStack([]);
    setConflictMessage(null);
    showToast("已放弃所有未提交改动");
  }, [showToast]);

  const commitChanges = useCallback(async (): Promise<{
    ok: boolean;
    error?: GitHubApiError;
  }> => {
    const currentDiffs = diffsRef.current;
    if (
      currentDiffs.length === 0 ||
      committingRef.current ||
      !tokenRef.current
    ) {
      return { ok: false };
    }

    setCommitting(true);
    setConflictMessage(null);

    try {
      const result = await commitGamesDocument({
        config: repoConfigRef.current,
        token: tokenRef.current,
        games: gamesRef.current,
        sha: shaRef.current,
        message: buildCommitMessage(currentDiffs)
      });

      setCommittedGames(structuredClone(result.document.games));
      setGames(structuredClone(result.document.games));
      setSha(result.sha);
      setUndoStack([]);
      setConflictMessage(null);
      showToast(`已提交 ${currentDiffs.length} 处改动到 GitHub`);
      return { ok: true };
    } catch (err) {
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
      setCommitting(false);
    }
  }, [showToast]);

  const pullRemoteLatest = useCallback(async () => {
    if (pullingRemote) return;
    setPullingRemote(true);
    try {
      const remote = await fetchGamesDocument(repoConfigRef.current, {
        token: tokenRef.current,
        bypassCache: true
      });
      setCommittedGames(structuredClone(remote.document.games));
      setGames(structuredClone(remote.document.games));
      setSha(remote.sha);
      setUndoStack([]);
      setConflictMessage(null);
      showToast("已拉取远程最新数据，可继续编辑");
    } catch {
      showToast("拉取远程数据失败，请检查网络连接", undefined, 4000);
    } finally {
      setPullingRemote(false);
    }
  }, [pullingRemote, showToast]);

  return {
    repoConfig,
    autoDetectedRepo,
    hasCustomRepo,
    committedGames,
    games,
    diffs,
    sha,
    loading,
    isUnlocked,
    tokenScope,
    committing,
    pullingRemote,
    conflictMessage,
    undoStack,
    toast,
    showToast,
    dismissToast,
    unlockWithToken,
    saveRepoSettings,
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
