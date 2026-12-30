import { validDay } from '../shared/local-time';
import { reviewLabel } from '../shared/desktop-review';
import { uiText } from '../shared/site-language';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Helicopter, Loader2, Plane, RefreshCw, Search, Ship, UserRound } from 'lucide-react';
import { Tank } from '../tree/TankIcon';
import { SiteHeader } from '../shared/SiteHeader';
import { useVehicleNames } from '../shared/vehicle-display-names';
import { namesMatch } from '../shared/name-search';
import {
  PlayerModeTabs,
  buildModeUrl,
  isEmbedMode,
  postEmbedNickname,
  replayUiText,
  useEmbedChild,
  useEmbedParent,
  type PlayerMode,
} from '../replays/PlayerModeTabs';
import { NicknameField } from './NicknameField';
import { PlayerProfile } from './PlayerProfile';
import type { BattlePerformance, ReplayResult } from '../replays/core';
import type { BattleHistory } from '../replays/battle-history';
import { readReplayStream } from '../replays/client-response';
import { replayMessage } from '../replays/client-error';
import { replayCountries } from '../replays/countries';
import { recentNicknames, rememberNickname } from '../shared/recent-nicknames';
import { readBinding } from '../shared/game-binding';
import { kindLabels, playerProfile, type ProfileBattle, type ProfileRow, type VehicleKind } from '../replays/player-profile';

const day = (seconds: number | null) => (seconds ? new Date(seconds * 1000).toLocaleDateString('sv-SE', {year:'numeric', month:'2-digit', day:'2-digit'}) : '—');
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);
type Available = Extract<BattlePerformance, { status: 'available' }>;

// Both the saved list and the live sync feed the same vehicle aggregate.
function validPerformance(b: Available) {
  return b?.status === 'available' && typeof b.replayId === 'string' &&
    (b.sortieVehicles == null || (Array.isArray(b.sortieVehicles) &&
      b.sortieVehicles.every(v => typeof v?.id === 'string' && typeof v.name === 'string'))) &&
    (b.vehicleStats == null || Array.isArray(b.vehicleStats.vehicles)) &&
    (b.pr == null || (Number.isFinite(b.pr.value) && b.pr.byVehicle != null && typeof b.pr.byVehicle === 'object'));
}

type SortKey = 'country' | 'rank' | 'name' | 'wins' | 'battles' | 'winRate' | 'pr' | 'deaths' | 'air' | 'ground' | 'naval' | 'aiKills';
// The columns of the game's own vehicle statistics (without respawns, which replays do not tell
// per vehicle), plus AI kills.
const COLUMNS: [SortKey, string, string?][] = [
  ['country', '国家'],
  ['rank', '等级'],
  ['name', '载具'],
  ['wins', '胜利'],
  ['battles', '对局'],
  ['winRate', '胜率', '按已确认胜负的对局计算'],
  ['pr', '场均 PR'],
  ['deaths', '死亡'],
  ['air', '空中击杀', '击毁玩家的飞机与直升机'],
  ['ground', '地面击杀', '击毁玩家的地面载具'],
  ['naval', '海上击杀', '击毁玩家的舰船'],
  ['aiKills', '击杀 AI'],
];
// Time ranges in days; 'custom' reads the from/to dates.
const RANGES = [
  ['all', '全部'],
  ['1', '近 1 天'],
  ['3', '近 3 天'],
  ['7', '近 1 周'],
  ['14', '近 2 周'],
  ['30', '近 1 月'],
  ['90', '近 3 月'],
  ['custom', '自定义'],
] as const;
type Range = (typeof RANGES)[number][0];
/** Start and end (Unix seconds, end exclusive) of a range; custom dates are local days. */
function rangeWindow(range: Range, from: string, to: string): [number, number] {
  if (range === 'all') return [-Infinity, Infinity];
  if (range !== 'custom') return [Date.now() / 1000 - Number(range) * 86400, Infinity];
  // The next local midnight can be 23 or 25 hours away at a DST transition.
  const start = from ? new Date(from + 'T00:00:00').getTime() / 1000 : -Infinity;
  if (!to) return [start, Infinity];
  const end = new Date(to + 'T00:00:00');
  end.setDate(end.getDate() + 1);
  return [start, end.getTime() / 1000];
}
const KIND_ICON: Record<VehicleKind, typeof Plane> = { ground: Tank, air: Plane, helicopter: Helicopter, naval: Ship, other: Plane };
// Tech tree files per nation and branch, for vehicle ranks.
const TREE_BRANCH: Partial<Record<VehicleKind, string[]>> = {
  ground: ['ground'],
  air: ['aviation'],
  helicopter: ['helicopter'],
  naval: ['ship', 'boat'],
};

export default function PlayerPage() {
  const names = useVehicleNames();
  const [embed] = useState(isEmbedMode);
  const [tab, setTab] = useState<PlayerMode>('player');
  const [replaysLoaded, setReplaysLoaded] = useState(false);
  const [replaysSrc, setReplaysSrc] = useState('');
  const replaysSrcNickname = useRef('');
  const mainRef = useRef<HTMLElement>(null);
  const replaysFrameRef = useRef<HTMLIFrameElement>(null);
  useEmbedChild(mainRef, embed);
  const address = new URLSearchParams(location.search);
  const fromAddress = address.get('nickname') ?? '';
  // The address wins; otherwise the last nickname this browser looked up (shown, not queried).
  const [recent, setRecent] = useState(recentNicknames);
  const [nickname, setNickname] = useState(() => fromAddress || recentNicknames()[0] || '');
  const initial = fromAddress;
  const handleEmbedNickname = useCallback((name: string) => {
    replaysSrcNickname.current = name.trim();
    setNickname((current) => (current.trim() === name.trim() ? current : name));
  }, []);
  const { onFrameLoad } = useEmbedParent(replaysFrameRef, tab === 'replays', handleEmbedNickname);
  function selectTab(next: PlayerMode) {
    if (next === tab) return;
    const trimmed = nickname.trim();
    setTab(next);
    if (next === 'replays') {
      if (!replaysLoaded || replaysSrcNickname.current !== trimmed) {
        replaysSrcNickname.current = trimmed;
        setReplaysSrc(buildModeUrl('replays', trimmed, true));
        setReplaysLoaded(true);
      }
      history.pushState({ wtMode: 'replays' }, '', buildModeUrl('replays', trimmed, false));
    } else {
      history.pushState({ wtMode: 'player' }, '', buildModeUrl('player', trimmed, false));
    }
  }
  useEffect(() => {
    if (embed) return;
    const onPopState = () => {
      if (/\/replays(?:\/|$)/.test(location.pathname)) {
        const urlName = new URLSearchParams(location.search).get('nickname')?.trim() || nickname.trim();
        if (!replaysLoaded || replaysSrcNickname.current !== urlName) {
          replaysSrcNickname.current = urlName;
          setReplaysSrc(buildModeUrl('replays', urlName, true));
          setReplaysLoaded(true);
        }
        setTab('replays');
      } else {
        setTab('player');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [embed, nickname, replaysLoaded]);
  // A signed-in account's bound nickname comes before the remembered one (not before the address).
  const [bound, setBound] = useState<string | null>(null);
  useEffect(() => {
    void readBinding().then((value) => {
      if (!value?.nickname) return;
      setBound(value.nickname);
      if (!fromAddress) setNickname((current) => (current === (recentNicknames()[0] || '') ? value.nickname! : current));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [player, setPlayer] = useState('');
  const [battles, setBattles] = useState<ProfileBattle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sync, setSync] = useState('');
  const [syncing, setSyncing] = useState(false);
  // The nickname the official replay list had no battle for: reading the whole two weeks would find none either.
  const [unlisted, setUnlisted] = useState('');
  const [selectedKind, setKind] = useState<VehicleKind | 'all'>('all');
  const [selectedCountry, setCountry] = useState('');
  const [filter, setFilter] = useState('');
  const [range, setRange] = useState<Range>(() => {
    const days = address.get('days');
    if (address.has('from') || address.has('to')) return 'custom';
    return RANGES.some(([key]) => key === days) ? (days as Range) : 'all';
  });
  const [from, setFrom] = useState(() => validDay(address.get('from')));
  const [to, setTo] = useState(() => validDay(address.get('to')));
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'battles', desc: true });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function readHistory(name: string, signal: AbortSignal) {
    const params = new URLSearchParams({ nickname: name, history: '1', limit: '10', mode: 'all' });
    const response = await fetch(`/api/replays?${params}`, { credentials: 'omit', cache: 'no-store', signal });
    const value = (await response.json().catch(() => null)) as (BattleHistory & { error?: string }) | null;
    if (!response.ok || !value || (value.nickname != null && value.nickname !== name) ||
        !Array.isArray(value.battles) || value.battles.some(b => !validPerformance(b) || !Number.isFinite(b.startTime)))
      throw Error(replayMessage(value?.error, '读取本站保存的战绩失败，请稍后重试。'));
    return value.battles;
  }
  /** Reads the newest battles from the official site; the site keeps every one it reads. */
  async function syncRecent(name: string, limit: number, signal: AbortSignal) {
    const params = new URLSearchParams({ nickname: name, limit: String(limit), mode: 'all', details: '1', stream: '1', batches: '1', performance: 'all' });
    const response = await fetch(`/api/replays?${params}`, { credentials: 'omit', cache: 'no-store', signal });
    const result: ReplayResult = await readReplayStream(response, (update) => {
      if (signal.aborted) return;
      const read = (update.value.battlePerformances ?? []).filter((p) => p?.status === 'available').length;
      setSync(`正在同步最近 ${update.value.items.length} 局：已读取 ${read} 局战绩…`);
    });
    signal.throwIfAborted();
    // Legacy JSON can omit card fields, but a score must still have a matching battle.
    if ((result.nickname != null && result.nickname !== name) || !Array.isArray(result.items) ||
        result.items.some(item => typeof item?.id !== 'string' || !Number.isFinite(item.startTime)) ||
        (result.battlePerformances != null && !Array.isArray(result.battlePerformances)))
      throw Error('查询服务未返回有效回放数据。');
    const items = new Map(result.items.map((i) => [i.id, i]));
    const recent = (result.battlePerformances ?? []).filter((p): p is Available => p?.status === 'available');
    if (recent.some(p => !validPerformance(p) || !items.has(p.replayId)))
      throw Error('查询服务未返回有效回放数据。');
    setUnlisted(result.items.length ? '' : name);
    return recent.map((p) => {
      const item = items.get(p.replayId)!;
      return { ...p, startTime: item.startTime, mode: item.mode, vehicleType: item.vehicleType };
    });
  }
  const merge = (a: ProfileBattle[], b: ProfileBattle[]) => [...new Map([...a, ...b].map((x) => [x.replayId, x])).values()];

  /** Keeps the nickname and time range in the address, so the view can be shared. */
  function writeAddress(name: string, next = { range, from, to }) {
    const url = new URL(location.href);
    const params = url.searchParams;
    for (const key of ['from', 'to', 'days']) params.delete(key);
    params.set('nickname', name);
    if (next.range === 'custom') {
      if (next.from) params.set('from', next.from);
      if (next.to) params.set('to', next.to);
    } else if (next.range !== 'all') params.set('days', next.range);
    history.replaceState(history.state, '', url);
  }
  function chooseRange(next: { range: Range; from: string; to: string }) {
    setRange(next.range);
    setFrom(next.from);
    setTo(next.to);
    if (player) writeAddress(player, next);
  }

  async function load(name: string, limit = 20) {
    const trimmed = name.trim();
    if (!trimmed) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError('');
    setSync('');
    setUnlisted('');
    if (trimmed !== player) {
      setBattles([]);
      setKind('all');
      setCountry('');
      setFilter('');
    }
    setPlayer(trimmed);
    postEmbedNickname(trimmed);
    setRecent(rememberNickname(trimmed));
    writeAddress(trimmed);
    try {
      const stored = await readHistory(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      setBattles(stored);
      setLoading(false);
      // Then bring in the newest battles, which also stores them for next time.
      setSyncing(true);
      setSync(`正在同步最近 ${limit} 局…`);
      const fresh = await syncRecent(trimmed, limit, controller.signal);
      const again = await readHistory(trimmed, controller.signal).catch(() => stored);
      if (controller.signal.aborted) return;
      setBattles(merge(again, fresh));
      setSync(fresh.length ? `已同步最近 ${fresh.length} 局。` : "");
    } catch (e) {
      if (controller.signal.aborted) return;
      setSync('');
      setError(replayMessage(e, '查询失败，请稍后重试。'));
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }
  const search = (name: string) => {
    setNickname(name);
    void load(name);
  };
  useEffect(() => {
    if (initial) void load(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No replay parsing here: vehicles come from what each stored battle already records.
  const all = useMemo(() => playerProfile(battles), [battles]);
  const nothingToSync = !!player && unlisted === player && all.battles === 0;
  const profile = useMemo(() => {
    if (range === 'all') return all;
    const [start, end] = rangeWindow(range, from, to);
    return playerProfile(battles.filter((b) => b.startTime >= start && b.startTime < end));
  }, [all, battles, range, from, to]);

  const countries = useMemo(() => [...new Set(profile.rows.map((r) => r.country).filter((c): c is string => !!c && !!replayCountries[c]))], [profile.rows]);
  const kinds = useMemo(() => [...new Set(profile.rows.map((r) => r.kind))], [profile.rows]);
  // The date range can remove a filter option. Only apply choices the controls can show.
  const country = countries.includes(selectedCountry) ? selectedCountry : '';
  const kind = selectedKind !== 'all' && kinds.includes(selectedKind) ? selectedKind : 'all';
  // Vehicle ranks from the tech tree files of the nations and branches in the table.
  const [ranks, setRanks] = useState<Record<string, number>>({});
  const trees = useMemo(
    () => [...new Set(profile.rows.flatMap((r) => (r.country ? (TREE_BRANCH[r.kind] ?? []).map((branch) => `${r.country}-${branch}`) : [])))].sort().join(','),
    [profile.rows],
  );
  useEffect(() => {
    if (!trees) return;
    let alive = true;
    for (const tree of trees.split(','))
      fetch(`/${tree}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { vehicles?: { unit_id?: string; rank_number?: number }[] } | null) => {
          if (!alive || !Array.isArray(data?.vehicles)) return;
          const found: Record<string, number> = {};
          for (const v of data.vehicles)
            if (typeof v?.unit_id === 'string' && Number.isInteger(v.rank_number))
              found[v.unit_id.toLowerCase()] = v.rank_number!;
          setRanks((r) => ({ ...r, ...found }));
        })
        .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [trees]);
  const sortValue: Record<SortKey, (row: ProfileRow) => number | string> = {
    country: (r) => (r.country && replayCountries[r.country]?.name) || '',
    rank: (r) => ranks[r.id.toLowerCase()] ?? 0,
    name: (r) => names.label(r.id, r.name),
    wins: (r) => r.wins,
    battles: (r) => r.battles,
    winRate: (r) => r.winRate ?? -1,
    pr: (r) => r.pr ?? -1,
    deaths: (r) => r.deaths,
    air: (r) => r.air,
    ground: (r) => r.ground,
    naval: (r) => r.naval,
    aiKills: (r) => r.aiKills,
  };
  // Each name on its own, as shown and in the site's languages; not the unit id.
  const vehicleShown = (id: string, name: string) => {
    const label = names.label(id, name);
    return namesMatch([uiText(label), label, name, ...names.nameList(id)], filter);
  };
  const rows = profile.rows
    .filter((r) => (kind === 'all' || r.kind === kind) && (!country || r.country === country) && vehicleShown(r.id, r.name))
    .sort((a, b) => {
      const x = sortValue[sort.key](a),
        y = sortValue[sort.key](b);
      const order = typeof x === 'string' ? x.localeCompare(y as string, 'zh') : (x as number) - (y as number);
      return (sort.desc ? -order : order) || b.battles - a.battles;
    });

  return (
    <div className="uid-page player-page">
      {!embed && <SiteHeader current="/replays/" />}
      <main className="uid-main" ref={mainRef}>
        {!embed && (
          <>
            <div className="uid-heading">
              <div>
                <p className="uid-eyebrow">PLAYER DATA</p>
                <h1>{tab === 'player' ? replayUiText('玩家统计') : uiText('玩家近期回放')}</h1>
                <p>{uiText("按载具查看一名玩家的对局、胜率、击杀和死亡。")}</p>
              </div>
            </div>
            <PlayerModeTabs active={tab} onSelect={selectTab} />
          </>
        )}
        <div className="wt-ia-panel" hidden={tab !== 'player'}>
        <form
          className="replay-search player-search"
          onSubmit={(e) => {
            e.preventDefault();
            void load(nickname);
          }}
        >
          <NicknameField value={nickname} known={[...(bound ? [bound] : []), ...recent]} bound={bound} onChange={setNickname} onChoose={search} />
          <div className="replay-search-actions">
            <button className="uid-primary" type="submit" disabled={loading || !nickname.trim()}>
              {loading ? <Loader2 size={18} className="uid-spin" aria-hidden="true" /> : <Search size={18} />}
              {uiText(loading ? '正在查询…' : '查询')}
            </button>
            {player && (
              <button className="uid-secondary" type="button" disabled={loading || syncing || nothingToSync} title={nothingToSync ? reviewLabel(2) : uiText("读取官网仍保留的全部回放（约两周），较慢")} onClick={() => void load(player, 1000)}>
                <RefreshCw size={16} className={syncing ? 'uid-spin' : undefined} />{uiText("同步近两周全部对局")}</button>
            )}
          </div>
        </form>
        <PlayerProfile nickname={player} onPick={search} />
        <div aria-live="polite" aria-busy={loading || syncing}>
          {error && <div className="replay-message replay-error" role="alert">{uiText(error)}</div>}
          {loading && (
            <div className="replay-message replay-loading" role="status">
              <Loader2 size={20} className="uid-spin" aria-hidden="true" />
              <span>{uiText("正在读取本站保存的战绩…")}</span>
            </div>
          )}
          {!player && !loading && (
            <div className="replay-empty">
              <UserRound size={34} />
              <h2>{uiText("查询任意玩家")}</h2>
              <p>{uiText("实时读取官方资料、生涯统计和拥有的载具。")}</p>
            </div>
          )}
          {sync && (
            <p className={`player-status${syncing ? ' is-syncing' : ''}`} role="status">
              {syncing && <Loader2 size={15} className="uid-spin" aria-hidden="true" />}
              <span>{uiText(sync)}</span>
            </p>
          )}
        </div>
        {uiText(player && !loading && (
          <section className="player-data" aria-label={uiText("玩家数据")}>
            <h2>
              {player}
              {all.battles > 0 && <small>{uiText("本站保存 ")}{all.battles}{uiText(" 局 · ")}{uiText(day(all.since))}{uiText(" 至 ")}{uiText(day(all.until))}
              </small>}
            </h2>
            {all.battles === 0 ? (
              !error && !syncing && <p role="status" className="player-note">{reviewLabel(2)}</p>
            ) : (
              <>
                <div className="player-range">
                  <div className="player-kinds" role="group" aria-label={uiText("时间范围")}>
                    {RANGES.map(([key, label]) => (
                      <button key={key} type="button" aria-pressed={range === key} onClick={() => chooseRange({ range: key, from, to })}>
                        {uiText(label)}
                      </button>
                    ))}
                  </div>
                  {range === 'custom' && (
                    <span className="player-dates">
                      <input type="date" aria-label={uiText("开始日期")} value={from} max={to || undefined} onChange={(e) => chooseRange({ range, from: e.target.value, to })} />{uiText("至")}<input type="date" aria-label={uiText("结束日期")} value={to} min={from || undefined} onChange={(e) => chooseRange({ range, from, to: e.target.value })} />
                    </span>
                  )}
                  {range !== 'all' && <span className="player-range-count">{uiText("所选时间内 ")}{profile.battles}{uiText(" 局")}</span>}
                </div>
                {profile.battles === 0 ? (
                  <p className="player-note">{uiText("所选时间内没有对局。")}</p>
                ) : (
                  <>
                    <dl className="player-totals">
                      <div><dt>{uiText("对局")}</dt><dd>{profile.battles}</dd></div>
                      <div><dt>{uiText("胜率")}</dt><dd>{uiText(percent(profile.winRate))}<small>{profile.wins}{uiText(" 胜 / ")}{profile.losses}{uiText(" 负")}</small></dd></div>
                      <div><dt>{uiText("击杀玩家")}</dt><dd>{profile.kills}</dd></div>
                      <div><dt>{uiText("击杀 AI")}</dt><dd>{profile.aiKills}</dd></div>
                      <div><dt>{uiText("死亡")}</dt><dd>{profile.deaths}</dd></div>
                      <div><dt>KD</dt><dd>{uiText(profile.kd.toFixed(2))}</dd></div>
                      <div><dt>{uiText("场均 PR")}</dt><dd>{uiText(profile.pr ?? '—')}</dd></div>
                    </dl>
                    <div className="player-filters">
                      <div className="player-kinds" role="group" aria-label={uiText("载具类型")}>
                        {(['all', ...kinds] as const).map((k) => (
                          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                            {uiText(k === 'all' ? '全部' : kindLabels[k])}
                          </button>
                        ))}
                      </div>
                      <select aria-label={uiText("国家")} value={country} onChange={(e) => setCountry(e.target.value)}>
                        <option value="">{uiText("全部国家")}</option>
                        {countries.map((c) => (
                          <option key={c} value={c}>{uiText(replayCountries[c].name)}</option>
                        ))}
                      </select>
                      <input aria-label={uiText("筛选载具")} placeholder={uiText("筛选载具，如 F-15、豹 2")} value={filter} onChange={(e) => setFilter(e.target.value)} />
                    </div>
                    <div className="player-table-wrap">
                      <table className="player-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            {COLUMNS.map(([key, label, help]) => (
                              <th key={key} title={uiText(help)} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                                <button type="button" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : !['name', 'country'].includes(key) }))}>
                                  {uiText(label)}
                                  {sort.key === key && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                                </button>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r, i) => {
                            const Icon = KIND_ICON[r.kind];
                            return (
                              <tr key={r.id}>
                                <td className="player-index">{i + 1}</td>
                                <td>{uiText(r.country && replayCountries[r.country] ? <img className="player-flag" src={replayCountries[r.country].flag} alt={uiText(replayCountries[r.country].name)} title={uiText(replayCountries[r.country].name)} /> : '—')}</td>
                                <td>{ranks[r.id.toLowerCase()] ?? '—'}</td>
                                <td>
                                  <span className="player-vehicle" title={uiText(`${kindLabels[r.kind]} · ${r.id}`)}>
                                    <Icon size={15} aria-label={uiText(kindLabels[r.kind])} />
                                    <b>{uiText(names.label(r.id, r.name))}</b>
                                  </span>
                                </td>
                                <td className="player-wins">{r.wins}</td>
                                <td>{r.battles}</td>
                                <td>{uiText(r.winRate === null ? '—' : `${Math.round(r.winRate * 100)}%`)}</td>
                                <td>{uiText(r.pr ?? '—')}</td>
                                <td>{r.deaths}</td>
                                <td>{r.air}</td>
                                <td>{r.ground}</td>
                                <td>{r.naval}</td>
                                <td>{r.aiKills}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {!rows.length && <p className="player-note">{uiText("没有符合筛选的载具。")}</p>}
                    {profile.unassigned && (
                      <p className="player-note">{uiText("另有 ")}{profile.unassigned.battles}{uiText(" 局未记录出击载具或用了多辆载具（击杀 ")}{profile.unassigned.kills}{uiText("、击杀 AI ")}{profile.unassigned.aiKills}{uiText("、死亡 ")}{profile.unassigned.deaths}{uiText("），只计入上方总数。")}</p>
                    )}
                  </>
                )}
                <p className="player-note">{uiText("只统计本站读到过的对局：官网只保留约两周的回放，本站从首次查询起长期保存并定期同步；生涯统计由游戏累计，在上方单独显示。空中、地面、海上击杀只计玩家，击杀 AI 单独统计。")}</p>
              </>
            )}
          </section>
        ))}
        </div>
        {!embed && replaysLoaded && (
          <iframe
            ref={replaysFrameRef}
            className="wt-ia-frame"
            hidden={tab !== 'replays'}
            src={replaysSrc}
            title={replayUiText('单局回放')}
            onLoad={onFrameLoad}
          />
        )}
      </main>
    </div>
  );
}
