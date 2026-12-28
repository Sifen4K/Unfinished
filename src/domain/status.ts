import { PLATFORM_PRESETS } from "../constants/platforms";
import type {
  BoardSection,
  DeviceFilterId,
  FiniteProgress,
  GameCategory,
  GameItem,
  GameProgress,
  GamesDocument,
  PcStoreFilterId,
  PlatformPreset,
  PriorityLevel,
  StatusFilterId,
  SubFilterId,
  SubItem
} from "../types/game";

const PLATFORM_SET = new Set<string>(PLATFORM_PRESETS);
const FINITE_PROGRESS_SET = new Set<number>([0, 25, 50, 75, 100]);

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

  return {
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
  if ((typeof game.progress === "number" && game.progress > 0) || hasActiveChild(game)) {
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
  if (typeof game.progress === "number" && game.progress > 0 && game.progress < 100) {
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

export function buildSections(
  items: readonly GameItem[],
  statusFilter: StatusFilterId
): BoardSection[] {
  if (statusFilter !== "all") {
    return [
      {
        id: `cat-${statusFilter}`,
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
        title: d.title,
        isEndlessHeader: d.endless,
        items: sortWithinCategory(buckets[d.id], d.id),
        collapsible: true
      });
    }
  }
  return sections;
}

export function estimateCardHeight(game: GameItem): number {
  let h = 68;
  if (game.title.length > 14 || game.platforms.length > 1) h += 20;
  if (game.note) h += 20;
  if (game.children.length > 0) {
    h += 12 + game.children.length * 22;
  }
  return h;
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
