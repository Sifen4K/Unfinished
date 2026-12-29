import { PLATFORM_PRESETS } from "../constants/platforms";
import type {
  BoardSection,
  CategoryColumnsMap,
  ColumnDropTarget,
  DeviceFilterId,
  FiniteProgress,
  GameCategory,
  GameItem,
  GameProgress,
  GamesDocument,
  ManualColumnsRecord,
  PcStoreFilterId,
  PlatformPreset,
  PriorityLevel,
  StatusFilterId,
  SubFilterId,
  SubItem
} from "../types/game";

const PLATFORM_SET = new Set<string>(PLATFORM_PRESETS);
const FINITE_PROGRESS_SET = new Set<number>([0, 25, 50, 75, 100]);

export const MANUAL_COLUMN_COUNT = 4;

export const GAME_CATEGORIES: readonly GameCategory[] = [
  "playing",
  "unstarted",
  "endless",
  "done"
];

export const CATEGORY_LABELS: Record<GameCategory, string> = {
  playing: "进行中",
  unstarted: "未开坑",
  endless: "长期游玩",
  done: "已补完"
};

export function createEmptyGamesDocument(): GamesDocument {
  return {
    version: 1,
    updatedAt: null,
    games: []
  };
}

export function isValidPlatform(value: unknown): value is PlatformPreset {
  return typeof value === "string" && PLATFORM_SET.has(value);
}

export function isValidFiniteProgress(value: unknown): value is FiniteProgress {
  return typeof value === "number" && FINITE_PROGRESS_SET.has(value);
}

export function isValidGameProgress(value: unknown): value is GameProgress {
  return value === "endless" || isValidFiniteProgress(value);
}

export function isValidPriority(value: unknown): value is PriorityLevel {
  return value === null || value === 1 || value === 2 || value === 3;
}

export function isValidCoverUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function normalizeSubItem(raw: unknown): SubItem | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  if (!title) return null;

  const id =
    typeof rec.id === "string" && rec.id.trim()
      ? rec.id.trim()
      : crypto.randomUUID();
  const progress: FiniteProgress = isValidFiniteProgress(rec.progress)
    ? rec.progress
    : 0;

  return { id, title, progress };
}

export function normalizeGameItem(raw: unknown): GameItem | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const title = typeof rec.title === "string" ? rec.title.trim() : "";
  if (!title) return null;

  const id =
    typeof rec.id === "string" && rec.id.trim()
      ? rec.id.trim()
      : crypto.randomUUID();

  const rawPlatforms = Array.isArray(rec.platforms) ? rec.platforms : [];
  const uniquePlatforms: PlatformPreset[] = [];
  for (const p of rawPlatforms) {
    if (isValidPlatform(p) && !uniquePlatforms.includes(p)) {
      uniquePlatforms.push(p);
    }
  }
  const platforms: PlatformPreset[] =
    uniquePlatforms.length > 0 ? uniquePlatforms : ["PC · Steam"];

  const progress: GameProgress = isValidGameProgress(rec.progress)
    ? rec.progress
    : 0;

  const priority: PriorityLevel =
    progress === 0 && isValidPriority(rec.priority) ? rec.priority : null;

  const cover = isValidCoverUrl(rec.cover) ? rec.cover.trim() : null;
  const note = typeof rec.note === "string" ? rec.note.trim() : "";

  const rawChildren = Array.isArray(rec.children) ? rec.children : [];
  const children: SubItem[] = [];
  const seenChildIds = new Set<string>();
  for (const c of rawChildren) {
    const normalized = normalizeSubItem(c);
    if (normalized && !seenChildIds.has(normalized.id)) {
      seenChildIds.add(normalized.id);
      children.push(normalized);
    }
  }

  return {
    id,
    title,
    cover,
    platforms,
    progress,
    priority,
    note,
    children
  };
}

export function createEmptyColumns(
  colCount = MANUAL_COLUMN_COUNT
): string[][] {
  return Array.from({ length: colCount }, () => []);
}

export function cloneColumns(cols: readonly (readonly string[])[]): string[][] {
  return cols.map((col) => [...col]);
}

export function areColumnArraysEqual(
  a: readonly (readonly string[])[],
  b: readonly (readonly string[])[]
): boolean {
  if (a.length !== b.length) return false;
  for (let c = 0; c < a.length; c += 1) {
    const ca = a[c];
    const cb = b[c];
    if (!ca || !cb || ca.length !== cb.length) return false;
    for (let r = 0; r < ca.length; r += 1) {
      if (ca[r] !== cb[r]) return false;
    }
  }
  return true;
}

export function areManualColumnsEqual(
  a: ManualColumnsRecord | undefined,
  b: ManualColumnsRecord | undefined
): boolean {
  for (const cat of GAME_CATEGORIES) {
    const ca = a?.[cat];
    const cb = b?.[cat];
    if (!ca && !cb) continue;
    if (!ca || !cb) return false;
    if (!areColumnArraysEqual(ca, cb)) return false;
  }
  return true;
}

export function normalizeManualColumns(
  raw: unknown,
  games: readonly GameItem[]
): ManualColumnsRecord {
  if (!raw || typeof raw !== "object") return {};
  const rec = raw as Record<string, unknown>;
  const result: ManualColumnsRecord = {};

  const buckets: Record<GameCategory, GameItem[]> = {
    playing: [],
    unstarted: [],
    endless: [],
    done: []
  };
  for (const g of games) {
    buckets[getCategory(g)].push(g);
  }

  for (const cat of GAME_CATEGORIES) {
    const rawCat = rec[cat];
    if (!Array.isArray(rawCat)) continue;

    const validIds = new Set(buckets[cat].map((g) => g.id));
    if (validIds.size === 0) continue;
    const cols = createEmptyColumns(MANUAL_COLUMN_COUNT);
    const seen = new Set<string>();

    for (let colIdx = 0; colIdx < rawCat.length; colIdx += 1) {
      const rawCol = rawCat[colIdx];
      if (!Array.isArray(rawCol)) continue;
      const targetCol = Math.min(colIdx, MANUAL_COLUMN_COUNT - 1);
      for (const id of rawCol) {
        if (typeof id === "string" && validIds.has(id) && !seen.has(id)) {
          seen.add(id);
          cols[targetCol]?.push(id);
        }
      }
    }

    // Any valid game in this category missing from stored columns gets placed in the shortest column
    for (const g of buckets[cat]) {
      if (seen.has(g.id)) continue;
      let shortest = 0;
      for (let c = 1; c < MANUAL_COLUMN_COUNT; c += 1) {
        if ((cols[c]?.length ?? 0) < (cols[shortest]?.length ?? 0)) {
          shortest = c;
        }
      }
      cols[shortest]?.push(g.id);
    }

    result[cat] = cols;
  }

  return result;
}

export function normalizeGamesDocument(raw: unknown): GamesDocument {
  if (!raw || typeof raw !== "object") {
    return createEmptyGamesDocument();
  }
  const rec = raw as Record<string, unknown>;
  const updatedAt =
    typeof rec.updatedAt === "string" && rec.updatedAt.trim()
      ? rec.updatedAt.trim()
      : null;

  const rawGames = Array.isArray(rec.games) ? rec.games : [];
  const games: GameItem[] = [];
  const seenIds = new Set<string>();

  for (const item of rawGames) {
    const normalized = normalizeGameItem(item);
    if (normalized && !seenIds.has(normalized.id)) {
      seenIds.add(normalized.id);
      games.push(normalized);
    }
  }

  const columns = normalizeManualColumns(rec.columns, games);
  const hasColumns = Object.keys(columns).length > 0;

  return hasColumns
    ? {
        version: 1,
        updatedAt,
        columns,
        games
      }
    : {
        version: 1,
        updatedAt,
        games
      };
}

export function hasPendingChild(game: GameItem): boolean {
  return game.children.some((c) => c.progress < 100);
}

export function hasActiveChild(game: GameItem): boolean {
  return game.children.some((c) => c.progress > 0);
}

export function getCategory(game: GameItem): GameCategory {
  if (game.progress === "endless") return "endless";
  if (game.progress === 100 && !hasPendingChild(game)) return "done";
  if (
    (typeof game.progress === "number" && game.progress > 0) ||
    hasActiveChild(game)
  ) {
    return "playing";
  }
  return "unstarted";
}

export function formatProgressLabel(p: GameProgress): string {
  if (p === "endless") return "长期 ∞";
  if (p === 0) return "未开";
  if (p === 100) return "已补完";
  return `${p}%`;
}

export function stepButtonClass(
  baseClass: string,
  currentVal: number,
  btnVal: FiniteProgress
): string {
  if (btnVal === 0) {
    return currentVal === 0 ? `${baseClass} is-zero-current` : baseClass;
  }
  if (currentVal === 100) {
    return btnVal === 100
      ? `${baseClass} is-done-current`
      : `${baseClass} is-done-trail`;
  }
  if (currentVal > 0 && btnVal <= currentVal) {
    return btnVal === currentVal
      ? `${baseClass} is-playing-current`
      : `${baseClass} is-playing-trail`;
  }
  return baseClass;
}

export function matchesPlatformAndSearch(
  game: GameItem,
  filters: {
    device: DeviceFilterId;
    pcStore: PcStoreFilterId;
    search: string;
  }
): boolean {
  if (filters.device !== "all") {
    if (filters.device === "PC") {
      const hasPC = game.platforms.some((p) => p.startsWith("PC"));
      if (!hasPC) return false;
      if (filters.pcStore !== "all") {
        const target = `PC · ${filters.pcStore}` as PlatformPreset;
        if (!game.platforms.includes(target)) return false;
      }
    } else if (!game.platforms.includes(filters.device)) {
      return false;
    }
  }

  const trimmed = filters.search.trim();
  if (trimmed) {
    const q = trimmed.toLowerCase();
    const inTitle = game.title.toLowerCase().includes(q);
    const inPlatform = game.platforms.some((p) => p.toLowerCase().includes(q));
    const inNote = game.note.toLowerCase().includes(q);
    const inChild = game.children.some((c) => c.title.toLowerCase().includes(q));
    if (!inTitle && !inPlatform && !inNote && !inChild) return false;
  }

  return true;
}

export function matchesStatusFilter(
  game: GameItem,
  statusFilter: StatusFilterId,
  subFilter: SubFilterId
): boolean {
  const cat = getCategory(game);
  if (statusFilter === "all") return true;
  if (cat !== statusFilter) return false;

  if (statusFilter === "playing" && subFilter !== "all") {
    if (subFilter === "dlc") {
      return game.progress === 100 && hasPendingChild(game);
    }
    return game.progress === Number(subFilter);
  }

  if (statusFilter === "unstarted" && subFilter !== "all") {
    if (subFilter === "priority") return game.priority !== null;
    if (subFilter === "p1") return game.priority === 1;
    if (subFilter === "p2") return game.priority === 2;
    if (subFilter === "p3") return game.priority === 3;
  }

  return true;
}

export function playingSortScore(game: GameItem): number {
  if (
    typeof game.progress === "number" &&
    game.progress > 0 &&
    game.progress < 100
  ) {
    return game.progress;
  }
  if (game.progress === 100 && hasPendingChild(game)) {
    return 10;
  }
  return Math.max(0, ...game.children.map((c) => c.progress));
}

export function sortWithinCategory(
  items: readonly GameItem[],
  category: GameCategory
): GameItem[] {
  const copy = [...items];
  if (category === "playing") {
    copy.sort((a, b) => playingSortScore(b) - playingSortScore(a));
  } else if (category === "unstarted") {
    copy.sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9));
  }
  return copy;
}

export function buildDefaultCategoryColumns(
  games: readonly GameItem[],
  category: GameCategory,
  colCount = MANUAL_COLUMN_COUNT
): string[][] {
  const bucket = sortWithinCategory(
    games.filter((g) => getCategory(g) === category),
    category
  );
  const cols = createEmptyColumns(colCount);
  bucket.forEach((g, idx) => {
    cols[idx % colCount]?.push(g.id);
  });
  return cols;
}

export function getEffectiveCategoryColumns(
  games: readonly GameItem[],
  manualColumns: ManualColumnsRecord | undefined,
  category: GameCategory
): string[][] {
  const stored = manualColumns?.[category];
  if (!stored) {
    return buildDefaultCategoryColumns(games, category);
  }
  const normalized = normalizeManualColumns({ [category]: stored }, games);
  return normalized[category] ?? buildDefaultCategoryColumns(games, category);
}

export function buildAllCategoryColumns(
  games: readonly GameItem[],
  manualColumns?: ManualColumnsRecord
): CategoryColumnsMap {
  return {
    playing: getEffectiveCategoryColumns(games, manualColumns, "playing"),
    unstarted: getEffectiveCategoryColumns(games, manualColumns, "unstarted"),
    endless: getEffectiveCategoryColumns(games, manualColumns, "endless"),
    done: getEffectiveCategoryColumns(games, manualColumns, "done")
  };
}

/**
 * Reconciles per-category column layouts after any game edit:
 * - Games staying in the SAME category stay in their EXACT column and row (never re-sorted!).
 * - Brand-new games and games entering a category from another category are prepended to Column 0.
 * - Other columns and their card counts are NEVER rebalanced automatically.
 */
export function reconcileCategoryColumns(
  prevColumns: CategoryColumnsMap,
  nextGames: readonly GameItem[]
): CategoryColumnsMap {
  const buckets: Record<GameCategory, GameItem[]> = {
    playing: [],
    unstarted: [],
    endless: [],
    done: []
  };
  for (const g of nextGames) {
    buckets[getCategory(g)].push(g);
  }

  const nextColumns: CategoryColumnsMap = {
    playing: createEmptyColumns(),
    unstarted: createEmptyColumns(),
    endless: createEmptyColumns(),
    done: createEmptyColumns()
  };

  for (const cat of GAME_CATEGORIES) {
    const validIds = new Set(buckets[cat].map((g) => g.id));
    if (validIds.size === 0) continue;
    const cols = createEmptyColumns(MANUAL_COLUMN_COUNT);
    const kept = new Set<string>();

    const prevCatCols = prevColumns[cat] ?? createEmptyColumns();
    for (let c = 0; c < MANUAL_COLUMN_COUNT; c += 1) {
      const col = prevCatCols[c] ?? [];
      for (const id of col) {
        if (validIds.has(id) && !kept.has(id)) {
          kept.add(id);
          cols[c]?.push(id);
        }
      }
    }

    // Incoming games (new or category-changed) go to top of Column 0 without disturbing other columns
    const incomingIds = buckets[cat]
      .filter((g) => !kept.has(g.id))
      .map((g) => g.id);
    if (incomingIds.length > 0) {
      cols[0]?.unshift(...incomingIds);
    }

    nextColumns[cat] = cols;
  }

  return nextColumns;
}

export function findCardPositionInColumns(
  cols: readonly (readonly string[])[],
  id: string
): { colIndex: number; rowIndex: number } | null {
  for (let c = 0; c < cols.length; c += 1) {
    const rowIndex = cols[c]?.indexOf(id) ?? -1;
    if (rowIndex !== -1) {
      return { colIndex: c, rowIndex };
    }
  }
  return null;
}

export function placeCardInColumns(
  cols: readonly (readonly string[])[],
  id: string,
  colIndex: number,
  rowIndex: number
): string[][] {
  const next = cols.map((col) => col.filter((x) => x !== id));
  const safeCol = Math.max(0, Math.min(colIndex, next.length - 1));
  const target = next[safeCol];
  if (target) {
    const safeRow = Math.max(0, Math.min(rowIndex, target.length));
    target.splice(safeRow, 0, id);
  }
  return next;
}

/**
 * Restores a card back to its original committed column and relative row order
 * (preferring placement right before its next surviving committed sibling, or
 * right after its previous surviving committed sibling).
 */
export function restoreCardToCommittedColumns(
  cols: readonly (readonly string[])[],
  committedCols: readonly (readonly string[])[],
  cardId: string
): string[][] {
  const committedPos = findCardPositionInColumns(committedCols, cardId);
  if (!committedPos) return cloneColumns(cols);

  const next = cols.map((col) => col.filter((id) => id !== cardId));
  const safeCol = Math.max(0, Math.min(committedPos.colIndex, next.length - 1));
  const destCol = next[safeCol];
  const baseCol = committedCols[committedPos.colIndex];
  if (!destCol || !baseCol) return next;

  let insertAt: number | null = null;
  for (let i = committedPos.rowIndex + 1; i < baseCol.length; i += 1) {
    const sibling = baseCol[i];
    if (!sibling) continue;
    const foundIdx = destCol.indexOf(sibling);
    if (foundIdx !== -1) {
      insertAt = foundIdx;
      break;
    }
  }

  if (insertAt === null) {
    for (let i = committedPos.rowIndex - 1; i >= 0; i -= 1) {
      const sibling = baseCol[i];
      if (!sibling) continue;
      const foundIdx = destCol.indexOf(sibling);
      if (foundIdx !== -1) {
        insertAt = foundIdx + 1;
        break;
      }
    }
  }

  const safeRow =
    insertAt !== null
      ? insertAt
      : Math.min(committedPos.rowIndex, destCol.length);
  destCol.splice(safeRow, 0, cardId);
  return next;
}

/**
 * Pure manual insertion inside a category's columns (unlimited items per column):
 * - Drops onto a target card's top ("before") or bottom ("after") in that card's column.
 * - Drops into the end of any column (including an empty column).
 * - Never shifts or rebalances any other column.
 * Returns null if the drop is a no-op (card stays at the exact same column & row).
 */
export function moveCardInCategoryColumns(
  cols: readonly (readonly string[])[],
  draggedId: string,
  target: ColumnDropTarget
): string[][] | null {
  const sourcePos = findCardPositionInColumns(cols, draggedId);
  if (!sourcePos) return null;

  const next = cols.map((col) => col.filter((id) => id !== draggedId));

  if (target.kind === "card") {
    if (target.targetId === draggedId) return null;
    const targetPos = findCardPositionInColumns(next, target.targetId);
    if (!targetPos) return null;
    const destCol = next[targetPos.colIndex];
    if (!destCol) return null;
    const insertAt =
      target.position === "before"
        ? targetPos.rowIndex
        : targetPos.rowIndex + 1;
    destCol.splice(insertAt, 0, draggedId);
  } else {
    const destColIdx = Math.max(
      0,
      Math.min(target.colIndex, next.length - 1)
    );
    next[destColIdx]?.push(draggedId);
  }

  return areColumnArraysEqual(cols, next) ? null : next;
}

export function buildSections(
  items: readonly GameItem[],
  statusFilter: StatusFilterId
): BoardSection[] {
  if (statusFilter !== "all") {
    return [
      {
        id: `cat-${statusFilter}`,
        category: statusFilter,
        title: null,
        isEndlessHeader: false,
        items: sortWithinCategory(items, statusFilter),
        collapsible: false
      }
    ];
  }

  const buckets: Record<GameCategory, GameItem[]> = {
    playing: [],
    unstarted: [],
    endless: [],
    done: []
  };

  for (const g of items) {
    buckets[getCategory(g)].push(g);
  }

  const defs: readonly { id: GameCategory; title: string; endless: boolean }[] = [
    { id: "playing", title: "进行中", endless: false },
    { id: "unstarted", title: "未开坑", endless: false },
    { id: "endless", title: "长期游玩", endless: true },
    { id: "done", title: "已补完", endless: false }
  ];

  const sections: BoardSection[] = [];
  for (const d of defs) {
    if (buckets[d.id].length > 0) {
      sections.push({
        id: `sec-${d.id}`,
        category: d.id,
        title: d.title,
        isEndlessHeader: d.endless,
        items: sortWithinCategory(buckets[d.id], d.id),
        collapsible: true
      });
    }
  }
  return sections;
}

export const MAX_CORNER_PLATFORMS = 3;

export function partitionCornerPlatforms(
  platforms: readonly PlatformPreset[],
  maxSlots = MAX_CORNER_PLATFORMS
): {
  visible: PlatformPreset[];
  hidden: PlatformPreset[];
} {
  if (maxSlots <= 0) {
    return { visible: [], hidden: [...platforms] };
  }
  if (platforms.length <= maxSlots) {
    return { visible: [...platforms], hidden: [] };
  }
  const visibleCount = Math.max(0, maxSlots - 1);
  return {
    visible: platforms.slice(0, visibleCount),
    hidden: platforms.slice(visibleCount)
  };
}
