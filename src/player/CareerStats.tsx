import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { uiText } from '../shared/site-language';
import type { PlayerStats, PlayerStatsMode } from '../self-host/player-stats';

type State =
  | { status: 'loading' | 'not_found' | 'busy' | 'unavailable' }
  | { status: 'available'; stats: PlayerStats; stale: boolean };

const MODES = [
  ['arcade', '街机模式'],
  ['realistic', '历史模式'],
  ['simulator', '全真模式'],
] as const;
// ThunderSkill's own labels; one that is not listed is shown as it is.
const RANKS: Record<string, string> = {
  'Excellent player': '优秀玩家',
  'Good player': '良好玩家',
  'Average player': '普通玩家',
  'Bad player': '较差玩家',
  'Terrible player': '很差玩家',
};
const MESSAGES = {
  loading: '正在读取生涯统计…',
  not_found: 'ThunderSkill 还没有收录这名玩家，暂时没有生涯统计。昵称区分大小写，请核对拼写。',
  busy: '生涯统计查询过于频繁，请稍后再试。',
  unavailable: '生涯统计暂时无法读取，不影响下方的战绩查询。',
};
const DAY = 86400_000;

const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const written = (value: number, digits: number) =>
  value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const figure = (value: number | null | undefined, digits = 0) => (valid(value) ? written(value, digits) : '—');
const day = (value: string | null) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('zh-CN') : null;
};

/** The change since the reading before, or nothing when the figure shown stays the same. */
function difference(now?: number | null, before?: number | null) {
  if (!valid(now) || !valid(before)) return null;
  const change = Number((now - before).toFixed(1));
  return change ? <small>{(change > 0 ? '+' : '−') + written(Math.abs(change), 1)}</small> : null;
}

/** A player's career per battle mode, from ThunderSkill (/api/player-stats). */
export function CareerStats({ nickname }: { nickname: string }) {
  // Keying the request view removes the previous player's figures before the next request.
  return nickname ? <CareerRequest key={nickname} nickname={nickname} /> : null;
}

function CareerRequest({ nickname }: { nickname: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    void (async () => {
      let next: State = { status: 'unavailable' };
      try {
        const response = await fetch(`/api/player-stats?${new URLSearchParams({ nickname })}`, {
          credentials: 'omit', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        });
        const data = await response.json();
        // Only the service's own answer says that a player is missing, not any 404.
        if (data?.status === 'not_found' || data?.status === 'busy') next = { status: data.status };
        else if (response.ok && data?.status === 'available' && data.stats?.nickname === nickname && data.stats.modes)
          next = { status: 'available', stats: data.stats, stale: data.stale === true };
      } catch {
        /* unavailable */
      }
      if (!controller.signal.aborted) setState(next);
    })();
    return () => controller.abort();
  }, [nickname, attempt]);

  const stats = state.status === 'available' ? state.stats : null;
  const updated = day(stats?.updatedAt ?? null);
  const rank = stats?.rank ? RANKS[stats.rank] ?? stats.rank : null;
  return (
    <section className="career-stats" aria-label={uiText('生涯统计')} aria-busy={state.status === 'loading'}>
      <h2>
        {uiText('生涯统计')}{' '}
        {(updated || rank) && (
          <small>
            {updated && <>{uiText('数据日期 ')}<time dateTime={stats!.updatedAt!}>{updated}</time></>}
            {updated && rank && ' · '}
            {rank && <>{uiText('ThunderSkill 评级：')}{uiText(rank)}</>}
          </small>
        )}
      </h2>
      <div aria-live="polite">
        {state.status === 'available'
          ? <Career stats={state.stats} stale={state.stale} />
          : <p className="player-note career-notice">{uiText(MESSAGES[state.status])}</p>}
      </div>
      {(state.status === 'busy' || state.status === 'unavailable') && (
        <p className="player-note">
          <button type="button" className="uid-secondary" onClick={() => setAttempt((count) => count + 1)}>{uiText('重试')}</button>
        </p>
      )}
    </section>
  );
}

function Career({ stats, stale }: { stats: PlayerStats; stale: boolean }) {
  const previous = day(stats.previousAt);
  const rows = MODES.map(([key, label]) => {
    const mode: PlayerStatsMode | null | undefined = stats.modes[key];
    return {
      key, label, mode,
      winRate: previous && difference(mode?.winRate, mode?.previousWinRate),
      perDeath: previous && difference(mode?.killsPerDeath, mode?.previousKillsPerDeath),
      perBattle: previous && difference(mode?.killsPerBattle, mode?.previousKillsPerBattle),
    };
  });
  const age = stats.updatedAt ? Date.now() - Date.parse(stats.updatedAt) : 0;
  const years = Math.floor(age / (365.25 * DAY)), months = Math.floor(age / (30.44 * DAY));
  return (
    <>
      {stale && <p className="player-note career-notice">{uiText(`ThunderSkill 暂时无法访问，以下是 ${day(stats.fetchedAt) ?? '—'} 读取的数据。`)}</p>}
      {years >= 1 ? <p className="player-note career-notice">{uiText(`这些数据已有 ${years} 年没有更新，可能与现在差别很大。`)}</p>
        : months >= 1 && <p className="player-note career-notice">{uiText(`这些数据已有 ${months} 个月没有更新，可能与现在有差别。`)}</p>}
      {rows.some(({ mode }) => mode) ? (
        <div className="player-table-wrap">
          <table className="player-table career-table" aria-label={uiText('生涯统计')}>
            <thead>
              <tr>
                <th scope="col">{uiText('模式')}</th>
                <th scope="col">{uiText('对局')}</th>
                <th scope="col">{uiText('胜利')}</th>
                <th scope="col">{uiText('胜率')}</th>
                <th scope="col">{uiText('死亡')}</th>
                <th scope="col">KD</th>
                <th scope="col">{uiText('场均击杀')}</th>
                <th scope="col">{uiText('场均空中击杀')}</th>
                <th scope="col">{uiText('场均地面击杀')}</th>
                <th scope="col">{uiText('每次出击击杀')}</th>
                <th scope="col" title={uiText('ThunderSkill 自己的综合评分，不是 KD')}>{uiText('效率')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, label, mode, ...changes }) => (
                <tr key={key}>
                  <th scope="row">{uiText(label)}</th>
                  <td>{figure(mode ? mode.battles : 0)}</td>
                  <td>{figure(mode?.wins)}</td>
                  <td>{valid(mode?.winRate) ? uiText(`${figure(mode.winRate, 1)}%`) : '—'}{changes.winRate}</td>
                  <td>{figure(mode?.deaths)}</td>
                  <td>{figure(mode?.killsPerDeath, 1)}{changes.perDeath}</td>
                  <td>{figure(mode?.killsPerBattle, 1)}{changes.perBattle}</td>
                  <td>{figure(mode?.airKillsPerBattle, 1)}</td>
                  <td>{figure(mode?.groundKillsPerBattle, 1)}</td>
                  <td>{figure(mode?.killsPerSpawn, 2)}</td>
                  <td>{figure(mode?.efficiency, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="player-note career-notice">{uiText('ThunderSkill 有这名玩家的记录，但其中没有对局数据。')}</p>}
      {rows.some(({ winRate, perDeath, perBattle }) => winRate || perDeath || perBattle) && <p className="player-note">{uiText(`小字是与上一次记录（${previous}）相比的变化。`)}</p>}
      <p className="player-note">{uiText('数据来自第三方网站 ThunderSkill，可能不完整或已经过时，口径与本站按回放统计的战绩不同。')}</p>
      {stats.sourceUrl.startsWith('https://thunderskill.com/') && (
        <p className="player-note official-profile-source">
          <a href={stats.sourceUrl} target="_blank" rel="noopener noreferrer">{uiText('在 ThunderSkill 查看')}<ExternalLink size={12} aria-hidden="true" /></a>
        </p>
      )}
    </>
  );
}
