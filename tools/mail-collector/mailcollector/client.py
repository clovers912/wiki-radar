"""IMAP 접속(명세 §1). 서버는 읽기만 한다 — 이 클래스에는 읽기 명령만 있다(EXAMINE·UID SEARCH·UID FETCH BODY.PEEK[]·
UID FETCH (FLAGS BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)]) — 읽음 상태 스냅숏, PEEK 라 읽음 표시를 바꾸지 않는다).
쓰기 명령(STORE·COPY·MOVE·EXPUNGE·CREATE·DELETE·RENAME·APPEND)은 메서드로 만들지 않는다."""
import imaplib
import ssl
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Protocol

_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
_FETCH_ITEMS = '(UID FLAGS INTERNALDATE BODY.PEEK[])'
_FLAGS_ITEMS = '(UID FLAGS BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])'
_MID_RE = re.compile(rb'^message-id:[ \t]*((?:.|\r?\n[ \t])*)', re.IGNORECASE | re.MULTILINE)
TIMEOUT_S = 60


@dataclass
class Fetched:
    uid: int
    flags: frozenset
    internaldate: datetime | None
    raw: bytes


class MailClient(Protocol):
    def list_folders(self) -> list[bytes]: ...
    def examine(self, folder_raw: str) -> tuple[int, int]: ...
    def search_since(self, d: date) -> list[int]: ...
    def search_after(self, last_uid: int) -> list[int]: ...
    def fetch(self, uids: list[int]) -> list[Fetched]: ...
    def fetch_flags(self, uids: list[int]) -> list[tuple[int, frozenset, str]]: ...
    def logout(self) -> None: ...


def message_id_of(header: bytes) -> str:
    """HEADER.FIELDS (MESSAGE-ID) 응답에서 Message-ID 값(접힌 줄은 펴서). 없으면 ''"""
    m = _MID_RE.search(header or b'')
    if not m:
        return ''
    return re.sub(rb'\s+', b' ', m.group(1)).decode('ascii', 'replace').strip()


def _quote(name: str) -> str:
    return '"' + name.replace('\\', '\\\\').replace('"', '\\"') + '"'


def _imap_date(d: date) -> str:
    return f'{d.day:02d}-{_MONTHS[d.month - 1]}-{d.year}'


def _internaldate(s: str) -> datetime | None:
    m = re.match(r'\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})', s)
    if not m or m.group(2).title() not in _MONTHS:
        return None
    sign = 1 if m.group(7) == '+' else -1
    tz = timezone(sign * timedelta(hours=int(m.group(8)), minutes=int(m.group(9))))
    try:
        return datetime(int(m.group(3)), _MONTHS.index(m.group(2).title()) + 1, int(m.group(1)),
                        int(m.group(4)), int(m.group(5)), int(m.group(6)), tzinfo=tz)
    except ValueError:
        return None


def parse_fetch_response(data: list) -> list[Fetched]:
    """imaplib 의 UID FETCH 응답 → Fetched. 항목 순서는 서버 마음이라(RFC 3501) 본문 리터럴 뒤에 오는 줄
    (b' UID 5 FLAGS (...))')도 그 메일의 머리로 합쳐 읽는다."""
    out = []
    for i, item in enumerate(data):
        if not isinstance(item, tuple) or len(item) < 2:
            continue
        head = item[0].decode('ascii', 'replace') if isinstance(item[0], bytes) else str(item[0])
        if i + 1 < len(data) and isinstance(data[i + 1], bytes):
            head += ' ' + data[i + 1].decode('ascii', 'replace')
        uid = re.search(r'UID (\d+)', head)
        if not uid:
            continue
        flags = re.search(r'FLAGS \(([^)]*)\)', head)
        when = re.search(r'INTERNALDATE "([^"]*)"', head)
        out.append(Fetched(
            uid=int(uid.group(1)),
            flags=frozenset(f.lower() for f in (flags.group(1).split() if flags else [])),
            internaldate=_internaldate(when.group(1)) if when else None,
            raw=item[1] if isinstance(item[1], bytes) else b'',
        ))
    return out


def _uids(data: list) -> list[int]:
    raw = b' '.join(d for d in data if isinstance(d, bytes))
    return [int(x) for x in raw.split() if x.isdigit()]


class ImapClient:
    def __init__(self, host: str, port: int, user: str, password: str):
        # 인증서를 확인한다(기본값은 확인하지 않아 사내망에서 비밀번호를 가로챌 수 있다). 실패하면 접속 오류(종료 코드 2)
        self._m = imaplib.IMAP4_SSL(host, port, ssl_context=ssl.create_default_context(), timeout=TIMEOUT_S)
        self._m.login(user, password)

    def _ok(self, typ, data, what: str):
        if typ != 'OK':
            raise imaplib.IMAP4.error(f'{what} 실패: {typ}')
        return data

    def list_folders(self) -> list[bytes]:
        data = self._ok(*self._m.list(), 'LIST')
        out = []
        for d in data:
            if isinstance(d, bytes):
                if d.strip():  # 리터럴 뒤에 붙어 오는 빈 조각(b'')은 줄이 아니다
                    out.append(d)
            elif isinstance(d, tuple) and len(d) >= 2 and isinstance(d[0], bytes) and isinstance(d[1], bytes):
                # 이름이 리터럴로 온 경우: (b'(...) "/" {10}', b'folder nam') → 따옴표로 감싼 한 줄로
                head = re.sub(rb'\{\d+\}\s*$', b'', d[0]).rstrip()
                name = d[1].replace(b'\\', b'\\\\').replace(b'"', b'\\"')
                out.append(head + b' "' + name + b'"')
        return out

    def examine(self, folder_raw: str) -> tuple[int, int]:
        data = self._ok(*self._m.select(_quote(folder_raw), readonly=True), 'EXAMINE')
        exists = int(data[0]) if data and data[0] and data[0].isdigit() else 0
        _, uv = self._m.response('UIDVALIDITY')
        uidvalidity = int(uv[0]) if uv and uv[0] and uv[0].isdigit() else 0
        return uidvalidity, exists

    def search_since(self, d: date) -> list[int]:
        return _uids(self._ok(*self._m.uid('SEARCH', None, 'SINCE', _imap_date(d)), 'SEARCH'))

    def search_after(self, last_uid: int) -> list[int]:
        found = _uids(self._ok(*self._m.uid('SEARCH', None, 'UID', f'{last_uid + 1}:*'), 'SEARCH'))
        return [u for u in found if u > last_uid]

    def fetch(self, uids: list[int]) -> list[Fetched]:
        if not uids:
            return []
        data = self._ok(*self._m.uid('FETCH', ','.join(str(u) for u in uids), _FETCH_ITEMS), 'FETCH')
        return parse_fetch_response(data)

    def fetch_flags(self, uids: list[int]) -> list[tuple[int, frozenset, str]]:
        """(UID, 플래그, Message-ID) — 본문은 받지 않는다"""
        if not uids:
            return []
        data = self._ok(*self._m.uid('FETCH', ','.join(str(u) for u in uids), _FLAGS_ITEMS), 'FETCH')
        return [(f.uid, f.flags, message_id_of(f.raw)) for f in parse_fetch_response(data)]

    def logout(self) -> None:
        try:
            self._m.logout()
        except Exception:
            pass
