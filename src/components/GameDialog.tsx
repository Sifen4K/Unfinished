import { useCallback, useEffect, useRef, useState } from "react";
import {
  FINITE_LEVELS,
  PLATFORM_BADGE_MAP,
  PLATFORM_PRESETS
} from "../constants/platforms";
import { isValidCoverUrl } from "../domain/status";
import { searchGameCovers } from "../services/coverSearch";
import type {
  CoverCandidate,
  FiniteProgress,
  GameItem,
  PlatformPreset,
  PriorityLevel
} from "../types/game";
import { CardCover } from "./CardCover";
import { InfinityIcon, PlatformIcon } from "./PlatformIcon";
import { MiniProgressBar } from "./ProgressBar";

interface GameDialogProps {
  mode: "create" | "edit" | null;
  game: GameItem | null;
  onClose: () => void;
  onModalOpen: (dialog: HTMLDialogElement) => void;
  onModalClose: (dialog: HTMLDialogElement) => void;
  onSubmitCreate: (draft: GameItem) => void;
  onUpdateGame: (
    gameId: string,
    updater: (prev: GameItem) => GameItem
  ) => void;
  onSelectProgress: (gameId: string, progress: FiniteProgress) => void;
  onToggleEndless: (gameId: string) => void;
  onSelectChildProgress: (
    gameId: string,
    childId: string,
    progress: FiniteProgress
  ) => void;
  onAddChild: (gameId: string, title: string) => void;
  onRenameChild: (gameId: string, childId: string, title: string) => void;
  onDeleteChildWithUndo: (gameId: string, childId: string) => void;
  onDeleteGameWithUndo: (gameId: string) => void;
  onShowToast: (
    message: string,
    onUndo?: () => void,
    durationMs?: number
  ) => void;
}

const PRIORITY_OPTIONS: readonly { value: PriorityLevel; label: string }[] = [
  { value: null, label: "无" },
  { value: 1, label: "P1" },
  { value: 2, label: "P2" },
  { value: 3, label: "P3" }
];

export function GameDialog({
  mode,
  game,
  onClose,
  onModalOpen,
  onModalClose,
  onSubmitCreate,
  onUpdateGame,
  onSelectProgress,
  onToggleEndless,
  onSelectChildProgress,
  onAddChild,
  onRenameChild,
  onDeleteChildWithUndo,
  onDeleteGameWithUndo,
  onShowToast
}: GameDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const isCreate = mode === "create";
  const sessionKey = mode && game ? `${mode}:${game.id}` : null;

  const [syncedSessionKey, setSyncedSessionKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<GameItem | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [coverUrlInput, setCoverUrlInput] = useState("");
  const [newChildTitle, setNewChildTitle] = useState("");
  const [childTitleInputs, setChildTitleInputs] = useState<
    Record<string, string>
  >({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [coverLoading, setCoverLoading] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [coverCandidates, setCoverCandidates] = useState<CoverCandidate[]>([]);
  const [failedCandUrls, setFailedCandUrls] = useState<Set<string>>(
    () => new Set()
  );
  const [previewFailedUrl, setPreviewFailedUrl] = useState<string | null>(null);

  if (sessionKey !== syncedSessionKey) {
    setSyncedSessionKey(sessionKey);
    setConfirmDelete(false);
    setNewChildTitle("");
    setPreviewFailedUrl(null);
    setCoverLoading(false);
    setCoverError("");
    setCoverCandidates([]);
    setFailedCandUrls(new Set());

    if (mode === "create" && game) {
      const cloned = structuredClone(game);
      setDraft(cloned);
      setTitleInput(cloned.title);
      setNoteInput(cloned.note);
      setCoverUrlInput(cloned.cover ?? "");
      setChildTitleInputs(
        Object.fromEntries(cloned.children.map((c) => [c.id, c.title]))
      );
    } else if (mode === "edit" && game) {
      setDraft(null);
      setTitleInput(game.title);
      setNoteInput(game.note);
      setCoverUrlInput(game.cover ?? "");
      setChildTitleInputs(
        Object.fromEntries(game.children.map((c) => [c.id, c.title]))
      );
    } else {
      setDraft(null);
      setTitleInput("");
      setNoteInput("");
      setCoverUrlInput("");
      setChildTitleInputs({});
    }
  }

  const activeGame = isCreate ? draft : game;

  const cancelCoverRequests = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
  }, []);

  // Sync native <dialog> Top Layer open/close and portal registration
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    cancelCoverRequests();

    if (!sessionKey) {
      if (dialog.open) dialog.close();
      onModalClose(dialog);
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }
    onModalOpen(dialog);

    if (mode === "create") {
      requestAnimationFrame(() => titleInputRef.current?.focus());
    }
  }, [sessionKey, mode, cancelCoverRequests, onModalOpen, onModalClose]);

  // Keep inputs synced if the game changes externally (e.g. background multi-device sync)
  useEffect(() => {
    if (mode === "edit" && game) {
      setCoverUrlInput(game.cover ?? "");
    }
  }, [mode, game?.cover]);

  useEffect(() => {
    if (mode === "edit" && game) {
      setTitleInput((prev) => (prev.trim() === game.title ? prev : game.title));
    }
  }, [mode, game?.title]);

  useEffect(() => {
    if (mode === "edit" && game) {
      setNoteInput((prev) => (prev.trim() === game.note ? prev : game.note));
    }
  }, [mode, game?.note]);

  useEffect(() => {
    if (!activeGame) return;
    setChildTitleInputs((prev) => {
      const next: Record<string, string> = {};
      let changed = Object.keys(prev).length !== activeGame.children.length;
      for (const child of activeGame.children) {
        const existing = prev[child.id];
        if (existing === undefined) {
          next[child.id] = child.title;
          changed = true;
        } else if (existing.trim() === child.title) {
          next[child.id] = existing;
        } else {
          next[child.id] = child.title;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeGame?.children]);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  // Abort in-flight cover searches and clean up modal registration on unmount
  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      cancelCoverRequests();
      if (dialog) {
        if (dialog.open) dialog.close();
        onModalClose(dialog);
      }
    };
  }, [cancelCoverRequests, onModalClose]);

  const runCoverSearch = useCallback(async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) return;

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    setCoverLoading(true);
    setCoverError("");
    setCoverCandidates([]);
    setFailedCandUrls(new Set());

    try {
      const candidates = await searchGameCovers(query, ctrl.signal);
      if (ctrl.signal.aborted) return;

      setCoverLoading(false);
      setCoverCandidates(candidates);
      if (candidates.length === 0) {
        setCoverError(
          "未匹配到封面，可改用英文原名重试或手动粘贴 HTTPS 图链"
        );
      }
    } catch (err) {
      if (
        ctrl.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setCoverLoading(false);
      setCoverError("封面检索失败（请检查网络），将使用默认纯色背景");
    }
  }, []);

  if (!mode || !activeGame) {
    return <dialog ref={dialogRef} className="modal-dialog" />;
  }

  const updateCurrentGame = (updater: (prev: GameItem) => GameItem) => {
    if (isCreate) {
      setDraft((prev) => (prev ? updater(prev) : prev));
    } else {
      onUpdateGame(activeGame.id, updater);
    }
  };

  const handleTitleChange = (value: string) => {
    setTitleInput(value);
    if (isCreate) {
      setDraft((prev) => (prev ? { ...prev, title: value } : prev));
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const trimmed = value.trim();
      if (trimmed.length >= 2) {
        debounceTimerRef.current = window.setTimeout(() => {
          void runCoverSearch(trimmed);
        }, 550);
      } else if (trimmed.length === 0) {
        cancelCoverRequests();
        setCoverLoading(false);
        setCoverError("");
      }
    } else {
      const trimmed = value.trim();
      if (trimmed) {
        onUpdateGame(activeGame.id, (prev) => ({ ...prev, title: trimmed }));
      }
    }
  };

  const handleTitleBlur = () => {
    if (!isCreate && !titleInput.trim()) {
      setTitleInput(activeGame.title);
    }
  };

  const handleTogglePlatform = (platform: PlatformPreset) => {
    updateCurrentGame((prev) => {
      if (prev.platforms.includes(platform)) {
        if (prev.platforms.length === 1) return prev;
        return {
          ...prev,
          platforms: prev.platforms.filter((x) => x !== platform)
        };
      }
      return {
        ...prev,
        platforms: [...prev.platforms, platform]
      };
    });
  };

  const handleSelectFiniteProgress = (val: FiniteProgress) => {
    if (isCreate) {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              progress: val,
              priority: val !== 0 ? null : prev.priority
            }
          : prev
      );
    } else {
      onSelectProgress(activeGame.id, val);
    }
  };

  const handleToggleEndless = () => {
    if (isCreate) {
      setDraft((prev) => {
        if (!prev) return prev;
        const nextProgress = prev.progress === "endless" ? 0 : "endless";
        return {
          ...prev,
          progress: nextProgress,
          priority: nextProgress !== 0 ? null : prev.priority
        };
      });
    } else {
      onToggleEndless(activeGame.id);
    }
  };

  const handleSelectPriority = (val: PriorityLevel) => {
    updateCurrentGame((prev) => ({ ...prev, priority: val }));
  };

  const handleAddChild = () => {
    const trimmed = newChildTitle.trim();
    if (!trimmed) return;
    if (isCreate) {
      const id = crypto.randomUUID();
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              children: [
                ...prev.children,
                { id, title: trimmed, progress: 0 }
              ]
            }
          : prev
      );
      setChildTitleInputs((prev) => ({ ...prev, [id]: trimmed }));
    } else {
      onAddChild(activeGame.id, trimmed);
    }
    setNewChildTitle("");
  };

  const handleChildTitleChange = (childId: string, value: string) => {
    setChildTitleInputs((prev) => ({ ...prev, [childId]: value }));
    const trimmed = value.trim();
    if (!trimmed) return;
    if (isCreate) {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              children: prev.children.map((c) =>
                c.id === childId ? { ...c, title: trimmed } : c
              )
            }
          : prev
      );
    } else {
      onRenameChild(activeGame.id, childId, trimmed);
    }
  };

  const handleChildTitleBlur = (childId: string, fallbackTitle: string) => {
    const currentVal = childTitleInputs[childId] ?? fallbackTitle;
    const trimmed = currentVal.trim();
    setChildTitleInputs((prev) => ({
      ...prev,
      [childId]: trimmed || fallbackTitle
    }));
  };

  const handleChildProgress = (childId: string, next: FiniteProgress) => {
    if (isCreate) {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              children: prev.children.map((c) =>
                c.id === childId ? { ...c, progress: next } : c
              )
            }
          : prev
      );
    } else {
      onSelectChildProgress(activeGame.id, childId, next);
    }
  };

  const handleRemoveChild = (childId: string) => {
    if (isCreate) {
      const draftId = activeGame.id;
      const idx = activeGame.children.findIndex((c) => c.id === childId);
      const removed = activeGame.children[idx];
      if (!removed) return;
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              children: prev.children.filter((c) => c.id !== childId)
            }
          : prev
      );
      onShowToast(
        `已移除子项「${removed.title}」`,
        () => {
          setDraft((prev) => {
            if (
              !prev ||
              prev.id !== draftId ||
              prev.children.some((c) => c.id === removed.id)
            ) {
              return prev;
            }
            const nextChildren = [...prev.children];
            nextChildren.splice(
              Math.min(idx, nextChildren.length),
              0,
              structuredClone(removed)
            );
            return { ...prev, children: nextChildren };
          });
        },
        6500
      );
    } else {
      onDeleteChildWithUndo(activeGame.id, childId);
    }
  };

  const setCoverUrl = (nextUrl: string | null) => {
    setPreviewFailedUrl(null);
    setCoverUrlInput(nextUrl ?? "");
    updateCurrentGame((prev) => ({ ...prev, cover: nextUrl }));
  };

  const handleManualCoverCommit = () => {
    const val = coverUrlInput.trim();
    if (!val) {
      setCoverUrl(null);
      return;
    }
    if (isValidCoverUrl(val)) {
      setCoverUrl(val);
    } else {
      onShowToast("仅支持 https:// 开头的图片链接");
      setCoverUrlInput(activeGame.cover ?? "");
    }
  };

  const handleNoteChange = (value: string) => {
    setNoteInput(value);
    if (isCreate) {
      setDraft((prev) => (prev ? { ...prev, note: value } : prev));
    } else {
      onUpdateGame(activeGame.id, (prev) => ({ ...prev, note: value.trim() }));
    }
  };

  const handleSubmitDraft = () => {
    if (!isCreate || !draft) return;
    const cleanTitle = titleInput.trim();
    if (!cleanTitle) {
      titleInputRef.current?.focus();
      return;
    }
    const pendingCover = coverUrlInput.trim();
    const resolvedCover = !pendingCover
      ? null
      : isValidCoverUrl(pendingCover)
        ? pendingCover
        : draft.cover;

    onSubmitCreate({
      ...draft,
      title: cleanTitle,
      cover: resolvedCover,
      note: noteInput.trim()
    });
    onClose();
  };

  const handleDeleteGame = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const idToDelete = activeGame.id;
    onClose();
    onDeleteGameWithUndo(idToDelete);
  };

  const visibleCandidates = coverCandidates.filter(
    (c) => !failedCandUrls.has(c.url)
  );
  const showPreviewCover = Boolean(
    activeGame.cover && activeGame.cover !== previewFailedUrl
  );

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="gameDialogTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="modal-surface">
        <div className="modal-header">
          <h2 id="gameDialogTitle" className="modal-title">
            {isCreate ? "添加游戏" : "编辑游戏"}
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

        <div className="modal-field">
          <label className="field-label" htmlFor="gameTitleInput">
            游戏名称
          </label>
          <input
            ref={titleInputRef}
            id="gameTitleInput"
            type="text"
            className="field-input"
            value={titleInput}
            placeholder={isCreate ? "输入游戏名称，回车或点添加" : "游戏名称"}
            onChange={(e) => handleTitleChange(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={(e) => {
              if (isCreate && e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmitDraft();
              }
            }}
          />
        </div>

        <div className="modal-field">
          <span className="field-label">平台（点选，支持多选）</span>
          <div className="chip-row">
            {PLATFORM_PRESETS.map((platform) => {
              const info = PLATFORM_BADGE_MAP[platform];
              const selected = activeGame.platforms.includes(platform);
              return (
                <button
                  key={platform}
                  type="button"
                  className={
                    selected ? "toggle-chip is-selected" : "toggle-chip"
                  }
                  title={platform}
                  aria-pressed={selected}
                  onClick={() => handleTogglePlatform(platform)}
                >
                  <PlatformIcon iconKey={info.iconKey} size={12} />
                  <span>{info.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="modal-field">
          <span className="field-label">进度等级</span>
          <div className="chip-row">
            {FINITE_LEVELS.map((lvl) => {
              let cls = "toggle-chip";
              if (activeGame.progress === lvl.value) {
                if (lvl.value === 100) cls += " is-done-selected";
                else if (lvl.value > 0) cls += " is-playing-selected";
                else cls += " is-selected";
              }
              return (
                <button
                  key={lvl.value}
                  type="button"
                  className={cls}
                  aria-pressed={activeGame.progress === lvl.value}
                  onClick={() => handleSelectFiniteProgress(lvl.value)}
                >
                  {lvl.label}
                </button>
              );
            })}

            <button
              type="button"
              className={
                activeGame.progress === "endless"
                  ? "toggle-chip is-endless-selected"
                  : "toggle-chip"
              }
              aria-pressed={activeGame.progress === "endless"}
              onClick={handleToggleEndless}
            >
              <InfinityIcon size={12} />
              <span>长期</span>
            </button>
          </div>
        </div>

        {activeGame.progress === 0 && (
          <div className="modal-field">
            <span className="field-label">优先级（未开坑时生效）</span>
            <div className="chip-row">
              {PRIORITY_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={
                    activeGame.priority === opt.value
                      ? "toggle-chip is-selected"
                      : "toggle-chip"
                  }
                  aria-pressed={activeGame.priority === opt.value}
                  onClick={() => handleSelectPriority(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="modal-field">
          <span className="field-label">子项 / DLC（可选）</span>
          <div className="editor-children-list">
            {activeGame.children.map((child) => (
              <div key={child.id} className="editor-child-row">
                <input
                  type="text"
                  className="editor-child-title-input"
                  value={childTitleInputs[child.id] ?? child.title}
                  aria-label={`子项名称：${child.title}`}
                  title="点击可修改子项 / DLC 名称"
                  placeholder="子项名称"
                  onChange={(e) =>
                    handleChildTitleChange(child.id, e.target.value)
                  }
                  onBlur={() => handleChildTitleBlur(child.id, child.title)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      if (e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      setChildTitleInputs((prev) => ({
                        ...prev,
                        [child.id]: child.title
                      }));
                      e.currentTarget.blur();
                    }
                  }}
                />
                <div className="modal-footer-right">
                  <MiniProgressBar
                    title={child.title}
                    progress={child.progress}
                    isUnlocked={true}
                    alwaysExpanded={true}
                    onChange={(next) => handleChildProgress(child.id, next)}
                  />
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => handleRemoveChild(child.id)}
                  >
                    移除
                  </button>
                </div>
              </div>
            ))}

            <div className="editor-child-add">
              <input
                type="text"
                className="field-input"
                value={newChildTitle}
                placeholder="添加 DLC 或附带模式（如：DLC海葬）"
                onChange={(e) => setNewChildTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddChild();
                  }
                }}
              />
              <button
                type="button"
                className="btn-outline"
                onClick={handleAddChild}
              >
                + 添加子项
              </button>
            </div>
          </div>
        </div>

        <div className="modal-field">
          <span className="field-label">
            卡片封面背景（半透明，抓不到默认纯色）
          </span>

          <div className="cover-preview-bar">
            {showPreviewCover && activeGame.cover && (
              <CardCover
                src={activeGame.cover}
                onError={() => setPreviewFailedUrl(activeGame.cover)}
              />
            )}

            <span className="cover-preview-label">
              {showPreviewCover
                ? titleInput.trim() || "已设置封面背景"
                : activeGame.cover && previewFailedUrl === activeGame.cover
                  ? "封面加载失败，将回退为默认纯色背景"
                  : "当前：默认哑光纯色背景"}
            </span>

            <div className="modal-footer-right">
              <button
                type="button"
                className="btn-outline"
                disabled={coverLoading}
                onClick={() => {
                  const q = titleInput.trim();
                  if (!q) {
                    onShowToast("请先输入游戏名称再匹配封面");
                    return;
                  }
                  void runCoverSearch(q);
                }}
              >
                {coverLoading ? "检索中..." : "匹配封面"}
              </button>

              {activeGame.cover && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => setCoverUrl(null)}
                >
                  清除
                </button>
              )}
            </div>
          </div>

          {visibleCandidates.length > 0 ? (
            <div className="cover-candidates">
              {visibleCandidates.map((cand) => {
                const selected = activeGame.cover === cand.url;
                return (
                  <button
                    key={cand.url}
                    type="button"
                    className={
                      selected
                        ? "cover-cand-btn is-selected"
                        : "cover-cand-btn"
                    }
                    title={`${cand.label}（${cand.source}）`}
                    aria-pressed={selected}
                    onClick={() => setCoverUrl(selected ? null : cand.url)}
                  >
                    <img
                      className="cover-cand-img"
                      src={cand.url}
                      alt={cand.label}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => {
                        setFailedCandUrls((prev) => {
                          const next = new Set(prev);
                          next.add(cand.url);
                          return next;
                        });
                      }}
                    />
                    <span className="cover-cand-tag">
                      {cand.source} · {cand.label}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : coverError ? (
            <span className="cover-status-hint">{coverError}</span>
          ) : (
            coverCandidates.length > 0 && (
              <span className="cover-status-hint">
                候选封面图加载失败，将使用默认纯色背景
              </span>
            )
          )}

          <div className="cover-control-row">
            <input
              type="url"
              className="field-input"
              value={coverUrlInput}
              placeholder="或手动粘贴封面图链接（https://...）"
              onChange={(e) => setCoverUrlInput(e.target.value)}
              onBlur={handleManualCoverCommit}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleManualCoverCommit();
                }
              }}
            />
          </div>
        </div>

        <div className="modal-field">
          <label className="field-label" htmlFor="gameNoteInput">
            极短备注（可选，不填不占卡片空间）
          </label>
          <input
            id="gameNoteInput"
            type="text"
            className="field-input"
            value={noteInput}
            placeholder="如：卡在第二章 / 等史低"
            onChange={(e) => handleNoteChange(e.target.value)}
          />
        </div>

        <div className="modal-footer">
          {isCreate ? (
            <>
              <button type="button" className="btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!titleInput.trim()}
                onClick={handleSubmitDraft}
              >
                添加游戏
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={
                  confirmDelete ? "btn-danger is-confirming" : "btn-danger"
                }
                onClick={handleDeleteGame}
              >
                {confirmDelete ? "再次点击确认删除" : "删除游戏"}
              </button>
              <button type="button" className="btn-primary" onClick={onClose}>
                完成
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
