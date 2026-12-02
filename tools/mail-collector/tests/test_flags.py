# 서버 읽음 상태·메일함 스냅숏(server-flags.json) — 가짜 서버만. 서버에는 읽기 명령만 보낸다.
import imaplib
import json
import unittest
from datetime import date, datetime, timedelta, timezone

from mailcollector.client import message_id_of
from mailcollector.flags import FLAGS_NAME, snapshot
from tests.fake_server import Box, FakeServer, make_raw
from tests.test_cli import _CliTestBase

KST = timezone(timedelta(hours=9))
NEW = datetime(2026, 10, 19, 9, 0, tzinfo=KST)
OLD = datetime(2026, 8, 1, 9, 0, tzinfo=KST)


class MessageIdTest(unittest.TestCase):
    def test_plain_and_folded(self):
        self.assertEqual(message_id_of(b'Message-ID: <a@x>\r\n'), '<a@x>')
        self.assertEqual(message_id_of(b'message-id:\r\n <long@x>\r\n'), '<long@x>')
        self.assertEqual(message_id_of(b'Subject: no\r\n'), '')


class SnapshotTest(unittest.TestCase):
    def server(self):
        return FakeServer({
            'INBOX': Box(messages=[
                (1, {'\Seen'}, NEW, make_raw('<read@x>')),
                (2, set(), NEW, make_raw('<unread@x>')),
                (3, set(), OLD, make_raw('<old@x>')),  # 기간 밖 — 빠진다
                (4, set(), NEW, make_raw('')),  # Message-ID 없음 — 빠진다
            ]),
            'INBOX/RMP': Box(messages=[(1, {'\Seen', '\Flagged'}, NEW, make_raw('<moved@x>'))]),
            'Trash': Box(attrs='\Trash', messages=[(1, set(), NEW, make_raw('<trash@x>'))]),
        })

    def test_collects_seen_and_folder_in_window(self):
        srv = self.server()
        data, warnings = snapshot(srv, date(2026, 9, 20), now=NEW)
        self.assertEqual(warnings, [])
        self.assertEqual(data['since'], '2026-09-20')
        self.assertEqual(data['folders'], ['INBOX', 'INBOX/RMP'])
        self.assertEqual(data['mails'], [
            {'mid': '<read@x>', 'folder': 'INBOX', 'seen': True},
            {'mid': '<unread@x>', 'folder': 'INBOX', 'seen': False},
            {'mid': '<moved@x>', 'folder': 'INBOX/RMP', 'seen': True},
        ])
        # 읽기 명령만(본문 fetch 없음)
        self.assertNotIn('fetch', srv.calls)

    def test_folder_error_is_warning(self):
        srv = self.server()
        real = srv.examine

        def examine(raw):
            if raw == 'INBOX/RMP':
                raise imaplib.IMAP4.error('NO')
            return real(raw)
        srv.examine = examine
        data, warnings = snapshot(srv, date(2026, 9, 20), now=NEW)
        self.assertEqual(data['folders'], ['INBOX'])
        self.assertEqual(len(warnings), 1)


class CliFlagsTest(_CliTestBase):
    def test_collect_writes_snapshot(self):
        self.main(tty=True)  # 비밀번호 저장 + 첫 수집
        snap = json.loads((self.data / FLAGS_NAME).read_text(encoding='utf-8'))
        self.assertEqual(snap['version'], 1)
        self.assertEqual(snap['mails'], [{'mid': '<a@x>', 'folder': 'INBOX', 'seen': True}])
        self.assertIn('flags:1', self.log('run.log'))

    def test_dry_run_writes_nothing(self):
        self.main('--dry-run', tty=True)
        self.assertFalse((self.data / FLAGS_NAME).exists())


if __name__ == '__main__':
    unittest.main()
