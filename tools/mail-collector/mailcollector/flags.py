"""서버 읽음 상태·메일함 스냅숏(server-flags.json, 2026-12-02 소유자 요청 「그룹웨어와 맞춰 달라」).

앱(클로버)은 이 파일로 「안 읽음」과 메일함 분류를 그룹웨어와 맞춘다. 매 수집 뒤 최근 FLAGS_DAYS 일 메일의
서버 상태(읽음 여부·지금 있는 폴더)를 다시 읽어 통째로 새로 쓴다(임시 파일 → 교체).
서버는 읽기만 한다 — EXAMINE · UID SEARCH · UID FETCH (FLAGS BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)]).
PEEK 라 서버의 읽음 표시를 바꾸지 않는다. 볼트에는 아무것도 쓰지 않는다(데이터 폴더에만)."""
import imaplib
from datetime import date, datetime

from .folders import parse_list_line, is_target
from .state import save_state

FLAGS_NAME = 'server-flags.json'
FLAGS_DAYS = 30
FLAGS_CHUNK = 200
FLAGS_VERSION = 1


def snapshot(client, since: date, now: datetime | None = None) -> tuple[dict, list[str]]:
    """대상 폴더마다 since 이후 메일의 (Message-ID, 폴더, 읽음)을 모은다. 열 수 없는 폴더는 건너뛰고 경고로.
    접속이 끊기면(abort) 그대로 던진다 — 그때는 지난 스냅숏을 그대로 둔다"""
    mails: list[dict] = []
    folders: list[str] = []
    warnings: list[str] = []
    for line in client.list_folders():
        folder = parse_list_line(line)
        if folder is None or not is_target(folder):
            continue
        try:
            client.examine(folder.raw)
            uids = client.search_since(since)
        except imaplib.IMAP4.abort:
            raise
        except imaplib.IMAP4.error as err:
            warnings.append(f'{folder.name} 읽음 상태: {type(err).__name__}')
            continue
        for i in range(0, len(uids), FLAGS_CHUNK):
            for _uid, flags, mid in client.fetch_flags(uids[i:i + FLAGS_CHUNK]):
                if mid:
                    mails.append({'mid': mid, 'folder': folder.name, 'seen': '\seen' in flags})
        folders.append(folder.name)
    data = {
        'version': FLAGS_VERSION,
        'at': (now or datetime.now()).astimezone().isoformat(timespec='seconds'),
        'since': since.isoformat(),
        'folders': folders,
        'mails': mails,
    }
    return data, warnings


def write_snapshot(path, data: dict) -> None:
    save_state(path, data)
