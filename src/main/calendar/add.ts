// 「달력에 올리기」 IPC 인자 검사 — 제목 1~200자 · 달력에 있는 날짜
import { ADD_TITLE_MAX } from '../../shared/calendar';
import { isValidYmd } from '../wiki/calendar';

export function checkAddInput(title: unknown, date: unknown): { title: string; date: string } | null {
  if (typeof title !== 'string' || !isValidYmd(date)) return null;
  const t = title.replace(/[\r\n]+/g, ' ').trim();
  if (t.length < 1 || t.length > ADD_TITLE_MAX) return null;
  return { title: t, date };
}
