// 한 달 칸(월~일). 칸 안 일정은 캘린더(업무 · 개인) 색. 다 못 넣은 것은 「+N」 — 누르면 그날 목록을 펼친다.
import { useState, type ReactElement } from 'react';
import { CALENDAR_LABEL, type CalEvent, type CalendarKind } from '../../../../shared/calendar';
import { weekOf } from '../../../../shared/weekly';
import { cls } from '../../../lib/cls';
import { formatLongDate } from '../../../lib/date';
import type { GridDay } from '../../../lib/calendarGrid';

// 구글 캘린더와 같이 일요일부터(2026-12-02 소유자 요청). 고른 주(주간 할 일의 월~일)는 칸마다 칠한다
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 업무 ■(둥근 네모) · 개인 ●(동그라미) — 색만으로 구분하지 않는다 */
export const CALENDAR_SHAPE: Record<CalendarKind, 'w' | 'p'> = { work: 'w', personal: 'p' };

function dayNumber(date: string): string {
  return String(Number(date.slice(8, 10)));
}

function EventChip({ event }: { event: CalEvent }): ReactElement {
  const label = `${CALENDAR_LABEL[event.kind]} 일정${event.time ? ` ${event.time}` : ''} ${event.title}`;
  return (
    <li className={cls('cal-ev', `cal-ev--${event.kind}`)} data-testid="cal-event" data-kind={event.kind} title={label}>
      <i className={`dot ${CALENDAR_SHAPE[event.kind]}`} aria-hidden="true" />
      {event.time && <span className="cal-ev-time">{event.time}</span>}
      <span className="cal-ev-title">{event.title}</span>
    </li>
  );
}

export interface MonthGridProps {
  weeks: GridDay[][];
  /** 「+N」 을 눌렀을 때 그날의 모든 일정 */
  allOf: (date: string) => CalEvent[];
  /** 고른 주의 월요일(그 주 줄을 옅게 칠한다) */
  selMonday?: string;
  /** 칸 한 번 누르기 = 그 주 고르기 */
  onPickDay?: (date: string) => void;
  /** 칸 두 번 누르기 · 「+」 = 구글 캘린더 입력 화면 */
  onAddDay?: (date: string) => void;
}

export function MonthGrid({ weeks, allOf, selMonday, onPickDay, onAddDay }: MonthGridProps): ReactElement {
  const [openDay, setOpenDay] = useState<string | null>(null);
  const shown = openDay ? allOf(openDay) : [];
  return (
    <div className="cal-grid-wrap">
      <div className="cal-grid" role="grid" aria-label="한 달 달력" data-testid="cal-grid">
        <div className="cal-row cal-row--head" role="row">
          {WEEKDAYS.map((w, i) => (
            <div key={w} role="columnheader" className={cls('cal-wd', i === 6 && 'is-sat', i === 0 && 'is-sun')}>
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={week[0].date}
            className="cal-row"
            role="row"
          >
            {week.map((day, i) => (
              <div
                key={day.date}
                role="gridcell"
                className={cls(
                  'cal-day',
                  !day.inMonth && 'is-out',
                  day.today && 'is-today',
                  day.holiday !== undefined && 'is-holiday',
                  i === 0 && 'is-sun',
                  i === 6 && 'is-sat',
                  selMonday !== undefined && weekOf(day.date).monday === selMonday && 'is-selweek',
                )}
                data-selweek={selMonday !== undefined && weekOf(day.date).monday === selMonday ? 'true' : undefined}
                data-testid="cal-day"
                data-date={day.date}
                data-today={day.today ? 'true' : undefined}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  onPickDay?.(day.date);
                }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  onAddDay?.(day.date);
                }}
                aria-label={[formatLongDate(day.date), day.today ? '오늘' : '', day.holiday ?? '', `일정 ${day.events.length + day.more}건`].filter(Boolean).join(', ')}
              >
                <div className="cal-day-head">
                  <span className="cal-day-num">{dayNumber(day.date)}</span>
                  {onAddDay && (
                    <button type="button" className="plus" data-testid="cal-add" aria-label={`${formatLongDate(day.date)} 구글 캘린더에 일정 추가`} onClick={() => onAddDay(day.date)}>
                      +
                    </button>
                  )}
                  {day.holiday && (
                    <span className="cal-day-holiday" title={day.holiday}>
                      {day.holiday}
                    </span>
                  )}
                </div>
                <ul className="cal-ev-list">
                  {day.events.map((e) => (
                    <EventChip key={e.id} event={e} />
                  ))}
                </ul>
                {day.more > 0 && (
                  <button
                    type="button"
                    className="cal-more"
                    data-testid="cal-more"
                    aria-expanded={openDay === day.date}
                    aria-label={`${formatLongDate(day.date)} 일정 ${day.more}건 더 보기`}
                    onClick={() => setOpenDay((d) => (d === day.date ? null : day.date))}
                  >
                    +{day.more}
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      {openDay && (
        <section className="cal-dayopen" data-testid="cal-dayopen" data-date={openDay} aria-label={`${formatLongDate(openDay)} 일정`}>
          <div className="cal-dayopen-head">
            <h2 className="section-title">{formatLongDate(openDay)}</h2>
            <button type="button" className="link-btn" data-testid="cal-dayopen-close" onClick={() => setOpenDay(null)}>
              닫기
            </button>
          </div>
          <ul className="cal-ev-list cal-ev-list--open">
            {shown.map((e) => (
              <EventChip key={e.id} event={e} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
