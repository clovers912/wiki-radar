// 풀스크린 「달력」(포크 — 설계 §5.3): 머리(「2026년 12월」 ‹ 오늘 ›) + 한 달 칸 + 오른쪽 열(메일 현황 자리 — 나중 작업이 채운다).
// 일정은 main 이 정규화한 CalEvent 를 받아 그리기만 한다(§5.7). 주소가 하나도 없으면 설정으로 안내한다.
import { useMemo, useState, type ReactElement } from 'react';
import { CALENDAR_SHAPE } from './MonthGrid';
import type { CalendarKind } from '../../../../shared/calendar';
import type { DashboardSettings } from '../../../../shared/dashboard';
import { weekOf } from '../../../../shared/weekly';
import { useDashboardPiece } from '../../../hooks/useDashboardPiece';
import { filterShown } from '../../../lib/weekly';
import { getRadar } from '../../../api';
import { errorText } from '../../../lib/snapshot';
import { HelloBand } from './HelloBand';
import { WeeklyPanel } from './WeeklyPanel';
import { StudyCard } from './StudyCard';
import { DensityChart } from './DensityChart';
import { CALENDAR_KINDS, CALENDAR_LABEL, type CalendarView } from '../../../../shared/calendar';
import { IconSettings } from '../../../components/Icons';
import { useCalendar } from '../../../hooks/useCalendar';
import { buildMonthGrid, monthOf, shiftMonth } from '../../../lib/calendarGrid';
import { useMine } from '../../../hooks/useMine';
import { MinePanel } from './MinePanel';
import { MonthGrid } from './MonthGrid';

/** 칸 하나에 보이는 일정 수 — 넘치면 「+N」 */
export const MAX_PER_DAY = 3;

/** 'YYYY-MM-DDTHH:mm:ss'(로컬) → 「N분 전 기준」. 모르면 빈 문자열 */
export function sinceText(fetchedAt: string | undefined, now: Date): string {
  if (!fetchedAt) return '';
  const t = new Date(fetchedAt).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  if (min < 1) return '방금 기준';
  if (min < 60) return `${min}분 전 기준`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}시간 전 기준` : `${Math.floor(h / 24)}일 전 기준`;
}

/** 머리에 띄울 문제 줄(캘린더마다 한 줄) */
export function problemLines(view: CalendarView | null, now: Date): string[] {
  if (!view) return [];
  const out: string[] = [];
  for (const kind of CALENDAR_KINDS) {
    const s = view.status[kind];
    if (!s?.set || !s.problem) continue;
    const since = sinceText(s.fetchedAt, now);
    out.push(`${CALENDAR_LABEL[kind]} 달력: ${s.problem}${since ? ` · ${since}` : ''}`);
  }
  if (view.mirrorProblem) out.push(`위키 사본: ${view.mirrorProblem}`);
  return out;
}

function monthTitle(month: string): string {
  return `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;
}

export interface CalendarPageProps {
  today: string;
  onOpenSettings: () => void;
  /** 메일 화면에서 그 메일 열기(메일함 키) */
  onOpenMail: (mailKey: string) => void;
}

export function CalendarPage({ today, onOpenSettings, onOpenMail }: CalendarPageProps): ReactElement {
  // 사람이 ‹ › 로 고른 달. 고르지 않았으면(null) 오늘의 달을 따른다 — 스냅샷이 늦게 와 오늘이 바뀌어도(시험 시계·자정) 맞는 달
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? monthOf(today);
  const { view, error } = useCalendar(month);
  const mine = useMine();
  const dash = useDashboardPiece<DashboardSettings>('dashboard', (api) => api.getDashboard?.());
  const showWork = dash.value?.show.work ?? true;
  const showPersonal = dash.value?.show.personal ?? true;
  const show = useMemo<Record<CalendarKind, boolean>>(() => ({ work: showWork, personal: showPersonal }), [showWork, showPersonal]);
  const thisMonday = weekOf(today).monday;
  const [pickedMonday, setPickedMonday] = useState<string | null>(null);
  const selMonday = pickedMonday ?? thisMonday;
  const [addError, setAddError] = useState<string | null>(null);
  const addOn = (date: string): void => {
    setAddError(null);
    getRadar()
      ?.addToCalendar('', date)
      .catch((err: unknown) => setAddError(errorText(err)));
  };
  const toggle = (k: CalendarKind): void => void dash.run((api) => api.setCalendarShow?.(k, !show[k]));
  const allEvents = view?.events;
  const events = useMemo(() => (allEvents ? filterShown(allEvents, show) : undefined), [allEvents, show]);
  const holidays = view?.holidays;
  const weeks = useMemo(() => buildMonthGrid(month, events ?? [], holidays ?? [], today, MAX_PER_DAY, 'sun'), [month, events, holidays, today]);
  const full = useMemo(() => {
    const map = new Map<string, NonNullable<typeof events>>();
    for (const d of buildMonthGrid(month, events ?? [], [], today, Infinity, 'sun').flat()) map.set(d.date, d.events);
    return map;
  }, [month, events, today]);
  const noUrl = view !== null && CALENDAR_KINDS.every((k) => !view.status[k]?.set);
  const problems = problemLines(view, new Date());

  return (
    <div className="dash scroll" data-testid="dashboard-page">
    <HelloBand today={today} settings={dash.value} holidays={holidays ?? []} />
    <main className="cal" aria-labelledby="cal-title" data-testid="calendar-page" data-month={month}>
      <div className="cal-main">
        <header className="cal-head">
          <h1 id="cal-title" className="detail-title" tabIndex={-1}>
            {monthTitle(month)}
          </h1>
          <div className="cal-nav" role="group" aria-label="달 옮기기">
            <button type="button" className="icon-btn" data-testid="cal-prev" aria-label="지난달" onClick={() => setChosen(shiftMonth(month, -1))}>
              ‹
            </button>
            <button type="button" className="btn btn--secondary" data-testid="cal-today" onClick={() => setChosen(null)}>
              오늘
            </button>
            <button type="button" className="icon-btn" data-testid="cal-next" aria-label="다음 달" onClick={() => setChosen(shiftMonth(month, 1))}>
              ›
            </button>
          </div>
          <span className="cal-toggles" role="group" aria-label="보일 달력">
            {CALENDAR_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                className={`tg${show[k] ? ' on' : ''}`}
                data-testid={`cal-toggle-${k}`}
                aria-pressed={show[k]}
                onClick={() => toggle(k)}
              >
                <i className={`dot ${CALENDAR_SHAPE[k]}`} aria-hidden="true" />
                {CALENDAR_LABEL[k]}
              </button>
            ))}
          </span>
        </header>
        {problems.map((p) => (
          <p key={p} className="cal-problem" role="status" data-testid="cal-problem">
            {p}
          </p>
        ))}
        {(error ?? addError ?? dash.error) && (
          <p className="cal-problem" role="alert" data-testid="cal-error">
            {error ?? addError ?? dash.error}
          </p>
        )}
        {noUrl && (
          <div className="cal-empty" data-testid="cal-empty">
            <p>설정 › 달력에서 비공개 주소를 넣으세요.</p>
            <button type="button" className="btn btn--secondary" data-testid="cal-open-settings" onClick={onOpenSettings}>
              <IconSettings size={16} />
              달력 설정
            </button>
          </div>
        )}
        {/* 달마다 새로 그린다 — 펼친 「+N」 목록이 다른 달로 따라가지 않게 */}
        <MonthGrid
          key={month}
          weeks={weeks}
          allOf={(date) => full.get(date) ?? []}
          selMonday={selMonday}
          onPickDay={(date) => setPickedMonday(weekOf(date).monday)}
          onAddDay={addOn}
        />
        <div className="dash-bottom">
          <StudyCard />
          <DensityChart month={month} events={events ?? []} selMonday={selMonday} onPick={setPickedMonday} />
        </div>
      </div>
      {/* 오른쪽 열: 주간 할 일 · 메일 현황(설계 §5.1) */}
      <div className="cal-side" data-testid="cal-side">
        <WeeklyPanel monday={selMonday} thisMonday={thisMonday} onThisWeek={() => setPickedMonday(null)} />
        <MinePanel mine={mine} onOpenMail={onOpenMail} />
      </div>
    </main>
    </div>
  );
}
