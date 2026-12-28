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
  const visible = isUnlocked && diffs.length > 0;

  useEffect(() => {
    if (!visible) {
      setDiffOpen(false);
    }
  }, [visible]);

  return (
    <div className="commit-bar-wrap">
      <div
        className={visible ? "commit-bar is-visible" : "commit-bar"}
        role="region"
        aria-label="手动提交栏"
      >
        <div className="commit-bar-main">
          <div className="commit-summary">
            <span className="status-dot is-dirty" />
            <span>{diffs.length} 处未提交改动</span>
            <button
              type="button"
              className="commit-diff-btn"
              onClick={() => setDiffOpen((prev) => !prev)}
            >
              {diffOpen ? "收起变更" : "查看变更"}
            </button>
          </div>

          <div className="commit-actions">
            <button
              type="button"
              className="btn-ghost"
              disabled={committing || pullingRemote}
              onClick={onDiscardAll}
            >
              放弃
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
              className="btn-outline"
              disabled={pullingRemote}
              onClick={onPullRemote}
            >
              {pullingRemote ? "同步中..." : "拉取远程最新"}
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
