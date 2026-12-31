import { BrandMarkIcon, LockIcon, PlusIcon } from "./PlatformIcon";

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
        <div className="brand-emblem" aria-hidden="true">
          <BrandMarkIcon />
        </div>
        <div className="brand-heading">
          <div className="brand-title-row">
            <h1 className="brand-title">游戏补不完计划</h1>
            <span className="brand-count" title={`共 ${totalCount} 款游戏`}>
              {totalCount}
            </span>
          </div>
          <span className="brand-kicker" aria-hidden="true">
            UNFINISHED
          </span>
        </div>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={isCreateOpen ? "add-trigger is-open" : "add-trigger"}
          onClick={onToggleCreate}
        >
          <PlusIcon size={13} />
          <span>添加游戏</span>
          <kbd className="kbd-hint">N</kbd>
        </button>

        <button
          type="button"
          className={
            isLocalPreview
              ? "icon-btn is-unlocked is-preview"
              : "icon-btn is-unlocked"
          }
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
