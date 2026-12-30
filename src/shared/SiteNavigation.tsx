import { localizedSiteHref, uiText } from './site-language';

type NavItem = { id: string; href: string; label: string };
type NavGroup = { id: string; title: string; links: readonly NavItem[] };

// Unified navigation structure shared identically by the desktop sidebar and mobile menu.
const homeLink: NavItem = { id: 'home', href: '/', label: '首页' };
const navGroups: readonly NavGroup[] = [
  {
    id: 'vehicles',
    title: '载具与数据',
    links: [
      { id: 'tree', href: '/tree/', label: '科技树' },
      { id: 'models', href: '/models/', label: '载具模型' },
      { id: 'paint', href: '/paint/', label: '涂装工坊' },
      { id: 'gamedata', href: '/gamedata/', label: '拆包数据' },
    ],
  },
  {
    id: 'battles',
    title: '战绩与对局',
    links: [
      { id: 'replays', href: '/replays/', label: '战斗回放' },
      { id: 'winrates', href: '/winrates/', label: '胜率统计' },
      { id: 'map', href: '/map/', label: '战场地图' },
      { id: 'blacklist', href: '/blacklist/', label: 'UID 黑名单' },
    ],
  },
  {
    id: 'sim',
    title: '模拟与行情',
    links: [
      { id: 'missiles', href: '/missiles/', label: '导弹弹道' },
      { id: 'market', href: '/market/', label: '市场行情' },
      { id: 'account', href: '/account/', label: '账户' },
    ],
  },
];

// Sub-routes highlight their parent entry in the navigation.
const parents: Record<string, string> = {
  '/player/': '/replays/',
  '/missiles/3d/': '/missiles/',
};

export function SiteNavigation({ current, className = '', showFeedback = false }: {
  current: string;
  className?: string;
  showFeedback?: boolean;
}) {
  const active = parents[current] ?? current;
  return (
    <nav aria-label={uiText('页面导航')} className={`site-nav ${className}`}>
      <a
        href={localizedSiteHref(homeLink.href)}
        data-nav={homeLink.id}
        aria-current={active === homeLink.href ? 'page' : undefined}
      >
        <span className="site-nav-label">{uiText(homeLink.label)}</span>
      </a>
      {navGroups.map((group) => (
        <div className="site-nav-group" key={group.id} data-nav-group={group.id}>
          <div className="site-nav-group-title" aria-hidden="true">
            {uiText(group.title)}
          </div>
          {group.links.map((item) => (
            <a
              key={item.href}
              href={localizedSiteHref(item.href)}
              data-nav={item.id}
              aria-current={active === item.href ? 'page' : undefined}
            >
              <span className="site-nav-label">{uiText(item.label)}</span>
            </a>
          ))}
        </div>
      ))}
      {showFeedback && (
        <a
          className="site-mobile-feedback"
          data-nav="feedback"
          href={localizedSiteHref('/feedback/')}
          aria-current={current === '/feedback/' ? 'page' : undefined}
        >
          <span className="site-nav-label">{uiText('反馈')}</span>
        </a>
      )}
    </nav>
  );
}
