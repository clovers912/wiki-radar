# 시험용 가짜 IMAP 서버(MailClient 와 같은 모양). 받은 호출을 calls 에 남긴다. 실제 서버에 붙지 않는다.
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from mailcollector.client import Fetched

KST = timezone(timedelta(hours=9))


def make_raw(message_id: str, subject: str = 'subject', from_addr: str = 'kim@darakwon.co.kr',
             when: datetime | None = None, body: str = 'body') -> bytes:
    when = when or datetime(2026, 10, 19, 9, 30, tzinfo=KST)
    lines = [f'From: {from_addr}', 'To: yyw@kggroup.co.kr', f'Subject: {subject}',
             f'Date: {when.strftime("%a, %d %b %Y %H:%M:%S %z")}', 'Content-Type: text/plain; charset=utf-8']
    if message_id:
        lines.insert(0, f'Message-ID: {message_id}')
    return ('\r\n'.join(lines) + '\r\n\r\n' + body + '\r\n').encode('utf-8')


@dataclass
class Box:
    attrs: str = '\\HasNoChildren'
    uidvalidity: int = 1
    messages: list = field(default_factory=list)  # [(uid, flags, internaldate, raw)]


class FakeServer:
    def __init__(self, boxes: dict):
        self.boxes: dict[str, Box] = boxes
        self.calls: list[str] = []
        self.current: str | None = None
        self.fail_fetch_uids: set[int] = set()  # 이 UID 가 든 fetch 는 접속 오류
        self.logged_out = False

    def list_folders(self) -> list[bytes]:
        self.calls.append('list')
        return [f'({b.attrs}) "/" "{raw}"'.encode('ascii') for raw, b in self.boxes.items()]

    def examine(self, folder_raw: str) -> tuple[int, int]:
        self.calls.append('examine')
        self.current = folder_raw
        b = self.boxes[folder_raw]
        return b.uidvalidity, len(b.messages)

    def search_since(self, d: date) -> list[int]:
        self.calls.append('search_since')
        return [m[0] for m in self.boxes[self.current].messages if m[2] is None or m[2].astimezone(KST).date() >= d]

    def search_after(self, last_uid: int) -> list[int]:
        self.calls.append('search_after')
        return [m[0] for m in self.boxes[self.current].messages if m[0] > last_uid]

    def fetch(self, uids: list[int]) -> list[Fetched]:
        self.calls.append('fetch')
        if self.fail_fetch_uids & set(uids):
            raise ConnectionError('서버 연결이 끊김(시험)')
        want = set(uids)
        return [Fetched(uid=u, flags=frozenset(f), internaldate=d, raw=r)
                for u, f, d, r in self.boxes[self.current].messages if u in want]

    def fetch_flags(self, uids: list[int]) -> list[tuple]:
        from mailcollector.client import message_id_of
        self.calls.append('fetch_flags')
        want = set(uids)
        return [(u, frozenset(x.lower() for x in f), message_id_of(r.split(b'\r\n\r\n', 1)[0]))
                for u, f, d, r in self.boxes[self.current].messages if u in want]

    def logout(self) -> None:
        self.calls.append('logout')
        self.logged_out = True
