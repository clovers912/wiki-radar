"""대상 폴더 고르기(명세 §3). LIST 응답 한 줄 → Folder, 받을 폴더인가, 보낸편지함인가."""
import re
from dataclasses import dataclass

from . import mutf7


@dataclass(frozen=True)
class Folder:
    raw: str  # 서버에 보낼 이름(수정 UTF-7 그대로)
    name: str  # 사람이 읽는 이름
    attrs: frozenset  # '\\sent' 처럼 소문자화한 속성


_LIST_RE = re.compile(r'^\((?P<attrs>[^)]*)\)\s+(?P<delim>"[^"]*"|NIL)\s+(?P<name>.+)$')

# 받지 않는 폴더: 이 이름이거나 그 아래 폴더(대소문자 무시)
_SKIP_NAMES = {'trash', 'drafts', 'junk', 'spam', '휴지통', '임시 보관함', '임시보관함', '스팸', '정크', '동기화 문제', 'sync issues'}
_SKIP_ATTRS = {'\\noselect', '\\trash', '\\drafts', '\\junk'}
_SENT_NAMES = {'sent', 'sent messages', '보낸 편지함', '보낸편지함'}


def parse_list_line(line: bytes) -> Folder | None:
    m = _LIST_RE.match(line.decode('ascii', 'replace').strip())
    if not m:
        return None
    raw = m.group('name').strip()
    if len(raw) >= 2 and raw.startswith('"') and raw.endswith('"'):
        raw = raw[1:-1].replace('\\"', '"').replace('\\\\', '\\')
    attrs = frozenset(a.lower() for a in m.group('attrs').split())
    return Folder(raw=raw, name=mutf7.decode(raw), attrs=attrs)


def _top(name: str) -> str:
    """하위 폴더면 맨 위 조각(구분자 '/' 또는 '.')"""
    return re.split(r'[/.]', name, maxsplit=1)[0].strip().casefold()


def is_target(f: Folder) -> bool:
    if f.attrs & _SKIP_ATTRS:
        return False
    return f.name.strip().casefold() not in _SKIP_NAMES and _top(f.name) not in _SKIP_NAMES


def is_sent(f: Folder) -> bool:
    return '\\sent' in f.attrs or f.name.strip().casefold() in _SENT_NAMES
