// 달력(구글 캘린더 비공개 iCal) 공유 타입 · 상수. 순수 타입/상수만 둔다.
import type { Holiday } from './types';

export type CalendarKind = 'work' | 'personal';
export const CALENDAR_KINDS: readonly CalendarKind[] = ['work', 'personal'];
export const CALENDAR_LABEL: Record<CalendarKind, string> = { work: '업무', personal: '개인' };

export interface CalEvent {
  /** `${kind}:${uid}:${start}` — 회차마다 유일 */
  id: string;
  /** 반복 원본 UID(회차끼리 같다 — 대시보드 집계용) */
  uid: string;
  kind: CalendarKind;
  title: string;
  /** YYYY-MM-DD (로컬) */
  start: string;
  /** YYYY-MM-DD 마지막 날 포함(하루짜리면 start 와 같다) */
  end: string;
  /** 'HH:mm' 로컬 시작 시각. 종일이면 없음 */
  time?: string;
  recurring: boolean;
}

/** 양끝 포함 */
export interface CalendarRange { from: string; to: string }

export const MAX_RANGE_DAYS = 400;
/** 한 캘린더 · 한 범위에서 펼칠 최대 회차 */
export const MAX_OCCURRENCES = 2000;

export interface CalendarSourceStatus {
  set: boolean;
  /** 마지막으로 받은 때(로컬 ISO) */
  fetchedAt?: string;
  /** 마지막 받기가 실패했을 때의 한국어 문장(주소는 싣지 않는다) */
  problem?: string;
}

export interface CalendarView {
  events: CalEvent[];
  status: Record<CalendarKind, CalendarSourceStatus>;
  /** 범위 안 공휴일(config.holidays) */
  holidays: Holiday[];
  /** 「달력.md」 거울 쓰기의 문제(kind 별이 아님) — Task 4 가 채운다 */
  mirrorProblem?: string;
}

export const CALENDAR_REFRESH_MINUTES = 10;
