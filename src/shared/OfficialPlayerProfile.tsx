import { uiText } from './site-language';
import { useEffect, useState } from 'react';
import { ExternalLink, UserRound } from 'lucide-react';
import { inSiteLanguage, officialSiteUrl } from './official-site';
import './official-player-profile.css';

type Profile = {
  nickname: string;
  avatarUrl: string | null;
  level: number | null;
  squadron: { tag: string; name: string | null; url: string } | null;
  sourceUrl: string;
  fetchedAt: string;
};

function officialUrl(value: unknown, kind: 'avatar' | 'squadron'): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.hostname !== (kind === 'avatar' ? 'avatars.warthunder.com' : 'warthunder.com')) return;
    if (kind === 'avatar' && /^\/img\/[^/]+$/.test(url.pathname) && !url.search) return url.href;
    // The server reads the Chinese page; visitors get the squadron's page in their own language.
    if (kind === 'squadron' && /^\/zh\/community\/claninfo\/[^/]+\/?$/.test(url.pathname) && !url.search) return inSiteLanguage(url.href);
  } catch { /* Ignore malformed upstream links. */ }
}
// Keying the request view removes the previous identity before the next effect runs.
/** `missing`: the page found nothing under this nickname, so without a profile the card would only suggest it exists. */
export function OfficialPlayerProfile({ nickname, missing = false }: { nickname: string; missing?: boolean }) {
  return nickname ? <ProfileRequest key={nickname} nickname={nickname} missing={missing} /> : null;
}

function ProfileRequest({ nickname, missing }: { nickname: string; missing: boolean }) {
  const [state, setState] = useState<{ status: 'loading' | 'available' | 'unavailable'; profile?: Profile }>({ status: 'loading' });
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    void (async () => {
      try {
        const response = await fetch(`/api/player-profile?${new URLSearchParams({ nickname })}`, {
          credentials: 'omit', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        });
        const data = await response.json();
        const profile = data?.profile as Profile | undefined;
        // Never attach a fuzzy/case-folded match to another player's battle records.
        if (!response.ok || data?.status !== 'available' || !profile || profile.nickname !== nickname) throw Error('unavailable');
        if (current) setState({ status: 'available', profile });
      } catch {
        if (current) setState({ status: 'unavailable' });
      }
    })();
    return () => { current = false; controller.abort(); };
  }, [nickname]);

  const profile = state.profile;
  const avatar = officialUrl(profile?.avatarUrl, 'avatar');
  const source = officialSiteUrl(`/community/userinfo/?${new URLSearchParams({ nick: nickname })}`);
  const group = profile?.squadron;
  const squadron = group && typeof group.tag === 'string' && (group.name == null || typeof group.name === 'string')
    ? group : null;
  const squadronUrl = officialUrl(squadron?.url, 'squadron');
  const synced = profile && Number.isFinite(Date.parse(profile.fetchedAt)) ? new Date(profile.fetchedAt) : null;
  // "Not available" next to a nickname that has no battles reads as a fault of the official site.
  if (missing && !profile) return null;
  if (!profile)
    return (
      <p className="official-profile-link" aria-label={uiText("官网公开资料")} aria-busy={state.status === 'loading'}>
        <a href={source} target="_blank" rel="noopener noreferrer">{uiText("查看官网 ")}<ExternalLink size={12} aria-hidden="true" /></a>
      </p>
    );
  return (
    <section className="official-profile" aria-label={uiText("官网公开资料")} aria-busy={state.status === 'loading'}>
      <div className="official-profile-avatar">
        {avatar && !imageFailed ? (
          <img src={avatar} alt={uiText('{0} 的官网头像').replace('{0}', () => nickname)} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
        ) : <UserRound size={32} aria-label={uiText("默认玩家头像")} />}
      </div>
      <div className="official-profile-body">
        <div className="official-profile-heading"><strong>{nickname}</strong><span>{uiText("官网公开资料")}</span></div>
        <div className="official-profile-details" aria-live="polite">
          {state.status === 'loading' && <span>{uiText("正在同步官网资料…")}</span>}
          {state.status === 'unavailable' && <span>{uiText("官网资料暂不可用，不影响本站战绩查询。")}</span>}
          {profile && <>
            <span>{uiText("等级 ")}{uiText(Number.isInteger(profile.level) && profile.level! >= 1 && profile.level! <= 100 ? profile.level : '未公开')}</span>
            <span>{uiText("联队 ")}{squadron && (squadron.tag || squadron.name) ? (
              squadronUrl ? <a href={squadronUrl} target="_blank" rel="noopener noreferrer">{squadron.tag}{squadron.name && squadron.name !== squadron.tag ? ` · ${squadron.name}` : ''}</a> : (squadron.tag || squadron.name)
            ) : uiText('未公开')}</span>
          </>}
        </div>
        <p>{uiText("官网资料与本站保存的战绩口径不同。")}</p>
        <div className="official-profile-source">
          <a href={source} target="_blank" rel="noopener noreferrer">{uiText("查看官网 ")}<ExternalLink size={12} aria-hidden="true" /></a>
          {synced && <span>{uiText("最近同步 ")}<time dateTime={profile!.fetchedAt}>{uiText(synced.toLocaleString('zh-CN'))}</time></span>}
        </div>
      </div>
    </section>
  );
}
