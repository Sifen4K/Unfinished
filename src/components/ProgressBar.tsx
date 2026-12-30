import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent
} from "react";
import { FINITE_LEVELS } from "../constants/platforms";
import { formatProgressLabel } from "../domain/status";
import type { FiniteProgress, GameProgress } from "../types/game";
import { InfinityIcon } from "./PlatformIcon";

const FINITE_STEPS: readonly FiniteProgress[] = [0, 25, 50, 75, 100];

const STOP_FILL_PCT: Record<FiniteProgress, number> = {
  0: 0,
  25: 34,
  50: 56,
  75: 78,
  100: 100
};

const STOP_CENTER_PCT: Record<FiniteProgress, number> = {
  0: 6,
  25: 23,
  50: 45,
  75: 67,
  100: 89
};

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

export function ratioToFiniteProgress(ratio: number): FiniteProgress {
  if (ratio < 0.12) return 0;
  if (ratio < 0.34) return 25;
  if (ratio < 0.56) return 50;
  if (ratio < 0.78) return 75;
  return 100;
}

export function formatRestingValue(progress: GameProgress): string {
  if (progress === "endless") return "∞";
  if (progress === 100) return "完";
  return `${progress}%`;
}

interface DragPreview {
  pct: number;
  snapped: FiniteProgress;
}

interface ContinuousSliderTrackProps {
  ariaLabel: string;
  progress: GameProgress;
  compact?: boolean;
  onCommit: (next: FiniteProgress) => void;
  onSlidingChange?: (sliding: boolean) => void;
}

function ContinuousSliderTrack({
  ariaLabel,
  progress,
  compact = false,
  onCommit,
  onSlidingChange
}: ContinuousSliderTrackProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const escapeReleaseCleanupRef = useRef<(() => void) | null>(null);
  const onSlidingChangeRef = useRef(onSlidingChange);
  onSlidingChangeRef.current = onSlidingChange;

  const [drag, setDrag] = useState<DragPreview | null>(null);

  const clearSuppressTimer = useCallback(() => {
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
  }, []);

  const clearEscapeReleaseListener = useCallback(() => {
    if (escapeReleaseCleanupRef.current) {
      escapeReleaseCleanupRef.current();
      escapeReleaseCleanupRef.current = null;
    }
  }, []);

  const scheduleClearSuppressClick = useCallback(() => {
    clearSuppressTimer();
    suppressTimerRef.current = window.setTimeout(() => {
      suppressTimerRef.current = null;
      suppressClickRef.current = false;
    }, 0);
  }, [clearSuppressTimer]);

  const releaseCapture = useCallback((pointerId: number | null) => {
    if (pointerId === null) return;
    const el = trackRef.current;
    if (!el) return;
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore release errors
    }
  }, []);

  const measurePointer = (clientX: number): DragPreview => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      const fallback: FiniteProgress =
        typeof progress === "number" ? progress : 0;
      return { pct: STOP_FILL_PCT[fallback], snapped: fallback };
    }
    const ratio = clamp01((clientX - rect.left) / rect.width);
    return {
      pct: ratio * 100,
      snapped: ratioToFiniteProgress(ratio)
    };
  };

  const endDrag = useCallback(() => {
    releaseCapture(activePointerIdRef.current);
    activePointerIdRef.current = null;
    setDrag(null);
    onSlidingChangeRef.current?.(false);
  }, [releaseCapture]);

  const commitIfChanged = useCallback(
    (next: FiniteProgress) => {
      if (next !== progress) {
        onCommit(next);
      }
    },
    [onCommit, progress]
  );

  const isDragging = drag !== null;

  useEffect(() => {
    if (!isDragging) return;

    const handleWindowKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      endDrag();
      clearEscapeReleaseListener();
      const handleReleaseAfterEscape = () => {
        clearEscapeReleaseListener();
        scheduleClearSuppressClick();
      };
      window.addEventListener("pointerup", handleReleaseAfterEscape, true);
      window.addEventListener("pointercancel", handleReleaseAfterEscape, true);
      escapeReleaseCleanupRef.current = () => {
        window.removeEventListener(
          "pointerup",
          handleReleaseAfterEscape,
          true
        );
        window.removeEventListener(
          "pointercancel",
          handleReleaseAfterEscape,
          true
        );
      };
    };

    window.addEventListener("keydown", handleWindowKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown, true);
    };
  }, [
    isDragging,
    endDrag,
    clearEscapeReleaseListener,
    scheduleClearSuppressClick
  ]);

  useEffect(() => {
    return () => {
      clearSuppressTimer();
      clearEscapeReleaseListener();
      if (activePointerIdRef.current !== null) {
        releaseCapture(activePointerIdRef.current);
        activePointerIdRef.current = null;
        onSlidingChangeRef.current?.(false);
      }
    };
  }, [clearSuppressTimer, clearEscapeReleaseListener, releaseCapture]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    e.preventDefault();
    clearSuppressTimer();
    clearEscapeReleaseListener();
    suppressClickRef.current = true;
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support
    }
    const measured = measurePointer(e.clientX);
    setDrag(measured);
    onSlidingChange?.(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    setDrag(measurePointer(e.clientX));
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const measured = measurePointer(e.clientX);
    endDrag();
    scheduleClearSuppressClick();
    commitIfChanged(measured.snapped);
  };

  const handlePointerCancel = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    endDrag();
    scheduleClearSuppressClick();
  };

  const handleLostPointerCapture = () => {
    if (activePointerIdRef.current === null) return;
    endDrag();
    scheduleClearSuppressClick();
  };

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (suppressClickRef.current) {
      clearSuppressTimer();
      clearEscapeReleaseListener();
      suppressClickRef.current = false;
      return;
    }
    if (e.clientX > 0) {
      const measured = measurePointer(e.clientX);
      commitIfChanged(measured.snapped);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const currentNumeric: FiniteProgress =
      typeof progress === "number" ? progress : 0;
    const idx = FINITE_STEPS.indexOf(currentNumeric);

    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const next = FINITE_STEPS[Math.min(FINITE_STEPS.length - 1, idx + 1)]!;
      commitIfChanged(next);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const next = FINITE_STEPS[Math.max(0, idx - 1)]!;
      commitIfChanged(next);
    } else if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      commitIfChanged(0);
    } else if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      commitIfChanged(100);
    }
  };

  const isEndless = !isDragging && progress === "endless";
  const effectiveFinite: FiniteProgress | -1 = isDragging
    ? drag.snapped
    : typeof progress === "number"
      ? progress
      : -1;

  const fillPct = isDragging
    ? drag.pct
    : isEndless
      ? 100
      : STOP_FILL_PCT[effectiveFinite as FiniteProgress];

  const toneClass = isEndless
    ? "is-endless"
    : effectiveFinite === 100
      ? "is-done"
      : effectiveFinite > 0
        ? "is-playing"
        : "is-zero";

  const trackClass =
    (compact ? "slider-track is-compact" : "slider-track") +
    ` ${toneClass}` +
    (isDragging ? " is-dragging" : "");

  return (
    <div
      ref={trackRef}
      className={trackClass}
      role="slider"
      tabIndex={0}
      draggable={false}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={effectiveFinite >= 0 ? effectiveFinite : 0}
      aria-valuetext={
        isDragging
          ? formatProgressLabel(drag.snapped)
          : formatProgressLabel(progress)
      }
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handleLostPointerCapture}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div
        className="slider-fill"
        style={{ width: `${fillPct}%` }}
        aria-hidden="true"
      />

      {!isEndless &&
        (isDragging || (effectiveFinite > 0 && effectiveFinite < 100)) && (
          <div
            className="slider-thumb"
            style={{ left: `${Math.max(2, Math.min(98, fillPct))}%` }}
            aria-hidden="true"
          />
        )}

      <div className="slider-stops" aria-hidden="true">
        {FINITE_LEVELS.map((lvl) => {
          const isCurrent = effectiveFinite === lvl.value;
          const isCovered =
            !isEndless &&
            effectiveFinite > 0 &&
            (isDragging
              ? fillPct >= STOP_CENTER_PCT[lvl.value] - 2
              : lvl.value <= effectiveFinite);

          const stopClass =
            "slider-stop-label" +
            (isCurrent ? " is-current" : "") +
            (isCovered ? " is-covered" : "");

          return (
            <span
              key={lvl.value}
              className={stopClass}
              style={{ left: `${STOP_CENTER_PCT[lvl.value]}%` }}
            >
              {lvl.short}
            </span>
          );
        })}
      </div>
    </div>
  );
}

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
  const [sliding, setSliding] = useState(false);

  useEffect(() => {
    if (!isUnlocked) {
      setSliding(false);
    }
  }, [isUnlocked]);

  const isEndless = progress === "endless";
  const isDone = progress === 100;
  const isPlaying =
    typeof progress === "number" && progress > 0 && progress < 100;
  const restFillPct = isEndless ? 100 : progress;
  const restLabelPct = isEndless ? 100 : progress;
  const restAlignClass =
    restLabelPct === 0
      ? "is-start"
      : restLabelPct === 100
        ? "is-end"
        : "is-mid";

  const restToneClass = isEndless
    ? "is-endless"
    : isDone
      ? "is-done"
      : isPlaying
        ? "is-playing"
        : "is-zero";

  const endlessLabel = isEndless
    ? "长期游玩（点击可取消，或拖动左侧滑块）"
    : "设为长期游玩（肝硬化 ∞）";

  return (
    <div
      className={
        "card-progress-area" +
        (isUnlocked ? " is-interactive" : "") +
        (isUnlocked && sliding ? " is-sliding" : "")
      }
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className={`progress-rest ${restToneClass}`}
        role={!isUnlocked ? "img" : undefined}
        aria-label={
          !isUnlocked
            ? `${title} 进度：${formatProgressLabel(progress)}`
            : undefined
        }
        aria-hidden={isUnlocked ? true : undefined}
      >
        <div className="progress-rest-label-row">
          <span
            className={`progress-rest-value ${restToneClass} ${restAlignClass}`}
            style={{ left: `${restLabelPct}%` }}
          >
            {formatRestingValue(progress)}
          </span>
        </div>
        <div className="progress-rest-track">
          <div
            className="progress-rest-fill"
            style={{ width: `${restFillPct}%` }}
          />
        </div>
      </div>

      {isUnlocked && (
        <div className="progress-slider-dock">
          <ContinuousSliderTrack
            ariaLabel={`${title} 进度滑块`}
            progress={progress}
            onCommit={onSelectProgress}
            onSlidingChange={setSliding}
          />

          <button
            type="button"
            className={
              isEndless ? "endless-toggle-btn is-active" : "endless-toggle-btn"
            }
            aria-label={endlessLabel}
            aria-pressed={isEndless}
            onClick={(e) => {
              e.stopPropagation();
              onToggleEndless();
            }}
          >
            <InfinityIcon size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

interface MiniProgressBarProps {
  title: string;
  progress: FiniteProgress;
  isUnlocked: boolean;
  alwaysExpanded?: boolean;
  onChange: (progress: FiniteProgress) => void;
}

export function MiniProgressBar({
  title,
  progress,
  isUnlocked,
  alwaysExpanded = false,
  onChange
}: MiniProgressBarProps) {
  const [sliding, setSliding] = useState(false);

  useEffect(() => {
    if (!isUnlocked || alwaysExpanded) {
      setSliding(false);
    }
  }, [isUnlocked, alwaysExpanded]);

  const isDone = progress === 100;
  const isPlaying = progress > 0 && progress < 100;
  const restToneClass = isDone
    ? "is-done"
    : isPlaying
      ? "is-playing"
      : "is-zero";

  if (!isUnlocked) {
    return (
      <div
        className={`mini-progress-rest ${restToneClass}`}
        role="img"
        aria-label={`${title} 进度：${formatProgressLabel(progress)}`}
      >
        <div className="progress-rest-track">
          <div
            className="progress-rest-fill"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className={`progress-rest-value ${restToneClass}`}>
          {formatRestingValue(progress)}
        </span>
      </div>
    );
  }

  if (alwaysExpanded) {
    return (
      <div className="mini-slider-inline">
        <ContinuousSliderTrack
          ariaLabel={`${title} 进度滑块`}
          progress={progress}
          compact
          onCommit={onChange}
        />
      </div>
    );
  }

  return (
    <div
      className={
        sliding ? "mini-slider-wrap is-sliding" : "mini-slider-wrap"
      }
    >
      <div className={`mini-progress-rest ${restToneClass}`} aria-hidden="true">
        <div className="progress-rest-track">
          <div
            className="progress-rest-fill"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className={`progress-rest-value ${restToneClass}`}>
          {formatRestingValue(progress)}
        </span>
      </div>

      <div className="mini-slider-dock">
        <ContinuousSliderTrack
          ariaLabel={`${title} 进度滑块`}
          progress={progress}
          compact
          onCommit={onChange}
          onSlidingChange={setSliding}
        />
      </div>
    </div>
  );
}
