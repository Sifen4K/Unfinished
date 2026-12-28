import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ToastMessage } from "../types/game";

interface ToastProps {
  toast: ToastMessage | null;
  portalContainer?: HTMLElement | null;
  onDismiss: () => void;
}

export function Toast({ toast, portalContainer, onDismiss }: ToastProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, toast.durationMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, onDismiss]);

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
    return () => {
      hide();
    };
  }, [toast, portalContainer]);

  const content = (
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

  return portalContainer ? createPortal(content, portalContainer) : content;
}
