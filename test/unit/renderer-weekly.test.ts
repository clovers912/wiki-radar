import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../../src/shared/calendar';
import { filterShown, orderWeekly } from '../../src/renderer/lib/weekly';

const item = (line: number, text: string, done: boolean, carriedTo?: string) => ({ line, text, done, ...(carriedTo ? { carriedTo } : {}) });
const ev = (kind: 'work' | 'personal', start: string): CalEvent => ({ id: `${kind}:${start}`, uid: start, kind, title: 't', start, end: start, recurring: false });

describe('orderWeekly', () => {
  it('미완료 먼저, 묶음 안은 파일 순서', () => {
    const out = orderWeekly([item(5, 'a', true), item(2, 'b', false), item(9, 'c', false), item(3, 'd', true)]);
    expect(out.map((x) => x.text)).toEqual(['b', 'c', 'd', 'a']);
  });
  it('원본을 바꾸지 않는다', () => {
    const src = [item(5, 'a', true), item(2, 'b', false)];
    orderWeekly(src);
    expect(src[0].text).toBe('a');
  });
});

describe('filterShown', () => {
  const all = [ev('work', '2026-12-01'), ev('personal', '2026-12-02')];
  it('끈 kind 를 뺀다', () => {
    expect(filterShown(all, { work: false, personal: true }).map((e) => e.kind)).toEqual(['personal']);
    expect(filterShown(all, { work: true, personal: true })).toHaveLength(2);
    expect(filterShown(all, { work: false, personal: false })).toEqual([]);
  });
});
