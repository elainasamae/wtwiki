"""Regression checks for the public vehicle directory and sitemap."""
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from generate import Entry, clean_tools_sitemap, detail, related_entries, read_specifications


def item(unit, rank, br, name=None):
    return Entry('ground', 'germany', '德国', {
        'vehicle': name or unit, 'unit_id': unit, 'rank': str(rank), 'rank_number': rank,
        'battle_rating_rb': str(br), 'classification': {'name_zh': '轻型坦克'}
    }, unit)


class SeoTests(unittest.TestCase):
    def test_related_same_rank_and_safe_text(self):
        current, far, near = item('test', 4, 6.7, '<Name>'), item('far', 1, 1.0), item('near', 4, 6.3)
        self.assertEqual(related_entries(current, [current, far, near]), [near, far])
        content = detail(current, [current, near], {'forward_speed': {'rb': 42, 'unit': 'km/h'}, 'protection': {'crew': 4}})
        self.assertIn('&lt;Name&gt;', content)
        self.assertIn('42 km/h', content)
        self.assertIn('/ground/near', content)
        self.assertIn('战争雷霆游戏数据', content)
        self.assertNotIn('<Name>', content)

    def test_sitemap_dedup_preserves_canonical_zh(self):
        with tempfile.TemporaryDirectory(prefix='wtwiki-seo-fixture-') as temp:
            source = Path(temp)
            (source/'sitemap.xml').write_text("""<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
             <url><loc>https://wtwiki.pw/tree</loc></url>
             <url><loc>https://wtwikiapp.com/tree/</loc></url>
             <url><loc>https://wtwikiapp.com/en/tree/</loc></url>
             <url><loc>https://wtwikiapp.com/tree/?lang=en</loc></url>
             </urlset>""", encoding='utf8')
            locations = [node.text for node in ET.fromstring(clean_tools_sitemap(source)).findall('.//{*}loc')]
            self.assertEqual(locations, ['https://wtwikiapp.com/tree/', 'https://wtwikiapp.com/en/tree/'])

    def test_split_storage_matches_release(self):
        with tempfile.TemporaryDirectory(prefix='wtwiki-seo-fixture-') as temp:
            source = Path(temp)
            (source/'.wtwiki-vehicle-data'/'data').mkdir(parents=True)
            (source/'vehicle-specifications.json').write_text(json.dumps({'vehicles': {'stale': {}}}), encoding='utf8')
            (source/'.wtwiki-vehicle-data'/'data'/'vehicle-specifications.json').write_text(json.dumps({'vehicles': {'matching': {}}}), encoding='utf8')
            self.assertEqual(read_specifications(source), {'matching': {}})

if __name__ == '__main__':
    unittest.main()
