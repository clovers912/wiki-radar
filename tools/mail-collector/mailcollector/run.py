"""한 번의 수집(명세 §3·§4): 대상 폴더마다 새 UID 를 찾아 묶음으로 받고, 볼트에 새 파일로 쓰고, 묶음마다 상태를 저장한다.
접속 오류는 그대로 밖으로 던진다(그 전까지 받은 묶음은 저장돼 있다 — 다음 실행이 이어받는다).
한 통의 해석·쓰기 실패는 그 통만 건너뛰고 retry 에 남긴다."""
import imaplib
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from .classify import SEED_TSV, RULES_REL, bucket_of, load_rules, parse_rules
from .client import Fetched, MailClient
from .folders import is_sent, is_target, parse_list_line
from .parse import parse_message
from .render import mail_key, render
from .state import load_state, save_state

MAX_RETRY = 3
DONE_FOLDER = '회신완료'  # 이 이름의 폴더로 옮긴 메일은 회신이 끝난 것(확정 결정 Q3)


@dataclass
class FolderResult:
    name: str
    server_count: int = 0
    pending: int = 0  # 이번에 받을 새 UID 수(retry 포함)
    written: int = 0
    skipped: int = 0  # 이미 있는 메일(같은 해시 파일)
    failed: int = 0


@dataclass
class RunResult:
    folders: list = field(default_factory=list)
    failed: int = 0
    warnings: list = field(default_factory=list)
    errors: list = field(default_factory=list)  # 실패한 통: '<폴더> UID <n>: <오류 종류>' (제목·주소·본문 없음)
    done_keys: set = field(default_factory=set)  # 이번 실행에서 「회신완료」 폴더에서 본 메일의 mail_key(명세 §10.4)


class _Writer:
    def __init__(self, vault: Path):
        self.root = (vault / 'raw' / 'mail').resolve()
        self.vault = vault

    def exists(self, rel: str, key: str) -> bool:
        """같은 메일 파일이 이미 있는가. 이름 끝 6자리 해시는 겹칠 수 있으므로 frontmatter 의 mail_key 전체로 확인한다"""
        target = self.vault / rel
        if not target.parent.exists():
            return False
        want = f'mail_key: "{key}"'
        for candidate in target.parent.glob(f'*_{key[:6]}.md'):
            try:
                with open(candidate, encoding='utf-8', errors='replace') as f:
                    head = f.read(4096)
            except OSError:
                continue
            if want in head.splitlines():
                return True
        return False

    def has_other_key(self, rel: str) -> bool:
        try:
            with open(self.vault / rel, encoding='utf-8', errors='replace') as f:
                return any(l.startswith('mail_key: ') for l in f.read(4096).splitlines())
        except OSError:
            return False

    def write(self, rel: str, text: str) -> None:
        target = (self.vault / rel).resolve()
        if self.root not in target.parents:
            raise ValueError('볼트 raw/mail 밖 경로')
        target.parent.mkdir(parents=True, exist_ok=True)
        with open(target, 'x', encoding='utf-8', newline='\n') as f:
            f.write(text)


def _one(f: Fetched, *, writer: _Writer, rules, own: str, sent: bool, folder, uidvalidity: int, today: date,
         done: set | None = None) -> bool:
    """한 통을 쓴다. 새로 썼으면 True, 이미 있으면 False. 실패는 예외. done 을 주면 그 메일의 키를 넣는다."""
    rec = parse_message(f.raw)
    key = mail_key(rec, folder.raw, uidvalidity, f.uid)
    if done is not None:
        done.add(key)
    bucket = bucket_of(rec.from_addr, rules, own, sent)
    rel, text = render(rec, bucket=bucket, imap_folder=folder.name, flagged='\\flagged' in f.flags,
                       seen='\\seen' in f.flags, internaldate=f.internaldate, key=key, today=today)
    if writer.exists(rel, key):
        return False
    try:
        writer.write(rel, text)
    except FileExistsError:
        # 같은 이름인데 다른 메일(같은 분·보낸이·제목에 해시 앞 6자리까지 겹침)이면 해시를 길게 붙여 따로 남긴다.
        # 그 파일에 mail_key 가 없으면(사람이 고친 파일 등) 같은 메일로 보고 건드리지 않는다
        if not writer.has_other_key(rel):
            return False
        stem = rel[:-len('.md')]
        try:
            writer.write(f'{stem}{key[6:12]}.md', text)
        except FileExistsError:
            return False
    return True


def run(client: MailClient, *, vault: Path, state_path: Path, own: str, since: date, today: date,
        limit: int | None = None, dry_run: bool = False, rescan: bool = False, batch: int = 50,
        result: RunResult | None = None) -> RunResult:
    """result 를 넘기면 그것을 채워 간다 — 접속 오류로 중간에 끝나도 그때까지의 폴더별 수가 남는다(로그용)"""
    result = result if result is not None else RunResult()
    state, warning = (load_state(state_path) if not dry_run or state_path.exists() else ({'folders': {}}, None))
    if warning:
        result.warnings.append(warning)
    if dry_run:
        rules_file = vault / RULES_REL
        rules = parse_rules(rules_file.read_text(encoding='utf-8-sig') if rules_file.exists() else SEED_TSV)
    else:
        rules = load_rules(vault)
    writer = _Writer(vault)
    remaining = limit

    for line in client.list_folders():
        folder = parse_list_line(line)
        if folder is None or not is_target(folder):
            continue
        fr = FolderResult(name=folder.name)
        result.folders.append(fr)
        try:
            uidvalidity, fr.server_count = client.examine(folder.raw)
        except imaplib.IMAP4.abort:
            raise  # 연결이 끊긴 것 — 실행 전체를 멈춘다
        except imaplib.IMAP4.error as err:
            # 이 폴더만 열 수 없다(권한 없음 등) — 기록하고 다음 폴더로
            fr.failed += 1
            result.failed += 1
            result.errors.append(f'{folder.name} EXAMINE: {type(err).__name__}')
            continue
        st = state['folders'].get(folder.raw)
        same = bool(st) and st.get('uidvalidity') == uidvalidity
        last_uid = int(st.get('last_uid', 0)) if same else 0
        retry = {k: int(v) for k, v in (st.get('retry') or {}).items()} if same else {}
        uids = client.search_since(since) if (not same or rescan) else client.search_after(last_uid)
        todo = [int(u) for u in retry if int(u) not in uids] + list(uids)
        if remaining is not None:
            todo = todo[:max(0, remaining)]
        fr.pending = len(todo)
        if dry_run or not todo:
            # 처음 보는 폴더를 하나도 받지 않고 지나가면 기록하지 않는다 — last_uid 0 으로 남기면 다음 실행이
            # 'since' 를 무시하고 그 폴더 전체를 받는다(리뷰 #2). 이미 아는 폴더는 retry 정리만 저장한다
            if not dry_run and same:
                state['folders'][folder.raw] = {'uidvalidity': uidvalidity, 'last_uid': last_uid, 'retry': retry}
                save_state(state_path, state)
            continue

        sent = is_sent(folder)
        done = result.done_keys if folder.name.rsplit('/', 1)[-1].strip() == DONE_FOLDER else None
        for i in range(0, len(todo), batch):
            chunk = todo[i:i + batch]
            fetched = client.fetch(chunk)  # 접속 오류는 밖으로 — 앞 묶음까지는 저장돼 있다

            def failed(uid: int, why: str) -> None:
                fr.failed += 1
                result.errors.append(f'{folder.name} UID {uid}: {why}')
                key = str(uid)
                tries = retry.get(key, 0) + 1
                if tries >= MAX_RETRY:
                    retry.pop(key, None)
                else:
                    retry[key] = tries

            # 요청했는데 오지 않은 UID — 지워졌을 수도, 응답을 못 읽었을 수도 있다. 실패로 세고 3번까지 다시 시도한다
            for missing in sorted(set(chunk) - {f.uid for f in fetched}):
                failed(missing, '응답에 없음')
            for f in fetched:
                try:
                    if _one(f, writer=writer, rules=rules, own=own, sent=sent, folder=folder,
                            uidvalidity=uidvalidity, today=today, done=done):
                        fr.written += 1
                    else:
                        fr.skipped += 1
                    retry.pop(str(f.uid), None)
                except Exception as err:
                    failed(f.uid, type(err).__name__)
            if remaining is not None:
                remaining -= len(chunk)
            last_uid = max([last_uid] + chunk)
            state['folders'][folder.raw] = {'uidvalidity': uidvalidity, 'last_uid': last_uid, 'retry': retry}
            save_state(state_path, state)
        result.failed += fr.failed
    return result
