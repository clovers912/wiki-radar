import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../../src/shared/calendar';
import { weekDensity } from '../../src/renderer/lib/density';

const ev = (kind: 'work' | 'personal', start: string, end = start): CalEvent => ({
  id: `${kind}:${start}:${end}`, uid: `${kind}${start}${end}`, kind, title: 't', start, end, recurring: false,
});
const kit = [
  ev('work', '2026-12-04'), ev('personal', '2026-12-06'), ev('work', '2026-12-10'), ev('work', '2026-12-11'), ev('personal', '2026-12-11'),
  ev('work', '2026-12-18'), ev('personal', '2026-12-19'), ev('work', '2026-12-24'), ev('personal', '2026-12-26'), ev('work', '2026-12-31'),
];

describe('weekDensity', () => {
  it('킷 예시', () => {
    expect(weekDensity('2026-12', kit)).toEqual([
      { monday: '2026-11-30', work: 1, personal: 1 },
      { monday: '2026-12-07', work: 2, personal: 1 },
      { monday: '2026-12-14', work: 1, personal: 1 },
      { monday: '2026-12-21', work: 1, personal: 1 },
      { monday: '2026-12-28', work: 1, personal: 0 },
    ]);
  });
  it('여러 날 일정은 걸친 주마다 1', () => {
    const r = weekDensity('2026-12', [ev('work', '2026-12-20', '2026-12-22')]);
    expect(r.map((w) => w.work)).toEqual([0, 0, 1, 1, 0]);
  });
  it('화면 밖 일정은 안 센다 · 일정 없어도 주 목록은 나온다', () => {
    const r = weekDensity('2026-12', [ev('work', '2027-03-01')]);
    expect(r).toHaveLength(5);
    expect(r.every((w) => w.work === 0 && w.personal === 0)).toBe(true);
  });
  it('end 가 start 보다 앞서도 하루로 본다', () => {
    expect(weekDensity('2026-12', [ev('work', '2026-12-10', '2026-12-01')])[1].work).toBe(1);
  });
});
