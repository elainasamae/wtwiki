import { useEffect, useState } from 'react';
import { canQueryPlayers } from '../player/access';
import { localizedSiteHref, uiText } from './site-language';
import './stats-tabs.css';

// The win-rate pages share one header entry: nation win rates and one player's vehicle statistics.
const tabs = [
  ['/winrates/', '各系胜率'],
  ['/player/', '玩家数据'],
] as const;

export function StatsTabs({ current }: { current: (typeof tabs)[number][0] }) {
  const [allowed, setAllowed] = useState(current === '/player/');
  useEffect(() => {
    if (current !== '/player/') void canQueryPlayers().then(setAllowed);
  }, [current]);
  return (
    <nav className="stats-tabs" aria-label={uiText("胜率统计")}>
      {tabs.map(([href, label]) => (href !== '/player/' || allowed) && (
        <a key={href} href={localizedSiteHref(href)} aria-current={current === href ? 'page' : undefined}>
          {uiText(label)}
        </a>
      ))}
    </nav>
  );
}
