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
  revertSingleDiffState
} from "../domain/diff";
import {
  GAME_CATEGORIES,
  areColumnArraysEqual,
  areManualColumnsEqual,
  buildAllCategoryColumns,
  buildDefaultCategoryColumns,
  cloneColumns,
  createEmptyColumns,
  findCardPositionInColumns,
  formatProgressLabel,
  getCategory,
  getEffectiveCategoryColumns,
  moveCardInCategoryColumns,
  normalizeManualColumns,
  placeCardInColumns,
  reconcileCategoryColumns,
  restoreCardToCommittedColumns
} from "../domain/status";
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
  CategoryColumnsMap,
  ColumnDropTarget,
  DiffItem,
  FiniteProgress,
  GameCategory,
  GameItem,
  GameProgress,
  GamesDocument,
  ManualColumnsRecord,
  PriorityLevel,
  RepoConfig,
  ToastMessage,
  ToastTone,
  TokenStorageScope,
  UndoEntry
} from "../types/game";

interface CommittedBase {
  games: GameItem[];
  manualColumns: ManualColumnsRecord;
}

interface BoardState {
  games: GameItem[];
  manualColumns: ManualColumnsRecord;
  categoryColumns: CategoryColumnsMap;
}

function createEmptyCategoryColumnsMap(): CategoryColumnsMap {
  return {
    playing: createEmptyColumns(),
    unstarted: createEmptyColumns(),
    endless: createEmptyColumns(),
    done: createEmptyColumns()
  };
}

function createEmptyBoardState(): BoardState {
  return {
    games: [],
    manualColumns: {},
    categoryColumns: createEmptyCategoryColumnsMap()
  };
}

function cloneManualColumnsRecord(
  rec: ManualColumnsRecord | undefined
): ManualColumnsRecord {
  const out: ManualColumnsRecord = {};
  if (!rec) return out;
  for (const cat of GAME_CATEGORIES) {
    const cols = rec[cat];
    if (cols) out[cat] = cloneColumns(cols);
  }
  return out;
}

function syncManualColumnsWithBoard(
  manualColumns: ManualColumnsRecord,
  categoryColumns: CategoryColumnsMap,
  games: readonly GameItem[],
  committedManualColumns: ManualColumnsRecord
): ManualColumnsRecord {
  const next: ManualColumnsRecord = {};
  for (const cat of GAME_CATEGORIES) {
    if (!manualColumns[cat]) continue;
    const cols = categoryColumns[cat];
    if (cols.every((col) => col.length === 0)) continue;
    if (
      !committedManualColumns[cat] &&
      areColumnArraysEqual(cols, buildDefaultCategoryColumns(games, cat))
    ) {
      continue;
    }
    next[cat] = cloneColumns(cols);
  }
  return next;
}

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

function areDocumentsEqual(
  aGames: readonly GameItem[],
  aColumns: ManualColumnsRecord | undefined,
  bGames: readonly GameItem[],
  bColumns: ManualColumnsRecord | undefined
): boolean {
  return (
    areManualColumnsEqual(aColumns, bColumns) &&
    areGameListsEqual(aGames, bGames)
  );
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

  const [committedBase, setCommittedBase] = useState<CommittedBase>({
    games: [],
    manualColumns: {}
  });
  const [boardState, setBoardState] = useState<BoardState>(
    createEmptyBoardState
  );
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

  const diffRecencyRef = useRef<Map<string, { text: string; seq: number }>>(
    new Map()
  );
  const diffSeqRef = useRef<number>(0);

  const diffs = useMemo(() => {
    const raw = computeDiffs(committedBase.games, boardState.games, {
      committedColumns: committedBase.manualColumns,
      currentColumns: boardState.manualColumns
    });

    const map = diffRecencyRef.current;
    if (raw.length === 0) {
      map.clear();
      return raw;
    }

    const activeKeys = new Set(raw.map((d) => d.key));
    for (const key of map.keys()) {
      if (!activeKeys.has(key)) {
        map.delete(key);
      }
    }

    for (const d of raw) {
      const existing = map.get(d.key);
      if (!existing || existing.text !== d.text) {
        diffSeqRef.current += 1;
        map.set(d.key, { text: d.text, seq: diffSeqRef.current });
      }
    }

    return [...raw].sort(
      (a, b) => (map.get(b.key)?.seq ?? 0) - (map.get(a.key)?.seq ?? 0)
    );
  }, [
    committedBase.games,
    committedBase.manualColumns,
    boardState.games,
    boardState.manualColumns
  ]);

  const prevFiniteProgressRef = useRef<Map<string, FiniteProgress>>(new Map());
  const toastSeqRef = useRef<number>(0);
  const sessionEpochRef = useRef<number>(0);
  const boardEpochRef = useRef<number>(0);
  const authAbortRef = useRef<AbortController | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const commitSeqRef = useRef<number>(0);
  const notifiedRemoteShaRef = useRef<string | null>(null);

  // Refs for fresh reads inside async / event listeners
  const boardStateRef = useRef(boardState);
  boardStateRef.current = boardState;
  const committedBaseRef = useRef(committedBase);
  committedBaseRef.current = committedBase;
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
    (
      message: string,
      onUndo?: () => void,
      durationMs?: number,
      options?: { tone?: ToastTone; undoLabel?: string }
    ) => {
      toastSeqRef.current += 1;
      setToast({
        id: toastSeqRef.current,
        message,
        tone: options?.tone ?? "default",
        onUndo,
        undoLabel: options?.undoLabel,
        durationMs: durationMs ?? (onUndo ? 5500 : 2800)
      });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const hydrateFromDocument = useCallback((doc: GamesDocument) => {
    const manualColumns = normalizeManualColumns(doc.columns, doc.games);
    const clonedForBase = structuredClone(doc.games);
    const clonedForCurrent = structuredClone(doc.games);
    boardEpochRef.current += 1;
    diffRecencyRef.current.clear();
    setCommittedBase({
      games: clonedForBase,
      manualColumns: cloneManualColumnsRecord(manualColumns)
    });
    setBoardState({
      games: clonedForCurrent,
      manualColumns: cloneManualColumnsRecord(manualColumns),
      categoryColumns: buildAllCategoryColumns(clonedForCurrent, manualColumns)
    });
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
            hydrateFromDocument(doc);
            setIsUnlocked(true);
          })
          .catch((err) => {
            if (!active || sessionEpochRef.current !== epoch) return;
            if (err instanceof DOMException && err.name === "AbortError") return;
            setIsUnlocked(true);
            showToast("本地预览数据加载失败，已使用空列表", undefined, 4500, {
              tone: "error"
            });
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
        hydrateFromDocument(fetched.document);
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
  }, [hydrateFromDocument, showToast]);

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

          const remoteColumns = normalizeManualColumns(
            remote.document.columns,
            remote.document.games
          );
          const shaChanged =
            remote.sha !== null && remote.sha !== shaRef.current;
          const dataChanged = !areDocumentsEqual(
            remote.document.games,
            remoteColumns,
            committedBaseRef.current.games,
            committedBaseRef.current.manualColumns
          );
          if (!shaChanged && !dataChanged) return;

          if (diffsRef.current.length === 0) {
            hydrateFromDocument(remote.document);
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
  }, [hydrateFromDocument, showToast]);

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
          hydrateFromDocument(fetched.document);
          setSha(fetched.sha);
          setUndoStack([]);
        } else {
          const fetchedColumns = normalizeManualColumns(
            fetched.document.columns,
            fetched.document.games
          );
          const sameBase =
            (!hadToken || isSameRepoConfig(previousConfig, finalConfig)) &&
            areDocumentsEqual(
              fetched.document.games,
              fetchedColumns,
              committedBaseRef.current.games,
              committedBaseRef.current.manualColumns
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
    [autoDetectedRepo, hydrateFromDocument]
  );

  const lockAndClear = useCallback(() => {
    const hadToken = Boolean(tokenRef.current);
    sessionEpochRef.current += 1;
    boardEpochRef.current += 1;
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
    diffRecencyRef.current.clear();
    notifiedRemoteShaRef.current = null;

    setToken(null);
    setIsUnlocked(false);
    setLoading(false);
    setCommitting(false);
    setPullingRemote(false);
    setCommittedBase({ games: [], manualColumns: {} });
    setBoardState(createEmptyBoardState());
    setSha(null);
    setUndoStack([]);
    setConflictMessage(null);
    showToast(hadToken ? "已锁定并清除本地凭证" : "已退出本地预览");
  }, [showToast]);

  const updateGamesState = useCallback(
    (updater: (prevGames: GameItem[]) => GameItem[]) => {
      setBoardState((prev) => {
        const nextGames = updater(prev.games);
        if (nextGames === prev.games) return prev;
        const nextCategoryColumns = reconcileCategoryColumns(
          prev.categoryColumns,
          nextGames
        );
        return {
          games: nextGames,
          manualColumns: syncManualColumnsWithBoard(
            prev.manualColumns,
            nextCategoryColumns,
            nextGames,
            committedBaseRef.current.manualColumns
          ),
          categoryColumns: nextCategoryColumns
        };
      });
    },
    []
  );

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
      updateGamesState((prev) => [clean, ...prev]);
      showToast(`已添加《${clean.title}》（尚未提交）`);
    },
    [updateGamesState, showToast]
  );

  const updateGame = useCallback(
    (gameId: string, updater: (prev: GameItem) => GameItem) => {
      updateGamesState((prev) =>
        prev.map((g) => (g.id === gameId ? updater(g) : g))
      );
    },
    [updateGamesState]
  );

  const setGameProgress = useCallback(
    (gameId: string, nextProgress: GameProgress) => {
      const currentBoard = boardStateRef.current;
      const target = currentBoard.games.find((g) => g.id === gameId);
      if (!target || target.progress === nextProgress) return;

      const prevProgress = target.progress;
      const prevPriority = target.priority;
      const prevCat = getCategory(target);
      const prevPos = findCardPositionInColumns(
        currentBoard.categoryColumns[prevCat],
        gameId
      );

      if (typeof prevProgress === "number") {
        prevFiniteProgressRef.current.set(gameId, prevProgress);
      }

      const updated: GameItem = {
        ...target,
        progress: nextProgress,
        priority: nextProgress !== 0 ? null : target.priority
      };
      const nextCat = getCategory(updated);

      updateGamesState((prev) =>
        prev.map((g) => (g.id === gameId ? updated : g))
      );

      if (prevCat !== nextCat) {
        const capturedEpoch = boardEpochRef.current;
        showToast(
          `《${target.title}》→ ${formatProgressLabel(nextProgress)}`,
          () => {
            if (boardEpochRef.current !== capturedEpoch) return;
            setBoardState((prev) => {
              if (!prev.games.some((g) => g.id === gameId)) return prev;
              const nextGames = prev.games.map((g) =>
                g.id === gameId
                  ? { ...g, progress: prevProgress, priority: prevPriority }
                  : g
              );
              const restoredGame = nextGames.find((g) => g.id === gameId);
              if (!restoredGame) return prev;
              const reconciled = reconcileCategoryColumns(
                prev.categoryColumns,
                nextGames
              );
              const nextCategoryColumns =
                prevPos && getCategory(restoredGame) === prevCat
                  ? {
                      ...reconciled,
                      [prevCat]: placeCardInColumns(
                        reconciled[prevCat],
                        gameId,
                        prevPos.colIndex,
                        prevPos.rowIndex
                      )
                    }
                  : reconciled;
              return {
                games: nextGames,
                manualColumns: syncManualColumnsWithBoard(
                  prev.manualColumns,
                  nextCategoryColumns,
                  nextGames,
                  committedBaseRef.current.manualColumns
                ),
                categoryColumns: nextCategoryColumns
              };
            });
          },
          4500
        );
      }
    },
    [updateGamesState, showToast]
  );

  const toggleGameEndless = useCallback(
    (gameId: string) => {
      const target = boardStateRef.current.games.find((g) => g.id === gameId);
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

  const setGamePriority = useCallback(
    (gameId: string, nextPriority: PriorityLevel) => {
      updateGamesState((prev) => {
        const target = prev.find((g) => g.id === gameId);
        if (
          !target ||
          target.progress !== 0 ||
          target.priority === nextPriority
        ) {
          return prev;
        }
        return prev.map((g) =>
          g.id === gameId ? { ...g, priority: nextPriority } : g
        );
      });
    },
    [updateGamesState]
  );

  const setChildProgress = useCallback(
    (gameId: string, childId: string, nextProgress: FiniteProgress) => {
      updateGamesState((prev) =>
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
    [updateGamesState]
  );

  const addChildToGame = useCallback(
    (gameId: string, rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) return;
      const child = {
        id: crypto.randomUUID(),
        title,
        progress: 0 as FiniteProgress
      };
      updateGamesState((prev) =>
        prev.map((g) =>
          g.id === gameId ? { ...g, children: [...g.children, child] } : g
        )
      );
    },
    [updateGamesState]
  );

  const renameChild = useCallback(
    (gameId: string, childId: string, rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) return;
      updateGamesState((prev) =>
        prev.map((g) => {
          if (g.id !== gameId) return g;
          let changed = false;
          const nextChildren = g.children.map((c) => {
            if (c.id !== childId || c.title === title) return c;
            changed = true;
            return { ...c, title };
          });
          return changed ? { ...g, children: nextChildren } : g;
        })
      );
    },
    [updateGamesState]
  );

  const moveCardInCategory = useCallback(
    (
      category: GameCategory,
      draggedId: string,
      target: ColumnDropTarget
    ) => {
      setBoardState((prev) => {
        const nextCatCols = moveCardInCategoryColumns(
          prev.categoryColumns[category],
          draggedId,
          target
        );
        if (!nextCatCols) return prev;

        const nextCategoryColumns: CategoryColumnsMap = {
          ...prev.categoryColumns,
          [category]: nextCatCols
        };

        const nextManualColumns = cloneManualColumnsRecord(prev.manualColumns);
        const committedHasManual = Boolean(
          committedBaseRef.current.manualColumns[category]
        );
        const defaultCols = buildDefaultCategoryColumns(prev.games, category);
        const committedCols = getEffectiveCategoryColumns(
          committedBaseRef.current.games,
          committedBaseRef.current.manualColumns,
          category
        );
        if (
          !committedHasManual &&
          (areColumnArraysEqual(nextCatCols, defaultCols) ||
            areColumnArraysEqual(nextCatCols, committedCols))
        ) {
          delete nextManualColumns[category];
        } else {
          nextManualColumns[category] = cloneColumns(nextCatCols);
        }

        return {
          games: prev.games,
          manualColumns: nextManualColumns,
          categoryColumns: nextCategoryColumns
        };
      });
    },
    []
  );

  const applyUndoEntry = useCallback(
    (entryId?: string) => {
      const stack = undoStackRef.current;
      if (stack.length === 0) return;

      const currentGames = boardStateRef.current.games;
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
        setBoardState((prev) => {
          if (prev.games.some((g) => g.id === entry.game.id)) return prev;
          const nextGames = [...prev.games];
          const insertAt = Math.min(entry.index, nextGames.length);
          nextGames.splice(insertAt, 0, structuredClone(entry.game));
          const reconciled = reconcileCategoryColumns(
            prev.categoryColumns,
            nextGames
          );
          const cat = getCategory(entry.game);
          const nextCategoryColumns =
            entry.columnIndex !== undefined && entry.rowIndex !== undefined
              ? {
                  ...reconciled,
                  [cat]: placeCardInColumns(
                    reconciled[cat],
                    entry.game.id,
                    entry.columnIndex,
                    entry.rowIndex
                  )
                }
              : reconciled;
          return {
            games: nextGames,
            manualColumns: syncManualColumnsWithBoard(
              prev.manualColumns,
              nextCategoryColumns,
              nextGames,
              committedBaseRef.current.manualColumns
            ),
            categoryColumns: nextCategoryColumns
          };
        });
        showToast(`已撤回删除《${entry.game.title}》`);
        return;
      }

      const entry = targetEntry;
      updateGamesState((prev) =>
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
    [showToast, updateGamesState]
  );

  const deleteGameWithUndo = useCallback(
    (gameId: string) => {
      const currentBoard = boardStateRef.current;
      const idx = currentBoard.games.findIndex((g) => g.id === gameId);
      if (idx === -1) return;
      const target = currentBoard.games[idx];
      if (!target) return;

      const cat = getCategory(target);
      const pos = findCardPositionInColumns(
        currentBoard.categoryColumns[cat],
        gameId
      );
      const snapshot = structuredClone(target);
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        kind: "delete-game",
        game: snapshot,
        index: idx,
        columnIndex: pos?.colIndex,
        rowIndex: pos?.rowIndex
      };

      updateGamesState((prev) => prev.filter((g) => g.id !== gameId));
      setUndoStack((prev) => [...prev, entry]);
      showToast(
        `已删除《${snapshot.title}》（Ctrl+Z 可撤回）`,
        () => applyUndoEntry(entry.id),
        6500
      );
    },
    [applyUndoEntry, showToast, updateGamesState]
  );

  const deleteChildWithUndo = useCallback(
    (gameId: string, childId: string) => {
      const parent = boardStateRef.current.games.find((g) => g.id === gameId);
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

      updateGamesState((prev) =>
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
    [applyUndoEntry, showToast, updateGamesState]
  );

  const revertDiff = useCallback(
    (diff: DiffItem) => {
      const capturedEpoch = boardEpochRef.current;
      const before = boardStateRef.current;
      const beforeGameIndex = before.games.findIndex((g) => g.id === diff.id);
      const beforeGame =
        beforeGameIndex !== -1
          ? structuredClone(before.games[beforeGameIndex]!)
          : null;
      const beforeGameCat = beforeGame ? getCategory(beforeGame) : null;
      const beforeGamePos =
        beforeGame && beforeGameCat
          ? findCardPositionInColumns(
              before.categoryColumns[beforeGameCat],
              beforeGame.id
            )
          : null;
      const beforeCatCols = diff.category
        ? cloneColumns(before.categoryColumns[diff.category])
        : null;
      const beforeHasManualCat = diff.category
        ? Boolean(before.manualColumns[diff.category])
        : false;
      const beforeHasManualGameCat = beforeGameCat
        ? Boolean(before.manualColumns[beforeGameCat])
        : false;

      setBoardState((prev) => {
        const committedGames = committedBaseRef.current.games;
        const committedColsRecord = committedBaseRef.current.manualColumns;
        const prevTarget = prev.games.find((g) => g.id === diff.id) ?? null;
        const prevTargetCat = prevTarget ? getCategory(prevTarget) : null;

        const reverted = revertSingleDiffState(
          committedGames,
          prev.games,
          diff,
          {
            committedColumns: committedColsRecord,
            currentColumns: prev.manualColumns
          }
        );

        let nextCategoryColumns = reconcileCategoryColumns(
          prev.categoryColumns,
          reverted.games
        );

        if (diff.kind === "order" && diff.category) {
          nextCategoryColumns = {
            ...nextCategoryColumns,
            [diff.category]: getEffectiveCategoryColumns(
              reverted.games,
              reverted.columns,
              diff.category
            )
          };
        } else if (diff.kind !== "add") {
          const committedTarget =
            committedGames.find((g) => g.id === diff.id) ?? null;
          const revertedTarget =
            reverted.games.find((g) => g.id === diff.id) ?? null;
          if (committedTarget && revertedTarget) {
            const committedCat = getCategory(committedTarget);
            const revertedCat = getCategory(revertedTarget);
            if (revertedCat === committedCat && prevTargetCat !== committedCat) {
              const committedCatCols = getEffectiveCategoryColumns(
                committedGames,
                committedColsRecord,
                committedCat
              );
              nextCategoryColumns = {
                ...nextCategoryColumns,
                [committedCat]: restoreCardToCommittedColumns(
                  nextCategoryColumns[committedCat],
                  committedCatCols,
                  revertedTarget.id
                )
              };
            }
          }
        }

        return {
          games: reverted.games,
          manualColumns: syncManualColumnsWithBoard(
            reverted.columns,
            nextCategoryColumns,
            reverted.games,
            committedColsRecord
          ),
          categoryColumns: nextCategoryColumns
        };
      });

      if (diff.kind === "del") {
        setUndoStack((prev) =>
          prev.filter(
            (entry) =>
              !(entry.kind === "delete-game" && entry.game.id === diff.id)
          )
        );
      } else if (diff.kind === "child-del" && diff.childId) {
        setUndoStack((prev) =>
          prev.filter(
            (entry) =>
              !(
                entry.kind === "delete-child" &&
                entry.gameId === diff.id &&
                entry.child.id === diff.childId
              )
          )
        );
      }

      const redoRevert = () => {
        if (boardEpochRef.current !== capturedEpoch) return;
        setBoardState((prev) => {
          const committedColsRecord = committedBaseRef.current.manualColumns;

          if (diff.kind === "order" && diff.category && beforeCatCols) {
            const cat = diff.category;
            const currentCatIdSet = new Set(
              prev.games
                .filter((g) => getCategory(g) === cat)
                .map((g) => g.id)
            );
            const restored = beforeCatCols.map((col) =>
              col.filter((id) => currentCatIdSet.has(id))
            );
            const restoredSet = new Set(restored.flat());
            const extras = prev.games
              .filter((g) => getCategory(g) === cat && !restoredSet.has(g.id))
              .map((g) => g.id);
            if (extras.length > 0) {
              restored[0]?.unshift(...extras);
            }
            const nextManual = cloneManualColumnsRecord(prev.manualColumns);
            if (beforeHasManualCat) {
              nextManual[cat] = cloneColumns(restored);
            } else {
              delete nextManual[cat];
            }
            return {
              games: prev.games,
              manualColumns: nextManual,
              categoryColumns: {
                ...prev.categoryColumns,
                [cat]: restored
              }
            };
          }

          if (diff.kind === "add" && beforeGame && beforeGameCat) {
            if (prev.games.some((g) => g.id === beforeGame.id)) return prev;
            const nextGames = [...prev.games];
            nextGames.splice(
              Math.min(Math.max(0, beforeGameIndex), nextGames.length),
              0,
              structuredClone(beforeGame)
            );
            const reconciled = reconcileCategoryColumns(
              prev.categoryColumns,
              nextGames
            );
            const nextCategoryColumns = beforeGamePos
              ? {
                  ...reconciled,
                  [beforeGameCat]: placeCardInColumns(
                    reconciled[beforeGameCat],
                    beforeGame.id,
                    beforeGamePos.colIndex,
                    beforeGamePos.rowIndex
                  )
                }
              : reconciled;
            const manualBase = cloneManualColumnsRecord(prev.manualColumns);
            if (beforeHasManualGameCat && !manualBase[beforeGameCat]) {
              manualBase[beforeGameCat] = cloneColumns(
                nextCategoryColumns[beforeGameCat]
              );
            }
            return {
              games: nextGames,
              manualColumns: syncManualColumnsWithBoard(
                manualBase,
                nextCategoryColumns,
                nextGames,
                committedColsRecord
              ),
              categoryColumns: nextCategoryColumns
            };
          }

          if (diff.kind === "del") {
            const nextGames = prev.games.filter((g) => g.id !== diff.id);
            const nextCategoryColumns = reconcileCategoryColumns(
              prev.categoryColumns,
              nextGames
            );
            return {
              games: nextGames,
              manualColumns: syncManualColumnsWithBoard(
                prev.manualColumns,
                nextCategoryColumns,
                nextGames,
                committedColsRecord
              ),
              categoryColumns: nextCategoryColumns
            };
          }

          if (!beforeGame) return prev;

          const prevTarget = prev.games.find((g) => g.id === diff.id) ?? null;
          const prevTargetCat = prevTarget ? getCategory(prevTarget) : null;

          const nextGames = prev.games.map((g) => {
            if (g.id !== diff.id) return g;
            const copy = structuredClone(g);
            switch (diff.kind) {
              case "mod-title":
                copy.title = beforeGame.title;
                break;
              case "mod-progress":
                copy.progress = beforeGame.progress;
                copy.priority = beforeGame.priority;
                break;
              case "mod-priority":
                if (copy.progress === 0) copy.priority = beforeGame.priority;
                break;
              case "mod-platforms":
                copy.platforms = [...beforeGame.platforms];
                break;
              case "mod-note":
                copy.note = beforeGame.note;
                break;
              case "mod-cover":
                copy.cover = beforeGame.cover;
                break;
              case "child-add": {
                if (
                  diff.childId &&
                  !copy.children.some((c) => c.id === diff.childId)
                ) {
                  const childIdx = beforeGame.children.findIndex(
                    (c) => c.id === diff.childId
                  );
                  const child =
                    childIdx !== -1 ? beforeGame.children[childIdx] : null;
                  if (child) {
                    copy.children.splice(
                      Math.min(childIdx, copy.children.length),
                      0,
                      structuredClone(child)
                    );
                  }
                }
                break;
              }
              case "child-del":
                if (diff.childId) {
                  copy.children = copy.children.filter(
                    (c) => c.id !== diff.childId
                  );
                }
                break;
              case "child-rename": {
                const prevChild = beforeGame.children.find(
                  (c) => c.id === diff.childId
                );
                const currChild = copy.children.find(
                  (c) => c.id === diff.childId
                );
                if (prevChild && currChild) currChild.title = prevChild.title;
                break;
              }
              case "child-progress": {
                const prevChild = beforeGame.children.find(
                  (c) => c.id === diff.childId
                );
                const currChild = copy.children.find(
                  (c) => c.id === diff.childId
                );
                if (prevChild && currChild) {
                  currChild.progress = prevChild.progress;
                }
                break;
              }
            }
            return copy;
          });

          const reconciled = reconcileCategoryColumns(
            prev.categoryColumns,
            nextGames
          );
          const redoneGame = nextGames.find((g) => g.id === diff.id) ?? null;
          const redoneCat = redoneGame ? getCategory(redoneGame) : null;
          const nextCategoryColumns =
            redoneGame &&
            redoneCat &&
            beforeGamePos &&
            beforeGameCat === redoneCat &&
            prevTargetCat !== redoneCat
              ? {
                  ...reconciled,
                  [redoneCat]: placeCardInColumns(
                    reconciled[redoneCat],
                    redoneGame.id,
                    beforeGamePos.colIndex,
                    beforeGamePos.rowIndex
                  )
                }
              : reconciled;
          return {
            games: nextGames,
            manualColumns: syncManualColumnsWithBoard(
              prev.manualColumns,
              nextCategoryColumns,
              nextGames,
              committedColsRecord
            ),
            categoryColumns: nextCategoryColumns
          };
        });
      };

      const label =
        diff.kind === "add"
          ? `新增《${diff.title}》`
          : diff.kind === "del"
            ? `删除《${diff.title}》`
            : `${diff.title} · ${diff.detail}`;
      showToast(`已撤回：${label}`, redoRevert, 5500, { undoLabel: "恢复" });
    },
    [showToast]
  );

  const discardAllChanges = useCallback(() => {
    const base = committedBaseRef.current;
    const restoredGames = structuredClone(base.games);
    const restoredManual = cloneManualColumnsRecord(base.manualColumns);
    boardEpochRef.current += 1;
    diffRecencyRef.current.clear();
    setBoardState({
      games: restoredGames,
      manualColumns: restoredManual,
      categoryColumns: buildAllCategoryColumns(restoredGames, restoredManual)
    });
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
      showToast(apiErr.message, undefined, 4500, { tone: "error" });
      return { ok: false, error: apiErr };
    }

    const epoch = sessionEpochRef.current;
    const commitId = commitSeqRef.current + 1;
    commitSeqRef.current = commitId;
    const snapshotConfig = repoConfigRef.current;
    const snapshotBoard = boardStateRef.current;
    const committedUndoIds = new Set(undoStackRef.current.map((e) => e.id));

    committingRef.current = true;
    setCommitting(true);
    setConflictMessage(null);

    try {
      const result = await commitGamesDocument({
        config: snapshotConfig,
        token: tokenRef.current,
        games: snapshotBoard.games,
        columns: snapshotBoard.manualColumns,
        sha: shaRef.current,
        message: buildCommitMessage(currentDiffs)
      });

      if (sessionEpochRef.current !== epoch) {
        if (!isUnlockedRef.current) {
          clearGamesCache(snapshotConfig);
        }
        return { ok: false };
      }

      const committedCols = normalizeManualColumns(
        result.document.columns,
        result.document.games
      );
      boardEpochRef.current += 1;
      setCommittedBase({
        games: structuredClone(result.document.games),
        manualColumns: cloneManualColumnsRecord(committedCols)
      });
      setSha(result.sha);
      setUndoStack((prev) => prev.filter((e) => !committedUndoIds.has(e.id)));
      setConflictMessage(null);
      notifiedRemoteShaRef.current = null;
      showToast(
        `已提交 ${currentDiffs.length} 处改动到 GitHub`,
        undefined,
        3600,
        { tone: "success" }
      );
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
      showToast(apiErr.message, undefined, 5500, { tone: "error" });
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
      hydrateFromDocument(remote.document);
      setSha(remote.sha);
      setUndoStack([]);
      setConflictMessage(null);
      notifiedRemoteShaRef.current = null;
      showToast("已拉取远程最新数据，可继续编辑", undefined, 3200, {
        tone: "success"
      });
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
      showToast(message, undefined, 4500, { tone: "error" });
    } finally {
      if (syncAbortRef.current === ctrl) {
        syncAbortRef.current = null;
        pullingRemoteRef.current = false;
        setPullingRemote(false);
      }
    }
  }, [hydrateFromDocument, showToast]);

  return {
    repoConfig,
    autoDetectedRepo,
    hasCustomRepo,
    committedGames: committedBase.games,
    games: boardState.games,
    categoryColumns: boardState.categoryColumns,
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
    setGamePriority,
    setChildProgress,
    addChildToGame,
    renameChild,
    moveCardInCategory,
    deleteGameWithUndo,
    deleteChildWithUndo,
    applyUndoEntry,
    revertDiff,
    discardAllChanges,
    commitChanges,
    pullRemoteLatest
  };
}
