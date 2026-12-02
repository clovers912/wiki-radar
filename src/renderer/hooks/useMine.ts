// 메일 현황 구독 훅(포크): getMine 으로 읽고, 1분마다·창에 돌아올 때 다시 읽는다. 「확인함」은 dismissMine 이 돌려준 목록으로 바로 바꾼다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MineItem } from '../../shared/calendar';
import { CALENDAR_ENABLED } from '../../shared/fork';
import { getRadar } from '../api';
import { errorText } from '../lib/snapshot';

export interface MineHook {
  items: MineItem[] | null;
  stale: boolean;
  error: string | null;
  dismiss: (key: string) => void;
}

const POLL_MS = 60_000;

export function useMine(): MineHook {
  const [items, setItems] = useState<MineItem[] | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!CALENDAR_ENABLED) return;
    const api = getRadar();
    if (!api || typeof api.getMine !== 'function') return;
    let alive = true;
    const load = (): void => {
      const id = ++seq.current;
      api.getMine().then(
        (list) => {
          if (!alive || id !== seq.current || !Array.isArray(list)) return;
          setItems(list);
          setError(null);
        },
        (err: unknown) => {
          if (alive && id === seq.current) setError(errorText(err));
        },
      );
      api.getMineStale().then(
        (v) => {
          if (alive) setStale(v === true);
        },
        () => undefined,
      );
    };
    load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener('focus', load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, []);

  const dismiss = useCallback((key: string) => {
    const api = getRadar();
    if (!api) return;
    seq.current += 1; // 이미 떠 있는 읽기가 늦게 와 되살리지 않게
    api.dismissMine(key).then(
      (list) => {
        if (Array.isArray(list)) setItems(list);
      },
      (err: unknown) => setError(errorText(err)),
    );
  }, []);

  return { items, stale, error, dismiss };
}
