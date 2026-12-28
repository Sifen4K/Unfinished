import { useEffect, useState } from "react";
import { PLATFORM_BADGE_MAP } from "../constants/platforms";
import { getCategory } from "../domain/status";
import type { FiniteProgress, GameItem } from "../types/game";
import { CardCover } from "./CardCover";
import { EditIcon, InfinityIcon, PlatformIcon } from "./PlatformIcon";
import { MiniProgressBar, ProgressBar } from "./ProgressBar";

interface GameCardProps {
  game: GameItem;
  isUnlocked: boolean;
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
  onOpenEdit,
  onSelectProgress,
  onToggleEndless,
  onSelectChildProgress
}: GameCardProps) {
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!game.cover) {
      setFailedCoverUrl(null);
    }
  }, [game.cover]);
  const showCover = Boolean(game.cover && game.cover !== failedCoverUrl);
  const cat = getCategory(game);

  const cardClass =
    "game-card" +
    (cat === "endless" ? " is-endless" : "") +
    (cat === "done" ? " is-done" : "") +
    (showCover ? " has-cover" : "");

  return (
    <article className={cardClass}>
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
          {game.progress === 0 && game.priority !== null && (
            <span className={`priority-badge p${game.priority}`}>
              P{game.priority}
            </span>
          )}

          {game.platforms.map((platform) => {
            const info = PLATFORM_BADGE_MAP[platform];
            return (
              <span key={platform} className="plat-tag" title={platform}>
                <PlatformIcon iconKey={info.iconKey} size={12} />
                <span>{info.label}</span>
              </span>
            );
          })}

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
