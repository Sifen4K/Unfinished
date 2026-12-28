import { describe, expect, it } from "vitest";
import {
  detectRepoFromLocation,
  formatRepoSlug,
  parseRepoSlug
} from "../src/constants/platforms";
import {
  buildCommitMessage,
  computeDiffs,
  revertSingleDiff
} from "../src/domain/diff";
import {
  buildSections,
  getCategory,
  isValidCoverUrl,
  matchesPlatformAndSearch,
  matchesStatusFilter,
  normalizeGamesDocument,
  partitionCornerPlatforms
} from "../src/domain/status";
import type { GameItem } from "../src/types/game";

function makeGame(overrides: Partial<GameItem> = {}): GameItem {
  return {
    id: overrides.id ?? "g-1",
    title: overrides.title ?? "测试游戏",
    cover: overrides.cover ?? null,
    platforms: overrides.platforms ?? ["PC · Steam"],
    progress: overrides.progress ?? 0,
    priority: overrides.priority ?? null,
    note: overrides.note ?? "",
    children: overrides.children ?? []
  };
}

describe("domain/status", () => {
  it("classifies games consistently across finite, endless, and pending DLC states", () => {
    expect(getCategory(makeGame({ progress: 0 }))).toBe("unstarted");
    expect(getCategory(makeGame({ progress: 25 }))).toBe("playing");
    expect(getCategory(makeGame({ progress: 75 }))).toBe("playing");
    expect(getCategory(makeGame({ progress: 100 }))).toBe("done");
    expect(getCategory(makeGame({ progress: "endless" }))).toBe("endless");

    // 100% main game with unfinished DLC remains in playing
    expect(
      getCategory(
        makeGame({
          progress: 100,
          children: [{ id: "c1", title: "DLC海葬", progress: 0 }]
        })
      )
    ).toBe("playing");

    // 100% main game with 100% DLC is done
    expect(
      getCategory(
        makeGame({
          progress: 100,
          children: [{ id: "c1", title: "DLC海葬", progress: 100 }]
        })
      )
    ).toBe("done");

    // 0% main game with started DLC enters playing
    expect(
      getCategory(
        makeGame({
          progress: 0,
          children: [{ id: "c1", title: "英雄模式", progress: 50 }]
        })
      )
    ).toBe("playing");
  });

  it("filters by platform, PC store, search text, and status sub-filters", () => {
    const games = [
      makeGame({
        id: "steam-75",
        title: "博德之门",
        platforms: ["PC · Steam"],
        progress: 75
      }),
      makeGame({
        id: "epic-p1",
        title: "师父",
        platforms: ["PC · Epic"],
        progress: 0,
        priority: 1,
        note: "高难度动作"
      }),
      makeGame({
        id: "switch-dlc",
        title: "王国之泪",
        platforms: ["Switch"],
        progress: 100,
        children: [{ id: "mech", title: "战斗机甲", progress: 0 }]
      })
    ];

    expect(
      games.filter((g) =>
        matchesPlatformAndSearch(g, { device: "PC", pcStore: "all", search: "" })
      )
    ).toHaveLength(2);

    expect(
      games.filter((g) =>
        matchesPlatformAndSearch(g, {
          device: "PC",
          pcStore: "Epic",
          search: ""
        })
      )
    ).toHaveLength(1);

    // Search matches child DLC title and notes
    expect(
      games.filter((g) =>
        matchesPlatformAndSearch(g, {
          device: "all",
          pcStore: "all",
          search: "机甲"
        })
      )[0]?.id
    ).toBe("switch-dlc");

    expect(
      games.filter((g) =>
        matchesPlatformAndSearch(g, {
          device: "all",
          pcStore: "all",
          search: "高难度"
        })
      )[0]?.id
    ).toBe("epic-p1");

    // Status sub-filters
    expect(matchesStatusFilter(games[2]!, "playing", "dlc")).toBe(true);
    expect(matchesStatusFilter(games[0]!, "playing", "75")).toBe(true);
    expect(matchesStatusFilter(games[1]!, "unstarted", "p1")).toBe(true);
    expect(matchesStatusFilter(games[1]!, "unstarted", "priority")).toBe(true);
  });

  it("sorts playing games by progress descending and unstarted games by priority", () => {
    const games = [
      makeGame({ id: "p-25", progress: 25 }),
      makeGame({ id: "p-75", progress: 75 }),
      makeGame({
        id: "p-dlc",
        progress: 100,
        children: [{ id: "d1", title: "DLC", progress: 0 }]
      }),
      makeGame({ id: "u-none", progress: 0, priority: null }),
      makeGame({ id: "u-p2", progress: 0, priority: 2 }),
      makeGame({ id: "u-p1", progress: 0, priority: 1 }),
      makeGame({ id: "endless-1", progress: "endless" }),
      makeGame({ id: "done-1", progress: 100 })
    ];

    const sections = buildSections(games, "all");
    expect(sections.map((s) => s.id)).toEqual([
      "sec-playing",
      "sec-unstarted",
      "sec-endless",
      "sec-done"
    ]);
    expect(sections[0]?.items.map((g) => g.id)).toEqual([
      "p-75",
      "p-25",
      "p-dlc"
    ]);
    expect(sections[1]?.items.map((g) => g.id)).toEqual([
      "u-p1",
      "u-p2",
      "u-none"
    ]);
  });

  it("normalizes untrusted JSON documents safely", () => {
    const doc = normalizeGamesDocument({
      version: 1,
      updatedAt: "2026-12-28T00:00:00Z",
      games: [
        {
          id: "g1",
          title: "  空洞骑士  ",
          cover: "http://insecure.example/a.jpg",
          platforms: ["SteamDeck", "InvalidPlatform", "SteamDeck"],
          progress: 50,
          priority: 1,
          note: "  差真结局  ",
          children: [{ id: "c1", title: "格林剧团", progress: 100 }]
        },
        {
          id: "g1", // duplicate id should be skipped
          title: "重复条目"
        }
      ]
    });

    expect(doc.games).toHaveLength(1);
    expect(doc.games[0]).toEqual({
      id: "g1",
      title: "空洞骑士",
      cover: null,
      platforms: ["SteamDeck"],
      progress: 50,
      priority: null, // cleared because progress !== 0
      note: "差真结局",
      children: [{ id: "c1", title: "格林剧团", progress: 100 }]
    });
  });

  it("detects GitHub Pages owner and repo from window location", () => {
    expect(
      detectRepoFromLocation({
        hostname: "Sifen4K.github.io",
        pathname: "/Unfinished/"
      })
    ).toEqual({ owner: "sifen4k", repo: "Unfinished", branch: "main" });

    expect(
      detectRepoFromLocation({
        hostname: "sifen4k.github.io",
        pathname: "/"
      })
    ).toEqual({
      owner: "sifen4k",
      repo: "sifen4k.github.io",
      branch: "main"
    });

    expect(
      detectRepoFromLocation({
        hostname: "localhost",
        pathname: "/"
      })
    ).toEqual({ owner: "", repo: "", branch: "main" });
  });

  it("parses and formats compact owner/repo slugs and GitHub URLs", () => {
    expect(parseRepoSlug("Sifen4K/Unfinished")).toEqual({
      owner: "Sifen4K",
      repo: "Unfinished",
      branch: ""
    });
    expect(parseRepoSlug("Sifen4K/Unfinished@master")).toEqual({
      owner: "Sifen4K",
      repo: "Unfinished",
      branch: "master"
    });
    expect(parseRepoSlug("https://github.com/Sifen4K/Unfinished.git")).toEqual({
      owner: "Sifen4K",
      repo: "Unfinished",
      branch: ""
    });
    expect(
      parseRepoSlug("https://www.github.com/Sifen4K/Unfinished?tab=readme#top")
    ).toEqual({
      owner: "Sifen4K",
      repo: "Unfinished",
      branch: ""
    });
    expect(parseRepoSlug("bad owner/Unfinished")).toEqual({
      owner: "",
      repo: "",
      branch: ""
    });
    expect(parseRepoSlug("invalid")).toEqual({
      owner: "",
      repo: "",
      branch: ""
    });

    expect(
      formatRepoSlug(
        { owner: "Sifen4K", repo: "Unfinished", branch: "main" },
        true
      )
    ).toBe("Sifen4K/Unfinished");
    expect(
      formatRepoSlug(
        { owner: "Sifen4K", repo: "Unfinished", branch: "master" },
        true
      )
    ).toBe("Sifen4K/Unfinished@master");
  });

  it("validates cover URLs strictly (HTTPS only, no embedded credentials)", () => {
    expect(isValidCoverUrl("https://cdn.example.com/a.jpg")).toBe(true);
    expect(isValidCoverUrl("  HTTPS://cdn.example.com/a.jpg  ")).toBe(true);
    expect(isValidCoverUrl("http://cdn.example.com/a.jpg")).toBe(false);
    expect(isValidCoverUrl("javascript:alert(1)")).toBe(false);
    expect(isValidCoverUrl("https://user:pass@cdn.example.com/a.jpg")).toBe(
      false
    );
  });

  it("caps corner platform badges cleanly without wasting a slot on +1", () => {
    expect(partitionCornerPlatforms([])).toEqual({ visible: [], hidden: [] });
    expect(partitionCornerPlatforms(["PC · Steam"])).toEqual({
      visible: ["PC · Steam"],
      hidden: []
    });
    expect(
      partitionCornerPlatforms(["PC · Steam", "PlayStation", "Switch"])
    ).toEqual({
      visible: ["PC · Steam", "PlayStation", "Switch"],
      hidden: []
    });
    expect(
      partitionCornerPlatforms([
        "PC · Steam",
        "PlayStation",
        "Switch",
        "SteamDeck"
      ])
    ).toEqual({
      visible: ["PC · Steam", "PlayStation"],
      hidden: ["Switch", "SteamDeck"]
    });
  });
});

describe("domain/diff", () => {
  it("computes add/mod/del diffs, builds commit message, and reverts individual items", () => {
    const committed: GameItem[] = [
      makeGame({ id: "a", title: "游戏A", progress: 25 }),
      makeGame({ id: "b", title: "游戏B", progress: 0, priority: 1 }),
      makeGame({ id: "c", title: "游戏C", progress: 100 })
    ];

    const current: GameItem[] = [
      makeGame({
        id: "d",
        title: "新游戏D",
        platforms: ["Switch"],
        progress: "endless"
      }),
      makeGame({
        id: "a",
        title: "游戏A",
        progress: 75,
        cover: "https://example.com/a.jpg"
      }),
      // b deleted
      makeGame({ id: "c", title: "游戏C", progress: 100 })
    ];

    const diffs = computeDiffs(committed, current);
    expect(diffs.map((d) => `${d.type}:${d.id}`)).toEqual([
      "add:d",
      "mod:a",
      "del:b"
    ]);
    expect(diffs[1]?.text).toContain("进度 25%→75%");
    expect(diffs[1]?.text).toContain("封面更新");
    expect(buildCommitMessage(diffs)).toBe(
      "chore(games): 新增 1，更新 1，删除 1"
    );

    // Revert single add
    const afterRevertAdd = revertSingleDiff(committed, current, diffs[0]!);
    expect(afterRevertAdd.some((g) => g.id === "d")).toBe(false);

    // Revert single mod
    const afterRevertMod = revertSingleDiff(committed, current, diffs[1]!);
    expect(afterRevertMod.find((g) => g.id === "a")?.progress).toBe(25);
    expect(afterRevertMod.find((g) => g.id === "a")?.cover).toBeNull();

    // Revert single del (restored cleanly)
    const afterRevertDel = revertSingleDiff(committed, current, diffs[2]!);
    expect(afterRevertDel.find((g) => g.id === "b")?.title).toBe("游戏B");
    expect(afterRevertDel.find((g) => g.id === "b")?.priority).toBe(1);
  });
});
