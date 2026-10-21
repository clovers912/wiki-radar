// 사이드바 "지금 작업" 패널(3단계 명세 §2, 시안 색 #15303A/#2B5E6B/#5CC8DC).
// 앱 이름 · 창 제목(한 줄 말줄임) · 관련 문서 3개(누르면 풀스크린 미리보기) · "이 업체의 열린 할 일 N건".
// 일치가 없으면(맥락 null) 그리지 않는다.
import type { ReactElement } from 'react';
import type { ContextInfo } from '../../shared/types';
import { IconChevronRight, IconTarget } from '../components/Icons';
import { kindLabel } from '../lib/knowledge';

export interface ContextPanelProps {
  info: ContextInfo;
  onOpenDoc: (relPath: string) => void;
  onOpenTask: (taskId: string) => void;
}

export function ContextPanel({ info, onOpenDoc, onOpenTask }: ContextPanelProps): ReactElement {
  const tasks = info.openTaskIds.length;
  return (
    <section className="ctx-panel" data-testid="context-panel" aria-labelledby="ctx-panel-title">
      <h2 id="ctx-panel-title" className="ctx-head">
        <IconTarget size={14} />
        <span>지금 작업</span>
        <span className="ctx-app">{info.app}</span>
      </h2>
      <p className="ctx-title" title={info.title}>
        {info.title}
      </p>
      <ul className="ctx-docs">
        {info.docs.map((d) => (
          <li key={d.path}>
            <button type="button" className="ctx-doc" title={d.reason} onClick={() => onOpenDoc(d.path)}>
              <span className="ctx-doc-title">{d.title}</span>
              <span className="ctx-doc-kind">{kindLabel(d.kind)}</span>
            </button>
          </li>
        ))}
      </ul>
      {info.company && tasks > 0 && (
        <button type="button" className="ctx-tasks" data-testid="context-tasks" onClick={() => onOpenTask(info.openTaskIds[0])}>
          <span>
            이 업체의 열린 할 일 <strong>{tasks}</strong>건
          </span>
          <IconChevronRight size={14} />
        </button>
      )}
    </section>
  );
}
