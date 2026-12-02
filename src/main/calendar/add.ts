// 「달력에 올리기」 IPC 인자 검사 — 제목(200자를 넘으면 잘라서 받는다, 빈 제목은 날짜만 연다 — 대시보드 날짜 더블클릭·「+」) · 달력에 있는 날짜
import { shortenTitle } from '../../shared/calendar';
import { isValidYmd } from '../wiki/calendar';

export function checkAddInput(title: unknown, date: unknown): { title: string; date: string } | null {
  if (typeof title !== 'string' || !isValidYmd(date)) return null;
  // 공백뿐인 제목은 빈 제목으로(구글 입력 화면에서 직접 적는다)
  const t = title.trim() === '' ? '' : shortenTitle(title);
  if (t === '' && title.trim() !== '') return null; // 고아 서러게이트만 있던 제목 — 잘못된 요청
  return { title: t, date };
}
