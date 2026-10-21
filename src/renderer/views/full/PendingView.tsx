// 풀스크린 "판단"(3단계 명세 §4): 왼쪽 목록(열림·결정함·무시·보관), 오른쪽 상세(log 항목 제목·원문·앞뒤 문맥)와
// 결정 입력. [결정 저장] → 결정을 기록하고 반영 대기열에 넣는다(넣지 못하면 결정도 저장하지 않는다). [무시].
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import type { PendingItem, PendingStatus } from '../../../shared/types';
import { NO_BRIDGE_MESSAGE, getRadar } from '../../api';
import { EmptyState, ErrorState, LoadingState } from '../../components/StateMessage';
import type { KnowledgeHook } from '../../hooks/useKnowledge';
import { cls } from '../../lib/cls';
import type { SaveNotice as SaveNoticeData } from '../../lib/result';
import { errorText } from '../../lib/snapshot';
import { SaveNotice } from './SaveNotice';

const FILTERS: { status: PendingStatus; label: string }[] = [
  { status: 'open', label: '열림' },
  { status: 'decided', label: '결정함' },
  { status: 'ignored', label: '무시' },
  { status: 'archived', label: '보관' },
];

const MAX_DECISION_LENGTH = 8000;

export interface PendingViewProps {
  knowledge: KnowledgeHook;
}

type LoadState = { status: 'loading' } | { status: 'ready'; items: PendingItem[] } | { status: 'error'; message: string };

export function PendingView({ knowledge }: PendingViewProps): ReactElement {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<PendingStatus>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SaveNoticeData | null>(null);
  const { version } = knowledge;

  useEffect(() => {
    let alive = true;
    const api = getRadar();
    if (!api || typeof api.getPending !== 'function') {
      setState({ status: 'error', message: NO_BRIDGE_MESSAGE });
      return;
    }
    Promise.resolve()
      .then(() => api.getPending())
      .then(
        (items) => alive && setState({ status: 'ready', items: Array.isArray(items) ? items : [] }),
        (err: unknown) => alive && setState({ status: 'error', message: errorText(err) }),
      );
    return () => {
      alive = false;
    };
  }, [version, retry]);

  const items = state.status === 'ready' ? state.items : [];
  const shown = useMemo(() => items.filter((p) => p.status === filter), [items, filter]);
  const counts = useMemo(() => {
    const c: Record<PendingStatus, number> = { open: 0, decided: 0, ignored: 0, archived: 0 };
    for (const p of items) c[p.status]++;
    return c;
  }, [items]);
  const selected = shown.find((p) => p.id === selectedId) ?? shown[0] ?? null;
  const draft = selected ? (drafts.get(selected.id) ?? '') : '';
  const closeNotice = useCallback(() => setNotice(null), []);

  const act = async (kind: 'decide' | 'ignore', item: PendingItem): Promise<void> => {
    const api = getRadar();
    if (!api || busy) return;
    setBusy(true);
    try {
      const next =
        kind === 'decide' ? await api.decidePending(item.id, draft) : await api.ignorePending(item.id);
      setState({ status: 'ready', items: Array.isArray(next) ? next : [] });
      setDrafts((prev) => {
        const m = new Map(prev);
        m.delete(item.id);
        return m;
      });
      setNotice({
        id: Date.now(),
        tone: 'ok',
        title: kind === 'decide' ? '결정을 저장하고 반영 대기에 넣었습니다' : '무시로 표시했습니다',
        lines: [],
      });
      knowledge.refresh();
    } catch (err) {
      setNotice({ id: Date.now(), tone: 'error', title: '저장하지 못했습니다', lines: [{ text: errorText(err), warn: true }] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="pv" aria-labelledby="pv-title" data-testid="pending-view">
      <section className="fv-list" aria-label="판단 목록">
        <div className="fv-list-head">
          <h1 id="pv-title" className="fv-list-title">
            판단 대기
          </h1>
          <div className="pv-filters" role="group" aria-label="상태로 거르기">
            {FILTERS.map((f) => (
              <button
                key={f.status}
                type="button"
                className={cls('pv-filter', filter === f.status && 'is-on')}
                aria-pressed={filter === f.status}
                data-testid={`pending-filter-${f.status}`}
                onClick={() => setFilter(f.status)}
              >
                {f.label} {counts[f.status]}
              </button>
            ))}
          </div>
        </div>
        <div className="fv-list-body scroll">
          {state.status === 'loading' && <LoadingState text="판단 항목을 불러오는 중입니다…" />}
          {state.status === 'error' && <ErrorState message={state.message} onRetry={() => setRetry((n) => n + 1)} />}
          {state.status === 'ready' && shown.length === 0 && <EmptyState title="이 상태의 판단 항목이 없습니다" />}
          {shown.length > 0 && (
            <ul className="pv-list" data-testid="pending-list" data-count={shown.length}>
              {shown.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={cls('pv-row', selected?.id === p.id && 'is-selected')}
                    aria-current={selected?.id === p.id ? 'true' : undefined}
                    onClick={() => setSelectedId(p.id)}
                  >
                    <span className="pv-row-text">{p.text.split('\n')[0].replace(/^\s*([-*+]|\d+\.)\s+/, '')}</span>
                    <span className="pv-row-meta">
                      {p.date} · {p.logTitle}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="fv-detail scroll pv-detail" aria-label="판단 상세">
        {selected ? (
          <div className="fv-detail-body" data-testid="pending-detail" data-id={selected.id}>
            <p className="pv-log-head">
              {selected.date} {selected.logKind && `${selected.logKind} · `}
              {selected.logTitle}
            </p>
            <pre className="pv-block pv-text">{selected.text}</pre>
            {selected.context.length > 0 && (
              <>
                <h2 className="sub-title">앞뒤 문맥</h2>
                <pre className="pv-block pv-context">{selected.context.join('\n')}</pre>
              </>
            )}
            {selected.status === 'decided' && selected.decision && (
              <>
                <h2 className="sub-title">결정</h2>
                <p className="pv-decision">{selected.decision}</p>
              </>
            )}
            {(selected.status === 'open' || selected.status === 'archived') && (
              <form
                className="pv-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim()) void act('decide', selected);
                }}
              >
                <label className="sub-title" htmlFor="pv-decision">
                  결정
                </label>
                <textarea
                  id="pv-decision"
                  className="pv-input"
                  data-testid="pending-decision"
                  rows={4}
                  maxLength={MAX_DECISION_LENGTH}
                  placeholder="결정한 내용(반영 대기에 들어가 다음 위키 반영 때 log.md·관련 문서에 녹습니다)"
                  value={draft}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDrafts((prev) => new Map(prev).set(selected.id, v));
                  }}
                />
                <div className="pv-actions">
                  <button type="submit" className="btn btn--primary" data-testid="btn-decide" disabled={busy || !draft.trim()}>
                    결정 저장
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    data-testid="btn-ignore"
                    disabled={busy}
                    onClick={() => void act('ignore', selected)}
                  >
                    무시
                  </button>
                </div>
              </form>
            )}
            {notice && <SaveNotice notice={notice} onClose={closeNotice} />}
          </div>
        ) : (
          <div className="fv-detail-body">{notice && <SaveNotice notice={notice} onClose={closeNotice} />}</div>
        )}
      </section>
    </main>
  );
}
