// 대시보드 조각 구독 훅(포크): load 로 읽고, main 이 그 조각(kind)이 바뀌었다고 알리면 다시 읽는다.
// 옛 preload(메서드 없음)면 아무것도 하지 않는다(value null). 바꾸는 호출의 결과는 set 으로 바로 넣는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardEventKind } from '../../shared/dashboardIpc';
import type { RadarAPI } from '../../shared/types';
import { CALENDAR_ENABLED } from '../../shared/fork';
import { getRadar } from '../api';
import { errorText } from '../lib/snapshot';

export interface PieceHook<T> {
  value: T | null;
  error: string | null;
  set: (v: T) => void;
  setError: (e: string | null) => void;
  reload: () => void;
  /** 바꾸는 호출: 결과를 value 로, 실패는 error 로. 결과가 없으면(옛 preload) 아무것도 */
  run: (call: (api: RadarAPI) => Promise<T> | undefined) => Promise<void>;
}

export function useDashboardPiece<T>(kind: DashboardEventKind, load: (api: RadarAPI) => Promise<T> | undefined, deps: readonly unknown[] = []): PieceHook<T> {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  // deps 세대 — run 이 시작할 때와 끝날 때가 다르면(다른 주를 고름) 옛 결과를 버린다
  const gen = useRef(0);
  const depsKey = JSON.stringify(deps);
  const lastKey = useRef(depsKey);
  if (lastKey.current !== depsKey) {
    lastKey.current = depsKey;
    gen.current++;
  }

  useEffect(() => {
    if (!CALENDAR_ENABLED) return;
    const api = getRadar();
    if (!api) return;
    let alive = true;
    const read = (): void => {
      const id = ++seq.current;
      const p = loadRef.current(api);
      if (!p) return;
      p.then(
        (v) => {
          if (alive && id === seq.current) {
            setValue(v);
            setError(null);
          }
        },
        (err: unknown) => {
          if (alive && id === seq.current) setError(errorText(err));
        },
      );
    };
    read();
    let off: (() => void) | undefined;
    try {
      off = api.onDashboardEvent?.((k) => {
        if (k === kind) read();
      });
    } catch {
      // 구독하지 못해도 첫 결과는 보인다
    }
    return () => {
      alive = false;
      if (typeof off === 'function') off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, tick, ...deps]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const set = useCallback((v: T) => {
    seq.current++;
    setValue(v);
    setError(null);
  }, []);
  const run = useCallback(async (call: (api: RadarAPI) => Promise<T> | undefined) => {
    const api = getRadar();
    const p = api ? call(api) : undefined;
    if (!p) return;
    const started = gen.current;
    try {
      const v = await p;
      if (started !== gen.current) {
        // 그사이 다른 주로 옮겼다 — 지금 주를 다시 읽는다
        setTick((n) => n + 1);
        return;
      }
      seq.current++;
      setValue(v);
      setError(null);
    } catch (err) {
      if (started === gen.current) setError(errorText(err));
    }
  }, []);
  return { value, error, set, setError, reload, run };
}
