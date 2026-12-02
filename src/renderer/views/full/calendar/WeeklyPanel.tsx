// 주간 할 일 패널(포크 — 설계 §5.3·§5.4): 고른 주의 주간 파일(_private/mgmt/주간/…)을 체크리스트로.
// 화면은 main 이 돌려준 WeeklyView 를 그대로 그린다. 줄을 고칠 때는 {줄 번호, 문구}를 보내고, main 이 파일을 다시 읽어 확인한다.
import { useState, type FormEvent, type KeyboardEvent, type ReactElement } from 'react';
import type { WeeklyItem, WeeklyLineRef, WeeklyView } from '../../../../shared/weekly';
import { WEEKLY_TEXT_MAX } from '../../../../shared/weekly';
import { cls } from '../../../lib/cls';
import { orderWeekly } from '../../../lib/weekly';
import { useDashboardPiece } from '../../../hooks/useDashboardPiece';

function shortRange(monday: string, sunday: string): string {
  const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
  return `${md(monday)}~${md(sunday)}`;
}

const refOf = (it: WeeklyItem): WeeklyLineRef => ({ line: it.line, text: it.text });

export interface WeeklyPanelProps {
  /** 고른 주의 월요일 */
  monday: string;
  /** 오늘이 속한 주의 월요일 */
  thisMonday: string;
  onThisWeek: () => void;
}

export function WeeklyPanel({ monday, thisMonday, onThisWeek }: WeeklyPanelProps): ReactElement | null {
  const piece = useDashboardPiece<WeeklyView>('weekly', (api) => api.getWeekly?.(monday), [monday]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ line: number; text: string; value: string } | null>(null);
  const [picking, setPicking] = useState<Set<number> | null>(null);
  const view = piece.value && piece.value.week.monday === monday ? piece.value : null;
  if (!view && !piece.error) return <section className="dash-card todo" data-testid="weekly-panel" aria-busy="true" />;

  const run = (call: Parameters<typeof piece.run>[0]) => void piece.run(call);
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    run((api) => api.weeklyAdd?.(monday, t));
    setDraft('');
  };
  const saveEdit = () => {
    if (!editing) return;
    const t = editing.value.trim();
    if (t && t !== editing.text) run((api) => api.weeklyEdit?.(monday, { line: editing.line, text: editing.text }, t));
    setEditing(null);
  };
  const onEditKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
    }
  };

  const items = view ? orderWeekly(view.items) : [];
  const carry = view?.carry && view.carry.items.length > 0 ? view.carry : null;
  const isThis = monday === thisMonday;

  return (
    <section className="dash-card todo" data-testid="weekly-panel" data-monday={monday} aria-labelledby="weekly-title">
      <h2 id="weekly-title" className="dash-h">
        {view?.week.label ?? '주간 할 일'}
        {view && <span className="range">· {shortRange(view.week.monday, view.week.sunday)}</span>}
        {!isThis && (
          <button type="button" className="dash-link" data-testid="weekly-this-week" onClick={onThisWeek}>
            이번 주로
          </button>
        )}
      </h2>
      {(view?.problem || piece.error) && (
        <p className="dash-problem" role="status" data-testid="weekly-problem">
          {view?.problem ?? piece.error}
        </p>
      )}
      {carry && picking === null && (
        <div className="carry" data-testid="weekly-carry">
          <span>지난주 못 끝낸 것 {carry.items.length}개</span>
          <button type="button" data-testid="weekly-carry-pick" onClick={() => setPicking(new Set())}>
            고르기
          </button>
        </div>
      )}
      {carry && picking !== null && (
        <div className="carry carry--open" data-testid="weekly-carry-list">
          <span className="carry-from">{carry.from.label}에서</span>
          <ul>
            {carry.items.map((it) => (
              <li key={it.line}>
                <label className="ck">
                  <input
                    type="checkbox"
                    checked={picking.has(it.line)}
                    onChange={(e) => {
                      const next = new Set(picking);
                      if (e.target.checked) next.add(it.line);
                      else next.delete(it.line);
                      setPicking(next);
                    }}
                  />
                  <span>{it.text}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="carry-actions">
            <button
              type="button"
              data-testid="weekly-carry-take"
              disabled={picking.size === 0}
              onClick={() => {
                const refs = carry.items.filter((it) => picking.has(it.line)).map(refOf);
                run((api) => api.weeklyCarry?.(monday, refs));
                setPicking(null);
              }}
            >
              가져오기
            </button>
            <button
              type="button"
              data-testid="weekly-carry-hide"
              onClick={() => {
                run((api) => api.weeklyHideCarry?.(monday));
                setPicking(null);
              }}
            >
              이번 주엔 안 함
            </button>
          </div>
        </div>
      )}
      <ul className="todo-list">
        {items.map((it) => (
          <li key={`${it.line}:${it.text}`} className={cls('ck', it.done && 'done')} data-testid="weekly-item" data-done={it.done ? 'true' : undefined}>
            <input
              type="checkbox"
              className="box"
              checked={it.done}
              aria-label={`${it.text} ${it.done ? '완료 취소' : '완료'}`}
              onChange={(e) => run((api) => api.weeklySetDone?.(monday, refOf(it), e.target.checked))}
            />
            {editing?.line === it.line ? (
              <input
                className="todo-edit"
                data-testid="weekly-edit"
                value={editing.value}
                maxLength={WEEKLY_TEXT_MAX}
                autoFocus
                onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                onKeyDown={onEditKey}
                onBlur={saveEdit}
              />
            ) : (
              <span className="todo-text" title="두 번 눌러 고치기" onDoubleClick={() => setEditing({ line: it.line, text: it.text, value: it.text })}>
                {it.text}
                {it.carriedTo && <span className="todo-carried"> → {it.carriedTo}</span>}
              </span>
            )}
            <button type="button" className="todo-del" data-testid="weekly-del" aria-label={`${it.text} 지우기`} onClick={() => run((api) => api.weeklyRemove?.(monday, refOf(it)))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="dash-empty">이번 주 할 일을 적어 두세요.</p>}
      <form className="add" onSubmit={add}>
        <input
          data-testid="weekly-add"
          value={draft}
          maxLength={WEEKLY_TEXT_MAX}
          placeholder="+ 할 일 추가"
          aria-label="주간 할 일 추가"
          onChange={(e) => setDraft(e.target.value)}
        />
      </form>
    </section>
  );
}
