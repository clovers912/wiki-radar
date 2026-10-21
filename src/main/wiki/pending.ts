// 판단 대기함 추출(3단계 명세 §4). log.md 항목 안의 목록 항목(이어지는 들여쓴 줄 포함) 중 판단 표식이 든 것.
// electron 을 import 하지 않는 순수 모듈이다. 「확인 필요」 단독은 표식이 아니다.
import { createHash } from 'node:crypto';
import type { PendingItem } from '../../shared/types';
import type { LogEntry } from './logParse';

/** 판단 표식(정본). ⚠ 는 VS16(U+FE0F)이 붙든 안 붙든 맞는다. 팀 위키 등급 표식 3개는 2026-10-19 에 뺐다 */
export const PENDING_MARKERS: readonly string[] = ['⚠', '소유자 판단', '판단 요청', '판단 필요', '소유자 확인'];

const CONTEXT_LINES = 2;
const LIST_ITEM_RE = /^(\s*)([-*+]|\d+\.)\s+/;

/** `${date}-${sha1(첫 줄 끝 공백 제거)}` 앞 10자 — 이어지는 줄을 고쳐도 ID 가 그대로다 */
export function pendingId(date: string, firstLine: string): string {
  return `${date}-${createHash('sha1').update(firstLine.trimEnd()).digest('hex').slice(0, 10)}`;
}

const indentOf = (line: string): number => (/^\s*/.exec(line)?.[0].length ?? 0);

export function extractPending(entries: LogEntry[]): Omit<PendingItem, 'status' | 'decision' | 'at'>[] {
  const out: Omit<PendingItem, 'status' | 'decision' | 'at'>[] = [];
  const ids = new Set<string>();
  for (const entry of entries) {
    const lines = entry.lines;
    for (let i = 0; i < lines.length; i++) {
      const m = LIST_ITEM_RE.exec(lines[i]);
      if (!m) continue;
      const indent = m[1].length;
      // 이어지는 줄: 빈 줄 전까지, 항목보다 깊게 들여쓰고 새 목록 항목이 아닌 줄
      let end = i;
      while (end + 1 < lines.length) {
        const next = lines[end + 1];
        if (next.trim() === '' || indentOf(next) <= indent || LIST_ITEM_RE.test(next)) break;
        end++;
      }
      const itemLines = lines.slice(i, end + 1).map((l) => l.trimEnd());
      const text = itemLines.join('\n');
      if (PENDING_MARKERS.some((marker) => text.includes(marker))) {
        const id = pendingId(entry.date, lines[i]);
        if (!ids.has(id)) {
          ids.add(id);
          const near = (from: number, to: number) =>
            lines
              .slice(Math.max(0, from), Math.max(0, to))
              .map((l) => l.trimEnd())
              .filter((l) => l.trim() !== '');
          out.push({
            id,
            date: entry.date,
            logKind: entry.kind,
            logTitle: entry.title,
            text,
            context: [...near(i - CONTEXT_LINES, i), ...near(end + 1, end + 1 + CONTEXT_LINES)],
          });
        }
      }
      i = end;
    }
  }
  return out;
}
