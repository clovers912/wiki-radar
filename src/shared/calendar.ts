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

// ---- 메일 현황(내 몫 · 회신 대기, 설계 §5.6) ----
export type MineKind = 'request' | 'brief' | 'reply';
export interface MineItem {
  /** `req:…` · `brief:…`(수집기 키) 또는 `reply:<할 일 id>` */
  key: string;
  kind: MineKind;
  subject: string;
  from?: string;
  /** 메일 날짜 YYYY-MM-DD(회신 대기는 할 일이 열린 날) */
  date: string;
  due?: string;
  /** 브리핑 원문 한 줄(요청에는 본문을 싣지 않는다) */
  text?: string;
  /** 볼트 기준 메일 경로(또는 메일 ID) */
  mail?: string;
  /** 메일 화면에서 열 메일 키(main 이 메일함에서 찾았을 때만) */
  mailKey?: string;
  overdue: boolean;
}
export const MINE_RECENT_DAYS = 7;
export const MINE_OVERDUE_KEEP_DAYS = 7;
/** mine.json 생성이 이보다 오래되면 「메일 판단이 안 돌았다」 */
export const MINE_STALE_HOURS = 24;
export const MINE_DISMISS_KEY_MAX = 300;

// ---- 달력에 올리기(설계 §5.4) — 구글이 여는 입력 화면 주소. 제목 · 날짜만 싣는다(본문·details 없음) ----
export const ADD_TITLE_MAX = 200;

/** 제목 다듬기 — 줄바꿈은 공백, 짝 없는 서로게이트는 버리고, 200 코드포인트에서 자른다(UTF-16 단위가 아님) */
export function shortenTitle(raw: string): string {
  const clean = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .trim();
  return Array.from(clean).slice(0, ADD_TITLE_MAX).join('').trim();
}

/** 종일 일정 입력 화면 주소. date 는 검사를 마친 YYYY-MM-DD */
export function googleAddUrl(o: { title: string; date: string }): string {
  const title = shortenTitle(o.title);
  const [y, m, d] = o.date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const ymd8 = (dt: Date): string =>
    `${String(dt.getUTCFullYear()).padStart(4, '0')}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`;
  const start = o.date.replace(/-/g, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${start}/${ymd8(next)}`;
}
