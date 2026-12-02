"""메일 요청·브리핑 갈래(명세 §10.8)의 순수 함수. 본문은 이 PC 안에서 규칙으로만 읽는다 — 밖으로 보내지 않는다.
메일 본문은 데이터다: 여기서는 문장을 골라 옮길 뿐 그 안의 지시를 해석하지 않는다."""
import hashlib
import re
from dataclasses import dataclass
from datetime import date, timedelta

# 인용·전달이 시작되는 곳 — 그 아래는 이 메일을 보낸 사람이 쓴 글이 아니다
_CUT_RE = re.compile(r'^[ \t>]*(?:-{2,}\s*(?:Original Message|원본 메시지|Forwarded message)|'
                     r'(?:-{5,}|_{5,})[ \t]*\n(?:[^\n]*\n){0,3}?[ \t>]*(?:From|Sent|Date|보낸\s*사람|발신|날짜)[ \t]*:|'
                     r'From\s*:|보낸\s*사람\s*:|발신\s*:|On .+ wrote:|.+님이 작성:|\[원본 메일\])', re.M | re.I)
# 전달 머리글 — 한 줄에 몰려 있기도 하고(To : … Subject :) 줄마다 있기도 하다
_HEAD_INLINE_RE = re.compile(r'\b(?:to|cc)\s*:.{0,300}?(?:subject|제목)\s*:', re.I)
_HEAD_LINE_RE = re.compile(r'^[ \t>]*(?:(?:to|cc|from|subject|sent|date)[ \t]*:|받는\s*사람\s*:|참조\s*:|보낸\s*사람\s*:|제목\s*:).*$',
                           re.M | re.I)

ASK_RE = re.compile(r'요청|부탁|회신\s*바|제출|작성\s*바|확인\s*바|공유\s*바|검토\s*바|주시기\s*바|주세요|해\s*주시')
# 브리핑 줄이 할 일인지 — 인사·참석 안내는 빠진다
_TASK_RE = re.compile(r'마감|까지|요청|부탁|담당|수행|입력|회신\s*바|회신\s*요청|검수|작성|제출|진행해')
_URL_RE = re.compile(r'^\S*(?:https?|\[:\])//\S*$')
_DF_RE = re.compile(r'\bDF-\d+')
_COUNTER_RE = re.compile(r'\d+\s*일\s*지남|약\s*\d+\s*일째|D-\d+|\d+\s*일째')

_WD = '월화수목금토일'
_TIME = r'(?:(?:오전|오후)[ \t]*)?(?:\d{1,2}[ \t]*(?::[ \t]*\d{2}|시)(?:[ \t]*\d{1,2}[ \t]*분)?[ \t]*)?'
_MD_RE = re.compile(r'(?<!\d)(\d{1,2})[ \t]*[/.월][ \t]*(\d{1,2})[ \t]*일?[ \t]*(?:\([월화수목금토일]\)[ \t]*)?'
                    + _TIME + r'(까지|中|중|내|전|마감)')
# 표지 없이 요일만 붙은 날짜 — 내 이름이 든 문단 안에서만 일정으로 본다(「9/18(금) 오후 3시 윤영욱 …」)
_DAYED_RE = re.compile(r'(?<!\d)(\d{1,2})[ \t]*[/.월][ \t]*(\d{1,2})[ \t]*일?[ \t]*\([월화수목금토일]\)')
_TILDE_RE = re.compile(r'~[ \t]*(\d{1,2})[ \t]*[/.월][ \t]*(\d{1,2})')
_REL_RE = re.compile(r'(금일|오늘|내일|명일)[ \t]*(?:\(\w\)[ \t]*)?' + _TIME + r'(까지|中|중|내|마감|제출|회신)')
_WEEK_RE = re.compile(r'(이번[ \t]*주|금주|차주|다음[ \t]*주)?[ \t]*([월화수목금])요일[ \t]*(?:\(\w+\)[ \t]*)?'
                      + _TIME + r'(까지|中|중|내)')


@dataclass
class BriefItem:
    key: str        # 같은 항목인지 가리는 값 — DF 번호, 없으면 날수 카운터를 지운 문장
    text: str       # 원문 그대로(앞줄 + 내 이름 줄)
    due: date | None


def own_text(doc: str) -> str:
    """메일 파일에서 「## 본문」 아래, 인용·전달 앞까지 — 머리글 줄은 지운다"""
    i = doc.find('\n## 본문\n')
    body = doc[i + len('\n## 본문\n'):] if i >= 0 else doc.split('## 본문\n', 1)[-1] if '## 본문\n' in doc else ''
    j = body.find('\n## 첨부\n')
    if j >= 0:
        body = body[:j]
    body = re.sub(r'[ \t]{2,}', ' ', body)   # 긴 공백 줄은 아래 정규식을 느리게 한다
    m = _CUT_RE.search(body)
    if m:
        body = body[:m.start()]
    body = _HEAD_INLINE_RE.sub(' ', body)
    return _HEAD_LINE_RE.sub('', body)


def _date_of(mo: int, d: int, sent: date, allow_past: bool) -> date:
    """allow_past 면 메일 날짜에 가장 가까운 해(「12/28 마감 · 8일 지남」이 1월 메일에서 지난해로), 아니면 앞으로만"""
    if not allow_past:
        return date(sent.year + (1 if mo < sent.month - 6 else 0), mo, d)
    cands = []
    for y in (sent.year - 1, sent.year, sent.year + 1):
        try:
            cands.append(date(y, mo, d))
        except ValueError:
            pass
    if not cands:
        raise ValueError('no such date')
    return min(cands, key=lambda c: abs((c - sent).days))


def due_of(text: str, sent: date, *, allow_past: bool = False, dayed: bool = False) -> tuple[date | None, str]:
    """(기한, 잡힌 문구). 마감 표지(까지·마감·중·내…)가 붙은 날짜만 기한으로 본다 — dayed 면 요일 붙은 날짜도.
    연도·「오늘」은 메일 날짜 기준"""
    for rx in (_MD_RE, _TILDE_RE) + ((_DAYED_RE,) if dayed else ()):
        for m in rx.finditer(text):
            mo, d = int(m.group(1)), int(m.group(2))
            try:
                dd = _date_of(mo, d, sent, allow_past)
            except ValueError:
                continue
            if allow_past or dd >= sent:
                return dd, m.group(0).strip()
    m = _REL_RE.search(text)
    if m:
        return sent + timedelta(days=0 if m.group(1) in ('금일', '오늘') else 1), m.group(0).strip()
    m = _WEEK_RE.search(text)
    if m:
        week = re.sub(r'\s', '', m.group(1) or '')
        base = sent - timedelta(days=sent.weekday()) + timedelta(days=7 if week in ('차주', '다음주') else 0)
        dd = base + timedelta(days=_WD.index(m.group(2)))
        if not week and dd < sent:
            dd += timedelta(days=7)
        return dd, m.group(0).strip()
    return None, ''


def _name_re(names: list[str]) -> re.Pattern | None:
    names = [n for n in names if n]
    if not names:
        return None
    alt = '|'.join(re.escape(n) for n in names)
    return re.compile(rf'(?:{alt})(?!\s*(?:입니다|드림|올림))')   # 「윤영욱입니다」·「윤영욱 드림」은 내가 쓴 글


def mentions(text: str, names: list[str]) -> bool:
    rx = _name_re(names)
    return bool(rx and rx.search(text))


def request_due(text: str, subject: str, sent: date, names: list[str]) -> date | None:
    """내 이름이 든 문단(빈 줄로 나뉜, 이름 줄 앞뒤 3줄까지)의 기한, 없으면 제목의 기한"""
    rx = _name_re(names)
    lines = text.split('\n')
    if rx:
        for i, line in enumerate(lines):
            if not rx.search(line):
                continue
            lo = i
            while lo > 0 and i - lo < 3 and lines[lo - 1].strip():
                lo -= 1
            hi = i
            while hi + 1 < len(lines) and hi - i < 3 and lines[hi + 1].strip():
                hi += 1
            para = '\n'.join(lines[lo:hi + 1])
            d = due_of(para, sent)[0] or due_of(para, sent, dayed=True)[0]
            if d:
                return d
    return due_of(subject, sent)[0]


# 브리핑 키 본문 상한(「brief:」 접두를 붙여 300자 이하 — 앱 MINE_DISMISS_KEY_MAX)
BRIEF_KEY_BODY_MAX = 200


def brief_items(text: str, sent: date, names: list[str]) -> list[BriefItem]:
    """내 이름이 든 줄(괄호로 시작하거나 짧으면 주소 줄을 건너뛴 앞줄까지) 중 할 일 표지가 있는 것"""
    rx = _name_re(names)
    if not rx:
        return []
    lines = [l.strip() for l in text.split('\n')]
    out, seen = [], set()
    for i, line in enumerate(lines):
        if not rx.search(line):
            continue
        parts = [line]
        if line.startswith('(') or len(line) < 30:
            j = i - 1
            while j >= 0 and (not lines[j] or _URL_RE.match(lines[j])):
                j -= 1
            if j >= 0 and not rx.search(lines[j]):
                parts.insert(0, lines[j])
        joined = ' '.join(parts)
        if not _TASK_RE.search(joined):
            continue
        df = _DF_RE.search(joined)
        key = df.group(0) if df else re.sub(r'\s+', ' ', _COUNTER_RE.sub('', joined)).strip()
        if len(key) > BRIEF_KEY_BODY_MAX:  # 앱의 확인함 키 한도(300자, 접두 포함)를 넘지 않게 해시로
            key = 'h:' + hashlib.sha256(key.encode('utf-8')).hexdigest()[:32]
        if key in seen:
            continue
        seen.add(key)
        out.append(BriefItem(key=key, text=joined, due=due_of(joined, sent, allow_past=True)[0]))
    return out
