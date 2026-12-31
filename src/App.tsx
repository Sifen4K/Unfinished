import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthDialog } from "./components/AuthDialog";
import { CommitBar } from "./components/CommitBar";
import { FilterToolbar } from "./components/FilterToolbar";
import { GameDialog } from "./components/GameDialog";
import { MasonryBoard } from "./components/MasonryBoard";
import { Toast } from "./components/Toast";
import { TopBar } from "./components/TopBar";
import { UnlockGate } from "./components/UnlockGate";
import {
  getCategory,
  matchesPlatformAndSearch,
  matchesStatusFilter
} from "./domain/status";
import { useGameStore } from "./hooks/useGameStore";
import type {
  DeviceFilterId,
  DiffItem,
  FiniteProgress,
  GameCategory,
  GameItem,
  GameProgress,
  PcStoreFilterId,
  PlatformPreset,
  PriorityLevel,
  StatusFilterId,
  SubFilterId
} from "./types/game";

function getDefaultPlatformForCreate(
  device: DeviceFilterId,
  pcStore: PcStoreFilterId
): PlatformPreset {
  if (device === "PC") {
    return (pcStore === "all" ? "PC · Steam" : `PC · ${pcStore}`) as PlatformPreset;
  }
  if (device !== "all") return device;
  return "PC · Steam";
}

function getDefaultProgressForCreate(
  statusFilter: StatusFilterId,
  subFilter: SubFilterId
): GameProgress {
  if (statusFilter === "endless") return "endless";
  if (statusFilter === "done") return 100;
  if (statusFilter === "playing") {
    if (subFilter === "25" || subFilter === "50" || subFilter === "75") {
      return Number(subFilter) as FiniteProgress;
    }
    return 25;
  }
  return 0;
}

function getDefaultPriorityForCreate(
  statusFilter: StatusFilterId,
  subFilter: SubFilterId
): PriorityLevel {
  if (statusFilter === "unstarted") {
    if (subFilter === "p1") return 1;
    if (subFilter === "p2") return 2;
    if (subFilter === "p3") return 3;
  }
  return null;
}

export function App() {
  const store = useGameStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilterId>("all");
  const [subFilter, setSubFilter] = useState<SubFilterId>("all");
  const [device, setDevice] = useState<DeviceFilterId>("all");
  const [pcStore, setPcStore] = useState<PcStoreFilterId>("all");
  const [search, setSearch] = useState("");
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >({});

  const [gameDialogMode, setGameDialogMode] = useState<
    "create" | "edit" | null
  >(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [createSeed, setCreateSeed] = useState<GameItem | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [activeModalEl, setActiveModalEl] = useState<HTMLDialogElement | null>(
    null
  );
  const [highlightedGameId, setHighlightedGameId] = useState<string | null>(
    null
  );
  const [highlightedCategory, setHighlightedCategory] =
    useState<GameCategory | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const highlightRafRef = useRef<number | null>(null);

  const cancelHighlightSchedule = useCallback(() => {
    if (highlightRafRef.current !== null) {
      window.cancelAnimationFrame(highlightRafRef.current);
      highlightRafRef.current = null;
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const handleModalOpen = useCallback((dialog: HTMLDialogElement) => {
    setActiveModalEl(dialog);
  }, []);

  const handleModalClose = useCallback((dialog: HTMLDialogElement) => {
    setActiveModalEl((prev) => (prev === dialog ? null : prev));
  }, []);

  const scopedGames = useMemo(
    () =>
      store.games.filter((g) =>
        matchesPlatformAndSearch(g, { device, pcStore, search })
      ),
    [store.games, device, pcStore, search]
  );

  const visibleGames = useMemo(
    () =>
      scopedGames.filter((g) =>
        matchesStatusFilter(g, statusFilter, subFilter)
      ),
    [scopedGames, statusFilter, subFilter]
  );

  const editingGame = useMemo(() => {
    if (gameDialogMode === "create") return createSeed;
    if (gameDialogMode === "edit" && editingId) {
      return store.games.find((g) => g.id === editingId) ?? null;
    }
    return null;
  }, [gameDialogMode, createSeed, editingId, store.games]);

  const closeGameDialog = useCallback(() => {
    setGameDialogMode(null);
    setEditingId(null);
    setCreateSeed(null);
  }, []);

  const openCreateDialog = useCallback(() => {
    if (!store.isUnlocked) return;
    setCreateSeed({
      id: crypto.randomUUID(),
      title: "",
      cover: null,
      platforms: [getDefaultPlatformForCreate(device, pcStore)],
      progress: getDefaultProgressForCreate(statusFilter, subFilter),
      priority: getDefaultPriorityForCreate(statusFilter, subFilter),
      note: "",
      children: []
    });
    setEditingId(null);
    setGameDialogMode("create");
  }, [store.isUnlocked, device, pcStore, statusFilter, subFilter]);

  const openEditDialog = useCallback(
    (gameId: string) => {
      if (!store.isUnlocked) return;
      setCreateSeed(null);
      setEditingId(gameId);
      setGameDialogMode("edit");
    },
    [store.isUnlocked]
  );

  // Close dialogs and clear ephemeral search/filter state cleanly on lock
  useEffect(() => {
    if (!store.isUnlocked) {
      if (gameDialogMode !== null) closeGameDialog();
      if (authDialogOpen) setAuthDialogOpen(false);
      setActiveModalEl(null);
      setStatusFilter("all");
      setSubFilter("all");
      setDevice("all");
      setPcStore("all");
      setSearch("");
      setCollapsedSections({});
      cancelHighlightSchedule();
      setHighlightedGameId(null);
      setHighlightedCategory(null);
    } else if (gameDialogMode === "edit" && !editingGame) {
      closeGameDialog();
    }
  }, [
    store.isUnlocked,
    gameDialogMode,
    authDialogOpen,
    editingGame,
    closeGameDialog,
    cancelHighlightSchedule
  ]);

  // Global keyboard shortcuts (active only when unlocked)
  useEffect(() => {
    if (!store.isUnlocked) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName;
      const typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(activeEl?.isContentEditable);

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        !e.repeat &&
        e.key.toLowerCase() === "z" &&
        !typing &&
        !authDialogOpen &&
        gameDialogMode !== "create"
      ) {
        if (store.undoStack.length > 0) {
          e.preventDefault();
          store.applyUndoEntry();
        }
        return;
      }

      const anyDialogOpen = gameDialogMode !== null || authDialogOpen;
      if (anyDialogOpen) return;

      if (e.key === "Escape" && search) {
        setSearch("");
        return;
      }

      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        openCreateDialog();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    store.isUnlocked,
    store.undoStack.length,
    store.applyUndoEntry,
    gameDialogMode,
    authDialogOpen,
    search,
    openCreateDialog
  ]);

  useEffect(() => {
    return () => {
      cancelHighlightSchedule();
    };
  }, [cancelHighlightSchedule]);

  const handleLocateDiff = useCallback(
    (diff: DiffItem) => {
      cancelHighlightSchedule();

      if (diff.type === "order" && diff.category) {
        const category = diff.category;
        const hasVisibleInCategory = scopedGames.some(
          (g) => getCategory(g) === category
        );
        if (!hasVisibleInCategory) {
          store.showToast(`「${diff.title}」分组当前被筛选条件隐藏`);
          return;
        }
        const secId = `sec-${category}`;
        setCollapsedSections((prev) =>
          prev[secId] ? { ...prev, [secId]: false } : prev
        );
        if (statusFilter !== "all" && statusFilter !== category) {
          setStatusFilter(category);
          setSubFilter("all");
        }
        setHighlightedGameId(null);
        setHighlightedCategory(null);
        highlightRafRef.current = window.requestAnimationFrame(() => {
          highlightRafRef.current = null;
          setHighlightedCategory(category);
          highlightTimerRef.current = window.setTimeout(() => {
            highlightTimerRef.current = null;
            setHighlightedCategory(null);
          }, 1400);
        });
        return;
      }

      const visible = visibleGames.find((g) => g.id === diff.id);
      if (!visible) {
        store.showToast(`《${diff.title}》当前被筛选条件隐藏`);
        return;
      }

      const cat = getCategory(visible);
      const secId = `sec-${cat}`;
      setCollapsedSections((prev) =>
        prev[secId] ? { ...prev, [secId]: false } : prev
      );
      setHighlightedCategory(null);
      setHighlightedGameId(null);
      highlightRafRef.current = window.requestAnimationFrame(() => {
        highlightRafRef.current = null;
        setHighlightedGameId(diff.id);
        highlightTimerRef.current = window.setTimeout(() => {
          highlightTimerRef.current = null;
          setHighlightedGameId(null);
        }, 1600);
      });
    },
    [
      cancelHighlightSchedule,
      scopedGames,
      statusFilter,
      visibleGames,
      store.showToast
    ]
  );

  const handleCommit = async () => {
    const result = await store.commitChanges();
    if (!result.ok && result.error?.code === "UNAUTHORIZED") {
      setAuthDialogOpen(true);
    }
  };

  // Unauthenticated state: render ONLY the minimal unlock gate (zero list/data visibility)
  if (!store.isUnlocked) {
    return (
      <>
        <UnlockGate
          checkingAuth={store.checkingAuth}
          repoConfig={store.repoConfig}
          hasCustomRepo={store.hasCustomRepo}
          onUnlock={store.unlockWithToken}
        />
        <Toast toast={store.toast} onDismiss={store.dismissToast} />
      </>
    );
  }

  const hasSubsetFilter =
    subFilter !== "all" ||
    device !== "all" ||
    pcStore !== "all" ||
    Boolean(search.trim());
  const hasActiveFilters = statusFilter !== "all" || hasSubsetFilter;

  return (
    <>
      <div className="shell">
        <div className="command-deck">
          <TopBar
            totalCount={store.games.length}
            isCreateOpen={gameDialogMode === "create"}
            isLocalPreview={store.isLocalPreview}
            onToggleCreate={() => {
              if (gameDialogMode === "create") closeGameDialog();
              else openCreateDialog();
            }}
            onOpenAuth={() => setAuthDialogOpen(true)}
          />

          <FilterToolbar
            scopedGames={scopedGames}
            totalCount={store.games.length}
            visibleCount={visibleGames.length}
            hasActiveFilters={hasActiveFilters}
            statusFilter={statusFilter}
            subFilter={subFilter}
            device={device}
            pcStore={pcStore}
            search={search}
            searchInputRef={searchInputRef}
            onSelectStatus={(next) => {
              setStatusFilter(next);
              setSubFilter("all");
            }}
            onSelectSubFilter={setSubFilter}
            onSelectDevice={(next) => {
              setDevice(next);
              if (next !== "PC") setPcStore("all");
            }}
            onSelectPcStore={setPcStore}
            onSearchChange={setSearch}
            onClearSearch={() => {
              setSearch("");
              searchInputRef.current?.focus();
            }}
            onResetFilters={() => {
              setStatusFilter("all");
              setSubFilter("all");
              setDevice("all");
              setPcStore("all");
              setSearch("");
            }}
          />
        </div>

        <MasonryBoard
          games={visibleGames}
          totalCount={store.games.length}
          loading={store.loading}
          statusFilter={statusFilter}
          hasActiveFilters={hasActiveFilters}
          hasSubsetFilter={hasSubsetFilter}
          search={search}
          isUnlocked={true}
          categoryColumns={store.categoryColumns}
          highlightedGameId={highlightedGameId}
          highlightedCategory={highlightedCategory}
          collapsedSections={collapsedSections}
          onToggleSection={(sectionId) =>
            setCollapsedSections((prev) => ({
              ...prev,
              [sectionId]: !prev[sectionId]
            }))
          }
          onMoveCardInCategory={store.moveCardInCategory}
          onOpenCreate={openCreateDialog}
          onOpenEdit={openEditDialog}
          onSelectProgress={store.setGameProgress}
          onToggleEndless={store.toggleGameEndless}
          onSelectPriority={store.setGamePriority}
          onSelectChildProgress={store.setChildProgress}
        />
      </div>

      <div className="bottom-dock">
        {!activeModalEl && (
          <Toast
            inline
            toast={store.toast}
            onDismiss={store.dismissToast}
          />
        )}

        <CommitBar
          isUnlocked={true}
          diffs={store.diffs}
          committing={store.committing}
          pullingRemote={store.pullingRemote}
          conflictMessage={store.conflictMessage}
          onRevertDiff={store.revertDiff}
          onLocateDiff={handleLocateDiff}
          onDiscardAll={() => {
            store.discardAllChanges();
            closeGameDialog();
          }}
          onCommit={() => void handleCommit()}
          onPullRemote={() => void store.pullRemoteLatest()}
        />
      </div>

      <GameDialog
        mode={gameDialogMode}
        game={editingGame}
        onClose={closeGameDialog}
        onModalOpen={handleModalOpen}
        onModalClose={handleModalClose}
        onSubmitCreate={store.addGame}
        onUpdateGame={store.updateGame}
        onSelectProgress={store.setGameProgress}
        onToggleEndless={store.toggleGameEndless}
        onSelectChildProgress={store.setChildProgress}
        onAddChild={store.addChildToGame}
        onRenameChild={store.renameChild}
        onDeleteChildWithUndo={store.deleteChildWithUndo}
        onDeleteGameWithUndo={store.deleteGameWithUndo}
        onShowToast={store.showToast}
      />

      <AuthDialog
        open={authDialogOpen}
        tokenScope={store.tokenScope}
        repoConfig={store.repoConfig}
        dirtyCount={store.diffs.length}
        isLocalPreview={store.isLocalPreview}
        onClose={() => setAuthDialogOpen(false)}
        onModalOpen={handleModalOpen}
        onModalClose={handleModalClose}
        onUnlock={store.unlockWithToken}
        onLockAndClear={() => {
          store.lockAndClear();
          closeGameDialog();
        }}
      />

      {activeModalEl && (
        <Toast
          toast={store.toast}
          portalContainer={activeModalEl}
          onDismiss={store.dismissToast}
        />
      )}
    </>
  );
}
