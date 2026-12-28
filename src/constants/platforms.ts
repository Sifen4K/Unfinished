import type {
  DeviceFilterId,
  FiniteProgress,
  PcStoreFilterId,
  PlatformIconKey,
  PlatformPreset,
  RepoConfig,
  StatusFilterId
} from "../types/game";

export const DATA_FILE_PATH = "public/data/games.json";
export const STATIC_DATA_URL = "./data/games.json";
export const DEFAULT_BRANCH = "main";

export const PLATFORM_PRESETS: readonly PlatformPreset[] = [
  "PC · Steam",
  "PC · Xbox",
  "PC · Epic",
  "PC · UbiSoft",
  "PC · ThirdParty",
  "PlayStation",
  "SteamDeck",
  "Switch",
  "new 3DS"
];

export const PLATFORM_BADGE_MAP: Record<
  PlatformPreset,
  { label: string; iconKey: PlatformIconKey }
> = {
  "PC · Steam": { label: "Steam", iconKey: "plat-steam" },
  "PC · Xbox": { label: "Xbox", iconKey: "plat-xbox" },
  "PC · Epic": { label: "Epic", iconKey: "plat-epic" },
  "PC · UbiSoft": { label: "UbiSoft", iconKey: "plat-ubi" },
  "PC · ThirdParty": { label: "PC·其他", iconKey: "plat-pc" },
  PlayStation: { label: "PS", iconKey: "plat-ps" },
  SteamDeck: { label: "SteamDeck", iconKey: "plat-deck" },
  Switch: { label: "Switch", iconKey: "plat-switch" },
  "new 3DS": { label: "3DS", iconKey: "plat-3ds" }
};

export const DEVICE_FILTERS: readonly {
  id: DeviceFilterId;
  label: string;
  iconKey?: PlatformIconKey;
}[] = [
  { id: "all", label: "全部平台" },
  { id: "PC", label: "PC", iconKey: "plat-pc" },
  { id: "PlayStation", label: "PlayStation", iconKey: "plat-ps" },
  { id: "SteamDeck", label: "SteamDeck", iconKey: "plat-deck" },
  { id: "Switch", label: "Switch", iconKey: "plat-switch" },
  { id: "new 3DS", label: "3DS", iconKey: "plat-3ds" }
];

export const PC_STORES: readonly {
  id: PcStoreFilterId;
  label: string;
  iconKey?: PlatformIconKey;
}[] = [
  { id: "all", label: "全部 PC" },
  { id: "Steam", label: "Steam", iconKey: "plat-steam" },
  { id: "Xbox", label: "Xbox", iconKey: "plat-xbox" },
  { id: "Epic", label: "Epic", iconKey: "plat-epic" },
  { id: "UbiSoft", label: "UbiSoft", iconKey: "plat-ubi" },
  { id: "ThirdParty", label: "ThirdParty", iconKey: "plat-pc" }
];

export const FINITE_LEVELS: readonly {
  value: FiniteProgress;
  short: string;
  label: string;
}[] = [
  { value: 0, short: "0", label: "未开" },
  { value: 25, short: "25", label: "25%" },
  { value: 50, short: "50", label: "50%" },
  { value: 75, short: "75", label: "75%" },
  { value: 100, short: "完", label: "已补完" }
];

export const STATUS_FILTER_DEFS: readonly {
  id: StatusFilterId;
  label: string;
  dotClass?: string;
  infinity?: boolean;
}[] = [
  { id: "all", label: "全部" },
  { id: "playing", label: "进行中", dotClass: "is-playing" },
  { id: "unstarted", label: "未开坑", dotClass: "is-unstarted" },
  { id: "endless", label: "长期", infinity: true },
  { id: "done", label: "已补完", dotClass: "is-done" }
];

const GITHUB_PAGES_SUFFIX = ".github.io";

export function detectRepoFromLocation(
  loc?: Pick<Location, "hostname" | "pathname">
): RepoConfig {
  const target =
    loc ?? (typeof window !== "undefined" ? window.location : undefined);
  if (!target) {
    return { owner: "", repo: "", branch: DEFAULT_BRANCH };
  }

  const host = target.hostname.toLowerCase();
  if (!host.endsWith(GITHUB_PAGES_SUFFIX)) {
    return { owner: "", repo: "", branch: DEFAULT_BRANCH };
  }

  const owner = host.slice(0, -GITHUB_PAGES_SUFFIX.length);
  if (!owner || owner.includes(".")) {
    return { owner: "", repo: "", branch: DEFAULT_BRANCH };
  }

  const segments = target.pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  const firstSegment = segments[0];
  const repo =
    firstSegment && !firstSegment.endsWith(".html")
      ? firstSegment
      : `${owner}${GITHUB_PAGES_SUFFIX}`;

  return {
    owner,
    repo,
    branch: DEFAULT_BRANCH
  };
}

export function isRepoConfigured(config: RepoConfig): boolean {
  return Boolean(config.owner.trim() && config.repo.trim());
}

export function parseRepoSlug(raw: string): RepoConfig {
  let cleaned = raw.trim();
  if (!cleaned) {
    return { owner: "", repo: "", branch: "" };
  }

  // Allow pasting full GitHub URLs like https://github.com/owner/repo
  cleaned = cleaned
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, "")
    .replace(/^(?:www\.)?github\.com\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+|\/+$/g, "");

  let branch = "";
  const atIndex = cleaned.lastIndexOf("@");
  if (atIndex > 0) {
    branch = cleaned.slice(atIndex + 1).trim();
    cleaned = cleaned.slice(0, atIndex).trim();
  }

  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) {
    return { owner: "", repo: "", branch: "" };
  }

  const owner = parts[0]!.trim();
  const repo = parts[1]!.replace(/\.git$/i, "").trim();

  if (!owner || !repo || /\s/.test(owner) || /\s/.test(repo)) {
    return { owner: "", repo: "", branch: "" };
  }

  return { owner, repo, branch };
}

export function formatRepoSlug(
  config: RepoConfig,
  includeBranch = false
): string {
  const owner = config.owner.trim();
  const repo = config.repo.trim();
  if (!owner || !repo) return "";
  const base = `${owner}/${repo}`;
  const branch = config.branch.trim();
  if (includeBranch && branch && branch !== DEFAULT_BRANCH) {
    return `${base}@${branch}`;
  }
  return base;
}
