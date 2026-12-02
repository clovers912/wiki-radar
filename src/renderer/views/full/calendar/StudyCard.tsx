// 스터디 브리핑 카드(포크 — 설계 §5.7): 최근 브리핑 5개를 6초마다 넘긴다. 누르면 그 HTML 을 기본 브라우저로.
import { useEffect, useState, type ReactElement } from 'react';
import type { StudyView } from '../../../../shared/study';
import { useDashboardPiece } from '../../../hooks/useDashboardPiece';
import { getRadar } from '../../../api';
import { errorText } from '../../../lib/snapshot';
import { cls } from '../../../lib/cls';
import { weekOf } from '../../../../shared/weekly';

const ROTATE_MS = 6_000;

function md(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
}

export function StudyCard(): ReactElement {
  const study = useDashboardPiece<StudyView>('study', (api) => api.getStudy?.());
  const [idx, setIdx] = useState(0);
  const [hover, setHover] = useState(false);
  const items = study.value?.items ?? [];
  useEffect(() => {
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (hover || items.length < 2 || reduce) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % items.length), ROTATE_MS);
    return () => clearInterval(t);
  }, [hover, items.length]);
  const cur = items.length > 0 ? items[idx % items.length] : null;

  return (
    <section className="dash-card study" data-testid="study-card" aria-labelledby="study-title" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <h2 id="study-title" className="dash-h">
        스터디 브리핑
      </h2>
      {cur ? (
        <button
          type="button"
          className="study-body"
          data-testid="study-open"
          data-file={cur.file}
          onClick={() => getRadar()?.openStudy?.(cur.file).catch((err: unknown) => study.setError(errorText(err)))}
        >
          <span className="wk">
            {/* 「W49」 대신 주간 할 일과 같은 「12월 1주차」(그 주 목요일의 달 기준) — 소유자 요청 2026-12-02 */}
            {weekOf(cur.monday).label} · {md(weekOf(cur.monday).monday)}~{md(weekOf(cur.monday).sunday)}
          </span>
          <span className="tt">{cur.title}</span>
          {cur.todo.length > 0 && (
            <ul>
              {cur.todo.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </button>
      ) : (
        <p className="dash-empty">{study.value?.problem ?? '브리핑이 아직 없습니다.'}</p>
      )}
      {study.error && <p className="dash-problem">{study.error}</p>}
      {items.length > 1 && (
        <div className="study-dots" role="group" aria-label="브리핑 고르기">
          {items.map((it, i) => (
            <button
              key={it.file}
              type="button"
              className={cls('dot-btn', i === idx % items.length && 'on')}
              aria-label={`${weekOf(it.monday).label} 브리핑`}
              aria-pressed={i === idx % items.length}
              onClick={() => setIdx(i)}
            >
              <i />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
