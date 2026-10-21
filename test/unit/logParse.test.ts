// log.md 파싱(3단계 명세 §3) — `## [YYYY-MM-DD] 종류 | 제목` 단위.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLogEntries } from '../../src/main/wiki/logParse';

const LOG = fs.readFileSync(path.resolve(__dirname, '../fixtures/wiki-stage3/log.md'), 'utf8');

describe('parseLogEntries', () => {
  it('사본 log.md 의 항목 4개', () => {
    const entries = parseLogEntries(LOG);
    expect(entries.map((e) => e.date)).toEqual(['2026-09-22', '2026-09-21', '2026-09-10', '2026-08-01']);
    expect(entries[0]).toMatchObject({ date: '2026-09-22', kind: '반영', title: '한결케미칼 통영공장 인벤토리' });
    expect(entries[0].links).toContain('한결케미칼');
    expect(entries[0].links).toContain('CMS 인벤토리 사용량 집계');
  });

  it('| 가 없는 머리줄은 종류 없이 제목만', () => {
    const e = parseLogEntries(LOG)[1];
    expect(e.kind).toBe('');
    expect(e.title).toBe('메모');
  });

  it('headingLine 은 1부터, lines 는 머리줄 뒤 본문', () => {
    const lines = LOG.split('\n');
    const e = parseLogEntries(LOG)[0];
    expect(lines[e.headingLine - 1]).toBe('## [2026-09-22] 반영 | 한결케미칼 통영공장 인벤토리');
    expect(e.lines).toContain('- ⚠️ 단가 기준은 소유자 판단 필요');
    expect(e.lines.some((l) => l.startsWith('## '))).toBe(false);
  });

  it('CRLF·BOM 이어도 같은 결과', () => {
    const crlf = '﻿' + LOG.replace(/\n/g, '\r\n');
    const a = parseLogEntries(LOG);
    const b = parseLogEntries(crlf);
    expect(b).toEqual(a);
  });

  it('날짜가 틀린 머리줄은 앞 항목의 본문 줄', () => {
    const entries = parseLogEntries('## [2026-09-01] 메모 | a\n본문\n## [2026-13-40] x | y\n끝');
    expect(entries).toHaveLength(1);
    expect(entries[0].lines).toContain('## [2026-13-40] x | y');
    expect(entries[0].lines).toContain('끝');
  });

  it('날짜 없는 ## 제목은 항목이 아니다', () => {
    expect(parseLogEntries('## 그냥 제목\n본문')).toEqual([]);
  });

  it('첫 머리줄 앞의 줄(frontmatter·서문)은 버린다', () => {
    const entries = parseLogEntries('---\na: 1\n---\n# 로그\n서문 [[무시]]\n## [2026-09-01] 메모 | a\n본문');
    expect(entries).toHaveLength(1);
    expect(entries[0].lines).toEqual(['본문']);
    expect(entries[0].links).toEqual([]);
  });

  it('제목의 앞뒤 공백·첫 | 만 나눈다', () => {
    const [e] = parseLogEntries('## [2026-09-01]  반영 |  A | B  ');
    expect(e.kind).toBe('반영');
    expect(e.title).toBe('A | B');
  });
});
