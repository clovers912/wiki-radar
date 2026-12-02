// 주간 할 일 · 달력 표시 순수 함수. 파일·Node 접근 없음.
import type { CalEvent, CalendarKind } from '../../shared/calendar';

/** src/shared/weekly.ts 의 WeeklyItem 과 구조가 맞는 최소 모양(구조적 타입) */
export interface WeeklyLike { line: number; text: string; done: boolean; carriedTo?: string }

/** 미완료 먼저, 묶음 안은 파일 순서(line). 원본은 바꾸지 않는다 */
export function orderWeekly<T extends WeeklyLike>(items: readonly T[]): T[] {
  return items.slice().sort((a, b) => Number(a.done) - Number(b.done) || a.line - b.line);
}

/** 끈 kind 의 일정을 뺀다 */
export function filterShown(events: readonly CalEvent[], show: Record<CalendarKind, boolean>): CalEvent[] {
  return events.filter((e) => show[e.kind] !== false);
}
