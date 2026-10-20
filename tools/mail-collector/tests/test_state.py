# 상태 파일(명세 §4) — 임시 폴더만.
import tempfile
import unittest
from pathlib import Path

from mailcollector.state import load_state, save_state


class StateTest(unittest.TestCase):
    def test_missing(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(load_state(Path(d) / 'state.json'), ({'folders': {}}, None))

    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'sub' / 'state.json'
            s = {'folders': {'INBOX': {'uidvalidity': 3, 'last_uid': 9, 'retry': {'4': 1}}}}
            save_state(p, s)
            self.assertEqual(load_state(p), (s, None))
            self.assertEqual([x.name for x in p.parent.iterdir()], ['state.json'])

    def test_broken_is_kept_aside(self):
        for content in ('{깨짐', '[]', '{"folders": 3}'):
            with tempfile.TemporaryDirectory() as d:
                p = Path(d) / 'state.json'
                p.write_text(content, encoding='utf-8')
                state, warning = load_state(p)
                self.assertEqual(state, {'folders': {}})
                self.assertTrue(warning)
                kept = [x for x in Path(d).iterdir() if x.name.startswith('state.json.broken-')]
                self.assertEqual(len(kept), 1, content)
                self.assertEqual(kept[0].read_text(encoding='utf-8'), content)


if __name__ == '__main__':
    unittest.main()
