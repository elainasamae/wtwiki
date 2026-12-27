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
from urllib.parse import quote, unquote, urlencode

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
            if not name:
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


def detail(e, peers):
    v = e.vehicle
    cat, category, _ = CATEGORIES[e.kind]
    name = html.escape(e.name)
    country = e.country
    plain = MARKS.sub('', e.name).strip()
    title = f'{plain}{e.suffix or f"（{country}{e.classification}）"} 战雷数据 | WTWIKI'
    desc = (f"{plain} 是战争雷霆（War Thunder）{country}{category}中的{e.classification}，等级 {v.get('rank', '')}，"
            f"历史模式 BR {v.get('battle_rating_rb', '')}，街机 BR {v.get('battle_rating_ab', '')}。查看研发与购买数据。")
    rows = [('载具名称', e.name), ('国家/阵营', country), ('类型', e.classification), ('等级', v.get('rank')),
            ('街机 BR', v.get('battle_rating_ab')), ('历史 BR', v.get('battle_rating_rb')),
            ('全真 BR', v.get('battle_rating_sb')), ('研发 RP', v.get('research_display')),
            ('购买银狮', v.get('purchase_display'))]
    table = ''.join(f'<tr><th scope="row">{label}</th><td class="unit">{html.escape("免费" if value == "Free" else str(value))}</td></tr>'
                    for label, value in rows if value not in ('', None))
    image = ''
    if v.get('image_url'):
        image = f'<img src="{html.escape(v["image_url"])}" alt="{html.escape(plain)}">'
    related = ''.join([x.link for x in peers[:13] if x.slug != e.slug][:12])
    stats = '<a href="/winrates/">综合胜率统计</a>'
    if e.kind == 'aviation':
        stats = '<a href="/winrates/?view=air">空战系别胜率</a>'
    elif e.kind == 'ground':
        stats = '<a href="/winrates/">陆战系别胜率</a>'
    body = f"""<nav><a href="/">WTWIKI 首页</a> / <a href="/{cat}/">{category}索引</a> / <span class="unit">{name}</span></nav>
<article class="card"><header><h1 class="unit">{name}{html.escape(e.suffix)} <span>战雷数据</span></h1>{image}</header>
<p>{html.escape(desc)}</p><table>{table}</table>
<div class="actions"><a href="{html.escape(e.tree)}">科技树与研发计算器</a>{stats}<a href="/market/">市场行情</a></div>
<h2>同阵营{category}</h2><div class="links">{related}</div></article>"""
    return page(title, desc, ORIGIN + e.path, body)


def index(entries):
    cat, category, measure = CATEGORIES[entries[0].kind]
    count = f'{len(entries)} {measure}'
    subject = '舰艇' if measure == '艘' else category
    title = f'战争雷霆{category}索引'
    description = f'战争雷霆（War Thunder）{category}完整索引，共 {count}，含 BR 与研发数据。'
    links = ''.join(e.link for e in entries)
    body = f"""<nav><a href="/">WTWIKI 首页</a> / {category}索引</nav>
<div class="card"><h1>{title}</h1><p>WTWIKI 收录 {count}{subject}，点击查看等级、BR、研发与购买数据。</p>
<div class="links">{links}</div></div>"""
    return page(title + ' | WTWIKI', description, f'{ORIGIN}/{cat}/', body)


def generate(source, output):
    items = collect(source)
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
        path.write_text(detail(e, peers[e.category, e.code]), encoding='utf8')
        urls.append(ORIGIN + e.path)
    urls.extend(f'{ORIGIN}/{cat}/' for cat in grouped)
    for cat, alias, target in ALIASES:
        target_file = output / cat / (target + '.html')
        alias_file = output / cat / (alias + '.html')
        if target_file.exists() and not alias_file.exists():
            shutil.copyfile(target_file, alias_file)

    header = '<?xml version="1.0" encoding="UTF-8"?>' + '\n'
    ns = 'http://www.sitemaps.org/schemas/sitemap/0.9'
    vehicles = header + f'<urlset xmlns="{ns}">\n' + ''.join(
        f'<url><loc>{html.escape(url)}</loc></url>\n' for url in urls) + '</urlset>\n'
    tools = (source / 'sitemap.xml').read_text(encoding='utf8').replace('https://wtwiki.pw/', ORIGIN + '/')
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
    args = parser.parse_args()
    if args.stage:
        source = args.source.resolve(strict=True)
        args.stage.mkdir()
        generate(source, args.stage)
        validate(source, args.stage)
        return
    # Keep the existing scheduled regeneration interface. Build on the same filesystem.
    import fcntl
    with open('/run/wt-release.lock', 'r') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        source = args.source.resolve(strict=True)
        output = Path(tempfile.mkdtemp(prefix='.wtwiki-seo-', dir=LIVE.parent))
        output.chmod(0o755)
        generate(source, output)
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
