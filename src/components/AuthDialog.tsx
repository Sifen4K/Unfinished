import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  formatRepoSlug,
  isRepoConfigured,
  parseRepoSlug
} from "../constants/platforms";
import { GitHubApiError } from "../services/github";
import type { RepoConfig, TokenStorageScope } from "../types/game";
import { CloseIcon } from "./PlatformIcon";

interface AuthDialogProps {
  open: boolean;
  tokenScope: TokenStorageScope;
  repoConfig: RepoConfig;
  dirtyCount: number;
  isLocalPreview?: boolean;
  onClose: () => void;
  onModalOpen: (dialog: HTMLDialogElement) => void;
  onModalClose: (dialog: HTMLDialogElement) => void;
  onUnlock: (
    token: string,
    scope: TokenStorageScope,
    config: RepoConfig
  ) => Promise<unknown>;
  onLockAndClear: () => void;
}

export function AuthDialog({
  open,
  tokenScope,
  repoConfig,
  dirtyCount,
  isLocalPreview = false,
  onClose,
  onModalOpen,
  onModalClose,
  onUnlock,
  onLockAndClear
}: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const wasOpenRef = useRef(false);
  const backdropPointerDownRef = useRef(false);

  const [showSwitch, setShowSwitch] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [repoSlug, setRepoSlug] = useState("");
  const [remember, setRemember] = useState(tokenScope === "local");
  const [confirmLock, setConfirmLock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!wasOpenRef.current) {
        setShowSwitch(isLocalPreview);
        setTokenInput("");
        setRepoSlug(formatRepoSlug(repoConfig, true));
        setRemember(tokenScope === "local");
        setConfirmLock(false);
        setErrorMsg("");
      }
      wasOpenRef.current = true;
      if (!dialog.open) dialog.showModal();
      onModalOpen(dialog);
    } else {
      wasOpenRef.current = false;
      if (dialog.open) dialog.close();
      onModalClose(dialog);
    }
  }, [open, tokenScope, repoConfig, isLocalPreview, onModalOpen, onModalClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog) {
        if (dialog.open) dialog.close();
        onModalClose(dialog);
      }
    };
  }, [onModalClose]);

  useEffect(() => {
    if (!confirmLock) return;
    if (dirtyCount === 0) {
      setConfirmLock(false);
      return;
    }
    const timer = window.setTimeout(() => setConfirmLock(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmLock, dirtyCount]);

  const handleSwitchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    const cleanToken = tokenInput.trim();
    if (!cleanToken) {
      setErrorMsg("请输入新的 GitHub Token");
      return;
    }

    const parsed = parseRepoSlug(repoSlug);
    if (!isRepoConfigured(parsed)) {
      setErrorMsg("仓库格式应为 owner/repo");
      return;
    }

    setSubmitting(true);
    try {
      await onUnlock(cleanToken, remember ? "local" : "session", parsed);
      setTokenInput("");
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (err instanceof GitHubApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("验证失败，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLockClick = () => {
    if (submitting) return;
    if (dirtyCount > 0 && !confirmLock) {
      setConfirmLock(true);
      return;
    }
    setConfirmLock(false);
    onLockAndClear();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-compact"
      aria-labelledby="authDialogTitle"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onClose();
      }}
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === dialogRef.current;
      }}
      onClick={(e) => {
        const shouldClose =
          backdropPointerDownRef.current && e.target === dialogRef.current;
        backdropPointerDownRef.current = false;
        if (shouldClose && !submitting) {
          onClose();
        }
      }}
    >
      <div className="modal-surface">
        <div className="modal-header">
          <h2 id="authDialogTitle" className="modal-title">
            访问凭证
          </h2>
          <button
            type="button"
            className="modal-close-btn"
            aria-label="关闭"
            disabled={submitting}
            onClick={onClose}
          >
            <CloseIcon size={13} />
          </button>
        </div>

        <div className="account-meta">
          <div className="account-meta-row">
            <span className="account-meta-label">仓库</span>
            <span className="account-meta-value">
              {isRepoConfigured(repoConfig) ? (
                <>
                  {repoConfig.owner}/{repoConfig.repo}
                  <span className="account-meta-branch">
                    {" "}
                    · {repoConfig.branch}
                  </span>
                </>
              ) : (
                "未配置（本地预览）"
              )}
            </span>
          </div>
          <div className="account-meta-row">
            <span className="account-meta-label">状态</span>
            <span className="account-meta-status">
              <span
                className={
                  isLocalPreview
                    ? "status-dot is-dirty"
                    : "status-dot is-unlocked"
                }
              />
              <span>
                {isLocalPreview
                  ? "本地开发预览（未连接 GitHub）"
                  : tokenScope === "local"
                    ? "已记住在此设备"
                    : "仅本次会话有效"}
              </span>
            </span>
          </div>
        </div>

        {dirtyCount > 0 && (
          <p className="account-warn">
            有 {dirtyCount} 处未提交改动，
            {isLocalPreview ? "退出预览" : "锁定退出"}将清空本地暂存。
          </p>
        )}

        {showSwitch && (
          <form
            className="unlock-form"
            onSubmit={(e) => void handleSwitchSubmit(e)}
          >
            <input
              type="text"
              className="unlock-input unlock-mono"
              value={repoSlug}
              placeholder="仓库：owner/repo"
              aria-label="GitHub 仓库"
              autoComplete="off"
              autoFocus={!repoSlug}
              spellCheck={false}
              onChange={(e) => setRepoSlug(e.target.value)}
            />
            <input
              type="password"
              className="unlock-input unlock-mono"
              value={tokenInput}
              placeholder={
                isLocalPreview ? "github_pat_..." : "新 github_pat_..."
              }
              aria-label={isLocalPreview ? "GitHub Token" : "新 GitHub Token"}
              autoComplete="off"
              autoFocus={Boolean(repoSlug)}
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <label className="unlock-remember">
              <input
                type="checkbox"
                className="unlock-checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>记住此设备</span>
            </label>

            {errorMsg && (
              <p className="unlock-error" role="alert">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              className="unlock-submit"
              disabled={submitting}
            >
              {submitting
                ? "验证中..."
                : isLocalPreview
                  ? "连接凭证"
                  : "更新凭证"}
            </button>
          </form>
        )}

        <div className="modal-footer">
          <button
            type="button"
            className="btn-ghost"
            disabled={submitting}
            onClick={() => {
              setErrorMsg("");
              setShowSwitch((prev) => !prev);
            }}
          >
            {showSwitch ? "收起" : isLocalPreview ? "连接凭证" : "更换凭证"}
          </button>

          <button
            type="button"
            className={
              confirmLock
                ? "btn-danger-outline is-confirming"
                : "btn-danger-outline"
            }
            disabled={submitting}
            onClick={handleLockClick}
          >
            {confirmLock
              ? `确认放弃 ${dirtyCount} 处改动`
              : isLocalPreview
                ? "退出预览"
                : "锁定并退出"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
