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
import { buildDisplayColumns } from "../src/components/MasonryBoard";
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
      "chore(games): 新增 1，更新 1，删除 1"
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
    expect(buildCommitMessage(diffs)).toBe("chore(games): 更新 1，调整排序");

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
});
