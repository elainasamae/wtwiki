"""Exercise the same vehicle and ranking selection as the assistant, without the model."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'services' / 'chat'))
import chat_server as chat


class ChatResearchTest(unittest.TestCase):
    def test_unknown_class_rankings_do_not_return_other_boards(self):
        with patch.object(chat, '_SITE', ROOT / 'Data'), patch.object(chat, '_feed', return_value={}):
            for label in ('轻型坦克', '防空车'):
                text, link = chat._rates(chat._query(label + '胜率最高的是哪辆？'), True)
                self.assertIn('暂无' + label + '的独立胜率榜', text)
                self.assertFalse(link)

    def test_next_vehicle_and_own_costs_are_distinct(self):
        with patch.object(chat, '_SITE', ROOT / 'Data'):
            for question in ('虎式坦克E型下一辆要研发什么，需要多少研发点？', '虎式 E 型的下一辆要多少银狮？'):
                answer, uid = chat._tree_answer(chat._query(question), True, None)
                self.assertEqual(uid, 'germ_pzkpfw_vi_ausf_b_tiger_iip')
                self.assertIn('虎王预生产型', answer)
                self.assertIn('63,000 RP · 200,000 SL', answer)
                self.assertNotIn('40,000 RP', answer)
            own, uid = chat._tree_answer(chat._query('虎式坦克E型需要多少研发点？'), True, None)
            self.assertEqual(uid, 'germ_pzkpfw_vi_ausf_e_tiger')
            self.assertIn('40,000 RP · 135,000 SL', own)

    def test_premium_ranking_does_not_fall_back_to_the_mbt_list(self):
        entry = dict(id='ussr_bmpt_72', name='BMPT-72', wins=21, games=30, br=12.0)
        stats = {
            'month': '2026-12', 'from': '2026-12-01', 'to': '2026-12-28',
            'premiums': {'vehicles': [entry, dict(entry, id='low', name='Below', br=11.3)]},
            'tanks': {'vehicles': [dict(entry, id='regular', name='Regular')]},
        }
        with patch.object(chat, '_SITE', ROOT / 'Data'), patch.object(chat, '_feed', return_value=stats):
            for q in ('金币车辆胜率排行', 'BMPT-72 的胜率是多少？'):
                text, link = chat._rates(chat._query(q), True)
                self.assertIn('BMPT-72', text)
                self.assertIn('70.0%', text)
                self.assertNotIn('Below', text)
                self.assertNotIn('Regular', text)
                self.assertIn('/winrates/?view=tanks', link)


if __name__ == '__main__':
    unittest.main()
