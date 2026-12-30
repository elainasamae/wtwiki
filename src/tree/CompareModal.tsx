import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { vehicleMatcher } from '../shared/nicknames';
import { chineseSite, localizedSiteHref, uiText } from '../shared/site-language';
import { battleRatingLabel } from './battleRatings';
import { loadCountries, loadNames, readJson } from './data';
import { readVehicleDetail } from './detailData';
import { Cost, PurchasePrice } from './storePrices';
import type { Mode, Vehicle, VehicleType } from './types';

type CompareMode = 'ab' | 'rb' | 'sb';

interface DirectoryEntry {
  id: string;
  country: string;
  type: VehicleType;
  zh: string;
  en: string;
  nationZh: string;
  nationEn: string;
  rank: string;
  rb: string | null;
}

interface CompareFacts {
  nationRank: string;
  br: string;
  weapon: string;
  pen10: string;
  pen500: string;
  pen1000: string;
  hull: string;
  turret: string;
  forwardSpeed: string;
  reverseSpeed: string;
  reload: string;
  research: ReactNode;
  purchase: ReactNode;
}

interface Props {
  vehicle: Vehicle;
  firstLabel: string;
  country: string;
  type: VehicleType;
  initialMode: Mode;
  onClose: () => void;
}

const COMPARE_MODES: { code: CompareMode; label: string }[] = [
  { code: 'ab', label: '街机' },
  { code: 'rb', label: '历史' },
  { code: 'sb', label: '全真' },
];

let directoryPromise: Promise<DirectoryEntry[]> | null = null;

function loadDirectory(): Promise<DirectoryEntry[]> {
  if (!directoryPromise) {
    directoryPromise = Promise.all([loadCountries(), loadNames()])
      .then(async ([index, names]) => {
        const lists = await Promise.all(
          index.countries.flatMap((nation) =>
            (Object.keys(nation.types ?? { ground: 1 }) as VehicleType[]).map(async (vType) => {
              const tree = await readJson<{ vehicles: Vehicle[] }>(`${nation.code}-${vType}.json`);
              return tree.vehicles.map(
                (v): DirectoryEntry => ({
                  id: v.unit_id,
                  country: nation.code,
                  type: vType,
                  zh: names.vehicles[v.unit_id] || v.vehicle,
                  en: names.english?.[v.unit_id] || v.vehicle,
                  nationZh: nation.name,
                  nationEn: nation.name_en || nation.name,
                  rank: v.rank,
                  rb: v.battle_rating_rb,
                }),
              );
            }),
          ),
        );
        return lists.flat();
      })
      .catch((error) => {
        directoryPromise = null;
        throw error;
      });
  }
  return directoryPromise;
}

const entryLabel = (entry: DirectoryEntry) => (chineseSite ? entry.zh : entry.en);
const entryNation = (entry: DirectoryEntry) => (chineseSite ? entry.nationZh : entry.nationEn);

function vehicleHref(entry: DirectoryEntry, mode: CompareMode) {
  const params = new URLSearchParams({
    vehicle: entry.id,
    country: entry.country,
    type: entry.type,
    mode,
  });
  return localizedSiteHref(`/tree/?${params.toString()}`);
}

function formatVal(value: unknown, suffix = '') {
  if (value == null || value === '') return '—';
  return (typeof value === 'number' ? value.toLocaleString('en-US') : String(value)) + suffix;
}

async function loadFacts(entry: DirectoryEntry, mode: CompareMode): Promise<CompareFacts> {
  const tree = await readJson<{ vehicles: Vehicle[] }>(`${entry.country}-${entry.type}.json`);
  const item = tree.vehicles.find((v) => v.unit_id === entry.id);
  if (!item) throw new Error('Missing vehicle');
  const readTab = (name: string) =>
    readVehicleDetail(readJson, name, entry.id, `vehicle-${name}.json`).catch(() => null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [specs, ammo]: any[] = await Promise.all([
    readTab('specifications'),
    entry.type === 'ground' ? readTab('ammunition') : Promise.resolve(null),
  ]);

  const formatSpeed = (raw: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const obj = raw as any;
    const byMode = obj?.[mode] ?? obj?.rb ?? obj;
    const maximum = byMode?.maximum ?? byMode;
    return typeof maximum === 'object' ? '—' : formatVal(maximum, ' km/h');
  };

  const formatPen = (distance: number) => {
    let best = 0;
    let round = '';
    for (const r of ammo?.ammunition || []) {
      if (r.weapon_index > 0) continue;
      for (const profile of r.penetration_profiles || []) {
        const mm = profile.penetration_mm?.find(
          (row: { distance_m: number }) => row.distance_m === distance,
        )?.by_angle?.['0'];
        if (typeof mm === 'number' && mm > best) {
          best = mm;
          round = chineseSite ? r.name_zh || r.name : r.name;
        }
      }
    }
    return best ? `${best} mm · ${round}` : '—';
  };

  const reload = specs?.reload;
  const research: ReactNode =
    item.premium_kind === 'squadron' && item.squadron_research_rp
      ? (
        <span className="compare-cost-cell">
          <Cost kind="rp" value={item.squadron_research_rp} />
          <small>{uiText('联队')}</small>
        </span>
      )
      : item.research_rp == null
        ? '—'
        : item.research_rp === 0
          ? uiText(item.tree_section === 'premium' ? '无需研发' : '免费')
          : <Cost kind="rp" value={item.research_rp} />;

  return {
    nationRank: `${entryNation(entry)} · ${entry.rank}`,
    br: battleRatingLabel(item, mode),
    weapon: formatVal(
      (chineseSite ? specs?.main_gun?.name_zh : null) ?? specs?.main_gun?.name ?? ammo?.weapon,
    ),
    pen10: formatPen(10),
    pen500: formatPen(500),
    pen1000: formatPen(1000),
    hull: formatVal(specs?.protection?.hull, ' mm'),
    turret: formatVal(specs?.protection?.turret, ' mm'),
    forwardSpeed: formatSpeed(specs?.forward_speed ?? specs?.maximum_speed),
    reverseSpeed: formatSpeed(specs?.reverse_speed),
    reload: reload ? `${formatVal(reload.basic)} / ${formatVal(reload.aces, ' s')}` : '—',
    research,
    purchase: <PurchasePrice vehicle={item} />,
  };
}

export default function CompareModal({ vehicle, firstLabel, country, type, initialMode, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<CompareMode>(
    initialMode === 'trb' ? 'rb' : initialMode === 'tsb' ? 'sb' : initialMode,
  );
  const [directory, setDirectory] = useState<DirectoryEntry[] | null>(null);
  const [dirError, setDirError] = useState(false);
  const [second, setSecond] = useState<DirectoryEntry | null>(null);
  const [query, setQuery] = useState('');
  const [openList, setOpenList] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [limit, setLimit] = useState(35);
  const [facts, setFacts] = useState<[CompareFacts | null, CompareFacts | null]>([null, null]);
  const [loadingFacts, setLoadingFacts] = useState(true);
  const [partialError, setPartialError] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    inputRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    loadDirectory()
      .then((entries) => {
        if (alive) setDirectory(entries);
      })
      .catch(() => {
        if (alive) setDirError(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const first = useMemo<DirectoryEntry>(
    () =>
      directory?.find((item) => item.id === vehicle.unit_id) ?? {
        id: vehicle.unit_id,
        country,
        type,
        zh: firstLabel,
        en: firstLabel,
        nationZh: country,
        nationEn: country,
        rank: vehicle.rank,
        rb: vehicle.battle_rating_rb,
      },
    [directory, vehicle, firstLabel, country, type],
  );

  const hits = useMemo(() => {
    const q = query.trim();
    if (!q || !directory) return [];
    const match = vehicleMatcher(q);
    const lower = q.toLowerCase();
    const score = (v: DirectoryEntry) =>
      [v.zh, v.en, v.id].some((name) => name.toLowerCase() === lower)
        ? 0
        : entryLabel(v).toLowerCase().startsWith(lower)
          ? 1
          : 2;
    return directory
      .filter((v) => v.id !== vehicle.unit_id && match(v.id, v.zh, v.en))
      .sort((a, b) => score(a) - score(b) || entryLabel(a).localeCompare(entryLabel(b)));
  }, [directory, query, vehicle.unit_id]);

  useEffect(() => {
    setActiveIndex(-1);
    setLimit(35);
  }, [query]);

  useEffect(() => {
    let alive = true;
    setLoadingFacts(true);
    setPartialError(false);
    const tasks: Promise<CompareFacts | null>[] = [
      loadFacts(first, mode).catch(() => null),
      second ? loadFacts(second, mode).catch(() => null) : Promise.resolve(null),
    ];
    void Promise.all(tasks).then(([a, b]) => {
      if (!alive) return;
      setFacts([a, b]);
      setPartialError(!a || (Boolean(second) && !b));
      setLoadingFacts(false);
    });
    return () => {
      alive = false;
    };
  }, [first, second, mode]);

  const rows: { key: keyof CompareFacts; label: string; weapon?: boolean }[] = [
    { key: 'nationRank', label: '国家 · 等级' },
    { key: 'br', label: '权重' },
    { key: 'weapon', label: '主武器', weapon: true },
    { key: 'pen10', label: '穿深 · 10 m' },
    { key: 'pen500', label: '穿深 · 500 m' },
    { key: 'pen1000', label: '穿深 · 1 km' },
    { key: 'hull', label: '车体装甲' },
    { key: 'turret', label: '炮塔装甲' },
    { key: 'forwardSpeed', label: '前进极速' },
    { key: 'reverseSpeed', label: '倒车极速' },
    { key: 'reload', label: '装填 · 基础 / 王牌' },
    { key: 'research', label: '研发点' },
    { key: 'purchase', label: '购买费用' },
  ];

  const selectSecond = (entry: DirectoryEntry) => {
    setSecond(entry);
    setQuery('');
    setOpenList(false);
    setActiveIndex(-1);
  };

  return (
    <dialog
      ref={dialogRef}
      className="vf-dialog compare-dialog"
      aria-label={uiText('载具对比')}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="vf-top compare-header">
        <h2>{uiText('载具对比')}</h2>
        <div className="mode-tabs compare-mode-tabs" role="group" aria-label={uiText('战斗模式')}>
          {COMPARE_MODES.map((item) => (
            <button
              key={item.code}
              type="button"
              className={mode === item.code ? 'active' : ''}
              aria-pressed={mode === item.code}
              onClick={() => setMode(item.code)}
            >
              {uiText(item.label)} <small>{item.code.toUpperCase()}</small>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="compare-close"
          aria-label={uiText('关闭')}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </div>

      <div
        ref={pickerRef}
        className="vf-picker"
        onBlur={(event) => {
          if (!pickerRef.current?.contains(event.relatedTarget as Node | null)) {
            setOpenList(false);
          }
        }}
      >
        <span className="vf-magnifier" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          autoComplete="off"
          placeholder={uiText('搜索另一辆载具')}
          aria-label={uiText('搜索另一辆载具')}
          value={query}
          onFocus={() => {
            if (query.trim()) setOpenList(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpenList(Boolean(event.target.value.trim()));
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape' && openList) {
              event.preventDefault();
              event.stopPropagation();
              setOpenList(false);
              return;
            }
            if (!openList || !hits.length) return;
            const visibleCount = Math.min(limit, hits.length);
            if (event.key === 'Enter') {
              event.preventDefault();
              selectSecond(hits[Math.max(activeIndex, 0)]);
              return;
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const next = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + visibleCount) % visibleCount;
              setActiveIndex(next);
              const row = listRef.current?.querySelectorAll<HTMLButtonElement>('button')[next];
              row?.scrollIntoView({ block: 'nearest' });
            }
          }}
        />
        {openList && query.trim() && (
          <div
            ref={listRef}
            className="vf-list"
            onScroll={(event) => {
              const el = event.currentTarget;
              if (el.scrollTop + el.clientHeight >= el.scrollHeight - 64 && limit < hits.length) {
                setLimit((prev) => prev + 35);
              }
            }}
          >
            <div className="vf-status" role="status">
              {dirError
                ? uiText('载具目录暂时不可用，请重试')
                : !directory
                  ? uiText('正在查找…')
                  : hits.length
                    ? uiText(`找到 ${hits.length} 个结果`)
                    : uiText('没有匹配的载具')}
            </div>
            {hits.slice(0, limit).map((entry, idx) => (
              <button
                key={entry.id}
                type="button"
                className={idx === activeIndex ? 'is-active' : undefined}
                onClick={() => selectSecond(entry)}
              >
                <strong>{entryLabel(entry)}</strong>
                <small>
                  {[entryNation(entry), entry.rank, entry.rb ? `RB ${entry.rb}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="vf-table compare-table">
        <span>{uiText('载具')}</span>
        <a href={vehicleHref(first, mode)}>{entryLabel(first)}</a>
        {second ? (
          <a href={vehicleHref(second, mode)}>{entryLabel(second)}</a>
        ) : (
          <span>{uiText('请选择第二辆')}</span>
        )}
        {rows.map((row) => (
          <Fragment key={row.key}>
            <span className="compare-label">{uiText(row.label)}</span>
            <b className={row.weapon ? 'compare-weapon' : undefined}>
              {facts[0]?.[row.key] ?? '—'}
            </b>
            <b className={row.weapon ? 'compare-weapon' : undefined}>
              {facts[1]?.[row.key] ?? '—'}
            </b>
          </Fragment>
        ))}
      </div>

      <p className="vf-note">
        {dirError
          ? uiText('载具目录暂时不可用，请重试')
          : loadingFacts
            ? uiText('正在读取资料…')
            : partialError
              ? uiText('部分资料加载失败，请重新选择。')
              : uiText('穿深取主炮在 0° 时各距离的最高值。装甲按正面 / 侧面 / 背面列出。— 表示无数据或不适用。')}
      </p>
    </dialog>
  );
}
