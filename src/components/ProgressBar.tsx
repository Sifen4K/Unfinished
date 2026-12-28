import { FINITE_LEVELS } from "../constants/platforms";
import { formatProgressLabel, stepButtonClass } from "../domain/status";
import type { FiniteProgress, GameProgress } from "../types/game";
import { InfinityIcon } from "./PlatformIcon";

interface GameProgressBarProps {
  title: string;
  progress: GameProgress;
  isUnlocked: boolean;
  onSelectProgress: (progress: FiniteProgress) => void;
  onToggleEndless: () => void;
}

export function ProgressBar({
  title,
  progress,
  isUnlocked,
  onSelectProgress,
  onToggleEndless
}: GameProgressBarProps) {
  if (!isUnlocked) {
    if (progress === "endless") {
      return (
        <div className="card-progress-area">
          <div
            className="readonly-bar-wrap"
            role="img"
            aria-label={`${title} 进度：${formatProgressLabel(progress)}`}
          >
            <div className="readonly-endless-bar" />
            <span className="readonly-mini-pct is-endless">∞</span>
          </div>
        </div>
      );
    }

    const filledCount = Math.round(progress / 25);
    const isDone = progress === 100;

    return (
      <div className="card-progress-area">
        <div
          className="readonly-bar-wrap"
          role="img"
          aria-label={`${title} 进度：${formatProgressLabel(progress)}`}
        >
          <div className="readonly-segments">
            {[1, 2, 3, 4].map((step) => {
              let cls = "readonly-seg";
              if (step <= filledCount) {
                if (isDone) {
                  cls += step === 4 ? " is-done-current" : " is-done-trail";
                } else {
                  cls +=
                    step === filledCount
                      ? " is-playing-current"
                      : " is-playing-trail";
                }
              }
              return <span key={step} className={cls} />;
            })}
          </div>
          <span
            className={
              isDone
                ? "readonly-mini-pct is-done"
                : filledCount > 0
                  ? "readonly-mini-pct is-playing"
                  : "readonly-mini-pct"
            }
          >
            {isDone ? "完" : `${progress}%`}
          </span>
        </div>
      </div>
    );
  }

  const numericProgress = typeof progress === "number" ? progress : -1;
  const isEndless = progress === "endless";
  const endlessTitle = isEndless
    ? "长期游玩（点击可取消，或直接点左侧进度）"
    : "设为长期游玩（肝硬化 ∞）";

  return (
    <div className="card-progress-area">
      <div className="level-control">
        <div
          className="level-track"
          role="group"
          aria-label={`${title} 进度等级`}
        >
          {FINITE_LEVELS.map((lvl) => (
            <button
              key={lvl.value}
              type="button"
              className={stepButtonClass("level-btn", numericProgress, lvl.value)}
              title={`设为 ${lvl.label}`}
              aria-pressed={numericProgress === lvl.value}
              onClick={(e) => {
                e.stopPropagation();
                onSelectProgress(lvl.value);
              }}
            >
              {lvl.short}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={
            isEndless ? "endless-toggle-btn is-active" : "endless-toggle-btn"
          }
          title={endlessTitle}
          aria-label={endlessTitle}
          aria-pressed={isEndless}
          onClick={(e) => {
            e.stopPropagation();
            onToggleEndless();
          }}
        >
          <InfinityIcon size={13} />
        </button>
      </div>
    </div>
  );
}

interface MiniProgressBarProps {
  title: string;
  progress: FiniteProgress;
  isUnlocked: boolean;
  onChange: (progress: FiniteProgress) => void;
}

export function MiniProgressBar({
  title,
  progress,
  isUnlocked,
  onChange
}: MiniProgressBarProps) {
  if (!isUnlocked) {
    return (
      <span
        className={
          progress === 100
            ? "readonly-mini-pct is-done"
            : progress > 0
              ? "readonly-mini-pct is-playing"
              : "readonly-mini-pct"
        }
      >
        {progress === 100 ? "完" : `${progress}%`}
      </span>
    );
  }

  return (
    <div
      className="mini-level-bar"
      role="group"
      aria-label={`${title} 进度`}
    >
      {FINITE_LEVELS.map((lvl) => (
        <button
          key={lvl.value}
          type="button"
          className={stepButtonClass("mini-step-btn", progress, lvl.value)}
          title={`${title}：设为 ${lvl.label}`}
          aria-pressed={progress === lvl.value}
          onClick={(e) => {
            e.stopPropagation();
            onChange(lvl.value);
          }}
        >
          {lvl.short}
        </button>
      ))}
    </div>
  );
}
