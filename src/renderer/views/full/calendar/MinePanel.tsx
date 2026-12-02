// 달력 오른쪽 열 「메일 현황」(설계 §5.6): 내 몫(요청 · 브리핑)과 회신 대기만. 본문은 펼치지 않는다(브리핑 원문 한 줄만).
import type { ReactElement } from 'react';
import type { MineItem, MineKind } from '../../../../shared/calendar';
import { CALENDAR_ENABLED } from '../../../../shared/fork';
import type { MineHook } from '../../../hooks/useMine';

const KIND_LABEL: Record<MineKind, string> = { request: '요청', brief: '브리핑', reply: '회신 대기' };

function mmdd(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
}

export interface MinePanelProps {
  mine: MineHook;
  /** 메일 화면에서 그 메일 열기(메일함 키) */
  onOpenMail: (mailKey: string) => void;
}

function Row({ item, onOpenMail, onDismiss }: { item: MineItem; onOpenMail: (k: string) => void; onDismiss: (k: string) => void }): ReactElement {
  const canDismiss = item.kind !== 'reply';
  return (
    <li className="mine-row" data-testid="mine-row" data-kind={item.kind} data-key={item.key} data-overdue={item.overdue ? 'true' : 'false'}>
      <div className="mine-row-head">
        <span className={`mine-kind mine-kind--${item.kind}`}>{KIND_LABEL[item.kind]}</span>
        {item.due && (
          <span className={`mine-due${item.overdue ? ' is-overdue' : ''}`} data-testid="mine-due">
            {item.overdue ? `지남 ${mmdd(item.due)}` : `기한 ${mmdd(item.due)}`}
          </span>
        )}
      </div>
      {item.mailKey ? (
        <button type="button" className="mine-subject link-btn" data-testid="mine-open" onClick={() => onOpenMail(item.mailKey as string)}>
          {item.subject}
        </button>
      ) : (
        <span className="mine-subject">{item.subject}</span>
      )}
      {item.from && <span className="mine-from">{item.from}</span>}
      {item.text && (
        <span className="mine-text" data-testid="mine-text">
          {item.text}
        </span>
      )}
      {CALENDAR_ENABLED && item.due && (
        <button
          type="button"
          className="btn btn--secondary mine-add"
          data-testid="mine-add-calendar"
          onClick={() => void window.radar.addToCalendar(item.subject, item.due as string).catch(() => undefined)}
        >
          달력에 올리기
        </button>
      )}
      {canDismiss && (
        <button type="button" className="btn btn--secondary mine-ack" data-testid="mine-ack" onClick={() => onDismiss(item.key)}>
          확인함
        </button>
      )}
    </li>
  );
}

export function MinePanel({ mine, onOpenMail }: MinePanelProps): ReactElement {
  const { items, stale, error, dismiss } = mine;
  return (
    <section className="mine" aria-labelledby="mine-title" data-testid="mine-panel">
      <h2 id="mine-title" className="mine-title">
        메일 현황
      </h2>
      {stale && (
        <p className="cal-problem" role="status" data-testid="mine-stale">
          메일 판단이 하루 넘게 안 돌았습니다
        </p>
      )}
      {error && (
        <p className="cal-problem" role="alert" data-testid="mine-error">
          {error}
        </p>
      )}
      {items && items.length === 0 && (
        <p className="empty-note" data-testid="mine-empty">
          내 몫으로 잡힌 메일이 없습니다.
        </p>
      )}
      {items && items.length > 0 && (
        <ul className="mine-list">
          {items.map((i) => (
            <Row key={i.key} item={i} onOpenMail={onOpenMail} onDismiss={dismiss} />
          ))}
        </ul>
      )}
    </section>
  );
}
