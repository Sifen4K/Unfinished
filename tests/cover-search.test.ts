import { describe, expect, it, vi } from "vitest";
import { searchGameCovers, steamHeaderUrl } from "../src/services/coverSearch";

describe("services/coverSearch", () => {
  it("merges CheapShark, Wikidata P1733 Steam headers, and Wikipedia thumbnails with deduplication", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.startsWith("https://www.cheapshark.com/")) {
        return new Response(
          JSON.stringify([
            { steamAppID: "1086940", external: "Baldur's Gate 3" },
            {
              steamAppID: null,
              external: "NonSteam",
              thumb: "https://cdn.example.com/thumb.jpg"
            }
          ]),
          { status: 200 }
        );
      }

      if (url.includes("wbsearchentities")) {
        return new Response(
          JSON.stringify({ search: [{ id: "Q1" }, { id: "Q2" }] }),
          { status: 200 }
        );
      }

      if (url.includes("wbgetentities")) {
        return new Response(
          JSON.stringify({
            entities: {
              Q1: {
                labels: { zh: { value: "博德之门3" } },
                claims: {
                  P1733: [{ mainsnak: { datavalue: { value: "1086940" } } }]
                }
              },
              Q2: {
                labels: { zh: { value: "空洞骑士" } },
                claims: {
                  P1733: [{ mainsnak: { datavalue: { value: "367520" } } }]
                }
              }
            }
          }),
          { status: 200 }
        );
      }

      if (url.startsWith("https://zh.wikipedia.org/")) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "1": {
                  index: 1,
                  title: "王国之泪",
                  thumbnail: {
                    source: "https://upload.wikimedia.org/totk-480.jpg"
                  }
                }
              }
            }
          }),
          { status: 200 }
        );
      }

      // Simulate English Wikipedia failure to verify Promise.allSettled resilience
      return new Response(null, { status: 500 });
    });

    const results = await searchGameCovers(
      "博德之门",
      undefined,
      mockFetch as unknown as typeof fetch
    );

    expect(results).toEqual([
      {
        url: steamHeaderUrl("1086940"),
        label: "Baldur's Gate 3",
        source: "Steam"
      },
      {
        url: "https://cdn.example.com/thumb.jpg",
        label: "NonSteam",
        source: "CheapShark"
      },
      {
        url: steamHeaderUrl("367520"),
        label: "空洞骑士",
        source: "Steam"
      },
      {
        url: "https://upload.wikimedia.org/totk-480.jpg",
        label: "王国之泪",
        source: "维基"
      }
    ]);
  });

  it("returns empty array for blank query without calling fetch", async () => {
    const mockFetch = vi.fn();
    const res = await searchGameCovers(
      "   ",
      undefined,
      mockFetch as unknown as typeof fetch
    );
    expect(res).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("ignores invalid steamAppID values and trims valid cover URLs", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://www.cheapshark.com/")) {
        expect(url).toContain("limit=4");
        return new Response(
          JSON.stringify([
            {
              steamAppID: "../bad",
              external: "Malformed",
              thumb: "  https://cdn.example.com/safe.jpg  "
            },
            {
              steamAppID: "0",
              external: "ZeroId",
              thumb: "http://insecure.example.com/nope.jpg"
            }
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const results = await searchGameCovers(
      "test",
      undefined,
      mockFetch as unknown as typeof fetch
    );
    expect(results).toEqual([
      {
        url: "https://cdn.example.com/safe.jpg",
        label: "Malformed",
        source: "CheapShark"
      }
    ]);
  });

  it("throws AbortError immediately when signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const mockFetch = vi.fn();

    await expect(
      searchGameCovers(
        "Zelda",
        controller.signal,
        mockFetch as unknown as typeof fetch
      )
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("throws when every cover provider rejects with a network error", async () => {
    const mockFetch = vi.fn(async () => {
      throw new TypeError("Network offline");
    });

    await expect(
      searchGameCovers("Hades", undefined, mockFetch as unknown as typeof fetch)
    ).rejects.toThrow("All cover search providers failed");
  });

  it("aborts slow hanging providers on timeout while returning fast provider results", async () => {
    const mockFetch = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://www.cheapshark.com/")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([{ steamAppID: "1145360", external: "Hades" }]),
              { status: 200 }
            )
          );
        }
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Timed out", "AbortError"));
          });
        });
      }
    );

    const results = await searchGameCovers(
      "Hades",
      undefined,
      mockFetch as unknown as typeof fetch,
      30
    );

    expect(results).toEqual([
      {
        url: steamHeaderUrl("1145360"),
        label: "Hades",
        source: "Steam"
      }
    ]);
  });

  it("ignores non-array CheapShark JSON responses gracefully", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: "unexpected" }), { status: 200 })
    );

    const results = await searchGameCovers(
      "Hades",
      undefined,
      mockFetch as unknown as typeof fetch
    );
    expect(results).toEqual([]);
  });
});
