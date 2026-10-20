// 활성 창 감시(3단계 명세 §2) — 2초마다 읽고 같은 (창, 제목)이 3초 이어지면 알린다. 자기 창은 무시한다.
// 가짜 창 읽기와 가짜 타이머로 시험한다(실제 창을 읽지 않는다).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WindowSample } from '../../src/main/activeWindow';
import { startContextWatcher } from '../../src/main/contextWatcher';

const SELF = 1000;
const A: WindowSample = { hwnd: '1', pid: 2000, exe: 'EXCEL.EXE', title: 'A - Excel' };
const B: WindowSample = { hwnd: '2', pid: 3000, exe: 'chrome.exe', title: 'B - Google Chrome' };
const SELF_WIN: WindowSample = { hwnd: '9', pid: SELF, exe: 'electron.exe', title: 'wiki-radar' };

let current: WindowSample | null | 'throw' = null;
const read = () => {
  if (current === 'throw') throw new Error('읽기 실패');
  return current;
};

beforeEach(() => {
  vi.useFakeTimers();
  current = null;
});

afterEach(() => {
  vi.useRealTimers();
});

function start(onStable: (s: WindowSample) => void) {
  return startContextWatcher({ read, selfPid: SELF, onStable, intervalMs: 2000, stableMs: 3000, now: () => Date.now() });
}

describe('startContextWatcher', () => {
  it('같은 창이 3초 이어지면 한 번 알리고, 계속 이어져도 다시 안 알린다', () => {
    const seen: WindowSample[] = [];
    current = A;
    const w = start((s) => seen.push(s));
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual([A]);
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([A]);
    w.stop();
  });

  it('3초가 되기 전에 바뀐 창은 알리지 않는다', () => {
    const seen: WindowSample[] = [];
    current = A;
    const w = start((s) => seen.push(s));
    vi.advanceTimersByTime(2000);
    current = B;
    vi.advanceTimersByTime(8000);
    expect(seen).toEqual([B]);
    w.stop();
  });

  it('제목만 바뀌어도 다른 창으로 본다', () => {
    const seen: WindowSample[] = [];
    current = A;
    const w = start((s) => seen.push(s));
    vi.advanceTimersByTime(4000);
    current = { ...A, title: 'A2 - Excel' };
    // 2초 폴링이라 새 창은 처음 본 뒤 4초째 폴링에서 3초를 넘긴다
    vi.advanceTimersByTime(6000);
    expect(seen.map((s) => s.title)).toEqual(['A - Excel', 'A2 - Excel']);
    w.stop();
  });

  it('우리 창으로 초점이 와도 알리지 않고, 다시 돌아가도 같은 맥락이면 안 알린다', () => {
    const seen: WindowSample[] = [];
    current = A;
    const w = start((s) => seen.push(s));
    vi.advanceTimersByTime(4000);
    current = SELF_WIN;
    vi.advanceTimersByTime(10_000);
    current = A;
    vi.advanceTimersByTime(10_000);
    expect(seen).toEqual([A]);
    w.stop();
  });

  it('읽기가 null 이거나 예외면 넘어가고 다음 폴링을 계속한다', () => {
    const seen: WindowSample[] = [];
    current = 'throw';
    const w = start((s) => seen.push(s));
    vi.advanceTimersByTime(4000);
    current = null;
    vi.advanceTimersByTime(4000);
    current = B;
    vi.advanceTimersByTime(6000);
    expect(seen).toEqual([B]);
    w.stop();
  });

  it('알림 콜백이 예외를 던져도 감시는 계속된다', () => {
    let calls = 0;
    current = A;
    const w = start(() => {
      calls++;
      throw new Error('콜백 실패');
    });
    vi.advanceTimersByTime(4000);
    current = B;
    vi.advanceTimersByTime(6000);
    expect(calls).toBe(2);
    w.stop();
  });

  it('stop() 뒤에는 읽지 않는다', () => {
    let reads = 0;
    const w = startContextWatcher({
      read: () => {
        reads++;
        return A;
      },
      selfPid: SELF,
      onStable: () => undefined,
      intervalMs: 2000,
      stableMs: 3000,
    });
    vi.advanceTimersByTime(4000);
    const before = reads;
    w.stop();
    vi.advanceTimersByTime(20_000);
    expect(reads).toBe(before);
  });
});
