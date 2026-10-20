// log.md 파싱(3단계 명세 §3). `## [YYYY-MM-DD] 종류 | 제목` 머리줄 하나가 항목 하나다.
// 날짜가 틀린 머리줄은 항목이 아니라 앞 항목의 본문 줄로 둔다(한 줄이 틀려도 나머지를 읽는다).
import { isValidYmd } from './calendar';
import { splitLines, stripBom } from './fsutil';
import { parseWikiLinks } from './pageIndex';

export interface LogEntry {
  date: string;
  /** '|' 앞(없으면 '') */
  kind: string;
  title: string;
  /** 머리줄의 줄 번호(1부터) */
  headingLine: number;
  /** 머리줄을 뺀 본문 줄(다음 머리줄 전까지) */
  lines: string[];
  /** 본문의 위키링크 대상 이름 */
  links: string[];
}

const HEADING_RE = /^## \[(\d{4}-\d{2}-\d{2})\]\s*(.*)$/;

export function parseLogEntries(text: string): LogEntry[] {
  const entries: LogEntry[] = [];
  let current: LogEntry | null = null;
  const lines = splitLines(stripBom(text));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = HEADING_RE.exec(line.trimEnd());
    if (m && isValidYmd(m[1])) {
      const rest = m[2].trim();
      const bar = rest.indexOf('|');
      current = {
        date: m[1],
        kind: bar >= 0 ? rest.slice(0, bar).trim() : '',
        title: bar >= 0 ? rest.slice(bar + 1).trim() : rest,
        headingLine: i + 1,
        lines: [],
        links: [],
      };
      entries.push(current);
      continue;
    }
    // 첫 머리줄 앞(frontmatter·서문)은 버린다
    current?.lines.push(line);
  }
  for (const e of entries) e.links = parseWikiLinks(e.lines.join('\n'));
  return entries;
}
