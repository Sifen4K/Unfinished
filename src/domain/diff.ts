import type { DiffItem, GameItem, SubItem } from "../types/game";
import { formatProgressLabel } from "./status";

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areChildrenEqual(a: readonly SubItem[], b: readonly SubItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ca = a[i];
    const cb = b[i];
    if (!ca || !cb) return false;
    if (ca.id !== cb.id || ca.title !== cb.title || ca.progress !== cb.progress) {
      return false;
    }
  }
  return true;
}

export function areGamesEqual(a: GameItem, b: GameItem): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    (a.cover ?? null) === (b.cover ?? null) &&
    a.progress === b.progress &&
    a.priority === b.priority &&
    a.note === b.note &&
    areStringArraysEqual(a.platforms, b.platforms) &&
    areChildrenEqual(a.children, b.children)
  );
}

export function computeDiffs(
  committedGames: readonly GameItem[],
  currentGames: readonly GameItem[]
): DiffItem[] {
  const committedMap = new Map(committedGames.map((g) => [g.id, g]));
  const currentMap = new Map(currentGames.map((g) => [g.id, g]));
  const diffs: DiffItem[] = [];

  for (const g of currentGames) {
    const prev = committedMap.get(g.id);
    if (!prev) {
      diffs.push({
        id: g.id,
        type: "add",
        text: `+ 新增《${g.title}》(${g.platforms.join(" / ")} · ${formatProgressLabel(g.progress)})`
      });
    } else if (!areGamesEqual(prev, g)) {
      const notes: string[] = [];
      if (prev.title !== g.title) notes.push(`改名→${g.title}`);
      if (prev.progress !== g.progress) {
        notes.push(
          `进度 ${formatProgressLabel(prev.progress)}→${formatProgressLabel(g.progress)}`
        );
      }
      if (prev.priority !== g.priority) {
        notes.push(
          `优先级 ${prev.priority ? `P${prev.priority}` : "无"}→${g.priority ? `P${g.priority}` : "无"}`
        );
      }
      if (!areStringArraysEqual(prev.platforms, g.platforms)) {
        notes.push(`平台→${g.platforms.join(" / ")}`);
      }
      if (!areChildrenEqual(prev.children, g.children)) {
        notes.push("子项更新");
      }
      if (prev.note !== g.note) {
        notes.push("备注更新");
      }
      if ((prev.cover ?? null) !== (g.cover ?? null)) {
        notes.push("封面更新");
      }

      diffs.push({
        id: g.id,
        type: "mod",
        text: `~ ${g.title}：${notes.join("，")}`
      });
    }
  }

  for (const prev of committedGames) {
    if (!currentMap.has(prev.id)) {
      diffs.push({
        id: prev.id,
        type: "del",
        text: `× 删除《${prev.title}》`
      });
    }
  }

  return diffs;
}

export function revertSingleDiff(
  committedGames: readonly GameItem[],
  currentGames: readonly GameItem[],
  diff: DiffItem
): GameItem[] {
  const next = structuredClone([...currentGames]);
  const committedIdx = committedGames.findIndex((g) => g.id === diff.id);

  if (diff.type === "add") {
    return next.filter((g) => g.id !== diff.id);
  }

  if (diff.type === "del" && committedIdx !== -1) {
    const committed = committedGames[committedIdx];
    if (!committed) return next;
    if (!next.some((g) => g.id === committed.id)) {
      const insertAt = Math.min(committedIdx, next.length);
      next.splice(insertAt, 0, structuredClone(committed));
    }
    return next;
  }

  if (diff.type === "mod" && committedIdx !== -1) {
    const committed = committedGames[committedIdx];
    const currentIdx = next.findIndex((g) => g.id === diff.id);
    if (committed && currentIdx !== -1) {
      next[currentIdx] = structuredClone(committed);
    }
  }

  return next;
}

export function buildCommitMessage(diffs: readonly DiffItem[]): string {
  let added = 0;
  let modified = 0;
  let deleted = 0;

  for (const d of diffs) {
    if (d.type === "add") added += 1;
    else if (d.type === "mod") modified += 1;
    else if (d.type === "del") deleted += 1;
  }

  const parts: string[] = [];
  if (added > 0) parts.push(`新增 ${added}`);
  if (modified > 0) parts.push(`更新 ${modified}`);
  if (deleted > 0) parts.push(`删除 ${deleted}`);

  return parts.length > 0
    ? `chore(games): ${parts.join("，")}`
    : "chore(games): 更新游戏记录";
}
