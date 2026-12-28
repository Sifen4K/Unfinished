import { useEffect, useRef } from "react";
import type { ToastMessage } from "../types/game";

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = popoverRef.current;
    if (!node) return;

    const show = () => {
      try {
        if (node.matches(":popover-open")) {
          node.hidePopover();
        }
        node.showPopover();
      } catch {
        // Fallback when Popover API is unavailable in non-browser environments
      }
    };

    const hide = () => {
      try {
        if (node.matches(":popover-open")) {
          node.hidePopover();
        }
      } catch {
        // Ignore
      }
    };

    if (!toast) {
      hide();
      return;
    }

    show();
    const timer = window.setTimeout(() => {
      hide();
      onDismiss();
    }, toast.durationMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, onDismiss]);

  return (
    <div
      ref={popoverRef}
      popover="manual"
      className="toast"
      role="status"
      aria-live="polite"
    >
      {toast && (
        <>
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              className="toast-undo"
              onClick={() => {
                const undo = toast.onUndo;
                onDismiss();
                undo?.();
              }}
            >
              撤回
            </button>
          )}
        </>
      )}
    </div>
  );
}
