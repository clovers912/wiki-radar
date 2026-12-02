// iCal(ICS) 본문 → 범위 안의 일정 목록. 반복 펼치기 · 예외(EXDATE · RECURRENCE-ID) · 시간대 풀이를 ical.js 에 맡긴다.
import ICAL from 'ical.js';
import { MAX_OCCURRENCES, type CalEvent, type CalendarKind, type CalendarRange } from '../../shared/calendar';
import { addDays, ymdToDay } from '../wiki/calendar';

const NOT_ICS = '달력 형식이 아닙니다';
/** 범위 앞의 회차를 건너뛰며 도는 반복 상한 — 아주 오래된 매일 반복에서 끝없이 돌지 않게 */
const MAX_ITERATIONS = 50_000;

const pad = (n: number): string => String(n).padStart(2, '0');
const ymdOf = (y: number, m: number, d: number): string => `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;

interface Point { ymd: string; time?: string }

/** ICAL.Time → 로컬 날짜(+시각). 종일은 값 그대로, 시각 일정은 로컬 연월일·시분. */
function pointOf(t: ICAL.Time): Point {
  if (t.isDate) return { ymd: ymdOf(t.year, t.month, t.day) };
  const js = t.toJSDate();
  return {
    ymd: ymdOf(js.getFullYear(), js.getMonth() + 1, js.getDate()),
    time: `${pad(js.getHours())}:${pad(js.getMinutes())}`,
  };
}

function registerTimezones(root: ICAL.Component): void {
  for (const vtz of root.getAllSubcomponents('vtimezone')) {
    const tz = new ICAL.Timezone(vtz);
    if (!tz.tzid) continue;
    if (ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.remove(tz.tzid);
    ICAL.TimezoneService.register(tz);
  }
}

function overlaps(start: string, end: string, range: CalendarRange): boolean {
  return start <= range.to && end >= range.from;
}

export function parseIcs(text: string, kind: CalendarKind, range: CalendarRange): CalEvent[] {
  let root: ICAL.Component;
  try {
    const parsed = ICAL.parse(text);
    root = new ICAL.Component(parsed as unknown[]);
  } catch {
    throw new Error(NOT_ICS);
  }
  if (root.name !== 'vcalendar') throw new Error(NOT_ICS);
  registerTimezones(root);

  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  const singles: ICAL.Event[] = [];
  for (const comp of root.getAllSubcomponents('vevent')) {
    if (!comp.hasProperty('dtstart')) continue;
    const ev = new ICAL.Event(comp);
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else if (ev.isRecurring()) masters.set(ev.uid, ev);
    else singles.push(ev);
  }
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master) master.relateException(ex);
    else singles.push(ex); // 원본이 없는 옮긴 회차는 단독 일정으로 낸다
  }

  const out: CalEvent[] = [];
  const push = (uid: string, title: string, s: Point, endPoint: Point | null, endIsDate: boolean, recurring: boolean): boolean => {
    let end = s.ymd;
    if (endPoint) {
      // 종일 DTEND 는 배타, 시각 일정이 다음 날 00:00 에 끝나면 마지막 순간은 전날이다
      const exclusive = endIsDate || endPoint.time === '00:00';
      end = exclusive ? addDays(endPoint.ymd, -1) : endPoint.ymd;
      if ((ymdToDay(end) ?? 0) < (ymdToDay(s.ymd) ?? 0)) end = s.ymd;
    }
    if (!overlaps(s.ymd, end, range)) return false;
    const e: CalEvent = { id: `${kind}:${uid}:${s.ymd}`, uid, kind, title, start: s.ymd, end, recurring };
    if (s.time) e.time = s.time;
    out.push(e);
    return true;
  };

  for (const ev of singles) {
    push(ev.uid, ev.summary ?? '', pointOf(ev.startDate), ev.endDate ? pointOf(ev.endDate) : null, ev.startDate.isDate, false);
  }

  for (const master of masters.values()) {
    const it = master.iterator();
    let next: ICAL.Time | null;
    let iterations = 0;
    while ((next = it.next()) && iterations++ < MAX_ITERATIONS && out.length < MAX_OCCURRENCES) {
      const d = master.getOccurrenceDetails(next);
      const s = pointOf(d.startDate);
      if (s.ymd > range.to) break;
      const item = d.item;
      push(master.uid, item.summary ?? '', s, d.endDate ? pointOf(d.endDate) : null, d.startDate.isDate, true);
    }
  }

  out.sort((a, b) =>
    a.start < b.start ? -1 : a.start > b.start ? 1
      : (a.time ?? '') < (b.time ?? '') ? -1 : (a.time ?? '') > (b.time ?? '') ? 1
        : a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
  return out.slice(0, MAX_OCCURRENCES);
}
