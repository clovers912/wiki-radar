"""메일 원문 바이트 → MailRecord(명세 §6). 어떤 입력이어도 예외로 멈추지 않는다 — 못 읽는 조각은 원문 그대로 둔다.
본문은 데이터다: 여기서는 글로 바꾸기만 하고 해석하지 않는다."""
import email
import email.policy
import email.utils
import hashlib
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from email.header import decode_header
from email.message import Message
from html.parser import HTMLParser

MAX_BODY = 100_000
KST = timezone(timedelta(hours=9))

# 옛 한국어 문자 집합 이름 → 파이썬 코덱
_CHARSET_ALIASES = {'ks_c_5601-1987': 'cp949', 'ks_c_5601': 'cp949', 'euc-kr': 'cp949', 'euc_kr': 'cp949', 'ksc5601': 'cp949'}
_CONTROL_RE = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]')


@dataclass
class Attachment:
    name: str
    size: int
    sha256_12: str


@dataclass
class MailRecord:
    subject: str = ''
    from_name: str = ''
    from_addr: str = ''
    to: list = field(default_factory=list)
    cc: list = field(default_factory=list)
    date: datetime | None = None
    message_id: str = ''
    in_reply_to: str = ''
    references: list = field(default_factory=list)
    body: str = ''
    attachments: list = field(default_factory=list)


def _codec(charset: str | None) -> str | None:
    if not charset:
        return None
    c = charset.strip().strip('"').lower()
    return _CHARSET_ALIASES.get(c, c)


def _decode_bytes(data: bytes, charset: str | None) -> str:
    tried = []
    for codec in (_codec(charset), 'utf-8', 'cp949'):
        if not codec or codec in tried:
            continue
        tried.append(codec)
        try:
            return data.decode(codec)
        except (LookupError, UnicodeDecodeError):
            continue
    return data.decode('utf-8', 'replace')


def _unsurrogate(s: str) -> str:
    """인코딩 없이 8비트로 들어온 헤더(파이썬이 대리 문자로 둔 바이트)를 utf-8 → cp949 순으로 다시 읽는다."""
    if not re.search('[\udc80-\udcff]', s):
        return s
    return _decode_bytes(s.encode('utf-8', 'surrogateescape'), None)


def _header_text(value) -> str:
    """MIME 인코딩된 헤더를 푼다. 실패하거나 깨진 encoded-word 가 빈 글이 되면 원문 그대로."""
    if value is None:
        return ''
    raw = _unsurrogate(str(value))
    try:
        parts = []
        for chunk, charset in decode_header(raw):
            parts.append(_decode_bytes(chunk, charset) if isinstance(chunk, bytes) else chunk)
        text = ''.join(parts)
        if not text.strip() and raw.strip():
            text = raw
    except Exception:  # 깨진 encoded-word 등
        text = raw
    return _CONTROL_RE.sub('', re.sub(r'\s+', ' ', text)).strip()


def _raw(msg: Message, name: str) -> list[str]:
    """헤더 원문(compat32 의 get 은 8비트 헤더를 대체 문자로 망가뜨린 Header 를 돌려준다)"""
    key = name.lower()
    return [_unsurrogate(str(v)) for k, v in msg.raw_items() if k.lower() == key]


def _first(msg: Message, name: str) -> str | None:
    values = _raw(msg, name)
    return values[0] if values else None


def _addresses(msg: Message, name: str) -> list[tuple[str, str]]:
    values = _raw(msg, name)
    try:
        pairs = email.utils.getaddresses(values)
    except Exception:
        return []
    return [(_header_text(n), a.strip()) for n, a in pairs if a.strip() or n.strip()]


def _fmt(pair: tuple[str, str]) -> str:
    n, a = pair
    return f'{n} <{a}>' if n and a else (a or n)


class _HtmlText(HTMLParser):
    _BLOCK = {'p', 'div', 'br', 'li', 'tr', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'hr'}
    _SKIP = {'script', 'style', 'head', 'title'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in self._SKIP:
            self.skip += 1
        elif tag in self._BLOCK:
            self.out.append('\n')

    def handle_endtag(self, tag):
        if tag in self._SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag in self._BLOCK:
            self.out.append('\n')

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def html_to_text(html: str) -> str:
    p = _HtmlText()
    try:
        p.feed(html)
        p.close()
    except Exception:
        return re.sub(r'<[^>]+>', ' ', html)
    lines = [re.sub(r'[ \t\xa0]+', ' ', l).strip() for l in ''.join(p.out).split('\n')]
    return '\n'.join(lines)


# 글자 본문 칸에 든 HTML 태그. 꺾쇠 주소(<b@x>)·부등호는 태그로 보지 않는다
_HTML_TAG_RE = re.compile(
    r'</?(?:p|div|span|br|img|table|tbody|tr|td|th|font|html|body|head|meta|style|b|i|u|a|strong|em|center'
    r'|ul|ol|li|o:p|blockquote|hr)(?:\s[^<>]*)?/?>', re.I)
# 글자로 남은 스타일 규칙(영문 선택자 { 영문속성: 값 … }). {과정명}·{시간: 3} 같은 자리표시는 건드리지 않는다.
# 중첩 반복을 두지 않는다 — 긴 본문에서 되추적이 폭주한다(선택자는 길이 상한, 중괄호 안은 한 갈래로만 읽힌다)
_CSS_RULE_RE = re.compile(r'[#.]?[A-Za-z_][A-Za-z0-9_#.:*>,\[\]="\' \t-]{0,160}\{\s*[A-Za-z-]+\s*:[^{}]*\}\s*')
# 그룹웨어 수신 확인 주소가 글자 본문에 꺾쇠째 남은 것
_TRACK_LINK_RE = re.compile(r'<https?://[^<>\s]*/recipientMail\.do[^<>\s]*>')


def _strip_css(text: str) -> str:
    return _CSS_RULE_RE.sub('\n', text)


def _choose_body(plain: str | None, html: str | None) -> str:
    """본문 고르기. 글자 칸이 멀쩡하면 그것을, 그룹웨어처럼 글자 칸에 HTML 원문이나 스타일 규칙이 들었으면
    HTML 칸을(없으면 글자 칸을 HTML 로 풀어) 쓴다 — 실측(2026-10-20) 2,089통 중 약 1,300통이 그랬다"""
    if plain is not None and not _HTML_TAG_RE.search(plain) and not _CSS_RULE_RE.search(plain):
        return plain
    if html is not None:
        return _strip_css(html_to_text(html))
    if plain is None:
        return ''
    return _strip_css(html_to_text(plain) if _HTML_TAG_RE.search(plain) else plain)


def _payload(part: Message) -> bytes:
    try:
        data = part.get_payload(decode=True)
    except Exception:
        data = None
    if isinstance(data, bytes):
        return data
    raw = part.get_payload()
    return raw.encode('utf-8', 'replace') if isinstance(raw, str) else b''


def _is_attachment(part: Message) -> bool:
    """첨부인가. 본문에 끼운 그림(Content-ID 로 본문이 참조, 보통 inline)은 이름이 있어도 첨부가 아니다
    — 그룹웨어 실측(2026-10-20)에서 서명·인용 그림이 통마다 4~24개씩 붙어 있었다"""
    disp = (_first(part, 'Content-Disposition') or '').strip().lower()
    if disp.startswith('attachment'):
        return True
    if _first(part, 'Content-ID'):
        return False
    return bool(_filename(part))


def _filename(part: Message) -> str:
    """첨부 이름. 파트 머리도 8비트 원문으로 올 수 있어(compat32 의 get 은 Header 로 망가뜨린다) 원문을 다시 읽은
    머리로 RFC 2231·encoded-word 를 푼다"""
    probe = Message()
    for name in ('Content-Disposition', 'Content-Type'):
        value = _first(part, name)
        if value is not None:
            probe[name] = value
    try:
        return _header_text(probe.get_filename())
    except Exception:
        return ''


def _clean_body(text: str) -> str:
    text = _CONTROL_RE.sub('', text.replace('\r\n', '\n').replace('\r', '\n'))
    text = re.sub(r'\n{4,}', '\n\n\n', text).strip('\n')
    if len(text) > MAX_BODY:
        text = f'{text[:MAX_BODY]}\n\n(이하 생략 — {len(text)}자)'
    return text


def _parse_date(value) -> datetime | None:
    if not value:
        return None
    try:
        d = email.utils.parsedate_to_datetime(str(value))
    except Exception:
        return None
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=KST)


def parse_message(raw: bytes) -> MailRecord:
    rec = MailRecord()
    try:
        msg = email.message_from_bytes(raw, policy=email.policy.compat32)
    except Exception:
        rec.body = _clean_body(raw.decode('utf-8', 'replace'))
        return rec

    rec.subject = _header_text(_first(msg, 'Subject'))
    frm = _addresses(msg, 'From')
    if frm:
        rec.from_name, rec.from_addr = frm[0]
    rec.to = [_fmt(p) for p in _addresses(msg, 'To')]
    rec.cc = [_fmt(p) for p in _addresses(msg, 'Cc')]
    rec.date = _parse_date(_first(msg, 'Date'))
    rec.message_id = _header_text(_first(msg, 'Message-ID'))
    rec.in_reply_to = _header_text(_first(msg, 'In-Reply-To'))
    rec.references = _header_text(_first(msg, 'References')).split()

    plain = html = None
    for part in msg.walk():
        if part.is_multipart():
            continue
        if _is_attachment(part):
            data = _payload(part)
            name = _filename(part) or '(이름 없음)'
            rec.attachments.append(Attachment(name, len(data), hashlib.sha256(data).hexdigest()[:12]))
            continue
        ctype = part.get_content_type()
        if ctype == 'text/plain' and plain is None:
            plain = _decode_bytes(_payload(part), part.get_content_charset())
        elif ctype == 'text/html' and html is None:
            html = _decode_bytes(_payload(part), part.get_content_charset())
    rec.body = _clean_body(_TRACK_LINK_RE.sub('', _choose_body(plain, html)))
    return rec
