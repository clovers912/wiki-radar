import { describe, expect, it } from 'vitest';
import {
  parseWeekly,
  shiftWeek,
  splitCheckLine,
  weekOf,
  weeklyHeader,
  weeklyTextProblem,
} from '../../src/shared/weekly';

describe('weekOf', () => {
  it('수요일 — 목요일이 속한 달로 이름을 정한다', () => {
    expect(weekOf('2026-12-02')).toEqual({
      id: '2026-12-1',
      label: '12월 1주차',
      monday: '2026-11-30',
      sunday: '2026-12-06',
      rel: '_private/mgmt/주간/2026-12-1주.md',
    });
  });
  it('12월 2주차', () => {
    const w = weekOf('2026-12-10');
    expect(w.id).toBe('2026-12-2');
    expect(w.label).toBe('12월 2주차');
  });
  it('해를 걸치는 주 — 2025-12-29~2026-01-04 는 1월 1주차', () => {
    const w = weekOf('2026-01-03');
    expect(w.monday).toBe('2025-12-29');
    expect(w.sunday).toBe('2026-01-04');
    expect(w.label).toBe('1월 1주차');
    expect(w.rel).toBe('_private/mgmt/주간/2026-01-1주.md');
  });
  it('2026-12-28~2027-01-03 은 12월 5주차', () => {
    const w = weekOf('2026-12-31');
    expect(w.label).toBe('12월 5주차');
    expect(w.rel).toBe('_private/mgmt/주간/2026-12-5주.md');
    expect(w.monday).toBe('2026-12-28');
    expect(w.sunday).toBe('2027-01-03');
    expect(weekOf('2027-01-03').id).toBe('2026-12-5');
  });
  it('일요일은 그 주의 끝', () => {
    expect(weekOf('2026-12-06').monday).toBe('2026-11-30');
    expect(weekOf('2026-11-30').monday).toBe('2026-11-30');
  });
  it('잘못된 날짜는 던진다', () => {
    expect(() => weekOf('2026-02-30')).toThrow();
    expect(() => weekOf('abc')).toThrow();
  });
});

describe('shiftWeek', () => {
  it('월요일 ± n주', () => {
    expect(shiftWeek('2026-11-30', -1)).toBe('2026-11-23');
    expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04');
    expect(shiftWeek('2026-12-07', 0)).toBe('2026-12-07');
  });
});

describe('parseWeekly', () => {
  it('체크 줄만 읽고 들여쓴 줄 · 메모는 건너뛴다(CRLF · 대문자 X · 넘김 표시)', () => {
    const t = '# h\r\n\r\n- [ ] 가\r\n- [x] 나\r\n  - [ ] 하위\r\n메모\r\n- [X] 다\r\n- [ ] 라 (→ 12월 3주차)';
    expect(parseWeekly(t)).toEqual([
      { line: 2, text: '가', done: false },
      { line: 3, text: '나', done: true },
      { line: 6, text: '다', done: true },
      { line: 7, text: '라', done: false, carriedTo: '12월 3주차' },
    ]);
  });
  it('BOM 이 붙은 첫 줄이 체크 줄이어도 읽는다', () => {
    expect(parseWeekly('﻿- [ ] 첫 줄\n- [x] 둘')).toEqual([
      { line: 0, text: '첫 줄', done: false },
      { line: 1, text: '둘', done: true },
    ]);
  });
  it('빈 문자열', () => {
    expect(parseWeekly('')).toEqual([]);
  });
});

describe('splitCheckLine', () => {
  it('조각으로 나눈다', () => {
    const p = splitCheckLine('- [x] 일 (→ 1월 1주차)\r');
    expect(p).toMatchObject({ mark: 'x', text: '일', carriedTo: '1월 1주차', cr: '\r', done: true });
    expect(splitCheckLine('  - [ ] 들여씀')).toBeNull();
    expect(splitCheckLine('-[ ] x')).toBeNull();
  });
});

describe('weeklyTextProblem', () => {
  it('통과', () => {
    expect(weeklyTextProblem('  a  ')).toBeNull();
    expect(weeklyTextProblem('가'.repeat(200))).toBeNull();
  });
  it('실패는 한국어 문장', () => {
    for (const bad of ['', '   ', 'a\nb', '\u0007', 'a'.repeat(201), 5, null, undefined]) {
      const p = weeklyTextProblem(bad);
      expect(typeof p).toBe('string');
      expect(p).toMatch(/[가-힣]/);
    }
  });
});

describe('weeklyHeader', () => {
  it('머리 줄', () => {
    expect(weeklyHeader(weekOf('2026-12-07'))).toBe('# 12월 2주차 (2026-12-07 ~ 2026-12-13)');
  });
});
