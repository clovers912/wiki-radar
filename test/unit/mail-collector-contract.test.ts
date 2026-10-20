// 메일 수집기(tools/mail-collector)가 만든 파일을 앱이 읽는지(docs/mail-collector-contract.md §9).
// 표본은 수집기 테스트가 고정해 둔 골든 파일이다.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { summarizeMail } from '../../src/main/wiki/mail';

const GOLDEN = path.resolve(__dirname, '../../tools/mail-collector/tests/golden/sample.md');

describe('메일 수집기 파일 계약', () => {
  it('summarizeMail 이 제목·보낸이·날짜·폴더·본문 요약을 읽는다', () => {
    const text = fs.readFileSync(GOLDEN, 'utf8');
    const s = summarizeMail('raw/mail/다락원/2026/x.md', text);
    expect(s.subject).toBe('견적 요청');
    expect(s.from).toBe('김담당 <kim@darakwon.co.kr>');
    expect(s.date).toBe('2026-10-19T09:30:00+09:00');
    expect(s.folder).toBe('다락원');
    expect(s.excerpt?.startsWith('안녕하세요.')).toBe(true);
    expect(s.excerpt).toContain('https[:]//example.com/a');
  });
});
