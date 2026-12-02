// 이번 달 일정 밀도(주마다 업무·개인 건수). 공휴일은 일정이 아니라 호출자가 넘기지 않는다.
import type { CalEvent } from '../../shared/calendar';
import { monthRange } from './calendarGrid';

export interface WeekCount { monday: string; work: number; personal: number }

const DAY_MS = 86_400_000;
const toDay = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};
const fromDay = (n: number): string => {
  const dt = new Date(n * DAY_MS);
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

/** 그 달 화면의 주마다 센다. 여러 날 일정은 걸친 주마다 1 */
export function weekDensity(month: string, events: readonly CalEvent[]): WeekCount[] {
  const range = monthRange(month);
  const first = toDay(range.from);
  const last = toDay(range.to);
  const weeks: WeekCount[] = [];
  for (let d = first; d <= last; d += 7) weeks.push({ monday: fromDay(d), work: 0, personal: 0 });
  for (const e of events) {
    const s = toDay(e.start);
    const t = Math.max(s, toDay(e.end));
    if (Number.isNaN(s) || Number.isNaN(t) || t < first || s > last) continue;
    const from = Math.floor((Math.max(s, first) - first) / 7);
    const to = Math.floor((Math.min(t, last) - first) / 7);
    for (let i = from; i <= to; i++) weeks[i][e.kind] += 1;
  }
  return weeks;
}
