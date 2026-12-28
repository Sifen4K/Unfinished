import { isValidCoverUrl } from "../domain/status";
import type { CoverCandidate } from "../types/game";

function isValidSteamAppId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d+$/.test(value.trim()) &&
    Number(value.trim()) > 0
  );
}

export function steamHeaderUrl(appId: string | number): string {
  const normalized = String(appId).trim();
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${normalized}/header.jpg`;
}

interface CheapSharkGameItem {
  steamAppID?: string | null;
  external?: string;
  thumb?: string;
}

export async function searchCheapShark(
  query: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<CoverCandidate[]> {
  const url = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(query)}&limit=4`;
  const res = await fetchImpl(url, { signal });
  if (!res.ok) return [];

  const list = (await res.json()) as CheapSharkGameItem[] | null;
  if (!Array.isArray(list)) return [];
  const out: CoverCandidate[] = [];
  for (const item of list) {
    if (isValidSteamAppId(item.steamAppID)) {
      out.push({
        url: steamHeaderUrl(item.steamAppID),
        label: item.external || query,
        source: "Steam"
      });
    } else if (isValidCoverUrl(item.thumb)) {
      out.push({
        url: item.thumb.trim(),
        label: item.external || query,
        source: "CheapShark"
      });
    }
  }
  return out;
}

interface WikidataSearchResponse {
  search?: Array<{ id?: string }>;
}

interface WikidataEntitiesResponse {
  entities?: Record<
    string,
    {
      labels?: {
        zh?: { value?: string };
        en?: { value?: string };
      };
      claims?: {
        P1733?: Array<{
          mainsnak?: {
            datavalue?: {
              value?: string;
            };
          };
        }>;
      };
    }
  >;
}

export async function searchWikidataSteam(
  query: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<CoverCandidate[]> {
  const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=zh&uselang=zh&type=item&limit=5&format=json&origin=*`;
  const searchRes = await fetchImpl(searchUrl, { signal });
  if (!searchRes.ok) return [];

  const searchJson = (await searchRes.json()) as WikidataSearchResponse;
  const ids = (searchJson.search ?? [])
    .map((x) => x.id?.trim())
    .filter((id): id is string => Boolean(id && /^Q\d+$/i.test(id)));
  if (ids.length === 0) return [];

  const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ids.join("|"))}&props=claims|labels&languages=zh|en&languagefallback=1&format=json&origin=*`;
  const entRes = await fetchImpl(entUrl, { signal });
  if (!entRes.ok) return [];

  const entJson = (await entRes.json()) as WikidataEntitiesResponse;
  const out: CoverCandidate[] = [];
  for (const id of ids) {
    const ent = entJson.entities?.[id];
    const steamAppId = ent?.claims?.P1733?.[0]?.mainsnak?.datavalue?.value;
    if (isValidSteamAppId(steamAppId)) {
      const label = ent?.labels?.zh?.value || ent?.labels?.en?.value || query;
      out.push({
        url: steamHeaderUrl(steamAppId),
        label,
        source: "Steam"
      });
    }
  }
  return out;
}

interface WikipediaQueryResponse {
  query?: {
    pages?: Record<
      string,
      {
        index?: number;
        title?: string;
        thumbnail?: {
          source?: string;
        };
      }
    >;
  };
}

export async function searchWikipediaCovers(
  query: string,
  lang: "zh" | "en",
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<CoverCandidate[]> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=4&prop=pageimages&piprop=thumbnail&pithumbsize=480&format=json&origin=*`;
  const res = await fetchImpl(url, { signal });
  if (!res.ok) return [];

  const json = (await res.json()) as WikipediaQueryResponse;
  const pages = Object.values(json.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  const out: CoverCandidate[] = [];
  for (const page of pages) {
    if (isValidCoverUrl(page.thumbnail?.source)) {
      out.push({
        url: page.thumbnail.source.trim(),
        label: page.title || query,
        source: lang === "zh" ? "维基" : "Wiki"
      });
    }
  }
  return out;
}

const DEFAULT_COVER_SEARCH_TIMEOUT_MS = 6000;

export async function searchGameCovers(
  rawQuery: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = DEFAULT_COVER_SEARCH_TIMEOUT_MS
): Promise<CoverCandidate[]> {
  if (signal?.aborted) {
    throw new DOMException("Cover search aborted", "AbortError");
  }
  const query = rawQuery.trim();
  if (!query) return [];

  const timeoutController = new AbortController();
  const handleCallerAbort = () => timeoutController.abort();
  signal?.addEventListener("abort", handleCallerAbort, { once: true });
  const timer =
    timeoutMs > 0
      ? setTimeout(() => timeoutController.abort(), timeoutMs)
      : null;

  let settled: PromiseSettledResult<CoverCandidate[]>[];
  try {
    settled = await Promise.allSettled([
      searchCheapShark(query, timeoutController.signal, fetchImpl),
      searchWikidataSteam(query, timeoutController.signal, fetchImpl),
      searchWikipediaCovers(query, "zh", timeoutController.signal, fetchImpl),
      searchWikipediaCovers(query, "en", timeoutController.signal, fetchImpl)
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    signal?.removeEventListener("abort", handleCallerAbort);
  }

  if (signal?.aborted) {
    throw new DOMException("Cover search aborted", "AbortError");
  }

  const anyFulfilled = settled.some((result) => result.status === "fulfilled");
  if (!anyFulfilled) {
    throw new Error("All cover search providers failed");
  }

  const seen = new Set<string>();
  const merged: CoverCandidate[] = [];

  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const candidate of result.value) {
      if (!isValidCoverUrl(candidate.url) || seen.has(candidate.url)) continue;
      seen.add(candidate.url);
      merged.push(candidate);
      if (merged.length >= 6) return merged;
    }
  }

  return merged;
}
