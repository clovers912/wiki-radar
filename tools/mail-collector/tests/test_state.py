# 상태 파일(명세 §4) — 임시 폴더만.
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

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

    def test_replace_retries_while_file_is_held(self):
        # 백신 등이 state.json 을 잠깐 잡고 있으면 윈도우가 교체를 거부한다 — 잠시 뒤 다시 시도한다
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'state.json'
            real = os.replace
            calls = []

            def flaky(src, dst):
                calls.append(1)
                if len(calls) <= 2:
                    raise PermissionError(5, '액세스가 거부되었습니다')
                return real(src, dst)

            s = {'folders': {'INBOX': {'uidvalidity': 1, 'last_uid': 2, 'retry': {}}}}
            with mock.patch('mailcollector.state.os.replace', side_effect=flaky), \
                    mock.patch('mailcollector.state.time.sleep') as sleep:
                save_state(p, s)
            self.assertEqual(len(calls), 3)
            self.assertEqual(sleep.call_count, 2)
            self.assertEqual(load_state(p), (s, None))
            self.assertEqual([x.name for x in Path(d).iterdir()], ['state.json'])

    def test_replace_gives_up_after_retries(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'state.json'
            with mock.patch('mailcollector.state.os.replace', side_effect=PermissionError(5, '거부')) as rep, \
                    mock.patch('mailcollector.state.time.sleep'):
                with self.assertRaises(PermissionError):
                    save_state(p, {'folders': {}})
            self.assertGreater(rep.call_count, 1)
            self.assertEqual(list(Path(d).iterdir()), [])  # 임시 파일을 남기지 않는다


if __name__ == '__main__':
    unittest.main()
