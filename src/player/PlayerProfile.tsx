import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, UserRound } from 'lucide-react';
import { siteLanguage, uiText } from '../shared/site-language';
import { replayCountries } from '../replays/countries';
import type { Branch, PlayerCounters, PlayerStats, PlayerStatsMode } from '../self-host/player-stats';
import { statsTimestamp } from '../shared/stats-timestamp';
import { playerRequest } from './access';

type State =
  | { status: 'loading' | 'no_profile' | 'busy' | 'unavailable' | 'not_configured' }
  | { status: 'not_found'; similar: string[] }
  | { status: 'available'; stats: PlayerStats; stale: boolean };
type Mode = keyof PlayerStats['modes'];

const MODES: [Mode, string][] = [['arcade', '街机模式'], ['realistic', '历史模式'], ['simulator', '全真模式']];
const BRANCHES: [Branch, string][] = [['air', '飞机'], ['helicopter', '直升机'], ['ground', '地面载具'], ['naval', '舰船']];
const MESSAGES = {
  loading: '正在从 Gaijin 读取玩家资料…',
  not_found: '没有找到使用这个昵称的玩家。昵称区分大小写，请核对拼写。',
  no_profile: '这个账号没有战争雷霆的游戏数据。',
  busy: '查询过于频繁，请稍后再试。',
  unavailable: 'Gaijin 接口暂时无法访问，请稍后再试。',
  not_configured: '玩家查询尚未配置，暂时无法读取玩家资料。',
};
const titleFiles = import.meta.glob<{ default: Record<string, string> }>('./titles/*.json');

const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const written = (value: number, digits: number) =>
  value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const figure = (value: number | null | undefined) => (valid(value) ? written(value, 0) : '—');
const percent = (value: number | undefined) => (valid(value) ? uiText(`${written(value, 1)}%`) : '—');
/** Below ten hours a rounded number would say little. */
const played = (seconds: number | undefined) => (valid(seconds) ? uiText(`${written(seconds / 3600, seconds < 36_000 ? 1 : 0)} 小时`) : '—');
const moment = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time) : null;
};

/** The answer as far as it can be shown: an older or newer server must not break the page. */
function readStats(value: unknown, nickname: string): PlayerStats | null {
  const stats = value as PlayerStats | null | undefined;
  if (stats?.nickname !== nickname || !stats.modes || typeof stats.modes !== 'object') return null;
  const mode = (one: PlayerStatsMode | null | undefined) => (one && valid(one.battles) && one.battles > 0 ? { ...one, branches: one.branches ?? {} } : null);
  const squadron = stats.squadron;
  return {
    ...stats,
    level: Number.isInteger(stats.level) && stats.level! >= 1 ? stats.level : null,
    title: typeof stats.title === 'string' ? stats.title : null,
    avatarUrl: typeof stats.avatarUrl === 'string' && /^https:\/\/avatars\.warthunder\.com\/img\/[a-z0-9_-]+\.png$/i.test(stats.avatarUrl) ? stats.avatarUrl : null,
    squadron: squadron && typeof squadron.tag === 'string' ? { tag: squadron.tag, name: typeof squadron.name === 'string' ? squadron.name : null } : null,
    modes: { arcade: mode(stats.modes.arcade), realistic: mode(stats.modes.realistic), simulator: mode(stats.modes.simulator) },
    nations: Array.isArray(stats.nations) ? stats.nations.filter((nation) => replayCountries[nation?.country] && valid(nation.vehicles)) : [],
  };
}

/** Any player's public profile and statistics, read from the game servers at the moment (/api/player-stats). */
export function PlayerProfile({ nickname, onPick }: { nickname: string; onPick: (nickname: string) => void }) {
  // Keying the request view removes the previous player's figures before the next request.
  return nickname ? <ProfileRequest key={nickname} nickname={nickname} onPick={onPick} /> : null;
}

function ProfileRequest({ nickname, onPick }: { nickname: string; onPick: (nickname: string) => void }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    void (async () => {
      let next: State = { status: 'unavailable' };
      try {
        const response = await playerRequest(`/api/player-stats?${new URLSearchParams({ nickname })}`,
          AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]));
        const data = await response.json();
        // Only the service's own answer says that a player is missing, not any 404.
        if (data?.status === 'not_found')
          next = { status: 'not_found', similar: Array.isArray(data.similar) ? data.similar.filter((name: unknown) => typeof name === 'string' && name).slice(0, 10) : [] };
        else if (['no_profile', 'busy', 'not_configured'].includes(data?.status)) next = { status: data.status };
        else if (response.ok && data?.status === 'available') {
          const stats = readStats(data.stats, nickname);
          if (stats) next = { status: 'available', stats, stale: data.stale === true };
        }
      } catch {
        /* unavailable */
      }
      if (!controller.signal.aborted) setState(next);
    })();
    return () => controller.abort();
  }, [nickname, attempt]);

  return (
    <section className="career-stats" data-status={state.status} aria-label={uiText('生涯统计')} aria-busy={state.status === 'loading'}>
      {state.status === 'available' ? (
        <Profile stats={state.stats} stale={state.stale} />
      ) : state.status === 'loading' ? (
        <p className="career-notice career-loading" role="status">
          <Loader2 size={18} className="uid-spin" aria-hidden="true" />
          <span>{uiText(MESSAGES.loading)}</span>
        </p>
      ) : (
        <p className="career-notice" role="status">{uiText(MESSAGES[state.status])}</p>
      )}
      {state.status === 'not_found' && state.similar.length > 0 && (
        <p className="career-similar">
          <span>{uiText('大小写不同的玩家：')}</span>
          {state.similar.map((name) => <button key={name} type="button" onClick={() => onPick(name)}>{name}</button>)}
        </p>
      )}
      {(state.status === 'busy' || state.status === 'unavailable') && (
        <button type="button" className="uid-secondary career-retry" onClick={() => setAttempt((count) => count + 1)}><RefreshCw size={14} aria-hidden="true" />{uiText('重试')}</button>
      )}
    </section>
  );
}

function Avatar({ url, nickname }: { url: string | null; nickname: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="career-avatar">
      {url && !failed ? <img src={url} alt={uiText('{0} 的官网头像').replace('{0}', () => nickname)} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : <UserRound size={32} aria-label={uiText('默认玩家头像')} />}
    </div>
  );
}

/** The text of a title id in the language of the page; nothing for a title newer than this build. */
function useTitle(id: string | null) {
  const [title, setTitle] = useState('');
  useEffect(() => {
    let current = true;
    setTitle('');
    if (id) void titleFiles[`./titles/${siteLanguage}.json`]?.().then(({ default: titles }) => {
      if (current && Object.hasOwn(titles, id)) setTitle(titles[id]);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [id]);
  return title;
}

const COUNTERS: [string, (counters: PlayerCounters) => string][] = [
  ['重生次数', (one) => figure(one.respawns)],
  ['击毁空中目标', (one) => figure(one.airKills)],
  ['击毁地面目标', (one) => figure(one.groundKills)],
  ['击毁海上目标', (one) => figure(one.navalKills)],
  ['游戏时长', (one) => played(one.playSeconds)],
];

function Profile({ stats, stale }: { stats: PlayerStats; stale: boolean }) {
  const title = useTitle(stats.title);
  const { squadron, modes, nations } = stats;
  const own = MODES.filter(([key]) => modes[key]);
  // The vehicle classes of the mode with the most battles, until another is chosen.
  const [chosen, setChosen] = useState<Mode | null>(null);
  const shown = chosen ?? own.reduce<Mode | null>((best, [key]) => (!best || modes[key]!.battles > modes[best]!.battles ? key : best), null);
  const branches = shown ? modes[shown]!.branches : {};
  const registered = moment(stats.registeredAt), read = moment(stats.fetchedAt);
  return (
    <>
      <header className="career-head">
        <Avatar key={stats.avatarUrl} url={stats.avatarUrl} nickname={stats.nickname} />
        <div>
          {/* Names of players and squadrons are shown as they are, in every language. */}
          <h2>{squadron && <span className="career-tag">{squadron.tag}</span>}{stats.nickname}</h2>
          <dl>
            {stats.level && <div><dt>{uiText('账号等级')}</dt><dd>{stats.level}</dd></div>}
            {title && <div><dt>{uiText('头衔')}</dt><dd>{title}</dd></div>}
            {squadron && <div><dt>{uiText('联队')}</dt><dd>{squadron.name ?? squadron.tag}</dd></div>}
            {registered && <div><dt>{uiText('注册于')}</dt><dd><time dateTime={stats.registeredAt!}>{registered.toLocaleDateString('sv-SE', {year:'numeric', month:'2-digit', day:'2-digit'})}</time></dd></div>}
          </dl>
        </div>
      </header>
      {stale && read && <p className="career-notice">{uiText(`Gaijin 接口暂时无法访问，以下是 ${statsTimestamp(read)} 读取的数据。`)}</p>}
      {!own.length ? <p className="career-notice">{uiText('这名玩家还没有完成过对战。')}</p> : <>
        <h3>{uiText('生涯统计')}</h3>
        <div className="player-table-wrap">
          <table className="player-table career-table" aria-label={uiText('生涯统计')}>
            <thead><tr>
              {['模式', '对局', '胜利', '胜率', '死亡', ...COUNTERS.map(([label]) => label)].map((label) => <th key={label} scope="col">{uiText(label)}</th>)}
            </tr></thead>
            <tbody>
              {MODES.map(([key, label]) => {
                const mode = modes[key];
                return (
                  <tr key={key}>
                    <th scope="row">{uiText(label)}</th>
                    <td>{figure(mode?.battles ?? 0)}</td>
                    <td>{figure(mode?.wins)}</td>
                    <td>{percent(mode?.winRate)}</td>
                    <td>{figure(mode?.deaths)}</td>
                    {COUNTERS.map(([name, value]) => <td key={name}>{mode ? value(mode) : '—'}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="career-part">
          <h3>{uiText('载具类型')}</h3>
          <div className="player-kinds" role="group" aria-label={uiText('模式')}>
            {own.map(([key, label]) => <button key={key} type="button" aria-pressed={shown === key} onClick={() => setChosen(key)}>{uiText(label)}</button>)}
          </div>
        </div>
        <div className="player-table-wrap">
          <table className="player-table career-table" aria-label={uiText('载具类型')}>
            <thead><tr>{['类型', ...COUNTERS.map(([label]) => label)].map((label) => <th key={label} scope="col">{uiText(label)}</th>)}</tr></thead>
            <tbody>
              {BRANCHES.filter(([key]) => branches[key]).map(([key, label]) => (
                <tr key={key}><th scope="row">{uiText(label)}</th>{COUNTERS.map(([name, value]) => <td key={name}>{value(branches[key]!)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
      {nations.length > 0 && <>
        <h3>{uiText('拥有载具')}</h3>
        <div className="player-table-wrap">
          <table className="player-table career-table career-nations" aria-label={uiText('拥有载具')}>
            <thead><tr>{['国家', '数量', '精英载具'].map((label) => <th key={label} scope="col">{uiText(label)}</th>)}</tr></thead>
            <tbody>
              {nations.map(({ country, vehicles, elite }) => (
                <tr key={country}>
                  <th scope="row"><img className="player-flag" src={replayCountries[country].flag} alt="" />{uiText(replayCountries[country].name)}</th>
                  <td>{figure(vehicles)}</td><td>{figure(elite)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
      <p className="player-note">
        {uiText('实时数据来自 Gaijin 公开接口')}
        {read && <> · {uiText('读取时间')} <time dateTime={stats.fetchedAt}>{statsTimestamp(read)}</time></>}
      </p>
    </>
  );
}
