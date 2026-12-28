import { LockIcon } from "./PlatformIcon";

interface TopBarProps {
  totalCount: number;
  isCreateOpen: boolean;
  isLocalPreview?: boolean;
  onToggleCreate: () => void;
  onOpenAuth: () => void;
}

export function TopBar({
  totalCount,
  isCreateOpen,
  isLocalPreview = false,
  onToggleCreate,
  onOpenAuth
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <h1 className="brand-title">游戏补不完计划</h1>
        <span className="brand-count">{totalCount}</span>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={isCreateOpen ? "add-trigger is-open" : "add-trigger"}
          onClick={onToggleCreate}
        >
          <span>+ 添加</span>
          <span className="kbd-hint">N</span>
        </button>

        <button
          type="button"
          className="icon-btn is-unlocked"
          title={
            isLocalPreview
              ? "本地开发预览（点击连接 GitHub 凭证）"
              : "访问凭证与锁定"
          }
          onClick={onOpenAuth}
        >
          <LockIcon unlocked={true} />
          <span>{isLocalPreview ? "本地预览" : "已解锁"}</span>
          <span
            className={
              isLocalPreview ? "status-dot is-dirty" : "status-dot is-unlocked"
            }
          />
        </button>
      </div>
    </header>
  );
}
