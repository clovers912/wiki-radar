// 대시보드 설정 구독 훅(포크): getDashboard 로 읽고, main 이 'dashboard' 조각이 바뀌었다고 알리면 다시 읽는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CALENDAR_ENABLED } from '../../shared/fork';
import type { DashboardSettings } from '../../shared/dashboard';
import { getRadar } from '../api';
import { errorText } from '../lib/snapshot';

export interface DashboardHook {
  settings: DashboardSettings | null;
  error: string | null;
  reload: () => void;
  /** 설정을 바꾸는 호출이 돌려준 값으로 바로 바꾼다 */
  apply: (next: DashboardSettings) => void;
}

export function useDashboard(): DashboardHook {
  const [settings, setSettings] = useState<DashboardSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const apply = useCallback((next: DashboardSettings) => {
    seq.current += 1; // 이미 떠 있는 읽기가 늦게 와 덮지 않게
    setSettings(next);
    setError(null);
  }, []);

  useEffect(() => {
    if (!CALENDAR_ENABLED) return;
    const api = getRadar();
    if (!api || typeof api.getDashboard !== 'function') return;
    let alive = true;
    const id = ++seq.current;
    api.getDashboard().then(
      (s) => {
        if (!alive || id !== seq.current || !s || typeof s !== 'object') return;
        setSettings(s);
        setError(null);
      },
      (err: unknown) => {
        if (alive && id === seq.current) setError(errorText(err));
      },
    );
    return () => {
      alive = false;
    };
  }, [tick]);

  useEffect(() => {
    if (!CALENDAR_ENABLED) return;
    const api = getRadar();
    if (!api || typeof api.onDashboardEvent !== 'function') return;
    return api.onDashboardEvent((kind) => {
      if (kind === 'dashboard') reload();
    });
  }, [reload]);

  return { settings, error, reload, apply };
}
