import { siteLanguage } from './site-language';
import './vehicle-directory.css';

const categories = [
  ['ground', '陆战载具', 'Ground vehicles'],
  ['air', '空战载具', 'Aircraft'],
  ['helicopter', '直升机', 'Helicopters'],
  ['ship', '蓝水舰队', 'Bluewater fleet'],
  ['boat', '近海舰队', 'Coastal fleet'],
] as const;
const popular = [
  ['/ground/Tiger_II', 'Tiger II'],
  ['/ground/M1A2_Abrams', 'M1A2 Abrams'],
  ['/air/F-15E', 'F-15E'],
  ['/air/F-16CM', 'F-16CM'],
  ['/air/Su-27', 'Su-27'],
  ['/helicopter/Mi-24V', 'Mi-24V'],
] as const;
const categoryPath: Record<string, string> = { ground: 'ground', aviation: 'air', helicopter: 'helicopter', ship: 'ship', boat: 'boat' };
const chinese = siteLanguage === 'zh' || siteLanguage === 'zh-TW';

/** Stable canonical directory links available in both the HTML fallback and the mounted application. */
export function VehicleDirectoryLinks({ home = false, country, type }: {home?: boolean; country?: string; type?: string}) {
  const current = type && categoryPath[type];
  return <section className="vehicle-directory-links" aria-label={chinese ? '游戏载具资料' : 'In-game vehicle directory'}>
    {home && <><h2>{chinese ? '关于 WTWIKI' : 'About WTWIKI'}</h2><p>{chinese
      ? 'WTWIKI 是面向战争雷霆（War Thunder）玩家的非官方游戏数据工具站。你可以按国家、载具类型、研发等级与战斗权重（BR）浏览科技树，在载具资料页对照游戏内机动、装甲、防护、武装与研发费用，使用研发计算器规划路线，也可查询战斗回放、玩家数据、胜率和市场行情。各项数据以游戏版本和已收录资料为准。'
      : 'WTWIKI is an independent community resource for War Thunder. Browse vehicles by nation, rank and battle rating (BR), compare in-game mobility, protection, armament and research costs, plan research routes, and explore replays, player statistics, win rates and market listings. Figures depend on the game version and available data.'}</p></>}
    <h2>{chinese ? '载具分类索引' : 'Vehicle directory (Chinese)'}</h2>
    <nav aria-label={chinese ? '载具分类' : 'Vehicle categories'}>
      {country && current && <a href={`/${current}/#nation-${encodeURIComponent(country)}`}>{chinese ? '当前系别载具资料' : 'Browse this nation'}</a>}
      {categories.map(([url, zh, en]) => <a href={`/${url}/`} key={url}>{chinese ? zh : en}</a>)}
    </nav>
    <h2>{chinese ? '热门载具资料' : 'Popular vehicle profiles'}</h2>
    <nav aria-label={chinese ? '热门载具' : 'Popular vehicles'}>{popular.map(([url, name]) => <a href={url} key={url}>{name}</a>)}</nav>
  </section>;
}
