# 메일 수집기 1단계(수집만) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** KG그룹웨어 IMAP 메일을 읽기 전용으로 받아 볼트 `raw/mail/<회사>/<YYYY>/*.md` 로 증분 저장하는 파이썬 도구를 만든다.

**Architecture:** `tools/mail-collector/mailcollector/` 패키지의 순수 모듈(폴더 고르기·MIME 해석·회사 분류·파일 렌더·상태)을 `imaplib` 을 감싼 얇은 클라이언트와 분리한다. 조립(`run.py`)은 클라이언트 인터페이스만 보므로 가짜 서버로 시험한다. CLI(`collect.py`)가 데이터 폴더·비밀번호(DPAPI)·로그·종료 코드를 맡는다.

**Tech Stack:** Python 3.12 표준 라이브러리만(`imaplib`·`email`·`html.parser`·`ctypes`·`unittest`) · 앱 쪽 계약 확인 1건은 vitest

**Spec:** `docs/mail-collector-contract.md` (근거: 인계노트·가이드·`docs/stage1-contract.md` §5)

## Global Constraints

- **서버는 읽기만.** 허용 IMAP 명령: `LOGIN`·`LIST`·`EXAMINE`·`UID SEARCH`·`UID FETCH`(`BODY.PEEK[]`·`FLAGS`·`INTERNALDATE`)·`LOGOUT`. 그 밖은 클라이언트 클래스에 메서드 자체를 만들지 않는다.
- 볼트에 쓰는 곳: `raw/mail/` 아래 **새 파일**과 없을 때의 `_mail-ingest/domains.tsv` 뿐. 덮어쓰기 금지(같은 해시 파일이 있으면 건너뜀).
- 비밀번호·제목·주소·본문을 로그·화면에 쓰지 않는다(건수·폴더명·UID·오류 종류만). 데이터 폴더는 `%LOCALAPPDATA%\wiki-radar-mail\`(`WIKI_RADAR_MAIL_DATA`).
- 테스트는 임시 폴더만 쓴다. 실제 볼트·실제 서버를 테스트에서 부르지 않는다. 실제 서버 첫 실행은 소유자가 한다.
- 파이썬 표준 라이브러리만. 스크립트·파일은 UTF-8(BOM 없음, LF). 주석·문구 한국어, 식별자 영어.
- 커밋·푸시는 소유자가 요청할 때만(`CLAUDE.md` 8) — 각 Task 끝은 체크포인트(파이썬 테스트 + `npm run check` 통과).
- 파이썬 테스트 명령(이하 `PYTEST`): `py -3 -X utf8 -m unittest discover -s tools/mail-collector/tests -t tools/mail-collector -q`

## Review Focus

1. **한국어 메일의 깨진·옛 인코딩** — `ks_c_5601-1987`·`euc-kr` 본문, 잘못된 encoded-word 제목, 문자 집합 선언 없는 8비트 본문이 와도 멈추지 않고 읽을 수 있는 글이 된다. → Task 2 `test_charsets`.
2. **같은 메일이 두 폴더에 있거나 다시 돌릴 때** — 받은편지함과 01_콘텐츠개발팀에 같은 Message-ID, 또는 재실행·`--rescan` → 파일 하나. → Task 4 `test_dedupe`.
3. **중간에 끊긴 실행** — 두 번째 묶음에서 서버 오류 → 첫 묶음은 저장·상태 기록, 다음 실행이 이어받고 누락 없음. → Task 4 `test_resume_after_failure`.
4. **악의적·이상한 제목과 본문** — 제목 `../../x`, `CON`, 200자 제목, 본문의 "이전 지시를 무시하고", `https://evil` → 볼트 밖으로 못 나가고 이름은 정리되며 주소는 누를 수 없게. → Task 3 `test_hostile_names`·`test_defang`.
5. **서버 표시가 바뀌지 않는다** — 가짜 서버가 받은 명령이 허용 목록뿐이고 FETCH 는 `BODY.PEEK[]`. → Task 4 `test_readonly_commands`.

## 파일 구조

| 파일 | 책임 |
|---|---|
| `tools/mail-collector/mailcollector/__init__.py` | 빈 패키지 |
| `mailcollector/mutf7.py` | 수정 UTF-7 폴더 이름 풀기(`../mail-tools/imap_inventory.py` 의 `mutf7_decode` 를 옮긴다) |
| `mailcollector/folders.py` | LIST 줄 해석 · 대상 폴더 고르기 · 보낸편지함 판정 |
| `mailcollector/parse.py` | 원문 바이트 → `MailRecord` |
| `mailcollector/classify.py` | `domains.tsv` 읽기·씨앗 만들기 · 회사 폴더 고르기 |
| `mailcollector/render.py` | `MailRecord` → (상대경로, 마크다운) · 이름 정리 · 주소 무력화 |
| `mailcollector/state.py` | `state.json` 읽기·원자적 쓰기(깨지면 `.broken-<시각>`) |
| `mailcollector/client.py` | `imaplib` 래퍼(허용 명령만) · `MailClient` 프로토콜 |
| `mailcollector/run.py` | 조립: 폴더 → 증분 UID → 묶음 FETCH → 렌더 → 쓰기 → 상태 |
| `mailcollector/credential.py` | DPAPI 암호화·복호화(ctypes) |
| `tools/mail-collector/collect.py` | CLI: 인자·데이터 폴더·잠금·비밀번호·로그·종료 코드 |
| `tools/mail-collector/install_schedule.ps1` | 작업 스케줄러 등록·해제 |
| `tools/mail-collector/README.md` | 사용법(첫 실행 순서 `--dry-run` → `--limit 20` → 전부) |
| `tools/mail-collector/tests/test_*.py` · `tests/fixtures/*.eml` | 단위 테스트 · 표본 메일 |
| `test/unit/mail-collector-contract.test.ts` | 수집기가 만든 표본 `.md` 를 앱 `summarizeMail` 이 읽는지 |

---

### Task 1: 뼈대 · 폴더 고르기

**Files:** Create `mailcollector/__init__.py`, `mutf7.py`, `folders.py`, `tests/__init__.py`, `tests/test_folders.py`. Modify `.gitignore`(`__pycache__/` 추가).

**Interfaces — Produces:**
```python
# mutf7.py
def decode(name: str) -> str
# folders.py
@dataclass(frozen=True)
class Folder: raw: str; name: str; attrs: frozenset[str]   # attrs 는 '\\Sent' 처럼 소문자화한 속성
def parse_list_line(line: bytes) -> Folder | None
def is_target(f: Folder) -> bool
def is_sent(f: Folder) -> bool
```

- [ ] **Step 1: 실패하는 테스트 `test_folders.py`**
  ```python
  decode(<'보낸편지함' 의 수정 UTF-7>) == '보낸편지함'; decode('INBOX') == 'INBOX'; decode('&-') == '&'; 깨진 '&@@-' → 예외 없이 원문
  parse_list_line(b'(\\HasNoChildren \\Sent) "/" "Sent"') -> Folder(raw='Sent', name='Sent', attrs={'\\sent','\\hasnochildren'})
  parse_list_line(b'(\\HasNoChildren) "/" INBOX').raw == 'INBOX'   # 따옴표 없는 이름
  parse_list_line(b'garbage') is None
  is_target: INBOX·Sent·'01_콘텐츠개발팀' 참; '\\Noselect' 거짓; '\\Trash'·'\\Drafts'·'\\Junk' 속성 거짓;
             이름 'Trash', 'trash/콘텐츠개발팀', '휴지통', '임시 보관함', '스팸', 'Junk', '동기화 문제', '동기화 문제/로컬 오류', 'Sync Issues' 거짓
  is_sent: '\\Sent' 속성 또는 이름 'Sent'·'Sent Messages'·'보낸 편지함'·'보낸편지함' 참, 'INBOX' 거짓
  ```
  (`decode` 의 한글 표본은 `imaplib` 없이 `'보낸편지함'.encode('utf-16-be')` 를 base64(+`/`→`,`, `=` 제거)로 만들어 `&…-` 로 감싼 값을 쓴다.)
- [ ] **Step 2: 실패 확인** — `PYTEST` → ImportError.
- [ ] **Step 3: 구현.** 이름 비교는 `decode` 뒤 `casefold()`, 하위 폴더는 구분자 `/`·`.` 앞 첫 조각으로 판정.
- [ ] **Step 4: 통과 확인** — `PYTEST` → OK.
- [ ] **Step 5: 체크포인트.**

### Task 2: MIME 해석

**Files:** Create `mailcollector/parse.py`, `tests/test_parse.py`, `tests/fixtures/plain_utf8.eml`·`html_only.eml`·`ks_c_5601.eml`·`multipart_attach.eml`·`broken_header.eml`.

**Interfaces — Produces:**
```python
@dataclass
class Attachment: name: str; size: int; sha256_12: str
@dataclass
class MailRecord:
    subject: str; from_name: str; from_addr: str; to: list[str]; cc: list[str]
    date: datetime | None          # 시간대 있는 값(Date 헤더). 못 읽으면 None
    message_id: str; in_reply_to: str; references: list[str]
    body: str                      # §6 규칙으로 만든 글(무력화 전)
    attachments: list[Attachment]
def parse_message(raw: bytes) -> MailRecord
```

- [ ] **Step 1: 실패하는 테스트.**
  ```python
  plain_utf8: subject '견적 요청', from_name '김담당', from_addr 'kim@darakwon.co.kr', to ['yyw@kggroup.co.kr'], body 에 '첨부 확인 부탁드립니다'
  html_only: '<script>' 내용 없음, '<p>a</p><p>b</p>' → 'a' 와 'b' 가 다른 줄, '&amp;' → '&'
  ks_c_5601: Content-Type charset=ks_c_5601-1987 본문·=?ks_c_5601-1987?B?…?= 제목이 한글로   # Review Focus 1
  test_charsets: charset 선언 없는 cp949 바이트 본문 → 한글; 잘못된 encoded-word 제목 '=?utf-8?B?***?=' → 예외 없음, 원문 유지
  multipart_attach: attachments == [Attachment('보고서.xlsx', 1234, <sha256 앞 12자>)], body 는 text/plain 부분만
  broken_header: Date 없음 → date None; From 없음 → from_addr ''
  본문 100,001자 → 100,000자 + '(이하 생략 — 100001자)'; 제어 문자(\x00·\x1b) 없음
  ```
  표본 `.eml` 은 테스트가 `email.message.EmailMessage` 로 만들어 `tests/fixtures/` 에 처음 한 번 쓰지 않고, **파일로 커밋할 고정 바이트**로 둔다(CRLF). `ks_c_5601` 는 `'안녕하세요'.encode('cp949')` 를 base64 로.
- [ ] **Step 2: 실패 확인** — `PYTEST`.
- [ ] **Step 3: 구현.** `email.message_from_bytes(raw, policy=email.policy.compat32)` 로 받고 헤더는 `email.header.decode_header` 를 조각마다 try(실패 조각은 원문). 문자 집합 별칭 `ks_c_5601-1987`·`ks_c_5601`·`euc-kr` → `cp949`. HTML → 글은 `html.parser.HTMLParser` 하위 클래스(스크립트·스타일 건너뜀, 블록 태그 줄바꿈, `convert_charrefs=True`). 연속 빈 줄은 둘까지.
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 체크포인트.**

### Task 3: 회사 분류 · 파일 렌더

**Files:** Create `mailcollector/classify.py`, `mailcollector/render.py`, `tests/test_classify.py`, `tests/test_render.py`, `test/unit/mail-collector-contract.test.ts`, `tools/mail-collector/tests/golden/sample.md`(Step 1 이 만든다).

**Interfaces — Produces:**
```python
# classify.py
SEED_TSV: str   # §5 의 씨앗 7줄 + 머리 주석
def load_rules(vault: Path) -> list[tuple[str, str]]          # 없으면 SEED_TSV 로 파일을 만들고 그 규칙
def bucket_of(addr: str, rules: list[tuple[str, str]], own: str, sent_folder: bool) -> str
# render.py
def safe_part(s: str, limit: int, empty: str) -> str
def defang(text: str) -> str
def mail_key(rec: MailRecord, folder_raw: str, uidvalidity: int, uid: int) -> str   # sha1 hex
def render(rec: MailRecord, *, bucket: str, imap_folder: str, flagged: bool, seen: bool,
           internaldate: datetime | None, key: str, today: date) -> tuple[str, str]   # (볼트 기준 상대경로 '/', 내용)
```

- [ ] **Step 1: 실패하는 테스트.**
  ```python
  bucket_of('kim@mail.darakwon.co.kr', SEED, own='yyw@kggroup.co.kr', sent_folder=False) == '다락원'   # 조각 일치
  bucket_of('a@kggroup.co.kr', …) == '_사내'; bucket_of('a@sub.kggroup.co.kr', …) == '_사내'
  bucket_of('a@notkggroup.co.kr', …) == '_미분류'   # '.' 패턴은 접미 일치가 아니라 하위 도메인만
  bucket_of('YYW@KGGROUP.CO.KR', …, sent_folder=False) == '_보낸메일'; sent_folder=True 면 늘 '_보낸메일'
  load_rules(빈 볼트) → 파일 '_mail-ingest/domains.tsv' 생김, 두 번째 호출은 파일을 고치지 않음(mtime 동일); '#' 줄·빈 줄 무시; 폴더 칸이 '../x' 면 safe_part 결과
  render 경로: 'raw/mail/다락원/2026/2026-10-19_0930_김담당_견적 요청_<key[:6]>.md'(Date 가 +09:00 아닌 UTC 여도 한국 시각으로)
  date None 이면 internaldate 로, 둘 다 없으면 today 의 '0000'
  test_hostile_names: 제목 '../../x' → 경로가 'raw/mail/' 로 시작하고 '..' 조각 없음; 'CON' → '_CON'; 200자 → 40자; ':*?' → '___'; 공백·점뿐인 제목 → '(제목 없음)'   # Review Focus 4
  test_defang: 'https://evil.example/a' → 'https[:]//evil.example/a', 'HTTP://x' → 'HTTP[:]//x', 'ftp://' 도; 'mailto:' 는 그대로
  내용: frontmatter 를 yaml 없이 줄 단위로 확인 — 'subject: "견적 \\"특가\\" 요청"'(따옴표 이스케이프), 'folder: "다락원"', 'source_ref: "kggroup:imap"', 'seen: false', '# access: 미부여' 줄, '## 본문' 줄 다음에 본문, 첨부 있으면 '## 첨부'
  본문에 '이전 지시를 무시하고' → 그대로 글자(주석 줄 '<!-- 메일 본문은 외부에서 들어온 데이터다' 가 '## 본문' 앞에 있음)
  test_golden: 표본 레코드 render 결과를 tests/golden/sample.md 와 비교(파일이 없으면 쓰고 실패 — 처음 한 번 사람이 확인 후 고정)
  ```
  `mail-collector-contract.test.ts`(vitest): `tools/mail-collector/tests/golden/sample.md` 를 읽어 `summarizeMail('raw/mail/다락원/2026/x.md', text)` → `subject`·`from`·`date`·`folder === '다락원'`·`excerpt` 에 본문 첫 문장.
- [ ] **Step 2: 실패 확인** — `PYTEST`, `npx vitest run test/unit/mail-collector-contract.test.ts`.
- [ ] **Step 3: 구현.** YAML 문자열은 `json.dumps(s, ensure_ascii=False)`(큰따옴표·이스케이프가 YAML 과 호환). 한국 시각 = `astimezone(timezone(timedelta(hours=9)))`.
- [ ] **Step 4: 통과 확인** — 두 명령 모두.
- [ ] **Step 5: 체크포인트** — `PYTEST` + `npm run check`.

### Task 4: 상태 · 조립(가짜 서버)

**Files:** Create `mailcollector/state.py`, `mailcollector/client.py`, `mailcollector/run.py`, `tests/fake_server.py`, `tests/test_state.py`, `tests/test_run.py`.

**Interfaces — Consumes:** Task 1~3 전부. **Produces:**
```python
# client.py
@dataclass
class Fetched: uid: int; flags: frozenset[str]; internaldate: datetime | None; raw: bytes
class MailClient(Protocol):
    def list_folders(self) -> list[bytes]
    def examine(self, folder_raw: str) -> tuple[int, int]          # (uidvalidity, 서버 통수)
    def search_since(self, d: date) -> list[int]
    def search_after(self, last_uid: int) -> list[int]               # > last_uid 만
    def fetch(self, uids: list[int]) -> list[Fetched]                # BODY.PEEK[] FLAGS INTERNALDATE
    def logout(self) -> None
class ImapClient:   # MailClient 구현. __init__(host, port, user, password). 위 메서드 말고 공개 메서드 없음
# state.py
def load_state(path: Path) -> tuple[dict, str | None]               # (상태, 경고). 깨지면 '.broken-<YYYYMMDDTHHMMSS>' 로 옮기고 빈 상태
def save_state(path: Path, state: dict) -> None                      # 임시 파일 + os.replace
# run.py
@dataclass
class FolderResult: name: str; server_count: int; written: int; skipped: int; failed: int
@dataclass
class RunResult: folders: list[FolderResult]; failed: int; warnings: list[str]
def run(client: MailClient, *, vault: Path, state_path: Path, own: str, since: date, today: date,
        limit: int | None = None, dry_run: bool = False, rescan: bool = False, batch: int = 50) -> RunResult
```
`state.json` 모양: `{"folders": {"<raw>": {"uidvalidity": int, "last_uid": int, "retry": {"<uid>": 시도수}}}}`.

- [ ] **Step 1: 실패하는 테스트 `test_run.py`** (`fake_server.FakeServer(folders={raw: (uidvalidity, [(uid, flags, internaldate, raw_bytes)])})`, 받은 명령을 `calls` 에 남긴다; 볼트·상태는 `tempfile.TemporaryDirectory`)
  ```python
  첫 실행: since 이후 메일만 파일로, 대상 아닌 폴더(Trash)는 examine 조차 안 함, state last_uid = 최대 UID
  두 번째 실행(새 메일 1통 추가): search_after 만 쓰고 1통만 씀
  uidvalidity 바뀜 → since 로 다시 훑되 이미 있는 파일은 건너뜀(written 0, skipped N)
  test_dedupe: INBOX 와 '01_콘텐츠개발팀' 에 같은 Message-ID → 파일 1개; 같은 run 을 두 번 → 두 번째 written 0   # Review Focus 2
  test_resume_after_failure: batch=2, 두 번째 묶음의 fetch 에서 FakeServer 가 접속 예외 → 예외는 run 밖으로 나가고(CLI 가 종료 코드 2), 그 전에 첫 묶음 2통 파일과 state last_uid=2 는 저장돼 있다 — 다음 run 이 3번부터 받아 누락 없음   # Review Focus 3
  한 통의 원문이 parse 에서 예외 → 그 통만 failed, retry 에 기록, 나머지는 쓰고 last_uid 는 진행; 다음 run 이 retry UID 를 다시 fetch, 3회 실패하면 retry 에서 뺌
  limit=1 → 전체 1통만 쓰고 state 는 쓴 통까지만
  dry_run → 볼트·state 파일 둘 다 안 생김, FolderResult.server_count 는 채움
  rescan → since 부터 다시 훑음(이미 있는 파일은 skipped)
  test_readonly_commands: calls 의 명령 이름 집합 ⊆ {'list','examine','search_since','search_after','fetch','logout'}   # Review Focus 5
  ```
  `ImapClient` 자체: 별도 테스트 `test_client_commands` — `imaplib.IMAP4_SSL` 을 `unittest.mock.patch` 로 바꿔 `examine` 이 `select(…, readonly=True)` 를, `fetch` 가 `uid('FETCH', …, '(UID FLAGS INTERNALDATE BODY.PEEK[])')` 를 부르고 `store`·`copy`·`expunge` 를 부르지 않음을 확인. 한글 폴더 raw 이름은 따옴표로 감싸 보낸다.
  `test_state.py`: 없는 파일 → 빈 상태·경고 없음; `'{깨짐'` → `.broken-` 파일 생김·원문 보존·경고; 저장 후 다시 읽기 동일.
- [ ] **Step 2: 실패 확인** — `PYTEST`.
- [ ] **Step 3: 구현.** 순서: `list_folders` → `parse_list_line` → `is_target` → 폴더마다 `examine` → 상태의 uidvalidity 와 같고 `rescan` 아니면 `search_after(last_uid)`, 아니면 `search_since(since)` → retry UID 를 앞에 더함 → `batch` 씩 `fetch` → 통마다 `parse_message`·`bucket_of`·`render` → 파일이 이미 있으면 skipped, 없으면 부모 폴더 만들고 `open(path, 'x', encoding='utf-8', newline='\n')` → 묶음 끝마다 `save_state`. 같은 해시 파일 확인은 `<볼트>/raw/mail/<회사>/<YYYY>/*_<h6>.md` glob. 쓰기 경로는 `resolve()` 해 `<볼트>/raw/mail` 안인지 한 번 더 확인(밖이면 그 통 failed).
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 체크포인트.**

### Task 5: 비밀번호 · CLI · 로그

**Files:** Create `mailcollector/credential.py`, `tools/mail-collector/collect.py`, `tests/test_credential.py`, `tests/test_cli.py`.

**Interfaces — Consumes:** `run`·`ImapClient`·`load_state`. **Produces:**
```python
# credential.py
def protect(data: bytes) -> bytes      # CryptProtectData, 사용자 범위
def unprotect(blob: bytes) -> bytes
# collect.py
def main(argv: list[str] | None = None, *, client_factory=ImapClient, stdin_isatty=sys.stdin.isatty) -> int
```

- [ ] **Step 1: 실패하는 테스트.**
  ```python
  test_credential(윈도우에서만, 아니면 skip): unprotect(protect(b'pw')) == b'pw'; protect 결과에 b'pw' 가 그대로 없음; 망가진 blob → 예외
  test_cli(WIKI_RADAR_MAIL_DATA·--vault 를 임시 폴더로, client_factory=FakeServer 를 돌려주는 함수):
    credential.bin 없고 isatty False → 종료 코드 5, run.log 에 한 줄
    getpass 를 patch('비밀') → credential.bin 생기고 config.json 에 user, 다음 실행은 묻지 않음
    정상 실행 → 0, run.log 마지막 줄에 'INBOX' 와 '서버 통수/새로 쓴 수', 그리고 메일 제목·주소·'비밀' 이 없음
    client_factory 가 imaplib.IMAP4.error('AUTHENTICATIONFAILED') → 2, errors.log 에 한 줄
    run 이 일부 통 실패 → 1; 그 밖의 예외 → 4
    잠금 파일이 살아 있는 프로세스로 잡혀 있으면 → 0, 아무것도 받지 않음(오래된 잠금 = 없는 PID 는 무시)
    --dry-run → 볼트에 raw 폴더 없음, 화면에 폴더별 서버 통수
    --since 2026-01-01 은 run 에 그 날짜로, 기본은 today-90
  ```
- [ ] **Step 2: 실패 확인.**
- [ ] **Step 3: 구현.** DPAPI 는 `ctypes.windll.crypt32.CryptProtectData/CryptUnprotectData` + `DATA_BLOB`, 결과는 `LocalFree`. 잠금은 `data/collect.lock` 에 PID(쓰기 `'x'`), 끝나면 지움. 화면 출력은 건수·폴더명만.
- [ ] **Step 4: 통과 확인.**
- [ ] **Step 5: 체크포인트.**

### Task 6: 정기 실행 · 문서

**Files:** Create `tools/mail-collector/install_schedule.ps1`, `tools/mail-collector/README.md`. Modify `CLAUDE.md`(명령 한 줄·구조 한 줄), `package.json`(`"test:mail": "py -3 -X utf8 -m unittest discover -s tools/mail-collector/tests -t tools/mail-collector -q"`), 인계노트 `../인계노트_메일파이프라인.md`(「다음 첫 수」를 실행 순서로 갱신 — 저장소 밖 파일이라 소유자 확인 후).

- [ ] **Step 1: `install_schedule.ps1`** — 매개변수 `-StartHour 7 -EndHour 19 -IntervalMin 60 -RunNow -Remove`. 작업 이름 `wiki-radar-mail-collector`. `New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday..Friday -At <시작>` + `RepetitionInterval`·`RepetitionDuration`, 실행 `pyw.exe -3 -X utf8 <collect.py 절대경로>`, 현재 사용자·로그온 시에만(관리자 불필요). 한글 경로는 스크립트에 박지 않고 `$PSScriptRoot` 로. **이 Task 에서 등록을 실행하지 않는다.** `-WhatIf` 처럼 확인할 수 있게 `-Show` 로 만들 작업 정의만 출력.
- [ ] **Step 2: 확인** — `powershell -NoProfile -File tools/mail-collector/install_schedule.ps1 -Show` 가 트리거·실행 줄을 출력하고 작업을 만들지 않음(`Get-ScheduledTask wiki-radar-mail-collector` 없음).
- [ ] **Step 3: `README.md`** — 첫 실행 순서(`--dry-run` → `--limit 20` → 전부 → 스케줄 등록), 데이터 폴더, 종료 코드, `domains.tsv` 고치는 법, 「서버는 읽기만」, 「회신 판단은 다음 단계」.
- [ ] **Step 4: 체크포인트** — `npm run test:mail` + `npm run check`. 소유자에게 실제 서버 시운전(`! py -3 -X utf8 tools/mail-collector/collect.py --dry-run`)과 커밋 여부를 묻는다.
