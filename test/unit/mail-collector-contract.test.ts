// 메일 수집기(tools/mail-collector)가 만든 파일을 앱이 읽는지(docs/mail-collector-contract.md §9).
// 표본은 수집기 테스트가 고정해 둔 골든 파일이다.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayTitle, hasMyTaskTag, lineStatus, parseFields } from '../../src/main/wiki/checkbox';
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

  // 회신 대기 줄(docs/mail-collector-contract.md §10.5) — 수집기 테스트가 고정해 둔 두 줄(열림 · 닫힘)
  it('회신 대기 줄의 태그·필드·상태를 앱이 읽는다', () => {
    const [open, closed] = fs
      .readFileSync(path.resolve(__dirname, '../../tools/mail-collector/tests/golden/todo-lines.txt'), 'utf8')
      .split('\n');
    const mail = 'raw/mail/다락원/2026/2026-10-19_0930_김담당_[공지] 견적 요청_a1b2c3.md';
    expect(hasMyTaskTag(open)).toBe(true);
    const f = parseFields(open);
    expect(f.mail).toBe(mail);
    expect(f.pri).toBe(2);
    expect(f.thread).toBe('root@x');
    expect(f.opened).toBe('2026-10-19');
    expect(lineStatus(open)).toBe('open');
    expect(displayTitle(open)).toBe('회신: ［공지］ 견적 요청 ＃긴급 — 김담당');
    expect(lineStatus(closed)).toBe('done');
    expect(parseFields(closed).done).toBe('2026-10-21');
    expect(parseFields(closed).mail).toBe(mail);
  });
});
