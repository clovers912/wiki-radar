import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STUDY_FILE_RE, isoWeekMonday, parseBriefing } from '../../src/shared/study';
import { StudyService } from '../../src/main/study/service';

describe('parseBriefing', () => {
  it('제목·해볼 것 3개를 뽑고 엔티티를 푼다', () => {
    const r = parseBriefing('<h1>주간 트렌드&middot;AI <b>논문</b></h1><h2>이번 주 해볼 것</h2><ul><li>a</li><li>b &amp; c</li><li>d</li><li>e</li></ul><h2>트렌드</h2>');
    expect(r).toEqual({ title: '주간 트렌드·AI 논문', todo: ['a', 'b & c', 'd'] });
  });
  it('절이 없으면 todo 는 빈 배열', () => {
    expect(parseBriefing('<h1>x</h1><ul><li>a</li></ul>').todo).toEqual([]);
  });
  it('script·style 내용은 버리고 숫자 엔티티를 푼다', () => {
    const r = parseBriefing('<style>h1{}</style><h1>제목<script>alert(1)</script></h1><h3>이번 주 해볼 것</h3><ol><li>한 <i>줄</i>&#39;&#x41;&nbsp;끝</li></ol>');
    expect(r.title).toBe('제목');
    expect(r.todo).toEqual(["한 줄'A 끝"]);
  });
  it('다음 절의 목록은 가져오지 않는다', () => {
    expect(parseBriefing('<h2>이번 주 해볼 것</h2><p>없음</p><h2>다른</h2><ul><li>z</li></ul>').todo).toEqual([]);
  });
});

describe('isoWeekMonday', () => {
  it('ISO 주의 월요일', () => {
    expect(isoWeekMonday(2026, 49)).toBe('2026-11-30');
    expect(isoWeekMonday(2026, 1)).toBe('2025-12-29');
  });
});

describe('StudyService', () => {
  let dir: string;
  const html = (t: string) => `<h1>${t}</h1><h2>이번 주 해볼 것</h2><ul><li>x</li></ul>`;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const mk = (onChange: () => void = () => {}) => new StudyService({ dir: () => dir, onChange });

  it('이름 규칙', () => {
    expect(STUDY_FILE_RE.test('2026-W49.html')).toBe(true);
    expect(STUDY_FILE_RE.test('2026-W49-test.html')).toBe(false);
  });

  it('최근 5개만, test·edutest·txt 제외', () => {
    for (let w = 45; w <= 50; w++) fs.writeFileSync(path.join(dir, `2026-W${w}.html`), html('t' + w));
    fs.writeFileSync(path.join(dir, '2026-W49-test.html'), html('no'));
    fs.writeFileSync(path.join(dir, '2026-W49-edutest.html'), html('no'));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const v = mk().view();
    expect(v.items.map((i) => i.file)).toEqual(['2026-W50.html', '2026-W49.html', '2026-W48.html', '2026-W47.html', '2026-W46.html']);
    expect(v.items[1]).toMatchObject({ week: 'W49', monday: '2026-11-30', title: 't49', todo: ['x'] });
    expect(v.problem).toBeUndefined();
  });

  it('폴더 없음', () => {
    const s = new StudyService({ dir: () => path.join(dir, 'nope'), onChange() {} });
    expect(s.view()).toEqual({ items: [], problem: '스터디 폴더를 찾을 수 없습니다 — 설정' });
  });

  it('2 MiB 넘는 파일은 건너뛴다', () => {
    fs.writeFileSync(path.join(dir, '2026-W40.html'), 'a'.repeat(2 * 1024 * 1024 + 1));
    fs.writeFileSync(path.join(dir, '2026-W41.html'), html('ok'));
    expect(mk().view().items.map((i) => i.file)).toEqual(['2026-W41.html']);
  });

  it('resolve 는 폴더 안 실제 파일만', () => {
    fs.writeFileSync(path.join(dir, '2026-W49.html'), html('a'));
    fs.writeFileSync(path.join(dir, '2026-W49-test.html'), html('a'));
    const s = mk();
    expect(s.resolve('2026-W49.html')).toBe(path.join(dir, '2026-W49.html'));
    expect(s.resolve('../x.html')).toBeNull();
    expect(s.resolve('2026-W49-test.html')).toBeNull();
    expect(s.resolve('2026-W10.html')).toBeNull();
  });

  it('watch: 변경을 300ms 묶어 한 번 알린다', async () => {
    const onChange = vi.fn();
    const s = mk(onChange);
    s.watch();
    fs.writeFileSync(path.join(dir, '2026-W50.html'), html('a'));
    fs.writeFileSync(path.join(dir, '2026-W51.html'), html('b'));
    await new Promise((r) => setTimeout(r, 900));
    s.close();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
