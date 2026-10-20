// 메모리 색인 검색(3단계 명세 §5). 정규식을 쓰지 않고 문자열 포함으로만 비교한다(질의의 [ ] . * + 가 그대로 글자).
import type { SearchHit } from '../../shared/types';
import { compareCodeUnits } from './fsutil';
import type { PageIndex } from './pageIndex';

const SNIPPET_SIDE = 40;
const TITLE_ONLY_SNIPPET = 80;

function oneLine(s: string): string {
  return s.replace(/\s*[\r\n]+\s*/g, ' ');
}

function snippetAt(body: string, at: number, length: number): string {
  const start = Math.max(0, at - SNIPPET_SIDE);
  const end = Math.min(body.length, at + length + SNIPPET_SIDE);
  return (start > 0 ? '…' : '') + oneLine(body.slice(start, end)) + (end < body.length ? '…' : '');
}

function leadSnippet(body: string): string {
  const text = oneLine(body.trim());
  return text.length > TITLE_ONLY_SNIPPET ? `${text.slice(0, TITLE_ONLY_SNIPPET)}…` : text;
}

/** 제목·본문 부분 일치(대소문자 무시). 제목 일치 → 경로 순. 최대 limit 개 */
export function searchPages(index: PageIndex, query: string, limit = 50): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [];
  const hits: SearchHit[] = [];
  for (const page of index.pages.values()) {
    const titleMatch = page.title.toLowerCase().includes(q);
    const at = page.body.toLowerCase().indexOf(q);
    if (!titleMatch && at < 0) continue;
    hits.push({
      path: page.path,
      title: page.title,
      kind: page.kind,
      titleMatch,
      snippet: at >= 0 ? snippetAt(page.body, at, q.length) : leadSnippet(page.body),
    });
  }
  hits.sort((a, b) => (a.titleMatch !== b.titleMatch ? (a.titleMatch ? -1 : 1) : compareCodeUnits(a.path, b.path)));
  return hits.slice(0, limit);
}
