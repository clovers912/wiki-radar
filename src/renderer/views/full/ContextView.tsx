// 풀스크린 "맥락"(3단계 명세 §2 — 포크): 지금 작업 중인 창과 맞는 문서 3개, 고른 문서 미리보기, 그 업체의 열린 할 일.
// 미리보기는 1.7.1 위키 미리보기(WikiPreview)를 쓴다. 활성 창을 읽을 수 없으면(koffi 를 불러오지 못함) 꺼져 있다고 알린다.
import { useState, type ReactElement } from 'react';
import type { ContextInfo, Task } from '../../../shared/types';
import { EmptyState } from '../../components/StateMessage';
import { cls } from '../../lib/cls';
import { kindLabel } from '../../lib/knowledge';
import { WikiPreview } from './wiki/WikiPreview';

export interface ContextViewProps {
  info: ContextInfo | null;
  /** 요약을 아직 못 받았으면 null */
  enabled: boolean | null;
  tasks: Task[];
  /** 위키 문서 요약 revision — 바뀌면 미리보기가 문서를 다시 확인한다 */
  revision: number;
  onOpenFile: (relPath: string) => void;
  onOpenTeamDoc: (relPath: string) => void;
  onOpenTask: (taskId: string) => void;
  notify: (message: string) => void;
}

export function ContextView({ info, enabled, tasks, revision, onOpenFile, onOpenTeamDoc, onOpenTask, notify }: ContextViewProps): ReactElement {
  const [picked, setPicked] = useState<string | null>(null);
  const docs = info?.docs ?? [];
  const shown = docs.find((d) => d.path === picked) ?? docs[0] ?? null;
  const openTasks = info ? tasks.filter((t) => info.openTaskIds.includes(t.id)) : [];

  return (
    <main className="kv scroll" aria-labelledby="cv-title" data-testid="context-view">
      <div className="kv-inner">
        <header className="qv-head">
          <h1 id="cv-title" className="detail-title">
            맥락
          </h1>
          {info ? (
            <p className="qv-lead">
              <span className="ctx-app ctx-app--full">{info.app}</span> {info.title}
            </p>
          ) : (
            <p className="qv-lead">
              {enabled === false
                ? '활성 창을 읽을 수 없어 꺼져 있습니다.'
                : '지금 작업 중인 창과 맞는 위키 문서가 없습니다. 업체·주제 이름이 든 파일이나 Obsidian 문서를 열면 여기에 나타납니다.'}
            </p>
          )}
        </header>

        {info && (
          <>
            <section className="qv-section" aria-labelledby="cv-docs-title">
              <h2 id="cv-docs-title" className="sub-title">
                관련 문서
              </h2>
              <ul className="cv-docs">
                {docs.map((d) => (
                  <li key={d.path}>
                    <button
                      type="button"
                      className={cls('hit', shown?.path === d.path && 'is-selected')}
                      aria-pressed={shown?.path === d.path}
                      onClick={() => setPicked(d.path)}
                    >
                      <span className="hit-head">
                        <span className="hit-title">{d.title}</span>
                        <span className="chip">{kindLabel(d.kind)}</span>
                      </span>
                      <span className="hit-path">{d.reason}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {info.company && (
              <section className="qv-section" aria-labelledby="cv-tasks-title">
                <h2 id="cv-tasks-title" className="sub-title">
                  {info.company}의 열린 할 일 {openTasks.length}건
                </h2>
                {openTasks.length === 0 ? (
                  <div className="qv-empty">
                    <EmptyState title="열린 할 일이 없습니다" />
                  </div>
                ) : (
                  <ul className="hit-list">
                    {openTasks.map((t) => (
                      <li key={t.id}>
                        <button type="button" className="hit" onClick={() => onOpenTask(t.id)}>
                          <span className="hit-title">{t.title}</span>
                          {t.due && <span className="hit-path">기한 {t.due}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {shown && (
              <section className="qv-section cv-preview" aria-label="문서 미리보기">
                <WikiPreview
                  doc={{ source: 'personal', path: shown.path }}
                  revision={revision}
                  onOpenFile={onOpenFile}
                  onOpenTeamDoc={onOpenTeamDoc}
                  notify={notify}
                />
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
