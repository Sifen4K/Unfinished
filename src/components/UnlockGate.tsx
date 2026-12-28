import { useState, type FormEvent } from "react";
import {
  formatRepoSlug,
  isRepoConfigured,
  parseRepoSlug
} from "../constants/platforms";
import { GitHubApiError } from "../services/github";
import type { RepoConfig, TokenStorageScope } from "../types/game";
import { LockIcon } from "./PlatformIcon";

interface UnlockGateProps {
  checkingAuth: boolean;
  repoConfig: RepoConfig;
  onUnlock: (
    token: string,
    scope: TokenStorageScope,
    config: RepoConfig
  ) => Promise<unknown>;
}

export function UnlockGate({
  checkingAuth,
  repoConfig,
  onUnlock
}: UnlockGateProps) {
  const configured = isRepoConfigured(repoConfig);
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(false);
  const [editingRepo, setEditingRepo] = useState(!configured);
  const [repoSlug, setRepoSlug] = useState(() =>
    formatRepoSlug(repoConfig, true)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    const cleanToken = token.trim();
    if (!cleanToken) {
      setErrorMsg("请输入 GitHub Token");
      return;
    }

    const targetRepo = editingRepo ? parseRepoSlug(repoSlug) : repoConfig;
    if (!isRepoConfigured(targetRepo)) {
      setEditingRepo(true);
      setErrorMsg("请填写仓库地址（格式：owner/repo）");
      return;
    }

    setSubmitting(true);
    try {
      await onUnlock(cleanToken, remember ? "local" : "session", targetRepo);
      setToken("");
    } catch (err) {
      if (err instanceof GitHubApiError) {
        if (err.code === "UNAUTHORIZED") {
          setErrorMsg("Token 无效或已过期");
        } else if (err.code === "FORBIDDEN") {
          setErrorMsg("Token 缺少仓库写入权限（Contents: Read and write）");
        } else if (err.code === "NOT_FOUND") {
          setErrorMsg("仓库不存在，或该 Token 未授权此仓库");
        } else if (err.code === "NETWORK") {
          setErrorMsg("无法连接 GitHub，请检查网络");
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg("验证失败，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="unlock-gate">
        <div className="unlock-card unlock-card-checking">
          <div className="unlock-emblem" aria-hidden="true">
            <LockIcon unlocked={false} />
          </div>
          <h1 className="unlock-title">游戏补不完计划</h1>
          <p className="unlock-subtitle">正在验证访问凭证...</p>
        </div>
      </div>
    );
  }

  const displaySlug = formatRepoSlug(repoConfig, false);

  return (
    <div className="unlock-gate">
      <div className="unlock-card">
        <div className="unlock-header">
          <div className="unlock-emblem" aria-hidden="true">
            <LockIcon unlocked={false} />
          </div>
          <h1 className="unlock-title">游戏补不完计划</h1>
          <p className="unlock-subtitle">仅本人可见 · 输入 Token 解锁</p>
        </div>

        <form className="unlock-form" onSubmit={(e) => void handleSubmit(e)}>
          {editingRepo && (
            <input
              type="text"
              className="unlock-input unlock-mono"
              value={repoSlug}
              placeholder="仓库：owner/repo"
              aria-label="GitHub 仓库（owner/repo）"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setRepoSlug(e.target.value)}
            />
          )}

          <input
            type="password"
            className="unlock-input unlock-mono"
            value={token}
            placeholder="github_pat_..."
            aria-label="GitHub Fine-grained Token"
            autoComplete="off"
            autoFocus={!editingRepo}
            onChange={(e) => setToken(e.target.value)}
          />

          <div className="unlock-options">
            <label className="unlock-remember">
              <input
                type="checkbox"
                className="unlock-checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>记住此设备</span>
            </label>

            {configured && !editingRepo && (
              <button
                type="button"
                className="unlock-repo-link"
                title="点击修改目标仓库"
                onClick={() => {
                  setRepoSlug(formatRepoSlug(repoConfig, true));
                  setEditingRepo(true);
                }}
              >
                {displaySlug}
              </button>
            )}

            {configured && editingRepo && (
              <button
                type="button"
                className="unlock-repo-link"
                onClick={() => {
                  setRepoSlug(formatRepoSlug(repoConfig, true));
                  setEditingRepo(false);
                }}
              >
                使用默认仓库
              </button>
            )}
          </div>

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
            {submitting ? "验证中..." : "解锁"}
          </button>
        </form>
      </div>
    </div>
  );
}
