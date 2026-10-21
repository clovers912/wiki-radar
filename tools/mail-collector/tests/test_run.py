# 조립(명세 §3·§4) — 가짜 서버와 임시 볼트·상태 파일로만.
import json
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from mailcollector.run import run
from tests.fake_server import Box, FakeServer, make_raw

KST = timezone(timedelta(hours=9))
TODAY = date(2026, 10, 20)
SINCE = date(2026, 7, 22)
OWN = 'yyw@kggroup.co.kr'


def msg(uid: int, mid: str, *, day: int = 19, month: int = 10, frm: str = 'kim@darakwon.co.kr', flags=('\\Seen',), raw=None):
    when = datetime(2026, month, day, 9, 30, tzinfo=KST)
    return (uid, set(flags), when, raw if raw is not None else make_raw(mid, subject=f's{uid}', from_addr=frm, when=when))


class _RunTestBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.vault = Path(self.tmp.name) / 'vault'
        self.vault.mkdir()
        self.state = Path(self.tmp.name) / 'data' / 'state.json'

    def tearDown(self):
        self.tmp.cleanup()

    def go(self, server, **kw):
        opts = dict(vault=self.vault, state_path=self.state, own=OWN, since=SINCE, today=TODAY)
        opts.update(kw)
        return run(server, **opts)

    def files(self) -> list[Path]:
        return sorted((self.vault / 'raw' / 'mail').rglob('*.md')) if (self.vault / 'raw').exists() else []

    def state_of(self, raw: str) -> dict:
        return json.loads(self.state.read_text(encoding='utf-8'))['folders'][raw]


class RunTest(_RunTestBase):
    def test_first_run_since_and_skip_trash(self):
        server = FakeServer({
            'INBOX': Box(messages=[msg(1, '<a@x>', month=5), msg(2, '<b@x>'), msg(3, '<c@x>')]),
            'Trash': Box(attrs='\\HasNoChildren \\Trash', messages=[msg(1, '<t@x>')]),
        })
        res = self.go(server)
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.state_of('INBOX')['last_uid'], 3)
        self.assertEqual(server.calls.count('examine'), 1)
        self.assertEqual([f.name for f in res.folders], ['INBOX'])
        self.assertEqual(res.folders[0].server_count, 3)
        self.assertEqual(res.folders[0].written, 2)
        self.assertTrue(all('/다락원/2026/' in p.as_posix() for p in self.files()))

    def test_second_run_is_incremental(self):
        box = Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')])
        server = FakeServer({'INBOX': box})
        self.go(server)
        box.messages.append(msg(5, '<e@x>'))
        server.calls.clear()
        res = self.go(server)
        self.assertIn('search_after', server.calls)
        self.assertNotIn('search_since', server.calls)
        self.assertEqual(res.folders[0].written, 1)
        self.assertEqual(self.state_of('INBOX')['last_uid'], 5)

    def test_uidvalidity_change_rescans_without_duplicates(self):
        box = Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')])
        server = FakeServer({'INBOX': box})
        self.go(server)
        box.uidvalidity = 2
        box.messages = [msg(10, '<a@x>'), msg(11, '<b@x>')]
        res = self.go(server)
        self.assertEqual((res.folders[0].written, res.folders[0].skipped), (0, 2))
        self.assertEqual(self.state_of('INBOX'), {'uidvalidity': 2, 'last_uid': 11, 'retry': {}})

    def test_dedupe(self):
        same = '<same@x>'
        server = FakeServer({
            'INBOX': Box(messages=[msg(1, same)]),
            '01_team': Box(messages=[msg(7, same)]),
        })
        self.go(server)
        self.assertEqual(len(self.files()), 1)
        res = self.go(server, rescan=True)
        self.assertEqual(sum(f.written for f in res.folders), 0)
        self.assertEqual(len(self.files()), 1)

    def test_resume_after_failure(self):
        box = Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>'), msg(3, '<c@x>'), msg(4, '<d@x>')])
        server = FakeServer({'INBOX': box})
        server.fail_fetch_uids = {3}
        with self.assertRaises(ConnectionError):
            self.go(server, batch=2)
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.state_of('INBOX')['last_uid'], 2)
        server.fail_fetch_uids = set()
        res = self.go(server, batch=2)
        self.assertEqual(res.folders[0].written, 2)
        self.assertEqual(len(self.files()), 4)

    def test_bad_message_is_retried_then_dropped(self):
        box = Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>', raw=b'')])
        server = FakeServer({'INBOX': box})
        import mailcollector.run as runmod
        real = runmod.parse_message

        def flaky(raw: bytes):
            if raw == b'':
                raise ValueError('해석 실패(시험)')
            return real(raw)

        runmod.parse_message = flaky
        try:
            res = self.go(server)
            self.assertEqual((res.folders[0].written, res.folders[0].failed, res.failed), (1, 1, 1))
            self.assertEqual(self.state_of('INBOX')['retry'], {'2': 1})
            self.assertEqual(self.state_of('INBOX')['last_uid'], 2)
            self.go(server)
            self.assertEqual(self.state_of('INBOX')['retry'], {'2': 2})
            self.go(server)
            self.assertEqual(self.state_of('INBOX')['retry'], {})
        finally:
            runmod.parse_message = real

    def test_retry_uid_gone_from_server_is_dropped(self):
        box = Box(messages=[msg(1, '<a@x>')])
        server = FakeServer({'INBOX': box})
        self.go(server)
        data = json.loads(self.state.read_text(encoding='utf-8'))
        data['folders']['INBOX']['retry'] = {'9': 1}
        self.state.write_text(json.dumps(data), encoding='utf-8')
        # 서버가 돌려주지 않은 UID 는 실패로 세고 다시 시도하다가 3번째에 뺀다(리뷰 #6)
        self.go(server)
        self.assertEqual(self.state_of('INBOX')['retry'], {'9': 2})
        self.go(server)
        self.assertEqual(self.state_of('INBOX')['retry'], {})

    def test_limit(self):
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>'), msg(3, '<c@x>')])})
        res = self.go(server, limit=1)
        self.assertEqual(len(self.files()), 1)
        self.assertEqual(self.state_of('INBOX')['last_uid'], 1)
        self.assertEqual(res.folders[0].written, 1)

    def test_dry_run_writes_nothing(self):
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')])})
        res = self.go(server, dry_run=True)
        self.assertFalse((self.vault / 'raw').exists())
        self.assertFalse((self.vault / '_mail-ingest').exists())
        self.assertFalse(self.state.exists())
        self.assertNotIn('fetch', server.calls)
        self.assertEqual((res.folders[0].server_count, res.folders[0].pending), (2, 2))

    def test_sent_and_own_go_to_sent_bucket(self):
        server = FakeServer({
            'Sent': Box(attrs='\\HasNoChildren \\Sent', messages=[msg(1, '<s@x>', frm='kim@darakwon.co.kr')]),
            'INBOX': Box(messages=[msg(1, '<o@x>', frm=OWN)]),
        })
        self.go(server)
        self.assertTrue(all('/_보낸메일/' in p.as_posix() for p in self.files()))
        self.assertEqual(len(self.files()), 2)

    def test_seed_rules_created(self):
        self.go(FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>')])}))
        self.assertTrue((self.vault / '_mail-ingest' / 'domains.tsv').exists())

    def test_readonly_commands(self):
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>')]), 'Sent': Box(attrs='\\Sent')})
        self.go(server)
        self.go(server)
        self.assertLessEqual(set(server.calls), {'list', 'examine', 'search_since', 'search_after', 'fetch', 'logout'})

    def test_never_writes_outside_raw_mail(self):
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>')])})
        self.go(server)
        written = [p.relative_to(self.vault).as_posix() for p in self.vault.rglob('*') if p.is_file()]
        self.assertTrue(all(w.startswith('raw/mail/') or w == '_mail-ingest/domains.tsv' for w in written), written)

    def test_existing_file_is_never_overwritten(self):
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>')])})
        self.go(server)
        [f] = self.files()
        f.write_text('사람이 고친 내용', encoding='utf-8')
        self.go(server, rescan=True)
        self.assertEqual(f.read_text(encoding='utf-8'), '사람이 고친 내용')



class ReviewFixRunTest(_RunTestBase):
    # 부모 시험은 다시 돌리지 않는다(setUp·도우미만 물려받는다)
    """최종 리뷰 지적(#2·#4·#6·#7·#8)을 재현한다"""

    def test_new_folder_left_untouched_by_limit_keeps_since(self):  # 2
        old = datetime(2026, 1, 5, 9, 0, tzinfo=KST)
        server = FakeServer({
            'INBOX': Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')]),
            'Archive': Box(messages=[(1, set(), old, make_raw('<old@x>', when=old)), msg(2, '<new@x>')]),
            'Quiet': Box(messages=[(1, set(), old, make_raw('<q@x>', when=old))]),
        })
        self.go(server, limit=1)
        self.go(server)
        names = ' '.join(p.name for p in self.files())
        self.assertNotIn('2026-01-05', names)
        self.assertEqual(len(self.files()), 3)  # INBOX 2 + Archive 의 since 이후 1

    def test_one_folder_that_cannot_be_opened_does_not_stop_the_rest(self):  # 4
        import imaplib
        server = FakeServer({'Locked': Box(messages=[msg(1, '<l@x>')]), 'INBOX': Box(messages=[msg(1, '<a@x>')])})
        real = server.examine

        def examine(raw):
            if raw == 'Locked':
                raise imaplib.IMAP4.error('NO [NOPERM] 권한 없음')
            return real(raw)

        server.examine = examine
        res = self.go(server)
        self.assertEqual(len(self.files()), 1)
        self.assertEqual(res.failed, 1)
        self.assertTrue(any(e.startswith('Locked ') for e in res.errors))

    def test_connection_abort_on_examine_still_propagates(self):  # 4
        import imaplib
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>')])})

        def examine(raw):
            raise imaplib.IMAP4.abort('연결 끊김')

        server.examine = examine
        with self.assertRaises(imaplib.IMAP4.abort):
            self.go(server)

    def test_requested_but_not_returned_is_retried(self):  # 6
        box = Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')])
        server = FakeServer({'INBOX': box})
        real = server.fetch
        server.fetch = lambda uids: [f for f in real(uids) if f.uid != 2]
        res = self.go(server)
        self.assertEqual(res.failed, 1)
        self.assertEqual(self.state_of('INBOX')['retry'], {'2': 1})
        server.fetch = real
        self.go(server)
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.state_of('INBOX')['retry'], {})

    def test_short_hash_collision_does_not_drop_mail(self):  # 7
        import hashlib
        seen = {}
        i = 0
        while True:
            mid = f'<m{i}@x>'
            h = hashlib.sha1(mid.encode()).hexdigest()[:6]
            if h in seen:
                pair = (seen[h], mid)
                break
            seen[h] = mid
            i += 1
        server = FakeServer({'INBOX': Box(messages=[msg(1, pair[0]), msg(2, pair[1])])})
        res = self.go(server)
        self.assertEqual(res.folders[0].written, 2)
        self.assertEqual(len(self.files()), 2)

    def test_partial_result_survives_connection_error(self):  # 8
        from mailcollector.run import RunResult
        server = FakeServer({'INBOX': Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')])})
        server.fail_fetch_uids = {2}
        partial = RunResult()
        with self.assertRaises(ConnectionError):
            self.go(server, batch=1, result=partial)
        self.assertEqual([(f.name, f.server_count, f.written) for f in partial.folders], [('INBOX', 2, 1)])


class DoneFolderRunTest(_RunTestBase):
    """회신완료 폴더(명세 §10.4 ②): 거기서 본 메일의 mail_key 를 결과에 남긴다 — 이미 다른 폴더에서 받아 둔 메일이어도"""

    def test_done_folder_keys(self):
        from mailcollector.parse import parse_message
        from mailcollector.render import mail_key
        server = FakeServer({
            'INBOX': Box(messages=[msg(1, '<a@x>'), msg(2, '<b@x>')]),
            'INBOX/&1ozC4MZEuMw-': Box(messages=[msg(7, '<a@x>')]),
        })
        res = self.go(server)
        self.assertEqual(len(self.files()), 2)
        want = mail_key(parse_message(make_raw('<a@x>')), 'INBOX/&1ozC4MZEuMw-', 1, 7)
        self.assertEqual(res.done_keys, {want})

    def test_done_folder_name_is_last_segment(self):
        server = FakeServer({'INBOX/&1ozC4MZEuMzVaA-': Box(messages=[msg(1, '<a@x>')]),
                             '&1ozC4MZEuMw-/sub': Box(messages=[msg(1, '<b@x>')])})
        self.assertEqual(self.go(server).done_keys, set())


if __name__ == '__main__':
    unittest.main()
