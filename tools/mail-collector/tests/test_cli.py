# CLI(명세 §2·§7) — 가짜 서버·임시 데이터 폴더·임시 볼트만. 비밀번호 암호화는 이 시험에서 그대로 통과시킨다
# (DPAPI 자체는 test_credential 이 본다).
import imaplib
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date
from pathlib import Path
from unittest import mock

import collect
from tests.fake_server import Box, FakeServer, make_raw

TODAY = date(2026, 10, 20)
SECRET = '비밀-pw'


class _CliTestBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.data = root / 'data'
        self.vault = root / 'vault'
        self.vault.mkdir()
        self.server = FakeServer({'INBOX': Box(messages=[(1, {'\\Seen'}, None, make_raw('<a@x>', subject='비밀제목'))])})
        self.connects = []
        for target, value in (('protect', lambda b: b'enc:' + b), ('unprotect', lambda b: b[4:])):
            p = mock.patch.object(collect.credential, target, side_effect=value)
            p.start()
            self.addCleanup(p.stop)
        env = mock.patch.dict(os.environ, {'WIKI_RADAR_MAIL_DATA': str(self.data)})
        env.start()
        self.addCleanup(env.stop)

    def tearDown(self):
        self.tmp.cleanup()

    def factory(self, host, port, user, password):
        self.connects.append((host, port, user, password))
        return self.server

    def main(self, *args, tty=False, factory=None, password=SECRET):
        out = io.StringIO()
        with mock.patch.object(collect.getpass, 'getpass', return_value=password), \
                mock.patch('builtins.input', return_value='yyw@kggroup.co.kr'), redirect_stdout(out):
            code = collect.main(['--vault', str(self.vault), *args], client_factory=factory or self.factory,
                                stdin_isatty=lambda: tty, today=TODAY)
        return code, out.getvalue()

    def log(self, name: str) -> str:
        p = self.data / 'logs' / name
        return p.read_text(encoding='utf-8') if p.exists() else ''


class CliTest(_CliTestBase):
    def test_no_credential_non_interactive(self):
        code, _ = self.main()
        self.assertEqual(code, 5)
        self.assertEqual(self.connects, [])
        self.assertIn('exit=5', self.log('run.log'))

    def test_first_interactive_run_saves_credential(self):
        code, out = self.main(tty=True)
        self.assertEqual(code, 0)
        self.assertTrue((self.data / 'credential.bin').exists())
        # 파일은 credential.protect 를 거친 것(이 시험의 가짜 암호화는 'enc:' 를 붙인다)
        self.assertEqual((self.data / 'credential.bin').read_bytes(), b'enc:' + SECRET.encode('utf-8'))
        self.assertEqual(json.loads((self.data / 'config.json').read_text(encoding='utf-8'))['user'], 'yyw@kggroup.co.kr')
        self.assertEqual(self.connects[0], ('mail.kggroup.co.kr', 993, 'yyw@kggroup.co.kr', SECRET))
        code, _ = self.main(tty=False)  # 두 번째는 묻지 않는다
        self.assertEqual(code, 0)

    def test_logs_have_counts_not_content(self):
        self.main(tty=True)
        line = self.log('run.log').strip().splitlines()[-1]
        self.assertIn('exit=0', line)
        self.assertIn('INBOX:1/+1', line)
        everything = self.log('run.log') + self.log('errors.log')
        for secret in ('비밀제목', SECRET, 'kim@darakwon.co.kr', 'yyw@kggroup.co.kr'):
            self.assertNotIn(secret, everything)

    def test_auth_error_is_2(self):
        def bad(*a):
            raise imaplib.IMAP4.error('[AUTHENTICATIONFAILED] Authentication failed.')
        self.main(tty=True)
        code, _ = self.main(factory=bad)
        self.assertEqual(code, 2)
        self.assertIn('AUTHENTICATIONFAILED', self.log('errors.log'))

    def test_connection_lost_mid_run_is_2(self):
        self.main(tty=True)
        self.server.boxes['INBOX'].messages.append((2, set(), None, make_raw('<b@x>')))
        self.server.fail_fetch_uids = {2}
        code, _ = self.main()
        self.assertEqual(code, 2)

    def test_partial_failure_is_1_and_logged(self):
        self.server.boxes['INBOX'].messages.append((2, set(), None, b'x'))
        with mock.patch('mailcollector.run.parse_message', side_effect=[ValueError('x'), ValueError('x')]):
            code, _ = self.main(tty=True)
        self.assertEqual(code, 1)
        self.assertIn('INBOX UID', self.log('errors.log'))

    def test_unexpected_error_is_4(self):
        self.main(tty=True)
        with mock.patch.object(collect, 'run', side_effect=RuntimeError('boom')):
            code, _ = self.main()
        self.assertEqual(code, 4)

    def test_lock_held_by_live_process(self):
        self.main(tty=True)
        (self.data / 'collect.lock').write_text(str(os.getpid()), encoding='ascii')
        self.connects.clear()
        code, _ = self.main()
        self.assertEqual(code, 0)
        self.assertEqual(self.connects, [])

    def test_stale_lock_is_ignored(self):
        self.main(tty=True)
        (self.data / 'collect.lock').write_text('999999', encoding='ascii')
        self.connects.clear()
        code, _ = self.main()
        self.assertEqual(code, 0)
        self.assertEqual(len(self.connects), 1)
        self.assertFalse((self.data / 'collect.lock').exists())

    def test_dry_run(self):
        code, out = self.main('--dry-run', tty=True)
        self.assertEqual(code, 0)
        self.assertFalse((self.vault / 'raw').exists())
        self.assertIn('INBOX', out)
        self.assertNotIn('비밀제목', out)

    def test_since(self):
        with mock.patch.object(collect, 'run', wraps=collect.run) as spy:
            self.main(tty=True)
            self.assertEqual(spy.call_args.kwargs['since'], date(2026, 7, 22))
            self.main('--since', '2026-01-01', '--rescan')
            self.assertEqual(spy.call_args.kwargs['since'], date(2026, 1, 1))
            self.assertTrue(spy.call_args.kwargs['rescan'])

    def test_set_password(self):
        self.main(tty=True)
        code, _ = self.main('--set-password', tty=True, password='새비번')
        self.assertEqual(code, 0)
        self.connects.clear()
        self.main()
        self.assertEqual(self.connects[0][3], '새비번')



class ReviewFixCliTest(_CliTestBase):
    def test_no_stdin_under_pyw(self):  # 1
        out = io.StringIO()
        with mock.patch.object(collect.sys, 'stdin', None), redirect_stdout(out):
            code = collect.main(['--vault', str(self.vault)], client_factory=self.factory, today=TODAY)
        self.assertEqual(code, 5)
        self.assertIn('exit=5', self.log('run.log'))

    def test_counts_logged_on_connection_error(self):  # 8
        self.main(tty=True)
        self.server.boxes['INBOX'].messages.append((2, set(), None, make_raw('<b@x>')))
        self.server.fail_fetch_uids = {2}
        code, _ = self.main()
        self.assertEqual(code, 2)
        self.assertIn('INBOX:2/+0', self.log('run.log').strip().splitlines()[-1])


class PromptCliTest(_CliTestBase):
    """입력을 받을 수 없는 곳(Claude Code 의 ! 명령 등)에서 물으면 EOFError 가 난다 — 예상 못 한 오류가 아니라
    '별도 터미널에서 실행하라'는 안내로 끝낸다"""

    def run_with(self, *, input_err=None, getpass_err=None):
        out = io.StringIO()
        with mock.patch('builtins.input', side_effect=input_err or ['yyw@kggroup.co.kr']), \
                mock.patch.object(collect.getpass, 'getpass', side_effect=getpass_err or [SECRET]), \
                redirect_stdout(out):
            code = collect.main(['--vault', str(self.vault)], client_factory=self.factory,
                                stdin_isatty=lambda: True, today=TODAY)
        return code, out.getvalue()

    def check_guided(self, code, out):
        self.assertEqual(code, 5)
        self.assertIn('별도', out)
        self.assertNotIn('예상 못 한 오류', out)
        self.assertNotIn('exit=4', self.log('errors.log'))
        self.assertIn('exit=5', self.log('run.log'))
        self.assertEqual(self.connects, [])
        self.assertFalse((self.data / 'credential.bin').exists())

    def test_address_prompt_without_input(self):
        self.check_guided(*self.run_with(input_err=EOFError()))

    def test_password_prompt_without_input(self):
        self.check_guided(*self.run_with(getpass_err=EOFError()))


class JudgeCliTest(_CliTestBase):
    """--judge · --judge-only (명세 §10.7)"""
    HEAD = '## 메일 회신 대기 (브리핑 자동 적재)'

    def setUp(self):
        super().setUp()
        self.server.boxes['INBOX'].messages = [(1, {'\\Seen'}, None, make_raw('<a@x>', subject='비밀 견적 요청'))]
        self.todo = self.vault / '_private' / 'mgmt' / '내 할 일.md'
        self.todo.parent.mkdir(parents=True)
        self.todo.write_text(f'# 내 할 일\n\n{self.HEAD}\n', encoding='utf-8')

    def lines(self):
        return self.todo.read_text(encoding='utf-8').split(self.HEAD, 1)[1].strip().splitlines()

    def test_without_judge_todo_untouched(self):
        before = self.todo.read_bytes()
        code, _ = self.main(tty=True)
        self.assertEqual(code, 0)
        self.assertEqual(self.todo.read_bytes(), before)
        self.assertFalse((self.data / 'judge.json').exists())

    def test_judge_after_collect(self):
        code, out = self.main('--judge', tty=True)
        self.assertEqual(code, 0)
        self.assertEqual(len(self.lines()), 1)
        self.assertIn('회신: 비밀 견적 요청', self.lines()[0])
        self.assertIn('회신 대기 +1', out)
        self.assertNotIn('비밀', out)
        last = self.log('run.log').strip().splitlines()[-1]
        self.assertIn('judge:+1/-0', last)
        self.assertNotIn('비밀', last)

    def test_judge_only_needs_no_server_or_password(self):
        self.main(tty=True)  # 메일만 받아 둔다(계정 저장)
        (self.data / 'credential.bin').unlink()
        self.connects.clear()
        code, out = self.main('--judge-only')
        self.assertEqual(code, 0)
        self.assertEqual(self.connects, [])
        self.assertEqual(len(self.lines()), 1)

    def test_judge_only_without_account(self):
        code, _ = self.main('--judge-only')
        self.assertEqual(code, 5)
        self.assertEqual(self.connects, [])

    def test_judge_dry_run_writes_nothing(self):
        self.main(tty=True)
        before = self.todo.read_bytes()
        code, out = self.main('--judge', '--dry-run')
        self.assertEqual(code, 0)
        self.assertIn('회신 대기 +1', out)
        self.assertEqual(self.todo.read_bytes(), before)
        self.assertFalse((self.data / 'judge.json').exists())

    def test_judge_failure_is_exit_1(self):
        self.todo.write_text('# 내 할 일\n', encoding='utf-8')
        code, out = self.main('--judge', tty=True)
        self.assertEqual(code, 1)
        self.assertIn('절이 없어', out)

    def test_done_folder_closes_line(self):
        self.main('--judge', tty=True)
        self.server.boxes['INBOX/&1ozC4MZEuMw-'] = Box(messages=[(5, set(), None, make_raw('<a@x>', subject='비밀 견적 요청'))])
        code, out = self.main('--judge')
        self.assertEqual(code, 0)
        self.assertTrue(self.lines()[0].startswith('- [x] '))
        self.assertIn('닫음 1', out)


if __name__ == '__main__':
    unittest.main()
