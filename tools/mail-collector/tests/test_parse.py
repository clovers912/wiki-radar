# MIME 해석(명세 §6) — 표본 바이트(tests/samples.py)로만 시험한다.
import unittest
from datetime import timedelta

from mailcollector.parse import Attachment, parse_message
from tests import samples


class ParseTest(unittest.TestCase):
    def test_plain_utf8(self):
        r = parse_message(samples.PLAIN_UTF8)
        self.assertEqual(r.subject, '견적 요청')
        self.assertEqual(r.from_name, '김담당')
        self.assertEqual(r.from_addr, 'kim@darakwon.co.kr')
        self.assertEqual(r.to, ['yyw@kggroup.co.kr'])
        self.assertEqual(r.cc, ['박팀장 <park@kggroup.co.kr>', 'lee@kggroup.co.kr'])
        self.assertEqual(r.message_id, '<plain-0001@darakwon.co.kr>')
        self.assertEqual(r.in_reply_to, '<prev-0001@kggroup.co.kr>')
        self.assertEqual(r.references, ['<root-0001@kggroup.co.kr>', '<prev-0001@kggroup.co.kr>'])
        self.assertEqual(r.date.utcoffset(), timedelta(0))
        self.assertIn('첨부 확인 부탁드립니다', r.body)
        self.assertEqual(r.attachments, [])

    def test_html_only(self):
        body = parse_message(samples.HTML_ONLY).body
        self.assertNotIn('alert', body)
        self.assertNotIn('color', body)
        lines = [l.strip() for l in body.splitlines() if l.strip()]
        self.assertEqual(lines, ['a', 'b & c', 'd', 'e'])

    def test_ks_c_5601(self):
        r = parse_message(samples.KS_C_5601)
        self.assertEqual(r.subject, '과정 공급 안내')
        self.assertEqual(r.from_name, '유밥')
        self.assertIn('안녕하세요 유밥입니다', r.body)

    def test_charsets(self):
        r = parse_message(samples.NO_CHARSET)
        self.assertIn('선언 없는 한글', r.body)
        self.assertEqual(r.subject, '=?utf-8?B?***?=')

    def test_multipart_attach(self):
        r = parse_message(samples.MULTIPART_ATTACH)
        self.assertEqual(r.attachments, [Attachment('보고서.xlsx', 1234, samples.ATTACHMENT_SHA12)])
        self.assertIn('plain part', r.body)
        self.assertNotIn('html part', r.body)

    def test_inline_images_are_not_attachments(self):
        # 본문에 끼운 그림(Content-ID 로 본문이 참조)은 첨부가 아니다. 첫 실측 20통에서 첨부 220개 중 217개가 이것이었다
        r = parse_message(samples.INLINE_IMAGES)
        self.assertEqual([a.name for a in r.attachments], ['report.xls', 'note.pdf'])
        self.assertIn('reply body', r.body)

    def test_raw_8bit_disposition(self):
        r = parse_message(samples.RAW_8BIT_DISPOSITION)
        self.assertEqual(r.attachments, [Attachment('보고서.xlsx', 1234, samples.ATTACHMENT_SHA12)])
        self.assertIn('raw body', r.body)

    def test_broken_header(self):
        r = parse_message(samples.BROKEN_HEADER)
        self.assertIsNone(r.date)
        self.assertEqual(r.from_addr, '')
        self.assertEqual(r.message_id, '')
        self.assertIn('body', r.body)

    def test_long_body_and_control_chars(self):
        r = parse_message(samples.long_body(100_001))
        self.assertTrue(r.body.startswith('a' * 100_000))
        self.assertIn('(이하 생략 — 100001자)', r.body)
        self.assertNotIn('\x00', r.body)
        self.assertNotIn('\x1b', r.body)

    def test_garbage_does_not_raise(self):
        r = parse_message(b'\xff\xfe\x00garbage')
        self.assertIsInstance(r.body, str)


if __name__ == '__main__':
    unittest.main()
