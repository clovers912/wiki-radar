"""수집 상태(state.json, 명세 §4): 폴더별 uidvalidity·last_uid·retry. 깨진 파일은 옆으로 옮겨 보존하고 빈 상태로 시작한다."""
import json
import os
import tempfile
from datetime import datetime
from pathlib import Path


def empty_state() -> dict:
    return {'folders': {}}


def load_state(path: Path) -> tuple[dict, str | None]:
    try:
        text = path.read_text(encoding='utf-8-sig')
    except FileNotFoundError:
        return empty_state(), None
    try:
        data = json.loads(text)
        if not isinstance(data, dict) or not isinstance(data.get('folders'), dict):
            raise ValueError('모양이 다름')
        return data, None
    except ValueError as err:
        broken = path.with_name(f'{path.name}.broken-{datetime.now():%Y%m%dT%H%M%S}')
        n = 2
        while broken.exists():
            broken = path.with_name(f'{path.name}.broken-{datetime.now():%Y%m%dT%H%M%S}-{n}')
            n += 1
        os.replace(path, broken)
        return empty_state(), f'state.json 이 깨져 있어 처음부터 받습니다(원래 파일은 {broken.name}, 원인: {err})'


def save_state(path: Path, state: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=path.name + '.', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(state, f, ensure_ascii=False, indent=2)
            f.write('\n')
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
