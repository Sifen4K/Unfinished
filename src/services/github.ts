import {
  DATA_FILE_PATH,
  DEFAULT_BRANCH,
  STATIC_DATA_URL,
  isRepoConfigured
} from "../constants/platforms";
import {
  createEmptyGamesDocument,
  normalizeGamesDocument,
  normalizeManualColumns
} from "../domain/status";
import type {
  GameItem,
  GamesDocument,
  ManualColumnsRecord,
  RepoConfig
} from "../types/game";
import { decodeUtf8Base64, encodeUtf8Base64 } from "./base64";
import { defaultGamesCache, type GamesCacheAdapter } from "./storage";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";

export type GitHubErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "NETWORK"
  | "INVALID_RESPONSE"
  | "UNKNOWN";

export class GitHubApiError extends Error {
  readonly status: number;
  readonly code: GitHubErrorCode;

  constructor(message: string, status: number, code: GitHubErrorCode) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
  }
}

export interface VerifyAccessResult {
  defaultBranch: string;
  canPush: boolean;
  fullName: string;
}

export interface FetchGamesResult {
  document: GamesDocument;
  sha: string | null;
  etag: string | null;
  source: "github-api" | "cache-304" | "static-fallback" | "empty-fallback";
}

export interface CommitGamesResult {
  sha: string | null;
  document: GamesDocument;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function buildGitHubHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION
  };
  const trimmed = token?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

function contentsEndpoint(config: RepoConfig): string {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  return `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${DATA_FILE_PATH}`;
}

export async function verifyRepoAccess(
  config: RepoConfig,
  token: string,
  options?: { fetchImpl?: typeof fetch; signal?: AbortSignal }
): Promise<VerifyAccessResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const owner = config.owner.trim();
  const repo = config.repo.trim();
  const cleanToken = token.trim();

  if (!owner || !repo) {
    throw new GitHubApiError(
      "请先填写 GitHub 仓库 Owner 与 Repo 名称。",
      0,
      "INVALID_RESPONSE"
    );
  }
  if (!cleanToken) {
    throw new GitHubApiError(
      "请输入 GitHub Fine-grained Token。",
      401,
      "UNAUTHORIZED"
    );
  }

  let res: Response;
  try {
    res = await fetchImpl(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        headers: buildGitHubHeaders(cleanToken),
        cache: "no-cache",
        signal: options?.signal
      }
    );
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new GitHubApiError(
      "无法连接 GitHub API，请检查网络连接。",
      0,
      "NETWORK"
    );
  }

  if (res.status === 401) {
    throw new GitHubApiError(
      "Token 无效或已过期（401），请检查后重新输入。",
      401,
      "UNAUTHORIZED"
    );
  }
  if (res.status === 403) {
    throw new GitHubApiError(
      "缺少访问或写权限（403），请确认已勾选 Contents: Read and write。",
      403,
      "FORBIDDEN"
    );
  }
  if (res.status === 404) {
    throw new GitHubApiError(
      "仓库不存在，或 Fine-grained Token 未授权该仓库（404）。",
      404,
      "NOT_FOUND"
    );
  }
  if (!res.ok) {
    throw new GitHubApiError(
      `验证仓库权限失败（HTTP ${res.status}）。`,
      res.status,
      "UNKNOWN"
    );
  }

  let payload: {
    default_branch?: string;
    full_name?: string;
    permissions?: {
      push?: boolean;
    };
  };
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new GitHubApiError(
      "GitHub API 返回的数据格式异常。",
      res.status,
      "INVALID_RESPONSE"
    );
  }

  if (payload.permissions?.push !== true) {
    throw new GitHubApiError(
      "该 Token 缺少仓库写入权限（请确认已勾选 Contents: Read and write）。",
      403,
      "FORBIDDEN"
    );
  }

  return {
    defaultBranch: payload.default_branch?.trim() || DEFAULT_BRANCH,
    canPush: true,
    fullName: payload.full_name?.trim() || `${owner}/${repo}`
  };
}

export async function fetchStaticGames(options?: {
  url?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<GamesDocument> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const res = await fetchImpl(options?.url ?? STATIC_DATA_URL, {
    cache: "no-cache",
    signal: options?.signal
  });
  if (!res.ok) {
    throw new Error(`Static data fetch failed: ${res.status}`);
  }
  const raw = (await res.json()) as unknown;
  return normalizeGamesDocument(raw);
}

export async function fetchGamesDocument(
  config: RepoConfig,
  options?: {
    token?: string | null;
    bypassCache?: boolean;
    allowStaticFallback?: boolean;
    fetchImpl?: typeof fetch;
    cache?: GamesCacheAdapter;
    signal?: AbortSignal;
  }
): Promise<FetchGamesResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const cache = options?.cache ?? defaultGamesCache;
  const allowStaticFallback = options?.allowStaticFallback ?? true;

  // Local dev / unconfigured host: read static file directly without noisy GitHub API 404
  if (!isRepoConfigured(config)) {
    if (!allowStaticFallback) {
      throw new GitHubApiError(
        "尚未配置目标 GitHub 仓库。",
        0,
        "INVALID_RESPONSE"
      );
    }
    try {
      const document = await fetchStaticGames({
        fetchImpl,
        signal: options?.signal
      });
      return { document, sha: null, etag: null, source: "static-fallback" };
    } catch (err) {
      if (isAbortError(err)) throw err;
      return {
        document: createEmptyGamesDocument(),
        sha: null,
        etag: null,
        source: "empty-fallback"
      };
    }
  }

  const branch = config.branch.trim() || DEFAULT_BRANCH;
  const effectiveConfig: RepoConfig = {
    owner: config.owner.trim(),
    repo: config.repo.trim(),
    branch
  };
  const cached = options?.bypassCache ? null : cache.load(effectiveConfig);

  const headers = buildGitHubHeaders(options?.token);
  if (cached?.etag && cached.data) {
    headers["If-None-Match"] = cached.etag;
  }

  const url = `${contentsEndpoint(effectiveConfig)}?ref=${encodeURIComponent(branch)}`;
  let apiError: GitHubApiError | null = null;

  try {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        headers,
        cache: "no-cache",
        signal: options?.signal
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      throw new GitHubApiError(
        "无法连接 GitHub API，请检查网络连接。",
        0,
        "NETWORK"
      );
    }

    if (res.status === 304 && cached) {
      return {
        document: cached.data,
        sha: cached.sha,
        etag: cached.etag,
        source: "cache-304"
      };
    }

    if (res.ok) {
      let payload: {
        content?: string;
        sha?: string;
        encoding?: string;
      };
      try {
        payload = (await res.json()) as typeof payload;
      } catch {
        throw new GitHubApiError(
          "GitHub API 返回的数据格式异常。",
          res.status,
          "INVALID_RESPONSE"
        );
      }

      if (
        typeof payload.content !== "string" ||
        (payload.encoding && payload.encoding !== "base64")
      ) {
        throw new GitHubApiError(
          "GitHub API 返回的数据格式异常。",
          res.status,
          "INVALID_RESPONSE"
        );
      }

      let parsed: unknown;
      try {
        const decodedText = decodeUtf8Base64(payload.content);
        parsed = JSON.parse(decodedText) as unknown;
      } catch {
        throw new GitHubApiError(
          "远程数据文件格式异常，无法解析 JSON。",
          res.status,
          "INVALID_RESPONSE"
        );
      }

      const document = normalizeGamesDocument(parsed);
      const sha = typeof payload.sha === "string" ? payload.sha : null;
      const etag = res.headers.get("etag");

      cache.save(effectiveConfig, {
        etag,
        sha,
        data: document,
        savedAt: Date.now()
      });

      return {
        document,
        sha,
        etag,
        source: "github-api"
      };
    }

    if (res.status === 404) {
      cache.clear(effectiveConfig);

      // Distinguish a missing branch/ref ("No commit found for the ref ...") from a not-yet-created data file
      let notFoundMessage = "";
      try {
        const body = (await res.json()) as { message?: unknown };
        if (typeof body?.message === "string") {
          notFoundMessage = body.message;
        }
      } catch {
        // Ignore empty or non-JSON 404 bodies
      }

      if (/no commit found for the ref/i.test(notFoundMessage)) {
        apiError = new GitHubApiError(
          `目标分支 "${branch}" 不存在（404）。`,
          404,
          "NOT_FOUND"
        );
      } else {
        if (!allowStaticFallback) {
          return {
            document: createEmptyGamesDocument(),
            sha: null,
            etag: null,
            source: "empty-fallback"
          };
        }
        try {
          const document = await fetchStaticGames({
            fetchImpl,
            signal: options?.signal
          });
          return { document, sha: null, etag: null, source: "static-fallback" };
        } catch (err) {
          if (isAbortError(err)) throw err;
          return {
            document: createEmptyGamesDocument(),
            sha: null,
            etag: null,
            source: "empty-fallback"
          };
        }
      }
    } else if (res.status === 401) {
      apiError = new GitHubApiError(
        "Token 无效或已过期（401），请重新验证。",
        401,
        "UNAUTHORIZED"
      );
    } else if (res.status === 403) {
      apiError = new GitHubApiError(
        "GitHub API 访问受限或无权限（403）。",
        403,
        "FORBIDDEN"
      );
    } else {
      apiError = new GitHubApiError(
        `拉取远程数据失败（HTTP ${res.status}）。`,
        res.status,
        "UNKNOWN"
      );
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    apiError =
      err instanceof GitHubApiError
        ? err
        : new GitHubApiError(
            "无法连接 GitHub API，请检查网络连接。",
            0,
            "NETWORK"
          );
  }

  if (!allowStaticFallback) {
    throw (
      apiError ??
      new GitHubApiError("拉取远程数据失败。", 0, "UNKNOWN")
    );
  }

  // Fallback to GitHub Pages static file so rate limits / offline issues never white-screen.
  // Never reuse cached.sha with static fallback content because their documents may diverge.
  try {
    const document = await fetchStaticGames({
      fetchImpl,
      signal: options?.signal
    });
    return {
      document,
      sha: null,
      etag: null,
      source: "static-fallback"
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (cached) {
      return {
        document: cached.data,
        sha: cached.sha,
        etag: cached.etag,
        source: "cache-304"
      };
    }
    return {
      document: createEmptyGamesDocument(),
      sha: null,
      etag: null,
      source: "empty-fallback"
    };
  }
}

export async function commitGamesDocument(
  params: {
    config: RepoConfig;
    token: string;
    games: readonly GameItem[];
    columns?: ManualColumnsRecord;
    sha: string | null;
    message: string;
  },
  options?: {
    fetchImpl?: typeof fetch;
    cache?: GamesCacheAdapter;
    signal?: AbortSignal;
  }
): Promise<CommitGamesResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const cache = options?.cache ?? defaultGamesCache;
  const branch = params.config.branch.trim() || DEFAULT_BRANCH;
  const effectiveConfig: RepoConfig = {
    owner: params.config.owner.trim(),
    repo: params.config.repo.trim(),
    branch
  };

  if (!isRepoConfigured(effectiveConfig)) {
    throw new GitHubApiError(
      "尚未配置目标 GitHub 仓库，请先在权限设置中填写 Owner 与 Repo。",
      0,
      "INVALID_RESPONSE"
    );
  }

  const cleanToken = params.token.trim();
  if (!cleanToken) {
    throw new GitHubApiError(
      "缺少 GitHub Token，请重新验证。",
      401,
      "UNAUTHORIZED"
    );
  }

  const cleanColumns = normalizeManualColumns(params.columns, params.games);
  const hasColumns = Object.keys(cleanColumns).length > 0;
  const document: GamesDocument = hasColumns
    ? {
        version: 1,
        updatedAt: new Date().toISOString(),
        columns: cleanColumns,
        games: params.games.map((g) => structuredClone(g))
      }
    : {
        version: 1,
        updatedAt: new Date().toISOString(),
        games: params.games.map((g) => structuredClone(g))
      };

  const jsonText = `${JSON.stringify(document, null, 2)}\n`;
  const body: {
    message: string;
    content: string;
    branch: string;
    sha?: string;
  } = {
    message: params.message,
    content: encodeUtf8Base64(jsonText),
    branch
  };

  if (params.sha) {
    body.sha = params.sha;
  }

  let res: Response;
  try {
    res = await fetchImpl(contentsEndpoint(effectiveConfig), {
      method: "PUT",
      headers: {
        ...buildGitHubHeaders(cleanToken),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: options?.signal
    });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new GitHubApiError(
      "网络异常，提交未完成，本地改动已保留。",
      0,
      "NETWORK"
    );
  }

  if (res.status === 409 || (res.status === 422 && !params.sha)) {
    throw new GitHubApiError(
      res.status === 409
        ? "远程数据已被其他设备更新（409 冲突），本地改动已保留，请先拉取远程最新状态。"
        : "缺少远程文件版本信息（422），本地改动已保留，请先拉取远程最新状态。",
      res.status,
      "CONFLICT"
    );
  }
  if (res.status === 401) {
    throw new GitHubApiError(
      "Token 无效或已过期（401），本地改动已保留，请重新验证。",
      401,
      "UNAUTHORIZED"
    );
  }
  if (res.status === 403) {
    throw new GitHubApiError(
      "缺少写入权限（403）：请重新生成 Fine-grained Token 并勾选 Contents: Read and write，本地改动已保留。",
      403,
      "FORBIDDEN"
    );
  }
  if (res.status === 404) {
    throw new GitHubApiError(
      "目标仓库或分支不存在（404），请检查仓库配置与 Token 授权范围，本地改动已保留。",
      404,
      "NOT_FOUND"
    );
  }
  if (!res.ok) {
    throw new GitHubApiError(
      `提交失败（HTTP ${res.status}），本地改动已保留。`,
      res.status,
      "UNKNOWN"
    );
  }

  let payload: {
    content?: {
      sha?: string;
    };
  };
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new GitHubApiError(
      "提交已发送但解析响应失败，请刷新确认远程状态。",
      res.status,
      "INVALID_RESPONSE"
    );
  }
  const nextSha = typeof payload.content?.sha === "string" ? payload.content.sha : null;

  // Immediately clear stale ETag and refresh cache with new sha + document
  cache.save(effectiveConfig, {
    etag: null,
    sha: nextSha,
    data: document,
    savedAt: Date.now()
  });

  return {
    sha: nextSha,
    document
  };
}
