// 대시보드 설정 공유 타입 · 상수 · 인자 검사. 순수 타입/함수만 둔다(node 모듈 없음).
import type { CalendarKind } from './calendar';

export interface ToolEntry { id: string; name: string; path: string }

export interface DashboardSettings {
  greetingName: string;
  newsKeywords: string[];
  studyDir: string;
  tools: ToolEntry[];
  show: Record<CalendarKind, boolean>;
}

export const GREETING_NAME_MAX = 20;
export const NEWS_KEYWORDS_MAX = 10;
export const NEWS_KEYWORD_LEN = 30;
export const TOOLS_MAX = 20;
export const TOOL_NAME_MAX = 40;
export const TOOL_EXTS = ['.bat', '.cmd', '.exe', '.lnk', '.ps1'] as const;

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;

/** 인사 이름 검사 — 문제가 있으면 한국어 문장, 없으면 null */
export function greetingNameProblem(raw: unknown): string | null {
  if (typeof raw !== 'string') return '이름은 글자여야 합니다';
  const len = Array.from(raw).length;
  if (len < 1 || len > GREETING_NAME_MAX) return `이름은 1~${GREETING_NAME_MAX}자로 적어 주세요`;
  if (CONTROL_RE.test(raw)) return '이름에 줄바꿈·제어 문자는 쓸 수 없습니다';
  return null;
}

/** 뉴스 키워드 목록 검사 — 문제가 있으면 한국어 문장, 없으면 null */
export function newsKeywordsProblem(raw: unknown): string | null {
  if (!Array.isArray(raw)) return '키워드는 목록이어야 합니다';
  if (raw.length > NEWS_KEYWORDS_MAX) return `키워드는 최대 ${NEWS_KEYWORDS_MAX}개입니다`;
  const seen = new Set<string>();
  for (const k of raw) {
    if (typeof k !== 'string') return '키워드는 글자여야 합니다';
    const t = k.trim();
    if (t === '') return '빈 키워드는 넣을 수 없습니다';
    if (Array.from(t).length > NEWS_KEYWORD_LEN) return `키워드는 ${NEWS_KEYWORD_LEN}자까지입니다`;
    if (CONTROL_RE.test(t)) return '키워드에 줄바꿈·제어 문자는 쓸 수 없습니다';
    const key = t.toLowerCase();
    if (seen.has(key)) return `키워드가 겹칩니다: ${t}`;
    seen.add(key);
  }
  return null;
}
