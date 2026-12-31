import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { MANUAL_COLUMN_COUNT, buildSections } from "../domain/status";
import { useColumnCount } from "../hooks/useColumnCount";
import type {
  CategoryColumnsMap,
  ColumnDropTarget,
  FiniteProgress,
  GameCategory,
  GameItem,
  PriorityLevel,
  StatusFilterId
} from "../types/game";
import { GameCard } from "./GameCard";
import { ChevronIcon, InfinityIcon } from "./PlatformIcon";

interface MasonryBoardProps {
  games: readonly GameItem[];
  totalCount: number;
  loading: boolean;
  statusFilter: StatusFilterId;
  hasActiveFilters: boolean;
  hasSubsetFilter: boolean;
  search: string;
  isUnlocked: boolean;
  categoryColumns: CategoryColumnsMap;
  highlightedGameId: string | null;
  highlightedCategory: GameCategory | null;
  collapsedSections: Record<string, boolean>;
  onToggleSection: (sectionId: string) => void;
  onMoveCardInCategory: (
    category: GameCategory,
    draggedId: string,
    target: ColumnDropTarget
  ) => void;
  onOpenCreate: () => void;
  onOpenEdit: (gameId: string) => void;
  onSelectProgress: (gameId: string, progress: FiniteProgress) => void;
  onToggleEndless: (gameId: string) => void;
  onSelectPriority: (gameId: string, priority: PriorityLevel) => void;
  onSelectChildProgress: (
    gameId: string,
    childId: string,
    progress: FiniteProgress
  ) => void;
}

interface DragState {
  gameId: string;
  category: GameCategory;
}

type VisualDropTarget =
  | {
      category: GameCategory;
      kind: "card";
      visColIndex: number;
      targetId: string;
      position: "before" | "after";
    }
  | {
      category: GameCategory;
      kind: "column-end";
      visColIndex: number;
      canonicalColIndex: number;
    };

interface DisplayColumn {
  visColIndex: number;
  canonicalColIndex: number;
  items: GameItem[];
}

export function buildDisplayColumns(
  sectionItems: readonly GameItem[],
  categoryCols: readonly (readonly string[])[] | undefined,
  colCount: number,
  collapseEmpty: boolean
): DisplayColumn[] {
  const byId = new Map(sectionItems.map((g) => [g.id, g]));
  const placed = new Set<string>();
  const canonical: GameItem[][] = Array.from(
    { length: MANUAL_COLUMN_COUNT },
    (_, c) => {
      const ids = categoryCols?.[c] ?? [];
      const list: GameItem[] = [];
      for (const id of ids) {
        const item = byId.get(id);
        if (item && !placed.has(id)) {
          placed.add(id);
          list.push(item);
        }
      }
      return list;
    }
  );

  // Fallback for any item not present in categoryCols
  for (const item of sectionItems) {
    if (!placed.has(item.id)) {
      placed.add(item.id);
      canonical[0]?.push(item);
    }
  }

  let display: DisplayColumn[];
  if (colCount >= MANUAL_COLUMN_COUNT) {
    display = canonical.map((items, idx) => ({
      visColIndex: idx,
      canonicalColIndex: idx,
      items
    }));
  } else if (colCount === 3) {
    const col2 = canonical[2] ?? [];
    const col3 = canonical[3] ?? [];
    display = [
      { visColIndex: 0, canonicalColIndex: 0, items: canonical[0] ?? [] },
      { visColIndex: 1, canonicalColIndex: 1, items: canonical[1] ?? [] },
      {
        visColIndex: 2,
        canonicalColIndex: col3.length > 0 ? 3 : 2,
        items: [...col2, ...col3]
      }
    ];
  } else if (colCount === 2) {
    const col0 = canonical[0] ?? [];
    const col1 = canonical[1] ?? [];
    const col2 = canonical[2] ?? [];
    const col3 = canonical[3] ?? [];
    display = [
      {
        visColIndex: 0,
        canonicalColIndex: col1.length > 0 ? 1 : 0,
        items: [...col0, ...col1]
      },
      {
        visColIndex: 1,
        canonicalColIndex: col3.length > 0 ? 3 : 2,
        items: [...col2, ...col3]
      }
    ];
  } else {
    const lastNonEmptyCol =
      (canonical[3]?.length ?? 0) > 0
        ? 3
        : (canonical[2]?.length ?? 0) > 0
          ? 2
          : (canonical[1]?.length ?? 0) > 0
            ? 1
            : 0;
    display = [
      {
        visColIndex: 0,
        canonicalColIndex: lastNonEmptyCol,
        items: canonical.flat()
      }
    ];
  }

  if (collapseEmpty) {
    const nonEmpty = display.filter((c) => c.items.length > 0);
    if (nonEmpty.length > 0 && nonEmpty.length < display.length) {
      const empty = display.filter((c) => c.items.length === 0);
      return [...nonEmpty, ...empty].map((col, idx) => ({
        ...col,
        visColIndex: idx
      }));
    }
  }

  return display;
}

export function MasonryBoard({
  games,
  totalCount,
  loading,
  statusFilter,
  hasActiveFilters,
  hasSubsetFilter,
  search,
  isUnlocked,
  categoryColumns,
  highlightedGameId,
  highlightedCategory,
  collapsedSections,
  onToggleSection,
  onMoveCardInCategory,
  onOpenCreate,
  onOpenEdit,
  onSelectProgress,
  onToggleEndless,
  onSelectPriority,
  onSelectChildProgress
}: MasonryBoardProps) {
  const boardRef = useRef<HTMLElement>(null);
  const sectionRefs = useRef<Partial<Record<GameCategory, HTMLElement | null>>>(
    {}
  );
  const colCount = useColumnCount(boardRef);

  const [dragged, setDragged] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<VisualDropTarget | null>(null);

  const sections = useMemo(
    () => buildSections(games, statusFilter),
    [games, statusFilter]
  );

  useEffect(() => {
    if (highlightedCategory) {
      sectionRefs.current[highlightedCategory]?.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }
  }, [highlightedCategory]);

  const clearDragState = useCallback(() => {
    setDragged(null);
    setDropTarget(null);
  }, []);

  const handleDragStartCard = useCallback(
    (category: GameCategory) =>
      (e: DragEvent<HTMLElement>, gameId: string) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", gameId);
        setDragged({ gameId, category });
        setDropTarget(null);
      },
    []
  );

  const resolveCardDropPosition = (
    e: DragEvent<HTMLDivElement>,
    colItems: readonly GameItem[],
    draggedId: string,
    targetGameId: string
  ): "before" | "after" | null => {
    if (draggedId === targetGameId) return null;

    const rect = e.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      e.clientY < rect.top + rect.height / 2 ? "before" : "after";

    // No-op check within the same column (card is already immediately adjacent here)
    const draggedIdx = colItems.findIndex((g) => g.id === draggedId);
    const targetIdx = colItems.findIndex((g) => g.id === targetGameId);
    if (draggedIdx !== -1 && targetIdx !== -1) {
      if (position === "before" && draggedIdx === targetIdx - 1) return null;
      if (position === "after" && draggedIdx === targetIdx + 1) return null;
    }

    return position;
  };

  const handleSlotDragOver = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory,
    visColIndex: number,
    colItems: readonly GameItem[],
    targetGameId: string
  ) => {
    if (!dragged || dragged.category !== category) return;

    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";

    const position = resolveCardDropPosition(
      e,
      colItems,
      dragged.gameId,
      targetGameId
    );
    if (!position) {
      if (dropTarget) setDropTarget(null);
      return;
    }

    setDropTarget((prev) =>
      prev &&
      prev.kind === "card" &&
      prev.category === category &&
      prev.targetId === targetGameId &&
      prev.position === position
        ? prev
        : {
            category,
            kind: "card",
            visColIndex,
            targetId: targetGameId,
            position
          }
    );
  };

  const handleSlotDrop = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory,
    colItems: readonly GameItem[],
    targetGameId: string
  ) => {
    if (!dragged || dragged.category !== category) {
      clearDragState();
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const position =
      dropTarget?.kind === "card" &&
      dropTarget.category === category &&
      dropTarget.targetId === targetGameId
        ? dropTarget.position
        : resolveCardDropPosition(e, colItems, dragged.gameId, targetGameId);

    const draggedId = dragged.gameId;
    clearDragState();
    if (position) {
      onMoveCardInCategory(category, draggedId, {
        kind: "card",
        targetId: targetGameId,
        position
      });
    }
  };

  const handleColumnDragOver = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory,
    col: DisplayColumn
  ) => {
    if (!dragged || dragged.category !== category) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";

    if (col.items.length === 0) {
      setDropTarget((prev) =>
        prev &&
        prev.kind === "column-end" &&
        prev.category === category &&
        prev.visColIndex === col.visColIndex
          ? prev
          : {
              category,
              kind: "column-end",
              visColIndex: col.visColIndex,
              canonicalColIndex: col.canonicalColIndex
            }
      );
      return;
    }

    // Check if pointer is below the last card in this column (empty tail area)
    const slots = e.currentTarget.querySelectorAll<HTMLElement>(
      ":scope > .masonry-card-slot"
    );
    const lastSlot = slots[slots.length - 1];
    const firstSlot = slots[0];

    if (lastSlot && e.clientY >= lastSlot.getBoundingClientRect().bottom) {
      const lastItem = col.items[col.items.length - 1];
      if (lastItem?.id === dragged.gameId) {
        if (dropTarget) setDropTarget(null);
        return;
      }
      setDropTarget((prev) =>
        prev &&
        prev.kind === "column-end" &&
        prev.category === category &&
        prev.visColIndex === col.visColIndex
          ? prev
          : {
              category,
              kind: "column-end",
              visColIndex: col.visColIndex,
              canonicalColIndex: col.canonicalColIndex
            }
      );
      return;
    }

    if (firstSlot && e.clientY <= firstSlot.getBoundingClientRect().top) {
      const firstItem = col.items[0];
      if (!firstItem || firstItem.id === dragged.gameId) {
        if (dropTarget) setDropTarget(null);
        return;
      }
      setDropTarget((prev) =>
        prev &&
        prev.kind === "card" &&
        prev.category === category &&
        prev.targetId === firstItem.id &&
        prev.position === "before"
          ? prev
          : {
              category,
              kind: "card",
              visColIndex: col.visColIndex,
              targetId: firstItem.id,
              position: "before"
            }
      );
      return;
    }

    // Pointer is in an inter-card gap within this column: snap cleanly to that gap
    for (let i = 1; i < slots.length; i += 1) {
      const slot = slots[i];
      if (!slot) continue;
      if (e.clientY < slot.getBoundingClientRect().top) {
        const prevItem = col.items[i - 1];
        const nextItem = col.items[i];
        if (
          !nextItem ||
          prevItem?.id === dragged.gameId ||
          nextItem.id === dragged.gameId
        ) {
          if (dropTarget) setDropTarget(null);
          return;
        }
        setDropTarget((prev) =>
          prev &&
          prev.kind === "card" &&
          prev.category === category &&
          prev.targetId === nextItem.id &&
          prev.position === "before"
            ? prev
            : {
                category,
                kind: "card",
                visColIndex: col.visColIndex,
                targetId: nextItem.id,
                position: "before"
              }
        );
        return;
      }
    }
  };

  const handleColumnDrop = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory,
    col: DisplayColumn
  ) => {
    if (!dragged || dragged.category !== category) {
      clearDragState();
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const draggedId = dragged.gameId;
    const activeTarget =
      dropTarget && dropTarget.category === category ? dropTarget : null;
    clearDragState();

    if (activeTarget?.kind === "card") {
      onMoveCardInCategory(category, draggedId, {
        kind: "card",
        targetId: activeTarget.targetId,
        position: activeTarget.position
      });
    } else if (activeTarget?.kind === "column-end") {
      onMoveCardInCategory(category, draggedId, {
        kind: "column-end",
        colIndex: activeTarget.canonicalColIndex
      });
    } else if (col.items.length === 0) {
      onMoveCardInCategory(category, draggedId, {
        kind: "column-end",
        colIndex: col.canonicalColIndex
      });
    }
  };

  const handleBoardDragOver = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory
  ) => {
    if (!dragged || dragged.category !== category) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleBoardDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    setDropTarget(null);
  };

  const handleBoardDrop = (
    e: DragEvent<HTMLDivElement>,
    category: GameCategory
  ) => {
    if (!dragged || dragged.category !== category || !dropTarget) {
      clearDragState();
      return;
    }
    e.preventDefault();
    const draggedId = dragged.gameId;
    const activeTarget = dropTarget;
    clearDragState();

    if (activeTarget.kind === "card") {
      onMoveCardInCategory(category, draggedId, {
        kind: "card",
        targetId: activeTarget.targetId,
        position: activeTarget.position
      });
    } else {
      onMoveCardInCategory(category, draggedId, {
        kind: "column-end",
        colIndex: activeTarget.canonicalColIndex
      });
    }
  };

  if (loading && totalCount === 0) {
    return (
      <main ref={boardRef}>
        <div className="empty-state">加载中...</div>
      </main>
    );
  }

  if (totalCount === 0 && !hasActiveFilters) {
    return (
      <main ref={boardRef}>
        <div className="empty-state">
          <span>
            {isUnlocked
              ? "暂无游戏记录，点击右上角「添加游戏」或按 N 开始记录"
              : "暂无游戏记录"}
          </span>
          {isUnlocked && (
            <button
              type="button"
              className="btn-outline"
              onClick={onOpenCreate}
            >
              + 添加第一款游戏
            </button>
          )}
        </div>
      </main>
    );
  }

  if (games.length === 0) {
    return (
      <main ref={boardRef}>
        <div className="empty-state">
          {search.trim() ? "没有匹配的游戏" : "当前筛选条件下暂无记录"}
        </div>
      </main>
    );
  }

  return (
    <main ref={boardRef}>
      {sections.map((sec) => {
        const collapsed =
          sec.collapsible && Boolean(collapsedSections[sec.id]);
        const isSectionDragSource = dragged?.category === sec.category;
        const isSectionDimmed =
          dragged !== null && dragged.category !== sec.category;
        const sectionDraggable = isUnlocked;
        const collapseEmpty =
          hasSubsetFilter && !isSectionDragSource && sec.items.length < colCount;
        const columns = collapsed
          ? []
          : buildDisplayColumns(
              sec.items,
              categoryColumns[sec.category],
              colCount,
              collapseEmpty
            );

        const sectionHeaderContent = sec.title ? (
          <>
            <span className="section-chip">
              <span className="section-accent-bar" aria-hidden="true" />
              {sec.isEndlessHeader && (
                <span className="endless-mark" aria-hidden="true">
                  <InfinityIcon size={14} />
                </span>
              )}
              <span className="section-title">{sec.title}</span>
              <span className="section-count">{sec.items.length}</span>
            </span>

            <span className="section-rule" aria-hidden="true" />
          </>
        ) : null;

        return (
          <section
            key={sec.id}
            ref={(el) => {
              sectionRefs.current[sec.category] = el;
            }}
            className={
              "section" +
              (isSectionDragSource ? " is-drag-active" : "") +
              (isSectionDimmed ? " is-drag-muted" : "") +
              (highlightedCategory === sec.category
                ? " is-section-highlighted"
                : "")
            }
          >
            {sec.title && (
              <div
                className={
                  `section-header is-cat-${sec.category}` +
                  (collapsed ? " is-collapsed" : "")
                }
              >
                {sec.collapsible ? (
                  <button
                    type="button"
                    className="section-toggle"
                    aria-expanded={!collapsed}
                    onClick={() => onToggleSection(sec.id)}
                  >
                    {sectionHeaderContent}

                    <span className="section-collapse-pill">
                      <span className="section-collapse-label">
                        {collapsed ? "展开" : "收起"}
                      </span>
                      <ChevronIcon collapsed={collapsed} />
                    </span>
                  </button>
                ) : (
                  <div className="section-toggle is-static">
                    {sectionHeaderContent}
                  </div>
                )}
              </div>
            )}

            {!collapsed && (
              <div
                className="masonry-board"
                onDragOver={(e) => handleBoardDragOver(e, sec.category)}
                onDragLeave={handleBoardDragLeave}
                onDrop={(e) => handleBoardDrop(e, sec.category)}
              >
                {columns.map((col) => {
                  const isDropAtColEnd =
                    isSectionDragSource &&
                    dropTarget?.kind === "column-end" &&
                    dropTarget.category === sec.category &&
                    dropTarget.visColIndex === col.visColIndex;

                  return (
                    <div
                      key={col.visColIndex}
                      className="masonry-col"
                      onDragOver={(e) =>
                        handleColumnDragOver(e, sec.category, col)
                      }
                      onDrop={(e) => handleColumnDrop(e, sec.category, col)}
                    >
                      {col.items.length === 0 && isSectionDragSource && (
                        <div className="masonry-col-empty-zone">
                          {isDropAtColEnd && (
                            <div
                              className="drop-indicator is-empty-col"
                              aria-hidden="true"
                            />
                          )}
                          <span>拖放到第 {col.visColIndex + 1} 列</span>
                        </div>
                      )}

                      {col.items.map((game) => {
                        const isCardTarget =
                          isSectionDragSource &&
                          dropTarget?.kind === "card" &&
                          dropTarget.category === sec.category &&
                          dropTarget.targetId === game.id;
                        const showTopLine =
                          isCardTarget && dropTarget.position === "before";
                        const showBottomLine =
                          isCardTarget && dropTarget.position === "after";

                        return (
                          <div
                            key={game.id}
                            className="masonry-card-slot"
                            onDragOver={(e) =>
                              handleSlotDragOver(
                                e,
                                sec.category,
                                col.visColIndex,
                                col.items,
                                game.id
                              )
                            }
                            onDrop={(e) =>
                              handleSlotDrop(e, sec.category, col.items, game.id)
                            }
                          >
                            {showTopLine && (
                              <div
                                className="drop-indicator is-top"
                                aria-hidden="true"
                              />
                            )}
                            <GameCard
                              game={game}
                              isUnlocked={isUnlocked}
                              canDrag={sectionDraggable}
                              isDragging={dragged?.gameId === game.id}
                              isHighlighted={highlightedGameId === game.id}
                              onDragStartCard={handleDragStartCard(sec.category)}
                              onDragEndCard={clearDragState}
                              onOpenEdit={onOpenEdit}
                              onSelectProgress={onSelectProgress}
                              onToggleEndless={onToggleEndless}
                              onSelectPriority={onSelectPriority}
                              onSelectChildProgress={onSelectChildProgress}
                            />
                            {showBottomLine && (
                              <div
                                className="drop-indicator is-bottom"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        );
                      })}

                      {isSectionDragSource && col.items.length > 0 && (
                        <div className="masonry-col-tail">
                          {isDropAtColEnd && (
                            <div
                              className="drop-indicator is-tail"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </main>
  );
}
