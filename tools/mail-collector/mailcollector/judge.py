"""회신 대기 적재(명세 §10). 볼트에 쌓인 메일 파일의 frontmatter 만 읽어 회신이 필요한 메일을 고르고,
`내 할 일.md` 의 「메일 회신 대기」 절에 할 일 줄로 붙이고, 답장했거나 `회신완료` 폴더로 옮긴 메일의 줄을 닫는다.
규칙 파일에 내 이름(`me`)이 있으면 단체 메일 중 본문에서 내게 요청한 것과 브리핑 메일(`brief`)의 내 몫을
데이터 폴더의 `mine.json` 으로 쓴다(§10.8 — 이때만 본문을 이 PC 안에서 읽고, 할 일 파일에는 쓰지 않는다).
서버·외부 서비스에는 아무것도 보내지 않는다. 화면·로그에는 개수만 남긴다."""
import json
import os
import re
import tempfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

from .render import defang
from .request import ASK_RE, brief_items, mentions, own_text, request_due
from .state import replace_with_retry, save_state

TODO_REL = '_private/mgmt/내 할 일.md'
SECTION_PREFIX = '## 메일 회신 대기'
DONE_FOLDER = '회신완료'
MINE_NAME = 'mine.json'
MINE_DAYS = 45
RULES_REL = Path('_mail-ingest') / 'reply-rules.tsv'
BACKUP_ROOT = '_todo-sync/backup'
STATE_NAME = 'judge.json'
FIRST_DAYS = 7
WRITE_TRIES = 3
SUBJECT_LIMIT = 60
SENDER_LIMIT = 20
BRIEF_LIMIT = 120
SENT_BUCKET = '_보낸메일'

SEED_RULES = """# 메일 수집기 — 회신 대기 판단 규칙(명세 §10.2). 한 줄에 「종류<TAB>낱말」. 대소문자 무시 부분 일치.
# need = 제목에 있으면 회신 대기 후보 · skip = 제목에 있으면 건너뜀 · skip-from = 보낸 사람 주소에 있으면 건너뜀
# me = 본문에서 찾을 내 이름(없으면 「메일 요청」 갈래는 꺼짐) · brief = 제목에 있으면 그 메일의 내 몫만 브리핑(§10.8)
need\t요청
need\t문의
need\t회신
need\t확인 부탁
need\t확인부탁
need\t검토
need\t협조
need\t승인
need\t의견
need\t견적
need\t제출
need\t부탁
need\t가능 여부
need\t가능여부
need\t여쭙
need\t요망
need\t바랍니다
need\t기한
need\t마감
need\t?
skip\t광고
skip\t뉴스레터
skip\tnewsletter
skip\t수신거부
skip\t자동발송
skip\t공지
skip\t알림
skip\tnotification
skip\t청구서
skip\t명세서
skip\t영수증
skip\t구독
skip\t웨비나
skip\twebinar
skip-from\tnoreply
skip-from\tno-reply
skip-from\tdonotreply
skip-from\tdo-not-reply
skip-from\tmailer-daemon
skip-from\tpostmaster
skip-from\tnotification
skip-from\tnewsletter
skip-from\tflow.team
skip-from\tkg-mail-02
"""

_ADDR_RE = re.compile(r'<([^<>]+)>\s*$')
_CONTROL_RE = re.compile(r'[\x00-\x1f\x7f-\x9f]')
_MAIL_FIELD_RE = re.compile(r'\[mail::\s*((?:[^\[\]]|\[[^\[\]]*\])*)\]')
_THREAD_FIELD_RE = re.compile(r'\[thread::\s*([^\]]*)\]')
_APP_READABLE = re.compile(r'(?:[^\[\]]|\[[^\[\]]*\])*')  # 앱(checkbox.ts FIELD_RE)이 [mail::] 값으로 읽는 모양
_OPEN_RE = re.compile(r'^- \[ \] ')
_FORWARD_RE = re.compile(r'^\s*(?:\[[^\]]*\]\s*)*(?:fw|fwd|전달)\s*[:：]', re.IGNORECASE)
_MANAGED_RE = re.compile(r'\s*\[(?:done|wip|owner)::[^\]]*\]')


@dataclass
class ReplyRules:
    need: list = field(default_factory=list)
    skip: list = field(default_factory=list)
    skip_from: list = field(default_factory=list)
    me: list = field(default_factory=list)
    brief: list = field(default_factory=list)  # 원래 대소문자(줄 머리에 그대로 쓴다)


@dataclass
class MailMeta:
    rel: str
    subject: str = ''
    from_name: str = ''
    from_addr: str = ''
    to: list = field(default_factory=list)
    cc: list = field(default_factory=list)
    date: str = ''
    message_id: str = ''
    mail_key: str = ''
    in_reply_to: str = ''
    references: list = field(default_factory=list)
    folder: str = ''
    imap_folder: str = ''
    ingested: str = ''


@dataclass
class JudgeResult:
    added: int = 0
    closed: int = 0
    requested: int = 0
    briefed: int = 0
    mine_on: bool = False
    reasons: Counter = field(default_factory=Counter)
    warnings: list = field(default_factory=list)
    failed: bool = False

    def summary(self) -> str:
        return (f'회신 대기 +{self.added}(대기 {self.reasons["need-added"]} · 애매 {self.reasons["maybe-added"]}) '
                f'닫음 {self.closed}' + (f' · 요청 {self.requested} · 브리핑 {self.briefed}' if self.mine_on else ''))


def parse_reply_rules(text: str) -> ReplyRules:
    r = ReplyRules()
    target = {'need': r.need, 'skip': r.skip, 'skip-from': r.skip_from, 'me': r.me, 'brief': r.brief}
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        kind, _, word = line.partition('\t')
        kind, word = kind.strip(), word.strip()
        if kind in target and word:
            target[kind].append(word if kind in ('me', 'brief') else word.casefold())
    return r


def _addr(entry: str) -> str:
    m = _ADDR_RE.search(entry or '')
    return (m.group(1) if m else entry or '').strip().casefold()


def read_meta(path: Path, vault: Path) -> MailMeta | None:
    """수집기가 쓴 메일 파일의 frontmatter(render.py 모양: 문자열은 JSON 따옴표, 목록은 '  - ')만 읽는다"""
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            head = f.read(16384)
    except OSError:
        return None
    lines = head.splitlines()
    if not lines or lines[0] != '---':
        return None
    values: dict = {}
    key = None
    for line in lines[1:]:
        if line == '---':
            break
        if line.startswith('  - ') and key:
            try:
                values.setdefault(key, []).append(json.loads(line[4:]))
            except ValueError:
                pass
            continue
        m = re.match(r'^([a-z_]+):(?: (.*))?$', line)
        if not m:
            continue
        key, v = m.group(1), (m.group(2) or '')
        if v in ('', '[]'):
            values[key] = []
        elif v.startswith('"'):
            try:
                values[key] = json.loads(v)
            except ValueError:
                values[key] = v
        else:
            values[key] = v
    else:
        return None
    if values.get('source_type') != 'email':
        return None

    def s(k):
        v = values.get(k)
        return v if isinstance(v, str) else ''

    def lst(k):
        v = values.get(k)
        return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []

    frm = s('from')
    m = _ADDR_RE.search(frm)
    return MailMeta(
        rel=path.relative_to(vault).as_posix(), subject=s('subject'),
        from_name=frm[:m.start()].strip() if m else '', from_addr=_addr(frm),
        to=[_addr(x) for x in lst('to')], cc=[_addr(x) for x in lst('cc')], date=s('date'),
        message_id=s('message_id'), mail_key=s('mail_key'), in_reply_to=s('in_reply_to'),
        references=lst('references'), folder=s('folder'), imap_folder=s('imap_folder'), ingested=s('ingested'))


def _is_mine(m: MailMeta, own: str) -> bool:
    return m.folder == SENT_BUCKET or (bool(own) and m.from_addr == own)


def brief_word(m: MailMeta, rules: ReplyRules) -> str:
    subject = m.subject.casefold()
    return next((w for w in rules.brief if w.casefold() in subject), '')


def decide(m: MailMeta, *, own: str, rules: ReplyRules, replied) -> str:
    """need · maybe · brief 또는 건너뛴 사유(sent · skip-from · skip · replied · not-addressed · none)"""
    own = own.strip().casefold()
    subject = m.subject.casefold()
    if _is_mine(m, own):
        return 'sent'
    if any(w in m.from_addr for w in rules.skip_from):
        return 'skip-from'
    if brief_word(m, rules):  # 브리핑 메일은 회신 대기로 올리지 않는다 — 내 몫은 「메일 요청」 절(§10.8)
        return 'brief'
    if any(w in subject for w in rules.skip):
        return 'skip'
    if m.message_id and m.message_id in replied:
        return 'replied'
    in_to, in_cc = own in m.to, own in m.cc
    if not in_to and not in_cc:
        return 'not-addressed'
    if any(w in subject for w in rules.need):
        return 'need' if in_to else 'maybe'
    if in_to and len(m.to) == 1:
        return 'maybe'
    return 'none'


def _clean(text: str, limit: int) -> str:
    t = _CONTROL_RE.sub('', re.sub(r'\s+', ' ', text or '')).strip()
    t = defang(t).replace('#', '＃').replace('[', '［').replace(']', '］').replace('::', '：：')
    return t if len(t) <= limit else t[:limit].rstrip() + '…'


def thread_id(m: MailMeta) -> str:
    raw = (m.references[0] if m.references else '') or m.in_reply_to or m.message_id
    return raw.strip().strip('<>').replace(']', '').replace('[', '').strip()


def todo_line(m: MailMeta, pri: int) -> tuple[str, bool]:
    """할 일 줄과, [mail::] 를 넣었는지(앱이 읽을 수 있는 경로일 때만)"""
    sender = m.from_name or m.from_addr.split('@', 1)[0]
    parts = [f'- [ ] 회신: {_clean(m.subject, SUBJECT_LIMIT) or "(제목 없음)"} — {_clean(sender, SENDER_LIMIT) or "(보낸이 없음)"}',
             '#내할일', f'[pri:: {pri}]']
    # '#' 이 든 경로는 Obsidian·앱이 그 뒤를 태그로 읽는다(제목의 '#내할일' 이 파일 이름에 그대로 남는다)
    has_mail = bool(_APP_READABLE.fullmatch(m.rel)) and '#' not in m.rel
    if has_mail:
        parts.append(f'[mail:: {m.rel}]')
    tid = thread_id(m)
    if tid:
        parts.append(f'[thread:: {tid}]')
    if m.date[:10]:
        parts.append(f'[opened:: {m.date[:10]}]')
    return ' '.join(parts), has_mail


def _read_doc(vault: Path, m: MailMeta) -> str:
    try:
        return (vault / m.rel).read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def close_line(line: str, today: str) -> str:
    """앱의 「완료」와 같은 모양: 체크 + 관리필드(done·wip·owner) 지우고 done 만"""
    out = re.sub(r'^- \[[ xX]\]', '- [x]', line, count=1)
    out = _MANAGED_RE.sub('', out).rstrip()
    return f'{out} [done:: {today}]'


def _load_rules(vault: Path, dry_run: bool) -> ReplyRules:
    path = vault / RULES_REL
    if path.exists():
        return parse_reply_rules(path.read_text(encoding='utf-8-sig'))
    if not dry_run:
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with open(path, 'x', encoding='utf-8', newline='\n') as f:
                f.write(SEED_RULES)
        except FileExistsError:
            return parse_reply_rules(path.read_text(encoding='utf-8-sig'))
    return parse_reply_rules(SEED_RULES)


def _load_state(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        if isinstance(data, dict) and isinstance(data.get('judged'), list):
            return data
    except (OSError, ValueError):
        pass
    return {}


def _section_bounds(lines: list[str], prefix: str = SECTION_PREFIX) -> tuple[int, int] | None:
    """(절 제목 줄, 절 끝 다음 줄) — 끝은 다음 1·2단계 제목 또는 파일 끝"""
    start = next((i for i, l in enumerate(lines) if l.rstrip().startswith(prefix)), None)
    if start is None:
        return None
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^#{1,2} ', lines[i])), len(lines))
    return start, end


class _Changed(Exception):
    pass


def _split(data: bytes) -> tuple[bool, str, list[str], bool]:
    """(BOM, 쓸 줄바꿈, 줄들, 끝 줄바꿈 여부). 줄바꿈이 섞여 있어도 어느 것으로든 나누고, 쓸 때는 많은 쪽으로 맞춘다
    — 앱의 쓰기(writeback.ts · fsutil.splitLines)와 같다. 여러 도구(Obsidian·open_loops·앱)가 이 파일을 고친다"""
    bom = data.startswith(b'\xef\xbb\xbf')
    text = data[3:].decode('utf-8') if bom else data.decode('utf-8')
    crlf = text.count('\r\n')
    nl = '\r\n' if crlf and crlf >= text.count('\n') - crlf else '\n'
    lines = re.split(r'\r\n|\n|\r', text)
    ends = len(lines) > 1 and lines[-1] == ''
    if ends or lines == ['']:
        lines.pop()
    return bom, nl, lines, ends


def run_judge(*, vault: Path, data_dir: Path, own: str, today: date, dry_run: bool = False,
              done_keys=frozenset(), now: datetime | None = None, before_replace=None) -> JudgeResult:
    result = JudgeResult()
    own = (own or '').strip().casefold()
    state_path = data_dir / STATE_NAME
    state = _load_state(state_path)
    since = state.get('since') or (today - timedelta(days=FIRST_DAYS)).isoformat()
    judged = set(state.get('judged') or [])
    rules = _load_rules(vault, dry_run)
    req_on = bool(rules.me)
    metas = [m for m in (read_meta(p, vault) for p in sorted((vault / 'raw' / 'mail').rglob('*.md'))) if m]
    by_rel = {m.rel: m for m in metas}
    replied = set()
    for m in metas:
        # 전달(FW·전달)은 답장이 아니다 — 많은 메일 프로그램이 전달에도 In-Reply-To·References 를 단다
        if _is_mine(m, own) and not _FORWARD_RE.match(m.subject):
            replied.update(x for x in [m.in_reply_to, *m.references] if x)

    # 회신완료 폴더의 메일: 이번에 받은 것 + 지난 실행이 남긴 것 + 파일이 그 폴더에서 받은 것(mine.json 은 매번 다시 만든다)
    done_all = set(done_keys) | set(state.get('done') or []) | {
        m.mail_key for m in metas if m.mail_key and m.imap_folder.rsplit('/', 1)[-1].strip() == DONE_FOLDER}
    done_all &= {m.mail_key for m in metas if m.mail_key}
    try:
        if req_on:
            items = _mine_items(vault, metas, own=own, rules=rules, replied=replied, done_keys=done_all, today=today)
            result.mine_on = True
            result.requested = sum(1 for i in items if i['kind'] == 'request')
            result.briefed = len(items) - result.requested
        else:
            items = []
        if not dry_run:
            _write_mine(data_dir / MINE_NAME, items, now or datetime.now())
    except (OSError, ValueError) as err:  # 이 갈래가 실패해도 회신 대기 갈래는 계속한다 — 종류만 남기고 내용은 남기지 않는다
        result.failed = True
        result.warnings.append(f'{MINE_NAME} 를 쓰지 못했습니다({type(err).__name__}) — 회신 대기 갈래는 계속합니다')

    todo_path = vault / TODO_REL
    for attempt in range(WRITE_TRIES):
        try:
            st = os.stat(todo_path)
            data = todo_path.read_bytes()
        except OSError:
            result.failed = True
            result.warnings.append(f'할 일 파일이 없습니다: {TODO_REL}')
            return result
        bom, nl, lines, ends = _split(data)
        bounds = _section_bounds(lines)
        if bounds is None:
            result.failed = True
            result.warnings.append(f'할 일 파일에 「{SECTION_PREFIX}」 절이 없어 아무것도 쓰지 않았습니다')
            return result
        start, end = bounds

        # 이미 있는 줄: 메일 경로(파일 전체) · 열린 줄의 스레드(절 안) · 닫기
        reasons = Counter()
        present_rel = set()
        open_threads = set()
        closed = 0
        for i, line in enumerate(lines):
            mm = _MAIL_FIELD_RE.search(line)
            rel = mm.group(1).strip() if mm else ''
            if rel:
                present_rel.add(rel)
            if not (start < i < end) or not _OPEN_RE.match(line) or '[owner::' in line:
                continue
            meta = by_rel.get(rel)
            tf = _THREAD_FIELD_RE.search(line)
            tid = tf.group(1).strip() if tf else (thread_id(meta) if meta else '')
            if meta and ((meta.message_id and meta.message_id in replied) or meta.mail_key in done_keys):
                lines[i] = close_line(line, today.isoformat())
                closed += 1
            elif tid:
                open_threads.add(tid)

        new_lines: list[tuple[str, str]] = []  # (정렬 키, 줄)
        newly_judged = set()
        for m in metas:
            key = m.mail_key or m.rel
            if key in judged or (m.date or m.ingested)[:10] < since:
                continue
            newly_judged.add(key)
            if m.mail_key and m.mail_key in done_keys:  # 이미 「회신완료」 폴더로 옮긴 메일(리뷰 #2)
                reasons['done-folder'] += 1
                continue
            verdict = decide(m, own=own, rules=rules, replied=replied)
            if verdict not in ('need', 'maybe'):
                reasons[verdict] += 1
                continue
            if m.rel in present_rel:
                reasons['exists'] += 1
                continue
            if thread_id(m) and thread_id(m) in open_threads:
                reasons['same-thread'] += 1
                continue
            line, has_mail = todo_line(m, 2 if verdict == 'need' else 3)
            if not has_mail:
                reasons['no-mail-field'] += 1
            reasons[f'{verdict}-added'] += 1
            open_threads.add(thread_id(m))
            new_lines.append(((m.date, m.rel), line))
        new_lines.sort()

        result.reasons = reasons
        result.added = len(new_lines)
        result.closed = closed
        if reasons['no-mail-field']:
            result.warnings.append(f'메일 경로를 줄에 넣지 못한 줄 {reasons["no-mail-field"]}개(파일 이름의 대괄호)')
        if dry_run:
            return result
        if not new_lines and not closed:
            break

        block = [l for _, l in new_lines]
        if block:
            last = max(i for i in range(start, end) if lines[i].strip() or i == start)
            lines[last + 1:last + 1] = block
        out = nl.join(lines) + (nl if ends else '')
        payload = (b'\xef\xbb\xbf' if bom else b'') + out.encode('utf-8')
        stamp = (now or datetime.now()).strftime('%Y%m%dT%H%M%S')
        try:
            _write(todo_path, vault, payload, original=data, stat=st, stamp=stamp, before_replace=before_replace)
            break
        except _Changed:
            continue
    else:
        result.failed = True
        result.warnings.append('할 일 파일이 계속 바뀌어 쓰지 못했습니다(다음 실행이 다시 시도)')
        return result

    save_state(state_path, {'since': since, 'judged': sorted(judged | newly_judged), 'done': sorted(done_all)})
    return result


def _plain(text: str, limit: int) -> str:
    t = _CONTROL_RE.sub('', re.sub(r'\s+', ' ', text or '')).strip()
    return t if len(t) <= limit else t[:limit].rstrip() + '…'


def _mine_items(vault: Path, metas: list, *, own: str, rules: ReplyRules, replied: set, done_keys,
                today: date) -> list[dict]:
    """§10.8 — 최근 45일 메일에서 내게 온 요청과 브리핑 항목. 요청은 본문을 옮기지 않고, 브리핑만 원문 줄(120자)을 싣는다"""
    floor = (today - timedelta(days=MINE_DAYS)).isoformat()
    out: dict[str, tuple] = {}  # 키 → (정렬 키, 항목) — 같은 브리핑 키는 가장 최근 메일 하나
    for m in metas:
        sent_s = (m.date or m.ingested)[:10]
        if sent_s < floor:
            continue
        verdict = decide(m, own=own, rules=rules, replied=frozenset())  # 답장한 요청도 남기고 replied 로 표시한다
        if verdict not in ('brief', 'not-addressed', 'none'):
            continue
        try:
            sent = date.fromisoformat(sent_s)
        except ValueError:
            sent = today
        text = own_text(_read_doc(vault, m))
        base = {'mail': m.rel, 'subject': _plain(m.subject, SUBJECT_LIMIT) or '(제목 없음)',
                'from': _plain(m.from_name or m.from_addr.split('@', 1)[0], SENDER_LIMIT) or '(보낸이 없음)',
                'date': sent_s}
        order = (sent_s, m.rel)
        if verdict == 'brief':
            word = brief_word(m, rules)
            for it in brief_items(text, sent, rules.me):
                key = f'brief:{it.key}'
                if key in out and out[key][0] >= order:
                    continue
                item = {'key': key, 'kind': 'brief', 'word': _plain(word, SENDER_LIMIT), **base,
                        'due': it.due.isoformat() if it.due else None,
                        'text': _plain(it.text, BRIEF_LIMIT), 'replied': False}
                if item['due'] is None:
                    del item['due']
                out[key] = (order, item)
            continue
        if not (mentions(text, rules.me) and ASK_RE.search(text)):
            continue
        key = f'req:{m.mail_key or m.rel}'
        due = request_due(text, m.subject, sent, rules.me)
        item = {'key': key, 'kind': 'request', **base, 'replied':
                bool((m.message_id and m.message_id in replied) or (m.mail_key and m.mail_key in done_keys))}
        if due:
            item['due'] = due.isoformat()
        out[key] = (order, item)
    return [it for _, it in sorted(out.values(), key=lambda t: (t[0], t[1]['key']))]


def _write_mine(path: Path, items: list[dict], now: datetime) -> None:
    """mine.json 을 통째로 다시 쓴다(임시 파일 → 교체). 앱이 읽는 파일이라 반쯤 쓴 상태가 보이면 안 된다"""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({'version': 1, 'generated': now.replace(microsecond=0).isoformat(), 'items': items},
                         ensure_ascii=False, indent=2)
    fd, tmp = tempfile.mkstemp(prefix='.' + path.name + '.', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as f:
            f.write(payload + '\n')
            f.flush()
            os.fsync(f.fileno())
        replace_with_retry(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def _write(path: Path, vault: Path, payload: bytes, *, original: bytes, stat, stamp: str, before_replace) -> None:
    backup = vault / BACKUP_ROOT / stamp / TODO_REL
    if not backup.exists():
        backup.parent.mkdir(parents=True, exist_ok=True)
        backup.write_bytes(original)
    fd, tmp = tempfile.mkstemp(prefix='.' + path.name + '.', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        if before_replace:
            before_replace()
        cur = os.stat(path)
        if (cur.st_mtime_ns, cur.st_size) != (stat.st_mtime_ns, stat.st_size):
            raise _Changed()
        replace_with_retry(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
