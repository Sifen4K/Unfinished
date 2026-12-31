import { useId, useMemo, type RefObject } from "react";
import {
  DEVICE_FILTERS,
  PC_STORES,
  STATUS_FILTER_DEFS
} from "../constants/platforms";
import { getCategory, hasPendingChild } from "../domain/status";
import type {
  DeviceFilterId,
  GameItem,
  PcStoreFilterId,
  StatusFilterId,
  SubFilterId
} from "../types/game";
import {
  CloseIcon,
  InfinityIcon,
  PlatformIcon,
  ResetIcon,
  SearchIcon
} from "./PlatformIcon";

interface FilterToolbarProps {
  scopedGames: readonly GameItem[];
  totalCount: number;
  visibleCount: number;
  hasActiveFilters: boolean;
  statusFilter: StatusFilterId;
  subFilter: SubFilterId;
  device: DeviceFilterId;
  pcStore: PcStoreFilterId;
  search: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSelectStatus: (status: StatusFilterId) => void;
  onSelectSubFilter: (sub: SubFilterId) => void;
  onSelectDevice: (device: DeviceFilterId) => void;
  onSelectPcStore: (store: PcStoreFilterId) => void;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
}

export interface SpectrumCounts {
  done: number;
  playing: number;
  endless: number;
  unstarted: number;
}

export interface SpectrumSegment {
  key: "done" | "playing" | "endless";
  x: number;
  width: number;
}

export interface SpectrumLayout {
  segments: SpectrumSegment[];
  donePct: number;
  summary: string;
}

export const SPECTRUM_VIEWBOX_W = 1000;
export const SPECTRUM_GAP = 4;
export const SPECTRUM_MIN_W = 6;

export function buildSpectrumLayout(counts: SpectrumCounts): SpectrumLayout {
  const done = Math.max(0, Number.isFinite(counts.done) ? counts.done : 0);
  const playing = Math.max(
    0,
    Number.isFinite(counts.playing) ? counts.playing : 0
  );
  const endless = Math.max(
    0,
    Number.isFinite(counts.endless) ? counts.endless : 0
  );
  const unstarted = Math.max(
    0,
    Number.isFinite(counts.unstarted) ? counts.unstarted : 0
  );
  const total = done + playing + endless + unstarted;
  if (total <= 0) {
    return {
      segments: [],
      donePct: 0,
      summary: "暂无游戏记录"
    };
  }

  const buckets = (
    [
      { key: "done", count: done },
      { key: "playing", count: playing },
      { key: "endless", count: endless },
      { key: "unstarted", count: unstarted }
    ] as const
  ).filter((b) => b.count > 0);

  const gapCount = Math.max(0, buckets.length - 1);
  const usableWidth = Math.max(
    0,
    SPECTRUM_VIEWBOX_W - gapCount * SPECTRUM_GAP
  );
  const minW = Math.min(SPECTRUM_MIN_W, usableWidth / buckets.length);

  // Allocate widths proportionally while guaranteeing every non-zero bucket >= minW
  // without ever overflowing SPECTRUM_VIEWBOX_W.
  const widths = new Array<number>(buckets.length).fill(0);
  const locked = new Array<boolean>(buckets.length).fill(false);
  let remainingWidth = usableWidth;
  let remainingCount = total;

  for (let pass = 0; pass < buckets.length; pass += 1) {
    let lockedAny = false;
    for (let i = 0; i < buckets.length; i += 1) {
      if (locked[i]) continue;
      const share =
        remainingCount > 0
          ? (buckets[i]!.count / remainingCount) * remainingWidth
          : 0;
      if (share < minW) {
        widths[i] = minW;
        locked[i] = true;
        remainingWidth -= minW;
        remainingCount -= buckets[i]!.count;
        lockedAny = true;
      }
    }
    if (!lockedAny) break;
  }

  let lastUnlockedIdx = -1;
  let allocated = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    if (locked[i]) {
      allocated += widths[i]!;
    } else {
      const share =
        remainingCount > 0
          ? (buckets[i]!.count / remainingCount) * remainingWidth
          : 0;
      widths[i] = Math.max(0, share);
      allocated += widths[i]!;
      lastUnlockedIdx = i;
    }
  }

  // Absorb floating-point rounding drift cleanly so sum(widths) === usableWidth
  const drift = usableWidth - allocated;
  const absorbIdx =
    lastUnlockedIdx !== -1 ? lastUnlockedIdx : buckets.length - 1;
  if (absorbIdx >= 0) {
    widths[absorbIdx] = Math.max(0, widths[absorbIdx]! + drift);
  }

  const segments: SpectrumSegment[] = [];
  let cursor = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    const bucket = buckets[i]!;
    const width = widths[i]!;
    if (bucket.key !== "unstarted" && width > 0) {
      segments.push({ key: bucket.key, x: cursor, width });
    }
    cursor += width + SPECTRUM_GAP;
  }

  const donePct =
    done === total ? 100 : Math.min(99, Math.round((done / total) * 100));
  const summary = `已补完 ${done} (${donePct}%) · 进行中 ${playing} · 长期 ${endless} · 未开坑 ${unstarted}`;

  return { segments, donePct, summary };
}

export function FilterToolbar({
  scopedGames,
  totalCount,
  visibleCount,
  hasActiveFilters,
  statusFilter,
  subFilter,
  device,
  pcStore,
  search,
  searchInputRef,
  onSelectStatus,
  onSelectSubFilter,
  onSelectDevice,
  onSelectPcStore,
  onSearchChange,
  onClearSearch,
  onResetFilters
}: FilterToolbarProps) {
  const gradPrefix = `spec-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const counts = useMemo(() => {
    const result: Record<StatusFilterId, number> = {
      all: scopedGames.length,
      playing: 0,
      unstarted: 0,
      endless: 0,
      done: 0
    };
    for (const g of scopedGames) {
      result[getCategory(g)] += 1;
    }
    return result;
  }, [scopedGames]);

  const spectrum = useMemo(
    () =>
      buildSpectrumLayout({
        done: counts.done,
        playing: counts.playing,
        endless: counts.endless,
        unstarted: counts.unstarted
      }),
    [counts.done, counts.playing, counts.endless, counts.unstarted]
  );

  const playingSubDefs = useMemo(() => {
    if (statusFilter !== "playing") return null;
    const playingItems = scopedGames.filter((g) => getCategory(g) === "playing");
    const dlcCount = playingItems.filter(
      (g) => g.progress === 100 && hasPendingChild(g)
    ).length;

    const defs: {
      id: SubFilterId;
      label: string;
      count: number;
      toneClass?: string;
    }[] = [
      { id: "all", label: "全部进行中", count: playingItems.length },
      {
        id: "75",
        label: "75%",
        count: playingItems.filter((g) => g.progress === 75).length
      },
      {
        id: "50",
        label: "50%",
        count: playingItems.filter((g) => g.progress === 50).length
      },
      {
        id: "25",
        label: "25%",
        count: playingItems.filter((g) => g.progress === 25).length
      }
    ];
    if (dlcCount > 0 || subFilter === "dlc") {
      defs.push({ id: "dlc", label: "待补 DLC", count: dlcCount });
    }
    return defs;
  }, [scopedGames, statusFilter, subFilter]);

  const unstartedSubDefs = useMemo(() => {
    if (statusFilter !== "unstarted") return null;
    const unItems = scopedGames.filter((g) => getCategory(g) === "unstarted");
    const defs: {
      id: SubFilterId;
      label: string;
      count: number;
      toneClass?: string;
    }[] = [
      { id: "all", label: "全部未开", count: unItems.length },
      {
        id: "priority",
        label: "仅优先",
        count: unItems.filter((g) => g.priority !== null).length
      },
      {
        id: "p1",
        label: "P1",
        count: unItems.filter((g) => g.priority === 1).length,
        toneClass: "is-p1"
      },
      {
        id: "p2",
        label: "P2",
        count: unItems.filter((g) => g.priority === 2).length,
        toneClass: "is-p2"
      },
      {
        id: "p3",
        label: "P3",
        count: unItems.filter((g) => g.priority === 3).length,
        toneClass: "is-p3"
      }
    ];
    return defs;
  }, [scopedGames, statusFilter]);

  const activeSubDefs = playingSubDefs ?? unstartedSubDefs;
  const spectrumSummary =
    counts.all === 0 && totalCount > 0
      ? "当前筛选范围内暂无游戏"
      : spectrum.summary;

  return (
    <>
      <div
        className="deck-spectrum"
        role="img"
        aria-label={spectrumSummary}
        title={spectrumSummary}
      >
        <svg
          className="deck-spectrum-svg"
          viewBox={`0 0 ${SPECTRUM_VIEWBOX_W} 3`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={`${gradPrefix}-done`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" className="spectrum-stop-done-a" />
              <stop offset="100%" className="spectrum-stop-done-b" />
            </linearGradient>
            <linearGradient
              id={`${gradPrefix}-playing`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" className="spectrum-stop-playing-a" />
              <stop offset="100%" className="spectrum-stop-playing-b" />
            </linearGradient>
            <linearGradient
              id={`${gradPrefix}-endless`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" className="spectrum-stop-endless-a" />
              <stop offset="100%" className="spectrum-stop-endless-b" />
            </linearGradient>
          </defs>
          {spectrum.segments.map((seg) => (
            <rect
              key={seg.key}
              x={seg.x}
              y={0}
              width={seg.width}
              height={3}
              fill={`url(#${gradPrefix}-${seg.key})`}
            />
          ))}
        </svg>
      </div>

      <section className="toolbar" aria-label="筛选与搜索">
        <div className="toolbar-primary">
          <div
            className="status-filters"
            role="group"
            aria-label="按进度筛选"
          >
            {STATUS_FILTER_DEFS.map((d) => {
              const active = statusFilter === d.id;
              const cls =
                `status-pill is-status-${d.id}` +
                (d.infinity ? " is-endless" : "") +
                (active ? " is-active" : "");

              return (
                <button
                  key={d.id}
                  type="button"
                  className={cls}
                  aria-pressed={active}
                  onClick={() => onSelectStatus(d.id)}
                >
                  {d.infinity && (
                    <span className="endless-mark">
                      <InfinityIcon size={13} />
                    </span>
                  )}
                  {d.dotClass && (
                    <span className={`status-pill-dot ${d.dotClass}`} />
                  )}
                  <span>{d.label}</span>
                  <span className="pill-count">{counts[d.id]}</span>
                </button>
              );
            })}
          </div>

          <div className="toolbar-right">
            <div className="search-wrap">
              <span className="search-icon" aria-hidden="true">
                <SearchIcon size={13} />
              </span>
              <input
                ref={searchInputRef}
                className="search-input"
                type="text"
                value={search}
                placeholder="搜索游戏..."
                autoComplete="off"
                aria-label="搜索游戏"
                onChange={(e) => onSearchChange(e.target.value)}
              />
              {search ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={onClearSearch}
                >
                  <CloseIcon size={10} />
                </button>
              ) : (
                <kbd className="search-kbd" aria-hidden="true">
                  /
                </kbd>
              )}
            </div>
          </div>
        </div>

        {activeSubDefs && (
          <div
            className={`subfilter-strip is-tone-${statusFilter}`}
            role="group"
            aria-label="二级筛选"
          >
            <span className="toolbar-row-label" aria-hidden="true">
              细分
            </span>
            <div className="subfilter-items">
              {activeSubDefs.map((sd) => (
                <button
                  key={sd.id}
                  type="button"
                  className={
                    "subfilter-btn" +
                    (sd.toneClass ? ` ${sd.toneClass}` : "") +
                    (subFilter === sd.id ? " is-active" : "")
                  }
                  aria-pressed={subFilter === sd.id}
                  onClick={() => onSelectSubFilter(sd.id)}
                >
                  {sd.toneClass && (
                    <span
                      className={`subfilter-dot ${sd.toneClass}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{sd.label}</span>
                  <span className="subfilter-count">{sd.count}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="toolbar-platforms">
          <div className="toolbar-platforms-left">
            <span className="toolbar-row-label" aria-hidden="true">
              平台
            </span>
            <div
              className="platform-filters"
              role="group"
              aria-label="按平台筛选"
            >
              {DEVICE_FILTERS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={
                    "filter-btn" +
                    (d.iconKey ? ` is-${d.iconKey}` : " is-plat-all") +
                    (device === d.id ? " is-active" : "")
                  }
                  aria-pressed={device === d.id}
                  onClick={() => onSelectDevice(d.id)}
                >
                  {d.iconKey && <PlatformIcon iconKey={d.iconKey} size={13} />}
                  <span>{d.label}</span>
                </button>
              ))}
            </div>
          </div>

          {(hasActiveFilters || counts.all > 0) && (
            <div className="toolbar-summary">
              {hasActiveFilters ? (
                <>
                  <span className="toolbar-summary-stat">
                    <span>筛选</span>
                    <strong className="toolbar-summary-num">
                      {visibleCount}
                    </strong>
                    <span className="toolbar-summary-sep">/</span>
                    <span>{totalCount}</span>
                  </span>
                  <button
                    type="button"
                    className="reset-filter-btn"
                    onClick={onResetFilters}
                  >
                    <ResetIcon size={11} />
                    <span>重置</span>
                  </button>
                </>
              ) : (
                <span
                  className="toolbar-completion"
                  title={spectrumSummary}
                >
                  <span
                    className="toolbar-completion-dot"
                    aria-hidden="true"
                  />
                  <span>已补完</span>
                  <span className="toolbar-completion-ratio">
                    {counts.done}/{counts.all}
                  </span>
                  <span className="toolbar-completion-pct">
                    {spectrum.donePct}%
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        {device === "PC" && (
          <div
            className="store-strip"
            role="group"
            aria-label="PC 商店筛选"
          >
            <span className="toolbar-row-label" aria-hidden="true">
              商店
            </span>
            <div className="store-filters">
              {PC_STORES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={
                    "store-btn" +
                    (s.iconKey ? ` is-${s.iconKey}` : " is-store-all") +
                    (pcStore === s.id ? " is-active" : "")
                  }
                  aria-pressed={pcStore === s.id}
                  onClick={() => onSelectPcStore(s.id)}
                >
                  {s.iconKey && <PlatformIcon iconKey={s.iconKey} size={11} />}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
