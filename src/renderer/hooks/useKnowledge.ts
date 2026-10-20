// 지식 요약(문서 수·변경·판단·맥락 켜짐) 구독 훅(3단계). useQueue 와 같은 모양 — 처음 한 번 읽고 이후 main 의 이벤트로 갱신한다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KnowledgeSummary, RadarAPI } from '../../shared/types';
import { getRadar } from '../api';

type KnowledgeApi = Pick<RadarAPI, 'getKnowledge' | 'onKnowledge'>;

function knowledgeApi(): KnowledgeApi | null {
  const api = getRadar();
  return api && typeof api.getKnowledge === 'function' ? api : null;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** main 이 보낸 값을 화면이 믿고 쓸 모양으로(숫자가 아니면 0) */
export function normalizeKnowledge(raw: unknown): KnowledgeSummary {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    pageCount: count(r.pageCount),
    changes: count(r.changes),
    pending: count(r.pending),
    contextEnabled: r.contextEnabled === true,
    warnings: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === 'string') : [],
  };
}

export interface KnowledgeHook {
  supported: boolean;
  summary: KnowledgeSummary | null;
  /** 새 요약을 받을 때마다 늘어난다 — 화면이 목록(변경·판단)을 다시 읽는 신호 */
  version: number;
  refresh: () => void;
  /** 직접 받은 요약(markSeen 등의 응답)을 반영한다 */
  accept: (raw: unknown) => void;
}

export function useKnowledge(): KnowledgeHook {
  const [summary, setSummary] = useState<KnowledgeSummary | null>(null);
  const [version, setVersion] = useState(0);
  const supported = knowledgeApi() !== null;
  const pushed = useRef(0);
  const alive = useRef(true);

  const accept = useCallback((raw: unknown) => {
    if (!alive.current) return;
    setSummary(normalizeKnowledge(raw));
    setVersion((v) => v + 1);
  }, []);

  const refresh = useCallback(() => {
    const api = knowledgeApi();
    if (!api) return;
    const at = pushed.current;
    Promise.resolve()
      .then(() => api.getKnowledge())
      .then(
        (raw) => {
          if (pushed.current === at) accept(raw);
        },
        () => undefined, // 요약을 못 읽어도 화면의 다른 부분은 동작한다(숫자만 비어 보인다)
      );
  }, [accept]);

  useEffect(() => {
    alive.current = true;
    const api = knowledgeApi();
    let off: (() => void) | undefined;
    if (api && typeof api.onKnowledge === 'function') {
      try {
        const o = api.onKnowledge((raw) => {
          pushed.current += 1;
          accept(raw);
        });
        off = typeof o === 'function' ? o : undefined;
      } catch {
        // 구독하지 못해도 처음 읽은 값은 쓴다
      }
    }
    refresh();
    return () => {
      alive.current = false;
      off?.();
    };
  }, [accept, refresh]);

  const acceptPushed = useCallback(
    (raw: unknown) => {
      pushed.current += 1;
      accept(raw);
    },
    [accept],
  );

  return { supported, summary, version, refresh, accept: acceptPushed };
}
