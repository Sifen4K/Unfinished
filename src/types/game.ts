export type PlatformPreset =
  | "PC · Steam"
  | "PC · Xbox"
  | "PC · Epic"
  | "PC · UbiSoft"
  | "PC · ThirdParty"
  | "PlayStation"
  | "SteamDeck"
  | "Switch"
  | "new 3DS";

export type PlatformIconKey =
  | "plat-steam"
  | "plat-xbox"
  | "plat-epic"
  | "plat-ubi"
  | "plat-pc"
  | "plat-ps"
  | "plat-deck"
  | "plat-switch"
  | "plat-3ds";

export type DeviceFilterId =
  | "all"
  | "PC"
  | "PlayStation"
  | "SteamDeck"
  | "Switch"
  | "new 3DS";

export type PcStoreFilterId =
  | "all"
  | "Steam"
  | "Xbox"
  | "Epic"
  | "UbiSoft"
  | "ThirdParty";

export type FiniteProgress = 0 | 25 | 50 | 75 | 100;
export type GameProgress = FiniteProgress | "endless";
export type PriorityLevel = 1 | 2 | 3 | null;

export type GameCategory = "playing" | "unstarted" | "endless" | "done";
export type StatusFilterId = "all" | GameCategory;

export type SubFilterId =
  | "all"
  | "75"
  | "50"
  | "25"
  | "dlc"
  | "priority"
  | "p1"
  | "p2"
  | "p3";

export interface SubItem {
  id: string;
  title: string;
  progress: FiniteProgress;
}

export interface GameItem {
  id: string;
  title: string;
  cover: string | null;
  platforms: PlatformPreset[];
  progress: GameProgress;
  priority: PriorityLevel;
  note: string;
  children: SubItem[];
}

export type CategoryColumnsMap = Record<GameCategory, string[][]>;
export type ManualColumnsRecord = Partial<Record<GameCategory, string[][]>>;

export type ColumnDropTarget =
  | {
      kind: "card";
      targetId: string;
      position: "before" | "after";
    }
  | {
      kind: "column-end";
      colIndex: number;
    };

export interface GamesDocument {
  version: 1;
  updatedAt: string | null;
  columns?: ManualColumnsRecord;
  games: GameItem[];
}

export type DiffType = "add" | "mod" | "del" | "order";

export type DiffKind =
  | "add"
  | "del"
  | "mod-title"
  | "mod-progress"
  | "mod-priority"
  | "mod-platforms"
  | "mod-note"
  | "mod-cover"
  | "child-add"
  | "child-del"
  | "child-rename"
  | "child-progress"
  | "order";

export interface DiffItem {
  /** Unique stable key for this diff row (e.g. "mod-progress:gameId" or "child-rename:gameId:childId" or "order:playing") */
  key: string;
  /** Target game ID for game/child diffs, or category ID for order diffs */
  id: string;
  type: DiffType;
  kind: DiffKind;
  /** Display heading (usually game title or category label) */
  title: string;
  /** Human-readable change description */
  detail: string;
  /** Combined single-line text representation */
  text: string;
  /** Optional child ID for granular child diffs */
  childId?: string;
  /** Optional category for order diffs */
  category?: GameCategory;
  /** Optional raw previous value for structured commit-message formatting */
  previousValue?: string;
  /** Optional raw next value for structured commit-message formatting */
  nextValue?: string;
}

export type UndoEntry =
  | {
      id: string;
      kind: "delete-game";
      game: GameItem;
      index: number;
      columnIndex?: number;
      rowIndex?: number;
    }
  | {
      id: string;
      kind: "delete-child";
      gameId: string;
      child: SubItem;
      index: number;
    };

export interface BoardSection {
  id: string;
  category: GameCategory;
  title: string | null;
  isEndlessHeader: boolean;
  items: GameItem[];
  collapsible: boolean;
}

export interface RepoConfig {
  owner: string;
  repo: string;
  branch: string;
}

export type TokenStorageScope = "session" | "local";

export interface CoverCandidate {
  url: string;
  label: string;
  source: string;
}

export type ToastTone = "default" | "success" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  tone?: ToastTone;
  onUndo?: () => void;
  undoLabel?: string;
  durationMs: number;
}
