import { useEffect, useRef, useState } from "react";
import { isRepoConfigured } from "../constants/platforms";
import { GitHubApiError } from "../services/github";
import type { RepoConfig, TokenStorageScope } from "../types/game";

interface AuthDialogProps {
  open: boolean;
  isUnlocked: boolean;
  tokenScope: TokenStorageScope;
  repoConfig: RepoConfig;
  autoDetectedRepo: RepoConfig;
  hasCustomRepo: boolean;
  onClose: () => void;
  onUnlock: (
    token: string,
    scope: TokenStorageScope,
    config: RepoConfig
  ) => Promise<unknown>;
  onSaveRepoConfig: (config: RepoConfig) => Promise<void>;
  onLockAndClear: () => void;
}

export function AuthDialog({
  open,
  isUnlocked,
  tokenScope,
  repoConfig,
  autoDetectedRepo,
  hasCustomRepo,
  onClose,
  onUnlock,
  onSaveRepoConfig,
  onLockAndClear
}: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [tokenInput, setTokenInput] = useState("");
  const [scope, setScope] = useState<TokenStorageScope>(tokenScope);
  const [owner, setOwner] = useState(repoConfig.owner);
  const [repo, setRepo] = useState(repoConfig.repo);
  const [branch, setBranch] = useState(repoConfig.branch);
  const [submitting, setSubmitting] = useState(false);
  const [savingRepo, setSavingRepo] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setTokenInput("");
      setScope(tokenScope);
      setOwner(repoConfig.owner);
      setRepo(repoConfig.repo);
      setBranch(repoConfig.branch);
      setErrorMsg("");
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, tokenScope, repoConfig]);

  const handleUnlockSubmit = async () => {
    setErrorMsg("");
    const cleanToken = tokenInput.trim();
    if (!cleanToken) {
      setErrorMsg("请输入 GitHub Fine-grained Token。");
      return;
    }
    if (!owner.trim() || !repo.trim()) {
      setErrorMsg("请展开下方「仓库配置」填写 GitHub Owner 与仓库名称。");
      return;
    }

    setSubmitting(true);
    try {
      await onUnlock(cleanToken, scope, {
        owner: owner.trim(),
        repo: repo.trim(),
        branch: branch.trim()
      });
      setTokenInput("");
      onClose();
    } catch (err) {
      if (err instanceof GitHubApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("验证失败，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRepoOnly = async () => {
    setErrorMsg("");
    setSavingRepo(true);
    try {
      await onSaveRepoConfig({
        owner: owner.trim(),
        repo: repo.trim(),
        branch: branch.trim()
      });
    } finally {
      setSavingRepo(false);
    }
  };

  const handleResetAutoRepo = async () => {
    setOwner(autoDetectedRepo.owner);
    setRepo(autoDetectedRepo.repo);
    setBranch(autoDetectedRepo.branch);
    await onSaveRepoConfig({ owner: "", repo: "", branch: "" });
  };

  const repoConfigured = isRepoConfigured(repoConfig);
  const autoAvailable = isRepoConfigured(autoDetectedRepo);

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="authDialogTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="modal-surface">
        <div className="modal-header">
          <h2 id="authDialogTitle" className="modal-title">
            提交权限与同步设置
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="auth-status-card">
          <div className="auth-status-meta">
            <span
              className={
                isUnlocked ? "status-dot is-unlocked" : "status-dot"
              }
            />
            <span>
              {isUnlocked
                ? `已解锁编辑（${tokenScope === "local" ? "个人设备记住" : "仅本次会话"}）`
                : "当前状态：访客只读模式（不可修改）"}
            </span>
          </div>
          {repoConfigured && (
            <span className="auth-repo-code">
              {repoConfig.owner}/{repoConfig.repo}
            </span>
          )}
        </div>

        <p className="modal-desc">
          页面默认完全只读。仅持有你本人 Fine-grained PAT 的设备验证通过后，才可解锁编辑并手动提交更新到仓库。
        </p>

        <ul className="security-list">
          <li>代码库内不存放任何密钥或密码，公开仓库也安全。</li>
          <li>
            Fine-grained Token 仅授权单个仓库的 Contents: Read and write，无法访问其他仓库。
          </li>
          <li>
            每次点击「提交到 GitHub」均由 GitHub 服务端鉴权，无有效凭证直接拒绝（401/403）。
          </li>
          <li>零第三方脚本与外链依赖，生产构建注入严格 CSP 防脚本注入。</li>
        </ul>

        <div className="modal-field">
          <label className="field-label" htmlFor="patTokenInput">
            GitHub Fine-grained Token
          </label>
          <input
            id="patTokenInput"
            className="field-input"
            type="password"
            value={tokenInput}
            placeholder="github_pat_..."
            autoComplete="off"
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleUnlockSubmit();
              }
            }}
          />
        </div>

        <div className="modal-radio-group">
          <label className="modal-radio">
            <input
              type="radio"
              name="tokenScope"
              value="session"
              checked={scope === "session"}
              onChange={() => setScope("session")}
            />
            <span>仅本次会话有效（关闭标签页即销毁）</span>
          </label>
          <label className="modal-radio">
            <input
              type="radio"
              name="tokenScope"
              value="local"
              checked={scope === "local"}
              onChange={() => setScope("local")}
            />
            <span>记住在当前个人设备（随时可一键清除）</span>
          </label>
        </div>

        <details className="repo-details" open={!repoConfigured}>
          <summary className="repo-details-summary">
            仓库配置（GitHub Pages 自动识别，本地或自定义域名可手动填写）
          </summary>
          <div className="repo-details-body">
            <div className="repo-grid">
              <div className="modal-field">
                <label className="field-label" htmlFor="repoOwnerInput">
                  Owner（用户名 / 组织）
                </label>
                <input
                  id="repoOwnerInput"
                  className="field-input"
                  type="text"
                  value={owner}
                  placeholder="your-github-name"
                  autoComplete="off"
                  onChange={(e) => setOwner(e.target.value)}
                />
              </div>

              <div className="modal-field">
                <label className="field-label" htmlFor="repoNameInput">
                  Repo（仓库名）
                </label>
                <input
                  id="repoNameInput"
                  className="field-input"
                  type="text"
                  value={repo}
                  placeholder="Unfinished"
                  autoComplete="off"
                  onChange={(e) => setRepo(e.target.value)}
                />
              </div>
            </div>

            <div className="modal-field">
              <label className="field-label" htmlFor="repoBranchInput">
                分支（留空则在解锁时自动采纳仓库默认分支）
              </label>
              <input
                id="repoBranchInput"
                className="field-input"
                type="text"
                value={branch}
                placeholder="main"
                autoComplete="off"
                onChange={(e) => setBranch(e.target.value)}
              />
            </div>

            <div className="repo-actions">
              <button
                type="button"
                className="btn-outline"
                disabled={savingRepo || (!owner.trim() && !repo.trim())}
                onClick={() => void handleSaveRepoOnly()}
              >
                {savingRepo ? "保存中..." : "仅保存仓库配置"}
              </button>

              {hasCustomRepo && autoAvailable && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void handleResetAutoRepo()}
                >
                  恢复自动识别
                </button>
              )}
            </div>
          </div>
        </details>

        {errorMsg && (
          <p className="modal-error" role="alert">
            {errorMsg}
          </p>
        )}

        <div className="modal-footer">
          <div>
            {isUnlocked && (
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  onLockAndClear();
                  onClose();
                }}
              >
                锁定并清除凭证
              </button>
            )}
          </div>

          <div className="modal-footer-right">
            <button type="button" className="btn-ghost" onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={submitting}
              onClick={() => void handleUnlockSubmit()}
            >
              {submitting
                ? "验证中..."
                : isUnlocked
                  ? "重新验证凭证"
                  : "解锁编辑"}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
