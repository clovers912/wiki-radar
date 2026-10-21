// 3단계 화면이 함께 쓰는 문구. 순수 함수만(테스트는 renderer-lib).
import type { PageKind } from '../../shared/types';

export const KIND_LABEL: Record<PageKind, string> = {
  entity: '업체·조직',
  topic: '주제',
  analysis: '분석',
  private: '개인',
  other: '문서',
};

export function kindLabel(kind: unknown): string {
  return typeof kind === 'string' && kind in KIND_LABEL ? KIND_LABEL[kind as PageKind] : '문서';
}
