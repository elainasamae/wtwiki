import { translate, rateMode, modeName, difficulties, validDifficulty } from '../shared/player-tools';
import '../shared/player-tools.css';
import { validDay } from '../shared/local-time';
import { PREMIUM_MIN_GAMES, premiumRating, rankingFeed } from '../shared/premium-ranking';
import { siteLanguage, siteLanguageTag, uiText } from '../shared/site-language';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SiteHeader } from '../shared/SiteHeader';
import { useVehicleNames } from '../shared/vehicle-display-names';
import { replayCountries } from '../replays/countries';

// Win rates in ground and air realistic battles per calendar month, CET (GET
// /api/stats/nation-winrates?[mode=air&]month=, battles sampled from the official replay archive by the
// server): each nation by room BR, and the same premium vehicle ranking as the home page.
type Nation = { nation: string; wins: number; games: number; winRate: number | null };
type Bracket = { id: string; label: string; battles: number; nations: Nation[] };
type Tank = {
  id: string;
  name: string;
  nation: string | null;
  br: number | null;
  image: string | null;
  wins: number;
  games: number;
  winRate: number | null;
};
type Data = {
  mode?: string;
  updated_at: string | null;
  month: string;
  months: string[];
  from: string;
  to: string;
  brackets: Bracket[];
  heatmap?: {
    ratings: (Pick<Bracket, 'battles' | 'nations'> & { br: number })[];
    ranges: (Pick<Bracket, 'battles' | 'nations'> & { min: number; max: number })[];
  };
  premiums?: { vehicles: Tank[]; pending?: Tank[] };
};
function validMonth(value: string | null): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function validStats(d: Data) {
  const validRate = ({ games, wins, winRate }: Pick<Nation, 'games' | 'wins' | 'winRate'>) =>
    Number.isFinite(games) && Number.isFinite(wins) && wins >= 0 && games >= wins &&
    (winRate == null ? games === 0 : Number.isFinite(winRate) && winRate >= 0 && winRate <= 1);
  const row = (b: Pick<Bracket, 'battles' | 'nations'>) => Number.isFinite(b?.battles) &&
    Array.isArray(b.nations) && b.nations.every(n => typeof n?.nation === 'string' && validRate(n));
  const tanks = (list: Tank[]) => Array.isArray(list) && list.every(t => typeof t?.id === 'string' &&
    typeof t.name === 'string' && (t.br === null || Number.isFinite(t.br)) && validRate(t));
  return validMonth(d?.month) && Array.isArray(d.months) && d.months.every(validMonth) &&
    validDay(d.from) && validDay(d.to) && d.from <= d.to &&
    Array.isArray(d.brackets) && d.brackets.every(row) && d.brackets.some(b => b.id === 'all') &&
    (!d.heatmap || (Array.isArray(d.heatmap.ratings) && Array.isArray(d.heatmap.ranges) &&
      d.heatmap.ratings.every(r => row(r) && Number.isFinite(r.br)) &&
      d.heatmap.ranges.every(r => row(r) && Number.isFinite(r.min) && Number.isFinite(r.max)))) &&
    (!d.premiums || (tanks(d.premiums.vehicles) && tanks(d.premiums.pending ?? [])));
}

type View = 'nations' | 'tanks' | 'air';
const views: [View, string][] = [
  ['nations', '陆战系别'],
  ['tanks', '金币车辆 11.7+'],
  ['air', '空战系别'],
];

/** Fewer player-games than this: shown, but too few to compare. */
const FEW_GAMES = 300;
/** Each half spans 50 percentage points, so the full track covers 0–100 %. */
const SPAN = 0.5;
const pad2 = (n: number) => String(n).padStart(2, '0');
const percent = (rate: number) => uiText(`${(rate * 100).toFixed(1)}%`);
const monthLabel = (month: string) => month;
const dateRange = ({ from, to }: Data) => (from === to ? from : `${from} – ${to}`);
const formatDateTime = (value: string) => {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return value;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
const count = (n: number) => n.toLocaleString(siteLanguageTag);

/** A bar centred on 50 %, growing right above it and left below. */
function RateBar({ rate }: { rate: number }) {
  const offset = Math.max(-1, Math.min(1, (rate - 0.5) / SPAN));
  return (
    <span className="winrate-bar" aria-hidden="true">
      <i
        className={rate >= 0.5 ? 'is-up' : 'is-down'}
        style={offset >= 0 ? { left: '50%', width: `${offset * 50}%` } : { right: '50%', width: `${-offset * 50}%` }}
      />
    </span>
  );
}

const wrHeatCopy = {
  zh: ["系别胜率热力图", "系别", "全部汇总", "胜率", "胜场 / 样本人次", "无样本", "少于 300 人次", "各档含起点，不含终点。", "上一档", "下一档", "对局权重"],
  "zh-TW": ["系別勝率熱力圖", "系別", "全部彙總", "勝率", "勝場 / 樣本人次", "無樣本", "少於 300 人次", "各區間含下限，不含上限。", "上一檔", "下一檔", "對戰權重"],
  en: ["Win rate by nation and BR", "Nation", "Overall", "Win rate", "Wins / entries", "No sample", "Under 300 entries", "Each range includes its lower limit, not its upper limit.", "Previous range", "Next range", "Battle rating"],
  de: ["Siegesquoten nach Nation und BR", "Nation", "Gesamt", "Siegesquote", "Siege / Einsätze", "Keine Daten", "Unter 300 Einsätze", "Die Untergrenze zählt mit, die Obergrenze nicht.", "Vorheriger Bereich", "Nächster Bereich", "Kampfeinstufung"],
  fr: ["Taux de victoire par nation et BR", "Nation", "Total", "Victoires (%)", "Victoires / participations", "Aucune donnée", "Moins de 300 participations", "La borne inférieure est incluse, la borne supérieure exclue.", "Tranche précédente", "Tranche suivante", "Cote de bataille"],
  ru: ["Процент побед по странам и БР", "Страна", "Итого", "Процент побед", "Победы / участия", "Нет данных", "Менее 300 участий", "Нижняя граница включена, верхняя — нет.", "Предыдущий диапазон", "Следующий диапазон", "Боевой рейтинг"],
  es: ["Victorias por nación y BR", "Nación", "Total", "Tasa de victorias", "Victorias / participaciones", "Sin datos", "Menos de 300 participaciones", "Se incluye el límite inferior y se excluye el superior.", "Rango anterior", "Rango siguiente", "Índice de batalla"],
  pt: ["Vitórias por nação e BR", "Nação", "Total", "Taxa de vitórias", "Vitórias / participações", "Sem dados", "Menos de 300 participações", "O limite inferior está incluído e o superior não.", "Faixa anterior", "Faixa seguinte", "Índice de batalha"],
  pl: ["Odsetek zwycięstw według nacji i BR", "Nacja", "Razem", "Odsetek zwycięstw", "Zwycięstwa / udziały", "Brak danych", "Poniżej 300 udziałów", "Dolna granica jest wliczana, górna nie.", "Poprzedni zakres", "Następny zakres", "Klasyfikacja bitewna"],
  ja: ["国・BR 別勝率ヒートマップ", "国", "総合", "勝率", "勝利数 / 延べ参加数", "データなし", "延べ 300 人未満", "各区間は下限を含み、上限を含みません。", "前の区間", "次の区間", "バトルレーティング"],
  ko: ["국가별 BR 승률 히트맵", "국가", "전체 합계", "승률", "승리 / 참여 횟수", "표본 없음", "참여 300회 미만", "각 구간은 하한을 포함하고 상한은 포함하지 않습니다.", "이전 구간", "다음 구간", "배틀 레이팅"]
}[siteLanguage];

const confidence = (games: number) => Math.min(100, Math.round(20 + games * 80 / 30));
function fade(color: string, games: number) {
  const weight = confidence(games);
  return weight < 100 ? `color-mix(in srgb,var(--wr-pale) ${100-weight}%,${color})` : color;
}

function cellStyle(entry: Nation, columns: Bracket[], index: number) {
  const rate = entry.winRate!;
  const amount = (value: number) => Math.min(100, Math.abs(value - .5) * 1000).toFixed(1) + '%';
  const fill = (value: number, games: number) =>
    fade(`color-mix(in srgb,var(--wr-tile),var(--wr-${value < .5 ? 'low' : 'high'}) ${amount(value)})`, games);
  // Blend the colours at shared edges only. Empty cells and totals stay separate.
  function edge(other: Bracket | undefined) {
    if (!other || other.id === 'all' || columns[index].id === 'all') return;
    const v = other.nations.find(a => a.nation === entry.nation);
    if (!v?.games || v.winRate == null) return;
    const adjacent = fill(v.winRate, v.games);
    const stop = (next: number, yellow = 0) => {
      const blend = `color-mix(in srgb,var(--wr-fill),${adjacent} ${next}%)`;
      return yellow ? `color-mix(in srgb,var(--wr-tile) ${yellow}%,${blend})` : blend;
    };
    return (rate < .5) !== (v.winRate < .5) && confidence(entry.games) + confidence(v.games) === 200
      ? [stop(2.5,14), stop(12,29), stop(29,41), stop(50,45)]
      : [stop(8), stop(21), stop(35), stop(50)];
  }
  const left = edge(columns[index-1]), right = edge(columns[index+1]);
  const faded = confidence(entry.games) < 100 ? fill(rate, entry.games) : undefined;
  return {
    'data-join': left ? (right ? 'left right' : 'left') : right ? 'right' : undefined,
    style: {
      '--wr-amount': amount(rate), '--wr-fill': faded, background: left || right ? undefined : faded,
      '--wr-start': left?.[3], '--wr-l3': left?.[2], '--wr-l2': left?.[1], '--wr-l1': left?.[0],
      '--wr-r1': right?.[0], '--wr-r2': right?.[1], '--wr-r3': right?.[2], '--wr-end': right?.[3],
    } as React.CSSProperties,
  };
}

function NationView({ data, mode, bracketId, onBracket }: {
  data: Data;
  mode: 'air' | 'ground';
  bracketId: string;
  onBracket: (id: string) => void;
}) {
  const copy = wrHeatCopy;
  const wrap = useRef<HTMLDivElement>(null);
  const [pan, changePan] = useState({ left: false, right: false });
  const [two, setTwo] = useState('');
  const all = data.brackets.find(b => b.id === 'all')!;
  const ranges = data.brackets.filter(b => b.id !== 'all');
  const columns = [...ranges, all];
  const selected = ranges.find(b => b.id === bracketId) ?? all;
  const sample = selected.nations.reduce((sum, n) => sum + n.games, 0);
  const nodes = () => Array.from(wrap.current?.querySelectorAll('thead button') ?? []) as HTMLButtonElement[];
  function measure() {
    const n = wrap.current;
    if (!n) return;
    const left = n.scrollLeft > 1, right = n.scrollWidth - n.clientWidth - n.scrollLeft > 1;
    changePan(prev => prev.left === left && prev.right === right ? prev : { left, right });
  }
  function fit() {
    const n = wrap.current;
    if (!n) return;
    const short = (cells: string, part: string, room: number) => Array.from(n.querySelectorAll(cells)).some(el =>
      Array.from(el.querySelectorAll(part)).reduce((sum, p) => sum + p.getBoundingClientRect().width, room) > el.clientWidth);
    setTwo([short('tbody td', '.wr-part', 12) && 'cells', short('thead button', '.wr-part', 5) && 'heads',
      short('thead button', '.wr-unit', 5) && 'units'].filter(Boolean).join(' '));
  }
  function shift(next: boolean) {
    wrap.current?.scrollBy({ left: (next ? 1 : -1) * ((nodes()[0]?.parentElement?.offsetWidth ?? 87) + 3) });
  }
  function key(event: React.KeyboardEvent<HTMLDivElement>) {
    const n = event.currentTarget, buttons = nodes(), i = buttons.indexOf(event.target as HTMLButtonElement);
    const positions: Record<string, number> = { ArrowLeft: i-1, ArrowRight: i+1, Home: 0, End: buttons.length-1 };
    const which = positions[event.key];
    if (which == null || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (i >= 0) buttons[Math.max(0, Math.min(buttons.length-1, which))]?.focus({ preventScroll: true });
    else if (event.key === 'Home' || event.key === 'End') n.scrollLeft = event.key === 'Home' ? 0 : n.scrollWidth;
    else shift(event.key === 'ArrowRight');
  }
  function reveal(el?: HTMLElement) {
    const n = wrap.current;
    if (!n || !el) return;
    const a = n.getBoundingClientRect(), b = el.getBoundingClientRect();
    const left = a.left + n.querySelector('thead th')!.clientWidth + 5;
    if (b.left < left) n.scrollLeft -= left - b.left;
    else if (b.right > a.right - 3) n.scrollLeft += b.right - a.right + 3;
  }
  useLayoutEffect(() => {
    const update = () => { fit(); measure(); };
    const observer = new ResizeObserver(update);
    observer.observe(wrap.current!);
    observer.observe(wrap.current!.querySelector('table')!);
    document.fonts?.addEventListener('loadingdone', update);
    update();
    return () => { observer.disconnect(); document.fonts?.removeEventListener('loadingdone', update); };
  }, []);
  useLayoutEffect(() => {
    if (bracketId !== 'all' && selected === all) {
      onBracket('all');
      wrap.current!.scrollLeft = 0;
    } else if (selected !== all) reveal(nodes().find(el => el.closest('th')?.dataset.br === selected.id));
    fit();
    measure();
  }, [data, bracketId, onBracket]);
  const label = (col: Bracket) => col === all ? uiText('全部') : col.label;
  function box(n: Nation, col: Bracket, index: number) {
    const entry = col.nations.find(a => a.nation === n.nation);
    const base = uiText(replayCountries[n.nation]?.name ?? n.nation) + ' · ' + label(col) + ' · ';
    const current = selected !== all && col === selected;
    if (!entry?.games || entry.winRate === null) return (
      <td key={col.id} data-missing="true" data-br={col.id} data-current={current} title={copy[5]} aria-label={base + copy[5]}>
        <strong>—</strong>
      </td>
    );
    const rate = percent(entry.winRate), low = entry.games < FEW_GAMES;
    const title = base + rate + ' · ' + copy[4] + ': ' + count(entry.wins) + ' / ' + count(entry.games) + (low ? ' · ' + copy[6] : '');
    return (
      <td key={col.id} data-br={col.id} data-current={current} data-low={low}
          className={entry.winRate < .5 ? 'wr-cool' : 'wr-warm'} {...cellStyle(entry, columns, index)}
          title={title} aria-label={title}>
        <strong>{entry.winRate === 1 ? uiText('100%') : rate}</strong>
        <small><span className="wr-part">{entry.wins}</span><span className="wr-part">/{entry.games}</span></small>
      </td>
    );
  }
  return (
    <div className="wr-heat-view">
      <div className="wr-heat-header">
        <div>
          <h2>{copy[0]}</h2>
          <p className="winrate-meta" aria-live="polite">
            {rateMode(data.mode ?? mode+'_realistic')} · {dateRange(data)}{selected === all ? '' : ' · ' + label(selected)}
            {uiText(' · 抽样 ')}{count(selected.battles)}{uiText(' 局 · ')}{count(sample)}{uiText(' 人次')}
          </p>
        </div>
        {(pan.left || pan.right) && <span className="wr-shift">
          <button type="button" aria-label={copy[8]} disabled={!pan.left} onClick={() => shift(false)}>←</button>
          <button type="button" aria-label={copy[9]} disabled={!pan.right} onClick={() => shift(true)}>→</button>
        </span>}
      </div>
      <div className="wr-heat-region" ref={wrap} tabIndex={0} role="region" aria-label={copy[0]} onScroll={measure} onKeyDown={key}>
        <table className="wr-heat" data-two={two || undefined} aria-label={copy[0]} style={{ '--wr-n': columns.length } as React.CSSProperties}>
          <thead><tr>
            <th scope="col" className="wr-axis">{copy[1]} <span title={copy[10]}>/ BR</span></th>
            {columns.map(col => (
              <th key={col.id} data-br={col.id} scope="col">
                <button type="button" onFocus={e => reveal(e.currentTarget)} onClick={() => onBracket(col === selected ? 'all' : col.id)}
                    aria-pressed={selected === col} title={label(col) + ' · ' + count(col.battles) + uiText(' 局')}>
                  {label(col).split(/(?<=–)/).map((part, i) => <span key={i} className="wr-part">{part}</span>)}
                  <small><span className="wr-unit">{count(col.battles)}</span> <span className="wr-unit">{uiText(' 局').trim()}</span></small>
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>{all.nations.map(n => {
            const meta = replayCountries[n.nation];
            return <tr key={n.nation} data-nation={n.nation}>
              <th className="wr-axis" scope="row"><span>{meta && <img src={meta.flag} alt="" />}{uiText(meta?.name ?? n.nation)}</span></th>
              {columns.map((col, i) => box(n, col, i))}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className="wr-heat-help" style={{justifyContent:'flex-start'}}>
        <span>{copy[3]}</span>
        <span className="wr-heat-ramp" aria-hidden="true"><span>≤{uiText('40%')}</span><span>{uiText('50%')}</span><span>≥{uiText('60%')}</span></span>
        <span><b style={{padding:'0 6px',borderRadius:4,background:'var(--wr-empty)'}}>—</b> {copy[5]}</span>
      </div>
    </div>
  );
}


function TankRow({ tank, rank }: { tank: Tank; rank?: number }) {
  const names = useVehicleNames();
  const country = tank.nation ? replayCountries[tank.nation] : undefined;
  const rate = tank.games > 0 ? tank.winRate : null;
  return (
    <li className={rank === undefined ? 'is-few' : ''}>
      <span className="winrate-rank">{uiText(rank ?? '–')}</span>
      <span className="winrate-tank-image">
        {uiText(tank.image && (
          <img src={tank.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        ))}
      </span>
      <span className="winrate-tank">
        <b>{uiText(names.label(tank.id, tank.name))}</b>
        <small>
          {country && <img src={country.flag} alt="" />}
          {uiText(country?.name ?? '')}
          {uiText(tank.br !== null && ` · ${tank.br.toFixed(1)}`)}
        </small>
      </span>
      {rate === null ? <span className="winrate-bar-empty" aria-hidden="true" /> : <RateBar rate={rate} />}
      <strong className={rate === null ? 'is-pending' : rate >= 0.5 ? 'is-up' : 'is-down'}>
        {uiText(rate === null ? '待统计' : percent(rate))}
      </strong>
      <small title={uiText(`胜 ${count(tank.wins)} / ${count(tank.games)} 局`)}>{uiText(count(tank.games))}{uiText(" 局")}</small>
    </li>
  );
}

function TankView({ data }: { data: Data }) {
  const tanks = [...(data.premiums?.vehicles ?? []), ...(data.premiums?.pending ?? [])].filter(t => premiumRating(t.br));
  const ranked = tanks.filter((t) => t.games >= PREMIUM_MIN_GAMES);
  const pending = tanks.filter((t) => t.games === 0);
  const few = tanks.filter((t) => t.games > 0 && t.games < PREMIUM_MIN_GAMES).sort((a, b) => b.games - a.games);
  const sorties = tanks.reduce((sum, t) => sum + t.games, 0);
  return (
    <>
      <p className="winrate-meta winrate-tank-meta">
        {dateRange(data)} · {rateMode(data.mode??'ground_realistic')} · {uiText(count(sorties))}{uiText(" 次出击")}</p>
      {ranked.length ? (
        <ol className="winrate-list winrate-tanks">
          {ranked.map((tank, i) => <TankRow key={tank.id} tank={tank} rank={i + 1} />)}
        </ol>
      ) : (
        <p className="winrate-status">{uiText("本月暂无符合排名条件的金币车辆。")}</p>
      )}
      {few.length > 0 && (
        <>
          <h2 className="winrate-subhead">{uiText("样本不足 ")}{PREMIUM_MIN_GAMES}{uiText(" 局（不参与排名，仅供参考）")}</h2>
          <ul className="winrate-list winrate-tanks">
            {few.map((tank) => <TankRow key={tank.id} tank={tank} />)}
          </ul>
        </>
      )}
      {pending.length > 0 && (
        <>
          <h2 className="winrate-subhead">{uiText("暂无样本（已纳入统计，等待有效对局）")}</h2>
          <ul className="winrate-list winrate-tanks winrate-pending">
            {pending.map((tank) => <TankRow key={tank.id} tank={tank} />)}
          </ul>
        </>
      )}
      <p className="winrate-note">{data.mode && !data.mode.endsWith("realistic") ? translate("仅统计当前模式下权重 11.7 及以上金币车辆（含礼包车），至少 30 局参与排名。","Premium vehicles at BR 11.7+ in this mode. Ranking starts at 30 battles.") : uiText("统计陆战历史模式中权重 11.7 及以上的金币车辆（含礼包车）。每名玩家每局使用同一辆车只计一次。胜率为胜场数除以出击场数，样本不足 30 场的车辆不参与排名。")}</p>
    </>
  );
}

export default function WinratesPage() {
  const [diff,setDiff]=useState(()=>validDifficulty(new URLSearchParams(location.search).get('difficulty')));
  const [cache, setCache] = useState<Record<string, Data>>({});
  const [failedKey, setFailedKey] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>(() => {
    const wanted = new URLSearchParams(location.search).get('view');
    return views.some(([id]) => id === wanted) ? (wanted as View) : 'nations';
  });
  const [bracketId, setBracketId] = useState(() => new URLSearchParams(location.search).get('br') ?? 'all');
  // Empty: the current month.
  const [month, setMonth] = useState(() => {
    const value = new URLSearchParams(location.search).get('month');
    return validMonth(value) ? value : '';
  });
  const mode = view === 'air' ? 'air' : 'ground';
  const key = `${diff} ${mode} ${month}`;
  const data = cache[key];

  useEffect(() => {
    setFailedKey('');
    if (cache[key]) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ interval: '1', ...(diff==='realistic'?{}:{difficulty:diff}), ...(mode === 'air' ? { mode } : {}), ...(month ? { month } : {}) });
    fetch(`${rankingFeed}${query.size ? `?${query}` : ''}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) })
      .then((r) => {
        if (!r.ok) throw Error('胜率数据加载失败，请稍后再试。');
        return r.json();
      })
      .then((d: Data) => {
        if (!validStats(d) || ((d.mode||diff!=='realistic') && d.mode!==mode+'_'+diff)) throw Error();
        if (!controller.signal.aborted) setCache((all) => ({ ...all, [key]: d }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedKey(key);
      });
    return () => controller.abort();
  }, [key, mode, month, cache, attempt, diff]);
  useEffect(() => {
    const url = new URL(location.href);
    if (view === 'nations') url.searchParams.delete('view');
    else url.searchParams.set('view', view);
    if (view === 'tanks' || bracketId === 'all') url.searchParams.delete('br');
    else url.searchParams.set('br', bracketId);
    if (diff==='realistic') url.searchParams.delete('difficulty'); else url.searchParams.set('difficulty',diff);
    if (month) url.searchParams.set('month', month);
    else url.searchParams.delete('month');
    history.replaceState(null, '', url);
  }, [view, bracketId, month, diff]);

  return (
    <div className="uid-page winrate-page">
      <SiteHeader current="/winrates/" />
      <main className="uid-main">
        <div className="uid-heading">
          <div>
            <p className="uid-eyebrow">WIN RATES // GROUND &amp; AIR RB</p>
            <h1>{uiText("胜率统计")}</h1>
            <p>{uiText("各系胜率与金币车辆胜率排行")}</p>
          </div>
        </div>
        {uiText(data?.updated_at && (
          <p className="winrate-meta" role="status">{uiText("数据更新于 ")}{formatDateTime(data.updated_at)}{uiText("（本地时间）")}{uiText(Date.now() - Date.parse(data.updated_at) > 3600000 && ' · 最近暂无新增有效样本，以下为已累计数据。')}
          </p>
        ))}
        <section className="winrate-panel" aria-label={uiText("胜率统计")}>
          <div className="wt-win-mode mode-tabs" role="group" aria-label={translate('战斗模式','Battle mode')}>{difficulties.map(id=><button key={id} type="button" aria-pressed={diff===id} onClick={()=>setDiff(id)}>{modeName(id)}</button>)}</div>
          <div className="winrate-toolbar">
            <div className="winrate-views" role="group" aria-label={uiText("统计内容")}>
              {views.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                  {uiText(label)}
                </button>
              ))}
            </div>
            {data && (
              <label className="winrate-month">{uiText("统计月份")}<select value={data.month} onChange={(e) => setMonth(e.target.value === data.months[0] ? '' : e.target.value)}>
                  {data.months.map((m) => <option key={m} value={m}>{uiText(monthLabel(m))}</option>)}
                </select>
              </label>
            )}
          </div>
          {failedKey === key ? (
            <div className="winrate-status" role="alert">
              {uiText("胜率数据加载失败，请稍后再试。")}
              <button onClick={() => setAttempt(n => n + 1)}>{uiText("重试")}</button>
              {month && <button onClick={() => setMonth('')}>{uiText("本月")}</button>}
            </div>
          ) : !data ? (
            <p className="winrate-status" role="status">{uiText("正在加载胜率数据…")}</p>
          ) : diff!=='realistic'&&!data.brackets.some(b=>b.battles>0) ? (
            <p role="status" className="winrate-status">{translate('该模式本月暂无有效对局样本。','No verified battles for this mode and month yet.')}</p>
          ) : view === 'tanks' ? (
            <TankView data={data} />
          ) : (
            <NationView key={key} data={data} mode={mode} bracketId={bracketId} onBracket={setBracketId} />
          )}
        </section>
      </main>
    </div>
  );
}
