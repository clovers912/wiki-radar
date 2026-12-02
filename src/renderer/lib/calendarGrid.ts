// 달력 한 달 그리드 · 다가오는 일정(설계 §5.3). 순수 함수 — 'YYYY-MM-DD' 를 일 번호(UTC 산술)로만 다룬다.
import type { CalEvent, CalendarRange } from '../../shared/calendar';
import type { Holiday } from '../../shared/types';
import { parseYmd, weekdayIndex } from './date';

export interface GridDay {
  date: string;
  inMonth: boolean;
  today: boolean;
  holiday?: string;
  /** 칸에 보일 일정(maxPerDay 건 — 하나만 넘치면 maxPerDay+1 건 모두) */
  events: CalEvent[];
  /** 칸에 못 넣은 일정 수(「+N」, 0 또는 2 이상) */
  more: number;
}

const DAY_MS = 86_400_000;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

function toDay(ymd: string): number {
  const p = parseYmd(ymd);
  if (!p) throw new Error(`날짜 형식이 아님: ${ymd}`);
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
}

function fromDay(day: number): string {
  const dt = new Date(day * DAY_MS);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 주의 첫날 — 'mon'(월~일, 주간 할 일·그래프의 주) · 'sun'(일~토, 구글 캘린더와 같은 한 달 달력) */
export type WeekStart = 'mon' | 'sun';

/** 주의 첫날=0 … 마지막 날=6 */
function startIndex(ymd: string, start: WeekStart): number {
  const w = weekdayIndex(parseYmd(ymd)!); // 일요일=0
  return start === 'sun' ? w : (w + 6) % 7;
}

function parseMonth(month: string): { year: number; month: number } {
  const m = MONTH_RE.exec(month);
  const year = m ? Number(m[1]) : NaN;
  const mo = m ? Number(m[2]) : NaN;
  if (!m || mo < 1 || mo > 12) throw new Error(`달 형식이 아님: ${month}`);
  return { year, month: mo };
}

/** 'YYYY-MM' 에서 n 달 옮긴 'YYYY-MM' */
export function shiftMonth(month: string, n: number): string {
  const { year, month: mo } = parseMonth(month);
  const idx = year * 12 + (mo - 1) + n;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** 그 달 화면의 첫 주 첫날 ~ 마지막 주 끝날(양끝 포함). 기본은 월~일 */
export function monthRange(month: string, start: WeekStart = 'mon'): CalendarRange {
  const { year, month: mo } = parseMonth(month);
  const first = `${month}-01`;
  const lastDay = Math.round(Date.UTC(year, mo, 0) / DAY_MS); // 다음 달 0일 = 이번 달 말일
  const last = fromDay(lastDay);
  return {
    from: fromDay(toDay(first) - startIndex(first, start)),
    to: fromDay(lastDay + (6 - startIndex(last, start))),
  };
}

/** 종일 먼저, 그다음 시각 · 제목 순 */
function compareInDay(a: CalEvent, b: CalEvent): number {
  return (a.time ?? '').localeCompare(b.time ?? '') || a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'ko');
}

/** 주 단위 그리드(기본 월~일, 'sun' 이면 일~토). 여러 날 일정은 걸친 칸마다 들어간다. */
export function buildMonthGrid(
  month: string,
  events: CalEvent[],
  holidays: Holiday[],
  today: string,
  maxPerDay: number,
  start: WeekStart = 'mon',
): GridDay[][] {
  const range = monthRange(month, start);
  const from = toDay(range.from);
  const to = toDay(range.to);
  const byDay = new Map<number, CalEvent[]>();
  for (const e of events) {
    const s = parseYmd(e.start) ? toDay(e.start) : null;
    const t = parseYmd(e.end) ? toDay(e.end) : s;
    if (s === null || t === null) continue;
    for (let d = Math.max(s, from); d <= Math.min(Math.max(t, s), to); d++) {
      const list = byDay.get(d);
      if (list) list.push(e);
      else byDay.set(d, [e]);
    }
  }
  const holidayName = new Map(holidays.map((h) => [h.date, h.name]));
  const prefix = `${month}-`;
  const limit = Math.max(0, Math.floor(maxPerDay));
  const weeks: GridDay[][] = [];
  for (let d = from; d <= to; d += 7) {
    const week: GridDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = fromDay(d + i);
      const all = (byDay.get(d + i) ?? []).slice().sort(compareInDay);
      // 하나만 넘치면 「+1」 줄 대신 그 일정을 그대로 보인다 — 둘 이상 넘칠 때만 줄인다
      const shown = all.length <= limit + 1 ? all : all.slice(0, limit);
      const day: GridDay = {
        date,
        inMonth: date.startsWith(prefix),
        today: date === today,
        events: shown,
        more: all.length - shown.length,
      };
      const h = holidayName.get(date);
      if (h !== undefined) day.holiday = h;
      week.push(day);
    }
    weeks.push(week);
  }
  return weeks;
}

/** 오늘부터 days 일(오늘 포함) 안에 걸친 일정 — 날짜 · 시각 순. 오늘 전에 시작해 오늘까지 이어지는 일정은 오늘 것으로 본다. */
export function upcoming(events: CalEvent[], today: string, days: number): CalEvent[] {
  const t0 = toDay(today);
  const t1 = t0 + Math.max(0, Math.floor(days)) - 1;
  const picked: { e: CalEvent; at: number }[] = [];
  for (const e of events) {
    if (!parseYmd(e.start) || !parseYmd(e.end)) continue;
    const s = toDay(e.start);
    const end = Math.max(toDay(e.end), s);
    if (end < t0 || s > t1) continue;
    picked.push({ e, at: Math.max(s, t0) });
  }
  picked.sort((a, b) => a.at - b.at || compareInDay(a.e, b.e));
  return picked.map((p) => p.e);
}

/** 오늘부터 days 일(오늘 포함)의 범위 — 사이드바 다가오는 일정용 */
export function daysRange(today: string, days: number): CalendarRange {
  const t0 = toDay(today);
  return { from: today, to: fromDay(t0 + Math.max(1, Math.floor(days)) - 1) };
}

/** 'YYYY-MM-DD' 의 'YYYY-MM' */
export function monthOf(ymd: string): string {
  return ymd.slice(0, 7);
}
