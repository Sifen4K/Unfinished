import { DEFAULT_BRANCH } from "../constants/platforms";
import { normalizeGamesDocument } from "../domain/status";
import type { GamesDocument, RepoConfig, TokenStorageScope } from "../types/game";

const TOKEN_KEY = "unfinished:v1:token";
const REPO_CONFIG_KEY = "unfinished:v1:repo-config";
const CACHE_KEY_PREFIX = "unfinished:v1:games-cache:";

export interface StoredToken {
  token: string;
  scope: TokenStorageScope;
}

export interface CachedGamesEntry {
  etag: string | null;
  sha: string | null;
  data: GamesDocument;
  savedAt: number;
}

export interface GamesCacheAdapter {
  load: (config: RepoConfig) => CachedGamesEntry | null;
  save: (config: RepoConfig, entry: CachedGamesEntry) => void;
  clear: (config: RepoConfig) => void;
}

function getStorage(scope: TokenStorageScope): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return scope === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadStoredToken(): StoredToken | null {
  for (const scope of ["session", "local"] as const) {
    const store = getStorage(scope);
    if (!store) continue;
    try {
      const value = store.getItem(TOKEN_KEY)?.trim();
      if (value) {
        return { token: value, scope };
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return null;
}

export function saveStoredToken(token: string, scope: TokenStorageScope): void {
  clearStoredToken();
  const trimmed = token.trim();
  if (!trimmed) return;
  const store = getStorage(scope);
  if (!store) return;
  try {
    store.setItem(TOKEN_KEY, trimmed);
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function clearStoredToken(): void {
  for (const scope of ["session", "local"] as const) {
    const store = getStorage(scope);
    if (!store) continue;
    try {
      store.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function loadSavedRepoConfig(): RepoConfig | null {
  const store = getStorage("local");
  if (!store) return null;
  try {
    const raw = store.getItem(REPO_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RepoConfig>;
    const owner = typeof parsed.owner === "string" ? parsed.owner.trim() : "";
    const repo = typeof parsed.repo === "string" ? parsed.repo.trim() : "";
    const branch =
      typeof parsed.branch === "string" && parsed.branch.trim()
        ? parsed.branch.trim()
        : DEFAULT_BRANCH;
    if (!owner || !repo) return null;
    return { owner, repo, branch };
  } catch {
    return null;
  }
}

export function saveRepoConfig(config: RepoConfig): void {
  const store = getStorage("local");
  if (!store) return;
  const clean: RepoConfig = {
    owner: config.owner.trim(),
    repo: config.repo.trim(),
    branch: config.branch.trim() || DEFAULT_BRANCH
  };
  try {
    if (!clean.owner || !clean.repo) {
      store.removeItem(REPO_CONFIG_KEY);
    } else {
      store.setItem(REPO_CONFIG_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearSavedRepoConfig(): void {
  const store = getStorage("local");
  if (!store) return;
  try {
    store.removeItem(REPO_CONFIG_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getCacheKey(config: RepoConfig): string {
  const owner = config.owner.trim().toLowerCase();
  const repo = config.repo.trim().toLowerCase();
  const branch = config.branch.trim() || DEFAULT_BRANCH;
  return `${CACHE_KEY_PREFIX}${owner}/${repo}@${branch}`;
}

export function loadGamesCache(config: RepoConfig): CachedGamesEntry | null {
  const store = getStorage("local");
  if (!store) return null;
  try {
    const raw = store.getItem(getCacheKey(config));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedGamesEntry>;
    if (!parsed || typeof parsed !== "object" || !parsed.data) return null;
    return {
      etag: typeof parsed.etag === "string" && parsed.etag ? parsed.etag : null,
      sha: typeof parsed.sha === "string" && parsed.sha ? parsed.sha : null,
      data: normalizeGamesDocument(parsed.data),
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now()
    };
  } catch {
    return null;
  }
}

export function saveGamesCache(
  config: RepoConfig,
  entry: CachedGamesEntry
): void {
  const store = getStorage("local");
  if (!store) return;
  try {
    store.setItem(getCacheKey(config), JSON.stringify(entry));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function clearGamesCache(config: RepoConfig): void {
  const store = getStorage("local");
  if (!store) return;
  try {
    store.removeItem(getCacheKey(config));
  } catch {
    // Ignore storage errors
  }
}

export function clearAllGamesCache(): void {
  const store = getStorage("local");
  if (!store) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(CACHE_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export const defaultGamesCache: GamesCacheAdapter = {
  load: loadGamesCache,
  save: saveGamesCache,
  clear: clearGamesCache
};
