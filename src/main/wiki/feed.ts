// 변경 피드(3단계 명세 §3). 읽음 기록(경로 → 해시)과 지금 색인을 비교하고, 바뀐 문서마다 그 문서를 언급한
// 가장 최근 log 항목을 붙인다. electron 을 import 하지 않는 순수 모듈이다.
import path from 'node:path';
import type { FeedChange, FeedState, LogRef } from '../../shared/types';
import { addDays } from './calendar';
import { compareCodeUnits } from './fsutil';
import type { LogEntry } from './logParse';
import { kindOf, resolveLink, type PageIndex } from './pageIndex';

/** 최근 기록으로 보이는 날 수(오늘 포함) */
export const RECENT_LOG_DAYS = 14;
const EXCERPT_LENGTH = 200;

const STATE_ORDER: Record<FeedChange['state'], number> = { changed: 0, new: 1, deleted: 2 };

/** 변경 피드 대상: wiki/·_private/ 아래 .md (index.md·log.md 는 루트라 빠진다) */
export function isFeedTarget(rel: string): boolean {
  return (rel.startsWith('wiki/') || rel.startsWith('_private/')) && rel.toLowerCase().endsWith('.md');
}

function logRef(e: LogEntry): LogRef {
  return { date: e.date, kind: e.kind, title: e.title, excerpt: e.lines.join('\n').trim().slice(0, EXCERPT_LENGTH) };
}

/** 날짜 역순(같은 날은 log.md 에 적힌 순서) */
function newestFirst(entries: LogEntry[]): LogEntry[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.date !== b.e.date ? (a.e.date < b.e.date ? 1 : -1) : a.i - b.i))
    .map((x) => x.e);
}

export function computeFeed(index: PageIndex, seen: Record<string, string>, log: LogEntry[], today: string): FeedState {
  const ordered = newestFirst(log);

  // 문서 → 그 문서를 언급한 가장 최근 항목
  const mentionedBy = new Map<string, LogEntry>();
  for (const e of ordered) {
    for (const target of e.links) {
      const rel = resolveLink(index, target);
      if (rel && !mentionedBy.has(rel)) mentionedBy.set(rel, e);
    }
  }

  const changes: FeedChange[] = [];
  for (const page of index.pages.values()) {
    if (!isFeedTarget(page.path)) continue;
    const prev = seen[page.path];
    if (prev === page.hash) continue;
    const change: FeedChange = { path: page.path, title: page.title, kind: page.kind, state: prev === undefined ? 'new' : 'changed' };
    const e = mentionedBy.get(page.path);
    if (e) change.log = logRef(e);
    changes.push(change);
  }
  for (const rel of Object.keys(seen)) {
    if (!isFeedTarget(rel) || index.pages.has(rel)) continue;
    changes.push({ path: rel, title: path.posix.basename(rel).replace(/\.md$/i, ''), kind: kindOf(rel), state: 'deleted' });
  }
  changes.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || compareCodeUnits(a.path, b.path));

  const since = addDays(today, -RECENT_LOG_DAYS);
  const recentLog = ordered.filter((e) => e.date > since && e.date <= today).map((e) => ({ ...logRef(e), links: [...e.links] }));

  return { firstRun: false, changes, recentLog };
}
