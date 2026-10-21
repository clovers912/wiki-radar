// 지금 작업 맥락 구독 훅(3단계 명세 §2). 처음 한 번 읽고 이후 main 의 이벤트로 갱신한다. 일치가 없으면 null.
import { useEffect, useRef, useState } from 'react';
import type { ContextDoc, ContextInfo } from '../../shared/types';
import { getRadar } from '../api';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** main 이 보낸 값을 화면이 믿고 쓸 모양으로. 모양이 틀리면 null */
export function normalizeContext(raw: unknown): ContextInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const docs: ContextDoc[] = Array.isArray(r.docs)
    ? r.docs
        .filter((d): d is Record<string, unknown> => !!d && typeof d === 'object' && typeof (d as { path?: unknown }).path === 'string')
        .map((d) => ({ path: str(d.path), title: str(d.title) || str(d.path), kind: (str(d.kind) || 'other') as ContextDoc['kind'], reason: str(d.reason) }))
    : [];
  if (docs.length === 0) return null;
  const info: ContextInfo = {
    app: str(r.app),
    title: str(r.title),
    docs,
    openTaskIds: Array.isArray(r.openTaskIds) ? r.openTaskIds.filter((x): x is string => typeof x === 'string') : [],
  };
  if (typeof r.company === 'string' && r.company) info.company = r.company;
  return info;
}

export function useContextInfo(): ContextInfo | null {
  const [info, setInfo] = useState<ContextInfo | null>(null);
  const pushed = useRef(0);

  useEffect(() => {
    let alive = true;
    const api = getRadar();
    if (!api || typeof api.getContext !== 'function') return;
    let off: (() => void) | undefined;
    if (typeof api.onContext === 'function') {
      try {
        const o = api.onContext((raw) => {
          pushed.current += 1;
          if (alive) setInfo(normalizeContext(raw));
        });
        off = typeof o === 'function' ? o : undefined;
      } catch {
        // 구독하지 못해도 처음 읽은 값은 쓴다
      }
    }
    const at = pushed.current;
    Promise.resolve()
      .then(() => api.getContext())
      .then(
        (raw) => {
          if (alive && pushed.current === at) setInfo(normalizeContext(raw));
        },
        () => undefined,
      );
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  return info;
}
