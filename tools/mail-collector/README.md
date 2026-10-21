# 메일 수집기 (1단계 수집 · 2단계 회신 대기)

KG그룹웨어 메일(IMAP `mail.kggroup.co.kr:993`)을 볼트 `raw/mail/<회사>/<YYYY>/*.md` 로 받는다. 명세는 `docs/mail-collector-contract.md`.

- **서버는 읽기만 한다.** 폴더를 읽기 전용(`EXAMINE`)으로 열고 본문을 `BODY.PEEK[]` 로 받는다 — 서버의 「읽음」 표시가 바뀌지 않고, 지우거나 옮기지 않는다.
- 볼트에는 `raw/mail/` 아래 **새 파일**과 `_mail-ingest/domains.tsv`(없을 때 한 번)만 쓴다. 이미 있는 파일은 고치지 않는다.
- `--judge` 를 주면 받은 메일 중 회신이 필요한 것을 `내 할 일.md` 「메일 회신 대기」 절에 할 일 줄로 붙이고, 답장했거나 `회신완료` 폴더로 옮긴 메일의 줄을 닫는다(아래 「회신 대기」). 안 주면 할 일 파일을 건드리지 않는다.
- 파이썬 3.12 표준 라이브러리만 쓴다.

## 처음 실행 — 이 순서대로

저장소 루트에서(터미널, 대화형). 첫 `--dry-run` 은 계정·비밀번호를 물으므로 **별도 PowerShell 창**에서 실행한다 —
Claude Code 의 `!` 명령은 입력을 받지 못해 종료 코드 5 로 끝난다. 비밀번호를 저장한 뒤에는 `!` 로 실행해도 된다.
로그인은 전체 메일 주소로 한다(그 주소로 내가 보낸 메일을 가린다).

```
py -3 -X utf8 tools/mail-collector/collect.py --dry-run          # 계정·비밀번호를 묻고 저장, 접속·폴더·받을 통수만 보고(아무것도 쓰지 않음)
py -3 -X utf8 tools/mail-collector/collect.py --limit 20         # 20통만 받아 보고 볼트에서 파일 모양 확인
py -3 -X utf8 tools/mail-collector/collect.py                    # 최근 90일 전부(다음부터는 새 메일만)
powershell -NoProfile -ExecutionPolicy Bypass -File tools/mail-collector/install_schedule.ps1 -Show   # 등록할 작업 확인
powershell -NoProfile -ExecutionPolicy Bypass -File tools/mail-collector/install_schedule.ps1 -RunNow # 평일 07~19시 매시간 등록
```

- 더 거슬러 받기: `--since 2026-01-01 --rescan`(이미 있는 파일은 건너뛴다).
- 비밀번호를 바꿨으면: `--set-password`.
- 다른 볼트: `--vault <경로>`(기본 `WIKI_RADAR_WIKI`, 없으면 `%USERPROFILE%\Obsidian\WIKI`).

## 데이터 폴더 — `%LOCALAPPDATA%\wiki-radar-mail\` (`WIKI_RADAR_MAIL_DATA` 로 바꿀 수 있다)

| 파일 | 내용 |
|---|---|
| `config.json` | 계정 주소 |
| `credential.bin` | 비밀번호 — 윈도우 DPAPI(이 PC·이 윈도우 계정에서만 풀린다) |
| `state.json` | 폴더별 마지막으로 받은 메일 번호. 깨지면 `.broken-<시각>` 으로 옮기고 처음부터(이미 있는 파일은 건너뜀) |
| `judge.json` | 회신 대기 판단 기준일과 이미 판단한 메일의 키 |
| `logs/run.log` | 실행마다 한 줄: 종료 코드 · 폴더별 `서버 통수/+새로 씀` · `judge:+붙임/-닫음` · 걸린 시간 (제목·주소·본문 없음) |
| `logs/errors.log` | 실패한 실행·통만(폴더·메일 번호·오류 종류) |

종료 코드: `0` 정상(이미 실행 중이라 건너뜀 포함) · `1` 일부 통 실패(다음 실행이 3번까지 다시 시도) · `2` 접속·인증 오류 · `4` 그 밖의 예외 · `5` 저장된 비밀번호 없음(작업 스케줄러에서는 묻지 못한다 — 터미널에서 한 번 실행).

## 회사 폴더 — 볼트 `_mail-ingest/domains.tsv`

보낸 사람 도메인으로 폴더를 고른다. 한 줄에 `패턴<TAB>폴더`, 위에서부터 첫 일치. 패턴에 `.` 이 있으면 그 도메인과 하위 도메인, 없으면 도메인 조각 하나(`darakwon` → `x.darakwon.co.kr`). 못 찾으면 `_미분류`, 내가 보낸 메일은 `_보낸메일`. 폴더 이름을 위키 업체 페이지 이름과 같게 두면 앱이 할 일·문서와 이어 준다. 고친 규칙은 **그다음 받는 메일부터** 적용된다(이미 받은 파일은 옮기지 않는다).

## 회신 대기 — `--judge` (명세 §10)

```
py -3 -X utf8 tools/mail-collector/collect.py --judge-only --dry-run   # 서버 접속 없이, 붙일 줄·닫을 줄 개수만 본다
py -3 -X utf8 tools/mail-collector/collect.py --judge-only             # 볼트 메일로 판단해 줄을 붙인다(첫 실행은 최근 7일)
powershell -NoProfile -ExecutionPolicy Bypass -File tools/mail-collector/install_schedule.ps1 -Judge -RunNow   # 정기 실행에 붙인다
```

- 판단은 이 PC 안에서 **제목·받는 사람·답장 여부만** 본다(본문을 읽지 않고, 어디에도 보내지 않는다). 규칙은 볼트 `_mail-ingest/reply-rules.tsv`(`need`·`skip`·`skip-from` 낱말, 첫 실행 때 만든다)에서 고친다.
- `[pri:: 2]` = 회신 대기(요청 낱말 + 내가 받는 사람) · `[pri:: 3]` = 애매(요청 낱말 + 나는 참조, 또는 받는 사람이 나 혼자) — 앱에서 줄을 눌러 메일을 열어 보고 닫거나 「내 일 아님」으로 넘긴다.
- 쓰기 전에 `_todo-sync/backup/<시각>/` 에 원본을 남긴다. 한 번 판단한 메일은 줄을 지워도 다시 붙지 않는다(`judge.json`).

## 시험

```
npm run test:mail     # = py -3 -X utf8 -m unittest discover -s tools/mail-collector/tests -t tools/mail-collector -q
```

가짜 서버(`tests/fake_server.py`)와 임시 폴더만 쓴다. 실제 서버·실제 볼트에 붙지 않는다.
