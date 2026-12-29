import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ToastMessage } from "../types/game";

interface ToastProps {
  toast: ToastMessage | null;
  portalContainer?: HTMLElement | null;
  inline?: boolean;
  onDismiss: () => void;
}

export function Toast({
  toast,
  portalContainer,
  inline = false,
  onDismiss
}: ToastProps) {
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
    if (inline) return;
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
  }, [toast, portalContainer, inline]);

  const toneClass =
    toast?.tone === "success"
      ? " is-success"
      : toast?.tone === "error"
        ? " is-error"
        : "";

  const innerContent = toast && (
    <>
      {toast.tone === "success" && (
        <span className="toast-dot is-success" aria-hidden="true" />
      )}
      {toast.tone === "error" && (
        <span className="toast-dot is-error" aria-hidden="true" />
      )}
      <span className="toast-message">{toast.message}</span>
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
          {toast.undoLabel ?? "撤回"}
        </button>
      )}
    </>
  );

  if (inline) {
    if (!toast) return null;
    return (
      <div
        key={toast.id}
        className={`toast toast-inline${toneClass}`}
        role="status"
        aria-live="polite"
      >
        {innerContent}
      </div>
    );
  }

  const content = (
    <div
      ref={popoverRef}
      popover="manual"
      className={`toast toast-popover${toneClass}`}
      role="status"
      aria-live="polite"
    >
      {innerContent}
    </div>
  );

  return portalContainer ? createPortal(content, portalContainer) : content;
}
