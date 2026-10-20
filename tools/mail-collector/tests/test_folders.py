# 대상 폴더 고르기(명세 §3) — 서버 없이 LIST 응답 줄만으로 시험한다.
import base64
import unittest

from mailcollector import mutf7
from mailcollector.folders import Folder, is_sent, is_target, parse_list_line


def to_mutf7(s: str) -> str:
    """시험용: 한글 이름을 수정 UTF-7 로(서버가 보내는 모양)"""
    b64 = base64.b64encode(s.encode('utf-16-be')).decode('ascii').rstrip('=').replace('/', ',')
    return f'&{b64}-'


def folder(name: str, *attrs: str) -> Folder:
    raw = to_mutf7(name) if any(ord(c) > 127 for c in name) else name
    return Folder(raw=raw, name=name, attrs=frozenset(a.lower() for a in attrs))


class Mutf7Test(unittest.TestCase):
    def test_decode(self):
        self.assertEqual(mutf7.decode(to_mutf7('보낸편지함')), '보낸편지함')
        self.assertEqual(mutf7.decode('INBOX'), 'INBOX')
        self.assertEqual(mutf7.decode('&-'), '&')
        self.assertEqual(mutf7.decode('01_' + to_mutf7('콘텐츠개발팀')), '01_콘텐츠개발팀')

    def test_broken_is_kept(self):
        self.assertEqual(mutf7.decode('&@@-'), '&@@-')


class ParseListLineTest(unittest.TestCase):
    def test_quoted(self):
        f = parse_list_line(b'(\\HasNoChildren \\Sent) "/" "Sent"')
        self.assertEqual(f, Folder(raw='Sent', name='Sent', attrs=frozenset({'\\sent', '\\hasnochildren'})))

    def test_unquoted(self):
        self.assertEqual(parse_list_line(b'(\\HasNoChildren) "/" INBOX').raw, 'INBOX')

    def test_korean(self):
        raw = to_mutf7('콘텐츠개발팀')
        f = parse_list_line(f'(\\HasNoChildren) "/" "01_{raw}"'.encode('ascii'))
        self.assertEqual(f.name, '01_콘텐츠개발팀')
        self.assertEqual(f.raw, f'01_{raw}')

    def test_garbage(self):
        self.assertIsNone(parse_list_line(b'garbage'))


class TargetTest(unittest.TestCase):
    def test_targets(self):
        for f in (folder('INBOX'), folder('Sent', '\\Sent'), folder('01_콘텐츠개발팀')):
            self.assertTrue(is_target(f), f.name)

    def test_excluded_by_attr(self):
        for attr in ('\\Noselect', '\\Trash', '\\Drafts', '\\Junk'):
            self.assertFalse(is_target(folder('Whatever', attr)), attr)

    def test_excluded_by_name(self):
        for name in ('Trash', 'trash/콘텐츠개발팀', 'Trash.HRD사업팀', '휴지통', '임시 보관함', '임시보관함', '스팸', 'Junk',
                     'Spam', 'Drafts', '동기화 문제', '동기화 문제/로컬 오류', 'Sync Issues', 'Sync Issues/Conflicts'):
            self.assertFalse(is_target(folder(name)), name)

    def test_sent(self):
        self.assertTrue(is_sent(folder('Whatever', '\\Sent')))
        for name in ('Sent', 'Sent Messages', '보낸 편지함', '보낸편지함'):
            self.assertTrue(is_sent(folder(name)), name)
        self.assertFalse(is_sent(folder('INBOX')))


if __name__ == '__main__':
    unittest.main()
