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

export interface GamesDocument {
  version: 1;
  updatedAt: string | null;
  games: GameItem[];
}

export type DiffType = "add" | "mod" | "del";

export interface DiffItem {
  id: string;
  type: DiffType;
  text: string;
}

export type UndoEntry =
  | {
      id: string;
      kind: "delete-game";
      game: GameItem;
      index: number;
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

export interface ToastMessage {
  id: number;
  message: string;
  onUndo?: () => void;
  durationMs: number;
}
