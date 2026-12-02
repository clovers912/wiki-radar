// 세잎클로버(꽃말 「행복」 — 앱 이름 「클로버」의 상징). 디자인 킷 #clover 와 같은 잎 세 장(-60°·60°·180°) + 줄기.
import type { ReactElement } from 'react';

const LEAF = 'M0 0 C -15 -7 -21 -21 -11 -28 C -5 -32 0 -28 0 -23 C 0 -28 5 -32 11 -28 C 21 -21 15 -7 0 0 Z';

export function CloverMark({ size = 28, title }: { size?: number; title?: string }): ReactElement {
  return (
    <svg className="clover-mark" width={size} height={size} viewBox="-36 -36 72 72" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d="M2 4 C 6 14 10 22 18 30" fill="none" stroke="#4f9a73" strokeWidth="4.5" strokeLinecap="round" />
      <path d={LEAF} fill="#7cc19b" transform="rotate(-60)" />
      <path d={LEAF} fill="#86c9a4" transform="rotate(60)" />
      <path d={LEAF} fill="#7cc19b" transform="rotate(180)" />
      <circle r="3.2" fill="#4f9a73" />
    </svg>
  );
}
