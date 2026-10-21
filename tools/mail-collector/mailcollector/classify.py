"""회사 폴더 고르기(명세 §5). 발신 도메인 → 볼트 _mail-ingest/domains.tsv 의 폴더. 파일이 없으면 씨앗으로 한 번 만든다."""
from pathlib import Path

from .render import BUCKET_LIMIT, safe_part

RULES_REL = Path('_mail-ingest') / 'domains.tsv'
SENT_BUCKET = '_보낸메일'
UNKNOWN_BUCKET = '_미분류'

SEED_TSV = """# 메일 수집기 — 보낸 사람 도메인 → 볼트 raw/mail/<폴더>. 한 줄에 「패턴<TAB>폴더」, 위에서부터 첫 일치.
# 패턴에 '.' 이 있으면 그 도메인과 하위 도메인, 없으면 도메인 조각 하나와 같을 때 맞는다(대소문자 무시).
# 못 찾으면 _미분류, 내가 보낸 메일은 _보낸메일. 폴더 이름은 위키 업체 페이지 이름과 같게 두면 앱이 이어 준다.
kggroup.co.kr\t_사내
dsbl\t디에스비엘
darakwon\t다락원
getsmart\t겟스마트
smartchallenge\t스마트챌린지
ubob\t유밥
thermp\t알엠피
"""


def parse_rules(text: str) -> list[tuple[str, str]]:
    rules = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith('#'):
            continue
        parts = s.split('\t', 1) if '\t' in s else s.split(None, 1)
        if len(parts) != 2:
            continue
        pattern = parts[0].strip().lower()
        if pattern:
            rules.append((pattern, safe_part(parts[1].strip(), BUCKET_LIMIT, UNKNOWN_BUCKET)))
    return rules


def load_rules(vault: Path) -> list[tuple[str, str]]:
    path = vault / RULES_REL
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with open(path, 'x', encoding='utf-8', newline='\n') as f:
                f.write(SEED_TSV)
        except FileExistsError:
            pass
    return parse_rules(path.read_text(encoding='utf-8-sig'))


def _matches(domain: str, pattern: str) -> bool:
    if '.' in pattern:
        return domain == pattern or domain.endswith('.' + pattern)
    return pattern in domain.split('.')


def bucket_of(addr: str, rules: list[tuple[str, str]], own: str, sent_folder: bool) -> str:
    a = (addr or '').strip().casefold()
    if sent_folder or (own and a == own.strip().casefold()):
        return SENT_BUCKET
    if '@' not in a:
        return UNKNOWN_BUCKET
    domain = a.rsplit('@', 1)[1]
    for pattern, folder in rules:
        if _matches(domain, pattern):
            return folder
    return UNKNOWN_BUCKET
