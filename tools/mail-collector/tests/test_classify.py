# 회사 폴더 고르기(명세 §5) — 임시 볼트만 쓴다.
import os
import tempfile
import time
import unittest
from pathlib import Path

from mailcollector.classify import SEED_TSV, bucket_of, load_rules, parse_rules

OWN = 'yyw@kggroup.co.kr'
SEED = parse_rules(SEED_TSV)


class BucketTest(unittest.TestCase):
    def test_label_match(self):
        self.assertEqual(bucket_of('kim@mail.darakwon.co.kr', SEED, OWN, False), '다락원')
        self.assertEqual(bucket_of('a@ubob.co.kr', SEED, OWN, False), '유밥')

    def test_dotted_pattern_is_domain_or_subdomain(self):
        self.assertEqual(bucket_of('a@kggroup.co.kr', SEED, OWN, False), '_사내')
        self.assertEqual(bucket_of('a@sub.kggroup.co.kr', SEED, OWN, False), '_사내')
        self.assertEqual(bucket_of('a@notkggroup.co.kr', SEED, OWN, False), '_미분류')

    def test_sent(self):
        self.assertEqual(bucket_of('YYW@KGGROUP.CO.KR', SEED, OWN, False), '_보낸메일')
        self.assertEqual(bucket_of('kim@darakwon.co.kr', SEED, OWN, True), '_보낸메일')

    def test_unknown_and_empty(self):
        self.assertEqual(bucket_of('a@pub365.co.kr', SEED, OWN, False), '_미분류')
        self.assertEqual(bucket_of('', SEED, OWN, False), '_미분류')

    def test_first_match_wins_and_comments(self):
        rules = parse_rules('# 주석\n\nfoo.com\t가\n  \nfoo\t나\n')
        self.assertEqual(rules, [('foo.com', '가'), ('foo', '나')])
        self.assertEqual(bucket_of('a@foo.com', rules, OWN, False), '가')

    def test_folder_names_are_sanitized(self):
        rules = parse_rules('evil\t../x\nempty\t...\n')
        self.assertNotIn('/', rules[0][1])
        self.assertFalse(rules[0][1].startswith('.'))
        self.assertEqual(rules[1][1], '_미분류')


class LoadRulesTest(unittest.TestCase):
    def test_seed_created_once(self):
        with tempfile.TemporaryDirectory() as d:
            vault = Path(d)
            rules = load_rules(vault)
            f = vault / '_mail-ingest' / 'domains.tsv'
            self.assertTrue(f.exists())
            self.assertIn(('darakwon', '다락원'), rules)
            self.assertNotIn('pub365', f.read_text(encoding='utf-8'))
            before = f.stat().st_mtime_ns
            time.sleep(0.02)
            f.write_text(f.read_text(encoding='utf-8') + 'pub365\t사이버출판사\n', encoding='utf-8')
            edited = f.stat().st_mtime_ns
            self.assertIn(('pub365', '사이버출판사'), load_rules(vault))
            self.assertEqual(f.stat().st_mtime_ns, edited)
            self.assertNotEqual(before, edited)


if __name__ == '__main__':
    unittest.main()
