import type {
  DiffItem,
  DiffKind,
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
        text: `~ ${g.title}：${detail}`,
        previousValue: prev.title,
        nextValue: g.title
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
              text: `~ ${g.title}：${detail}`,
              previousValue: pc.title,
              nextValue: c.title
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
        text: `~ ${g.title}：${detail}`,
        previousValue: prev.note,
        nextValue: g.note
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

const COMMIT_PREFIX = "chore(games): ";
const COMMIT_FALLBACK = "chore(games): 更新游戏记录";
const COMMIT_SOFT_LIMIT = 110;
const COMMIT_HARD_LIMIT = 135;

const MOD_KIND_PRIORITY: Record<DiffKind, number> = {
  add: 0,
  "mod-title": 1,
  "mod-progress": 2,
  "mod-priority": 3,
  "mod-platforms": 4,
  "child-add": 5,
  "child-rename": 6,
  "child-progress": 7,
  "child-del": 8,
  "mod-note": 9,
  "mod-cover": 10,
  del: 11,
  order: 12
};

const MOD_DIMENSION_LABELS: Partial<Record<DiffKind, string>> = {
  "mod-title": "名称",
  "mod-progress": "进度",
  "mod-priority": "优先级",
  "mod-platforms": "平台",
  "child-add": "子项",
  "child-rename": "子项",
  "child-progress": "子项",
  "child-del": "子项",
  "mod-note": "备注",
  "mod-cover": "封面"
};

interface ModGroup {
  id: string;
  title: string;
  diffs: DiffItem[];
}

interface CommitDiffGroups {
  adds: DiffItem[];
  mods: ModGroup[];
  dels: DiffItem[];
  orders: DiffItem[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PROGRESS_LABEL_PATTERN = (
  [0, 25, 50, 75, 100, "endless"] as const
)
  .map((p) => escapeRegExp(formatProgressLabel(p)))
  .join("|");

const CHILD_ADD_RE = new RegExp(
  `^新增子项「([\\s\\S]*)」(\\((?:${PROGRESS_LABEL_PATTERN})\\))?$`
);
const CHILD_PROGRESS_RE = new RegExp(
  `^子项「([\\s\\S]*)」((?:${PROGRESS_LABEL_PATTERN}) → (?:${PROGRESS_LABEL_PATTERN}))$`
);

function sanitizeInlineText(value: string): string {
  return value
    .replace(/[\r\n\t\v\f\u0085\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function truncateText(value: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const chars = Array.from(value);
  if (chars.length <= maxChars) return value;
  if (maxChars === 1) return "…";
  const prefix = chars.slice(0, maxChars - 1).join("").trimEnd();
  return prefix ? `${prefix}…` : "…";
}

function formatGameTitle(rawTitle: string, maxChars?: number): string {
  let clean = sanitizeInlineText(rawTitle);
  if (!clean) return "未命名游戏";
  if (clean.startsWith("《") && clean.endsWith("》")) {
    clean = clean.slice(1, -1).trim();
    if (!clean) return "未命名游戏";
  }
  if (maxChars !== undefined) {
    clean = truncateText(clean, maxChars);
  }
  return `《${clean}》`;
}

function formatTitleList(
  titles: readonly string[],
  options: { maxAll: number; collapsedKeep: number; maxTitleChars?: number }
): string {
  const count = titles.length;
  if (count <= options.maxAll) {
    return titles
      .map((t) => formatGameTitle(t, options.maxTitleChars))
      .join("、");
  }
  const shown = titles
    .slice(0, options.collapsedKeep)
    .map((t) => formatGameTitle(t, options.maxTitleChars))
    .join("、");
  return `${shown}等 ${count} 款`;
}

function extractPreviousTitle(diff: DiffItem): string | null {
  if (diff.previousValue !== undefined) {
    const prev = sanitizeInlineText(diff.previousValue);
    return prev || null;
  }
  const prefix = "改名：";
  const suffix = ` → ${diff.title}`;
  if (
    diff.detail.length >= prefix.length + suffix.length &&
    diff.detail.startsWith(prefix) &&
    diff.detail.endsWith(suffix)
  ) {
    const prev = sanitizeInlineText(
      diff.detail.slice(prefix.length, diff.detail.length - suffix.length)
    );
    return prev || null;
  }
  return null;
}

function formatStandaloneRenameClause(
  prevTitle: string,
  nextTitle: string,
  maxTitleChars?: number
): string {
  const formattedPrev = formatGameTitle(prevTitle, maxTitleChars);
  const formattedNext = formatGameTitle(nextTitle, maxTitleChars);
  if (formattedPrev !== formattedNext) {
    return `改名${formattedPrev}→${formattedNext}`;
  }

  const cleanPrev = sanitizeInlineText(prevTitle);
  const cleanNext = sanitizeInlineText(nextTitle);
  if (
    cleanPrev &&
    cleanNext &&
    cleanPrev !== cleanNext &&
    formatGameTitle(prevTitle) === formatGameTitle(nextTitle)
  ) {
    const shownPrev =
      maxTitleChars !== undefined
        ? truncateText(cleanPrev, maxTitleChars)
        : cleanPrev;
    const shownNext =
      maxTitleChars !== undefined
        ? truncateText(cleanNext, maxTitleChars)
        : cleanNext;
    if (shownPrev !== shownNext) {
      return `改名「${shownPrev}」→「${shownNext}」`;
    }
  }

  return `更新${formattedNext}（更新名称）`;
}

function formatNoteCommitDetail(diff: DiffItem, shortOnly: boolean): string {
  if (diff.previousValue !== undefined && diff.nextValue !== undefined) {
    if (!diff.previousValue && diff.nextValue) {
      if (shortOnly) return "添加备注";
      const content = sanitizeInlineText(diff.nextValue);
      return content ? `添加备注「${truncateText(content, 14)}」` : "添加备注";
    }
    if (diff.previousValue && !diff.nextValue) {
      return "清除备注";
    }
    if (shortOnly) return "更新备注";
    const content = sanitizeInlineText(diff.nextValue);
    return content ? `更新备注「${truncateText(content, 14)}」` : "更新备注";
  }

  const clean = sanitizeInlineText(diff.detail);
  if (clean.startsWith("添加备注「") && clean.endsWith("」")) {
    if (shortOnly) return "添加备注";
    const content = clean.slice("添加备注「".length, -1).trim();
    return content ? `添加备注「${truncateText(content, 14)}」` : "添加备注";
  }
  if (clean.startsWith("清除备注")) {
    return "清除备注";
  }
  if (clean.startsWith("备注「") && clean.endsWith("」")) {
    if (shortOnly) return "更新备注";
    const arrowIdx = clean.lastIndexOf("」→「");
    if (arrowIdx !== -1) {
      const nextContent = clean.slice(arrowIdx + "」→「".length, -1).trim();
      return nextContent
        ? `更新备注「${truncateText(nextContent, 14)}」`
        : "更新备注";
    }
  }
  return shortOnly ? "更新备注" : truncateText(clean, 24);
}

function formatPlatformsCommitDetail(
  detail: string,
  compact: boolean,
  tight: boolean
): string {
  const clean = sanitizeInlineText(detail);
  const prefix = "平台 → ";
  if (!compact || !clean.startsWith(prefix)) return clean;
  const platforms = clean
    .slice(prefix.length)
    .split(" / ")
    .map((p) => p.trim())
    .filter(Boolean);
  if (platforms.length <= 3) return clean;
  const keep = tight ? 1 : 2;
  return `平台 → ${platforms.slice(0, keep).join(" / ")} 等 ${platforms.length} 个`;
}

function isChildModKind(kind: DiffKind): boolean {
  return (
    kind === "child-add" ||
    kind === "child-rename" ||
    kind === "child-progress" ||
    kind === "child-del"
  );
}

function formatChildCommitDetail(
  diff: DiffItem,
  maxChildChars?: number
): string | null {
  const clean = sanitizeInlineText(diff.detail);
  if (maxChildChars === undefined) {
    return clean;
  }

  if (diff.kind === "child-add") {
    const match = CHILD_ADD_RE.exec(clean);
    if (match) {
      const title = match[1]?.trim() ?? "";
      const progressSuffix = match[2] ?? "";
      const shown = title ? truncateText(title, maxChildChars) : "子项";
      return `新增子项「${shown}」${progressSuffix}`;
    }
    return null;
  }

  if (diff.kind === "child-del") {
    if (clean.startsWith("移除子项「") && clean.endsWith("」")) {
      const title = clean.slice("移除子项「".length, -1).trim();
      const shown = title ? truncateText(title, maxChildChars) : "子项";
      return `移除子项「${shown}」`;
    }
    return null;
  }

  if (diff.kind === "child-progress") {
    const match = CHILD_PROGRESS_RE.exec(clean);
    if (match) {
      const title = match[1]?.trim() ?? "";
      const transition = match[2] ?? "";
      const shown = title ? truncateText(title, maxChildChars) : "子项";
      return `子项「${shown}」${transition}`;
    }
    return null;
  }

  if (diff.kind === "child-rename") {
    let prevTitle: string | null = null;
    let nextTitle: string | null = null;
    if (diff.previousValue !== undefined && diff.nextValue !== undefined) {
      prevTitle = sanitizeInlineText(diff.previousValue);
      nextTitle = sanitizeInlineText(diff.nextValue);
    } else if (clean.startsWith("子项改名「") && clean.endsWith("」")) {
      const body = clean.slice("子项改名「".length, -1);
      const arrowIdx = body.lastIndexOf("」→「");
      if (arrowIdx !== -1) {
        prevTitle = body.slice(0, arrowIdx).trim();
        nextTitle = body.slice(arrowIdx + "」→「".length).trim();
      }
    }
    if (prevTitle !== null && nextTitle !== null) {
      const renameMax = Math.max(6, Math.floor(maxChildChars * 0.7));
      const shownPrev = truncateText(prevTitle, renameMax);
      const shownNext = truncateText(nextTitle, renameMax);
      if (shownPrev && shownNext && shownPrev !== shownNext) {
        return `子项改名「${shownPrev}」→「${shownNext}」`;
      }
      return nextTitle
        ? `重命名子项「${truncateText(nextTitle, maxChildChars)}」`
        : "重命名子项";
    }
    return null;
  }

  return null;
}

function summarizeChildDiffs(childDiffs: readonly DiffItem[]): string {
  const kinds = new Set(childDiffs.map((d) => d.kind));
  const count = childDiffs.length;
  if (kinds.size === 1) {
    const only = childDiffs[0]?.kind;
    if (only === "child-add") return `新增 ${count} 个子项`;
    if (only === "child-del") return `移除 ${count} 个子项`;
    if (only === "child-progress") return `更新 ${count} 个子项进度`;
    if (only === "child-rename") return `重命名 ${count} 个子项`;
  }
  return `更新 ${count} 处子项`;
}

function formatSingleModDetail(
  diff: DiffItem,
  options: {
    shortNotes: boolean;
    compactPlatforms: boolean;
    maxTitleChars?: number;
    maxChildTitleChars?: number;
    maxDetailChars?: number;
  }
): string {
  if (diff.kind === "mod-title") {
    const prevTitle = extractPreviousTitle(diff);
    if (prevTitle) {
      const shown =
        options.maxTitleChars !== undefined
          ? truncateText(prevTitle, options.maxTitleChars)
          : prevTitle;
      return `原名「${shown}」`;
    }
    return "更新名称";
  }

  if (diff.kind === "mod-note") {
    return formatNoteCommitDetail(diff, options.shortNotes);
  }

  if (diff.kind === "mod-platforms") {
    const formatted = formatPlatformsCommitDetail(
      diff.detail,
      options.compactPlatforms,
      options.maxDetailChars !== undefined
    );
    return options.maxDetailChars !== undefined
      ? truncateText(formatted, options.maxDetailChars)
      : formatted;
  }

  if (isChildModKind(diff.kind)) {
    const formatted = formatChildCommitDetail(diff, options.maxChildTitleChars);
    if (formatted !== null) {
      return formatted;
    }
  }

  const clean = sanitizeInlineText(diff.detail);
  return options.maxDetailChars !== undefined
    ? truncateText(clean, options.maxDetailChars)
    : clean;
}

function summarizeGameModParts(
  gameDiffs: readonly DiffItem[],
  options: {
    maxParts: number;
    shortNotes: boolean;
    compactPlatforms: boolean;
    maxTitleChars?: number;
    maxChildTitleChars?: number;
    maxDetailChars?: number;
  }
): string {
  const sorted = [...gameDiffs].sort(
    (a, b) => MOD_KIND_PRIORITY[a.kind] - MOD_KIND_PRIORITY[b.kind]
  );

  const beforeChild: DiffItem[] = [];
  const childDiffs: DiffItem[] = [];
  const afterChild: DiffItem[] = [];

  for (const d of sorted) {
    if (isChildModKind(d.kind)) {
      childDiffs.push(d);
    } else if (MOD_KIND_PRIORITY[d.kind] < MOD_KIND_PRIORITY["child-add"]) {
      beforeChild.push(d);
    } else {
      afterChild.push(d);
    }
  }

  const collapseChildren =
    childDiffs.length >= 3 ||
    (childDiffs.length >= 2 && sorted.length > options.maxParts);

  const parts: string[] = [];
  for (const d of beforeChild) {
    const text = formatSingleModDetail(d, options);
    if (text) parts.push(text);
  }
  if (childDiffs.length > 0) {
    if (collapseChildren) {
      parts.push(summarizeChildDiffs(childDiffs));
    } else {
      for (const d of childDiffs) {
        const text = formatSingleModDetail(d, options);
        if (text) parts.push(text);
      }
    }
  }
  for (const d of afterChild) {
    const text = formatSingleModDetail(d, options);
    if (text) parts.push(text);
  }

  if (parts.length <= options.maxParts) {
    return parts.join("、");
  }
  const shown = parts.slice(0, Math.max(1, options.maxParts - 1));
  return `${shown.join("、")} 等 ${sorted.length} 项`;
}

function collectModDimensions(modGroups: readonly ModGroup[]): string {
  const seen = new Set<string>();
  const ordered: Array<{ label: string; priority: number }> = [];

  for (const group of modGroups) {
    for (const d of group.diffs) {
      const label = MOD_DIMENSION_LABELS[d.kind];
      if (label && !seen.has(label)) {
        seen.add(label);
        ordered.push({ label, priority: MOD_KIND_PRIORITY[d.kind] });
      }
    }
  }

  ordered.sort((a, b) => a.priority - b.priority);
  const labels = ordered.map((item) => item.label);
  if (labels.length === 0) return "";
  if (labels.length <= 3) return labels.join("、");
  return `${labels.slice(0, 3).join("、")}等`;
}

function groupDiffsForCommit(diffs: readonly DiffItem[]): CommitDiffGroups {
  const adds: DiffItem[] = [];
  const addedIds = new Set<string>();
  const modMap = new Map<string, ModGroup>();
  const modKeySeen = new Set<string>();
  const dels: DiffItem[] = [];
  const deletedIds = new Set<string>();
  const orders: DiffItem[] = [];
  const orderIds = new Set<string>();

  for (const d of diffs) {
    if (d.type === "add") {
      if (!addedIds.has(d.id)) {
        addedIds.add(d.id);
        adds.push(d);
      }
    } else if (d.type === "mod") {
      if (modKeySeen.has(d.key)) continue;
      modKeySeen.add(d.key);
      let group = modMap.get(d.id);
      if (!group) {
        group = { id: d.id, title: d.title, diffs: [] };
        modMap.set(d.id, group);
      }
      group.diffs.push(d);
    } else if (d.type === "del") {
      if (!deletedIds.has(d.id)) {
        deletedIds.add(d.id);
        dels.push(d);
      }
    } else if (d.type === "order") {
      if (!orderIds.has(d.id)) {
        orderIds.add(d.id);
        orders.push(d);
      }
    }
  }

  orders.sort((a, b) => {
    const idxA = a.category ? GAME_CATEGORIES.indexOf(a.category) : -1;
    const idxB = b.category ? GAME_CATEGORIES.indexOf(b.category) : -1;
    const rankA = idxA === -1 ? GAME_CATEGORIES.length : idxA;
    const rankB = idxB === -1 ? GAME_CATEGORIES.length : idxB;
    return rankA - rankB;
  });

  return {
    adds,
    mods: [...modMap.values()],
    dels,
    orders
  };
}

function isGenericOrderDetail(detail: string): boolean {
  const clean = sanitizeInlineText(detail);
  return !clean || clean === "手动调整列排序";
}

function formatCommitWithTier(
  groups: CommitDiffGroups,
  tier: 0 | 1 | 2
): string {
  const { adds, mods, dels, orders } = groups;
  const groupCount =
    (adds.length > 0 ? 1 : 0) +
    (mods.length > 0 ? 1 : 0) +
    (dels.length > 0 ? 1 : 0) +
    (orders.length > 0 ? 1 : 0);

  if (groupCount === 0) return COMMIT_FALLBACK;

  const totalItems = adds.length + mods.length + dels.length + orders.length;
  const maxTitleChars = tier === 2 ? 16 : undefined;
  const maxChildTitleChars =
    tier === 2 ? (groupCount >= 2 ? 10 : 12) : undefined;
  const maxDetailChars = tier === 2 ? (groupCount >= 2 ? 24 : 28) : undefined;
  const listOptions =
    tier === 0
      ? { maxAll: 3, collapsedKeep: 2 }
      : tier === 1
        ? { maxAll: groupCount > 1 ? 2 : 3, collapsedKeep: 2 }
        : {
            maxAll: groupCount >= 3 ? 1 : 2,
            collapsedKeep: groupCount >= 3 ? 1 : 2,
            maxTitleChars
          };

  const clauses: string[] = [];

  if (adds.length > 0) {
    const firstAdd = adds[0]!;
    if (tier === 0 && totalItems === 1) {
      const detail = sanitizeInlineText(firstAdd.detail);
      clauses.push(
        detail
          ? `新增${formatGameTitle(firstAdd.title)}（${detail}）`
          : `新增${formatGameTitle(firstAdd.title)}`
      );
    } else {
      clauses.push(
        `新增${formatTitleList(
          adds.map((d) => d.title),
          listOptions
        )}`
      );
    }
  }

  if (mods.length > 0) {
    if (mods.length === 1) {
      const only = mods[0]!;
      const onlyDiff = only.diffs.length === 1 ? only.diffs[0] : null;
      const prevTitle =
        onlyDiff?.kind === "mod-title" ? extractPreviousTitle(onlyDiff) : null;
      if (prevTitle) {
        clauses.push(
          formatStandaloneRenameClause(prevTitle, only.title, maxTitleChars)
        );
      } else if (tier === 2 && groupCount >= 3 && only.diffs.length >= 2) {
        const dims = collectModDimensions([only]);
        clauses.push(
          dims
            ? `更新${formatGameTitle(only.title, maxTitleChars)}（${dims}）`
            : `更新${formatGameTitle(only.title, maxTitleChars)}`
        );
      } else {
        const detail = summarizeGameModParts(only.diffs, {
          maxParts: tier === 0 ? 3 : tier === 2 && groupCount >= 2 ? 1 : 2,
          shortNotes: tier > 0,
          compactPlatforms: tier > 0,
          maxTitleChars,
          maxChildTitleChars,
          maxDetailChars
        });
        clauses.push(
          detail
            ? `更新${formatGameTitle(only.title, maxTitleChars)}（${detail}）`
            : `更新${formatGameTitle(only.title, maxTitleChars)}`
        );
      }
    } else if ((mods.length === 2 || mods.length === 3) && tier === 0) {
      const items = mods.map((g) => {
        const detail = summarizeGameModParts(g.diffs, {
          maxParts: 2,
          shortNotes: false,
          compactPlatforms: false
        });
        return detail
          ? `${formatGameTitle(g.title)}（${detail}）`
          : formatGameTitle(g.title);
      });
      clauses.push(`更新${items.join("、")}`);
    } else {
      const modListOptions =
        mods.length >= 4
          ? tier === 2 && groupCount >= 3
            ? { maxAll: 1, collapsedKeep: 1, maxTitleChars }
            : { maxAll: 2, collapsedKeep: 2, maxTitleChars }
          : listOptions;
      const list = formatTitleList(
        mods.map((g) => g.title),
        modListOptions
      );
      const dims = collectModDimensions(mods);
      clauses.push(dims ? `更新${list}（${dims}）` : `更新${list}`);
    }
  }

  if (dels.length > 0) {
    clauses.push(
      `删除${formatTitleList(
        dels.map((d) => d.title),
        listOptions
      )}`
    );
  }

  if (orders.length > 0) {
    if (orders.length === 1) {
      const only = orders[0]!;
      const catLabel = sanitizeInlineText(only.title) || "列表";
      if (isGenericOrderDetail(only.detail)) {
        clauses.push(`调整「${catLabel}」列排序`);
      } else if (tier === 0) {
        clauses.push(
          `调整「${catLabel}」排序（${sanitizeInlineText(only.detail)}）`
        );
      } else {
        clauses.push(`调整「${catLabel}」排序`);
      }
    } else if (
      orders.length === 2 &&
      tier === 0 &&
      groupCount === 1 &&
      orders.some((o) => !isGenericOrderDetail(o.detail))
    ) {
      const details = orders.map((o) => {
        const catLabel = sanitizeInlineText(o.title) || "列表";
        const detail = isGenericOrderDetail(o.detail)
          ? "调整列排序"
          : sanitizeInlineText(o.detail);
        return `${catLabel}：${detail}`;
      });
      clauses.push(`调整排序（${details.join("；")}）`);
    } else {
      const cats = orders
        .map((o) => sanitizeInlineText(o.title) || "列表")
        .join("、");
      const allGeneric = orders.every((o) => isGenericOrderDetail(o.detail));
      clauses.push(`调整「${cats}」${allGeneric ? "列排序" : "排序"}`);
    }
  }

  return `${COMMIT_PREFIX}${clauses.join("；")}`;
}

function formatCommitTier3(groups: CommitDiffGroups): string {
  const { adds, mods, dels, orders } = groups;
  const clauses: string[] = [];

  if (adds.length === 1) {
    clauses.push(`新增${formatGameTitle(adds[0]!.title, 12)}`);
  } else if (adds.length > 1) {
    clauses.push(`新增 ${adds.length} 款`);
  }

  if (mods.length === 1) {
    const only = mods[0]!;
    const dims = collectModDimensions(mods);
    clauses.push(
      dims
        ? `更新${formatGameTitle(only.title, 12)}（${dims}）`
        : `更新${formatGameTitle(only.title, 12)}`
    );
  } else if (mods.length > 1) {
    const dims = collectModDimensions(mods);
    clauses.push(
      dims ? `更新 ${mods.length} 款（${dims}）` : `更新 ${mods.length} 款`
    );
  }

  if (dels.length === 1) {
    clauses.push(`删除${formatGameTitle(dels[0]!.title, 12)}`);
  } else if (dels.length > 1) {
    clauses.push(`删除 ${dels.length} 款`);
  }

  if (orders.length === 1) {
    const catLabel = truncateText(
      sanitizeInlineText(orders[0]!.title) || "列表",
      12
    );
    clauses.push(`调整「${catLabel}」排序`);
  } else if (orders.length > 1) {
    clauses.push(`调整 ${orders.length} 组排序`);
  }

  if (clauses.length === 0) return COMMIT_FALLBACK;
  return `${COMMIT_PREFIX}${clauses.join("；")}`;
}

export function buildCommitMessage(diffs: readonly DiffItem[]): string {
  const groups = groupDiffsForCommit(diffs);
  const tier0 = formatCommitWithTier(groups, 0);
  if (Array.from(tier0).length <= COMMIT_SOFT_LIMIT) {
    return tier0;
  }
  const tier1 = formatCommitWithTier(groups, 1);
  if (Array.from(tier1).length <= COMMIT_HARD_LIMIT) {
    return tier1;
  }
  const tier2 = formatCommitWithTier(groups, 2);
  if (Array.from(tier2).length <= COMMIT_HARD_LIMIT) {
    return tier2;
  }
  const tier3 = formatCommitTier3(groups);
  return truncateText(tier3, COMMIT_HARD_LIMIT);
}
