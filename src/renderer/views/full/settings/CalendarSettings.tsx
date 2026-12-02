// 설정 › 달력(포크 — 설계 §5.2): 업무 · 개인 비공개 iCal 주소 칸 하나씩. 값은 비밀번호 칸처럼 가리고,
// 저장한 뒤에는 「저장됨」만 보인다(주소를 다시 화면에 싣지 않는다). [저장]은 그 칸만 setCalendarUrl 로 보낸다.
import { useEffect, useState, type ReactElement } from 'react';
import { CALENDAR_KINDS, CALENDAR_LABEL, type CalendarKind } from '../../../../shared/calendar';
import { getRadar } from '../../../api';
import { IconCheck, IconClose, IconLock, IconPen } from '../../../components/Icons';
import { useCalendarRange } from '../../../hooks/useCalendar';
import { errorText } from '../../../lib/snapshot';
import { sinceText } from '../calendar/CalendarPage';

export interface CalendarSettingsProps {
  today: string;
  notify: (message: string) => void;
  panelId: string;
  tabId: string;
  onDirty: (dirty: boolean) => void;
}

/** 칸마다의 초안(열려 있으면 값, 닫혀 있으면 없음) — 한 칸을 고치다 다른 칸을 열어도 입력이 남는다 */
type Drafts = Partial<Record<CalendarKind, string>>;

export function CalendarSettings({ today, notify, panelId, tabId, onDirty }: CalendarSettingsProps): ReactElement {
  // 상태만 본다 — 범위는 오늘 하루
  const { view, error, reload } = useCalendarRange({ from: today, to: today });
  const [drafts, setDrafts] = useState<Drafts>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ kind: CalendarKind; text: string } | null>(null);

  useEffect(() => {
    onDirty(Object.values(drafts).some((v) => v !== undefined && v !== ''));
  }, [drafts, onDirty]);
  const setDraft = (kind: CalendarKind, value: string | undefined): void =>
    setDrafts((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[kind];
      else next[kind] = value;
      return next;
    });

  const save = async (kind: CalendarKind, url: string | null): Promise<void> => {
    const api = getRadar();
    if (!api || typeof api.setCalendarUrl !== 'function') return;
    setSaving(true);
    setProblem(null);
    try {
      await api.setCalendarUrl(kind, url);
      setDraft(kind, undefined);
      notify(url === null ? `${CALENDAR_LABEL[kind]} 달력 주소를 지웠습니다` : `${CALENDAR_LABEL[kind]} 달력 주소를 저장했습니다`);
    } catch (err) {
      setProblem({ kind, text: errorText(err) });
    } finally {
      setSaving(false);
      reload();
    }
  };

  return (
    <section className="sv-panel" role="tabpanel" id={panelId} aria-labelledby={tabId} data-testid="settings-calendar">
      <p className="qv-lead">
        구글 캘린더 › 설정 › 해당 캘린더 › <strong>iCal 형식의 비공개 주소</strong>를 복사해 넣으세요. 주소는 이 PC 에 암호화해 두고, 그 주소로 일정을
        받아 오기만 합니다.
      </p>
      {error && (
        <p className="form-problem" role="alert">
          달력 상태를 읽지 못했습니다. ({error})
        </p>
      )}
      {CALENDAR_KINDS.map((kind) => {
        const s = view?.status[kind];
        const draft = drafts[kind];
        const editing = draft !== undefined;
        const id = `cal-url-${kind}`;
        const since = sinceText(s?.fetchedAt, new Date());
        return (
          <div key={kind} className="field sv-field sv-secret" data-testid={`cal-url-${kind}`} data-saved={s?.set ? 'true' : 'false'}>
            <label htmlFor={editing ? id : undefined} className="field-label">
              {CALENDAR_LABEL[kind]} 달력 주소
            </label>
            <div className="sv-field-row">
              <span className="sv-secret-state" data-testid="cal-url-state">
                <IconLock size={14} />
                {s === undefined ? '…' : s.set ? `저장됨${since ? ` · ${since.replace(' 기준', '')} 받음` : ''}` : '없음'}
              </span>
              {!editing && (
                <button
                  type="button"
                  className="btn btn--secondary"
                  data-testid="cal-url-change"
                  disabled={saving}
                  onClick={() => {
                    setDraft(kind, '');
                    setProblem(null);
                  }}
                >
                  <IconPen size={16} />
                  {s?.set ? '바꾸기' : '넣기'}
                </button>
              )}
              {!editing && s?.set && (
                <button type="button" className="btn btn--secondary" data-testid="cal-url-clear" disabled={saving} onClick={() => void save(kind, null)}>
                  <IconClose size={16} />
                  지우기
                </button>
              )}
            </div>
            {editing && (
              <form
                className="sv-field-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim() !== '') void save(kind, draft.trim());
                }}
              >
                <input
                  id={id}
                  className="text-input sv-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  data-testid="cal-url-input"
                  value={draft}
                  disabled={saving}
                  aria-invalid={problem?.kind === kind ? true : undefined}
                  onChange={(e) => setDraft(kind, e.target.value)}
                />
                <button type="submit" className="btn btn--primary" data-testid="cal-url-save" disabled={saving || draft.trim() === ''}>
                  <IconCheck size={16} />
                  저장
                </button>
                <button type="button" className="link-btn" data-testid="cal-url-cancel" disabled={saving} onClick={() => setDraft(kind, undefined)}>
                  그대로 두기
                </button>
              </form>
            )}
            {problem?.kind === kind && (
              <p className="form-problem" role="alert" data-testid="cal-url-problem">
                {problem.text}
              </p>
            )}
            {s?.problem && (
              <p className="form-problem" data-testid="cal-url-fetch-problem">
                {s.problem}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
