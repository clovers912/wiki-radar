// 설정 › 대시보드(포크 — 계획 Task 4·7·8·10): 인사 이름 · 뉴스 키워드 · 스터디 폴더 · 업무딸깍 목록.
// 저장하는 호출은 main 이 돌려준 설정으로 화면을 바로 바꾼다. 삭제는 대화상자 없이 같은 줄에서 [삭제 확인] 을 한 번 더 누른다.
import { useEffect, useState, type ReactElement } from 'react';
import { greetingNameProblem, GREETING_NAME_MAX, NEWS_KEYWORDS_MAX, NEWS_KEYWORD_LEN, TOOL_NAME_MAX, TOOLS_MAX, type DashboardSettings as Settings } from '../../../../shared/dashboard';
import { getRadar } from '../../../api';
import { IconCheck, IconChevronDown, IconClose, IconFolder } from '../../../components/Icons';
import { useDashboard } from '../../../hooks/useDashboard';
import { addKeyword, removeKeyword, toolPathLabel } from '../../../lib/dashboardSettings';
import { errorText } from '../../../lib/snapshot';

export interface DashboardSettingsProps {
  notify: (message: string) => void;
  panelId: string;
  tabId: string;
  onDirty: (dirty: boolean) => void;
}

export function DashboardSettings({ notify, panelId, tabId, onDirty }: DashboardSettingsProps): ReactElement {
  const { settings, error, apply } = useDashboard();
  const [name, setName] = useState<string | null>(null); // null = 저장된 값 그대로
  const [kw, setKw] = useState('');
  const [toolNames, setToolNames] = useState<Record<string, string>>({});
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ where: string; text: string } | null>(null);

  // 목록에서 사라진 툴의 이름 초안은 버린다(지운 뒤 「저장 안 함」이 남지 않게)
  const liveIds = settings?.tools.map((t) => t.id).join('|') ?? '';
  useEffect(() => {
    const ids = new Set(liveIds.split('|'));
    setToolNames((m) => {
      const keep = Object.fromEntries(Object.entries(m).filter(([id]) => ids.has(id)));
      return Object.keys(keep).length === Object.keys(m).length ? m : keep;
    });
  }, [liveIds]);
  const dirty = (name !== null && name !== settings?.greetingName) || kw.trim() !== '' || Object.keys(toolNames).length > 0;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  /** 설정을 바꾸는 호출 하나를 감싼다 — 실패 문장은 그 자리(where)에 */
  const act = async (where: string, call: () => Promise<Settings> | undefined, done?: string, after?: () => void): Promise<void> => {
    const p = call();
    if (!p) return;
    setBusy(true);
    setProblem(null);
    try {
      apply(await p);
      after?.();
      if (done) notify(done);
    } catch (err) {
      setProblem({ where, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const api = getRadar();
  const bad = (where: string): ReactElement | null =>
    problem?.where === where ? (
      <p className="form-problem" role="alert" data-testid={`dash-problem-${where}`}>
        {problem.text}
      </p>
    ) : null;

  const nameValue = name ?? settings?.greetingName ?? '';
  const nameProblem = name !== null ? greetingNameProblem(name.trim()) : null;

  return (
    <section className="sv-panel dash-settings" role="tabpanel" id={panelId} aria-labelledby={tabId} data-testid="settings-dashboard">
      {error && (
        <p className="form-problem" role="alert">
          대시보드 설정을 읽지 못했습니다. ({error})
        </p>
      )}
      {settings && (
        <>
          <form
            className="field sv-field"
            onSubmit={(e) => {
              e.preventDefault();
              if (nameProblem || name === null) return;
              void act('name', () => api?.setGreetingName?.(name.trim()), '인사 이름을 저장했습니다', () => setName(null));
            }}
          >
            <label htmlFor="dash-name" className="field-label">
              인사 이름
            </label>
            <div className="sv-field-row">
              <input
                id="dash-name"
                className="text-input sv-input dash-input"
                data-testid="dash-name"
                value={nameValue}
                maxLength={GREETING_NAME_MAX + 10}
                disabled={busy}
                aria-invalid={nameProblem ? true : undefined}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" className="btn btn--primary dash-btn" data-testid="dash-name-save" disabled={busy || name === null || nameProblem !== null}>
                <IconCheck size={16} />
                저장
              </button>
            </div>
            {nameProblem && (
              <p className="form-problem" data-testid="dash-name-hint">
                {nameProblem}
              </p>
            )}
            {bad('name')}
          </form>

          <div className="field sv-field" data-testid="dash-keywords">
            <span className="field-label" id="dash-kw-label">
              뉴스 키워드{' '}
              <small>
                ({settings.newsKeywords.length}/{NEWS_KEYWORDS_MAX}개 · 각 {NEWS_KEYWORD_LEN}자까지)
              </small>
            </span>
            <ul className="dash-chips" aria-labelledby="dash-kw-label">
              {settings.newsKeywords.map((k, i) => (
                <li key={k} className="dash-chip" data-testid="dash-kw-chip">
                  <span>{k}</span>
                  <button
                    type="button"
                    className="dash-chip-x"
                    aria-label={`${k} 삭제`}
                    data-testid="dash-kw-remove"
                    disabled={busy}
                    onClick={() => void act('kw', () => api?.setNewsKeywords?.(removeKeyword(settings.newsKeywords, i)))}
                  >
                    <IconClose size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="sv-field-row"
              onSubmit={(e) => {
                e.preventDefault();
                const r = addKeyword(settings.newsKeywords, kw);
                const next = r.list;
                if (!next) {
                  setProblem({ where: 'kw', text: r.problem ?? '' });
                  return;
                }
                void act('kw', () => api?.setNewsKeywords?.(next), undefined, () => setKw(''));
              }}
            >
              <input
                className="text-input sv-input dash-input"
                data-testid="dash-kw-input"
                aria-labelledby="dash-kw-label"
                placeholder="키워드 추가"
                value={kw}
                disabled={busy}
                onChange={(e) => {
                  setKw(e.target.value);
                  if (problem?.where === 'kw') setProblem(null);
                }}
              />
              <button type="submit" className="btn btn--secondary dash-btn" data-testid="dash-kw-add" disabled={busy || kw.trim() === ''}>
                추가
              </button>
            </form>
            {bad('kw')}
          </div>

          <div className="field sv-field" data-testid="dash-study">
            <span className="field-label">스터디 폴더</span>
            <div className="sv-field-row">
              <span className="dash-path" data-testid="dash-study-path" title={settings.studyDir}>
                {settings.studyDir || '아직 고르지 않았습니다'}
              </span>
              <button
                type="button"
                className="btn btn--secondary dash-btn"
                data-testid="dash-study-choose"
                disabled={busy}
                onClick={() => void act('study', () => api?.chooseStudyDir?.(), '스터디 폴더를 바꿨습니다')}
              >
                <IconFolder size={16} />
                폴더 고르기
              </button>
            </div>
            {bad('study')}
          </div>

          <div className="field sv-field" data-testid="dash-tools">
            <span className="field-label">
              업무딸깍{' '}
              <small>
                ({settings.tools.length}/{TOOLS_MAX}개)
              </small>
            </span>
            {settings.tools.length === 0 && <p className="tiny">등록한 툴이 없습니다.</p>}
            <ul className="dash-tools">
              {settings.tools.map((t, i) => {
                const draft = toolNames[t.id];
                const confirming = confirmId === t.id;
                return (
                  <li key={t.id} className="dash-tool" data-testid="dash-tool" data-id={t.id}>
                    <div className="dash-tool-main">
                      <input
                        className="text-input dash-input"
                        aria-label={`${t.name} 이름`}
                        data-testid="dash-tool-name"
                        value={draft ?? t.name}
                        maxLength={TOOL_NAME_MAX}
                        disabled={busy}
                        onChange={(e) => setToolNames((m) => ({ ...m, [t.id]: e.target.value }))}
                      />
                      {draft !== undefined && (
                        <button
                          type="button"
                          className="btn btn--primary dash-btn"
                          data-testid="dash-tool-rename"
                          disabled={busy || draft.trim() === '' || draft.trim() === t.name}
                          onClick={() =>
                            void act('tool', () => api?.renameTool?.(t.id, draft.trim()), undefined, () =>
                              setToolNames((m) => {
                                const rest = { ...m };
                                delete rest[t.id];
                                return rest;
                              }),
                            )
                          }
                        >
                          이름 저장
                        </button>
                      )}
                      <span className="dash-path" title={t.path}>
                        {toolPathLabel(t.path)}
                      </span>
                    </div>
                    <div className="dash-tool-actions">
                      <button
                        type="button"
                        className="btn btn--secondary dash-btn"
                        aria-label={`${t.name} 위로`}
                        data-testid="dash-tool-up"
                        disabled={busy || i === 0}
                        onClick={() => void act('tool', () => api?.moveTool?.(t.id, -1))}
                      >
                        <IconChevronDown size={16} className="dash-flip" />
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary dash-btn"
                        aria-label={`${t.name} 아래로`}
                        data-testid="dash-tool-down"
                        disabled={busy || i === settings.tools.length - 1}
                        onClick={() => void act('tool', () => api?.moveTool?.(t.id, 1))}
                      >
                        <IconChevronDown size={16} />
                      </button>
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--primary dash-btn dash-danger"
                            data-testid="dash-tool-remove-confirm"
                            disabled={busy}
                            onClick={() => void act('tool', () => api?.removeTool?.(t.id), `${t.name} 을(를) 목록에서 뺐습니다`, () => setConfirmId(null))}
                          >
                            삭제 확인
                          </button>
                          <button type="button" className="link-btn" data-testid="dash-tool-remove-cancel" onClick={() => setConfirmId(null)}>
                            취소
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn btn--secondary dash-btn" data-testid="dash-tool-remove" disabled={busy} onClick={() => setConfirmId(t.id)}>
                          삭제
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="sv-field-row">
              <button
                type="button"
                className="btn btn--secondary dash-btn"
                data-testid="dash-tool-add"
                disabled={busy || settings.tools.length >= TOOLS_MAX}
                onClick={() => void act('tool', () => api?.addTool?.())}
              >
                툴 추가
              </button>
            </div>
            <p className="dash-note" data-testid="dash-tool-note">
              .exe · .bat · .cmd · .ps1 · .lnk 를 등록할 수 있습니다. .ps1 은 이 PC 의 PowerShell 실행 정책이 막으면 창이 잠깐 떴다 닫힙니다 — 그때는 .bat 으로 감싸 등록하세요.
            </p>
            {bad('tool')}
          </div>
        </>
      )}
    </section>
  );
}
