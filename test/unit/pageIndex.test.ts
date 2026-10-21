// 문서 색인(3단계 명세 §1) — 테스트 사본만 읽는다. 바꿀 때는 임시 복사본에서.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPageIndex, kindOf, parseWikiLinks, resolveLink } from '../../src/main/wiki/pageIndex';

const FIXTURE = path.resolve(__dirname, '../fixtures/wiki-stage3');
const temps: string[] = [];

function copyFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-radar-index-'));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('kindOf', () => {
  it('폴더로 종류를 정한다', () => {
    expect(kindOf('wiki/entities/한결케미칼.md')).toBe('entity');
    expect(kindOf('wiki/topics/dev/x.md')).toBe('topic');
    expect(kindOf('wiki/analysis/x.md')).toBe('analysis');
    expect(kindOf('_private/mgmt/내 할 일.md')).toBe('private');
    expect(kindOf('log.md')).toBe('other');
  });
});

describe('parseWikiLinks', () => {
  it('별칭·절·표 안 \\| ·첨부를 떼고 대상 이름만, 중복 없이 나온 순서로', () => {
    expect(parseWikiLinks('[[A|별칭]] [[B#절]] | [[C\\|D]] ![[img.png]] [[A]]')).toEqual(['A', 'B', 'C', 'img.png']);
  });
});

describe('buildPageIndex', () => {
  const idx = buildPageIndex(FIXTURE);

  it('제목은 첫 H1, 없으면 파일명', () => {
    expect(idx.pages.get('wiki/analysis/영업 파이프라인 분석.md')!.title).toBe('파이프라인 분석(3분기)');
    expect(idx.pages.get('wiki/entities/동원산업.md')!.title).toBe('동원산업');
  });

  it('frontmatter aliases 를 배열로', () => {
    expect(idx.pages.get('wiki/entities/동원산업.md')!.fm.aliases).toEqual(['동원', 'DW']);
  });

  it('해시는 원문 바이트의 sha1', () => {
    const rel = 'wiki/entities/한결케미칼.md';
    const bytes = fs.readFileSync(path.join(FIXTURE, rel));
    const expected = createHash('sha1').update(bytes).digest('hex');
    expect(idx.pages.get(rel)!.hash).toBe(expected);
    expect(expected).toHaveLength(40);
  });

  it('제외 폴더는 색인하지 않는다', () => {
    const keys = [...idx.pages.keys()];
    expect(keys.filter((k) => k.startsWith('_todo-sync/') || k.startsWith('raw/'))).toEqual([]);
    expect(idx.errors).toEqual([]);
  });

  it('본문의 위키링크를 모은다', () => {
    expect(idx.pages.get('wiki/analysis/영업 파이프라인 분석.md')!.links).toEqual(['해온정밀', '서진화학']);
  });
});

describe('resolveLink', () => {
  const idx = buildPageIndex(FIXTURE);
  const target = 'wiki/entities/한결케미칼.md';

  it('이름·.md·경로 표기가 같은 문서로', () => {
    expect(resolveLink(idx, '한결케미칼')).toBe(target);
    expect(resolveLink(idx, '한결케미칼.md')).toBe(target);
    expect(resolveLink(idx, 'wiki/entities/한결케미칼')).toBe(target);
    expect(resolveLink(idx, '한결케미칼#할 일')).toBe(target);
  });

  it('NFD 로 적힌 이름도 같은 문서로', () => {
    expect(resolveLink(idx, '한결케미칼'.normalize('NFD'))).toBe(target);
  });

  it('없는 문서는 null', () => {
    expect(resolveLink(idx, '없는문서')).toBeNull();
  });

  it('같은 이름이 _private 에도 있으면 wiki/ 쪽', () => {
    const root = copyFixture();
    fs.writeFileSync(path.join(root, '_private', '한결케미칼.md'), '# 개인 메모\n', 'utf8');
    const i2 = buildPageIndex(root);
    expect(i2.pages.has('_private/한결케미칼.md')).toBe(true);
    expect(resolveLink(i2, '한결케미칼')).toBe(target);
  });
});
