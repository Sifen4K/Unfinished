import { useMemo, useRef } from "react";
import { buildSections, estimateCardHeight } from "../domain/status";
import { useColumnCount } from "../hooks/useColumnCount";
import type { FiniteProgress, GameItem, StatusFilterId } from "../types/game";
import { GameCard } from "./GameCard";
import { ChevronIcon, InfinityIcon } from "./PlatformIcon";

interface MasonryBoardProps {
  games: readonly GameItem[];
  totalCount: number;
  loading: boolean;
  statusFilter: StatusFilterId;
  hasActiveFilters: boolean;
  search: string;
  isUnlocked: boolean;
  collapsedSections: Record<string, boolean>;
  onToggleSection: (sectionId: string) => void;
  onOpenCreate: () => void;
  onOpenEdit: (gameId: string) => void;
  onSelectProgress: (gameId: string, progress: FiniteProgress) => void;
  onToggleEndless: (gameId: string) => void;
  onSelectChildProgress: (
    gameId: string,
    childId: string,
    progress: FiniteProgress
  ) => void;
}

function distributeToColumns(
  items: readonly GameItem[],
  colCount: number
): GameItem[][] {
  const columns: GameItem[][] = Array.from({ length: colCount }, () => []);
  const heights: number[] = Array.from({ length: colCount }, () => 0);

  for (let idx = 0; idx < items.length; idx += 1) {
    const game = items[idx];
    if (!game) continue;

    let targetCol = 0;
    if (idx < colCount) {
      targetCol = idx;
    } else {
      let minH = heights[0] ?? 0;
      for (let c = 1; c < colCount; c += 1) {
        const h = heights[c] ?? 0;
        if (h < minH) {
          minH = h;
          targetCol = c;
        }
      }
    }

    columns[targetCol]?.push(game);
    heights[targetCol] = (heights[targetCol] ?? 0) + estimateCardHeight(game) + 8;
  }

  return columns;
}

export function MasonryBoard({
  games,
  totalCount,
  loading,
  statusFilter,
  hasActiveFilters,
  search,
  isUnlocked,
  collapsedSections,
  onToggleSection,
  onOpenCreate,
  onOpenEdit,
  onSelectProgress,
  onToggleEndless,
  onSelectChildProgress
}: MasonryBoardProps) {
  const boardRef = useRef<HTMLElement>(null);
  const colCount = useColumnCount(boardRef);

  const sections = useMemo(
    () => buildSections(games, statusFilter),
    [games, statusFilter]
  );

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
              ? "暂无游戏记录，点击右上角「+ 添加」或按 N 开始记录"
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
        const columns = collapsed
          ? []
          : distributeToColumns(sec.items, colCount);

        return (
          <section key={sec.id} className="section">
            {sec.title && (
              <div className="section-header">
                <button
                  type="button"
                  className="section-toggle"
                  aria-expanded={sec.collapsible ? !collapsed : undefined}
                  onClick={() => {
                    if (sec.collapsible) onToggleSection(sec.id);
                  }}
                >
                  {sec.collapsible && <ChevronIcon collapsed={collapsed} />}
                  {sec.isEndlessHeader && (
                    <span className="endless-mark">
                      <InfinityIcon size={13} />
                    </span>
                  )}
                  <span>{sec.title}</span>
                  <span className="section-count">{sec.items.length}</span>
                </button>
              </div>
            )}

            {!collapsed && (
              <div className="masonry-board">
                {columns.map((colItems, colIndex) => (
                  <div key={colIndex} className="masonry-col">
                    {colItems.map((game) => (
                      <GameCard
                        key={game.id}
                        game={game}
                        isUnlocked={isUnlocked}
                        onOpenEdit={onOpenEdit}
                        onSelectProgress={onSelectProgress}
                        onToggleEndless={onToggleEndless}
                        onSelectChildProgress={onSelectChildProgress}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </main>
  );
}
