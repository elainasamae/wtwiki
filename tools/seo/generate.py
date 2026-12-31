"""Build the public WTWIKI vehicle directory, preserving the existing URL scheme."""
import argparse
import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, unquote, urlencode, urlsplit

SOURCE = Path('/var/www/war-thunder-tech-tree/current')
LIVE = Path('/var/www/wtwiki-seo')
ORIGIN = 'https://wtwikiapp.com'
CATEGORIES = {
    'ground': ('ground', '陆战载具', '辆'),
    'aviation': ('air', '空战载具', '架'),
    'helicopter': ('helicopter', '直升机', '架'),
    'ship': ('ship', '蓝水舰队', '艘'),
    'boat': ('boat', '近海舰队', '艘'),
}
ALIASES = [('air', 'F-16C_Block_50', 'F-16CM'), ('ground', '虎王II_(H)', 'Tiger_II'),
           ('air', 'A6M5_乙', 'A6M5_Otsu')]
# Same unicode ranges as /fonts/vehicle-names.css. Browser titles and alt text have no web font.
MARKS = re.compile(r'[\u22c4-\u22f1\u2409-\u2422\u2509-\u25ee\u2622\uf059]')
VARIANTS = {'fw_190a_8_mistel': 'Fw 190 A-8', 'ju_88g_1_mistel': 'Ju 88 G-1'}


@dataclass
class Entry:
    kind: str
    code: str
    country: str
    vehicle: dict
    slug: str
    suffix: str = ''

    @property
    def name(self):
        return self.vehicle['vehicle']

    @property
    def unit(self):
        return self.vehicle['unit_id']

    @property
    def category(self):
        return CATEGORIES[self.kind][0]

    @property
    def classification(self):
        cls = self.vehicle.get('classification') or {}
        return cls.get('name_zh') or cls.get('name') or CATEGORIES[self.kind][1]

    @property
    def path(self):
        return f'/{self.category}/{quote(self.slug)}'

    @property
    def link(self):
        return f'<a class="unit" href="{self.path}">{html.escape(self.name + self.suffix)}</a>'

    @property
    def nation_path(self):
        return f"/{self.category}/#nation-{quote(self.code)}"

    @property
    def tree(self):
        return '/tree/?' + urlencode(dict(country=self.code, type=self.kind, vehicle=self.unit))


def collect(source):
    entries, used = [], set()
    # Keep the old traversal, punctuation removal, and collision order. Only link text changes.
    for path in sorted(source.glob('*-*.json')):
        if path.stem.split('-')[-1] not in CATEGORIES:
            continue
        data = json.loads(path.read_text(encoding='utf8'))
        kind = data.get('vehicle_type')
        if kind not in CATEGORIES:
            continue
        category = CATEGORIES[kind][0]
        for vehicle in data['vehicles']:
            name = vehicle.get('vehicle')
            if not name or name.strip().casefold() == 'optimering':
                continue
            slug = re.sub(r'[\\/:*?"<>|#%]+', '', name.strip().replace(' ', '_'))
            if (category, slug.lower()) in used:
                candidate = f"{slug}_({data['country']})"
                if (category, candidate.lower()) in used:
                    candidate = f"{slug}_({vehicle['unit_id']})"
                slug = candidate
            if not slug or (category, slug.lower()) in used or '/' in slug or '\\' in slug:
                raise ValueError(f'Ambiguous vehicle URL: {slug}')
            used.add((category, slug.lower()))
            entries.append(Entry(kind, data['country_code'], data['country'], vehicle, slug))
    if {e.kind for e in entries} != set(CATEGORIES):
        raise ValueError('Incomplete vehicle data')
    duplicates = defaultdict(list)
    for e in entries:
        duplicates[e.kind, e.name].append(e)
    for group in duplicates.values():
        if len(group) == 1:
            continue
        countries = Counter(e.country for e in group)
        classes = Counter((e.country, e.classification) for e in group)
        for e in group:
            parts = [e.country]
            if countries[e.country] > 1:
                if classes[e.country, e.classification] == 1:
                    parts.append(e.classification)
                elif e.unit in VARIANTS:
                    parts.append(VARIANTS[e.unit])
                elif e.vehicle.get('tree_section') == 'researchable':
                    parts.append('研发版')
                else:
                    parts.append({'special': '特殊版', 'premium': '高级版'}.get(e.vehicle.get('premium_kind'), e.unit))
            e.suffix = '（' + ' · '.join(parts) + '）'
        labels = Counter(e.suffix for e in group)
        for e in group:
            if labels[e.suffix] > 1:
                e.suffix = f'（{e.country} · {e.unit}）'
    return entries


CSS = """
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;background:#f4f6f8;color:#17202a;margin:0;line-height:1.55}
main{max-width:920px;margin:auto;padding:28px 18px 60px;overflow-wrap:anywhere}
a{color:#1957bd;text-decoration:none}a:hover{text-decoration:underline}nav{margin-bottom:16px;color:#566779}
.card{background:white;border:1px solid #e3e8ef;border-radius:18px;padding:clamp(16px,3vw,26px);box-shadow:0 10px 30px rgba(20,40,80,.06)}
.unit{font-family:var(--vehicle-name-font,system-ui,sans-serif)}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
h1{font-size:clamp(23px,4vw,32px);line-height:1.3;margin:0;text-wrap:balance}h1 span{white-space:nowrap}h2{font-size:19px;margin:22px 0 8px}
img{display:block;width:auto;height:auto;max-width:100%;max-height:90px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px;border-bottom:1px solid #e8edf3}th{color:#53667c;width:38%}
.links{display:flex;gap:6px 14px;flex-wrap:wrap;margin:0}.links a{padding:4px 0;max-width:100%}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:20px 0}
.actions a:first-child{padding:9px 14px;background:#1957bd;border-radius:9px;color:white}
section{scroll-margin-top:20px}caption{text-align:left;font-weight:600;padding:12px 0 4px}.note{color:#53667c;font-size:.9rem}.nation-nav{margin:16px 0}
@media(max-width:550px){main{padding:16px 10px 36px}header{gap:8px}header h1{flex:1 1 155px}img{max-width:100px}th,td{padding:7px 4px}.actions a:first-child{width:100%;text-align:center}}
"""


def page(title, description, canonical, body):
    title, description = (html.escape(MARKS.sub('', s)) for s in (title, description))
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" content="{description}">
<link rel="canonical" href="{canonical}"><meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="website"><meta property="og:site_name" content="WTWIKI"><meta property="og:title" content="{title}">
<meta property="og:description" content="{description}"><meta property="og:url" content="{canonical}">
<link rel="stylesheet" href="/fonts/vehicle-names.css"><style>{CSS}</style></head>
<body><main>{body}</main></body></html>"""


def display_value(value):
    if value is None or isinstance(value, bool):
        return ''
    if isinstance(value, (str, int, float)):
        value = str(value).strip()
        return '' if value.lower() in ('', '-', '—', 'null', 'n/a', 'unknown') else value
    if isinstance(value, dict):
        low, high = display_value(value.get('minimum')), display_value(value.get('maximum'))
        return f'{low}–{high}' if low and high and low != high else low or high
    return ''


def mode_value(value, mode='rb'):
    if not isinstance(value, dict):
        return display_value(value)
    result = display_value(value.get(mode)) or display_value(value)
    unit = display_value(value.get('unit'))
    return f'{result} {unit}' if result and unit else result


def labelled_rows(fields):
    return ''.join(f'<tr><th scope="row">{html.escape(label)}</th><td>{html.escape(value)}</td></tr>'
                   for label, raw in fields if (value := display_value(raw)))


def specification_rows(e, spec):
    # Only publish values in the existing in-game catalogue. Never infer missing fields.
    mobility, protection, armament = [], [], []
    if e.kind == 'ground':
        for label, field in [('前进速度（历史）', 'forward_speed'), ('倒车速度（历史）', 'reverse_speed'),
                             ('功重比（历史）', 'power_to_weight'), ('发动机功率（历史）', 'engine_power'),
                             ('重量（历史）', 'weight')]:
            mobility.append((label, mode_value(spec.get(field))))
        armor = spec.get('protection') or {}
        for label, field in [('车体装甲（游戏内）', 'hull'), ('炮塔装甲（游戏内）', 'turret'), ('乘员数量', 'crew')]:
            protection.append((label, armor.get(field)))
        gun = spec.get('main_gun') or {}
        armament += [('主武器（游戏内）', gun.get('name_zh') or gun.get('name')), ('备弹量（游戏内）', gun.get('ammunition'))]
        reload = spec.get('reload') or {}
        for label, key in [('基础装填时间（游戏内）', 'basic'), ('王牌装填时间（游戏内）', 'aces')]:
            value = display_value(reload.get(key))
            if value:
                armament.append((label, f'{value} {reload.get("unit", "s")}'))
    elif e.kind in ('aviation', 'helicopter'):
        for label, field in [('最高速度（历史）', 'maximum_speed'), ('爬升率（历史）', 'climb_rate'),
                             ('转弯时间（历史）', 'turn_time'), ('基础重量（历史）', 'base_weight'),
                             ('实用升限', 'max_altitude'), ('发动机', 'engine'), ('翼展', 'wingspan'),
                             ('旋翼直径', 'rotor_diameter')]:
            mobility.append((label, mode_value(spec.get(field))))
        protection.append(('乘员数量', spec.get('crew')))
    else:
        for label, field in [('前进速度（历史）', 'forward_speed'), ('倒车速度（历史）', 'reverse_speed'), ('排水量', 'displacement')]:
            mobility.append((label, mode_value(spec.get(field))))
        protection += [('乘员数量', spec.get('crew')), ('舱段数量', spec.get('sections'))]
        parts = {'Hull': '船体', 'Superstructure': '上层建筑', 'Citadel': '核心区', 'Main fire tower': '主炮塔'}
        for part in spec.get('armour') or []:
            if isinstance(part, dict) and part.get('part') and part.get('value'):
                protection.append((f'{parts.get(part["part"], part["part"])}装甲（游戏内）', part['value']))
    for gun in spec.get('armament') or []:
        if not isinstance(gun, dict):
            continue
        name = display_value(gun.get('name_zh') or gun.get('name'))
        if not name:
            continue
        count = display_value(gun.get('count') or gun.get('mounts'))
        ammo = display_value(gun.get('ammunition'))
        armament.append(('固定武装（游戏内）', f'{name}' + (f' × {count}' if count else '') + (f'，备弹 {ammo}' if ammo else '')))
    return [('机动性能', mobility), ('防护与乘员', protection), ('火力配置', armament)]


def related_entries(e, peers):
    def number(v):
        try:
            return float(v)
        except (TypeError, ValueError):
            return 999.0
    rank, br = number(e.vehicle.get('rank_number')), number(e.vehicle.get('battle_rating_rb'))
    return sorted((x for x in peers if x.unit != e.unit), key=lambda x: (
        abs(number(x.vehicle.get('rank_number')) - rank),
        abs(number(x.vehicle.get('battle_rating_rb')) - br),
        x.classification != e.classification, x.name, x.slug))[:12]


def detail(e, peers, spec=None):
    v, spec = e.vehicle, spec or {}
    cat, category, _ = CATEGORIES[e.kind]
    name, country = html.escape(e.name), e.country
    plain = MARKS.sub('', e.name).strip()
    title = f'{plain}{e.suffix or f"（{country}{e.classification}）"} 战雷数据 | WTWIKI'
    overview = [f"{plain} 是战争雷霆（War Thunder）{country}{category}中的{e.classification}"]
    for label, field in [('等级', 'rank'), ('历史模式 BR', 'battle_rating_rb'), ('街机 BR', 'battle_rating_ab')]:
        if value := display_value(v.get(field)):
            overview.append(f'{label} {value}')
    desc = '，'.join(overview) + '。查看游戏载具参数及研发数据。'
    rows = [('载具名称', e.name), ('国家/阵营', country), ('类型', e.classification), ('等级', v.get('rank')),
            ('街机 BR', v.get('battle_rating_ab')), ('历史 BR', v.get('battle_rating_rb')),
            ('全真 BR', v.get('battle_rating_sb')), ('研发 RP', v.get('research_display')),
            ('购买银狮', v.get('purchase_display'))]
    table = labelled_rows([(label, '免费' if value == 'Free' else value) for label, value in rows])
    sections = []
    for heading, fields in specification_rows(e, spec):
        rendered = labelled_rows(fields)
        if rendered:
            sections.append(f'<section><h2>{heading}</h2><table>{rendered}</table></section>')
    game_details = ''.join(sections) or '<p class="note">该载具的详细游戏参数暂未收录，BR 与研发数据仍可查阅。</p>'
    summary = []
    prereq = display_value(v.get('requirement_name'))
    if prereq:
        summary.append(f'科技树前置载具为 {prereq}。')
    section = v.get('tree_section')
    if section == 'researchable':
        summary.append('属于常规研发科技树，可结合前置等级与研发费用规划解锁路线。')
    elif v.get('premium_kind') == 'premium':
        summary.append('属于高级载具，获取方式与常规研发载具不同。')
    speed = mode_value(spec.get('maximum_speed') if e.kind in ('aviation', 'helicopter') else spec.get('forward_speed'))
    if speed:
        summary.append(f'游戏历史模式的速度数据为 {speed}；实际表现随改装和战斗模式而变化。')
    extra = '<p>' + html.escape(''.join(summary)) + '</p>' if summary else ''
    image = f'<img src="{html.escape(v["image_url"])}" alt="{html.escape(plain)}">' if v.get('image_url') else ''
    related = ''.join(x.link for x in related_entries(e, peers))
    stats = '<a href="/winrates/?view=air">空战系别胜率</a>' if e.kind == 'aviation' else '<a href="/winrates/">综合胜率统计</a>'
    source_note = '参数来自 WTWIKI 已收录的战争雷霆游戏数据，不代表现实载具性能；缺失字段不作推测。'
    body = f"""<nav><a href="/">WTWIKI 首页</a> / <a href="/{cat}/">{category}索引</a> / <a href="{e.nation_path}">{html.escape(country)}</a> / <span class="unit">{name}</span></nav>
<article class="card"><header><h1 class="unit">{name}{html.escape(e.suffix)} <span>战雷数据</span></h1>{image}</header>
<p>{html.escape(desc)}</p>{extra}<h2>基础参数与研发</h2><table>{table}</table>{game_details}
<p class="note">{source_note}</p>
<div class="actions"><a href="{html.escape(e.tree)}">科技树与研发计算器</a>{stats}<a href="/market/">市场行情</a></div>
<h2>同阵营、相近等级载具</h2><div class="links">{related}</div></article>"""
    return page(title, desc, ORIGIN + e.path, body)


def index(entries):
    cat, category, measure = CATEGORIES[entries[0].kind]
    count = f'{len(entries)} {measure}'
    title = f'战争雷霆{category}索引'
    description = f'战争雷霆（War Thunder）{category}完整索引，共 {count}，含 BR、研发与游戏载具参数。'
    countries = defaultdict(list)
    for e in entries:
        countries[e.code].append(e)
    navigation = ''.join(f'<a href="#nation-{quote(code)}">{html.escape(group[0].country)}</a>' for code, group in countries.items())
    sections = []
    for code, group in countries.items():
        links = ''.join(e.link for e in sorted(group, key=lambda e: (e.vehicle.get('rank_number') or 0, e.name)))
        sections.append(f'<section id="nation-{quote(code)}"><h2>{html.escape(group[0].country)} · {len(group)} {measure}</h2><div class="links">{links}</div></section>')
    body = f"""<nav><a href="/">WTWIKI 首页</a> / {category}索引</nav>
<div class="card"><h1>{title}</h1><p>WTWIKI 收录 {count}游戏载具，按国家/阵营浏览，点击查看等级、BR、研发、购买和实质游戏参数。</p>
<nav class="links nation-nav" aria-label="国家与阵营">{navigation}</nav>{''.join(sections)}</div>"""
    return page(title + ' | WTWIKI', description, f'{ORIGIN}/{cat}/', body)


def read_specifications(source, explicit=None):
    candidates = [explicit] if explicit else [source / '.wtwiki-vehicle-data' / 'data' / 'vehicle-specifications.json',
                                          source / '.wtwiki-vehicle-data' / 'vehicle-specifications.json',
                                          source / 'vehicle-specifications.json']
    for candidate in candidates:
        if candidate and candidate.is_file():
            data = json.loads(candidate.read_text(encoding='utf8'))
            vehicles = data.get('vehicles')
            if isinstance(vehicles, dict) and vehicles:
                return vehicles
    raise FileNotFoundError('The matching vehicle-specifications.json is required; pass --specifications for split storage.')


def clean_tools_sitemap(source):
    root = ET.parse(source / 'sitemap.xml').getroot()
    namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9'
    seen, urls = set(), []
    for node in root.findall('.//{*}url'):
        loc = node.find('{*}loc')
        if loc is None or not loc.text:
            continue
        u = urlsplit(loc.text.strip())
        if u.hostname not in ('wtwiki.pw', 'wtwikiapp.com') or u.query or u.fragment:
            continue
        path = u.path.rstrip('/') + '/'
        # Unprefixed pages are legitimate self-canonical Simplified Chinese editions;
        # only remove duplicate/non-canonical forms, not the Chinese edition itself.
        canonical = ORIGIN + path
        if canonical in seen:
            continue
        seen.add(canonical)
        urls.append(canonical)
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + f'<urlset xmlns="{namespace}">\n' + ''.join(
        f'<url><loc>{html.escape(url)}</loc></url>\n' for url in urls) + '</urlset>\n'


def generate(source, output, specifications=None):
    items = collect(source)
    specs = read_specifications(source, specifications)
    grouped, peers = defaultdict(list), defaultdict(list)
    for e in items:
        grouped[e.category].append(e)
        peers[e.category, e.code].append(e)
    urls = []
    for cat, group in grouped.items():
        (output / cat).mkdir()
        if len({e.name + e.suffix for e in group}) != len(group):
            raise ValueError(f'Duplicate labels in {cat}')
        (output / cat / 'index.html').write_text(index(group), encoding='utf8')
    for e in items:
        path = output / e.category / (e.slug + '.html')
        path.write_text(detail(e, peers[e.category, e.code], specs.get(e.unit)), encoding='utf8')
        urls.append(ORIGIN + e.path)
    urls.extend(f'{ORIGIN}/{cat}/' for cat in grouped)
    urls = list(dict.fromkeys(urls))
    for cat, alias, target in ALIASES:
        target_file = output / cat / (target + '.html')
        alias_file = output / cat / (alias + '.html')
        if target_file.exists() and not alias_file.exists():
            shutil.copyfile(target_file, alias_file)

    header = '<?xml version="1.0" encoding="UTF-8"?>' + '\n'
    ns = 'http://www.sitemaps.org/schemas/sitemap/0.9'
    vehicles = header + f'<urlset xmlns="{ns}">\n' + ''.join(
        f'<url><loc>{html.escape(url)}</loc></url>\n' for url in urls) + '</urlset>\n'
    tools = clean_tools_sitemap(source)
    site = header + f'<sitemapindex xmlns="{ns}">\n' + ''.join(
        f'<sitemap><loc>{ORIGIN}/sitemap-{name}.xml</loc></sitemap>\n'
        for name in ('tools', 'vehicles')) + '</sitemapindex>\n'
    for name, content in [('sitemap.xml', site), ('sitemap-vehicles.xml', vehicles), ('sitemap-tools.xml', tools)]:
        (output / name).write_text(content, encoding='utf8')
    return items


def validate(source, output):
    for file in ('fonts/vehicle-names.css', 'fonts/wt-symbol.woff2'):
        if not (source / file).is_file():
            raise FileNotFoundError(file)
    for name in ('sitemap.xml', 'sitemap-tools.xml', 'sitemap-vehicles.xml'):
        entries = ET.parse(output / name).findall('.//{*}loc')
        if len({e.text for e in entries}) != len(entries):
            raise ValueError(f'Duplicate URLs in {name}')
        if not entries or any(not e.text.startswith(ORIGIN + '/') for e in entries):
            raise ValueError(f'Invalid sitemap: {name}')
        for entry in entries:
            url = entry.text
            path = unquote(url[len(ORIGIN) + 1:])
            if name == 'sitemap.xml':
                file = output / path
            elif name == 'sitemap-vehicles.xml':
                file = output / (path + ('index.html' if path.endswith('/') else '.html'))
                if f'rel="canonical" href="{url}"' not in file.read_text(encoding='utf8'):
                    raise ValueError(f'Wrong canonical for {path}')
            else:
                file = source / (path + ('index.html' if not path or path.endswith('/') else ''))
            if not file.is_file():
                raise FileNotFoundError(file)
        print(name, len(entries))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--stage', type=Path, help='Generate a new directory without publishing')
    parser.add_argument('--specifications', type=Path, help='Matching game vehicle specifications JSON when stored separately')
    args = parser.parse_args()
    if args.stage:
        source = args.source.resolve(strict=True)
        args.stage.mkdir()
        generate(source, args.stage, args.specifications)
        validate(source, args.stage)
        return
    # Keep the existing scheduled regeneration interface. Build on the same filesystem.
    import fcntl
    with open('/run/wt-release.lock', 'r') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        source = args.source.resolve(strict=True)
        output = Path(tempfile.mkdtemp(prefix='.wtwiki-seo-', dir=LIVE.parent))
        output.chmod(0o755)
        generate(source, output, args.specifications)
        validate(source, output)
        subprocess.run(['restorecon', '-R', output], check=True)
        if LIVE.is_dir():
            subprocess.run(['mv', '--exchange', '--no-copy', '-T', output, LIVE], check=True)
            shutil.rmtree(output)
        else:
            os.rename(output, LIVE)
        subprocess.run(['restorecon', '-R', LIVE], check=True)


if __name__ == '__main__':
    main()
