import { describe, expect, it, vi } from "vitest";
import { encodeUtf8Base64 } from "../src/services/base64";
import {
  GitHubApiError,
  commitGamesDocument,
  fetchGamesDocument,
  verifyRepoAccess
} from "../src/services/github";
import type {
  CachedGamesEntry,
  GamesCacheAdapter
} from "../src/services/storage";
import type { GameItem, GamesDocument, RepoConfig } from "../src/types/game";

function createMemoryCache(): GamesCacheAdapter & {
  store: Map<string, CachedGamesEntry>;
} {
  const store = new Map<string, CachedGamesEntry>();
  const keyOf = (cfg: RepoConfig) =>
    `${cfg.owner}/${cfg.repo}@${cfg.branch}`.toLowerCase();
  return {
    store,
    load: (cfg) => store.get(keyOf(cfg)) ?? null,
    save: (cfg, entry) => {
      store.set(keyOf(cfg), entry);
    },
    clear: (cfg) => {
      store.delete(keyOf(cfg));
    }
  };
}

const TEST_REPO: RepoConfig = {
  owner: "demo-user",
  repo: "Unfinished",
  branch: "main"
};

const SAMPLE_GAME: GameItem = {
  id: "game-1",
  title: "空洞骑士",
  cover: null,
  platforms: ["PC · Steam"],
  progress: 50,
  priority: null,
  note: "",
  children: []
};

describe("services/github - fetchGamesDocument", () => {
  it("skips GitHub API and loads static JSON when repo is not configured", async () => {
    const doc: GamesDocument = { version: 1, updatedAt: null, games: [] };
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("./data/games.json");
      return new Response(JSON.stringify(doc), { status: 200 });
    });

    const result = await fetchGamesDocument(
      { owner: "", repo: "", branch: "main" },
      { fetchImpl: mockFetch as unknown as typeof fetch }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result.source).toBe("static-fallback");
    expect(result.document.games).toEqual([]);
  });

  it("handles 200 OK, decodes UTF-8 base64 content, caches ETag, and reuses cache on 304", async () => {
    const cache = createMemoryCache();
    const doc: GamesDocument = {
      version: 1,
      updatedAt: "2026-12-28T00:00:00Z",
      games: [SAMPLE_GAME]
    };
    const encoded = encodeUtf8Base64(JSON.stringify(doc, null, 2));

    let callCount = 0;
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        callCount += 1;
        const headers = (init?.headers ?? {}) as Record<string, string>;

        if (callCount === 1) {
          // Must NOT send If-None-Match when cache is empty
          expect(headers["If-None-Match"]).toBeUndefined();
          return new Response(
            JSON.stringify({ content: encoded, sha: "sha-v1" }),
            {
              status: 200,
              headers: { etag: 'W/"etag-v1"' }
            }
          );
        }

        // Second request must send cached ETag
        expect(headers["If-None-Match"]).toBe('W/"etag-v1"');
        return new Response(null, { status: 304 });
      }
    );

    const first = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });
    expect(first.source).toBe("github-api");
    expect(first.sha).toBe("sha-v1");
    expect(first.etag).toBe('W/"etag-v1"');
    expect(first.document.games).toEqual([SAMPLE_GAME]);

    const second = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });
    expect(second.source).toBe("cache-304");
    expect(second.sha).toBe("sha-v1");
    expect(second.document.games).toEqual([SAMPLE_GAME]);
  });

  it("falls back to static ./data/games.json when GitHub API returns 403 rate limit", async () => {
    const cache = createMemoryCache();
    const fallbackDoc: GamesDocument = {
      version: 1,
      updatedAt: null,
      games: [SAMPLE_GAME]
    };

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://api.github.com/")) {
        return new Response(JSON.stringify({ message: "rate limit" }), {
          status: 403
        });
      }
      return new Response(JSON.stringify(fallbackDoc), { status: 200 });
    });

    const result = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });
    expect(result.source).toBe("static-fallback");
    expect(result.sha).toBeNull();
    expect(result.document.games).toEqual([SAMPLE_GAME]);
  });

  it("never pairs static-fallback content with a stale cached sha", async () => {
    const cache = createMemoryCache();
    cache.save(TEST_REPO, {
      etag: 'W/"etag-v1"',
      sha: "sha-from-cache",
      data: { version: 1, updatedAt: null, games: [SAMPLE_GAME] },
      savedAt: 1
    });

    const staleStaticDoc: GamesDocument = {
      version: 1,
      updatedAt: null,
      games: []
    };

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith("https://api.github.com/")) {
        return new Response(null, { status: 403 });
      }
      return new Response(JSON.stringify(staleStaticDoc), { status: 200 });
    });

    const result = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });

    expect(result.source).toBe("static-fallback");
    expect(result.sha).toBeNull();
    expect(result.document.games).toEqual([]);
  });

  it("throws GitHubApiError when allowStaticFallback is false and GitHub API fails", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(async () => new Response(null, { status: 500 }));

    await expect(
      fetchGamesDocument(TEST_REPO, {
        allowStaticFallback: false,
        bypassCache: true,
        fetchImpl: mockFetch as unknown as typeof fetch,
        cache
      })
    ).rejects.toMatchObject({ status: 500, code: "UNKNOWN" });
  });

  it("clears stale cache when GitHub Contents API returns 404", async () => {
    const cache = createMemoryCache();
    cache.save(TEST_REPO, {
      etag: 'W/"etag-v1"',
      sha: "sha-v1",
      data: { version: 1, updatedAt: null, games: [SAMPLE_GAME] },
      savedAt: 1
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith("https://api.github.com/")) {
        return new Response(null, { status: 404 });
      }
      return new Response(null, { status: 404 });
    });

    const result = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });
    expect(result.source).toBe("empty-fallback");
    expect(result.sha).toBeNull();
    expect(cache.load(TEST_REPO)).toBeNull();
  });

  it("rethrows AbortError without masking it as fallback", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(async () => {
      throw new DOMException("Aborted", "AbortError");
    });

    await expect(
      fetchGamesDocument(TEST_REPO, {
        fetchImpl: mockFetch as unknown as typeof fetch,
        cache
      })
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("throws INVALID_RESPONSE instead of NETWORK when 200 OK body contains malformed JSON", async () => {
    const cache = createMemoryCache();
    const corruptBase64 = encodeUtf8Base64("{not-valid-json");
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ content: corruptBase64, sha: "sha-bad" }),
          { status: 200 }
        )
    );

    await expect(
      fetchGamesDocument(TEST_REPO, {
        allowStaticFallback: false,
        bypassCache: true,
        fetchImpl: mockFetch as unknown as typeof fetch,
        cache
      })
    ).rejects.toMatchObject({ status: 200, code: "INVALID_RESPONSE" });
  });

  it("throws NOT_FOUND on 404 when GitHub reports a missing branch ref", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ message: "No commit found for the ref ghost-branch" }),
          { status: 404 }
        )
    );

    await expect(
      fetchGamesDocument(
        { owner: "demo-user", repo: "Unfinished", branch: "ghost-branch" },
        {
          allowStaticFallback: false,
          bypassCache: true,
          fetchImpl: mockFetch as unknown as typeof fetch,
          cache
        }
      )
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("falls back gracefully on 404 from GitHub Contents API", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith("https://api.github.com/")) {
        return new Response(null, { status: 404 });
      }
      return new Response(null, { status: 404 });
    });

    const result = await fetchGamesDocument(TEST_REPO, {
      fetchImpl: mockFetch as unknown as typeof fetch,
      cache
    });
    expect(result.source).toBe("empty-fallback");
    expect(result.sha).toBeNull();
    expect(result.document.games).toEqual([]);
  });
});

describe("services/github - verifyRepoAccess", () => {
  it("succeeds when permissions.push is true and returns default_branch", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          full_name: "demo-user/Unfinished",
          default_branch: "master",
          permissions: { push: true }
        }),
        { status: 200 }
      )
    );

    const res = await verifyRepoAccess(TEST_REPO, "github_pat_valid", {
      fetchImpl: mockFetch as unknown as typeof fetch
    });
    expect(res).toEqual({
      fullName: "demo-user/Unfinished",
      defaultBranch: "master",
      canPush: true
    });
  });

  it("rejects read-only token when permissions.push is false", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          full_name: "demo-user/Unfinished",
          default_branch: "main",
          permissions: { push: false }
        }),
        { status: 200 }
      )
    );

    await expect(
      verifyRepoAccess(TEST_REPO, "github_pat_ro", {
        fetchImpl: mockFetch as unknown as typeof fetch
      })
    ).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN"
    });
  });

  it("maps malformed JSON in verifyRepoAccess to INVALID_RESPONSE", async () => {
    const mockFetch = vi.fn(
      async () => new Response("<html>proxy error</html>", { status: 200 })
    );

    await expect(
      verifyRepoAccess(TEST_REPO, "github_pat_test", {
        fetchImpl: mockFetch as unknown as typeof fetch
      })
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("rethrows AbortError in verifyRepoAccess", async () => {
    const mockFetch = vi.fn(async () => {
      throw new DOMException("Aborted", "AbortError");
    });

    await expect(
      verifyRepoAccess(TEST_REPO, "github_pat_test", {
        fetchImpl: mockFetch as unknown as typeof fetch
      })
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it.each([
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"]
  ] as const)("maps HTTP %s to %s error", async (status, code) => {
    const mockFetch = vi.fn(async () => new Response(null, { status }));

    await expect(
      verifyRepoAccess(TEST_REPO, "github_pat_test", {
        fetchImpl: mockFetch as unknown as typeof fetch
      })
    ).rejects.toMatchObject({ status, code });
  });
});

describe("services/github - commitGamesDocument", () => {
  it("commits UTF-8 JSON, updates sha, and clears stale ETag in cache on 200 OK", async () => {
    const cache = createMemoryCache();
    cache.save(TEST_REPO, {
      etag: 'W/"old-etag"',
      sha: "sha-old",
      data: { version: 1, updatedAt: null, games: [] },
      savedAt: 1
    });

    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("PUT");
        capturedBodies.push(
          JSON.parse(String(init?.body)) as Record<string, unknown>
        );
        return new Response(
          JSON.stringify({ content: { sha: "sha-new" } }),
          { status: 200 }
        );
      }
    );

    const res = await commitGamesDocument(
      {
        config: TEST_REPO,
        token: "github_pat_ok",
        games: [SAMPLE_GAME],
        sha: "sha-old",
        message: "chore(games): 新增 1"
      },
      { fetchImpl: mockFetch as unknown as typeof fetch, cache }
    );

    const capturedBody = capturedBodies[0];
    expect(res.sha).toBe("sha-new");
    expect(capturedBody?.sha).toBe("sha-old");
    expect(capturedBody?.branch).toBe("main");
    expect(capturedBody?.message).toBe("chore(games): 新增 1");

    const updatedCache = cache.load(TEST_REPO);
    expect(updatedCache?.etag).toBeNull();
    expect(updatedCache?.sha).toBe("sha-new");
    expect(updatedCache?.data.games).toEqual([SAMPLE_GAME]);
  });

  it("persists manual columns in committed JSON only when non-empty", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ content: { sha: "sha-manual" } }), {
          status: 200
        })
    );

    const res = await commitGamesDocument(
      {
        config: TEST_REPO,
        token: "github_pat_ok",
        games: [SAMPLE_GAME],
        columns: { playing: [[], [SAMPLE_GAME.id], [], []] },
        sha: "sha-old",
        message: "chore(games): 调整排序"
      },
      { fetchImpl: mockFetch as unknown as typeof fetch, cache }
    );

    expect(res.document.columns?.playing).toEqual([
      [],
      [SAMPLE_GAME.id],
      [],
      []
    ]);
    expect(cache.load(TEST_REPO)?.data.columns?.playing).toEqual([
      [],
      [SAMPLE_GAME.id],
      [],
      []
    ]);
  });

  it("throws 409 CONFLICT without clearing cached state", async () => {
    const cache = createMemoryCache();
    cache.save(TEST_REPO, {
      etag: 'W/"etag-1"',
      sha: "sha-1",
      data: { version: 1, updatedAt: null, games: [] },
      savedAt: 1
    });

    const mockFetch = vi.fn(async () => new Response(null, { status: 409 }));

    let caught: unknown;
    try {
      await commitGamesDocument(
        {
          config: TEST_REPO,
          token: "github_pat_ok",
          games: [SAMPLE_GAME],
          sha: "sha-1",
          message: "chore(games): 新增 1"
        },
        { fetchImpl: mockFetch as unknown as typeof fetch, cache }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(GitHubApiError);
    expect((caught as GitHubApiError).status).toBe(409);
    expect((caught as GitHubApiError).code).toBe("CONFLICT");
    expect(cache.load(TEST_REPO)?.sha).toBe("sha-1");
  });

  it("maps PUT HTTP 422 without sha to CONFLICT so user can pull remote latest", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(async () => new Response(null, { status: 422 }));

    await expect(
      commitGamesDocument(
        {
          config: TEST_REPO,
          token: "github_pat_ok",
          games: [SAMPLE_GAME],
          sha: null,
          message: "chore(games): 新增 1"
        },
        { fetchImpl: mockFetch as unknown as typeof fetch, cache }
      )
    ).rejects.toMatchObject({ status: 422, code: "CONFLICT" });
  });

  it("rejects commit with UNAUTHORIZED when token is blank", async () => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn();

    await expect(
      commitGamesDocument(
        {
          config: TEST_REPO,
          token: "   ",
          games: [SAMPLE_GAME],
          sha: "sha-1",
          message: "chore(games): 新增 1"
        },
        { fetchImpl: mockFetch as unknown as typeof fetch, cache }
      )
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"]
  ] as const)("maps PUT HTTP %s to %s error", async (status, code) => {
    const cache = createMemoryCache();
    const mockFetch = vi.fn(async () => new Response(null, { status }));

    await expect(
      commitGamesDocument(
        {
          config: TEST_REPO,
          token: "github_pat_ok",
          games: [SAMPLE_GAME],
          sha: "sha-1",
          message: "chore(games): 新增 1"
        },
        { fetchImpl: mockFetch as unknown as typeof fetch, cache }
      )
    ).rejects.toMatchObject({ status, code });
  });
});
