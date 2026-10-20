// 풀스크린 "변경"(3단계 명세 §3): 읽은 뒤 바뀐 문서와 "왜 바뀌었나"(그 문서를 언급한 최근 log 항목),
// [읽음]·[모두 읽음], 최근 14일 log 기록. 문서를 누르면 미리보기(열면 읽음으로 기록된다).
import { useEffect, useState, type ReactElement } from 'react';
import type { FeedChange, FeedState } from '../../../shared/types';
import { NO_BRIDGE_MESSAGE, getRadar } from '../../api';
import { IconCheck } from '../../components/Icons';
import { EmptyState, ErrorState, LoadingState } from '../../components/StateMessage';
import type { KnowledgeHook } from '../../hooks/useKnowledge';
import { cls } from '../../lib/cls';
import { kindLabel } from '../../lib/knowledge';
import { errorText } from '../../lib/snapshot';

const STATE_LABEL: Record<FeedChange['state'], string> = { new: '새 문서', changed: '바뀜', deleted: '지워짐' };

export interface FeedViewProps {
  knowledge: KnowledgeHook;
  onOpen: (relPath: string) => void;
  notify: (message: string) => void;
}

type LoadState = { status: 'loading' } | { status: 'ready'; feed: FeedState } | { status: 'error'; message: string };

export function FeedView({ knowledge, onOpen, notify }: FeedViewProps): ReactElement {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const { version, accept } = knowledge;

  useEffect(() => {
    let alive = true;
    const api = getRadar();
    if (!api || typeof api.getFeed !== 'function') {
      setState({ status: 'error', message: NO_BRIDGE_MESSAGE });
      return;
    }
    Promise.resolve()
      .then(() => api.getFeed())
      .then(
        (feed) => alive && setState({ status: 'ready', feed }),
        (err: unknown) => alive && setState({ status: 'error', message: errorText(err) }),
      );
    return () => {
      alive = false;
    };
  }, [version, retry]);

  const mark = async (paths: string[] | 'all'): Promise<void> => {
    const api = getRadar();
    if (!api || busy) return;
    setBusy(true);
    try {
      accept(paths === 'all' ? await api.markAllSeen() : await api.markSeen(paths));
    } catch (err) {
      notify(`읽음으로 표시하지 못했습니다: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const feed = state.status === 'ready' ? state.feed : null;
  const changes = feed?.changes ?? [];

  return (
    <main className="kv scroll" aria-labelledby="fv-feed-title" data-testid="feed-view">
      <div className="kv-inner">
        <header className="qv-head">
          <h1 id="fv-feed-title" className="detail-title" tabIndex={-1}>
            변경
            <span className={cls('qv-count', changes.length === 0 && 'is-zero')}>{changes.length}</span>
          </h1>
          <p className="qv-lead">
            마지막으로 읽은 뒤 내용이 바뀐 위키 문서입니다. 문서를 열면 읽음으로 바뀝니다.
            {feed?.firstRun && ' 처음 실행이라 지금 상태를 기준으로 삼았습니다 — 이제부터 바뀌는 문서가 여기에 쌓입니다.'}
          </p>
          {changes.length > 0 && (
            <div className="qv-actions">
              <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => void mark('all')} data-testid="btn-seen-all">
                <IconCheck size={16} />
                <span>모두 읽음</span>
              </button>
            </div>
          )}
        </header>

        {state.status === 'loading' && <LoadingState text="변경을 불러오는 중입니다…" />}
        {state.status === 'error' && <ErrorState message={state.message} onRetry={() => setRetry((n) => n + 1)} />}

        {feed && (
          <section className="qv-section" aria-labelledby="feed-list-title">
            <h2 id="feed-list-title" className="sub-title">
              바뀐 문서
            </h2>
            {changes.length === 0 ? (
              <div className="qv-empty">
                <EmptyState title="새로 바뀐 문서가 없습니다" />
              </div>
            ) : (
              <ul className="queue-list" data-testid="feed-list" data-count={changes.length}>
                {changes.map((c) => (
                  <li key={c.path} className="queue-item feed-item" data-state={c.state}>
                    <div className="queue-item-body">
                      {c.state === 'deleted' ? (
                        <span className="feed-title is-deleted">{c.title}</span>
                      ) : (
                        <button type="button" className="feed-title" onClick={() => onOpen(c.path)}>
                          {c.title}
                        </button>
                      )}
                      <p className="pp-meta">
                        <span className={cls('chip', c.state === 'changed' && 'chip--amber')}>{STATE_LABEL[c.state]}</span>
                        <span className="chip">{kindLabel(c.kind)}</span>
                        <span className="pp-path">{c.path}</span>
                      </p>
                      {c.log && (
                        <p className="feed-why">
                          <span className="feed-why-head">
                            {c.log.date} {c.log.kind && `${c.log.kind} · `}
                            {c.log.title}
                          </span>
                          <span className="feed-why-text">{c.log.excerpt}</span>
                        </p>
                      )}
                    </div>
                    <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => void mark([c.path])}>
                      읽음
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {feed && (
          <section className="qv-section" aria-labelledby="feed-log-title">
            <h2 id="feed-log-title" className="sub-title">
              최근 기록(14일)
            </h2>
            {feed.recentLog.length === 0 ? (
              <div className="qv-empty">
                <EmptyState title="최근 14일의 log.md 기록이 없습니다" />
              </div>
            ) : (
              <ul className="queue-list" data-testid="feed-log">
                {feed.recentLog.map((l, i) => (
                  <li key={`${l.date}-${i}`} className="queue-item feed-item">
                    <div className="queue-item-body">
                      <span className="feed-why-head">
                        {l.date} {l.kind && `${l.kind} · `}
                        {l.title}
                      </span>
                      {l.excerpt && <span className="feed-why-text">{l.excerpt}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
