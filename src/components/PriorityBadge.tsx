import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PriorityLevel } from "../types/game";

interface PriorityBadgeProps {
  gameTitle: string;
  priority: PriorityLevel;
  isUnlocked: boolean;
  onSelectPriority: (priority: PriorityLevel) => void;
  onOpenChange?: (open: boolean) => void;
}

const PRIORITY_MENU_OPTIONS: readonly {
  key: string;
  value: PriorityLevel;
  label: string;
  toneClass: string;
}[] = [
  { key: "p1", value: 1, label: "P1", toneClass: "p1" },
  { key: "p2", value: 2, label: "P2", toneClass: "p2" },
  { key: "p3", value: 3, label: "P3", toneClass: "p3" },
  { key: "none", value: null, label: "无", toneClass: "p-none" }
];

interface PopoverPosition {
  top: number;
  left: number;
  placement: "below" | "above";
}

export function PriorityBadge({
  gameTitle,
  priority,
  isUnlocked,
  onSelectPriority,
  onOpenChange
}: PriorityBadgeProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const openedByKeyboardRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);

  useEffect(() => {
    if (!isUnlocked && open) {
      setOpen(false);
    }
  }, [isUnlocked, open]);

  useEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);

  useEffect(() => {
    return () => {
      onOpenChangeRef.current?.(false);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;

    const margin = 8;
    const gap = 5;
    const triggerRect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();

    let placement: "below" | "above" = "below";
    let top = triggerRect.bottom + gap;
    if (
      top + popRect.height > window.innerHeight - margin &&
      triggerRect.top - gap - popRect.height >= margin
    ) {
      placement = "above";
      top = triggerRect.top - popRect.height - gap;
    } else {
      top = Math.max(
        margin,
        Math.min(top, window.innerHeight - popRect.height - margin)
      );
    }

    const centeredLeft =
      triggerRect.left + triggerRect.width / 2 - popRect.width / 2;
    const left = Math.max(
      margin,
      Math.min(centeredLeft, window.innerWidth - popRect.width - margin)
    );

    setPos({ top, left, placement });
  }, [open]);

  const isPositioned = open && pos !== null;

  useEffect(() => {
    if (!isPositioned || !openedByKeyboardRef.current) return;
    openedByKeyboardRef.current = false;
    const selectedIdx = PRIORITY_MENU_OPTIONS.findIndex(
      (opt) => opt.value === priority
    );
    const focusIdx = selectedIdx >= 0 ? selectedIdx : 0;
    optionRefs.current[focusIdx]?.focus({ preventScroll: true });
  }, [isPositioned, priority]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (popoverRef.current?.contains(target) ||
          triggerRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (popoverRef.current?.contains(target) ||
          triggerRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === "Tab") {
        setOpen(false);
        return;
      }

      const count = PRIORITY_MENU_OPTIONS.length;
      const activeIdx = optionRefs.current.findIndex(
        (el) => el === document.activeElement
      );

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % count : 0;
        optionRefs.current[nextIdx]?.focus();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const prevIdx =
          activeIdx >= 0 ? (activeIdx - 1 + count) % count : count - 1;
        optionRefs.current[prevIdx]?.focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        e.stopPropagation();
        optionRefs.current[0]?.focus();
      } else if (e.key === "End") {
        e.preventDefault();
        e.stopPropagation();
        optionRefs.current[count - 1]?.focus();
      }
    };

    const handleDismiss = () => setOpen(false);

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("focusin", handleFocusIn, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleDismiss, true);
    window.addEventListener("resize", handleDismiss);
    window.addEventListener("blur", handleDismiss);
    window.addEventListener("dragstart", handleDismiss, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("resize", handleDismiss);
      window.removeEventListener("blur", handleDismiss);
      window.removeEventListener("dragstart", handleDismiss, true);
    };
  }, [open]);

  if (!isUnlocked) {
    if (priority === null) return null;
    return <span className={`priority-badge p${priority}`}>P{priority}</span>;
  }

  const badgeClass =
    (priority !== null
      ? `priority-badge p${priority}`
      : "priority-badge is-unset") +
    " is-interactive" +
    (open ? " is-open" : "");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={badgeClass}
        title={
          open
            ? undefined
            : priority !== null
              ? "点击修改优先级"
              : "设置优先级"
        }
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          priority !== null
            ? `${gameTitle} 优先级 P${priority}，点击修改`
            : `设置 ${gameTitle} 优先级`
        }
        onClick={(e) => {
          e.stopPropagation();
          openedByKeyboardRef.current = e.detail === 0;
          setOpen((prev) => !prev);
        }}
      >
        {priority !== null ? `P${priority}` : "P"}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className={
              pos ? `priority-popover is-${pos.placement}` : "priority-popover"
            }
            style={
              pos
                ? { top: `${pos.top}px`, left: `${pos.left}px` }
                : { top: "-9999px", left: "-9999px", visibility: "hidden" }
            }
            role="menu"
            aria-label={`修改 ${gameTitle} 优先级`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {PRIORITY_MENU_OPTIONS.map((opt, idx) => {
              const selected = priority === opt.value;
              return (
                <span key={opt.key} className="priority-opt-slot">
                  {opt.value === null && (
                    <span className="priority-opt-divider" aria-hidden="true" />
                  )}
                  <button
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={
                      `priority-opt ${opt.toneClass}` +
                      (selected ? " is-selected" : "")
                    }
                    onClick={(e) => {
                      const viaKeyboard = e.detail === 0;
                      onSelectPriority(opt.value);
                      setOpen(false);
                      if (viaKeyboard) {
                        triggerRef.current?.focus();
                      }
                    }}
                  >
                    {opt.label}
                  </button>
                </span>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
