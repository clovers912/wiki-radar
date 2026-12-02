// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIcs } from '../../src/main/calendar/ics';
import { MAX_OCCURRENCES } from '../../src/shared/calendar';

process.env.TZ = 'Asia/Seoul';

const fx = (n: string): string => readFileSync(resolve(__dirname, '../fixtures/calendar', n), 'utf8');
const work = fx('work.ics');
const r = { from: '2026-11-01', to: '2027-02-28' };
const find = (title: string, range = r) => parseIcs(work, 'work', range).filter((e) => e.title === title);

describe('parseIcs', () => {
  it('monthly recurrence expands in range', () => {
    const ev = find('뉴스레터 배포');
    expect(ev.map((e) => e.start)).toEqual(['2026-11-15', '2027-01-14', '2027-02-15']);
    expect(new Set(ev.map((e) => e.uid)).size).toBe(1);
    expect(ev.every((e) => e.recurring)).toBe(true);
  });

  it('exdate and recurrence-id', () => {
    const starts = find('뉴스레터 배포').map((e) => e.start);
    expect(starts).not.toContain('2026-12-15');
    expect(starts).not.toContain('2027-01-15');
    expect(starts.filter((s) => s === '2027-01-14')).toHaveLength(1);
  });

  it('timed event with TZID', () => {
    const [e] = find('[법정필수] 촬영');
    expect(e.start).toBe('2026-12-16');
    expect(e.time).toBe('14:00');
  });

  it('local date of UTC-timed event', () => {
    const [e] = find('새벽 점검');
    expect(e.start).toBe('2026-12-17');
    expect(e.time).toBe('00:30');
  });

  it('all-day DTEND is exclusive', () => {
    const [e] = find('연말 마감 주간');
    expect(e.start).toBe('2026-12-30');
    expect(e.end).toBe('2027-01-02');
    expect(e.time).toBeUndefined();
  });

  it('non-local TZID converts to local date', () => {
    const [e] = find('뉴욕 회의');
    expect(e.start).toBe('2026-12-17');
    expect(e.time).toBe('01:00');
    const [w] = find('뉴욕 반복');
    expect(w.start).toBe('2026-12-17');
    expect(w.time).toBe('01:00');
    expect(w.recurring).toBe(true);
  });

  it('timed event ending at midnight stays on its last day', () => {
    const [e] = find('자정 끝');
    expect(e.start).toBe('2026-12-18');
    expect(e.end).toBe('2026-12-18');
  });

  it('recurrence-id without master becomes a single event', () => {
    const [e] = find('원본 없는 회차');
    expect(e.start).toBe('2026-12-21');
  });

  it('range clips', () => {
    const ev = find('연말 마감 주간', { from: '2027-01-01', to: '2027-01-31' });
    expect(ev).toHaveLength(1);
  });

  it('not ics', () => {
    expect(() => parseIcs('<html>', 'work', r)).toThrow('달력 형식이 아닙니다');
  });

  it('occurrence cap', () => {
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:daily@test', 'DTSTAMP:20261101T000000Z',
      'DTSTART:20260101T000000Z', 'DTEND:20260101T003000Z', 'RRULE:FREQ=HOURLY', 'SUMMARY:매시간',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const ev = parseIcs(ics, 'work', { from: '2026-01-01', to: '2027-02-04' });
    expect(ev).toHaveLength(MAX_OCCURRENCES);
  });

  it('sorts by start, time, title and tags kind/id', () => {
    const ev = parseIcs(fx('personal.ics'), 'personal', { from: '2026-12-01', to: '2026-12-31' });
    expect(ev).toHaveLength(6);
    expect(ev[0].id).toBe(`personal:${ev[0].uid}:2026-12-19`);
    expect(ev.map((e) => e.title)).toEqual([...ev.map((e) => e.title)].sort());
  });
});
