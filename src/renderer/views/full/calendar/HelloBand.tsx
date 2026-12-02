// 인사 · 뉴스 띠(포크 — 설계 §5.2): 세잎 클로버 + 시간대 인사 + 날·철 한 줄 + 서울 날씨 + 업무 키워드 뉴스.
// 문구는 shared/greeting 의 순수 함수가 정한다. 뉴스는 id 만 알고, 누르면 main 이 링크를 연다.
import { useEffect, useState, type ReactElement } from 'react';
import type { GreetingView } from '../../../../shared/greeting';
import { cloverLine, dayLine, greetingLine, weatherLabel, weatherNudge } from '../../../../shared/greeting';
import type { NewsView } from '../../../../shared/news';
import type { DashboardSettings } from '../../../../shared/dashboard';
import { useDashboardPiece } from '../../../hooks/useDashboardPiece';
import { formatLongDate } from '../../../lib/date';
import { errorText } from '../../../lib/snapshot';
import { getRadar } from '../../../api';
import tigerPng from '../../../assets/tiger.png';

const NEWS_ROTATE_MS = 8_000;

function agoText(iso: string, now: Date): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  if (min < 60) return `${Math.max(1, min)}분 전`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}시간 전` : `${Math.floor(h / 24)}일 전`;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface HelloBandProps {
  today: string;
  settings: DashboardSettings | null;
  holidays: readonly { date: string; name: string }[];
}

export function HelloBand({ today, settings, holidays }: HelloBandProps): ReactElement {
  const greeting = useDashboardPiece<GreetingView>('greeting', (api) => api.getGreeting?.());
  const news = useDashboardPiece<NewsView>('news', (api) => api.getNews?.());
  // 시간대 문구는 매 분 다시
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const [idx, setIdx] = useState(0);
  const [hover, setHover] = useState(false);
  const items = news.value?.items ?? [];
  useEffect(() => {
    if (hover || items.length < 2 || reducedMotion()) return;
    const t = setInterval(() => setIdx((i) => i + 1), NEWS_ROTATE_MS);
    return () => clearInterval(t);
  }, [hover, items.length]);

  const name = settings?.greetingName ?? '';
  const first = greeting.value?.firstToday ?? true;
  const big = greetingLine(now.getHours(), name, first);
  const small = dayLine(today, name, holidays);
  const w = greeting.value?.weather ?? null;
  const nudge = w ? weatherNudge(w) : null;
  const item = items.length > 0 ? items[idx % items.length] : null;

  return (
    <header className="hello-wrap" data-testid="hello-band">
      <div className="hello">
        {/* 툰의 호랑이(머리에 세잎클로버) — 소유자 요청 2026-12-02. 그림은 툰 그리기 코드로 뽑은 것 */}
        <img className="hello-tiger" src={tigerPng} alt="" aria-hidden="true" draggable={false} data-testid="hello-tiger" />
        <div className="hello-text">
          <h1 className="hello-big" data-testid="hello-greeting" tabIndex={-1}>
            {big}
          </h1>
          <p className="hello-small">
            <span className="date">{formatLongDate(today)}</span>
            {small && <span data-testid="hello-day"> · {small}</span>}
          </p>
        </div>
        {w && (
          <p className="weather" data-testid="hello-weather" title={`최고 ${w.max}° · 최저 ${w.min}° · 비 올 확률 ${w.rainProb}%`}>
            <span className="weather-now">
              서울 {w.temp}° · {weatherLabel(w.code)}
            </span>
            {nudge && <span className="weather-nudge">{nudge}</span>}
          </p>
        )}
        <div className="news" data-testid="hello-news" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          {news.value?.noKeywords ? (
            <span className="t">설정에서 뉴스 키워드를 넣으세요</span>
          ) : item ? (
            <button
              type="button"
              className="news-btn"
              data-testid="hello-news-item"
              aria-label={`뉴스: ${item.title} · ${item.source}. 누르면 브라우저로 엽니다`}
              onClick={() => {
                const p = getRadar()?.openNews?.(item.id);
                p?.catch((err: unknown) => news.setError(errorText(err)));
              }}
            >
              <span className="tag">뉴스</span>
              <span className="t">{item.title}</span>
              <span className="src">
                {item.source}
                {agoText(item.published, now) && ` · ${agoText(item.published, now)}`}
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ) : (
            <span className="t src">{news.value?.problem ?? '뉴스를 받는 중…'}</span>
          )}
          {item && (news.error ?? news.value?.problem) && <span className="news-problem">{news.error ?? news.value?.problem}</span>}
        </div>
      </div>
      <p className="clover-line" data-testid="hello-clover">
        {cloverLine(today)}
      </p>
    </header>
  );
}
