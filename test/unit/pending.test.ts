// 판단 대기함 추출(3단계 명세 §4) — log.md 목록 항목 중 판단 표식이 든 것.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLogEntries } from '../../src/main/wiki/logParse';
import { PENDING_MARKERS, extractPending, pendingId } from '../../src/main/wiki/pending';

const LOG = fs.readFileSync(path.resolve(__dirname, '../fixtures/wiki-stage3/log.md'), 'utf8');
const items = extractPending(parseLogEntries(LOG));
const fromText = (text: string) => extractPending(parseLogEntries(text));

describe('PENDING_MARKERS', () => {
  it('정본 표식 5개(팀 위키 등급 표식 없음)', () => {
    expect([...PENDING_MARKERS]).toEqual(['⚠', '소유자 판단', '판단 요청', '판단 필요', '소유자 확인']);
  });
});

describe('extractPending', () => {
  it('사본 log 에서 3건', () => {
    expect(items.map((i) => i.text.split('\n')[0])).toEqual([
      '- ⚠️ 단가 기준은 소유자 판단 필요',
      '- 판단 요청 — [[서진화학|서진]] 재계약 여부',
      '- 소유자 확인: 옛 계약 범위',
    ]);
    expect(items[0]).toMatchObject({ date: '2026-09-22', logKind: '반영', logTitle: '한결케미칼 통영공장 인벤토리' });
  });

  it('들여쓴 이어지는 줄을 항목에 포함한다', () => {
    expect(items[0].text).toBe('- ⚠️ 단가 기준은 소유자 판단 필요\n  견적서 기준과 계약서 기준이 서로 다르다.');
  });

  it('「확인 필요」 단독은 뽑지 않는다', () => {
    expect(items.some((i) => i.text.includes('확인 필요: 3분기'))).toBe(false);
  });

  it('VS16 없는 ⚠ 도 뽑는다', () => {
    expect(fromText('## [2026-09-01] 메모 | a\n- ⚠ x')).toHaveLength(1);
  });

  it('목록 항목이 아닌 문단 줄은 뽑지 않는다', () => {
    expect(fromText('## [2026-09-01] 메모 | a\n⚠️ 문단 줄\n소유자 판단 필요한 문단')).toEqual([]);
  });

  it('번호 목록·* 목록도 항목이다', () => {
    expect(fromText('## [2026-09-01] 메모 | a\n1. 판단 필요 a\n* 판단 필요 b')).toHaveLength(2);
  });

  it('표식이 이어지는 줄에만 있어도 그 항목을 뽑는다', () => {
    const [p] = fromText('## [2026-09-01] 메모 | a\n- 단가 정리\n  소유자 판단 필요');
    expect(p.text).toBe('- 단가 정리\n  소유자 판단 필요');
  });

  it('ID 는 날짜 + 첫 줄 sha1 앞 10자, 이어지는 줄을 바꿔도 그대로', () => {
    const first = '- ⚠️ 단가 기준은 소유자 판단 필요';
    const expected = `2026-09-22-${createHash('sha1').update(first).digest('hex').slice(0, 10)}`;
    expect(pendingId('2026-09-22', first)).toBe(expected);
    expect(pendingId('2026-09-22', first + '  ')).toBe(expected);
    expect(items[0].id).toBe(expected);
    const changed = extractPending(parseLogEntries(LOG.replace('서로 다르다.', '다르다(수정).')));
    expect(changed[0].id).toBe(expected);
  });

  it('문맥은 항목 앞뒤 최대 2줄이고 log 항목 경계를 넘지 않는다', () => {
    expect(items[0].context).toEqual(['- [[한결케미칼]] 통영공장 인벤토리 확인 요청을 반영했다.', '- [[CMS 인벤토리 사용량 집계]] 에 9월 수치를 더했다.']);
    const second = items[1];
    expect(second.context).toEqual(['- [[영업 파이프라인 분석]] 을 새로 만들었다.', '- 확인 필요: 3분기 수치']);
    expect(second.context.some((l) => l.startsWith('## ') || l.includes('소유자 확인'))).toBe(false);
  });

  it('같은 항목 줄이 두 번이면 ID 가 겹치지 않게 하나만', () => {
    expect(fromText('## [2026-09-01] 메모 | a\n- 판단 필요 x\n- 판단 필요 x')).toHaveLength(1);
  });
});
