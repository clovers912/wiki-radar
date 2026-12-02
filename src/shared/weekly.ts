// 주간 할 일 — 주 계산과 주간 파일 해석(순수). 렌더러도 쓰므로 node 모듈을 가져오지 않는다.
// 한 주 = 월~일. 이름 「M월 N주차」 — 달은 목요일이 속한 달, N = ceil(목요일 일자 / 7).

export const WEEKLY_DIR = '_private/mgmt/주간';
export const WEEKLY_TEXT_MAX = 200;
export const WEEKLY_CARRY_LOOKBACK = 8;

export interface WeekRef {
  /** 'YYYY-MM-N' (목요일 기준 달) */
  id: string;
  /** '12월 2주차' */
  label: string;
  monday: string;
  sunday: string;
  /** WEEKLY_DIR + '/YYYY-MM-N주.md' */
  rel: string;
}

export interface WeeklyItem {
  /** 0 기준 파일 줄 번호 */
  line: number;
  /** 표시 문구(넘김 표시 제외) */
  text: string;
  done: boolean;
  /** '12월 3주차' */
  carriedTo?: string;
}

export interface WeeklyLineRef {
  line: number;
  text: string;
}

export interface WeeklyView {
  week: WeekRef;
  items: WeeklyItem[];
  exists: boolean;
  carry: { from: WeekRef; items: WeeklyItem[] } | null;
  problem?: string;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!mt) throw new Error(`날짜 형식이 아님(YYYY-MM-DD): ${String(ymd)}`);
  const y = Number(mt[1]);
  const m = Number(mt[2]);
  const d = Number(mt[3]);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) {
    throw new Error(`없는 날짜: ${ymd}`);
  }
  return { y, m, d };
}

function fmtUtc(ms: number): string {
  const t = new Date(ms);
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

const DAY = 86_400_000;

/** 그 날이 속한 주 */
export function weekOf(ymd: string): WeekRef {
  const { y, m, d } = parseYmd(ymd);
  const ms = Date.UTC(y, m - 1, d);
  const dow = new Date(ms).getUTCDay(); // 0=일
  const mondayMs = ms - ((dow + 6) % 7) * DAY;
  const thursday = new Date(mondayMs + 3 * DAY);
  const ty = thursday.getUTCFullYear();
  const tm = thursday.getUTCMonth() + 1;
  const n = Math.ceil(thursday.getUTCDate() / 7);
  const id = `${pad(ty, 4)}-${pad(tm)}-${n}`;
  return {
    id,
    label: `${tm}월 ${n}주차`,
    monday: fmtUtc(mondayMs),
    sunday: fmtUtc(mondayMs + 6 * DAY),
    rel: `${WEEKLY_DIR}/${id}주.md`,
  };
}

/** 월요일 ± n주 */
export function shiftWeek(monday: string, n: number): string {
  const { y, m, d } = parseYmd(monday);
  return fmtUtc(Date.UTC(y, m - 1, d) + n * 7 * DAY);
}

/** 체크 줄: 줄 머리(첫 줄의 BOM 은 허용) `- [ ] ` / `- [x] ` / `- [X] `. 줄 끝 \r 은 따로 뗀다. */
const CHECK_RE = /^(﻿?- \[)( |x|X)(\] )(.*?)(\r?)$/;
const CARRY_RE = / \(→ (\d{1,2}월 \d주차)\)$/;

export interface CheckLineParts {
  /** '- [' (BOM 포함 가능) */
  head: string;
  /** ' ' | 'x' | 'X' */
  mark: string;
  /** '] ' */
  mid: string;
  /** 문구 + 넘김 표시(그대로) */
  rest: string;
  /** 문구(넘김 표시 제외) */
  text: string;
  carriedTo?: string;
  /** '\r' 또는 '' */
  cr: string;
  done: boolean;
}

/** 체크 줄이면 조각으로 나눈다(아니면 null). 서비스가 한 줄만 고칠 때 쓴다. */
export function splitCheckLine(line: string): CheckLineParts | null {
  const m = CHECK_RE.exec(line);
  if (!m) return null;
  const rest = m[4];
  const c = CARRY_RE.exec(rest);
  const text = (c ? rest.slice(0, c.index) : rest).trimEnd();
  const parts: CheckLineParts = {
    head: m[1],
    mark: m[2],
    mid: m[3],
    rest,
    text,
    cr: m[5],
    done: m[2] !== ' ',
  };
  if (c) parts.carriedTo = c[1];
  return parts;
}

/** 줄 끝 넘김 표시 */
export function carriedSuffix(label: string): string {
  return ` (→ ${label})`;
}

export function parseWeekly(text: string): WeeklyItem[] {
  const items: WeeklyItem[] = [];
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const p = splitCheckLine(lines[i]);
    if (!p) continue;
    const it: WeeklyItem = { line: i, text: p.text, done: p.done };
    if (p.carriedTo) it.carriedTo = p.carriedTo;
    items.push(it);
  }
  return items;
}

/** 통과면 null, 아니면 사용자에게 보일 문장 */
export function weeklyTextProblem(raw: unknown): string | null {
  if (typeof raw !== 'string') return '할 일 문구가 글자가 아닙니다';
  const t = raw.trim();
  if (t.length < 1) return '할 일 문구가 비어 있습니다';
  if (t.length > WEEKLY_TEXT_MAX) return `할 일 문구는 ${WEEKLY_TEXT_MAX}자까지입니다`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(t)) return '할 일 문구에 줄바꿈이나 제어 문자를 넣을 수 없습니다';
  return null;
}

export function weeklyHeader(week: WeekRef): string {
  return `# ${week.label} (${week.monday} ~ ${week.sunday})`;
}
