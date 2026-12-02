// 「달력에 올리기」 IPC 인자 검사 — 제목은 1자 이상(200자를 넘으면 잘라서 받는다) · 달력에 있는 날짜
import { shortenTitle } from '../../shared/calendar';
import { isValidYmd } from '../wiki/calendar';

export function checkAddInput(title: unknown, date: unknown): { title: string; date: string } | null {
  if (typeof title !== 'string' || !isValidYmd(date)) return null;
  const t = shortenTitle(title);
  if (t.length < 1) return null;
  return { title: t, date };
}
