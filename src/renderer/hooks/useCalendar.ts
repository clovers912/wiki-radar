// 달력 구독 훅(포크): 그 달 화면 범위(첫 월요일 ~ 마지막 일요일)를 getCalendar 로 받고, onCalendarChanged 가 오면 다시 읽는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarRange, CalendarView } from '../../shared/calendar';
import { CALENDAR_ENABLED } from '../../shared/fork';
import { NO_BRIDGE_MESSAGE, getRadar } from '../api';
import { monthRange } from '../lib/calendarGrid';
import { errorText } from '../lib/snapshot';

export interface CalendarHook {
  view: CalendarView | null;
  error: string | null;
  /** 주소를 저장했거나 지운 뒤 바로 다시 읽는다 */
  reload: () => void;
}

/** 응답 모양만 본다(값 검사는 main 이 한다) */
function isCalendarView(raw: unknown): raw is CalendarView {
  const v = raw as Partial<CalendarView> | null;
  return !!v && Array.isArray(v.events) && !!v.status && typeof v.status === 'object' && Array.isArray(v.holidays);
}

/** range 가 null 이면 month 의 화면 범위 */
export function useCalendarRange(range: CalendarRange | null): CalendarHook {
  const [view, setView] = useState<CalendarView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const from = range?.from;
  const to = range?.to;

  useEffect(() => {
    if (!CALENDAR_ENABLED || !from || !to) return;
    const api = getRadar();
    if (!api || typeof api.getCalendar !== 'function') {
      setError(NO_BRIDGE_MESSAGE);
      return;
    }
    let alive = true;
    const load = (): void => {
      const id = ++seq.current;
      api.getCalendar({ from, to }).then(
        (raw) => {
          if (!alive || id !== seq.current) return;
          if (isCalendarView(raw)) {
            setView(raw);
            setError(null);
          } else setError('달력 응답 형식이 맞지 않습니다');
        },
        (err: unknown) => {
          if (alive && id === seq.current) setError(errorText(err));
        },
      );
    };
    load();
    let off: (() => void) | undefined;
    try {
      off = api.onCalendarChanged(load);
    } catch {
      // 구독하지 못해도 첫 결과는 보인다
    }
    return () => {
      alive = false;
      if (typeof off === 'function') off();
    };
  }, [from, to, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { view, error, reload };
}

export function useCalendar(month: string): CalendarHook {
  // 한 달 달력은 일요일부터(일~토), 주별 그래프는 월~일 — 두 범위를 모두 덮게 받는다
  const sun = monthRange(month, 'sun');
  const mon = monthRange(month, 'mon');
  const range = { from: sun.from < mon.from ? sun.from : mon.from, to: sun.to > mon.to ? sun.to : mon.to };
  return useCalendarRange(range);
}
