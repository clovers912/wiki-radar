// 달력 한 달 그리드 · 다가오는 일정(설계 §5.3) — renderer 순수 함수
import { describe, expect, it } from 'vitest';
import type { CalEvent, CalendarKind } from '../../src/shared/calendar';
import { buildMonthGrid, monthRange, upcoming } from '../../src/renderer/lib/calendarGrid';

function ev(uid: string, start: string, end = start, time?: string, kind: CalendarKind = 'work'): CalEvent {
  return { id: `${kind}:${uid}:${start}`, uid, kind, title: uid, start, end, time, recurring: false };
}

function cell(grid: ReturnType<typeof buildMonthGrid>, date: string) {
  return grid.flat().find((d) => d.date === date);
}

describe('monthRange', () => {
  it('그 달 화면의 첫 월요일 ~ 마지막 일요일', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-11-30', to: '2027-01-03' });
  });

  it('1일이 월요일 · 말일이 일요일이면 그 달 그대로', () => {
    // 2027-02-01 은 월요일, 2027-02-28 은 일요일
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });

  it('형식이 아니면 던진다', () => {
    expect(() => monthRange('2026-13')).toThrow();
  });
});

describe('buildMonthGrid', () => {
  it('주 단위(월~일) 7칸씩, inMonth 표시', () => {
    const grid = buildMonthGrid('2026-12', [], [], '2026-12-14', 3);
    expect(grid).toHaveLength(5);
    for (const week of grid) expect(week).toHaveLength(7);
    expect(grid[0][0]).toMatchObject({ date: '2026-11-30', inMonth: false });
    expect(grid[0][1]).toMatchObject({ date: '2026-12-01', inMonth: true });
    expect(grid[4][6]).toMatchObject({ date: '2027-01-03', inMonth: false });
  });

  it('overflow +N: 같은 날 6건, maxPerDay 3 → 3건 + more 3', () => {
    const events = [1, 2, 3, 4, 5, 6].map((n) => ev(`e${n}`, '2026-12-19'));
    const day = cell(buildMonthGrid('2026-12', events, [], '2026-12-14', 3), '2026-12-19')!;
    expect(day.events).toHaveLength(3);
    expect(day.more).toBe(3);
  });

  it('multi-day crosses month: 12-30~01-02 일정이 두 달 그리드의 해당 칸마다 있다', () => {
    const events = [ev('yearend', '2026-12-30', '2027-01-02')];
    const dec = buildMonthGrid('2026-12', events, [], '2026-12-14', 3);
    for (const d of ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']) {
      expect(cell(dec, d)!.events.map((e) => e.uid)).toEqual(['yearend']);
    }
    expect(cell(dec, '2026-12-29')!.events).toHaveLength(0);
    expect(cell(dec, '2027-01-03')!.events).toHaveLength(0);
    const jan = buildMonthGrid('2027-01', events, [], '2026-12-14', 3);
    for (const d of ['2027-01-01', '2027-01-02']) {
      expect(cell(jan, d)!.events.map((e) => e.uid)).toEqual(['yearend']);
    }
    expect(cell(jan, '2027-01-03')!.events).toHaveLength(0);
  });

  it('holiday and today: 성탄절 칸 · today 칸은 하나만', () => {
    const grid = buildMonthGrid('2026-12', [], [{ date: '2026-12-25', name: '성탄절' }], '2026-12-14', 3);
    expect(cell(grid, '2026-12-25')!.holiday).toBe('성탄절');
    expect(cell(grid, '2026-12-24')!.holiday).toBeUndefined();
    const todays = grid.flat().filter((d) => d.today);
    expect(todays.map((d) => d.date)).toEqual(['2026-12-14']);
  });

  it('하나만 넘치면 「+1」 대신 그 일정을 보인다 — 둘 이상 넘칠 때만 줄인다', () => {
    const at = (n: number) => cell(buildMonthGrid('2026-12', Array.from({ length: n }, (_, i) => ev(`e${i}`, '2026-12-19')), [], '2026-12-14', 3), '2026-12-19')!;
    expect([at(3).events.length, at(3).more]).toEqual([3, 0]);
    expect([at(4).events.length, at(4).more]).toEqual([4, 0]);
    expect([at(5).events.length, at(5).more]).toEqual([3, 2]);
  });

  it('칸 안은 종일 먼저, 그다음 시각 순', () => {
    const events = [ev('late', '2026-12-16', '2026-12-16', '15:00'), ev('allday', '2026-12-16'), ev('early', '2026-12-16', '2026-12-16', '09:30')];
    const day = cell(buildMonthGrid('2026-12', events, [], '2026-12-14', 5), '2026-12-16')!;
    expect(day.events.map((e) => e.uid)).toEqual(['allday', 'early', 'late']);
    expect(day.more).toBe(0);
  });
});

describe('upcoming', () => {
  it('오늘부터 7일(12-14~12-20) 사이 일정만, 날짜 · 시각 순', () => {
    const events = [
      ev('before', '2026-12-13'),
      ev('d20', '2026-12-20'),
      ev('d16pm', '2026-12-16', '2026-12-16', '14:00'),
      ev('d16am', '2026-12-16', '2026-12-16', '09:00', 'personal'),
      ev('d14', '2026-12-14'),
      ev('after', '2026-12-21'),
      // 어제 시작해 오늘까지 이어지는 일정은 오늘 일정으로 본다
      ev('span', '2026-12-12', '2026-12-15'),
    ];
    expect(upcoming(events, '2026-12-14', 7).map((e) => e.uid)).toEqual(['span', 'd14', 'd16am', 'd16pm', 'd20']);
  });
});

describe('일요일 시작(구글 캘린더와 같게)', () => {
  it('monthRange sun: 2026-12 는 11/29(일) ~ 1/2(토)', () => {
    expect(monthRange('2026-12', 'sun')).toEqual({ from: '2026-11-29', to: '2027-01-02' });
    // 2026-11-01 은 일요일 — 앞 달 칸이 없다
    expect(monthRange('2026-11', 'sun').from).toBe('2026-11-01');
  });
  it('buildMonthGrid sun: 줄마다 일요일로 시작', () => {
    const grid = buildMonthGrid('2026-12', [], [], '2026-12-14', 3, 'sun');
    expect(grid[0][0].date).toBe('2026-11-29');
    expect(grid.every((w) => new Date(`${w[0].date}T00:00:00Z`).getUTCDay() === 0)).toBe(true);
  });
});
