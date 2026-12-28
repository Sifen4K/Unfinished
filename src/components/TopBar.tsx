import { LockIcon } from "./PlatformIcon";

interface TopBarProps {
  totalCount: number;
  isUnlocked: boolean;
  isCreateOpen: boolean;
  onToggleCreate: () => void;
  onOpenAuth: () => void;
}

export function TopBar({
  totalCount,
  isUnlocked,
  isCreateOpen,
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
        {isUnlocked && (
          <button
            type="button"
            className={isCreateOpen ? "add-trigger is-open" : "add-trigger"}
            onClick={onToggleCreate}
          >
            <span>+ 添加</span>
            <span className="kbd-hint">N</span>
          </button>
        )}

        <button
          type="button"
          className={isUnlocked ? "icon-btn is-unlocked" : "icon-btn"}
          title="权限与同步设置"
          onClick={onOpenAuth}
        >
          <LockIcon unlocked={isUnlocked} />
          <span>{isUnlocked ? "编辑已解锁" : "只读模式"}</span>
          <span
            className={isUnlocked ? "status-dot is-unlocked" : "status-dot"}
          />
        </button>
      </div>
    </header>
  );
}
