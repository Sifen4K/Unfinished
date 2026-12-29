import { useEffect, useRef, useState, type DragEvent } from "react";
import { PLATFORM_BADGE_MAP } from "../constants/platforms";
import { getCategory, partitionCornerPlatforms } from "../domain/status";
import type { FiniteProgress, GameItem } from "../types/game";
import { CardCover } from "./CardCover";
import { EditIcon, GripIcon, InfinityIcon, PlatformIcon } from "./PlatformIcon";
import { MiniProgressBar, ProgressBar } from "./ProgressBar";

interface GameCardProps {
  game: GameItem;
  isUnlocked: boolean;
  canDrag?: boolean;
  isDragging?: boolean;
  isHighlighted?: boolean;
  onDragStartCard?: (e: DragEvent<HTMLElement>, gameId: string) => void;
  onDragEndCard?: () => void;
  onOpenEdit: (gameId: string) => void;
  onSelectProgress: (gameId: string, progress: FiniteProgress) => void;
  onToggleEndless: (gameId: string) => void;
  onSelectChildProgress: (
    gameId: string,
    childId: string,
    progress: FiniteProgress
  ) => void;
}

export function GameCard({
  game,
  isUnlocked,
  canDrag = false,
  isDragging = false,
  isHighlighted = false,
  onDragStartCard,
  onDragEndCard,
  onOpenEdit,
  onSelectProgress,
  onToggleEndless,
  onSelectChildProgress
}: GameCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const dragBlockedRef = useRef(false);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!game.cover) {
      setFailedCoverUrl(null);
    }
  }, [game.cover]);

  useEffect(() => {
    if (isHighlighted) {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [isHighlighted]);

  const showCover = Boolean(game.cover && game.cover !== failedCoverUrl);
  const cat = getCategory(game);
  const { visible: visiblePlatforms, hidden: hiddenPlatforms } =
    partitionCornerPlatforms(game.platforms);

  const cardClass =
    "game-card" +
    (cat === "endless" ? " is-endless" : "") +
    (cat === "done" ? " is-done" : "") +
    (showCover ? " has-cover" : "") +
    (canDrag ? " is-draggable" : "") +
    (isDragging ? " is-dragging" : "") +
    (isHighlighted ? " is-highlighted" : "");

  return (
    <article
      ref={cardRef}
      className={cardClass}
      draggable={canDrag}
      onPointerDown={(e) => {
        dragBlockedRef.current =
          e.target instanceof Element &&
          Boolean(
            e.target.closest(
              ".card-progress-area, .mini-level-bar, .card-edit-btn"
            )
          );
      }}
      onPointerUp={() => {
        dragBlockedRef.current = false;
      }}
      onPointerCancel={() => {
        dragBlockedRef.current = false;
      }}
      onDragStart={(e) => {
        if (!canDrag || dragBlockedRef.current) {
          e.preventDefault();
          return;
        }
        onDragStartCard?.(e, game.id);
      }}
      onDragEnd={() => {
        dragBlockedRef.current = false;
        onDragEndCard?.();
      }}
    >
      {showCover && game.cover && (
        <CardCover
          src={game.cover}
          onError={() => setFailedCoverUrl(game.cover)}
        />
      )}

      <div className="card-head">
        <div className="card-title-wrap">
          {game.progress === "endless" && (
            <span className="endless-mark" title="长期游玩（肝硬化）">
              <InfinityIcon size={14} />
            </span>
          )}

          {isUnlocked ? (
            <button
              type="button"
              className="card-title is-editable"
              title="点击编辑详情"
              onClick={() => onOpenEdit(game.id)}
            >
              {game.title}
            </button>
          ) : (
            <span className="card-title">{game.title}</span>
          )}
        </div>

        <div className="card-head-right">
          {canDrag && (
            <span
              className="card-drag-hint"
              title="拖拽可在同类别内排序"
              aria-hidden="true"
            >
              <GripIcon />
            </span>
          )}

          {isUnlocked && (
            <button
              type="button"
              className="card-edit-btn"
              title="编辑游戏详情"
              aria-label={`编辑 ${game.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpenEdit(game.id);
              }}
            >
              <EditIcon />
            </button>
          )}

          {game.progress === 0 && game.priority !== null && (
            <span className={`priority-badge p${game.priority}`}>
              P{game.priority}
            </span>
          )}

          {game.platforms.length > 0 && (
            <div className="card-plat-corner">
              {visiblePlatforms.map((platform) => {
                const info = PLATFORM_BADGE_MAP[platform];
                return (
                  <span
                    key={platform}
                    className={`plat-tag ${info.iconKey}`}
                    title={platform}
                    aria-label={platform}
                    role="img"
                  >
                    <PlatformIcon iconKey={info.iconKey} size={14} />
                  </span>
                );
              })}
              {hiddenPlatforms.length > 0 && (
                <span
                  className="plat-tag plat-more"
                  title={hiddenPlatforms.join(" / ")}
                  aria-label={`其余 ${hiddenPlatforms.length} 个平台：${hiddenPlatforms.join("、")}`}
                  role="img"
                >
                  +{hiddenPlatforms.length}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {game.note && <div className="card-note">{game.note}</div>}

      {game.children.length > 0 && (
        <div className="card-children">
          {game.children.map((child) => (
            <div key={child.id} className="card-child-row">
              <span
                className={
                  child.progress === 100
                    ? "card-child-title is-done"
                    : "card-child-title"
                }
              >
                └ {child.title}
              </span>
              <MiniProgressBar
                title={child.title}
                progress={child.progress}
                isUnlocked={isUnlocked}
                onChange={(next) =>
                  onSelectChildProgress(game.id, child.id, next)
                }
              />
            </div>
          ))}
        </div>
      )}

      <ProgressBar
        title={game.title}
        progress={game.progress}
        isUnlocked={isUnlocked}
        onSelectProgress={(next) => onSelectProgress(game.id, next)}
        onToggleEndless={() => onToggleEndless(game.id)}
      />
    </article>
  );
}
