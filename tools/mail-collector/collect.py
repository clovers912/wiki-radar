"""메일 수집기 실행(docs/mail-collector-contract.md §2·§7).

    py -3 -X utf8 tools/mail-collector/collect.py [--vault <볼트>] [--since YYYY-MM-DD [--rescan]] [--limit N]
                                                  [--dry-run] [--set-password] [--user <주소>]

서버는 읽기만 한다. 볼트에는 raw/mail/ 아래 새 파일과 _mail-ingest/domains.tsv(없을 때)만 쓴다.
비밀번호·제목·주소·본문은 화면·로그에 남기지 않는다.
종료 코드: 0 정상(이미 실행 중 포함) · 1 일부 통 실패 · 2 접속·인증 오류 · 4 그 밖의 예외 · 5 저장된 비밀번호 없음"""
import argparse
import ctypes
import getpass
import imaplib
import json
import os
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from mailcollector import credential
from mailcollector.client import ImapClient
from mailcollector.flags import FLAGS_DAYS, FLAGS_NAME, snapshot as flags_snapshot, write_snapshot
from mailcollector.judge import run_judge
from mailcollector.run import RunResult, run

HOST = 'mail.kggroup.co.kr'
PORT = 993
DEFAULT_DAYS = 90


class NoCredential(Exception):
    pass


def data_dir() -> Path:
    env = os.environ.get('WIKI_RADAR_MAIL_DATA', '').strip()
    if env:
        return Path(env)
    base = os.environ.get('LOCALAPPDATA') or str(Path.home() / 'AppData' / 'Local')
    return Path(base) / 'wiki-radar-mail'


def default_vault() -> Path:
    env = os.environ.get('WIKI_RADAR_WIKI', '').strip()
    return Path(env) if env else Path.home() / 'Obsidian' / 'WIKI'


def _pid_alive(pid: int) -> bool:
    """살아 있는 프로세스인가. 윈도우에서 os.kill(pid, 0) 은 그 프로세스를 끝내므로 쓰지 않는다."""
    if pid <= 0:
        return False
    if sys.platform == 'win32':
        k = ctypes.windll.kernel32
        handle = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            return bool(k.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259  # STILL_ACTIVE
        finally:
            k.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _take_lock(path: Path) -> bool:
    for _ in range(2):
        try:
            with open(path, 'x', encoding='ascii') as f:
                f.write(str(os.getpid()))
            return True
        except FileExistsError:
            try:
                pid = int(path.read_text(encoding='ascii').strip() or '0')
            except (OSError, ValueError):
                pid = 0
            if _pid_alive(pid):
                return False
            try:
                path.unlink()  # 오래된 잠금(죽은 프로세스)
            except OSError:
                return False
    return False


def _append(path: Path, line: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'a', encoding='utf-8', newline='\n') as f:
        f.write(line + '\n')


def _load_config(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_config(path: Path, cfg: dict) -> None:
    path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def _ask(prompt_fn, text: str) -> str:
    """입력을 받을 수 없는 곳(Claude Code 의 ! 명령 등)에서는 EOFError 가 난다 — 저장된 계정이 없는 것으로 다룬다"""
    try:
        return prompt_fn(text)
    except EOFError:
        raise NoCredential('여기서는 입력을 받을 수 없습니다') from None


def _account(ddir: Path, args, interactive: bool) -> tuple[str, str]:
    cfg_path = ddir / 'config.json'
    cfg = _load_config(cfg_path)
    if args.user:
        cfg['user'] = args.user.strip()
        _save_config(cfg_path, cfg)
    user = (cfg.get('user') or '').strip()
    if not user:
        if not interactive:
            raise NoCredential('계정 주소가 없습니다')
        user = _ask(input, '메일 주소(전체 주소): ').strip()
        cfg['user'] = user
        _save_config(cfg_path, cfg)
    cred = ddir / 'credential.bin'
    if args.set_password or not cred.exists():
        if not interactive:
            raise NoCredential('저장된 비밀번호가 없습니다')
        pw = _ask(getpass.getpass, '메일 비밀번호(화면에 안 보이고, 이 PC 의 윈도우 계정으로 암호화해 저장합니다): ')
        cred.write_bytes(credential.protect(pw.encode('utf-8')))
        return user, pw
    return user, credential.unprotect(cred.read_bytes()).decode('utf-8')


_REASON = {'sent': '내 메일', 'skip-from': '자동 발신', 'skip': '제외 낱말', 'replied': '이미 답장', 'not-addressed': '단체 메일', 'none': '해당 없음', 'exists': '이미 줄 있음', 'same-thread': '같은 스레드', 'no-mail-field': '경로 못 넣음', 'done-folder': '회신완료 폴더', 'brief': '브리핑 메일'}


def _judge(vault: Path, ddir: Path, user: str, today: date, dry_run: bool, done_keys) -> tuple[int, str]:
    """회신 대기 판단(명세 §10). 화면·로그에는 개수만"""
    jr = run_judge(vault=vault, data_dir=ddir, own=user, today=today, dry_run=dry_run, done_keys=done_keys)
    for w in jr.warnings:
        print(f'경고: {w}')
    skipped = ' · '.join(f'{_REASON.get(k, k)} {v}' for k, v in sorted(jr.reasons.items()) if not k.endswith('-added'))
    print(f'{jr.summary()}' + (f' · 건너뜀 {skipped}' if skipped else '') + (' (dry-run: 쓰지 않음)' if dry_run else ''))
    return (1 if jr.failed else 0), f'judge:+{jr.added}/-{jr.closed}' + ('!' if jr.failed else '')


def _parse_args(argv):
    ap = argparse.ArgumentParser(description='KG그룹웨어 메일을 볼트 raw/mail 로 받는다(서버는 읽기만).')
    ap.add_argument('--vault', type=Path, default=None)
    ap.add_argument('--since', type=date.fromisoformat, default=None)
    ap.add_argument('--rescan', action='store_true')
    ap.add_argument('--limit', type=int, default=None)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--set-password', action='store_true')
    ap.add_argument('--user', default=None)
    ap.add_argument('--host', default=HOST)
    ap.add_argument('--port', type=int, default=PORT)
    ap.add_argument('--judge', action='store_true', help='받은 뒤 회신 대기 줄을 할 일 파일에 붙인다(명세 §10)')
    ap.add_argument('--judge-only', action='store_true', help='서버에 접속하지 않고 볼트 메일로만 판단한다')
    return ap.parse_args(argv)


def main(argv=None, *, client_factory=ImapClient, stdin_isatty=None, today: date | None = None) -> int:
    args = _parse_args(argv)
    # 작업 스케줄러·pyw 에서는 sys.stdin 이 None 이다 — 그때는 대화형이 아니다
    interactive = stdin_isatty() if stdin_isatty else bool(sys.stdin) and sys.stdin.isatty()
    today = today or date.today()
    ddir = data_dir()
    ddir.mkdir(parents=True, exist_ok=True)
    logs = ddir / 'logs'
    started = time.monotonic()
    stamp = datetime.now().isoformat(timespec='seconds')
    lock = ddir / 'collect.lock'
    if not _take_lock(lock):
        print('다른 수집이 이미 돌고 있어 건너뜁니다.')
        return 0

    code = 0
    summary = ''
    client = None
    # run 이 채워 가는 결과 — 접속이 중간에 끊겨도 그때까지의 폴더별 서버 통수를 run.log 에 남긴다(가이드 §8)
    partial = RunResult()
    vault = args.vault or default_vault()
    try:
        if args.judge_only:
            user = (_load_config(ddir / 'config.json').get('user') or '').strip()
            if not user:
                print('계정 주소가 없습니다 — 먼저 한 번 수집해 계정을 저장하세요: py -3 -X utf8 tools/mail-collector/collect.py')
                code = 5
                return code
            code, summary = _judge(vault, ddir, user, today, args.dry_run, frozenset())
            return code
        try:
            user, pw = _account(ddir, args, interactive)
        except NoCredential as err:
            print(f'{err} — 별도 PowerShell 창에서 한 번 실행해 저장하세요: '
                  'py -3 -X utf8 tools/mail-collector/collect.py --dry-run')
            code = 5
            return code
        if args.set_password:
            print('비밀번호를 저장했습니다.')
            return code

        since = args.since or (today - timedelta(days=DEFAULT_DAYS))
        try:
            client = client_factory(args.host, args.port, user, pw)
            result = run(client, vault=vault, state_path=ddir / 'state.json', own=user, since=since, today=today,
                         limit=args.limit, dry_run=args.dry_run, rescan=args.rescan, result=partial)
        except (imaplib.IMAP4.error, OSError, ConnectionError, EOFError) as err:
            code = 2
            _append(logs / 'errors.log', f'{stamp} exit=2 {type(err).__name__}: {err}')
            print(f'메일 서버 접속·인증 오류: {type(err).__name__}: {err}')
            return code

        for w in result.warnings:
            print(f'경고: {w}')
        for e in result.errors:
            _append(logs / 'errors.log', f'{stamp} {e}')
        code = 1 if result.failed else 0
        mode = ' (dry-run: 아무것도 쓰지 않음)' if args.dry_run else ''
        print(f'볼트: {vault}{mode}')
        for f in result.folders:
            print(f'  {f.name}: 서버 {f.server_count}통 · 받을 것 {f.pending} · 새로 씀 {f.written} · 이미 있음 {f.skipped} · 실패 {f.failed}')
        summary = ' '.join(f'{f.name}:{f.server_count}/+{f.written}' for f in result.folders)
        # 서버 읽음 상태·메일함 스냅숏(앱이 「안 읽음」·메일함을 그룹웨어와 맞춘다). 실패해도 수집은 성공으로 둔다
        if not args.dry_run and hasattr(client, 'fetch_flags'):
            try:
                snap, swarn = flags_snapshot(client, today - timedelta(days=FLAGS_DAYS))
                write_snapshot(ddir / FLAGS_NAME, snap)
                for w in swarn:
                    _append(logs / 'errors.log', f'{stamp} {w}')
                summary += f' flags:{len(snap["mails"])}'
            except (imaplib.IMAP4.error, OSError, ConnectionError, EOFError) as err:
                _append(logs / 'errors.log', f'{stamp} 읽음 상태 스냅숏 실패 {type(err).__name__}: {err}')
                print(f'경고: 읽음 상태를 맞추지 못했습니다({type(err).__name__}) — 지난 상태를 그대로 둡니다')
                summary += ' flags:!'
        if args.judge:
            jcode, jsummary = _judge(vault, ddir, user, today, args.dry_run, frozenset(result.done_keys))
            code = max(code, jcode)
            summary += ' ' + jsummary
        if args.dry_run:
            summary += ' dry-run'
        return code
    except Exception as err:  # 예상 못 한 오류
        code = 4
        _append(logs / 'errors.log', f'{stamp} exit=4 {type(err).__name__}: {err}')
        print(f'예상 못 한 오류: {type(err).__name__}')
        return code
    finally:
        if client is not None:
            client.logout()
        if not summary and partial.folders:
            summary = ' '.join(f'{f.name}:{f.server_count}/+{f.written}' for f in partial.folders)
        _append(logs / 'run.log', f'{stamp} exit={code} {summary} {time.monotonic() - started:.1f}s'.replace('  ', ' '))
        try:
            lock.unlink()
        except OSError:
            pass


if __name__ == '__main__':
    sys.exit(main())
