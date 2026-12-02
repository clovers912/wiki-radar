// 「업무딸깍」 화면(포크 — 계획 Task 7): 등록한 툴 카드(이름 · 폴더\파일 · [실행]) 격자.
// 실행 실패는 그 카드 아래 한 줄. 툴이 없으면 설정 › 대시보드로 안내한다.
import { useState, type ReactElement } from 'react';
import { getRadar } from '../../api';
import { IconClick, IconPlay } from '../../components/Icons';
import { useDashboard } from '../../hooks/useDashboard';
import { toolPathLabel } from '../../lib/dashboardSettings';
import { errorText } from '../../lib/snapshot';

export interface ToolsPageProps {
  /** 설정 › 대시보드 칸을 연다 */
  onOpenSettings: () => void;
}

const TINTS = ['sky', 'butter', 'peach', 'lav', 'mint', 'rose'] as const;

export function ToolsPage({ onOpenSettings }: ToolsPageProps): ReactElement {
  const { settings, error } = useDashboard();
  const [running, setRunning] = useState<string | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});

  const run = async (id: string): Promise<void> => {
    const api = getRadar();
    if (!api || typeof api.runTool !== 'function') return;
    setRunning(id);
    setFailed((f) => {
      const rest = { ...f };
      delete rest[id];
      return rest;
    });
    try {
      await api.runTool(id);
    } catch (err) {
      setFailed((f) => ({ ...f, [id]: errorText(err) }));
    } finally {
      setRunning(null);
    }
  };

  const tools = settings?.tools ?? [];
  return (
    <main className="qv scroll tools-page" aria-labelledby="tools-title" data-testid="tools-page">
      <div className="qv-inner">
        <header className="qv-head">
          <h1 id="tools-title" className="detail-title" tabIndex={-1}>
            업무딸깍
          </h1>
          <p className="qv-lead">등록해 둔 업무 도구를 한 번에 엽니다.</p>
        </header>
        {error && (
          <p className="form-problem" role="alert">
            툴 목록을 읽지 못했습니다. ({error})
          </p>
        )}
        {settings && tools.length === 0 && (
          <div className="tools-empty" data-testid="tools-empty">
            <p>설정 › 대시보드에서 툴을 추가하세요</p>
            <button type="button" className="btn btn--secondary tools-btn" data-testid="tools-open-settings" onClick={onOpenSettings}>
              설정 열기
            </button>
          </div>
        )}
        {tools.length > 0 && (
          <ul className="tools-grid">
            {tools.map((t, i) => (
              <li key={t.id} className="tool-card" data-testid="tool-card" data-id={t.id} data-tint={TINTS[i % TINTS.length]}>
                <div className="tool-card-head">
                  <span className="tool-card-icon" aria-hidden="true">
                    <IconClick size={22} />
                  </span>
                  <b className="tool-card-name">{t.name}</b>
                </div>
                <p className="tool-card-path" title={t.path}>
                  {toolPathLabel(t.path)}
                </p>
                <button type="button" className="btn btn--primary tools-btn" data-testid="tool-run" disabled={running === t.id} onClick={() => void run(t.id)}>
                  <IconPlay size={14} />
                  실행
                </button>
                {failed[t.id] && (
                  <p className="form-problem tool-card-error" role="alert" data-testid="tool-error">
                    {failed[t.id]}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
