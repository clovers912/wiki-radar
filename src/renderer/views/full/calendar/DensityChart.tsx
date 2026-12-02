// 이번 달 일정 밀도(포크 — 설계 §5.8): 주마다 업무 ■ · 개인 ● 일정 수를 쌓은 막대. 켠 캘린더만 센다(호출자가 거른다).
// 막대 높이는 그 달에서 가장 바쁜 주를 100% 로 잡은 비율, 위의 숫자는 합계. 누르면 그 주를 고른다.
import type { ReactElement } from 'react';
import type { CalEvent } from '../../../../shared/calendar';
import { weekDensity } from '../../../lib/density';
import { weekOf } from '../../../../shared/weekly';
import { cls } from '../../../lib/cls';

export interface DensityChartProps {
  month: string;
  events: readonly CalEvent[];
  selMonday: string;
  onPick: (monday: string) => void;
}

export function DensityChart({ month, events, selMonday, onPick }: DensityChartProps): ReactElement {
  const weeks = weekDensity(month, events);
  const max = Math.max(1, ...weeks.map((w) => w.work + w.personal));
  return (
    <section className="dash-card chart" data-testid="density-chart" aria-labelledby="density-title">
      <h2 id="density-title" className="dash-h">
        이번 달 일정
      </h2>
      <div className="bars">
        {weeks.map((w) => {
          const total = w.work + w.personal;
          const label = weekOf(w.monday).label;
          return (
            <button
              key={w.monday}
              type="button"
              className={cls('bar', w.monday === selMonday && 'is-sel')}
              data-testid="density-bar"
              data-monday={w.monday}
              data-total={total}
              aria-label={`${label}: 업무 ${w.work}건, 개인 ${w.personal}건`}
              aria-pressed={w.monday === selMonday}
              onClick={() => onPick(w.monday)}
            >
              <span className="bar-stack" style={{ height: `${Math.max(2, (total / max) * 100)}%` }}>
                {total > 0 && <b>{total}</b>}
                {w.work > 0 && <i className="w" style={{ flex: w.work }} />}
                {w.personal > 0 && <i className="p" style={{ flex: w.personal }} />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="axis" aria-hidden="true">
        {weeks.map((w) => (
          <span key={w.monday}>{weekOf(w.monday).label.replace(/^\d+월 /, '')}</span>
        ))}
      </div>
      <div className="clegend">
        <span>
          <i className="dot w" />
          업무
        </span>
        <span>
          <i className="dot p" />
          개인
        </span>
        <span className="tiny">주마다 일정 수 · 며칠짜리는 걸친 주마다 1</span>
      </div>
    </section>
  );
}
