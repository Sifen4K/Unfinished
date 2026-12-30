import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { PLATFORM_BADGE_MAP } from "../constants/platforms";
import { getCategory, partitionCornerPlatforms } from "../domain/status";
import type { FiniteProgress, GameItem, PriorityLevel } from "../types/game";
import { CardCover } from "./CardCover";
import { EditIcon, InfinityIcon, PlatformIcon } from "./PlatformIcon";
import { PriorityBadge } from "./PriorityBadge";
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
  onSelectPriority: (gameId: string, priority: PriorityLevel) => void;
  onSelectChildProgress: (
    gameId: string,
    childId: string,
    progress: FiniteProgress
  ) => void;
}

const NON_DRAG_ZONE_SELECTOR =
  ".card-progress-area, .card-child-row, .card-edit-btn, .priority-badge, .priority-popover, button";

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
  onSelectPriority,
  onSelectChildProgress
}: GameCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const dragBlockedRef = useRef(false);
  const priorityOpenRef = useRef(false);
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  const handlePriorityOpenChange = useCallback((nextOpen: boolean) => {
    priorityOpenRef.current = nextOpen;
    setPriorityOpen(nextOpen);
  }, []);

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

  const isCardDragUiHidden = (targetEl: Element | null): boolean => {
    const cardEl = cardRef.current;
    const inNonDragZone = Boolean(targetEl?.closest(NON_DRAG_ZONE_SELECTOR));
    const hasActiveOverlayOrSlider =
      priorityOpenRef.current ||
      Boolean(cardEl?.querySelector(".priority-badge.is-open, .is-sliding"));
    const isTouchNoHover =
      typeof window !== "undefined" &&
      window.matchMedia("(hover: none)").matches;
    const isCardHovered = Boolean(cardEl?.matches(":hover"));
    return (
      !canDrag ||
      inNonDragZone ||
      hasActiveOverlayOrSlider ||
      isTouchNoHover ||
      !isCardHovered
    );
  };

  return (
    <article
      ref={cardRef}
      className={cardClass}
      draggable={canDrag && !priorityOpen}
      onPointerDownCapture={(e) => {
        const targetEl = e.target instanceof Element ? e.target : null;
        dragBlockedRef.current = isCardDragUiHidden(targetEl);
      }}
      onPointerUp={() => {
        dragBlockedRef.current = false;
      }}
      onPointerCancel={() => {
        dragBlockedRef.current = false;
      }}
      onDragStart={(e) => {
        const targetEl = e.target instanceof Element ? e.target : null;
        if (
          e.defaultPrevented ||
          dragBlockedRef.current ||
          isCardDragUiHidden(targetEl)
        ) {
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

      {canDrag && <div className="card-drag-bar" aria-hidden="true" />}

      <div className="card-head">
        <div className="card-title-wrap">
          {game.progress === "endless" && (
            <span className="endless-mark" title="长期游玩（肝硬化）">
              <InfinityIcon size={14} />
            </span>
          )}

          <span className="card-title">{game.title}</span>
        </div>

        <div className="card-head-right">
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

          {game.progress === 0 && (
            <PriorityBadge
              gameTitle={game.title}
              priority={game.priority}
              isUnlocked={isUnlocked}
              onSelectPriority={(next) => onSelectPriority(game.id, next)}
              onOpenChange={handlePriorityOpenChange}
            />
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
            <div
              key={child.id}
              className="card-child-row"
              draggable={false}
              onDragStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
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
