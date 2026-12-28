import { useEffect, useState } from "react";
import type { DiffItem } from "../types/game";

interface CommitBarProps {
  isUnlocked: boolean;
  diffs: readonly DiffItem[];
  committing: boolean;
  pullingRemote: boolean;
  conflictMessage: string | null;
  onRevertDiff: (diff: DiffItem) => void;
  onDiscardAll: () => void;
  onCommit: () => void;
  onPullRemote: () => void;
}

export function CommitBar({
  isUnlocked,
  diffs,
  committing,
  pullingRemote,
  conflictMessage,
  onRevertDiff,
  onDiscardAll,
  onCommit,
  onPullRemote
}: CommitBarProps) {
  const [diffOpen, setDiffOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmPull, setConfirmPull] = useState(false);
  const visible = isUnlocked && diffs.length > 0;

  useEffect(() => {
    if (!visible) {
      setDiffOpen(false);
      setConfirmDiscard(false);
      setConfirmPull(false);
    }
  }, [visible]);

  useEffect(() => {
    setConfirmDiscard(false);
  }, [diffs.length]);

  useEffect(() => {
    setConfirmPull(false);
  }, [conflictMessage]);

  useEffect(() => {
    if (!confirmDiscard) return;
    const timer = window.setTimeout(() => setConfirmDiscard(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmDiscard]);

  useEffect(() => {
    if (!confirmPull) return;
    const timer = window.setTimeout(() => setConfirmPull(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmPull]);

  const handleDiscardClick = () => {
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onDiscardAll();
  };

  const handlePullClick = () => {
    if (!confirmPull) {
      setConfirmPull(true);
      return;
    }
    setConfirmPull(false);
    onPullRemote();
  };

  return (
    <div className="commit-bar-wrap">
      <div
        className={visible ? "commit-bar is-visible" : "commit-bar"}
        role="region"
        aria-label="手动提交栏"
        aria-hidden={!visible}
        inert={!visible}
      >
        <div className="commit-bar-main">
          <div className="commit-summary">
            <span className="status-dot is-dirty" />
            <span>{diffs.length} 处未提交改动</span>
            <button
              type="button"
              className="commit-diff-btn"
              aria-expanded={diffOpen}
              onClick={() => setDiffOpen((prev) => !prev)}
            >
              {diffOpen ? "收起变更" : "查看变更"}
            </button>
          </div>

          <div className="commit-actions">
            <button
              type="button"
              className={
                confirmDiscard ? "btn-danger is-confirming" : "btn-ghost"
              }
              disabled={committing || pullingRemote}
              onClick={handleDiscardClick}
            >
              {confirmDiscard ? "确认放弃" : "放弃"}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={committing || pullingRemote}
              onClick={onCommit}
            >
              {committing ? "提交中..." : "提交到 GitHub"}
            </button>
          </div>
        </div>

        {conflictMessage && visible && (
          <div className="commit-conflict-bar" role="alert">
            <span className="commit-conflict-text">{conflictMessage}</span>
            <button
              type="button"
              className={
                confirmPull ? "btn-danger is-confirming" : "btn-outline"
              }
              disabled={pullingRemote || committing}
              onClick={handlePullClick}
            >
              {pullingRemote
                ? "同步中..."
                : confirmPull
                  ? "确认覆盖本地"
                  : "拉取远程最新"}
            </button>
          </div>
        )}

        {diffOpen && visible && (
          <div className="commit-diff-panel">
            {diffs.map((d) => (
              <div key={`${d.type}-${d.id}`} className="diff-row">
                <span className={`diff-line ${d.type}`}>{d.text}</span>
                <button
                  type="button"
                  className="diff-revert-btn"
                  disabled={committing || pullingRemote}
                  onClick={() => onRevertDiff(d)}
                >
                  撤回
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
