import { proceeds, translate } from '../shared/player-tools';
import '../shared/player-tools.css';
import { withoutMark } from '../shared/vehicle-display-names';
import { found, searchKeys, searchQuery, type SearchKey } from './search';
import { chartCeiling } from './chart-ceiling';
import { chartRange, type Candle, type Point } from './chart-range';
import { closeItem, followItem, initialFilters, initialSearch, itemInAddress, keepList, openedByLink, openItem, replaceWithList, revealLinked, SEARCH_LENGTH, unreadableLink, type ListFilters, type SortKey, type Tab } from './item-history';
import { percentText } from './percent-text';
import { columnLabel, revealMarketDetail } from '../shared/tablet';
import { uiText } from '../shared/site-language';
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AreaSeries,
  createChart,
  CrosshairMode,
  TickMarkType,
  type AutoscaleInfo,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import { ImageOff } from 'lucide-react';
import { SiteHeader } from '../shared/SiteHeader';
import { useVehicleNames } from '../shared/vehicle-display-names';
import { marketVehicleName } from './vehicle-names';
import { skinVehicles } from './skin-vehicles';
import { nicknameMatcher } from '../shared/nicknames';

// War Thunder items on the Gaijin Market as stock quotes (GET /api/market/overview, /items, /item;
// the server samples the market every 15 minutes). Favourites, period and colours stay in this browser.
type Status = { updating: boolean; lastRun: number | null; nextRun: number | null; items: number };
type Run = { ts: number; idx: number; items: number; up: number; down: number; flat: number };
type Overview = { game: { appid: number; name: string }; status: Status; index: Run[] };
type Item = {
  id: number;
  name: string;
  hash: string;
  color: string | null;
  icon: string | null;
  firstSeen: number;
  price: number | null;
  buyPrice: number | null;
  depth: number;
  buyDepth: number;
  change24: number | null;
  change7d: number | null;
  spark: (number | null)[];
  spark7: (number | null)[];
  /** From the listing's tags: "skin", "tank", "decal"…, the nation, and the vehicle a skin is for. */
  type: string | null;
  country: string | null;
  vehicleType: string | null;
};
type Detail = {
  item: {
    feeBps?: number | null;
    id: number;
    name: string;
    hash: string;
    appid: number;
    icon: string | null;
    firstSeen: number;
  };
  ticks: number;
  candles: Candle[];
};

const nullableNumber = (value: unknown) => value === null || Number.isFinite(value);
function validQuote(item: Item) {
  return Number.isSafeInteger(item?.id) && typeof item.name === 'string' && typeof item.hash === 'string' &&
    (item.icon == null || typeof item.icon === 'string') &&
    [item.price, item.buyPrice, item.change24, item.change7d].every(nullableNumber) &&
    Number.isFinite(item.depth) && Number.isFinite(item.buyDepth) &&
    [item.spark, item.spark7].every((series) => Array.isArray(series) && series.every(nullableNumber));
}
const PAGE = 100;
/** Fewer on sale than this: one seller's asking price is the whole market (+4500 % with 3 on sale). The home page's
 *  gainers use the same limit (MIN_OFFERS in src/self-host/market.ts). */
const MIN_OFFERS = 5;
// Kinds of items, as the market tags them; vehicles of every branch are one kind.
const VEHICLES = ['tank', 'aircraft', 'helicopter', 'ship'];
const KINDS: { id: string; label: string; types: string[] }[] = [
  { id: 'vehicle', label: '载具', types: VEHICLES },
  { id: 'skin', label: '涂装', types: ['skin'] },
  { id: 'decal', label: '贴花', types: ['decal'] },
  { id: 'attachable', label: '挂件', types: ['attachable'] },
  { id: 'chest', label: '箱子', types: ['chest'] },
  { id: 'key', label: '钥匙', types: ['key'] },
  { id: 'profile_icon', label: '头像', types: ['profile_icon'] },
];
const kindOf = (it: Item) => KINDS.find((k) => k.types.includes(it.type ?? ''))?.id ?? 'other';
// The branch of a vehicle, or of the vehicle a skin or attachment is for.
const BRANCHES: [string, string][] = [
  ['tank', '陆战'],
  ['aircraft', '空战'],
  ['helicopter', '直升机'],
  ['ship', '海战'],
];
const branchOf = (it: Item) => (VEHICLES.includes(it.type ?? '') ? it.type : it.vehicleType);
const COUNTRIES: Record<string, string> = {
  usa: '美国',
  germany: '德国',
  ussr: '苏联',
  britain: '英国',
  japan: '日本',
  china: '中国',
  italy: '意大利',
  france: '法国',
  sweden: '瑞典',
  israel: '以色列',
  finland: '芬兰',
  south_africa: '南非',
};
const countBy = <T,>(list: T[], key: (item: T) => string | null) => {
  const counts = new Map<string, number>();
  for (const item of list) {
    const k = key(item);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
};
// Price chart ranges in days; 0 is the item's whole history.
const RANGES = [
  { label: '24 小时', days: 1 },
  { label: '7 天', days: 7 },
  { label: '30 天', days: 30 },
  { label: '全部', days: 0 },
];
// The charts show UTC; shift to the viewer's clock.
const SHIFT = -new Date().getTimezoneOffset() * 60;
const at = (ts: number) => (ts + SHIFT) as Time;

const stored = <T,>(key: string, fallback: T): T => {
  try {
    const value = localStorage.getItem(`wt-market-${key}`);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
};
const store = (key: string, value: unknown) => {
  try {
    localStorage.setItem(`wt-market-${key}`, JSON.stringify(value));
  } catch {
    // Private windows: kept for this visit only.
  }
};
const storedFav = () => {
  const saved = stored<number[]>('fav', []);
  return new Set<number>(Array.isArray(saved) ? saved.filter(Number.isSafeInteger) : []);
};
/** To write a price takes far longer than to find it again, and the list shows the same ones time after time. */
const writtenPrices = new Map<number, string>();
const price = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '--';
  let text = writtenPrices.get(v);
  if (text === undefined) {
    text = v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    writtenPrices.set(v, text);
  }
  return text;
};
const pct = (v: number | null | undefined) =>
  v === null || v === undefined || !isFinite(v) ? '--' : `${v > 0 ? '+' : ''}${percentText(v)}%`;
const arrow = (v: number | null | undefined) =>
  v === null || v === undefined || !isFinite(v)
    ? '--'
    : `${v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}${pct(v)}`;
const dir = (v: number | null | undefined) =>
  v === null || v === undefined || !isFinite(v) || Math.abs(v) < 1e-9
    ? 'flat'
    : v > 0
      ? 'up'
      : 'down';
const ago = (ts: number | null) => {
  if (!ts) return '从未';
  const s = Math.round(Date.now() / 1000 - ts);
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
  return `${Math.round(s / 86400)} 天前`;
};
const pad2 = (n: number) => String(n).padStart(2, '0');
const clock = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
const css = (name: string) =>
  getComputedStyle(document.querySelector('.market-page')!).getPropertyValue(name).trim();
const officialUrl = (appid: number, hash: string) =>
  `https://trade.gaijin.net/market/${appid}/${encodeURIComponent(hash)}`;
const safeColor = (color: string | null) =>
  color && /^[0-9a-f]{3,8}$/i.test(color) ? `#${color}` : undefined;

/** Items whose picture did not come: paging and searching do not ask for it again during this visit. */
const withoutPicture = new Set<number>();
/** The item's picture (shrunk by the server), underlined in its rarity colour; a plain sign if there is none. */
function Thumb({ id, color, type, big }: { id: number; color: string | null; type: string | null; big?: boolean }) {
  // The item whose picture failed: the detail keeps this box while another item is opened.
  const [failed, setFailed] = useState<number | null>(() => (withoutPicture.has(id) ? id : null));
  const missing = failed === id || withoutPicture.has(id);
  return (
    <span
      className={`market-thumb${big ? ' big' : ''}${type === 'decal' ? ' decal' : ''}${missing ? ' missing' : ''}`}
      style={{ borderColor: safeColor(color) }}
    >
      {missing ? (
        <ImageOff aria-hidden="true" strokeWidth={1.5} />
      ) : (
        <img
          key={id}
          src={`/api/market/icon?id=${id}`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => {
            withoutPicture.add(id);
            setFailed(id);
          }}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth < 2) {
              withoutPicture.add(id);
              setFailed(id);
            }
          }}
        />
      )}
    </span>
  );
}

/** A small line of prices, coloured like the change beside it. */
function Spark({ values, change }: { values: (number | null)[]; change: number | null }) {
  const points = values.flatMap((v, i) => (v === null ? [] : [[i, v] as const]));
  if (points.length < 2) return <svg className="market-spark" width="96" height="28" />;
  const n = values.length - 1;
  let min = Math.min(...points.map((p) => p[1]));
  let max = Math.max(...points.map((p) => p[1]));
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const d = points
    .map(
      ([i, v], k) =>
        `${k ? 'L' : 'M'}${((i / n) * 94 + 1).toFixed(1)} ${(26 - ((v - min) / (max - min)) * 24).toFixed(1)}`,
    )
    .join('');
  return (
    <svg
      className={`market-spark ${dir(change)}`}
      width="96"
      height="28"
      viewBox="0 0 96 28"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** An item with what the list shows of the chosen period. */
type Quote = Item & {
  change: number | null;
  changeAmount: number | null;
  keys: SearchKey[];
  units: string[];
  other: string[];
};
/** One line of the list. It is only drawn anew when something in it is another one: a hundred of them took most of the time of a typed letter. */
const Row = memo(function Row({
  item: it,
  week,
  selected,
  starred,
  onOpen,
  onStar,
}: {
  item: Quote;
  week: boolean;
  selected: boolean;
  starred: boolean;
  onOpen: (id: number) => void;
  onStar: (id: number) => void;
}) {
  const cls = dir(it.change);
  return (
    <tr className={selected ? 'selected' : ''} onClick={() => onOpen(it.id)}>
      <td>
        <button
          type="button"
          className={`market-star${starred ? ' on' : ''}`}
          aria-label={uiText(starred ? '移出自选' : '加入自选')}
          aria-pressed={starred}
          onClick={(e) => {
            e.stopPropagation();
            onStar(it.id);
          }}
        >
          {uiText(starred ? '★' : '☆')}
        </button>
      </td>
      <td className="market-name" title={withoutMark(uiText(it.name))}>
        <Thumb id={it.id} color={it.color} type={it.type} />
        <button type="button" className="market-open">{uiText(it.name)}</button>
      </td>
      <td className={cls}>
        {uiText(it.price === null ? (
          <span className="market-soldout">{uiText("售罄")}</span>
        ) : (
          price(it.price)
        ))}
      </td>
      <td>
        <span className={`market-badge ${cls}`}>{uiText(arrow(it.change))}</span>
      </td>
      <td className={cls}>
        {uiText(it.changeAmount === null
          ? '--'
          : `${it.changeAmount > 0 ? '+' : ''}${price(it.changeAmount)}`)}
      </td>
      <td>{uiText(price(it.buyPrice))}</td>
      <td>
        {it.depth < MIN_OFFERS ? (
          <span className="market-scarce" title={uiText(`在售少于 ${MIN_OFFERS} 件，标价容易大起大落`)}>{it.depth}</span>
        ) : it.depth}
      </td>
      <td>{it.buyDepth}</td>
      <td>
        <Spark values={week ? it.spark7 : it.spark} change={it.change} />
      </td>
    </tr>
  );
});

// The page's theme, as the site's switch sets it on <html>: the charts take their colours from it.
const pageTheme = () => document.documentElement.dataset.theme ?? '';
function watchTheme(change: () => void) {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('wt-theme-change', change);
  return () => {
    observer.disconnect();
    removeEventListener('wt-theme-change', change);
  };
}
const useTheme = () => useSyncExternalStore(watchTheme, pageTheme);

/** The colours a chart takes from the page, read again whenever the theme changes. */
function chartColors() {
  const line = css('--line');
  return {
    layout: { textColor: css('--muted') },
    grid: { vertLines: { color: line }, horzLines: { color: line } },
    rightPriceScale: { borderColor: line },
    timeScale: { borderColor: line },
  };
}
const areaColors = (color: string) => ({ lineColor: color, topColor: `${color}44`, bottomColor: `${color}00` });
type Drawn = { chart: IChartApi; series: ISeriesApi<'Area'> };
/** Paints a chart that is already drawn in the colours of the theme now in use; `tone` names the line's colour. */
function recolor(drawn: Drawn | null, tone: string) {
  if (!drawn) return;
  drawn.chart.applyOptions(chartColors());
  drawn.series.applyOptions(areaColors(css(tone)));
}

function chartOptions(el: HTMLElement, priceFormat: (p: number) => string) {
  const colors = chartColors();
  return {
    width: el.clientWidth,
    height: el.clientHeight,
    layout: {
      background: { color: 'transparent' },
      ...colors.layout,
      fontSize: 11,
      attributionLogo: false,
    },
    grid: colors.grid,
    // Neither the lowest price nor the first time is cut by the edge.
    rightPriceScale: { ...colors.rightPriceScale, entireTextOnly: true },
    timeScale: {
      ...colors.timeScale,
      timeVisible: true,
      secondsVisible: false,
      fixLeftEdge: false,
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
        if (typeof time !== 'number') return String(time);
        const d = new Date(time * 1000);
        if (tickMarkType === TickMarkType.Year) return String(d.getUTCFullYear());
        if (tickMarkType === TickMarkType.Month) return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
        if (tickMarkType === TickMarkType.DayOfMonth) return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
        return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
      },
    },
    crosshair: { mode: CrosshairMode.Normal },
    localization: {
      locale: 'zh-CN',
      dateFormat: 'yyyy-MM-dd',
      timeFormatter: (time: Time) => {
        if (typeof time !== 'number') return String(time);
        const d = new Date(time * 1000);
        return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
      },
      priceFormatter: priceFormat,
    },
  };
}
/** Shows the points from `first` to `last`, with room before the first and behind the last one for half a time label (the edge would cut it). */
function showBars(chart: IChartApi, el: HTMLElement, first: number, last: number) {
  const plot = Math.max(120, el.clientWidth - 62), count = Math.max(1, last - first + 1);
  chart.timeScale().setVisibleLogicalRange({ from: first - 0.5 - (count * 16) / (plot - 34), to: last + 0.5 + (count * 18) / (plot - 34) });
}
/** Keeps a chart as wide as its box and preserves the latest right-edge points across resizes; returns the clean-up. */
function follow(chart: IChartApi, el: HTMLElement, onResize?: () => void) {
  let lastWidth = el.clientWidth;
  let lastHeight = el.clientHeight;
  const observer = new ResizeObserver(() => {
    const width = el.clientWidth;
    const height = el.clientHeight;
    if (!width || !height || (width === lastWidth && height === lastHeight)) return;
    lastWidth = width;
    lastHeight = height;
    chart.applyOptions({ width, height });
    if (onResize) onResize();
    else chart.timeScale().fitContent();
  });
  observer.observe(el);
  return () => {
    observer.disconnect();
    chart.remove();
  };
}

/** The list also keeps items the last round did not find; the card says how many of them it did. */
function Sampled({ found, listed }: { found: number; listed: number }) {
  if (listed <= found) return <b>{found}</b>;
  return (
    <span
      className="market-sampled"
      title={uiText(`行情列表共 ${listed.toLocaleString('zh-CN')} 件：本轮在市场上采到 ${found.toLocaleString('zh-CN')} 件，其余 ${(listed - found).toLocaleString('zh-CN')} 件暂时没有人出售，保留上次的记录。`)}
    >
      <b>{found}</b> / {listed}
    </span>
  );
}

/** The charts are pictures: they take the colours of the page when they are drawn, so that a change of the theme draws them anew. */
const shownTheme = () => document.documentElement.dataset.theme;
const NO_RUNS: Run[] = [];
/** Whether two answers have the same rounds: most polls bring nothing new. */
const sameRuns = (a: Run[], b: Run[]) => a.length === b.length && a.at(-1)?.ts === b.at(-1)?.ts;
/** Milliseconds between two looks for a new round. */
const POLL = 60000;

const INDEX_DAYS = 18;
function IndexChart({ runs, colors }: { runs: Run[]; colors: string }) {
  const box = useRef<HTMLDivElement>(null);
  const drawn = useRef<Drawn | null>(null);
  const theme = useTheme();
  useEffect(() => {
    const el = box.current;
    if (!el || runs.length < 1) return;
    const chart = createChart(
      el,
      chartOptions(el, (p) => p.toFixed(2)),
    );
    const series = chart.addSeries(AreaSeries, {
      ...areaColors(css('--accent')),
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      pointMarkersVisible: runs.length === 1,
    });
    series.setData(runs.map((r) => ({ time: at(r.ts), value: r.idx })));
    // The last weeks from the start of a day, so that no time label stands on the left edge; older ones by dragging or zooming out.
    chart.timeScale().applyOptions({ minBarSpacing: 0.05 });
    const end = at(runs[runs.length - 1].ts) as number;
    const firstIndex = Math.max(0, runs.findIndex((r) => (at(r.ts) as number) >= Math.floor(end / 86400 - INDEX_DAYS) * 86400));
    const fit = () => showBars(chart, el, firstIndex, runs.length - 1);
    fit();
    drawn.current = { chart, series };
    const stop = follow(chart, el, fit);
    return () => {
      drawn.current = null;
      stop();
    };
  }, [runs, colors]);
  useEffect(() => recolor(drawn.current, '--accent'), [theme]);
  return <div className="market-index-chart" ref={box} />;
}

const stamp = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** The lowest sell price over the chosen range, coloured by its rise or fall since the range began. `change` is
 *  the list's own figure for the last point. */
function PriceChart({
  points,
  first,
  change: latest,
  colors,
}: {
  points: Point[];
  first: number | null;
  change?: number | null;
  colors: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drawn = useRef<Drawn | null>(null);
  const theme = useTheme();
  const validCount = points.reduce((n, p) => n + (p.price !== null ? 1 : 0), 0);
  const last = [...points].reverse().find((p) => p.price !== null) ?? null;
  const tone = first !== null && last && last.price! < first ? '--market-down' : '--market-up';
  const [hover, setHover] = useState<Point | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !points.length || validCount === 0) return;
    const chart = createChart(el, chartOptions(el, price));
    const series = chart.addSeries(AreaSeries, {
      ...areaColors(css(tone)),
      lineWidth: 2,
      priceLineVisible: false,
      // The price stands in large type above; its tag would cover the scale.
      lastValueVisible: false,
      pointMarkersVisible: validCount === 1,
    });
    const ceiling = chartCeiling(points.flatMap((p) => (p.price === null ? [] : [p.price])));
    if (ceiling !== null) {
      series.applyOptions({
        autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
          const info = original();
          if (info?.priceRange) info.priceRange.maxValue = Math.min(info.priceRange.maxValue, ceiling);
          return info;
        },
      });
    }
    series.setData(
      points.map((p) =>
        p.price === null ? { time: at(p.time) } : { time: at(p.time), value: p.price },
      ),
    );
    const byTime = new Map(points.map((p) => [p.time + SHIFT, p]));
    chart.subscribeCrosshairMove((e) =>
      setHover(e.time ? (byTime.get(e.time as number) ?? null) : null),
    );
    const fit = () => showBars(chart, el, 0, points.length - 1);
    fit();
    // The peak above the scale is named where it leaves the chart.
    const tag = document.createElement('span');
    if (ceiling !== null) {
      const peak = points.reduce((a, b) => ((b.price ?? 0) > (a.price ?? 0) ? b : a));
      tag.className = 'market-peak';
      tag.textContent = `↑ ${price(peak.price)}`;
      el.append(tag);
      const place = () => {
        const x = chart.timeScale().timeToCoordinate(at(peak.time));
        tag.hidden = x === null;
        tag.style.left = `${Math.max(4, Math.min((x ?? 0) + 7, chart.timeScale().width() - tag.offsetWidth - 4))}px`;
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(place);
      chart.timeScale().subscribeSizeChange(place);
      place();
    }
    drawn.current = { chart, series };
    const stop = follow(chart, el, fit);
    return () => {
      drawn.current = null;
      tag.remove();
      stop();
    };
  }, [points, colors, validCount]);
  useEffect(() => recolor(drawn.current, tone), [theme]);
  const shown = hover ?? last;
  const change =
    shown === last && latest != null
      ? latest
      : shown?.price != null && first
        ? ((shown.price - first) / first) * 100
        : null;
  return (
    <>
      <p className="market-legend">
        {shown && (
          <>
            {uiText(stamp(shown.time))} ·{' '}
            {uiText(shown.price === null ? (
              '售罄'
            ) : (
              <span className={dir(change)}>
                {uiText(price(shown.price))}（{uiText(arrow(change))}）
              </span>
            ))}
          </>
        )}
      </p>
      {validCount === 0 ? (
        <div className="market-price-chart market-chart-empty" role="status">
          {uiText('暂无价格走势数据')}
        </div>
      ) : (
        <div className="market-price-chart" ref={box} />
      )}
    </>
  );
}

export default function MarketPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [listings, setItems] = useState<Item[] | null>(null);
  const names = useVehicleNames();
  const skinFor = useMemo(() => skinVehicles(names.index), [names]);
  const items = useMemo(() => listings?.map((item) => {
    const vehicle = marketVehicleName(item, names);
    const name = vehicle?.name ?? item.name;
    // A camouflage is found by the names of its vehicle too (豹 2A4M for "Leopard 2A4M 'Barracuda'").
    const units = vehicle?.units ?? (item.type === 'skin' ? skinFor(item.name) : []);
    const other = vehicle?.searchNames ?? units.flatMap((id) => names.nameList(id));
    // Found by what the list shows and by the item's other names, each on its own.
    const keys: SearchKey[] = searchKeys([uiText(name), name, ...other], item.hash);
    return { ...item, name, keys, units, other };
  }) ?? null, [listings, names, skinFor]);
  const [firstRun, setFirstRun] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>(initialFilters?.tab ?? 'all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(initialFilters?.sort ?? { key: 'change', dir: -1 });
  // 涨幅榜 and 跌幅榜 open in their own order (largest change first) and keep their items when a column is sorted.
  const [rankSort, setRankSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(initialFilters?.rankSort ?? null);
  const ranked = tab === 'gainers' || tab === 'losers';
  const order = ranked ? (rankSort ?? { key: 'change' as SortKey, dir: tab === 'gainers' ? -1 : 1 }) : sort;
  const [period, setPeriod] = useState<'change24' | 'change7d'>(() =>
    (initialFilters?.period ?? stored<string>('period', 'change24')) === 'change7d' ? 'change7d' : 'change24');
  /** Whether 涨幅榜 and 跌幅榜 also hold the items of which only a few are on sale. */
  const [scarce, setScarce] = useState(() => stored<unknown>('scarce', false) === true);
  const [search, setSearch] = useState(initialSearch || (initialFilters?.search ?? ''));
  const [page, setPage] = useState(initialFilters?.page ?? 0);
  const [fav, setFav] = useState(storedFav);
  const [greenUp, setGreenUp] = useState(() => stored('green-up', false));
  const [selected, setSelected] = useState(itemInAddress);
  /** The link this page was opened with has an item the market does not have. */
  const [unknownItem, setUnknownItem] = useState(unreadableLink);
  const [range, setRange] = useState(() => {
    const days = stored('range', 7);
    return RANGES.some(r => r.days === days) ? days : 7;
  });
  const [kind, setKind] = useState(() => {
    const value = initialFilters?.kind ?? stored('kind', 'all');
    return value === 'other' || KINDS.some(k => k.id === value) ? value : 'all';
  });
  const [branch, setBranch] = useState(() => {
    const value = initialFilters?.branch ?? stored('branch', 'all');
    return BRANCHES.some(([id]) => id === value) ? value : 'all';
  });
  const [country, setCountry] = useState(() => {
    const value = initialFilters?.country ?? stored('country', 'all');
    return typeof value === 'string' && Object.hasOwn(COUNTRIES, value) ? value : 'all';
  });
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [retryDetail, setRetryDetail] = useState(0);
  const lastRun = useRef<number | null | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const failed = useRef(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    asked.current = Date.now();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
    try {
      // Reuse the initial HTML preloads. Subsequent polls must revalidate even
      // when a visitor still has a response with the former four-hour lifetime.
      const cache: RequestCache = lastRun.current === undefined && !failed.current ? 'default' : 'no-cache';
      const getOverview = async () => {
        const response = await fetch('/api/market/overview', { signal, cache });
        if (!response.ok) throw Error();
        const ov: Overview = await response.json();
        if (!ov.status || (ov.status.lastRun !== null && !Number.isFinite(ov.status.lastRun)) ||
            !Array.isArray(ov.index) || ov.index.some((run, i) =>
              !Number.isFinite(run?.ts) || !Number.isFinite(run.idx) ||
              (i > 0 && run.ts <= ov.index[i - 1].ts) ||
              ![run.items, run.up, run.down, run.flat].every(n => Number.isSafeInteger(n) && n >= 0))) throw Error();
        return ov;
      };
      const getList = async () => {
        const response = await fetch('/api/market/items', { signal, cache });
        if (!response.ok) throw Error();
        const list = await response.json();
        if (!Array.isArray(list?.items) || !list.items.every(validQuote)) throw Error();
        return list;
      };
      // Consume both preloads on the first attempt and let either failure unblock Retry.
      const [ov, firstList] = await Promise.all([getOverview(), lastRun.current === undefined ? getList() : undefined]);
      if (ov.status.lastRun !== lastRun.current) {
        const list = firstList ?? await getList();
        if (controller.signal.aborted) return;
        // Mark a poll complete only after both parts of this sample arrived.
        lastRun.current = ov.status.lastRun;
        setItems(list.items);
        setFirstRun(list.firstRun);
      }
      if (controller.signal.aborted) return;
      // The chart of the index stays as the reader has dragged it until there is a new round.
      setOverview((shown) => (shown && sameRuns(shown.index, ov.index) ? { ...ov, index: shown.index } : ov));
      setError('');
    } catch {
      if (controller.signal.aborted) return;
      controller.abort(); // Stop the other half of the failed sample before another attempt starts.
      failed.current = true;
      setError('行情数据加载失败，请稍后再试。');
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, []);
  useEffect(() => {
    void load();
    // Nobody sees the prices of a tab in the background; it catches up when it is looked at again.
    const look = () => {
      if (!document.hidden && Date.now() - asked.current >= POLL - 1000) void load();
    };
    const timer = setInterval(look, POLL);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      active.current?.abort();
      active.current = null;
    };
  }, [load]);
  // "全部" uses the finest step that still covers the item's whole history in a few hundred points.
  // A linked item may be missing. Its first-seen date also determines the history bucket.
  const current = items?.find((it) => it.id === selected) ?? null;
  const historyId = current?.id;
  const firstSeen = current?.firstSeen;
  const days = range || (firstSeen ? (Date.now() / 1000 - firstSeen) / 86400 : 30);
  const bucket = days <= 1.5 ? 900 : days <= 8 ? 3600 : days <= 31 ? 14400 : 86400;
  useEffect(() => {
    setDetailError(false);
    if (!historyId) return void setDetail(null);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    fetch(`/api/market/item?id=${historyId}&bucket=${bucket}`, { signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Detail | null) => {
        if (d?.item?.id !== historyId || !Number.isSafeInteger(d.item.appid) || typeof d.item.hash !== 'string' ||
            !Number.isSafeInteger(d.ticks) || !Array.isArray(d.candles) ||
            !d.candles.every((c, i) => Number.isFinite(c?.time) && (!i || c.time > d.candles[i - 1].time) &&
              nullableNumber(c.open) && nullableNumber(c.close))) throw Error();
        if (!controller.signal.aborted) setDetail(d);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDetail(null);
        setDetailError(true);
      });
    return () => controller.abort();
  }, [historyId, bucket, overview?.status.lastRun, retryDetail]);
  useEffect(() => followItem(setSelected), []);
  const filters: ListFilters = { tab, sort, rankSort, period, search, page, kind, branch, country };
  const shownFilters = useRef(filters);
  useLayoutEffect(() => {
    shownFilters.current = filters;
  });
  // A choice is kept at once: an older copy would win over the stored choices on a reload right after the click.
  useEffect(() => keepList(filters), [tab, sort, rankSort, period, page, kind, branch, country, selected]);
  // Not at every letter: some browsers allow only so many changes of the address in half a minute.
  useEffect(() => {
    const timer = setTimeout(() => keepList(shownFilters.current), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (selected === null) return;
    // Esc belongs to the search box, a menu or the assistant while one of them is in use.
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const at = e.target as Element;
      if (at === document.body || (at.closest('main') && !at.closest('input, select'))) closeItem();
    };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [selected]);
  useEffect(() => store('period', period), [period]);
  useEffect(() => store('scarce', scarce), [scarce]);
  useEffect(() => store('range', range), [range]);
  useEffect(() => store('green-up', greenUp), [greenUp]);
  useEffect(() => store('kind', kind), [kind]);
  useEffect(() => store('branch', branch), [branch]);
  useEffect(() => store('country', country), [country]);
  // The watchlist is one for all tabs of this browser. With an old copy of it the next star would take away those of the others.
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === 'wt-market-fav' || e.key === null) setFav(storedFav());
    };
    const returned = (e: PageTransitionEvent) => {
      if (e.persisted) setFav(storedFav());
    };
    addEventListener('storage', changed);
    addEventListener('pageshow', returned);
    return () => {
      removeEventListener('storage', changed);
      removeEventListener('pageshow', returned);
    };
  }, []);

  const toggleFav = useCallback(
    (id: number) =>
      setFav((all) => {
        const next = new Set(all);
        if (!next.delete(id)) next.add(id);
        store('fav', [...next]);
        return next;
      }),
    [],
  );
  const open = useCallback((id: number) => {
    openItem(id, shownFilters.current);
    setSelected(id);
    setUnknownItem(false);
    requestAnimationFrame(revealMarketDetail);
  }, []);

  // The same objects while the search and the filters change, so that their lines stay as they are.
  const quotes = useMemo(
    () =>
      items?.map((it): Quote => {
        const change = it[period];
        return {
          ...it,
          change,
          changeAmount:
            change === null || it.price === null ? null : it.price - it.price / (1 + change / 100),
        };
      }) ?? null,
    [items, period],
  );
  // The letters show at once, the list follows as soon as it can.
  const query = useDeferredValue(search);
  // Count saved listings before applying search and filters. Outside the watchlist, starring
  // one row leaves the list (and its sort order and counts) unchanged.
  const candidates = useMemo(
    () => tab === 'fav' ? quotes?.filter((it) => fav.has(it.id)) : quotes,
    [quotes, tab, fav],
  );
  const matching = useMemo(() => {
    const q = searchQuery(query), nickname = nicknameMatcher(query);
    return (candidates ?? []).filter(
      (it) =>
        (!q || it.keys.some((key) => found(key, q)) || (!!nickname && it.units.some((id) => nickname(id, ...it.other)))) &&
        (tab !== 'gainers' || (it.change ?? 0) > 0) &&
        (tab !== 'losers' || (it.change ?? 0) < 0) &&
        (!ranked || scarce || it.depth >= MIN_OFFERS),
    );
  }, [candidates, query, tab, ranked, scarce]);
  // Every choice says how many items the list would hold with it, the search and the other filters staying as they
  // are. The choices themselves, and the room for their counts, come from the whole list: the rows of buttons do not
  // move while typing.
  const { offered, counts, showBranches, filtered } = useMemo(() => {
    const all = items ?? [];
    const inKind = (it: Item) => kind === 'all' || kindOf(it) === kind;
    const inCountry = (it: Item) => country === 'all' || it.country === country;
    const branches = countBy(all.filter(inKind), branchOf);
    // A saved filter must stay visible and clearable even if the next sample
    // has stopped listing that entire branch or kind.
    const showBranches = kind !== 'all' && (branches.size > 1 || branch !== 'all');
    const inBranch = (it: Item) => !showBranches || branch === 'all' || branchOf(it) === branch;
    const ofCountry = matching.filter(inCountry);
    const ofKind = matching.filter((it) => inKind(it) && inBranch(it));
    return {
      offered: {
        kinds: countBy(all, kindOf),
        branches,
        countries: countBy(all.filter((it) => inKind(it) && inBranch(it)), (it) => it.country),
      },
      counts: {
        all: ofCountry.length,
        kinds: countBy(ofCountry, kindOf),
        branches: countBy(ofCountry.filter(inKind), branchOf),
        countries: countBy(ofKind, (it) => it.country),
      },
      showBranches,
      filtered: ofKind.filter(inCountry),
    };
  }, [items, matching, kind, branch, country]);
  const kinds = [
    { id: 'all', label: '全部', count: counts.all, most: items?.length },
    ...[...KINDS, { id: 'other', label: '其他', types: [] }].map((k) => ({
      id: k.id,
      label: k.label,
      count: counts.kinds.get(k.id) ?? 0,
      most: offered.kinds.get(k.id),
    })),
  ].filter((k) => k.id === 'all' || k.id === kind || offered.kinds.has(k.id));
  const lost = kinds.reduce((sum, k) => sum + String(k.most ?? k.count).length - String(k.count).length, 0);
  const rows = useMemo(() => {
    const { key, dir: way } = order;
    return [...filtered].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return (
        (typeof av === 'string'
          ? av.localeCompare(bv as string, 'zh-CN')
          : (av as number) - (bv as number)) * way
      );
    });
  }, [filtered, order.key, order.dir]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const tableStart = useRef<HTMLDivElement>(null);
  // Only explicit paging should move the viewport. Detail/back restores the prior row.
  function changePage(step: number) {
    setPage(current => current + step);
    requestAnimationFrame(() => tableStart.current?.scrollIntoView({ block: 'start', inline: 'nearest' }));
  }
  useEffect(() => {
    if (items && page >= pages) setPage(pages - 1);
  }, [items, page, pages]);
  const shown = rows.slice(
    Math.min(page, pages - 1) * PAGE,
    (Math.min(page, pages - 1) + 1) * PAGE,
  );
  useEffect(() => {
    if (!items || selected === null || current || !openedByLink()) return;
    setUnknownItem(true);
    replaceWithList(search);
  }, [items, selected, current, search]);
  const ready = !!current && detail?.item.id === selected;
  useEffect(() => {
    if (ready) revealLinked();
  }, [ready]);
  const quoted = current?.price ?? null;
  const change = range === 1 ? current?.change24 : range === 7 ? current?.change7d : null;
  const trend = useMemo(() => {
    const from = range ? Date.now() / 1000 - range * 86400 : 0;
    return chartRange(detail?.candles ?? [], from, { price: quoted, change });
  }, [detail, range, quoted, change]);

  const runs = overview?.index ?? NO_RUNS;
  const latest = runs[runs.length - 1];
  const dayBefore = latest
    ? ([...runs].reverse().find((r) => r.ts <= latest.ts - 86400) ?? runs[0])
    : undefined;
  const indexChange =
    latest && dayBefore ? ((latest.idx - dayBefore.idx) / dayBefore.idx) * 100 : null;
  const span = firstRun ? Date.now() / 1000 - firstRun : 0;
  const short = firstRun && span < (period === 'change7d' ? 7 * 86400 : 86400);
  const colors = `${greenUp ? 'green' : 'red'} ${useSyncExternalStore(watchTheme, shownTheme)}`;
  const loading = !overview && !error;
  const header = (key: SortKey, label: string) => {
    const sorted = order.key === key;
    return (
      <th
        scope="col"
        aria-sort={sorted ? (order.dir === 1 ? 'ascending' : 'descending') : undefined}
        className={sorted ? 'sorted ' + (order.dir === 1 ? 'asc' : 'desc') : ''}
        onClick={() => {
          const next = {
            key,
            dir: order.key === key ? (order.dir === 1 ? -1 : 1) : key === 'name' ? 1 : -1,
          } as const;
          if (ranked) setRankSort(next);
          else setSort(next);
          setPage(0);
        }}
      >
        <button type="button" className="market-sort"><span>{uiText(label)}</span></button>
      </th>
    );
  };

  return (
    <div className={`uid-page market-page${greenUp ? ' green-up' : ''}`}>
      <SiteHeader current="/market/" />
      <main className="uid-main market-main">
        <div className="uid-heading">
          <div>
            <p className="uid-eyebrow">GAIJIN MARKET // WAR THUNDER</p>
            <h1>{uiText("市场行情")}</h1>
            <p>{uiText("战争雷霆在 Gaijin 市场上的商品价格，像看股票一样看涨跌：市场指数、涨跌幅榜、价格走势和自选。")}</p>
          </div>
        </div>
        {uiText(error && (
          <p className="market-status" role="alert">
            {uiText(error)} <button type="button" onClick={() => void load()}>{uiText("重新加载")}</button>
          </p>
        ))}
        {unknownItem && (
          <p className="market-notice" role="status">
            <span>{uiText("没有找到链接里的商品，已打开商品列表。")}</span>
            <button type="button" aria-label={uiText("关闭")} onClick={() => setUnknownItem(false)}>×</button>
          </p>
        )}
        <section className="market-top" aria-label={uiText("市场指数")}>
          <div className="market-index" aria-busy={loading}>
            <span>{uiText("市场指数")}</span>
            <strong className={loading ? 'loading' : dir(indexChange)}>{uiText(latest ? latest.idx.toFixed(2) : loading ? '加载中…' : '--')}</strong>
            <em className={dir(indexChange)}>
              {uiText(latest && dayBefore
                ? `${latest.idx - dayBefore.idx >= 0 ? '+' : ''}${(latest.idx - dayBefore.idx).toFixed(2)}  ${arrow(indexChange)}`
                : overview ? '等待首次抓取' : '\u00a0')}
              {latest && dayBefore && <small className="market-index-period">{uiText('24 小时')}</small>}
            </em>
            {latest && (
              <p className="market-breadth">{uiText("本轮采样 ")}<Sampled found={latest.items} listed={items?.length ?? 0} />{' '}
                <span className="up">{uiText("上涨 ")}<b>{latest.up}</b>
                </span>{' '}
                <span className="down">{uiText("下跌 ")}<b>{latest.down}</b>
                </span>{' '}
                <span className="flat">{uiText("持平 ")}<b>{latest.flat}</b>
                </span>
              </p>
            )}
            <p className="market-updated">
              {uiText(!overview
                ? '\u00a0'
                : !overview.status.updating
                  ? '行情暂停更新' +
                    (overview.status.lastRun ? ` · 最后更新 ${ago(overview.status.lastRun)}` : '')
                  : `更新于 ${ago(overview.status.lastRun)}${overview.status.nextRun ? ` · 下次 ${clock(overview.status.nextRun)}` : ''}`)}
            </p>
          </div>
          <IndexChart runs={runs} colors={colors} />
        </section>
        <div className="market-layout">
          <section className="market-board" aria-label={uiText("商品行情")}>
            <div className="market-toolbar">
              <div className="market-tabs" role="group" aria-label={uiText("列表")}>
                {(
                  [
                    ['all', '全部'],
                    ['gainers', '涨幅榜'],
                    ['losers', '跌幅榜'],
                    ['fav', '自选 ★'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={tab === id}
                    onClick={() => {
                      setTab(id);
                      setRankSort(null);
                      setPage(0);
                    }}
                  >
                    {uiText(label)}
                  </button>
                ))}
              </div>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as typeof period)}
                aria-label={uiText("涨跌幅周期")}
              >
                <option value="change24">{uiText("24 小时")}</option>
                <option value="change7d">{uiText("7 天")}</option>
              </select>
              {ranked && (
                <label className="market-scarce-toggle">
                  <input
                    type="checkbox"
                    checked={scarce}
                    onChange={(e) => {
                      setScarce(e.target.checked);
                      setPage(0);
                    }}
                  />
                  {uiText(`含在售少于 ${MIN_OFFERS} 件`)}
                </label>
              )}
              <input
                type="search"
                placeholder={uiText("搜索商品…")}
                aria-label={uiText("搜索商品")}
                maxLength={SEARCH_LENGTH}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
              <button type="button" className="market-colors" onClick={() => setGreenUp((g) => !g)}>
                {uiText(greenUp ? '绿涨红跌' : '红涨绿跌')}
              </button>
            </div>
            <div className="market-filters">
              <div className="market-filter-row">
                <div className="market-kinds" role="group" aria-label={uiText("商品类型")}>
                  {kinds.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      aria-pressed={kind === k.id}
                      onClick={() => {
                        setKind(k.id);
                        setBranch('all');
                        setPage(0);
                      }}
                    >
                      {uiText(k.label)}
                      {items && <small>{k.count}</small>}
                    </button>
                  ))}
                  {/* What the counts lose in width while typing, so that the rows below stay where they are. */}
                  <i aria-hidden="true" style={{ width: `${lost}ch` }} />
                </div>
                <select
                  value={country}
                  aria-label={uiText("国家")}
                  onChange={(e) => {
                    setCountry(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">{uiText("全部国家")}</option>
                  {Object.entries(COUNTRIES)
                    .filter(([code]) => offered.countries.has(code) || code === country)
                    .map(([code, name]) => (
                      <option key={code} value={code}>
                        {uiText(name)}（{counts.countries.get(code) ?? 0}）
                      </option>
                    ))}
                </select>
              </div>
              {showBranches && (
                <div className="market-kinds" role="group" aria-label={uiText("载具类型")}>
                  {[
                    ['all', '全部'] as [string, string],
                    ...BRANCHES.filter(([id]) => id === branch || offered.branches.has(id)),
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={branch === id}
                      onClick={() => {
                        setBranch(id);
                        setPage(0);
                      }}
                    >
                      {uiText(label)}
                      {id !== 'all' && <small>{counts.branches.get(id) ?? 0}</small>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="market-columns"><input type="checkbox" />{columnLabel()}</label>
            <div className="market-table-wrap" ref={tableStart}>
              <table className="market-table">
                <thead>
                  <tr>
                    <th className="market-star-col" aria-label={uiText("自选")} />
                    {header('name', '名称')}
                    {header('price', '现价 (GJN)')}
                    {header('change', '涨跌幅')}
                    {header('changeAmount', '涨跌额')}
                    {header('buyPrice', '最高求购')}
                    {header('depth', '在售')}
                    {header('buyDepth', '求购')}
                    <th className="market-spark-col">{uiText("走势")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((it) => (
                    <Row
                      key={it.id}
                      item={it}
                      week={period === 'change7d'}
                      selected={selected === it.id}
                      starred={fav.has(it.id)}
                      onOpen={open}
                      onStar={toggleFav}
                    />
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <p className="market-status" role="status">
                  {uiText(!items
                    ? error ? '' : '正在加载行情…'
                    : !items.length
                      ? '还没有行情数据，等待第一次抓取完成。'
                      : tab === 'fav' && !candidates?.length
                        ? '自选为空，点商品前面的 ☆ 加入自选。'
                        : '没有符合条件的商品。')}
                </p>
              )}
            </div>
            {rows.length > 0 && (
              <div className="market-pager">
                {short && (
                  <span className="market-hint">{uiText("* 历史数据仅")}{' '}
                    {uiText(span < 86400
                      ? `${(span / 3600).toFixed(1)} 小时`
                      : `${(span / 86400).toFixed(1)} 天`)}{uiText("，涨跌幅暂从首次记录起算")}</span>
                )}
                <span>{uiText("共 ")}{rows.length}{uiText(" 件")}</span>
                <button type="button" disabled={page <= 0} onClick={() => changePage(-1)}>{uiText("上一页")}</button>
                <span>
                  {Math.min(page, pages - 1) + 1} / {pages}
                </span>
                <button
                  type="button"
                  disabled={page >= pages - 1}
                  onClick={() => changePage(1)}
                >{uiText("下一页")}</button>
              </div>
            )}
          </section>
          <aside className="market-detail" aria-label={uiText("商品详情")}>
            {selected && (detailError || (items && !current) || (!items && error)) ? (
              <div className="market-status" role="alert">
                <p>{uiText(items && !current ? '没有找到该商品。' : '价格走势加载失败，请稍后再试。')}</p>
                <button type="button" onClick={() => {
                  if (!current) void load();
                  setRetryDetail((n) => n + 1);
                }}>{uiText("重新加载")}</button>
                <button type="button" onClick={closeItem}>{uiText("关闭")}</button>
              </div>
            ) : !current || detail?.item.id !== selected ? (
              <p className="market-status">
                {uiText(selected ? '正在加载价格走势…' : '点击任意商品查看价格走势')}
              </p>
            ) : (
              <>
                <div className="market-detail-head">
                  <Thumb id={current.id} color={current.color} type={current.type} big />
                  <div>
                    <h2>{uiText(current.name)}</h2>
                    <a
                      href={officialUrl(detail.item.appid, detail.item.hash)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >{uiText("在官方市场打开 ↗")}</a>
                  </div>
                  <div className="market-detail-tools">
                    <button type="button" className="market-close" onClick={closeItem} aria-label={uiText("关闭")}>×</button>
                    <button
                      type="button"
                      className={`market-star big${fav.has(current.id) ? ' on' : ''}`}
                      onClick={() => toggleFav(current.id)}
                      aria-label={uiText("自选")}
                      aria-pressed={fav.has(current.id)}
                    >
                      {uiText(fav.has(current.id) ? '★' : '☆')}
                    </button>
                  </div>
                </div>
                <p className="market-detail-price">
                  <strong className={dir(current.change24)}>
                    {uiText(current.price === null ? '售罄' : price(current.price))}
                  </strong>
                  <span className={dir(current.change24)}>
                    {uiText(arrow(current.change24))} <small>{uiText("24 小时")}</small>
                  </span>
                  <span className={dir(current.change7d)}>
                    {uiText(arrow(current.change7d))} <small>{uiText("7 天")}</small>
                  </span>
                </p>
                <div className="wt-fee">
                  {detail.item.feeBps == null ? translate('此商品费率暂不可用','Fee unavailable for this item') : <>
                    <b>{translate('挂售到手','Listing net')} {price(proceeds(current.price,detail.item.feeBps))} GJN</b>
                    <b>{translate('即时卖出到手','Instant sale net')} {price(proceeds(current.buyPrice,detail.item.feeBps))} GJN</b>
                    <small>{translate('已扣手续费','Fee deducted')} {detail.item.feeBps/100}%</small>
                  </>}
                </div>
                <dl className="market-stats">
                  <div>
                    <dt>{uiText("最高求购")}</dt>
                    <dd>{uiText(price(current.buyPrice))}</dd>
                  </div>
                  <div>
                    <dt>{uiText("买卖价差")}</dt>
                    <dd>
                      {uiText(current.price !== null && current.buyPrice !== null
                        ? price(current.price - current.buyPrice)
                        : '--')}
                    </dd>
                  </div>
                  <div>
                    <dt>{uiText("在售数量")}</dt>
                    <dd>{current.depth}</dd>
                  </div>
                  <div>
                    <dt>{uiText("求购数量")}</dt>
                    <dd>{current.buyDepth}</dd>
                  </div>
                </dl>
                <div className="market-periods" role="group" aria-label={uiText("价格走势范围")}>
                  {RANGES.map((r) => (
                    <button
                      key={r.days}
                      type="button"
                      aria-pressed={range === r.days}
                      onClick={() => setRange(r.days)}
                    >
                      {uiText(r.label)}
                    </button>
                  ))}
                </div>
                <PriceChart key={`${detail.item.id}-${range}`} {...trend} change={change} colors={colors} />
                <p className="market-note">
                  {uiText(detail.ticks < 2
                    ? '数据点还很少，需要多抓取几轮才会有走势。'
                    : '最低售价走势，涨跌幅从所选范围的起点算起。')}
                </p>
              </>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
