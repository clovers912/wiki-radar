// 설정 › 대시보드의 순수 계산(포크): 뉴스 키워드 추가 검사 · 툴 경로 표시.
import { newsKeywordsProblem } from '../../shared/dashboard';

/** 키워드 하나를 목록 끝에 붙인 새 목록. 검사에 걸리면 list 는 null, problem 은 한국어 문장 */
export function addKeyword(list: readonly string[], raw: string): { list: string[] | null; problem: string | null } {
  const t = raw.trim();
  if (t === '') return { list: null, problem: '키워드를 적어 주세요' };
  const next = [...list, t];
  const problem = newsKeywordsProblem(next);
  return problem ? { list: null, problem } : { list: next, problem: null };
}

/** 목록에서 하나를 뺀 새 목록 */
export function removeKeyword(list: readonly string[], index: number): string[] {
  return list.filter((_, i) => i !== index);
}

/** 「폴더\파일」 꼴(마지막 두 칸) — 카드·목록에 보일 짧은 경로 */
export function toolPathLabel(p: string): string {
  const parts = p.split(/[\\/]+/).filter((s) => s !== '');
  return parts.slice(-2).join('\\');
}
