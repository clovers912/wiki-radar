# 회신 대기 적재(명세 §10) — 임시 볼트·임시 데이터 폴더만. 메일 파일은 수집기와 같은 길(parse → render)로 만든다.
import json
import os
import tempfile
import unittest
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from mailcollector import judge
from mailcollector.judge import ReplyRules, decide, parse_reply_rules, read_meta, run_judge, todo_line
from mailcollector.parse import parse_message
from mailcollector.render import mail_key, render

KST = timezone(timedelta(hours=9))
TODAY = date(2026, 10, 20)
OWN = 'yyw@kggroup.co.kr'
TODO = '_private/mgmt/내 할 일.md'
HEAD = '## 메일 회신 대기 (브리핑 자동 적재)'
BASE_TODO = ('---\ntype: note\n---\n\n# 내 할 일\n\n- [ ] 첫 항목 자리 #내할일 [pri:: 2]\n\n' + HEAD + '\n')
RULES = parse_reply_rules(judge.SEED_RULES)


def raw_mail(mid, subject, *, frm='kim@darakwon.co.kr', to=(OWN,), cc=(), when=None, in_reply_to=None, refs=(),
             body='body'):
    when = when or datetime(2026, 10, 19, 9, 30, tzinfo=KST)
    lines = [f'Message-ID: {mid}', f'From: 김담당 <{frm}>', f'To: {", ".join(to)}', f'Subject: {subject}',
             f'Date: {when.strftime("%a, %d %b %Y %H:%M:%S %z")}', 'Content-Type: text/plain; charset=utf-8']
    if cc:
        lines.append(f'Cc: {", ".join(cc)}')
    if in_reply_to:
        lines.append(f'In-Reply-To: {in_reply_to}')
    if refs:
        lines.append(f'References: {" ".join(refs)}')
    return ('\r\n'.join(lines) + '\r\n\r\n' + body.replace('\n', '\r\n') + '\r\n').encode('utf-8')


class _JudgeBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.vault = Path(self.tmp.name) / 'vault'
        self.vault.mkdir()
        self.data = Path(self.tmp.name) / 'data'
        self.n = 0

    def tearDown(self):
        self.tmp.cleanup()

    def mail(self, subject, *, bucket='다락원', sent=False, mid=None, **kw) -> str:
        """메일 파일 하나를 볼트에 쓰고 볼트 기준 경로를 돌려준다"""
        self.n += 1
        mid = mid or f'<m{self.n}@x>'
        rec = parse_message(raw_mail(mid, subject, **kw))
        key = mail_key(rec, 'INBOX', 1, self.n)
        rel, text = render(rec, bucket='_보낸메일' if sent else bucket, imap_folder='Sent' if sent else 'INBOX',
                           flagged=False, seen=True, internaldate=None, key=key, today=TODAY)
        p = self.vault / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding='utf-8', newline='\n')
        return rel

    def todo(self, text=BASE_TODO, *, newline='\n', bom=False) -> Path:
        p = self.vault / TODO
        p.parent.mkdir(parents=True, exist_ok=True)
        data = text.replace('\n', newline).encode('utf-8')
        p.write_bytes((b'\xef\xbb\xbf' if bom else b'') + data)
        return p

    def section(self) -> list[str]:
        text = (self.vault / TODO).read_text(encoding='utf-8-sig')
        return text.split(HEAD, 1)[1].strip('\r\n').splitlines() if HEAD in text else []

    def go(self, **kw):
        opts = dict(vault=self.vault, data_dir=self.data, own=OWN, today=TODAY)
        opts.update(kw)
        return run_judge(**opts)


class MetaTest(_JudgeBase):
    def test_read_meta_round_trip(self):
        rel = self.mail('견적 요청', cc=('lee@x.com',), in_reply_to='<a@x>', refs=('<r0@x>', '<a@x>'))
        m = read_meta(self.vault / rel, self.vault)
        self.assertEqual(m.rel, rel)
        self.assertEqual(m.subject, '견적 요청')
        self.assertEqual(m.from_addr, 'kim@darakwon.co.kr')
        self.assertEqual(m.from_name, '김담당')
        self.assertEqual(m.to, [OWN])
        self.assertEqual(m.cc, ['lee@x.com'])
        self.assertEqual(m.date[:10], '2026-10-19')
        self.assertEqual(m.message_id, '<m1@x>')
        self.assertEqual(m.in_reply_to, '<a@x>')
        self.assertEqual(m.references, ['<r0@x>', '<a@x>'])
        self.assertEqual(m.folder, '다락원')
        self.assertEqual(len(m.mail_key), 40)

    def test_read_meta_not_a_mail(self):
        p = self.vault / 'x.md'
        p.write_text('no frontmatter', encoding='utf-8')
        self.assertIsNone(read_meta(p, self.vault))


class DecideTest(_JudgeBase):
    def d(self, subject, replied=frozenset(), **kw):
        return decide(read_meta(self.vault / self.mail(subject, **kw), self.vault), own=OWN, rules=RULES, replied=replied)

    def test_table(self):
        self.assertEqual(self.d('견적 요청드립니다'), 'need')
        self.assertEqual(self.d('견적 요청드립니다', to=('lee@x.com',), cc=(OWN,)), 'maybe')
        self.assertEqual(self.d('안녕하세요'), 'maybe')  # 받는 사람이 나 혼자
        self.assertEqual(self.d('안녕하세요', to=(OWN, 'lee@x.com')), 'none')
        self.assertEqual(self.d('견적 요청', to=('team@kggroup.co.kr',)), 'not-addressed')
        self.assertEqual(self.d('견적 요청', frm='noreply@x.com'), 'skip-from')
        self.assertEqual(self.d('[광고] 견적 요청 이벤트'), 'skip')
        self.assertEqual(self.d('견적 요청', sent=True), 'sent')
        self.assertEqual(self.d('견적 요청', frm=OWN), 'sent')
        self.assertEqual(self.d('견적 요청', mid='<done@x>', replied=frozenset({'<done@x>'})), 'replied')

    def test_case_insensitive(self):
        self.assertEqual(self.d('News', frm='NoReply@X.com'), 'skip-from')
        self.assertEqual(self.d('Weekly NEWSLETTER 요청'), 'skip')
        self.assertEqual(self.d('안녕', to=('YYW@KGGROUP.CO.KR',)), 'maybe')

    def test_rules_file_format(self):
        r = parse_reply_rules('# 주석\nneed\t회신\nskip\t광고\nskip-from\tbot\nweird\tx\nneed\n')
        self.assertEqual(r, ReplyRules(need=['회신'], skip=['광고'], skip_from=['bot']))


class LineTest(_JudgeBase):
    def test_line_shape(self):
        rel = self.mail('견적 요청', refs=('<root@x>', '<mid@x>'), in_reply_to='<mid@x>')
        line, has_mail = todo_line(read_meta(self.vault / rel, self.vault), 2)
        self.assertTrue(has_mail)
        self.assertEqual(line, f'- [ ] 회신: 견적 요청 — 김담당 #내할일 [pri:: 2] [mail:: {rel}] [thread:: root@x] [opened:: 2026-10-19]')

    def test_thread_falls_back(self):
        m = read_meta(self.vault / self.mail('a', in_reply_to='<p@x>'), self.vault)
        self.assertIn('[thread:: p@x]', todo_line(m, 2)[0])
        m = read_meta(self.vault / self.mail('b', mid='<only@x>'), self.vault)
        self.assertIn('[thread:: only@x]', todo_line(m, 3)[0])

    def test_subject_cannot_break_the_line(self):
        rel = self.mail('#내할일 [due:: 2020-01-01] 보기 http://evil.example ' + '가' * 80)
        line, has_mail = todo_line(read_meta(self.vault / rel, self.vault), 2)
        self.assertFalse(has_mail)  # 파일 이름에 '#' 이 남아 경로를 넣으면 태그가 생긴다
        self.assertEqual(line.count('#'), 1)
        self.assertEqual(line.count('#내할일'), 1)
        self.assertNotIn('[due::', line)
        self.assertNotIn('http://', line)
        title = line.split(' — ')[0]
        self.assertTrue(title.endswith('…'))
        self.assertLessEqual(len(title), len('- [ ] 회신: ') + 61)

    def test_golden_lines(self):
        # 앱 단위 테스트(test/unit/mail-collector-contract.test.ts)가 이 두 줄을 그대로 해석한다
        m = judge.MailMeta(rel='raw/mail/다락원/2026/2026-10-19_0930_김담당_[공지] 견적 요청_a1b2c3.md',
                           subject='[공지] 견적 요청 ＃긴급', from_name='김담당', from_addr='kim@darakwon.co.kr',
                           date='2026-10-19T09:30:00+09:00', message_id='<m@x>', references=['<root@x>'])
        line, has_mail = todo_line(m, 2)
        self.assertTrue(has_mail)
        text = line + '\n' + judge.close_line(line, '2026-10-21') + '\n'
        golden = Path(__file__).parent / 'golden' / 'todo-lines.txt'
        if not golden.exists():
            golden.write_text(text, encoding='utf-8', newline='\n')
            self.fail(f'골든 파일을 새로 만들었습니다 — 내용을 확인한 뒤 다시 돌리세요: {golden}')
        self.assertEqual(text, golden.read_text(encoding='utf-8'))

    def test_unreadable_path_drops_mail_field(self):
        rel = self.mail('[[이중] 괄호] 견적')  # 파일 이름에 겹친 대괄호 — 앱이 [mail::] 를 읽지 못한다
        line, has_mail = todo_line(read_meta(self.vault / rel, self.vault), 2)
        self.assertFalse(has_mail)
        self.assertNotIn('[mail::', line)
        rel = self.mail('[공지] 견적 요청')  # 짝 맞는 한 겹은 앱이 읽는다
        self.assertTrue(todo_line(read_meta(self.vault / rel, self.vault), 2)[1])


class RunJudgeTest(_JudgeBase):
    def test_first_run_only_last_7_days(self):
        self.todo()
        old = self.mail('견적 요청 old', when=datetime(2026, 10, 12, 9, 0, tzinfo=KST))
        new = self.mail('견적 요청 new', when=datetime(2026, 10, 13, 9, 0, tzinfo=KST))
        maybe = self.mail('안녕하세요')
        r = self.go()
        self.assertEqual((r.added, r.closed, r.failed), (2, 0, False))
        sec = self.section()
        self.assertEqual(len(sec), 2)
        self.assertIn(f'[mail:: {new}]', sec[0])
        self.assertIn('[pri:: 2]', sec[0])
        self.assertIn(f'[mail:: {maybe}]', sec[1])
        self.assertIn('[pri:: 3]', sec[1])
        self.assertNotIn(old, '\n'.join(sec))
        st = json.loads((self.data / 'judge.json').read_text(encoding='utf-8'))
        self.assertEqual(st['since'], '2026-10-13')
        self.assertEqual(r.reasons['need-added'], 1)
        self.assertEqual(r.reasons['maybe-added'], 1)

    def test_rules_file_is_seeded(self):
        self.todo()
        self.go()
        self.assertEqual((self.vault / '_mail-ingest' / 'reply-rules.tsv').read_text(encoding='utf-8'), judge.SEED_RULES)

    def test_owner_rules_are_used(self):
        self.todo()
        p = self.vault / '_mail-ingest' / 'reply-rules.tsv'
        p.parent.mkdir(parents=True)
        p.write_text('need\t콩\n', encoding='utf-8')
        self.mail('콩 주세요', to=(OWN, 'x@y.z'))
        self.mail('견적 요청', to=(OWN, 'x@y.z'))
        self.assertEqual(self.go().added, 1)
        self.assertIn('콩 주세요', self.section()[0])

    def test_rerun_adds_only_new_and_never_revives(self):
        self.todo()
        self.mail('견적 요청 1')
        self.go()
        # 소유자가 줄을 지운다 → 다음 실행이 되살리지 않는다
        self.todo()
        self.mail('견적 요청 2')
        r = self.go()
        self.assertEqual(r.added, 1)
        self.assertEqual(len(self.section()), 1)
        self.assertIn('견적 요청 2', self.section()[0])
        self.assertEqual(self.go().added, 0)

    def test_existing_line_for_same_mail_or_open_thread(self):
        rel = self.mail('견적 요청', mid='<root@x>')
        self.todo(BASE_TODO + f'- [ ] 손으로 적은 줄 #내할일 [mail:: {rel}]\n')
        self.mail('Re: 견적 요청 재문의', in_reply_to='<root@x>', refs=('<root@x>',))
        r = self.go()
        # 같은 메일은 이미 있고, 답장 메일은 같은 스레드의 열린 줄이 있어 붙이지 않는다(스레드는 references 첫 값)
        self.assertEqual(r.added, 0)
        self.assertEqual(r.reasons['same-thread'], 1)
        self.assertEqual(r.reasons['exists'], 1)

    def test_close_when_replied(self):
        self.todo()
        rel = self.mail('견적 요청', mid='<q@x>')
        self.mail('견적 요청 2', mid='<q2@x>')
        self.go()
        # 내가 답장했다(보낸메일에 In-Reply-To) → 그 줄만 닫힌다
        self.mail('Re: 견적 요청', sent=True, frm=OWN, to=('kim@darakwon.co.kr',), in_reply_to='<q@x>', refs=('<q@x>',))
        r = self.go(today=date(2026, 10, 21))
        self.assertEqual(r.closed, 1)
        sec = self.section()
        closed = [l for l in sec if rel in l][0]
        self.assertTrue(closed.startswith('- [x] '))
        self.assertTrue(closed.endswith(' [done:: 2026-10-21]'))
        self.assertTrue([l for l in sec if '[thread:: q2@x]' in l][0].startswith('- [ ] '))
        self.assertEqual(self.go(today=date(2026, 10, 22)).closed, 0)  # 한 번만

    def test_close_from_done_folder_and_respect_owner(self):
        a = self.mail('견적 요청 a', mid='<a@x>')
        b = self.mail('견적 요청 b', mid='<b@x>')
        self.todo(BASE_TODO + f'- [ ] a #내할일 [mail:: {a}]\n- [ ] b #내할일 [mail:: {b}] [owner:: 박과장]\n')
        ka = read_meta(self.vault / a, self.vault).mail_key
        kb = read_meta(self.vault / b, self.vault).mail_key
        r = self.go(done_keys=frozenset({ka, kb}))
        self.assertEqual(r.closed, 1)
        sec = self.section()
        self.assertTrue(sec[0].startswith('- [x] a'))
        self.assertTrue(sec[1].startswith('- [ ] b'))  # 내 일 아님으로 넘긴 줄은 건드리지 않는다

    def test_mail_seen_in_done_folder_is_not_added(self):  # 리뷰 #2
        self.todo()
        rel = self.mail('견적 요청')
        r = self.go(done_keys=frozenset({read_meta(self.vault / rel, self.vault).mail_key}))
        self.assertEqual(r.added, 0)
        self.assertEqual(r.reasons['done-folder'], 1)
        self.assertEqual(self.section(), [])

    def test_forward_is_not_a_reply(self):  # 리뷰 「판단 보류」 — 전달은 답장이 아니다
        self.todo()
        self.mail('견적 요청', mid='<q@x>')
        self.mail('FW: 견적 요청', sent=True, frm=OWN, to=('boss@kggroup.co.kr',), in_reply_to='<q@x>', refs=('<q@x>',))
        self.mail('전달: 견적 요청', sent=True, frm=OWN, to=('boss@kggroup.co.kr',), refs=('<q@x>',))
        self.assertEqual(self.go().added, 1)

    def test_only_section_changes_and_format_kept(self):
        tail = '\n## 다른 절\n\n- [ ] 다른 일 #내할일\n'
        self.todo(BASE_TODO + '- [ ] 기존 #내할일\n' + tail, newline='\r\n', bom=True)
        before = (self.vault / TODO).read_bytes()
        self.mail('견적 요청')
        self.go(now=datetime(2026, 10, 20, 15, 4, 5))
        after = (self.vault / TODO).read_bytes()
        self.assertTrue(after.startswith(b'\xef\xbb\xbf'))
        self.assertNotIn(b'\n', after.replace(b'\r\n', b''))  # 모든 줄바꿈이 CRLF
        text = after[3:].decode('utf-8')
        self.assertTrue(text.endswith(tail.replace('\n', '\r\n')))
        lines = text.split('\r\n')
        i = lines.index('- [ ] 기존 #내할일')
        self.assertTrue(lines[i + 1].startswith('- [ ] 회신: 견적 요청'))
        self.assertEqual(text.replace(lines[i + 1] + '\r\n', ''), before[3:].decode('utf-8'))
        backup = self.vault / '_todo-sync' / 'backup' / '20261020T150405' / '_private' / 'mgmt' / '내 할 일.md'
        self.assertEqual(backup.read_bytes(), before)

    def test_mixed_line_endings(self):  # 리뷰 #1
        a = self.mail('견적 요청 a', mid='<a@x>')
        b = self.mail('견적 요청 b', mid='<b@x>')
        self.mail('Re: a', sent=True, frm=OWN, to=('kim@darakwon.co.kr',), in_reply_to='<a@x>')
        p = self.vault / TODO
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(f'# 내 할 일\r\n\r\n{HEAD}\r\n- [ ] a #내할일 [mail:: {a}]\n- [ ] b #내할일 [mail:: {b}]\r\n'.encode('utf-8'))
        r = self.go()
        self.assertEqual((r.added, r.closed), (0, 1))
        text = p.read_bytes().decode('utf-8')
        self.assertNotIn('\n', text.replace('\r\n', ''))  # 많은 쪽(CRLF)으로 맞춘다
        lines = text.split('\r\n')
        self.assertTrue(lines[3].startswith('- [x] a') and lines[3].endswith('[done:: 2026-10-20]'))
        self.assertEqual(lines[4], f'- [ ] b #내할일 [mail:: {b}]')
        self.assertEqual(lines[5:], [''])

    def test_lf_file_with_one_stray_crlf(self):  # 리뷰 #1 반대 경우
        self.todo(BASE_TODO.replace('# 내 할 일\n', '# 내 할 일\r\n'))
        self.mail('견적 요청')
        r = self.go()
        self.assertFalse(r.failed)
        self.assertEqual(r.added, 1)

    def test_heading_at_end_without_newline(self):
        self.todo(BASE_TODO.rstrip('\n'))
        self.mail('견적 요청')
        self.go()
        text = (self.vault / TODO).read_text(encoding='utf-8')
        self.assertIn(HEAD + '\n- [ ] 회신: 견적 요청', text)
        self.assertFalse(text.endswith('\n'))

    def test_missing_section_writes_nothing(self):
        p = self.todo('# 내 할 일\n\n- [ ] x #내할일\n')
        before = p.read_bytes()
        self.mail('견적 요청')
        r = self.go()
        self.assertTrue(r.failed)
        self.assertTrue(r.warnings)
        self.assertEqual(p.read_bytes(), before)
        self.assertFalse((self.data / 'judge.json').exists())  # 다음 실행이 다시 본다

    def test_missing_todo_file(self):
        self.mail('견적 요청')
        r = self.go()
        self.assertTrue(r.failed)
        self.assertFalse((self.vault / TODO).exists())

    def test_dry_run_writes_nothing(self):
        p = self.todo()
        before = p.read_bytes()
        self.mail('견적 요청')
        r = self.go(dry_run=True)
        self.assertEqual(r.added, 1)
        self.assertEqual(p.read_bytes(), before)
        self.assertFalse(self.data.exists())
        self.assertFalse((self.vault / '_mail-ingest').exists())
        self.assertFalse((self.vault / '_todo-sync').exists())

    def test_retry_when_file_changes_before_replace(self):
        p = self.todo()
        self.mail('견적 요청')
        edits = []

        def owner_edits():
            if len(edits) < 1:  # 첫 시도 때 소유자가 Obsidian 에서 줄을 하나 더한다
                edits.append(1)
                with open(p, 'a', encoding='utf-8', newline='\n') as f:
                    f.write('- [ ] 방금 손으로 #내할일\n')

        r = self.go(before_replace=owner_edits)
        self.assertFalse(r.failed)
        sec = self.section()
        self.assertEqual(sec[0], '- [ ] 방금 손으로 #내할일')
        self.assertTrue(sec[1].startswith('- [ ] 회신: 견적 요청'))

    def test_gives_up_when_file_keeps_changing(self):
        p = self.todo()
        self.mail('견적 요청')

        def always():
            with open(p, 'a', encoding='utf-8', newline='\n') as f:
                f.write('x\n')

        before_keys = self.data / 'judge.json'
        r = self.go(before_replace=always)
        self.assertTrue(r.failed)
        self.assertNotIn('회신:', p.read_text(encoding='utf-8'))
        self.assertFalse(before_keys.exists())
        self.assertEqual([x.name for x in p.parent.iterdir()], ['내 할 일.md'])  # 임시 파일을 남기지 않는다

    def test_nothing_to_do_does_not_touch_file(self):
        p = self.todo()
        self.mail('안녕하세요', to=(OWN, 'x@y.z'))
        stat = os.stat(p)
        r = self.go()
        self.assertEqual((r.added, r.closed), (0, 0))
        self.assertEqual(os.stat(p).st_mtime_ns, stat.st_mtime_ns)
        self.assertFalse((self.vault / '_todo-sync').exists())
        self.assertTrue((self.data / 'judge.json').exists())  # 판단한 기록은 남긴다

    def test_reasons_have_no_content(self):
        self.todo()
        self.mail('비밀제목 요청')
        r = self.go()
        self.assertIsInstance(r.reasons, Counter)
        self.assertNotIn('비밀제목', repr(r.reasons) + repr(r.warnings) + r.summary())


TEAM = ('team@kggroup.co.kr',)
MINE = 'mine.json'


class RequestBranchTest(_JudgeBase):
    """§10.8 — 단체 메일 본문의 내게 온 요청 · 브리핑 메일의 내 몫 → 데이터 폴더 mine.json"""

    def setUp(self):
        super().setUp()
        p = self.vault / '_mail-ingest' / 'reply-rules.tsv'
        p.parent.mkdir(parents=True)
        p.write_text(judge.SEED_RULES + 'me\t윤영욱\nbrief\tKGESA\nskip\t오전 확인\n', encoding='utf-8')

    def mine(self) -> dict:
        return json.loads((self.data / MINE).read_text(encoding='utf-8'))

    def items(self, kind=None) -> list:
        return [i for i in self.mine()['items'] if kind in (None, i['kind'])]

    def test_request_goes_to_mine_json_not_todo(self):
        p = self.todo()
        before = p.read_bytes()
        rel = self.mail('[콘텐츠개발팀] 중점추진과제 작성', frm='kgp@kggroup.co.kr', to=TEAM,
                        body='안녕하세요.\n\n법정필수(7행)는 윤영욱 대리 담당입니다. 12/18까지 회신 바랍니다.',
                        when=datetime(2026, 10, 19, 9, 30, tzinfo=KST))
        self.mail('[콘텐츠개발팀] 회의록 공유', frm='kgp@kggroup.co.kr', to=TEAM, body='회의록 공유드립니다.')
        self.mail('[콘텐츠개발팀] 일정', frm='kgp@kggroup.co.kr', to=TEAM, body='윤영욱 대리 휴가입니다.')
        r = self.go()
        self.assertEqual((r.added, r.requested, r.briefed), (0, 1, 0))
        data = self.mine()
        self.assertEqual(data['version'], 1)
        (it,) = data['items']
        self.assertEqual((it['kind'], it['due'], it['mail'], it['replied']), ('request', '2026-12-18', rel, False))
        self.assertEqual(it['date'], '2026-10-19')
        self.assertTrue(it['key'].startswith('req:'))
        self.assertEqual(p.read_bytes(), before)

    def test_name_only_in_quote_or_header_is_not_a_request(self):
        self.todo()
        self.mail('RE: 포팅 협조 요청', frm='c@kggroup.co.kr', to=TEAM,
                  body='확인했습니다.\n\n-----Original Message-----\nFrom: 윤영욱\n윤영욱 대리에게 요청')
        self.mail('FW: 안내', frm='c@kggroup.co.kr', to=TEAM, body='공유 요청드립니다.\nCc : 김가, 윤영욱\n')
        self.mail('안내', frm='c@kggroup.co.kr', to=TEAM, body='KG에듀원 윤영욱입니다. 확인 요청드립니다.')
        self.assertEqual(self.go().requested, 0)
        self.assertEqual(self.mine()['items'], [])

    def test_brief_latest_mail_wins(self):
        self.todo()
        body = ('윤영욱 대리님, 좋은 아침입니다.\n\n- [DF-075] 목차별 검수 : 학습시간 산정\n'
                '(10/27 마감 · 2일 지남 · 주 담당 윤영욱(우리))\n- 차주부터 회귀검수는 윤영욱 대리 1인 수행\n')
        self.mail('[KGESA] 10/19(월) 오전 확인', frm='kgp@kggroup.co.kr', body=body,
                  when=datetime(2026, 10, 19, 8, 0, tzinfo=KST))
        late = self.mail('[KGESA] 10/20(화) 오전 확인', frm='kgp@kggroup.co.kr', body=body.replace('2일', '3일'),
                         when=datetime(2026, 10, 20, 8, 0, tzinfo=KST))
        r = self.go()
        self.assertEqual((r.added, r.requested, r.briefed), (0, 0, 2))
        br = self.items('brief')
        self.assertEqual(len(br), 2)
        df = next(i for i in br if 'DF-075' in i['key'])
        self.assertEqual((df['date'], df['mail'], df['word'], df['due'], df['replied']),
                         ('2026-10-20', late, 'KGESA', '2026-10-27', False))
        self.assertTrue(df['key'].startswith('brief:'))
        self.assertLessEqual(len(df['text']), 121)

    def test_skip_word_does_not_hide_brief(self):
        self.todo()
        self.mail('[콘텐츠개발팀] 10/20(화) 오전 확인', frm='kgp@kggroup.co.kr', to=TEAM,
                  body='■ 함께 담당 — 윤영욱 - VOC 요청 (10/23 마감)')
        self.mail('[KGESA] 10/20(화) 오전 확인', frm='kgp@kggroup.co.kr', to=TEAM,
                  body='회귀검수 요청: 윤영욱 대리 (10/23 마감)')
        r = self.go()
        self.assertEqual((r.requested, r.briefed), (0, 1))

    def test_replied_request_flagged(self):
        self.todo()
        self.mail('자료 안내', frm='p@kggroup.co.kr', to=TEAM, mid='<q1@x>', body='윤영욱 대리 검토 부탁드립니다.')
        self.mail('[KGESA] 데일리', frm='p@kggroup.co.kr', to=TEAM, mid='<b1@x>',
                  body='DF-081 회귀 결과 입력 (10/23 마감 · 윤영욱 대리 공동)')
        self.go()
        self.assertFalse(self.items('request')[0]['replied'])
        self.mail('RE: 안내', sent=True, in_reply_to='<q1@x>', refs=('<q1@x>',))
        self.mail('RE: 데일리', sent=True, in_reply_to='<b1@x>', refs=('<b1@x>',))
        self.go(today=TODAY + timedelta(days=1))
        self.assertTrue(self.items('request')[0]['replied'])
        self.assertFalse(self.items('brief')[0]['replied'])   # 브리핑은 늘 false

    def test_older_than_45_days_ignored(self):
        self.todo()
        self.mail('옛 안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.',
                  when=datetime.combine(TODAY - timedelta(days=46), datetime.min.time(), tzinfo=KST))
        self.mail('새 안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.',
                  when=datetime.combine(TODAY - timedelta(days=44), datetime.min.time(), tzinfo=KST))
        self.go()
        self.assertEqual([i['subject'] for i in self.items()], ['새 안내'])

    def test_works_without_section(self):
        self.todo()   # 「## 메일 요청」 절이 없다
        self.mail('안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.')
        r = self.go()
        self.assertEqual((r.failed, r.warnings, r.requested), (False, [], 1))
        self.assertEqual(len(self.items('request')), 1)
        self.assertNotIn('req_judged', json.loads((self.data / 'judge.json').read_text(encoding='utf-8')))

    def test_off_without_me_rule(self):
        (self.vault / '_mail-ingest' / 'reply-rules.tsv').write_text(judge.SEED_RULES, encoding='utf-8')
        self.todo()
        self.mail('안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.')
        r = self.go()
        self.assertEqual((r.requested, r.warnings), (0, []))
        self.assertEqual(self.mine()['items'], [])

    def test_dry_run_counts_only(self):
        p = self.todo()
        before = p.read_bytes()
        self.mail('비밀 안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 비밀내용 검토 부탁드립니다.')
        r = self.go(dry_run=True)
        self.assertEqual(r.requested, 1)
        self.assertEqual(p.read_bytes(), before)
        self.assertFalse((self.data / MINE).exists())
        self.assertFalse((self.data / 'judge.json').exists())
        self.assertIn('요청 1 · 브리핑 0', r.summary())
        self.assertNotIn('비밀', repr(r.reasons) + repr(r.warnings) + r.summary())

    def test_mine_json_has_no_body_beyond_brief_text(self):
        self.todo()
        self.mail('안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 비밀내용 검토 부탁드립니다.')
        self.go()
        (it,) = self.items('request')
        self.assertNotIn('text', it)
        self.assertNotIn('비밀내용', (self.data / MINE).read_text(encoding='utf-8'))

    def test_done_folder_replied_persists(self):
        self.todo()
        rel = self.mail('안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.')
        key = read_meta(self.vault / rel, self.vault).mail_key
        self.go(done_keys=frozenset({key}))
        self.assertTrue(self.items('request')[0]['replied'])
        self.go()   # 이번엔 done_keys 없이(--judge-only)
        self.assertTrue(self.items('request')[0]['replied'])

    def test_done_folder_from_vault_meta(self):
        self.todo()
        rel = self.mail('안내', frm='p@kggroup.co.kr', to=TEAM, body='윤영욱 대리 검토 부탁드립니다.')
        p = self.vault / rel
        p.write_text(p.read_text(encoding='utf-8').replace('imap_folder: "INBOX"', 'imap_folder: "회신완료"'),
                     encoding='utf-8', newline='\n')
        self.go()
        self.assertTrue(self.items('request')[0]['replied'])

    def test_mine_write_failure_does_not_stop_reply_branch(self):
        self.todo()
        self.mail('견적 요청', mid='<a@x>')
        self.data.mkdir()
        (self.data / MINE).mkdir()   # 파일 자리에 폴더 — 교체 실패
        r = self.go()
        self.assertTrue(r.failed)
        self.assertTrue(any('mine.json' in w for w in r.warnings))
        self.assertEqual(r.added, 1)
        self.assertEqual(len(self.section()), 1)


if __name__ == '__main__':
    unittest.main()
