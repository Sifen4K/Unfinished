import { useEffect, useState, type FormEvent } from "react";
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
  hasCustomRepo: boolean;
  onUnlock: (
    token: string,
    scope: TokenStorageScope,
    config: RepoConfig
  ) => Promise<unknown>;
}

export function UnlockGate({
  checkingAuth,
  repoConfig,
  hasCustomRepo,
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

  useEffect(() => {
    if (!editingRepo) {
      setRepoSlug(formatRepoSlug(repoConfig, true));
    }
    if (!configured) {
      setEditingRepo(true);
    }
  }, [configured, editingRepo, repoConfig]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");

    const cleanToken = token.trim();
    if (!cleanToken) {
      setErrorMsg("请输入 Token");
      return;
    }

    const targetRepo = editingRepo
      ? parseRepoSlug(repoSlug)
      : hasCustomRepo
        ? repoConfig
        : { ...repoConfig, branch: "" };
    if (!isRepoConfigured(targetRepo)) {
      setEditingRepo(true);
      setErrorMsg("请填写 owner/repo");
      return;
    }

    setSubmitting(true);
    try {
      await onUnlock(cleanToken, remember ? "local" : "session", targetRepo);
      setToken("");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (err instanceof GitHubApiError) {
        if (err.code === "UNAUTHORIZED") {
          setErrorMsg("凭证无效或已过期");
        } else if (err.code === "FORBIDDEN") {
          setErrorMsg("权限不足");
        } else if (err.code === "NOT_FOUND") {
          setErrorMsg("目标不可访问");
        } else if (err.code === "NETWORK") {
          setErrorMsg("网络异常");
        } else {
          setErrorMsg("验证失败");
        }
      } else {
        setErrorMsg("验证失败");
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
          <h1 className="unlock-title">Unfinished</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="unlock-gate">
      <div className="unlock-card">
        <div className="unlock-header">
          <div className="unlock-emblem" aria-hidden="true">
            <LockIcon unlocked={false} />
          </div>
          <h1 className="unlock-title">Unfinished</h1>
        </div>

        <form className="unlock-form" onSubmit={(e) => void handleSubmit(e)}>
          {editingRepo && (
            <input
              type="text"
              className="unlock-input unlock-mono"
              value={repoSlug}
              placeholder="owner/repo"
              aria-label="Repository"
              autoComplete="off"
              autoFocus={editingRepo}
              spellCheck={false}
              onChange={(e) => setRepoSlug(e.target.value)}
            />
          )}

          <input
            type="password"
            className="unlock-input unlock-mono"
            value={token}
            placeholder="Token"
            aria-label="Access Token"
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

            {configured && (
              <button
                type="button"
                className="unlock-repo-link"
                onClick={() => {
                  setRepoSlug(formatRepoSlug(repoConfig, true));
                  setEditingRepo((prev) => !prev);
                }}
              >
                {editingRepo ? "默认" : "仓库"}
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
