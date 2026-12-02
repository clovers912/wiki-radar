// 사이드바 「다가오는 일정」(포크 — 설계 §5.3): 앞으로 7일(오늘 포함), 최대 5건. 날짜 · 시각 · 제목 · 캘린더 색 점.
// 누르면 풀스크린 달력을 연다. 주소가 하나도 없으면 그리지 않는다(사이드바 그대로), 일정이 없으면 한 줄로 알린다.
import type { ReactElement } from 'react';
import { CALENDAR_KINDS, CALENDAR_LABEL } from '../../shared/calendar';
import { useCalendarRange } from '../hooks/useCalendar';
import { daysRange, upcoming } from '../lib/calendarGrid';
import { formatSlash, weekdayShort } from '../lib/date';

export const UPCOMING_DAYS = 7;
export const UPCOMING_MAX = 5;

export function UpcomingList({ today, onOpen }: { today: string; onOpen: () => void }): ReactElement | null {
  const { view } = useCalendarRange(daysRange(today, UPCOMING_DAYS));
  if (!view || CALENDAR_KINDS.every((k) => !view.status[k]?.set)) return null;
  const list = upcoming(view.events, today, UPCOMING_DAYS);
  const shown = list.slice(0, UPCOMING_MAX);
  return (
    <section className="sb-upcoming" aria-labelledby="sb-upcoming-title" data-testid="sb-upcoming" data-count={list.length}>
      <div className="section-head">
        <h2 id="sb-upcoming-title" className="section-title">
          다가오는 일정
        </h2>
        {list.length > shown.length && <span className="sb-upcoming-more">+{list.length - shown.length}</span>}
      </div>
      {shown.length === 0 ? (
        <p className="sb-upcoming-empty">7일 안에 일정이 없습니다</p>
      ) : (
        <ul className="sb-upcoming-list">
          {shown.map((e) => {
            const date = e.start < today ? today : e.start;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  className="sb-upcoming-row"
                  data-testid="sb-upcoming-row"
                  data-kind={e.kind}
                  title={`${CALENDAR_LABEL[e.kind]} · ${e.title}`}
                  onClick={onOpen}
                >
                  <span className={`cal-dot cal-dot--${e.kind}`} aria-hidden="true" />
                  <span className="sb-upcoming-date">
                    {formatSlash(date)}({weekdayShort(date)})
                  </span>
                  <span className="sb-upcoming-time">{e.time ?? '종일'}</span>
                  <span className="sb-upcoming-title">{e.title}</span>
                  <span className="sr-only">{CALENDAR_LABEL[e.kind]} 일정</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
