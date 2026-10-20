// 풀스크린 "검색"(3단계 명세 §5): 메모리 색인에서 제목·본문 부분 일치. 입력 뒤 250ms 쉬면 찾는다.
// 검색어는 FullView 가 들고 있다 — 미리보기에 다녀와도 그대로.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { SearchHit } from '../../../shared/types';
import { NO_BRIDGE_MESSAGE, getRadar } from '../../api';
import { IconSearch } from '../../components/Icons';
import { EmptyState } from '../../components/StateMessage';
import { kindLabel } from '../../lib/knowledge';
import { errorText } from '../../lib/snapshot';

const DEBOUNCE_MS = 250;

export interface SearchViewProps {
  query: string;
  onQuery: (query: string) => void;
  onOpen: (relPath: string) => void;
}

type Result = { query: string; hits: SearchHit[] } | { query: string; error: string } | null;

export function SearchView({ query, onQuery, onOpen }: SearchViewProps): ReactElement {
  const [result, setResult] = useState<Result>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q === '') {
      setResult(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      const api = getRadar();
      if (!api || typeof api.searchPages !== 'function') {
        setResult({ query: q, error: NO_BRIDGE_MESSAGE });
        return;
      }
      Promise.resolve()
        .then(() => api.searchPages(q))
        .then(
          (hits) => alive && setResult({ query: q, hits: Array.isArray(hits) ? hits : [] }),
          (err: unknown) => alive && setResult({ query: q, error: errorText(err) }),
        );
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  return (
    <main className="kv scroll" aria-labelledby="sv-title" data-testid="search-view">
      <div className="kv-inner">
        <header className="qv-head">
          <h1 id="sv-title" className="detail-title">
            검색
          </h1>
          <label className="search-box">
            <IconSearch size={18} />
            <input
              ref={inputRef}
              type="search"
              className="search-input"
              data-testid="search-input"
              placeholder="문서 제목·본문에서 찾기"
              maxLength={200}
              value={query}
              onChange={(e) => onQuery(e.target.value)}
            />
          </label>
        </header>
        {result && 'error' in result && <p className="state-error-text">{result.error}</p>}
        {result && 'hits' in result && result.hits.length === 0 && (
          <EmptyState title="찾은 문서가 없습니다">「{result.query}」이(가) 들어간 문서가 없습니다.</EmptyState>
        )}
        {result && 'hits' in result && result.hits.length > 0 && (
          <ul className="hit-list" data-testid="search-results" data-count={result.hits.length}>
            {result.hits.map((hit) => (
              <li key={hit.path}>
                <button type="button" className="hit" onClick={() => onOpen(hit.path)}>
                  <span className="hit-head">
                    <span className="hit-title">{hit.title}</span>
                    <span className="chip">{kindLabel(hit.kind)}</span>
                  </span>
                  <span className="hit-snippet">{hit.snippet}</span>
                  <span className="hit-path">{hit.path}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
