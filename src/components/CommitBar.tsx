import { useEffect, useMemo, useState } from "react";
import { buildCommitMessage } from "../domain/diff";
import type { DiffItem, DiffType } from "../types/game";
import { ChevronIcon } from "./PlatformIcon";

interface CommitBarProps {
  isUnlocked: boolean;
  diffs: readonly DiffItem[];
  committing: boolean;
  pullingRemote: boolean;
  conflictMessage: string | null;
  onRevertDiff: (diff: DiffItem) => void;
  onLocateDiff?: (diff: DiffItem) => void;
  onDiscardAll: () => void;
  onCommit: () => void;
  onPullRemote: () => void;
}

const DIFF_BADGE_LABELS: Record<DiffType, string> = {
  add: "新增",
  mod: "修改",
  del: "删除",
  order: "排序"
};

export function CommitBar({
  isUnlocked,
  diffs,
  committing,
  pullingRemote,
  conflictMessage,
  onRevertDiff,
  onLocateDiff,
  onDiscardAll,
  onCommit,
  onPullRemote
}: CommitBarProps) {
  const [diffOpen, setDiffOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmPull, setConfirmPull] = useState(false);
  const visible = isUnlocked && diffs.length > 0;
  const commitMessage = useMemo(
    () => (visible ? buildCommitMessage(diffs) : ""),
    [visible, diffs]
  );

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

  if (!visible) return null;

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
    <div
      className="commit-bar is-visible"
      role="region"
      aria-label="手动提交栏"
    >
      <div className="commit-bar-main">
        <button
          type="button"
          className="commit-summary-btn"
          aria-expanded={diffOpen}
          onClick={() => setDiffOpen((prev) => !prev)}
        >
          <span className="status-dot is-dirty" />
          <span className="commit-summary-count">
            {diffs.length} 处未提交改动
          </span>
          <span className="commit-diff-toggle">
            <span>{diffOpen ? "收起" : "查看变更"}</span>
            <ChevronIcon collapsed={!diffOpen} />
          </span>
        </button>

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
            title={commitMessage || undefined}
            disabled={committing || pullingRemote}
            onClick={onCommit}
          >
            {committing ? "提交中..." : "提交到 GitHub"}
          </button>
        </div>
      </div>

      {conflictMessage && (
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

      {diffOpen && (
        <div className="commit-diff-panel" role="list" aria-label="未提交变更列表">
          {diffs.map((d) => {
            const canLocate = Boolean(onLocateDiff && d.type !== "del");
            return (
              <div key={d.key} className="diff-row" role="listitem">
                <div className="diff-info">
                  <span className={`diff-badge is-${d.type}`}>
                    {DIFF_BADGE_LABELS[d.type]}
                  </span>
                  <div className="diff-content">
                    {canLocate ? (
                      <button
                        type="button"
                        className="diff-title-btn"
                        title={
                          d.type === "order"
                            ? `定位到「${d.title}」分组`
                            : `定位到《${d.title}》`
                        }
                        onClick={() => onLocateDiff?.(d)}
                      >
                        {d.title}
                      </button>
                    ) : (
                      <span className="diff-title">{d.title}</span>
                    )}
                    <span className="diff-sep" aria-hidden="true">
                      ·
                    </span>
                    <span className={`diff-detail is-${d.type}`}>
                      {d.detail}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="diff-revert-btn"
                  aria-label={`撤回：${d.title} ${d.detail}`}
                  disabled={committing || pullingRemote}
                  onClick={() => onRevertDiff(d)}
                >
                  撤回
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
