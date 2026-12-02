# ImapClient 가 imaplib 에 보내는 명령(명세 §1) — imaplib 을 가짜로 바꿔 실제 서버에 붙지 않는다.
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

from mailcollector import client as clientmod
from mailcollector.client import ImapClient, parse_fetch_response


class _ClientCommandTestBase(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(clientmod.imaplib, 'IMAP4_SSL')
        self.ssl = patcher.start()
        self.addCleanup(patcher.stop)
        self.m = self.ssl.return_value
        self.m.login.return_value = ('OK', [b'Logged in'])
        self.m.select.return_value = ('OK', [b'3'])
        self.m.response.return_value = ('UIDVALIDITY', [b'42'])
        self.m.list.return_value = ('OK', [b'(\\HasNoChildren) "/" "INBOX"', None])

    def make(self) -> ImapClient:
        return ImapClient('mail.example', 993, 'user@example', 'pw')


class ClientCommandTest(_ClientCommandTestBase):
    def test_examine_is_readonly(self):
        c = self.make()
        self.assertEqual(c.examine('01_&ycDGtA-'), (42, 3))
        self.m.select.assert_called_once_with('"01_&ycDGtA-"', readonly=True)

    def test_list(self):
        self.assertEqual(self.make().list_folders(), [b'(\\HasNoChildren) "/" "INBOX"'])

    def test_search(self):
        c = self.make()
        self.m.uid.return_value = ('OK', [b'5 6 7'])
        self.assertEqual(c.search_since(date(2026, 7, 2)), [5, 6, 7])
        self.m.uid.assert_called_with('SEARCH', None, 'SINCE', '02-Jul-2026')
        self.m.uid.return_value = ('OK', [b'7'])
        self.assertEqual(c.search_after(7), [])  # 서버는 '8:*' 에 마지막 UID 를 돌려줄 수 있다
        self.m.uid.assert_called_with('SEARCH', None, 'UID', '8:*')
        self.m.uid.return_value = ('OK', [b''])
        self.assertEqual(c.search_after(7), [])

    def test_fetch_uses_peek(self):
        c = self.make()
        self.m.uid.return_value = ('OK', [])
        c.fetch([5, 6])
        args = self.m.uid.call_args[0]
        self.assertEqual(args[0], 'FETCH')
        self.assertEqual(args[1], '5,6')
        self.assertIn('BODY.PEEK[]', args[2])

    def test_never_mutating_commands(self):
        c = self.make()
        self.m.uid.return_value = ('OK', [])
        c.list_folders()
        c.examine('INBOX')
        c.search_since(date(2026, 1, 1))
        c.fetch([1])
        c.fetch_flags([1])
        c.logout()
        names = {call[0] for call in self.m.method_calls}
        self.assertFalse(names & {'store', 'copy', 'move', 'expunge', 'create', 'delete', 'rename', 'append', 'close'}, names)
        uid_cmds = {call.args[0].upper() for call in self.m.uid.call_args_list}
        self.assertLessEqual(uid_cmds, {'SEARCH', 'FETCH'})

    def test_public_surface(self):
        public = {n for n in dir(ImapClient) if not n.startswith('_')}
        self.assertEqual(public, {'list_folders', 'examine', 'search_since', 'search_after', 'fetch', 'fetch_flags', 'logout'})

    def test_fetch_flags_peeks_header_only(self):
        c = self.make()
        self.m.uid.return_value = ('OK', [(b'1 (UID 7 FLAGS (\\Seen) BODY[HEADER.FIELDS (MESSAGE-ID)] {20}', b'Message-ID: <a@x>\r\n\r\n'), b')'])
        self.assertEqual(c.fetch_flags([7]), [(7, frozenset({'\\seen'}), '<a@x>')])
        items = self.m.uid.call_args.args[2]
        self.assertIn('BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)]', items)
        self.assertNotIn('BODY[', items)


class ParseFetchTest(unittest.TestCase):
    def test_parse(self):
        data = [
            (b'1 (UID 5 FLAGS (\\Seen \\Flagged) INTERNALDATE "19-Oct-2026 09:30:00 +0900" BODY[] {5}', b'hello'),
            b')',
            (b'2 (FLAGS () UID 6 INTERNALDATE " 1-Jan-2026 00:00:00 +0000" BODY[] {2}', b'hi'),
            b')',
        ]
        got = parse_fetch_response(data)
        self.assertEqual([g.uid for g in got], [5, 6])
        self.assertEqual(got[0].flags, frozenset({'\\seen', '\\flagged'}))
        self.assertEqual(got[0].internaldate, datetime(2026, 10, 19, 9, 30, tzinfo=timezone(timedelta(hours=9))))
        self.assertEqual(got[0].raw, b'hello')
        self.assertEqual(got[1].flags, frozenset())
        self.assertEqual(got[1].internaldate, datetime(2026, 1, 1, tzinfo=timezone.utc))

    def test_bad_internaldate(self):
        [g] = parse_fetch_response([(b'1 (UID 5 FLAGS () INTERNALDATE "nonsense" BODY[] {1}', b'x'), b')'])
        self.assertIsNone(g.internaldate)



class ReviewFixClientTest(_ClientCommandTestBase):
    def test_tls_is_verified(self):  # 3
        import ssl
        self.make()
        ctx = self.ssl.call_args.kwargs['ssl_context']
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)

    def test_literal_folder_name(self):  # 5
        self.m.list.return_value = ('OK', [(b'(\\HasNoChildren) "/" {10}', b'folder nam'), b''])
        from mailcollector.folders import parse_list_line
        [line] = self.make().list_folders()
        self.assertEqual(parse_list_line(line).raw, 'folder nam')


class ReviewFixFetchTest(unittest.TestCase):
    def test_trailer_after_literal(self):  # 6
        data = [(b'1 (BODY[] {5}', b'hello'), b' UID 5 FLAGS (\\Seen))']
        [g] = parse_fetch_response(data)
        self.assertEqual((g.uid, g.flags, g.raw), (5, frozenset({'\\seen'}), b'hello'))


if __name__ == '__main__':
    unittest.main()
