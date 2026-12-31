import { VehicleDirectoryLinks } from '../shared/VehicleDirectoryLinks';
import { mountFinder } from '../shared/vehicle-finder';
import '../shared/player-tools.css';
import { addSiteMessages, localizedSiteHref, siteLanguage, uiText } from '../shared/site-language';
import { StrictMode, useEffect, useRef, useSyncExternalStore } from 'react';
import { renderSite } from '../shared/render-site';
import { ArrowUpRight, Crosshair, Database, Film, Map as MapIcon, Paintbrush, Radar, ShieldCheck, UserRound } from 'lucide-react';
import { SiteHeader } from '../shared/SiteHeader';
import { GainersTile, MarketTile, TreeTile, VehiclesTile, WinratesTile } from './overview';
import './styles.css';

// The tools without live figures; the others have a tile of their own above.
const tools = [
  { href: '/replays/', title: '战斗回放', description: '战绩查询、战斗回放与载具击杀统计', icon: Film },
  { href: '/map/', title: '战场地图', description: '陆战地图、占领据点、出生点与网格', icon: MapIcon },
  { href: '/missiles/', title: '导弹弹道', description: '导弹弹道计算、射程对比与三维模拟', icon: Radar },
  { href: '/models/', title: '载具模型', description: '预览地面车辆、飞机和直升机的三维模型', icon: Crosshair },
  // The workshop has Chinese and English editions.
  { href: '/paint/', title: '涂装工坊', description: '在载具三维模型上绘画、贴花，导出涂装包', icon: Paintbrush },
  { href: '/gamedata/', title: '拆包数据', description: '弹药参数、载具数据、飞行模型与爆反', icon: Database },
  { href: '/blacklist/', title: 'UID 黑名单', description: '战雷玩家 UID 查询、名单与添加申请', icon: ShieldCheck },
  { href: '/account/', title: '账户', description: '登录、注册与权限管理', icon: UserRound },
];

/** The market page's own choice of colours for rising and falling prices holds here as well. */
const greenUp = () => {
  try {
    return localStorage.getItem('wt-market-green-up') === 'true';
  } catch {
    return false;
  }
};

/** In other languages the page starts with its own few texts (messages.json); the names and all other texts follow, and
 *  each time it draws itself again (prepareSiteLanguage in site-language.ts). */
const onSiteTexts = (again: () => void) => {
  window.addEventListener('wt-site-texts', again);
  return () => window.removeEventListener('wt-site-texts', again);
};
const siteTexts = () => document.documentElement.dataset.siteTexts;

const FINDER_PLACEHOLDER = '搜索全站载具，支持中文名、绰号和 ID';
const FINDER_PLACEHOLDERS: Record<string, string> = {
  'zh-TW': '搜尋全站載具，支援中文名、綽號與 ID',
  en: 'Find a vehicle by name, nickname or ID',
  ru: 'Поиск техники по названию, прозвищу или ID',
  de: 'Fahrzeug nach Name, Spitzname oder ID suchen',
  fr: 'Rechercher un véhicule par nom, surnom ou ID',
  es: 'Buscar vehículo por nombre, apodo o ID',
  pt: 'Buscar veículo por nome, apelido ou ID',
  pl: 'Szukaj pojazdu po nazwie, przezwisku lub ID',
  ja: '兵器名・通称・ID で検索',
  ko: '차량 이름, 별명 또는 ID로 검색',
};

function HomePage() {
  const texts = useSyncExternalStore(onSiteTexts, siteTexts);
  const finderRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = finderRef.current;
    if (!el) return;
    mountFinder(el);
    if (siteLanguage !== 'zh' && FINDER_PLACEHOLDERS[siteLanguage]) {
      addSiteMessages({ [FINDER_PLACEHOLDER]: FINDER_PLACEHOLDERS[siteLanguage] });
    }
    const input = el.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) return;
    const label = uiText(FINDER_PLACEHOLDER);
    input.placeholder = label;
    input.setAttribute('aria-label', label);
  }, [texts]);
  return (
    <div className={`home-page${greenUp() ? ' green-up' : ''}`}>
      <SiteHeader current="/" />
      <main className="home-main">
        <header className="home-heading">
          <h1>{uiText("战争雷霆中文工具站")}</h1>
          <a
            className="home-source"
            href="https://github.com/elainasamae/wtwiki"
            target="_blank"
            rel="noopener noreferrer"
          >{uiText("GitHub 开源代码")}<ArrowUpRight size={15} aria-hidden="true" /></a>
        </header>
        <div className="home-finder" ref={finderRef} />
        <div className="home-board">
          <MarketTile />
          <GainersTile />
          <TreeTile />
          <WinratesTile />
          <VehiclesTile />
        </div>
        <nav className="home-tools" aria-label={uiText("功能入口")}>
          {tools.map(({ href, title, description, icon: Icon }) => (
            <a key={href} href={localizedSiteHref(href)} aria-label={uiText(title)}>
              <Icon size={20} aria-hidden="true" />
              <b>{uiText(title)}</b>
              <span>{uiText(description)}</span>
            </a>
          ))}
        </nav>
        <VehicleDirectoryLinks home />
      </main>
    </div>
  );
}

renderSite(<StrictMode><HomePage /></StrictMode>);
