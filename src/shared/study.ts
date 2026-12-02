// 스터디 브리핑(주간 HTML) 타입과 순수 해석. node 모듈 import 금지(렌더러도 쓴다).

export interface StudyItem {
  file: string; // '2026-W49.html'
  week: string; // 'W49'
  monday: string; // ISO 주의 월요일 YYYY-MM-DD
  title: string;
  todo: string[]; // 최대 3
}
export interface StudyView { items: StudyItem[]; problem?: string }

export const STUDY_FILE_RE = /^\d{4}-W\d{2}\.html$/;
export const STUDY_MAX_ITEMS = 5;
export const STUDY_MAX_BYTES = 2 * 1024 * 1024;
export const STUDY_TODO_HEADING = '이번 주 해볼 것';

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', middot: '·', nbsp: ' ', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, (m, dec, hex, name) => {
    if (dec || hex) {
      const cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return NAMED[name] ?? m;
  });
}

/** 조각 안의 태그를 벗기고 엔티티를 풀어 한 줄 텍스트로. */
function textOf(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

export function parseBriefing(html: string): { title: string; todo: string[] } {
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(clean);
  const tt = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(clean);
  const title = textOf(h1 ? h1[1] : tt ? tt[1] : '');

  const todo: string[] = [];
  const headRe = /<h([23])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = headRe.exec(clean))) {
    if (!textOf(m[2]).includes(STUDY_TODO_HEADING)) continue;
    const rest = clean.slice(m.index + m[0].length);
    const next = /<h[23]\b/i.exec(rest);
    const section = next ? rest.slice(0, next.index) : rest;
    const liRe = /<li\b[^>]*>([\s\S]*?)(?=<\/li\s*>|<li\b|<\/[uo]l\s*>|$)/gi;
    let li: RegExpExecArray | null;
    while ((li = liRe.exec(section)) && todo.length < 3) {
      const t = textOf(li[1]);
      if (t) todo.push(t);
    }
    break;
  }
  return { title, todo };
}

/** ISO 주(year, week)의 월요일 'YYYY-MM-DD'. 1월 4일이 든 주가 1주. */
export function isoWeekMonday(year: number, week: number): string {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dow = jan4.getUTCDay() || 7; // 월=1 … 일=7
  const d = new Date(jan4.getTime() + ((1 - dow) + (week - 1) * 7) * 86400000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
