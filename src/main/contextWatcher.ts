// 활성 창 감시(3단계 명세 §2): intervalMs 마다 창을 읽고, 같은 (창, 제목)이 stableMs 이상 이어지면 onStable 을 부른다.
// 자기 프로세스 창(사이드바·풀스크린)은 무시한다 — 우리 창을 눌러도 직전 맥락이 그대로 남는다.
// 읽은 창 제목은 메모리에만 둔다(로그에 찍지 않는다).
import type { WindowReader, WindowSample } from './activeWindow';

export interface ContextWatcherOptions {
  read: WindowReader;
  selfPid: number;
  onStable: (s: WindowSample) => void;
  intervalMs?: number;
  stableMs?: number;
  now?: () => number;
}

export const CONTEXT_POLL_MS = 2000;
export const CONTEXT_STABLE_MS = 3000;

export function startContextWatcher(opts: ContextWatcherOptions): { stop(): void } {
  const intervalMs = opts.intervalMs ?? CONTEXT_POLL_MS;
  const stableMs = opts.stableMs ?? CONTEXT_STABLE_MS;
  const now = opts.now ?? Date.now;
  let candidate: { key: string; since: number } | null = null;
  let notified: string | null = null;
  let stopped = false;

  const tick = (): void => {
    if (stopped) return;
    let sample: WindowSample | null;
    try {
      sample = opts.read();
    } catch {
      return; // 이번 폴링만 건너뛴다
    }
    if (!sample || sample.pid === opts.selfPid) return;
    const key = `${sample.hwnd}|${sample.title}`;
    const t = now();
    if (!candidate || candidate.key !== key) {
      candidate = { key, since: t };
      return;
    }
    if (t - candidate.since < stableMs || key === notified) return;
    notified = key;
    try {
      opts.onStable(sample);
    } catch {
      // 받는 쪽 오류로 감시가 멈추지 않게
    }
  };

  tick();
  const timer = setInterval(tick, intervalMs);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
