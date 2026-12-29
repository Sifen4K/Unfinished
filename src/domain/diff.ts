import type {
  DiffItem,
  GameItem,
  ManualColumnsRecord,
  SubItem
} from "../types/game";
import {
  CATEGORY_LABELS,
  GAME_CATEGORIES,
  areColumnArraysEqual,
  cloneColumns,
  findCardPositionInColumns,
  formatProgressLabel,
  getCategory,
  getEffectiveCategoryColumns,
  restoreCardToCommittedColumns
} from "./status";

function areStringArraysEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areChildrenEqual(
  a: readonly SubItem[],
  b: readonly SubItem[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ca = a[i];
    const cb = b[i];
    if (!ca || !cb) return false;
    if (
      ca.id !== cb.id ||
      ca.title !== cb.title ||
      ca.progress !== cb.progress
    ) {
      return false;
    }
  }
  return true;
}

export function areGamesEqual(a: GameItem, b: GameItem): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    (a.cover ?? null) === (b.cover ?? null) &&
    a.progress === b.progress &&
    a.priority === b.priority &&
    a.note === b.note &&
    areStringArraysEqual(a.platforms, b.platforms) &&
    areChildrenEqual(a.children, b.children)
  );
}

function findSingleMovedCardInColumns(
  prevCols: readonly (readonly string[])[],
  currCols: readonly (readonly string[])[]
): { id: string; fromCol: number; toCol: number } | null {
  const allIds = currCols.flat();
  if (allIds.length === 0) return null;

  for (const id of allIds) {
    const prevWithout = prevCols.map((col) => col.filter((x) => x !== id));
    const currWithout = currCols.map((col) => col.filter((x) => x !== id));
    if (areColumnArraysEqual(prevWithout, currWithout)) {
      const fromPos = findCardPositionInColumns(prevCols, id);
      const toPos = findCardPositionInColumns(currCols, id);
      if (
        fromPos &&
        toPos &&
        (fromPos.colIndex !== toPos.colIndex ||
          fromPos.rowIndex !== toPos.rowIndex)
      ) {
        return { id, fromCol: fromPos.colIndex, toCol: toPos.colIndex };
      }
    }
  }
  return null;
}

function findRelativeInsertIndex<T extends { id: string }>(
  committedList: readonly T[],
  currentList: readonly T[],
  committedIdx: number
): number {
  for (let i = committedIdx + 1; i < committedList.length; i += 1) {
    const neighbor = committedList[i];
    if (!neighbor) continue;
    const foundIdx = currentList.findIndex((item) => item.id === neighbor.id);
    if (foundIdx !== -1) return foundIdx;
  }
  for (let i = committedIdx - 1; i >= 0; i -= 1) {
    const neighbor = committedList[i];
    if (!neighbor) continue;
    const foundIdx = currentList.findIndex((item) => item.id === neighbor.id);
    if (foundIdx !== -1) return foundIdx + 1;
  }
  return Math.min(committedIdx, currentList.length);
}

function summarizeNoteChange(prevNote: string, nextNote: string): string {
  if (!prevNote && nextNote) return `添加备注「${nextNote}」`;
  if (prevNote && !nextNote) return `清除备注「${prevNote}」`;
  return `备注「${prevNote}」→「${nextNote}」`;
}

function summarizeCoverChange(
  prevCover: string | null,
  nextCover: string | null
): string {
  if (!prevCover && nextCover) return "设置封面";
  if (prevCover && !nextCover) return "清除封面";
  return "更换封面";
}

export function computeDiffs(
  committedGames: readonly GameItem[],
  currentGames: readonly GameItem[],
  options?: {
    committedColumns?: ManualColumnsRecord;
    currentColumns?: ManualColumnsRecord;
  }
): DiffItem[] {
  const committedColumns = options?.committedColumns ?? {};
  const currentColumns = options?.currentColumns ?? {};
  const committedMap = new Map(committedGames.map((g) => [g.id, g]));
  const currentMap = new Map(currentGames.map((g) => [g.id, g]));
  const diffs: DiffItem[] = [];

  for (const g of currentGames) {
    const prev = committedMap.get(g.id);
    if (!prev) {
      const detail = `${g.platforms.join(" / ")} · ${formatProgressLabel(g.progress)}`;
      diffs.push({
        key: `add:${g.id}`,
        id: g.id,
        type: "add",
        kind: "add",
        title: g.title,
        detail,
        text: `+ 新增《${g.title}》(${detail})`
      });
      continue;
    }

    if (areGamesEqual(prev, g)) continue;

    if (prev.title !== g.title) {
      const detail = `改名：${prev.title} → ${g.title}`;
      diffs.push({
        key: `mod-title:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-title",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }

    if (prev.progress !== g.progress) {
      const detail = `进度 ${formatProgressLabel(prev.progress)} → ${formatProgressLabel(g.progress)}`;
      diffs.push({
        key: `mod-progress:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-progress",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }

    if (g.progress === 0 && prev.priority !== g.priority) {
      const detail = `优先级 ${prev.priority ? `P${prev.priority}` : "无"} → ${g.priority ? `P${g.priority}` : "无"}`;
      diffs.push({
        key: `mod-priority:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-priority",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }

    if (!areStringArraysEqual(prev.platforms, g.platforms)) {
      const detail = `平台 → ${g.platforms.join(" / ")}`;
      diffs.push({
        key: `mod-platforms:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-platforms",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }

    if (!areChildrenEqual(prev.children, g.children)) {
      const prevChildMap = new Map(prev.children.map((c) => [c.id, c]));
      const currChildMap = new Map(g.children.map((c) => [c.id, c]));

      for (const c of g.children) {
        const pc = prevChildMap.get(c.id);
        if (!pc) {
          const detail =
            c.progress > 0
              ? `新增子项「${c.title}」(${formatProgressLabel(c.progress)})`
              : `新增子项「${c.title}」`;
          diffs.push({
            key: `child-add:${g.id}:${c.id}`,
            id: g.id,
            childId: c.id,
            type: "mod",
            kind: "child-add",
            title: g.title,
            detail,
            text: `~ ${g.title}：${detail}`
          });
        } else {
          if (pc.title !== c.title) {
            const detail = `子项改名「${pc.title}」→「${c.title}」`;
            diffs.push({
              key: `child-rename:${g.id}:${c.id}`,
              id: g.id,
              childId: c.id,
              type: "mod",
              kind: "child-rename",
              title: g.title,
              detail,
              text: `~ ${g.title}：${detail}`
            });
          }
          if (pc.progress !== c.progress) {
            const detail = `子项「${c.title}」${formatProgressLabel(pc.progress)} → ${formatProgressLabel(c.progress)}`;
            diffs.push({
              key: `child-progress:${g.id}:${c.id}`,
              id: g.id,
              childId: c.id,
              type: "mod",
              kind: "child-progress",
              title: g.title,
              detail,
              text: `~ ${g.title}：${detail}`
            });
          }
        }
      }

      for (const pc of prev.children) {
        if (!currChildMap.has(pc.id)) {
          const detail = `移除子项「${pc.title}」`;
          diffs.push({
            key: `child-del:${g.id}:${pc.id}`,
            id: g.id,
            childId: pc.id,
            type: "mod",
            kind: "child-del",
            title: g.title,
            detail,
            text: `~ ${g.title}：${detail}`
          });
        }
      }
    }

    if (prev.note !== g.note) {
      const detail = summarizeNoteChange(prev.note, g.note);
      diffs.push({
        key: `mod-note:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-note",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }

    if ((prev.cover ?? null) !== (g.cover ?? null)) {
      const detail = summarizeCoverChange(prev.cover ?? null, g.cover ?? null);
      diffs.push({
        key: `mod-cover:${g.id}`,
        id: g.id,
        type: "mod",
        kind: "mod-cover",
        title: g.title,
        detail,
        text: `~ ${g.title}：${detail}`
      });
    }
  }

  for (const prev of committedGames) {
    if (!currentMap.has(prev.id)) {
      diffs.push({
        key: `del:${prev.id}`,
        id: prev.id,
        type: "del",
        kind: "del",
        title: prev.title,
        detail: "从列表中删除",
        text: `× 删除《${prev.title}》`
      });
    }
  }

  // Detect per-category manual column layout changes
  for (const cat of GAME_CATEGORIES) {
    const hasCommittedManual = Boolean(committedColumns[cat]);
    const hasCurrentManual = Boolean(currentColumns[cat]);
    if (!hasCommittedManual && !hasCurrentManual) continue;

    const committedCols = getEffectiveCategoryColumns(
      committedGames,
      committedColumns,
      cat
    );
    const currentCols = getEffectiveCategoryColumns(
      currentGames,
      currentColumns,
      cat
    );

    const committedIdSet = new Set(committedCols.flat());
    const currentIdSet = new Set(currentCols.flat());

    const committedCommon = committedCols.map((col) =>
      col.filter((id) => currentIdSet.has(id))
    );
    const currentCommon = currentCols.map((col) =>
      col.filter((id) => committedIdSet.has(id))
    );

    if (!areColumnArraysEqual(committedCommon, currentCommon)) {
      const moved = findSingleMovedCardInColumns(committedCommon, currentCommon);
      const movedTitle = moved ? currentMap.get(moved.id)?.title : null;
      const detail =
        moved && movedTitle
          ? moved.fromCol !== moved.toCol
            ? `将《${movedTitle}》移至第 ${moved.toCol + 1} 列`
            : `调整《${movedTitle}》位置`
          : "手动调整列排序";
      const label = CATEGORY_LABELS[cat];

      diffs.push({
        key: `order:${cat}`,
        id: cat,
        type: "order",
        kind: "order",
        category: cat,
        title: label,
        detail,
        text: `↕ ${label}：${detail}`
      });
    }
  }

  return diffs;
}

export function revertSingleDiffState(
  committedGames: readonly GameItem[],
  currentGames: readonly GameItem[],
  diff: DiffItem,
  options?: {
    committedColumns?: ManualColumnsRecord;
    currentColumns?: ManualColumnsRecord;
  }
): { games: GameItem[]; columns: ManualColumnsRecord } {
  const committedColumns = options?.committedColumns ?? {};
  const nextColumns: ManualColumnsRecord = {};
  if (options?.currentColumns) {
    for (const cat of GAME_CATEGORIES) {
      const cols = options.currentColumns[cat];
      if (cols) nextColumns[cat] = cloneColumns(cols);
    }
  }
  const next = structuredClone([...currentGames]);

  if (diff.kind === "order" && diff.category) {
    const cat = diff.category;
    const baseCols = committedColumns[cat];
    if (!baseCols) {
      delete nextColumns[cat];
    } else {
      const currentCatIds = new Set(
        next.filter((g) => getCategory(g) === cat).map((g) => g.id)
      );
      const restored = baseCols.map((col) =>
        col.filter((id) => currentCatIds.has(id))
      );
      const restoredSet = new Set(restored.flat());
      const extras = next
        .filter((g) => getCategory(g) === cat && !restoredSet.has(g.id))
        .map((g) => g.id);
      if (extras.length > 0) {
        restored[0]?.unshift(...extras);
      }
      nextColumns[cat] = restored;
    }
    return { games: next, columns: nextColumns };
  }

  const committedIdx = committedGames.findIndex((g) => g.id === diff.id);

  if (diff.kind === "add") {
    for (const cat of GAME_CATEGORIES) {
      const cols = nextColumns[cat];
      if (cols) {
        nextColumns[cat] = cols.map((col) => col.filter((id) => id !== diff.id));
      }
    }
    return {
      games: next.filter((g) => g.id !== diff.id),
      columns: nextColumns
    };
  }

  if (diff.kind === "del" && committedIdx !== -1) {
    const committed = committedGames[committedIdx];
    if (!committed) return { games: next, columns: nextColumns };
    if (!next.some((g) => g.id === committed.id)) {
      const insertAt = findRelativeInsertIndex(
        committedGames,
        next,
        committedIdx
      );
      next.splice(insertAt, 0, structuredClone(committed));
      const committedCat = getCategory(committed);
      if (nextColumns[committedCat]) {
        const committedCatCols = getEffectiveCategoryColumns(
          committedGames,
          committedColumns,
          committedCat
        );
        nextColumns[committedCat] = restoreCardToCommittedColumns(
          nextColumns[committedCat],
          committedCatCols,
          committed.id
        );
      }
    }
    return { games: next, columns: nextColumns };
  }

  const committed = committedIdx !== -1 ? committedGames[committedIdx] : null;
  const currentIdx = next.findIndex((g) => g.id === diff.id);
  const curr = currentIdx !== -1 ? next[currentIdx] : null;
  if (!committed || !curr) {
    return { games: next, columns: nextColumns };
  }

  const prevCurrCat = getCategory(curr);

  switch (diff.kind) {
    case "mod-title":
      curr.title = committed.title;
      break;
    case "mod-progress":
      curr.progress = committed.progress;
      curr.priority = committed.progress === 0 ? committed.priority : null;
      break;
    case "mod-priority":
      curr.priority = curr.progress === 0 ? committed.priority : null;
      break;
    case "mod-platforms":
      curr.platforms = [...committed.platforms];
      break;
    case "mod-note":
      curr.note = committed.note;
      break;
    case "mod-cover":
      curr.cover = committed.cover;
      break;
    case "child-add":
      if (diff.childId) {
        curr.children = curr.children.filter((c) => c.id !== diff.childId);
      }
      break;
    case "child-del": {
      if (diff.childId && !curr.children.some((c) => c.id === diff.childId)) {
        const pcIdx = committed.children.findIndex(
          (c) => c.id === diff.childId
        );
        const pc = pcIdx !== -1 ? committed.children[pcIdx] : null;
        if (pc) {
          const insertAt = findRelativeInsertIndex(
            committed.children,
            curr.children,
            pcIdx
          );
          curr.children.splice(insertAt, 0, structuredClone(pc));
        }
      }
      break;
    }
    case "child-rename": {
      if (diff.childId) {
        const pc = committed.children.find((c) => c.id === diff.childId);
        const targetChild = curr.children.find((c) => c.id === diff.childId);
        if (pc && targetChild) {
          targetChild.title = pc.title;
        }
      }
      break;
    }
    case "child-progress": {
      if (diff.childId) {
        const pc = committed.children.find((c) => c.id === diff.childId);
        const targetChild = curr.children.find((c) => c.id === diff.childId);
        if (pc && targetChild) {
          targetChild.progress = pc.progress;
        }
      }
      break;
    }
  }

  const nextCurrCat = getCategory(curr);
  if (prevCurrCat !== nextCurrCat) {
    if (nextColumns[prevCurrCat]) {
      nextColumns[prevCurrCat] = nextColumns[prevCurrCat].map((col) =>
        col.filter((id) => id !== curr.id)
      );
    }
    if (nextColumns[nextCurrCat]) {
      const committedCat = getCategory(committed);
      if (nextCurrCat === committedCat) {
        const committedCatCols = getEffectiveCategoryColumns(
          committedGames,
          committedColumns,
          committedCat
        );
        nextColumns[nextCurrCat] = restoreCardToCommittedColumns(
          nextColumns[nextCurrCat],
          committedCatCols,
          curr.id
        );
      } else {
        const cleaned = nextColumns[nextCurrCat].map((col) =>
          col.filter((id) => id !== curr.id)
        );
        cleaned[0]?.unshift(curr.id);
        nextColumns[nextCurrCat] = cleaned;
      }
    }
  }

  return { games: next, columns: nextColumns };
}

export function revertSingleDiff(
  committedGames: readonly GameItem[],
  currentGames: readonly GameItem[],
  diff: DiffItem
): GameItem[] {
  return revertSingleDiffState(committedGames, currentGames, diff).games;
}

export function buildCommitMessage(diffs: readonly DiffItem[]): string {
  const addedIds = new Set<string>();
  const modifiedIds = new Set<string>();
  const deletedIds = new Set<string>();
  let reordered = 0;

  for (const d of diffs) {
    if (d.type === "add") addedIds.add(d.id);
    else if (d.type === "mod") modifiedIds.add(d.id);
    else if (d.type === "del") deletedIds.add(d.id);
    else if (d.type === "order") reordered += 1;
  }

  const parts: string[] = [];
  if (addedIds.size > 0) parts.push(`新增 ${addedIds.size}`);
  if (modifiedIds.size > 0) parts.push(`更新 ${modifiedIds.size}`);
  if (deletedIds.size > 0) parts.push(`删除 ${deletedIds.size}`);
  if (reordered > 0) parts.push("调整排序");

  return parts.length > 0
    ? `chore(games): ${parts.join("，")}`
    : "chore(games): 更新游戏记录";
}
