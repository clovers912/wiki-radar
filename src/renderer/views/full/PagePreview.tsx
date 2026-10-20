// 문서 미리보기(3단계 명세 §5). main 의 getPage 로 받은 본문을 markdown-it(html:false)으로 그린다.
// 위키링크를 누르면 그 문서로 옮겨 가고, 외부 링크·이미지는 열거나 불러오지 않는다.
import { useEffect, useMemo, useState, type MouseEvent, type ReactElement } from 'react';
import type { PageView } from '../../../shared/types';
import { NO_BRIDGE_MESSAGE, getRadar } from '../../api';
import { IconArrowLeft, IconExternal } from '../../components/Icons';
import { EmptyState, ErrorState, LoadingState } from '../../components/StateMessage';
import { kindLabel } from '../../lib/knowledge';
import { renderPageHtml } from '../../lib/markdown';
import { errorText } from '../../lib/snapshot';

export interface PagePreviewProps {
  relPath: string;
  /** 본문의 위키링크를 눌렀을 때 */
  onOpenPage: (relPath: string) => void;
  onOpenFile: (relPath: string) => void;
  /** 있으면 [뒤로] 단추를 보인다 */
  onBack?: () => void;
  /** 다시 읽기 신호(재색인 때 늘어난다) */
  version?: number;
  /** 머리를 줄인 모양(맥락 화면 안) */
  compact?: boolean;
  /** 열면 읽음으로 기록하는가(기본 참). 사람이 고르지 않고 저절로 띄운 미리보기(맥락 화면)는 거짓 */
  markSeen?: boolean;
}

type LoadState = { status: 'loading' } | { status: 'ready'; page: PageView | null } | { status: 'error'; message: string };

export function PagePreview({
  relPath,
  onOpenPage,
  onOpenFile,
  onBack,
  version = 0,
  compact,
  markSeen = true,
}: PagePreviewProps): ReactElement {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    const api = getRadar();
    if (!api || typeof api.getPage !== 'function') {
      setState({ status: 'error', message: NO_BRIDGE_MESSAGE });
      return;
    }
    setState((prev) => (prev.status === 'ready' && prev.page?.path === relPath ? prev : { status: 'loading' }));
    Promise.resolve()
      .then(() => api.getPage(relPath, { markSeen }))
      .then(
        (page) => alive && setState({ status: 'ready', page }),
        (err: unknown) => alive && setState({ status: 'error', message: errorText(err) }),
      );
    return () => {
      alive = false;
    };
  }, [relPath, version, retry, markSeen]);

  const page = state.status === 'ready' ? state.page : null;
  const html = useMemo(() => (page ? renderPageHtml(page.body, page.links) : ''), [page]);

  /** 본문 클릭 위임: 위키링크만 따라간다. 그 밖의 링크는 없지만 혹시 있어도 열지 않는다 */
  const onBodyClick = (e: MouseEvent<HTMLDivElement>): void => {
    const target = e.target instanceof Element ? e.target.closest('a') : null;
    if (!target) return;
    e.preventDefault();
    const path = target.getAttribute('data-path');
    if (target.classList.contains('wikilink') && path) onOpenPage(path);
  };

  return (
    <article className={compact ? 'page-preview is-compact' : 'page-preview'} data-testid="page-preview" data-path={relPath}>
      <header className="pp-head">
        {onBack && (
          <button type="button" className="btn btn--secondary pp-back" onClick={onBack} data-testid="btn-preview-back">
            <IconArrowLeft size={16} />
            <span>뒤로</span>
          </button>
        )}
        {page && (
          <>
            <h1 className={compact ? 'pp-title sub-title' : 'pp-title detail-title'} tabIndex={-1}>
              {page.title}
            </h1>
            <p className="pp-meta">
              <span className="chip">{kindLabel(page.kind)}</span>
              {page.fm.updated && <span>갱신 {page.fm.updated}</span>}
              <span className="pp-path">{page.path}</span>
            </p>
            <div className="pp-actions">
              <button type="button" className="btn btn--secondary" onClick={() => onOpenFile(page.path)}>
                <IconExternal size={16} />
                <span>Obsidian에서 열기</span>
              </button>
            </div>
          </>
        )}
      </header>
      {state.status === 'loading' && <LoadingState text="문서를 불러오는 중입니다…" />}
      {state.status === 'error' && <ErrorState message={state.message} onRetry={() => setRetry((n) => n + 1)} />}
      {state.status === 'ready' && !page && (
        <EmptyState title="문서를 찾지 못했습니다">
          색인에 없는 문서입니다({relPath}). 이름이 바뀌었거나 지워졌을 수 있습니다.
        </EmptyState>
      )}
      {page && (
        // markdown-it(html:false)이 만든 HTML 이다 — 문서 안의 HTML 은 글자로 바뀌어 들어온다
        <div className="pp-body md" onClick={onBodyClick} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </article>
  );
}
