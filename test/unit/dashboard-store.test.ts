import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { greetingNameProblem, newsKeywordsProblem } from '../../src/shared/dashboard';
import { DashboardStore, FORK_SEED } from '../../src/main/dashboard/store';

describe('newsKeywordsProblem', () => {
  it('10개 · 30자는 통과', () => {
    const ok = Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(30, 'a'));
    expect(newsKeywordsProblem(ok)).toBeNull();
  });
  it('11개 · 31자 · 빈 문자열 · 중복 · 배열 아님은 문장', () => {
    expect(newsKeywordsProblem(Array.from({ length: 11 }, (_, i) => `k${i}`))).toEqual(expect.any(String));
    expect(newsKeywordsProblem(['a'.repeat(31)])).toEqual(expect.any(String));
    expect(newsKeywordsProblem(['HRD', '  '])).toEqual(expect.any(String));
    expect(newsKeywordsProblem(['AI', 'ai'])).toEqual(expect.any(String));
    expect(newsKeywordsProblem('HRD')).toEqual(expect.any(String));
    expect(newsKeywordsProblem([5])).toEqual(expect.any(String));
  });
});

describe('greetingNameProblem', () => {
  it('1~20자, 제어문자 없음', () => {
    expect(greetingNameProblem('철수')).toBeNull();
    expect(greetingNameProblem('가'.repeat(20))).toBeNull();
    expect(greetingNameProblem('')).toEqual(expect.any(String));
    expect(greetingNameProblem('가'.repeat(21))).toEqual(expect.any(String));
    expect(greetingNameProblem('a\nb')).toEqual(expect.any(String));
    expect(greetingNameProblem(3)).toEqual(expect.any(String));
  });
});

describe('DashboardStore', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-'));
    file = path.join(dir, 'dashboard.json');
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('처음 get() 은 시드와 같고 파일이 생긴다', () => {
    const s = new DashboardStore(file, FORK_SEED);
    expect(s.get()).toEqual(FORK_SEED);
    expect(fs.existsSync(file)).toBe(true);
  });
  it('markLaunch: 그날 첫 실행만 true', () => {
    const s = new DashboardStore(file, FORK_SEED);
    expect(s.markLaunch('2026-12-10')).toBe(true);
    expect(s.markLaunch('2026-12-10')).toBe(false);
    expect(new DashboardStore(file, FORK_SEED).markLaunch('2026-12-10')).toBe(false);
    expect(s.markLaunch('2026-12-11')).toBe(true);
  });
  it('update 는 저장돼 새 store 로도 읽힌다', () => {
    new DashboardStore(file, FORK_SEED).update({ greetingName: '철수' });
    expect(new DashboardStore(file, FORK_SEED).get().greetingName).toBe('철수');
  });
  it('markLaunch 가 설정을 지우지 않는다', () => {
    const s = new DashboardStore(file, FORK_SEED);
    s.update({ greetingName: '철수' });
    s.markLaunch('2026-12-10');
    expect(s.get().greetingName).toBe('철수');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).lastLaunch).toBe('2026-12-10');
  });
  it('깨진 JSON 은 옆으로 치우고 시드로', () => {
    fs.writeFileSync(file, '{not json');
    const s = new DashboardStore(file, FORK_SEED);
    expect(s.get()).toEqual(FORK_SEED);
    expect(fs.readdirSync(dir).some((f) => f.includes('.broken-'))).toBe(true);
  });
  it('시드 뒤 tools 를 비우면 다시 채우지 않는다', () => {
    new DashboardStore(file, FORK_SEED).update({ tools: [] });
    expect(new DashboardStore(file, FORK_SEED).get().tools).toEqual([]);
  });
  it('시드 값은 계획대로', () => {
    expect(FORK_SEED.greetingName).toBe('영욱');
    expect(FORK_SEED.newsKeywords).toEqual(['HRD', '기업교육', '이러닝', '생성형 AI']);
    expect(FORK_SEED.show).toEqual({ work: true, personal: true });
    expect(FORK_SEED.tools.map((t) => t.name)).toEqual(['관리업무 상황판', '점검 실행']);
  });
});
