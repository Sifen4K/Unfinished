import { useMemo, type RefObject } from "react";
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
import { InfinityIcon, PlatformIcon } from "./PlatformIcon";

interface FilterToolbarProps {
  scopedGames: readonly GameItem[];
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
}

export function FilterToolbar({
  scopedGames,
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
  onClearSearch
}: FilterToolbarProps) {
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

  const playingSubDefs = useMemo(() => {
    if (statusFilter !== "playing") return null;
    const playingItems = scopedGames.filter((g) => getCategory(g) === "playing");
    const dlcCount = playingItems.filter(
      (g) => g.progress === 100 && hasPendingChild(g)
    ).length;

    const defs: { id: SubFilterId; label: string; count: number }[] = [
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
    const defs: { id: SubFilterId; label: string; count: number }[] = [
      { id: "all", label: "全部未开", count: unItems.length },
      {
        id: "priority",
        label: "仅优先",
        count: unItems.filter((g) => g.priority !== null).length
      },
      {
        id: "p1",
        label: "P1",
        count: unItems.filter((g) => g.priority === 1).length
      },
      {
        id: "p2",
        label: "P2",
        count: unItems.filter((g) => g.priority === 2).length
      },
      {
        id: "p3",
        label: "P3",
        count: unItems.filter((g) => g.priority === 3).length
      }
    ];
    return defs;
  }, [scopedGames, statusFilter]);

  const activeSubDefs = playingSubDefs ?? unstartedSubDefs;

  return (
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
              "status-pill" +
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
            <input
              ref={searchInputRef}
              className="search-input"
              type="text"
              value={search}
              placeholder="/ 搜索游戏"
              autoComplete="off"
              aria-label="搜索游戏"
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                aria-label="清空搜索"
                onClick={onClearSearch}
              >
                ×
              </button>
            )}
          </div>
        </div>
      </div>

      {activeSubDefs && (
        <div className="subfilter-strip">
          {activeSubDefs.map((sd) => (
            <button
              key={sd.id}
              type="button"
              className={
                subFilter === sd.id
                  ? "subfilter-btn is-active"
                  : "subfilter-btn"
              }
              aria-pressed={subFilter === sd.id}
              onClick={() => onSelectSubFilter(sd.id)}
            >
              {sd.label} {sd.count}
            </button>
          ))}
        </div>
      )}

      <div className="toolbar-platforms">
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
                device === d.id ? "filter-btn is-active" : "filter-btn"
              }
              aria-pressed={device === d.id}
              onClick={() => onSelectDevice(d.id)}
            >
              {d.iconKey && <PlatformIcon iconKey={d.iconKey} size={12} />}
              <span>{d.label}</span>
            </button>
          ))}
        </div>

        {device === "PC" && (
          <div
            className="store-filters"
            role="group"
            aria-label="PC 商店筛选"
          >
            {PC_STORES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={
                  pcStore === s.id ? "store-btn is-active" : "store-btn"
                }
                aria-pressed={pcStore === s.id}
                onClick={() => onSelectPcStore(s.id)}
              >
                {s.iconKey && <PlatformIcon iconKey={s.iconKey} size={11} />}
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
