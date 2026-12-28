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
  const out: CoverCandidate[] = [];
  for (const item of list ?? []) {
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
    .map((x) => x.id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];

  const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join("|")}&props=claims|labels&languages=zh|en&languagefallback=1&format=json&origin=*`;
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

export async function searchGameCovers(
  rawQuery: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<CoverCandidate[]> {
  if (signal?.aborted) {
    throw new DOMException("Cover search aborted", "AbortError");
  }
  const query = rawQuery.trim();
  if (!query) return [];

  const settled = await Promise.allSettled([
    searchCheapShark(query, signal, fetchImpl),
    searchWikidataSteam(query, signal, fetchImpl),
    searchWikipediaCovers(query, "zh", signal, fetchImpl),
    searchWikipediaCovers(query, "en", signal, fetchImpl)
  ]);

  if (signal?.aborted) {
    throw new DOMException("Cover search aborted", "AbortError");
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
