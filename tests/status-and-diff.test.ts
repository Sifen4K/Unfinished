import { describe, expect, it } from "vitest";
import {
  detectRepoFromLocation,
  formatRepoSlug,
  parseRepoSlug
} from "../src/constants/platforms";
import {
  buildCommitMessage,
  computeDiffs,
  revertSingleDiff,
  revertSingleDiffState
} from "../src/domain/diff";
import {
  SPECTRUM_GAP,
  SPECTRUM_MIN_W,
  SPECTRUM_VIEWBOX_W,
  buildSpectrumLayout
} from "../src/components/FilterToolbar";
import { buildDisplayColumns } from "../src/components/MasonryBoard";
import {
  formatRestingValue,
  ratioToFiniteProgress
} from "../src/components/ProgressBar";
import {
  buildAllCategoryColumns,
  buildSections,
  getCategory,
  isValidCoverUrl,
  matchesPlatformAndSearch,
  matchesStatusFilter,
  moveCardInCategoryColumns,
  normalizeGamesDocument,
  partitionCornerPlatforms,
  reconcileCategoryColumns,
  restoreCardToCommittedColumns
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

  it("keeps same-category cards in place during progress updates and supports pure manual per-column insertion", () => {
    const initial: GameItem[] = [
      makeGame({ id: "p-75", title: "A", progress: 75 }),
      makeGame({ id: "p-50", title: "B", progress: 50 }),
      makeGame({ id: "p-25", title: "C", progress: 25 }),
      makeGame({
        id: "p-dlc",
        title: "D",
        progress: 100,
        children: [{ id: "d1", title: "DLC", progress: 0 }]
      }),
      makeGame({ id: "p-extra", title: "E", progress: 25 }),
      makeGame({ id: "u-1", title: "U", progress: 0, priority: 1 }),
      makeGame({ id: "done-1", title: "Done1", progress: 100 })
    ];

    const initialCols = buildAllCategoryColumns(initial);
    // Default 4-column distribution (sorted desc by progress)
    expect(initialCols.playing).toEqual([
      ["p-75", "p-dlc"],
      ["p-50"],
      ["p-25"],
      ["p-extra"]
    ]);

    // Updating p-25 -> 75% and p-dlc -> 75% stays in "playing": MUST NOT re-sort or change column
    const updatedSameCat = initial.map((g) =>
      g.id === "p-25" || g.id === "p-dlc" ? { ...g, progress: 75 as const } : g
    );
    const reconciled = reconcileCategoryColumns(initialCols, updatedSameCat);
    expect(reconciled.playing).toEqual([
      ["p-75", "p-dlc"],
      ["p-50"],
      ["p-25"],
      ["p-extra"]
    ]);

    // Pure insertion: move p-extra from col 3 before p-75 in col 0 — col 1 & col 2 untouched, col 3 becomes empty!
    const afterInsert = moveCardInCategoryColumns(reconciled.playing, "p-extra", {
      kind: "card",
      targetId: "p-75",
      position: "before"
    });
    expect(afterInsert).toEqual([
      ["p-extra", "p-75", "p-dlc"],
      ["p-50"],
      ["p-25"],
      []
    ]);

    // Pure insertion: move p-25 into empty col 3 (unlimited per column, purely manual)
    const afterMoveToEmpty = moveCardInCategoryColumns(afterInsert!, "p-25", {
      kind: "column-end",
      colIndex: 3
    });
    expect(afterMoveToEmpty).toEqual([
      ["p-extra", "p-75", "p-dlc"],
      ["p-50"],
      [],
      ["p-25"]
    ]);

    // No-op when inserting right where the card already sits
    expect(
      moveCardInCategoryColumns(afterMoveToEmpty!, "p-extra", {
        kind: "card",
        targetId: "p-75",
        position: "before"
      })
    ).toBeNull();

    // Crossing category (p-50 -> 100% done) removes from playing col 1 and prepends to done col 0
    const movedCat = updatedSameCat.map((g) =>
      g.id === "p-50" ? { ...g, progress: 100 as const } : g
    );
    const afterCatMove = reconcileCategoryColumns(
      { ...reconciled, playing: afterMoveToEmpty! },
      movedCat
    );
    expect(afterCatMove.playing).toEqual([
      ["p-extra", "p-75", "p-dlc"],
      [],
      [],
      ["p-25"]
    ]);
    expect(afterCatMove.done[0]).toEqual(["p-50", "done-1"]);
  });

  it("normalizes optional manual columns on GamesDocument cleanly (preserving empty columns and unlimited lengths)", () => {
    const doc = normalizeGamesDocument({
      version: 1,
      updatedAt: null,
      columns: {
        playing: [["g1", "g2", "g3", "ghost-id"], [], [], []]
      },
      games: [
        { id: "g1", title: "A", platforms: ["Switch"], progress: 25 },
        { id: "g2", title: "B", platforms: ["Switch"], progress: 50 },
        { id: "g3", title: "C", platforms: ["Switch"], progress: 75 }
      ]
    });
    expect(doc.columns?.playing).toEqual([["g1", "g2", "g3"], [], [], []]);

    const plainDoc = normalizeGamesDocument({
      version: 1,
      updatedAt: null,
      games: []
    });
    expect("columns" in plainDoc).toBe(false);

    // Categories with 0 games should not keep empty manual column entries
    const emptyCatDoc = normalizeGamesDocument({
      version: 1,
      updatedAt: null,
      columns: {
        playing: [[], [], [], []],
        done: [[], ["d1"], [], []]
      },
      games: [{ id: "d1", title: "Done", platforms: ["Switch"], progress: 100 }]
    });
    expect(emptyCatDoc.columns?.playing).toBeUndefined();
    expect(emptyCatDoc.columns?.done).toEqual([[], ["d1"], [], []]);
  });

  it("preserves full column count when compacting filtered subsets and picks last non-empty column in 1-col view", () => {
    const g1 = makeGame({ id: "g1", title: "A", progress: 25 });
    const g2 = makeGame({ id: "g2", title: "B", progress: 50 });
    const g3 = makeGame({ id: "g3", title: "C", progress: 75 });

    // Filtered subset with 1 card in canonical col 2: compacted to left, still 4 columns wide
    const compacted = buildDisplayColumns(
      [g2],
      [[], [], ["g2"], []],
      4,
      true
    );
    expect(compacted).toHaveLength(4);
    expect(compacted[0]?.items.map((g) => g.id)).toEqual(["g2"]);
    expect(compacted[0]?.canonicalColIndex).toBe(2);
    expect(compacted.slice(1).every((c) => c.items.length === 0)).toBe(true);

    // 1-column viewport picks last non-empty canonical column for tail drops
    const oneCol = buildDisplayColumns(
      [g1, g2, g3],
      [["g1"], ["g2"], ["g3"], []],
      1,
      false
    );
    expect(oneCol).toHaveLength(1);
    expect(oneCol[0]?.canonicalColIndex).toBe(2);
    expect(oneCol[0]?.items.map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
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

  it("maps slider ratios and resting labels consistently across all stops", () => {
    expect(ratioToFiniteProgress(-0.1)).toBe(0);
    expect(ratioToFiniteProgress(0)).toBe(0);
    expect(ratioToFiniteProgress(0.119)).toBe(0);
    expect(ratioToFiniteProgress(0.12)).toBe(25);
    expect(ratioToFiniteProgress(0.339)).toBe(25);
    expect(ratioToFiniteProgress(0.34)).toBe(50);
    expect(ratioToFiniteProgress(0.559)).toBe(50);
    expect(ratioToFiniteProgress(0.56)).toBe(75);
    expect(ratioToFiniteProgress(0.779)).toBe(75);
    expect(ratioToFiniteProgress(0.78)).toBe(100);
    expect(ratioToFiniteProgress(1.2)).toBe(100);

    expect(formatRestingValue(0)).toBe("0%");
    expect(formatRestingValue(25)).toBe("25%");
    expect(formatRestingValue(50)).toBe("50%");
    expect(formatRestingValue(75)).toBe("75%");
    expect(formatRestingValue(100)).toBe("完");
    expect(formatRestingValue("endless")).toBe("∞");
  });

  it("computes exact non-overlapping library spectrum layouts across empty, full, and skewed counts", () => {
    expect(
      buildSpectrumLayout({ done: 0, playing: 0, endless: 0, unstarted: 0 })
    ).toEqual({
      segments: [],
      donePct: 0,
      summary: "暂无游戏记录"
    });

    // 100% unstarted renders empty active segments over recessed track
    const allUnstarted = buildSpectrumLayout({
      done: 0,
      playing: 0,
      endless: 0,
      unstarted: 12
    });
    expect(allUnstarted.segments).toEqual([]);
    expect(allUnstarted.donePct).toBe(0);

    // 100% done spans the full viewBox width cleanly
    const allDone = buildSpectrumLayout({
      done: 15,
      playing: 0,
      endless: 0,
      unstarted: 0
    });
    expect(allDone.segments).toEqual([
      { key: "done", x: 0, width: SPECTRUM_VIEWBOX_W }
    ]);
    expect(allDone.donePct).toBe(100);

    // Extreme skew with 0 unstarted: tiny buckets keep visible min width and never overflow or zero-out the final bucket
    const skewedFull = buildSpectrumLayout({
      done: 998,
      playing: 1,
      endless: 1,
      unstarted: 0
    });
    expect(skewedFull.segments).toHaveLength(3);
    for (const seg of skewedFull.segments) {
      expect(seg.width).toBeGreaterThanOrEqual(SPECTRUM_MIN_W);
      expect(seg.x).toBeGreaterThanOrEqual(0);
      expect(seg.x + seg.width).toBeLessThanOrEqual(SPECTRUM_VIEWBOX_W + 1e-6);
    }
    expect(
      skewedFull.segments[0]!.x + skewedFull.segments[0]!.width + SPECTRUM_GAP
    ).toBeCloseTo(skewedFull.segments[1]!.x, 6);
    expect(
      skewedFull.segments[1]!.x + skewedFull.segments[1]!.width + SPECTRUM_GAP
    ).toBeCloseTo(skewedFull.segments[2]!.x, 6);
    expect(
      skewedFull.segments[2]!.x + skewedFull.segments[2]!.width
    ).toBeCloseTo(SPECTRUM_VIEWBOX_W, 6);
    // Incomplete library (99.8%) must not falsely round up to 100%
    expect(skewedFull.donePct).toBe(99);

    // Extreme skew WITH 1 unstarted: keeps trailing unstarted track visible and never overflows viewBox
    const skewedWithUnstarted = buildSpectrumLayout({
      done: 997,
      playing: 1,
      endless: 1,
      unstarted: 1
    });
    expect(skewedWithUnstarted.segments).toHaveLength(3);
    const lastSeg = skewedWithUnstarted.segments[2]!;
    expect(lastSeg.width).toBeGreaterThanOrEqual(SPECTRUM_MIN_W);
    expect(SPECTRUM_VIEWBOX_W - (lastSeg.x + lastSeg.width)).toBeGreaterThanOrEqual(
      SPECTRUM_GAP + SPECTRUM_MIN_W - 1e-6
    );
    expect(skewedWithUnstarted.donePct).toBe(99);

    // Defensive sanitization against negative / non-finite counts
    const sanitized = buildSpectrumLayout({
      done: -5,
      playing: Number.NaN,
      endless: 2,
      unstarted: 2
    });
    expect(sanitized.donePct).toBe(0);
    expect(sanitized.segments).toHaveLength(1);
    expect(sanitized.segments[0]!.key).toBe("endless");
  });
});

describe("domain/diff", () => {
  it("computes granular add/mod/del diffs, builds commit message, and reverts individual changes", () => {
    const committed: GameItem[] = [
      makeGame({
        id: "a",
        title: "游戏A",
        progress: 25,
        children: [{ id: "c1", title: "DLC旧名", progress: 0 }]
      }),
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
        cover: "https://example.com/a.jpg",
        children: [
          { id: "c1", title: "DLC新名", progress: 50 },
          { id: "c2", title: "扩展包", progress: 0 }
        ]
      }),
      // b deleted
      makeGame({ id: "c", title: "游戏C", progress: 100 })
    ];

    const diffs = computeDiffs(committed, current);
    expect(diffs.map((d) => d.kind)).toEqual([
      "add",
      "mod-progress",
      "child-rename",
      "child-progress",
      "child-add",
      "mod-cover",
      "del"
    ]);
    expect(diffs.find((d) => d.kind === "mod-progress")?.detail).toBe(
      "进度 25% → 75%"
    );
    expect(diffs.find((d) => d.kind === "child-rename")?.detail).toBe(
      "子项改名「DLC旧名」→「DLC新名」"
    );
    expect(diffs.find((d) => d.kind === "child-progress")?.detail).toBe(
      "子项「DLC新名」未开 → 50%"
    );
    expect(diffs.find((d) => d.kind === "mod-cover")?.detail).toBe("设置封面");
    expect(buildCommitMessage(diffs)).toBe(
      "chore(games): 新增《新游戏D》；更新《游戏A》（进度 25% → 75%、更新 3 处子项、设置封面）；删除《游戏B》"
    );

    // Revert single add
    const addDiff = diffs.find((d) => d.kind === "add")!;
    const afterRevertAdd = revertSingleDiff(committed, current, addDiff);
    expect(afterRevertAdd.some((g) => g.id === "d")).toBe(false);

    // Revert ONLY child rename (keeps progress 75%, cover, and child progress 50%)
    const renameDiff = diffs.find((d) => d.kind === "child-rename")!;
    const afterRevertRename = revertSingleDiff(committed, current, renameDiff);
    const gameAAfterRename = afterRevertRename.find((g) => g.id === "a")!;
    expect(gameAAfterRename.progress).toBe(75);
    expect(gameAAfterRename.cover).toBe("https://example.com/a.jpg");
    expect(gameAAfterRename.children[0]?.title).toBe("DLC旧名");
    expect(gameAAfterRename.children[0]?.progress).toBe(50);

    // Revert ONLY progress (keeps cover and children changes)
    const progDiff = diffs.find((d) => d.kind === "mod-progress")!;
    const afterRevertProg = revertSingleDiff(committed, current, progDiff);
    const gameAAfterProg = afterRevertProg.find((g) => g.id === "a")!;
    expect(gameAAfterProg.progress).toBe(25);
    expect(gameAAfterProg.cover).toBe("https://example.com/a.jpg");

    // Revert single del (restored cleanly)
    const delDiff = diffs.find((d) => d.kind === "del")!;
    const afterRevertDel = revertSingleDiff(committed, current, delDiff);
    expect(afterRevertDel.find((g) => g.id === "b")?.title).toBe("游戏B");
    expect(afterRevertDel.find((g) => g.id === "b")?.priority).toBe(1);
  });

  it("tracks and reverts per-category manual column diffs without losing content edits", () => {
    const committed: GameItem[] = [
      makeGame({ id: "p1", title: "第一", progress: 75 }),
      makeGame({ id: "p2", title: "第二", progress: 50 }),
      makeGame({ id: "p3", title: "第三", progress: 25 }),
      makeGame({ id: "d1", title: "完成A", progress: 100 }),
      makeGame({ id: "d2", title: "完成B", progress: 100 })
    ];

    const current: GameItem[] = [
      makeGame({ id: "p1", title: "第一", progress: 75 }),
      makeGame({ id: "p2", title: "第二", progress: 50, note: "快通了" }),
      makeGame({ id: "p3", title: "第三", progress: 25 }),
      makeGame({ id: "d1", title: "完成A", progress: 100 }),
      makeGame({ id: "d2", title: "完成B", progress: 100 })
    ];

    // Move p3 from col 2 into col 0 before p1, and move d2 from col 1 into col 0 after d1
    const currentColumns = {
      playing: [["p3", "p1"], ["p2"], [], []],
      done: [["d1", "d2"], [], [], []]
    };

    const diffs = computeDiffs(committed, current, {
      committedColumns: {},
      currentColumns
    });

    expect(diffs.map((d) => `${d.kind}:${d.id}`)).toEqual([
      "mod-note:p2",
      "order:playing",
      "order:done"
    ]);
    expect(diffs.find((d) => d.key === "order:playing")?.detail).toBe(
      "将《第三》移至第 1 列"
    );
    expect(buildCommitMessage(diffs)).toBe(
      "chore(games): 更新《第二》（添加备注「快通了」）；调整「进行中、已补完」排序"
    );

    // Revert playing column layout only: keeps p2 note & done column layout
    const playingOrderDiff = diffs.find((d) => d.key === "order:playing")!;
    const reverted = revertSingleDiffState(committed, current, playingOrderDiff, {
      committedColumns: {},
      currentColumns
    });
    expect(reverted.columns.playing).toBeUndefined();
    expect(reverted.columns.done).toEqual([["d1", "d2"], [], [], []]);
    expect(reverted.games.find((g) => g.id === "p2")?.note).toBe("快通了");

    const remainingDiffs = computeDiffs(committed, reverted.games, {
      committedColumns: {},
      currentColumns: reverted.columns
    });
    expect(remainingDiffs.map((d) => d.key)).toEqual([
      "mod-note:p2",
      "order:done"
    ]);
  });

  it("describes single-card column moves, restores exact committed column/order on revert without phantom order diffs", () => {
    // 1. Single-card category moved to column 3
    const singleCommitted = [makeGame({ id: "solo", title: "独苗", progress: 25 })];
    const singleDiffs = computeDiffs(singleCommitted, singleCommitted, {
      committedColumns: {},
      currentColumns: { playing: [[], [], ["solo"], []] }
    });
    expect(singleDiffs).toHaveLength(1);
    expect(singleDiffs[0]?.detail).toBe("将《独苗》移至第 3 列");

    // 2. Reverting delete or category-changing progress edit restores card to original committed column without phantom order diff
    const committed: GameItem[] = [
      makeGame({ id: "p1", title: "一", progress: 75 }),
      makeGame({ id: "p2", title: "二", progress: 50 }),
      makeGame({ id: "p3", title: "三", progress: 25 }),
      makeGame({ id: "p4", title: "四", progress: 25 })
    ];
    const committedColumns = {
      playing: [["p1"], ["p2"], ["p3", "p4"], []]
    };

    // Delete p4 and mark p3 as done (100%)
    const current: GameItem[] = [
      makeGame({ id: "new0", title: "新加", progress: 25 }),
      makeGame({ id: "p1", title: "一", progress: 75 }),
      makeGame({ id: "p2", title: "二", progress: 50 }),
      makeGame({ id: "p3", title: "三", progress: 100 })
    ];
    const currentColumns = {
      playing: [["new0", "p1"], ["p2"], [], []]
    };

    const diffs = computeDiffs(committed, current, {
      committedColumns,
      currentColumns
    });
    expect(diffs.map((d) => d.key)).toEqual([
      "add:new0",
      "mod-progress:p3",
      "del:p4"
    ]);

    // Revert del:p4 -> restores p4 into col 2 and after p3's neighbor position cleanly
    const delDiff = diffs.find((d) => d.key === "del:p4")!;
    const afterRevertDel = revertSingleDiffState(committed, current, delDiff, {
      committedColumns,
      currentColumns
    });
    expect(afterRevertDel.columns.playing).toEqual([
      ["new0", "p1"],
      ["p2"],
      ["p4"],
      []
    ]);
    // Also keeps relative position at end of games list despite prepended new0
    expect(afterRevertDel.games.map((g) => g.id)).toEqual([
      "new0",
      "p1",
      "p2",
      "p3",
      "p4"
    ]);

    // Revert mod-progress:p3 -> restores p3 back BEFORE p4 in col 2, zero phantom order diff!
    const progDiff = diffs.find((d) => d.key === "mod-progress:p3")!;
    const afterRevertProg = revertSingleDiffState(
      committed,
      afterRevertDel.games,
      progDiff,
      {
        committedColumns,
        currentColumns: afterRevertDel.columns
      }
    );
    expect(afterRevertProg.columns.playing).toEqual([
      ["new0", "p1"],
      ["p2"],
      ["p3", "p4"],
      []
    ]);

    // Revert add:new0 -> removes new0 from columns too, leaving 0 diffs!
    const addDiff = diffs.find((d) => d.key === "add:new0")!;
    const afterRevertAdd = revertSingleDiffState(
      committed,
      afterRevertProg.games,
      addDiff,
      {
        committedColumns,
        currentColumns: afterRevertProg.columns
      }
    );
    expect(afterRevertAdd.columns.playing).toEqual([
      ["p1"],
      ["p2"],
      ["p3", "p4"],
      []
    ]);
    expect(
      computeDiffs(committed, afterRevertAdd.games, {
        committedColumns,
        currentColumns: afterRevertAdd.columns
      })
    ).toEqual([]);

    // 3. Reverting out-of-order child-del restores exact original child order
    const childCommitted = [
      makeGame({
        id: "g",
        progress: 25,
        children: [
          { id: "c0", title: "C0", progress: 0 },
          { id: "c1", title: "C1", progress: 0 },
          { id: "c2", title: "C2", progress: 0 }
        ]
      })
    ];
    const childCurrent = [
      makeGame({
        id: "g",
        progress: 25,
        children: [{ id: "c2", title: "C2", progress: 0 }]
      })
    ];
    const childDiffs = computeDiffs(childCommitted, childCurrent);
    const delC1 = childDiffs.find((d) => d.key === "child-del:g:c1")!;
    const delC0 = childDiffs.find((d) => d.key === "child-del:g:c0")!;
    const afterC1 = revertSingleDiff(childCommitted, childCurrent, delC1);
    expect(afterC1[0]?.children.map((c) => c.id)).toEqual(["c1", "c2"]);
    const afterC0 = revertSingleDiff(childCommitted, afterC1, delC0);
    expect(afterC0[0]?.children.map((c) => c.id)).toEqual(["c0", "c1", "c2"]);

    // 4. restoreCardToCommittedColumns handles sibling lookup directly
    expect(
      restoreCardToCommittedColumns(
        [["p1"], ["p2"], ["p4"], []],
        [["p1"], ["p2"], ["p3", "p4"], []],
        "p3"
      )
    ).toEqual([["p1"], ["p2"], ["p3", "p4"], []]);
  });

  it("builds concise single-line commit messages for single-item add/mod/del/order diffs", () => {
    expect(buildCommitMessage([])).toBe("chore(games): 更新游戏记录");

    // 1. Single add with platforms & initial progress
    const addDiffs = computeDiffs(
      [],
      [
        makeGame({
          id: "g1",
          title: "空の軌跡 the 2nd",
          platforms: ["PC · Steam", "SteamDeck"],
          progress: 25
        })
      ]
    );
    expect(buildCommitMessage(addDiffs)).toBe(
      "chore(games): 新增《空の軌跡 the 2nd》（PC · Steam / SteamDeck · 25%）"
    );

    // 2. Single progress update
    const progressDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "Fate: StayNight", progress: 100 })],
      [makeGame({ id: "g1", title: "Fate: StayNight", progress: 25 })]
    );
    expect(buildCommitMessage(progressDiffs)).toBe(
      "chore(games): 更新《Fate: StayNight》（进度 已补完 → 25%）"
    );

    // 3. Standalone game rename (no duplicated new title)
    const renameDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "空之轨迹", progress: 25 })],
      [makeGame({ id: "g1", title: "空の軌跡 the 2nd", progress: 25 })]
    );
    expect(buildCommitMessage(renameDiffs)).toBe(
      "chore(games): 改名《空之轨迹》→《空の軌跡 the 2nd》"
    );

    // 4. Child rename + add/del on single game
    const childRenameDiffs = computeDiffs(
      [
        makeGame({
          id: "g1",
          title: "生化奇兵：无限",
          progress: 100,
          children: [{ id: "c1", title: "DLC海葬", progress: 0 }]
        })
      ],
      [
        makeGame({
          id: "g1",
          title: "生化奇兵：无限",
          progress: 100,
          children: [{ id: "c1", title: "海葬", progress: 0 }]
        })
      ]
    );
    expect(buildCommitMessage(childRenameDiffs)).toBe(
      "chore(games): 更新《生化奇兵：无限》（子项改名「DLC海葬」→「海葬」）"
    );

    const twoChildDiffs = computeDiffs(
      [
        makeGame({
          id: "g1",
          title: "生化奇兵：无限",
          progress: 100,
          children: [{ id: "c1", title: "DLC海葬", progress: 0 }]
        })
      ],
      [
        makeGame({
          id: "g1",
          title: "生化奇兵：无限",
          progress: 100,
          children: [{ id: "c2", title: "海葬", progress: 0 }]
        })
      ]
    );
    expect(buildCommitMessage(twoChildDiffs)).toBe(
      "chore(games): 更新《生化奇兵：无限》（新增子项「海葬」、移除子项「DLC海葬」）"
    );

    // 5. Multiline/long note sanitization & clear note
    const longNoteDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "空洞骑士", progress: 50, note: "" })],
      [
        makeGame({
          id: "g1",
          title: "空洞骑士",
          progress: 50,
          note: "第一行备注\n第二行非常长非常长非常长"
        })
      ]
    );
    const longNoteMsg = buildCommitMessage(longNoteDiffs);
    expect(longNoteMsg).not.toContain("\n");
    expect(longNoteMsg).toBe(
      "chore(games): 更新《空洞骑士》（添加备注「第一行备注 第二行非常长非…」）"
    );

    const clearNoteDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "空洞骑士", progress: 50, note: "很长的旧备注内容" })],
      [makeGame({ id: "g1", title: "空洞骑士", progress: 50, note: "" })]
    );
    expect(buildCommitMessage(clearNoteDiffs)).toBe(
      "chore(games): 更新《空洞骑士》（清除备注）"
    );

    const updateNoteDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "空洞骑士", progress: 50, note: "旧备注" })],
      [makeGame({ id: "g1", title: "空洞骑士", progress: 50, note: "差真结局" })]
    );
    expect(buildCommitMessage(updateNoteDiffs)).toBe(
      "chore(games): 更新《空洞骑士》（更新备注「差真结局」）"
    );

    // Pre-wrapped title should not double-wrap 《《...》》, and arrow inside prev title parses cleanly
    const arrowRenameDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "《A → B》", progress: 0 })],
      [makeGame({ id: "g1", title: "《C》", progress: 0 })]
    );
    expect(buildCommitMessage(arrowRenameDiffs)).toBe(
      "chore(games): 改名《A → B》→《C》"
    );

    // 6. Single delete
    const delDiffs = computeDiffs(
      [makeGame({ id: "g1", title: "旧游戏", progress: 0 })],
      []
    );
    expect(buildCommitMessage(delDiffs)).toBe("chore(games): 删除《旧游戏》");

    // 7. Single-category and two-category solo column reorders
    const orderBase = [
      makeGame({ id: "p1", title: "第一", progress: 75 }),
      makeGame({ id: "p2", title: "第二", progress: 50 }),
      makeGame({ id: "p3", title: "第三", progress: 25 }),
      makeGame({ id: "d1", title: "完成A", progress: 100 }),
      makeGame({ id: "d2", title: "完成B", progress: 100 })
    ];
    const singleOrderDiffs = computeDiffs(orderBase, orderBase, {
      committedColumns: {},
      currentColumns: { playing: [["p3", "p1"], ["p2"], [], []] }
    });
    expect(buildCommitMessage(singleOrderDiffs)).toBe(
      "chore(games): 调整「进行中」排序（将《第三》移至第 1 列）"
    );

    const twoOrderDiffs = computeDiffs(orderBase, orderBase, {
      committedColumns: {},
      currentColumns: {
        playing: [["p3", "p1"], ["p2"], [], []],
        done: [["d1", "d2"], [], [], []]
      }
    });
    // Also verify canonical category ordering even when input diffs are reversed
    expect(buildCommitMessage([...twoOrderDiffs].reverse())).toBe(
      "chore(games): 调整排序（进行中：将《第三》移至第 1 列；已补完：将《完成B》移至第 1 列）"
    );

    // Generic multi-card reorder
    const multiMoveOrderDiffs = computeDiffs(orderBase, orderBase, {
      committedColumns: {},
      currentColumns: { playing: [["p2"], ["p3"], ["p1"], []] }
    });
    expect(buildCommitMessage(multiMoveOrderDiffs)).toBe(
      "chore(games): 调整「进行中」列排序"
    );
  });

  it("describes multi-item merged commits clearly and compacts large batches gracefully", () => {
    // 1. Multiple games updated (with interleaved recency-sorted diffs for same game)
    const committedTwo = [
      makeGame({ id: "a", title: "博德之门", progress: 25 }),
      makeGame({ id: "b", title: "Fate: StayNight", progress: 100 })
    ];
    const currentTwo = [
      makeGame({
        id: "a",
        title: "博德之门",
        progress: 50,
        cover: "https://example.com/bg3.jpg"
      }),
      makeGame({ id: "b", title: "Fate: StayNight", progress: 25 })
    ];
    const diffsTwo = computeDiffs(committedTwo, currentTwo);
    // Simulate useGameStore recency order: cover:a, progress:b, progress:a
    const interleaved = [diffsTwo[1]!, diffsTwo[2]!, diffsTwo[0]!];
    expect(buildCommitMessage(interleaved)).toBe(
      "chore(games): 更新《博德之门》（进度 25% → 50%、设置封面）、《Fate: StayNight》（进度 已补完 → 25%）"
    );

    // 1b. Single game with 5 non-child edits caps cleanly with exact edit count
    const manyNonChildDiffs = computeDiffs(
      [
        makeGame({
          id: "a",
          title: "旧名",
          progress: 25,
          platforms: ["PC · Steam"],
          note: "",
          cover: null
        })
      ],
      [
        makeGame({
          id: "a",
          title: "新名",
          progress: 75,
          platforms: ["Switch"],
          note: "快通了",
          cover: "https://example.com/cover.jpg"
        })
      ]
    );
    expect(buildCommitMessage(manyNonChildDiffs)).toBe(
      "chore(games): 更新《新名》（原名「旧名」、进度 25% → 75% 等 5 项）"
    );

    // 2. Same game with 3 homogeneous child progress changes
    const committedChildren = [
      makeGame({
        id: "g1",
        title: "博德之门",
        progress: 100,
        children: [
          { id: "c1", title: "章节1", progress: 0 },
          { id: "c2", title: "章节2", progress: 0 },
          { id: "c3", title: "章节3", progress: 0 }
        ]
      })
    ];
    const currentChildren = [
      makeGame({
        id: "g1",
        title: "博德之门",
        progress: 100,
        children: [
          { id: "c1", title: "章节1", progress: 50 },
          { id: "c2", title: "章节2", progress: 75 },
          { id: "c3", title: "章节3", progress: 100 }
        ]
      })
    ];
    expect(
      buildCommitMessage(computeDiffs(committedChildren, currentChildren))
    ).toBe("chore(games): 更新《博德之门》（更新 3 个子项进度）");

    // 3. Single game renamed + other changes + another added game
    const mixedRename = computeDiffs(
      [makeGame({ id: "a", title: "旧名", progress: 25 })],
      [
        makeGame({ id: "n1", title: "新游", progress: 0 }),
        makeGame({ id: "a", title: "新名", progress: 75 })
      ]
    );
    expect(buildCommitMessage(mixedRename)).toBe(
      "chore(games): 新增《新游》；更新《新名》（原名「旧名」、进度 25% → 75%）"
    );

    // 4. Batch update of 5 games summarizes sample titles, exact count, and touched dimensions
    const committedBatch = Array.from({ length: 5 }, (_, i) =>
      makeGame({ id: `g${i}`, title: `游戏${i + 1}`, progress: 0, priority: null })
    );
    const currentBatch = committedBatch.map((g, i) => ({
      ...g,
      progress: (i < 2 ? 25 : 0) as 0 | 25,
      priority: (i >= 2 ? 1 : null) as 1 | null
    }));
    expect(
      buildCommitMessage(computeDiffs(committedBatch, currentBatch))
    ).toBe("chore(games): 更新《游戏1》、《游戏2》等 5 款（进度、优先级）");

    // 4b. Batch update touching 4+ dimensions caps dimensions with "等"
    const wideCurrentBatch = committedBatch.map((g, i) => ({
      ...g,
      title: i === 0 ? "改名1" : g.title,
      progress: (i === 1 ? 25 : g.progress) as 0 | 25,
      platforms: i === 2 ? (["Switch"] as const) : g.platforms,
      note: i === 3 ? "备注" : g.note,
      cover: i === 4 ? "https://example.com/c.jpg" : g.cover
    }));
    expect(
      buildCommitMessage(
        computeDiffs(
          committedBatch,
          wideCurrentBatch.map((g) => ({ ...g, platforms: [...g.platforms] }))
        )
      )
    ).toBe("chore(games): 更新《改名1》、《游戏2》等 5 款（名称、进度、平台等）");

    // 4c. Merged add + rename + delete
    const addRenameDel = computeDiffs(
      [
        makeGame({ id: "a", title: "旧标题", progress: 25 }),
        makeGame({ id: "b", title: "淘汰作", progress: 0 })
      ],
      [
        makeGame({ id: "n", title: "新入手", progress: 0 }),
        makeGame({ id: "a", title: "新标题", progress: 25 })
      ]
    );
    expect(buildCommitMessage(addRenameDel)).toBe(
      "chore(games): 新增《新入手》；改名《旧标题》→《新标题》；删除《淘汰作》"
    );

    // 5. Batch adds (2, 3, and 5 games)
    expect(
      buildCommitMessage(
        computeDiffs([], [
          makeGame({ id: "a", title: "游戏A" }),
          makeGame({ id: "b", title: "游戏B" }),
          makeGame({ id: "c", title: "游戏C" })
        ])
      )
    ).toBe("chore(games): 新增《游戏A》、《游戏B》、《游戏C》");

    expect(
      buildCommitMessage(
        computeDiffs(
          [],
          Array.from({ length: 5 }, (_, i) =>
            makeGame({ id: `a${i}`, title: `新作${i + 1}` })
          )
        )
      )
    ).toBe("chore(games): 新增《新作1》、《新作2》等 5 款");

    // 6. Heavy multi-group commit with long titles stays single-line and bounded
    const longCommitted = [
      makeGame({ id: "m1", title: "无法成眠的伊达键 - From AI：梦境档案", progress: 25 }),
      makeGame({ id: "m2", title: "幻想生活i 转圈圈的龙和偷取时间的少女", progress: 50 }),
      makeGame({ id: "m3", title: "时空之轮 Chrono Trigger", progress: 0, priority: 2 }),
      makeGame({ id: "d1", title: "待删除的较长游戏标题一", progress: 0 }),
      makeGame({ id: "d2", title: "待删除的较长游戏标题二", progress: 0 }),
      makeGame({ id: "d3", title: "待删除的较长游戏标题三", progress: 0 })
    ];
    const longCurrent = [
      makeGame({ id: "n1", title: "新增的较长游戏标题一", progress: 25 }),
      makeGame({ id: "n2", title: "新增的较长游戏标题二", progress: 0 }),
      makeGame({ id: "n3", title: "新增的较长游戏标题三", progress: 0 }),
      makeGame({
        id: "m1",
        title: "无法成眠的伊达键 - From AI：梦境档案",
        progress: 75,
        cover: "https://example.com/1.jpg"
      }),
      makeGame({
        id: "m2",
        title: "幻想生活i 转圈圈的龙和偷取时间的少女",
        progress: 75,
        note: "快打完主线了"
      }),
      makeGame({
        id: "m3",
        title: "时空之轮 Chrono Trigger",
        progress: 0,
        priority: 1
      })
    ];
    const heavyDiffs = computeDiffs(longCommitted, longCurrent, {
      committedColumns: {},
      currentColumns: {
        playing: [["m2", "m1"], ["n1"], [], []]
      }
    });
    const heavyMsg = buildCommitMessage(heavyDiffs);
    expect(heavyMsg.startsWith("chore(games): ")).toBe(true);
    expect(heavyMsg).not.toContain("\n");
    expect(Array.from(heavyMsg).length).toBeLessThanOrEqual(135);
    expect(heavyMsg).toContain("新增");
    expect(heavyMsg).toContain("更新");
    expect(heavyMsg).toContain("删除");
    expect(heavyMsg).toContain("调整「进行中」排序");
  });

  it("handles tricky notes, rename collisions, long child/platform details, and enforces the 135-char hard cap", () => {
    // 1. Updated note containing "」→「" must not be misparsed
    const arrowNoteDiffs = computeDiffs(
      [makeGame({ id: "n1", title: "空洞骑士", progress: 50, note: "旧备注" })],
      [
        makeGame({
          id: "n1",
          title: "空洞骑士",
          progress: 50,
          note: "流程「第一幕」→「第二幕」"
        })
      ]
    );
    expect(buildCommitMessage(arrowNoteDiffs)).toBe(
      "chore(games): 更新《空洞骑士》（更新备注「流程「第一幕」→「第二幕」」）"
    );

    // 2. Standalone rename stripping 《》, normalizing whitespace, or colliding after Tier-2 truncation
    const stripMarksDiffs = computeDiffs(
      [makeGame({ id: "r1", title: "《空洞骑士》", progress: 0 })],
      [makeGame({ id: "r1", title: "空洞骑士", progress: 0 })]
    );
    expect(buildCommitMessage(stripMarksDiffs)).toBe(
      "chore(games): 改名「《空洞骑士》」→「空洞骑士」"
    );

    const spaceNormalizeDiffs = computeDiffs(
      [makeGame({ id: "r2", title: "空洞  骑士", progress: 0 })],
      [makeGame({ id: "r2", title: "空洞 骑士", progress: 0 })]
    );
    expect(buildCommitMessage(spaceNormalizeDiffs)).toBe(
      "chore(games): 更新《空洞 骑士》（更新名称）"
    );

    const longPrefix =
      "超级无敌长的游戏系列作品完整标题副标题年度终极典藏豪华纪念特别限定版本黄金复刻重制高清加强完整收录全集编年史导演剪辑终章特别篇";
    const collidingRenameDiffs = computeDiffs(
      [makeGame({ id: "r3", title: `${longPrefix} 第一部`, progress: 0 })],
      [makeGame({ id: "r3", title: `${longPrefix} 第二部`, progress: 0 })]
    );
    const collidingRenameMsg = buildCommitMessage(collidingRenameDiffs);
    expect(collidingRenameMsg).not.toContain("→");
    expect(collidingRenameMsg).toContain("（更新名称）");
    expect(Array.from(collidingRenameMsg).length).toBeLessThanOrEqual(135);

    // 3. Multi-platform update compacts platforms in Tier 1 while preserving full game title
    const manyPlatformsDiffs = computeDiffs(
      [
        makeGame({
          id: "p1",
          title: "幻想生活i 转圈圈的龙和偷取时间的少女",
          progress: 25,
          platforms: ["PC · Steam"]
        })
      ],
      [
        makeGame({
          id: "p1",
          title: "幻想生活i 转圈圈的龙和偷取时间的少女",
          progress: 75,
          platforms: [
            "PC · Steam",
            "PC · Xbox",
            "PC · Epic",
            "PC · UbiSoft",
            "PC · ThirdParty",
            "PlayStation",
            "SteamDeck",
            "Switch",
            "new 3DS"
          ]
        })
      ]
    );
    const manyPlatformsMsg = buildCommitMessage(manyPlatformsDiffs);
    expect(manyPlatformsMsg).toBe(
      "chore(games): 更新《幻想生活i 转圈圈的龙和偷取时间的少女》（进度 25% → 75%、平台 → PC · Steam / PC · Xbox 等 9 个）"
    );

    // 4. Long child details under Tier 2 keep balanced 「...」 brackets and preserve progress transitions
    const veryLongChild =
      "超级无敌非常长的大型资料片扩展内容章节合集终极豪华典藏版本附加剧情包终章最终篇完整版特别收录导演剪辑重制高清纪念全集追加支线任务地图剧情扩展包";
    const longChildProgDiffs = computeDiffs(
      [
        makeGame({
          id: "c1",
          title: "很长很长很长的游戏标题本体作品完整版年度终极豪华典藏高清复刻特别限定版",
          progress: 100,
          children: [{ id: "dlc1", title: veryLongChild, progress: 0 }]
        })
      ],
      [
        makeGame({
          id: "c1",
          title: "很长很长很长的游戏标题本体作品完整版年度终极豪华典藏高清复刻特别限定版",
          progress: 100,
          children: [{ id: "dlc1", title: veryLongChild, progress: 100 }]
        })
      ]
    );
    const longChildProgMsg = buildCommitMessage(longChildProgDiffs);
    expect(Array.from(longChildProgMsg).length).toBeLessThanOrEqual(135);
    expect(longChildProgMsg).toContain("…");
    expect(longChildProgMsg).toContain("未开 → 已补完");
    expect(longChildProgMsg.match(/「/g)?.length).toBe(
      longChildProgMsg.match(/」/g)?.length
    );

    const longChildRenameDiffs = computeDiffs(
      [
        makeGame({
          id: "c2",
          title: "很长很长很长的游戏标题本体作品完整版年度终极豪华典藏高清复刻特别限定版",
          progress: 100,
          children: [{ id: "dlc1", title: `${veryLongChild}一`, progress: 0 }]
        })
      ],
      [
        makeGame({
          id: "c2",
          title: "很长很长很长的游戏标题本体作品完整版年度终极豪华典藏高清复刻特别限定版",
          progress: 100,
          children: [{ id: "dlc1", title: `${veryLongChild}二`, progress: 0 }]
        })
      ]
    );
    const longChildRenameMsg = buildCommitMessage(longChildRenameDiffs);
    expect(Array.from(longChildRenameMsg).length).toBeLessThanOrEqual(135);
    expect(longChildRenameMsg).toContain("重命名子项「");
    expect(longChildRenameMsg.match(/「/g)?.length).toBe(
      longChildRenameMsg.match(/」/g)?.length
    );

    // 5. Unicode line breaks are sanitized and trailing space before ellipsis is trimmed
    const unicodeBreakDiffs = computeDiffs(
      [makeGame({ id: "u1", title: "测试", progress: 25, note: "" })],
      [
        makeGame({
          id: "u1",
          title: "测试",
          progress: 25,
          note: "ABCDE FGHIJ K\u2028LMNOPQRSTU"
        })
      ]
    );
    const unicodeBreakMsg = buildCommitMessage(unicodeBreakDiffs);
    expect(unicodeBreakMsg).not.toMatch(/[\r\n\u2028\u2029]/);
    expect(unicodeBreakMsg).not.toContain(" …");

    // 6. Hard cap (<= 135 chars) holds for 4-group commit with single heavy mod AND massive 4-group batch
    const fourGroupSingleModCommitted: GameItem[] = [
      makeGame({
        id: "m1",
        title: "无法成眠的伊达键 - From AI：梦境档案",
        progress: 25,
        platforms: ["PC · Steam"],
        children: [{ id: "ch1", title: veryLongChild, progress: 0 }]
      }),
      makeGame({ id: "p2", title: "进行中游戏二号", progress: 50 }),
      makeGame({ id: "u1", title: "未开坑游戏一号", progress: 0 }),
      makeGame({ id: "u2", title: "未开坑游戏二号", progress: 0 }),
      makeGame({ id: "e1", title: "长期游玩游戏一号", progress: "endless" }),
      makeGame({ id: "e2", title: "长期游玩游戏二号", progress: "endless" }),
      makeGame({ id: "o1", title: "已补完游戏一号", progress: 100 }),
      makeGame({ id: "o2", title: "已补完游戏二号", progress: 100 }),
      ...Array.from({ length: 10 }, (_, i) =>
        makeGame({
          id: `del-${i}`,
          title: `待删除的超长游戏标题示例项目编号第${i + 1}号`,
          progress: 0
        })
      )
    ];
    const fourGroupSingleModCurrent: GameItem[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeGame({
          id: `add-${i}`,
          title: `新增的超长游戏标题示例项目编号第${i + 1}号`,
          progress: 0
        })
      ),
      makeGame({
        id: "m1",
        title: "无法成眠的伊达键 - From AI：梦境档案",
        progress: 25,
        platforms: [
          "PC · Steam",
          "PC · Xbox",
          "PC · Epic",
          "PlayStation",
          "Switch",
          "SteamDeck"
        ],
        children: [
          {
            id: "ch1",
            title: `${veryLongChild}改版`,
            progress: 0
          }
        ]
      }),
      makeGame({ id: "p2", title: "进行中游戏二号", progress: 50 }),
      makeGame({ id: "u1", title: "未开坑游戏一号", progress: 0 }),
      makeGame({ id: "u2", title: "未开坑游戏二号", progress: 0 }),
      makeGame({ id: "e1", title: "长期游玩游戏一号", progress: "endless" }),
      makeGame({ id: "e2", title: "长期游玩游戏二号", progress: "endless" }),
      makeGame({ id: "o1", title: "已补完游戏一号", progress: 100 }),
      makeGame({ id: "o2", title: "已补完游戏二号", progress: 100 })
    ];
    const fourGroupSingleModDiffs = computeDiffs(
      fourGroupSingleModCommitted,
      fourGroupSingleModCurrent,
      {
        committedColumns: {},
        currentColumns: {
          playing: [["m1", "p2"], [], [], []],
          unstarted: [["u2", "u1"], [], [], []],
          endless: [["e2", "e1"], [], [], []],
          done: [["o2", "o1"], [], [], []]
        }
      }
    );
    const fourGroupSingleModMsg = buildCommitMessage(fourGroupSingleModDiffs);
    expect(fourGroupSingleModMsg.startsWith("chore(games): ")).toBe(true);
    expect(fourGroupSingleModMsg).not.toContain("\n");
    expect(Array.from(fourGroupSingleModMsg).length).toBeLessThanOrEqual(135);

    // Massive 4-group batch triggers Tier 3 structured fallback cleanly within 135 chars
    const massiveDiffs = [
      ...Array.from({ length: 1200 }, (_, i) => ({
        key: `add:a${i}`,
        id: `a${i}`,
        type: "add" as const,
        kind: "add" as const,
        title: `新增的超长游戏名称编号一二三四五六七八九十${i}`,
        detail: "PC · Steam · 未开",
        text: `+ 新增`
      })),
      ...Array.from({ length: 1200 }, (_, i) => ({
        key: `mod-progress:m${i}`,
        id: `m${i}`,
        type: "mod" as const,
        kind: "mod-progress" as const,
        title: `更新的超长游戏名称编号一二三四五六七八九十${i}`,
        detail: "进度 25% → 75%",
        text: `~ 更新`
      })),
      {
        key: "mod-title:m0",
        id: "m0",
        type: "mod" as const,
        kind: "mod-title" as const,
        title: "更新的超长游戏名称编号一二三四五六七八九十0",
        detail: "改名：旧 → 新",
        text: "~ 改名"
      },
      {
        key: "mod-platforms:m1",
        id: "m1",
        type: "mod" as const,
        kind: "mod-platforms" as const,
        title: "更新的超长游戏名称编号一二三四五六七八九十1",
        detail: "平台 → Switch",
        text: "~ 平台"
      },
      {
        key: "mod-cover:m2",
        id: "m2",
        type: "mod" as const,
        kind: "mod-cover" as const,
        title: "更新的超长游戏名称编号一二三四五六七八九十2",
        detail: "设置封面",
        text: "~ 封面"
      },
      ...Array.from({ length: 1200 }, (_, i) => ({
        key: `del:d${i}`,
        id: `d${i}`,
        type: "del" as const,
        kind: "del" as const,
        title: `删除的超长游戏名称编号一二三四五六七八九十${i}`,
        detail: "从列表中删除",
        text: `× 删除`
      })),
      {
        key: "order:playing",
        id: "playing",
        type: "order" as const,
        kind: "order" as const,
        category: "playing" as const,
        title: "进行中",
        detail: "手动调整列排序",
        text: "↕ 排序"
      },
      {
        key: "order:unstarted",
        id: "unstarted",
        type: "order" as const,
        kind: "order" as const,
        category: "unstarted" as const,
        title: "未开坑",
        detail: "手动调整列排序",
        text: "↕ 排序"
      },
      {
        key: "order:endless",
        id: "endless",
        type: "order" as const,
        kind: "order" as const,
        category: "endless" as const,
        title: "长期游玩",
        detail: "手动调整列排序",
        text: "↕ 排序"
      },
      {
        key: "order:done",
        id: "done",
        type: "order" as const,
        kind: "order" as const,
        category: "done" as const,
        title: "已补完",
        detail: "手动调整列排序",
        text: "↕ 排序"
      }
    ];
    // Massive 4-group batch stays within 135 chars at Tier 2
    const massiveMsg = buildCommitMessage(massiveDiffs);
    expect(Array.from(massiveMsg).length).toBeLessThanOrEqual(135);
    expect(massiveMsg).toContain("新增");
    expect(massiveMsg).toContain("更新");
    expect(massiveMsg).toContain("删除");
    expect(massiveMsg).toContain("列排序");

    // Overflowing Tier 2 (e.g. 4 groups with single-mod long child detail + 4 order categories) falls back cleanly to Tier 3
    const tier3Diffs = [
      ...massiveDiffs.slice(0, 100),
      {
        key: "child-progress:m1:dlc1",
        id: "m1",
        childId: "dlc1",
        type: "mod" as const,
        kind: "child-progress" as const,
        title: "无法成眠的伊达键 - From AI：梦境档案",
        detail: `子项「${veryLongChild}」未开 → 已补完`,
        text: "~ 子项进度"
      },
      ...massiveDiffs.slice(2403, 2503),
      ...massiveDiffs.slice(-4)
    ];
    const tier3Msg = buildCommitMessage(tier3Diffs);
    expect(tier3Msg).toBe(
      "chore(games): 新增 100 款；更新《无法成眠的伊达键 -…》（子项）；删除 100 款；调整 4 组排序"
    );
    expect(Array.from(tier3Msg).length).toBeLessThanOrEqual(135);
  });
});
