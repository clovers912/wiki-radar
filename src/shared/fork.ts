// 이 포크(소유자 PC)에서만 다른 동작. 공개판(src/shared/edition.ts)의 기능 표와 따로 둔다 — 상대 판을 다시 받을 때 겹치지 않게.

/**
 * 회신 초안 자동 생성(Claude·로컬 LLM). 소유자 결정 2026-10-22: 회신은 자동화하지 않는다 —
 * 메일 본문이 회사 밖(Claude)으로 나가지 않게 초안 단추를 흐리고 main 핸들러도 거부한다. 회신은 직접 써서 보낸다.
 */
export const REPLY_DRAFT_ENABLED = false;

export const REPLY_DRAFT_OFF = '회신 초안은 쓰지 않습니다(이 PC 설정) — 본문을 직접 써서 보내세요';

/** main 의 초안 핸들러 문지기 — 꺼져 있으면 초안 엔진을 부르기 전에 거부한다 */
export function requireReplyDraftEnabled(enabled: boolean = REPLY_DRAFT_ENABLED): void {
  if (!enabled) throw new Error(REPLY_DRAFT_OFF);
}

/** 달력 화면 · 핸들러 문지기 — 포크 전용(구글 캘린더 비공개 iCal 주소 두 개를 읽는다) */
export const CALENDAR_ENABLED = true;
