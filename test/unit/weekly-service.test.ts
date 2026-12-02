import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WeeklyService, type WeeklyDeps } from '../../src/main/weekly/service';
import { buildSnapshot } from '../../src/main/wiki/snapshot';
import { weekOf } from '../../src/shared/weekly';

let tmp: string;
let vault: string;
let stateFile: string;
let svc: WeeklyService;
let hook: (() => void) | undefined;

const NOW = new Date(2026, 11, 10, 9, 0, 0);
const fileOf = (monday: string): string => path.join(vault, ...weekOf(monday).rel.split('/'));
const read = (monday: string): string => fs.readFileSync(fileOf(monday), 'utf8');
const put = (monday: string, text: string | Buffer): void => {
  fs.mkdirSync(path.dirname(fileOf(monday)), { recursive: true });
  fs.writeFileSync(fileOf(monday), text);
};
const make = (over: Partial<WeeklyDeps> = {}): WeeklyService =>
  new WeeklyService({
    vaultRoot: vault,
    stateFile,
    today: () => '2026-12-10',
    now: () => NOW,
    beforeWriteHook: () => hook?.(),
    ...over,
  });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-'));
  vault = path.join(tmp, 'vault');
  fs.mkdirSync(vault);
  stateFile = path.join(tmp, 'weekly-state.json');
  hook = undefined;
  svc = make();
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('view / add', () => {
  it('파일이 없으면 exists:false · add 가 파일을 만든다', () => {
    const v = svc.view('2026-12-07');
    expect(v.exists).toBe(false);
    expect(v.items).toEqual([]);
    expect(v.week.label).toBe('12월 2주차');
    const v2 = svc.add('2026-12-07', '원고 확정');
    expect(read('2026-12-07')).toBe('# 12월 2주차 (2026-12-07 ~ 2026-12-13)\n\n- [ ] 원고 확정\n');
    expect(v2.exists).toBe(true);
    expect(v2.items).toEqual([{ line: 2, text: '원고 확정', done: false }]);
    expect(v2.problem).toBeUndefined();
  });

  it('월요일이 아니면 던진다', () => {
    expect(() => svc.view('2026-12-08')).toThrow();
    expect(() => svc.add('nope', 'x')).toThrow();
  });

  it('문구 검사 실패는 문장으로 던진다', () => {
    expect(() => svc.add('2026-12-07', '')).toThrow(/[가-힣]/);
    expect(() => svc.add('2026-12-07', 'a\nb')).toThrow(/[가-힣]/);
  });

  it('마지막 체크 줄 바로 뒤에 붙인다 · 메모 줄 사이에 끼지 않는다', () => {
    put('2026-12-07', '# h\n\n- [ ] 가\n메모 하나\n- [x] 나\n\n끝 메모\n');
    svc.add('2026-12-07', '다');
    expect(read('2026-12-07')).toBe('# h\n\n- [ ] 가\n메모 하나\n- [x] 나\n- [ ] 다\n\n끝 메모\n');
  });

  it('CRLF 파일이면 CRLF 로 쓴다 · 나머지 바이트 불변', () => {
    const before = '# h\r\n\r\n- [ ] 가\r\n메모\r\n';
    put('2026-12-07', before);
    svc.add('2026-12-07', '나');
    expect(read('2026-12-07')).toBe('# h\r\n\r\n- [ ] 가\r\n- [ ] 나\r\n메모\r\n');
  });

  it('체크 줄이 없는 기존 파일은 끝에 붙인다', () => {
    put('2026-12-07', '# h\n\n메모\n');
    svc.add('2026-12-07', '가');
    expect(read('2026-12-07')).toBe('# h\n\n메모\n- [ ] 가\n');
  });
});

describe('setDone / edit / remove', () => {
  it('그 줄만 [x] 로', () => {
    put('2026-12-07', '# h\n\n- [ ] 가\n- [ ] 나\n');
    const v = svc.setDone('2026-12-07', { line: 3, text: '나' }, true);
    expect(read('2026-12-07')).toBe('# h\n\n- [ ] 가\n- [x] 나\n');
    expect(v.items[1].done).toBe(true);
    svc.setDone('2026-12-07', { line: 3, text: '나' }, false);
    expect(read('2026-12-07')).toBe('# h\n\n- [ ] 가\n- [ ] 나\n');
  });

  it('줄 번호가 밀렸어도 같은 문구 줄이 하나뿐이면 그 줄을 고친다', () => {
    put('2026-12-07', '# h\n\n새 메모\n- [ ] 가\n- [ ] 나\n');
    svc.setDone('2026-12-07', { line: 3, text: '나' }, true); // 실제는 4
    expect(read('2026-12-07')).toBe('# h\n\n새 메모\n- [ ] 가\n- [x] 나\n');
  });

  it('같은 문구가 둘 이상이거나 없으면 쓰지 않고 problem', () => {
    const body = '# h\n\n새 메모\n- [ ] 가\n- [ ] 가\n';
    put('2026-12-07', body);
    const v = svc.setDone('2026-12-07', { line: 2, text: '가' }, true);
    expect(v.problem).toBe('주간 파일이 바뀌어 그 줄을 찾지 못했습니다 — 다시 읽었습니다');
    expect(read('2026-12-07')).toBe(body);
    const v2 = svc.setDone('2026-12-07', { line: 3, text: '없는 것' }, true);
    expect(v2.problem).toBe('주간 파일이 바뀌어 그 줄을 찾지 못했습니다 — 다시 읽었습니다');
    expect(read('2026-12-07')).toBe(body);
  });

  it('edit 은 문구만 바꾸고 넘김 표시는 보존', () => {
    put('2026-12-07', '- [ ] 가 (→ 12월 3주차)\r\n- [x] 나\r\n');
    svc.edit('2026-12-07', { line: 0, text: '가' }, '  가다  ');
    expect(read('2026-12-07')).toBe('- [ ] 가다 (→ 12월 3주차)\r\n- [x] 나\r\n');
    expect(() => svc.edit('2026-12-07', { line: 1, text: '나' }, '')).toThrow();
  });

  it('remove 는 그 줄만 지운다', () => {
    put('2026-12-07', '# h\n- [ ] 가\n메모\n- [ ] 나\n');
    svc.remove('2026-12-07', { line: 1, text: '가' });
    expect(read('2026-12-07')).toBe('# h\n메모\n- [ ] 나\n');
  });

  it('덮어쓰기 전 이전 내용을 백업한다', () => {
    put('2026-12-07', '# h\n- [ ] 가\n');
    svc.setDone('2026-12-07', { line: 1, text: '가' }, true);
    const root = path.join(vault, '_todo-sync', 'backup');
    const stamps = fs.readdirSync(root);
    expect(stamps).toHaveLength(1);
    expect(stamps[0]).toMatch(/^20261210T090000/);
    const b = path.join(root, stamps[0], '_private', 'mgmt', '주간', '2026-12-2주.md');
    expect(fs.readFileSync(b, 'utf8')).toBe('# h\n- [ ] 가\n');
  });

  it('새 파일을 만들 때는 백업이 없다', () => {
    svc.add('2026-12-07', '가');
    expect(fs.existsSync(path.join(vault, '_todo-sync', 'backup'))).toBe(false);
  });
});

describe('충돌 · 바이트 보존 (Review Focus 1·2)', () => {
  it('읽은 뒤 옵시디언이 저장하면 쓰지 않고 다시 읽는다', () => {
    put('2026-12-07', '# h\n- [ ] 가\n');
    hook = () => put('2026-12-07', '# h\n- [ ] 가\n- [ ] 옵시디언에서 추가\n');
    const v = svc.setDone('2026-12-07', { line: 1, text: '가' }, true);
    expect(v.problem).toBe('주간 파일이 바뀌어 다시 읽었습니다');
    expect(read('2026-12-07')).toBe('# h\n- [ ] 가\n- [ ] 옵시디언에서 추가\n');
    expect(v.items.map((i) => i.text)).toEqual(['가', '옵시디언에서 추가']);
  });

  it('새 파일을 만드는 순간 누가 먼저 만들었어도 덮어쓰지 않는다', () => {
    hook = () => put('2026-12-07', '# 먼저 생긴 파일\n');
    const v = svc.add('2026-12-07', '가');
    expect(v.problem).toBe('주간 파일이 바뀌어 다시 읽었습니다');
    expect(read('2026-12-07')).toBe('# 먼저 생긴 파일\n');
  });

  it('BOM · CRLF · 들여쓴 하위 체크 · 메모가 섞여도 대상 줄 외 바이트 동일', () => {
    const before = '﻿# 12월 2주차\r\n\r\n- [ ] 가\r\n  - [ ] 하위 체크\r\n\t- [x] 탭 하위\r\n메모 줄  \r\n- [X] 다\r\n- [ ] 라 (→ 12월 3주차)\r\n\r\n끝';
    put('2026-12-07', before);
    svc.setDone('2026-12-07', { line: 2, text: '가' }, true);
    expect(read('2026-12-07')).toBe(before.replace('- [ ] 가\r', '- [x] 가\r'));
    // BOM 이 붙은 첫 줄이 체크 줄이어도 BOM 은 남는다
    put('2026-12-14', '﻿- [ ] 첫\r\n메모');
    svc.setDone('2026-12-14', { line: 0, text: '첫' }, true);
    expect(read('2026-12-14')).toBe('﻿- [x] 첫\r\n메모');
  });
});

describe('지난주 가져오기', () => {
  const LAST = '# 12월 1주차 (2026-11-30 ~ 2026-12-06)\n\n- [ ] 가\n- [ ] 나\n- [x] 다\n- [ ] 라 (→ 12월 1주차)\n';

  it('이번 주 view 의 carry.items 는 미완료 · 아직 안 넘긴 것', () => {
    put('2026-11-30', LAST);
    const v = svc.view('2026-12-07');
    expect(v.carry?.from.label).toBe('12월 1주차');
    expect(v.carry?.items.map((i) => i.text)).toEqual(['가', '나']);
  });

  it('2주 비운 뒤도 찾고 9주 전 파일은 찾지 않는다', () => {
    put('2026-11-16', '- [ ] 옛것\n');
    expect(svc.view('2026-12-07').carry?.items.map((i) => i.text)).toEqual(['옛것']);
    fs.rmSync(fileOf('2026-11-16'));
    put('2026-10-05', '- [ ] 너무 옛것\n'); // 9주 전
    expect(svc.view('2026-12-07').carry).toBeNull();
    put('2026-10-12', '- [ ] 8주 전\n');
    expect(svc.view('2026-12-07').carry?.items.map((i) => i.text)).toEqual(['8주 전']);
  });

  it('이번 주가 아닌 주의 view 는 carry:null', () => {
    put('2026-11-30', LAST);
    expect(svc.view('2026-11-30').carry).toBeNull();
    expect(svc.view('2026-12-14').carry).toBeNull();
    expect(svc.view('2026-11-23').carry).toBeNull();
  });

  it('미완료가 없으면 carry:null', () => {
    put('2026-11-30', '- [x] 끝\n- [ ] 넘김 (→ 12월 2주차)\n');
    expect(svc.view('2026-12-07').carry).toBeNull();
  });

  it('carry 는 이번 주 첫 체크 줄 앞에 넣고 지난주 줄 끝에 표시를 남긴다', () => {
    put('2026-11-30', LAST);
    put('2026-12-07', '# 12월 2주차 (2026-12-07 ~ 2026-12-13)\n\n메모\n- [ ] 기존\n');
    const v = svc.carry('2026-12-07', [{ line: 2, text: '가' }]);
    expect(read('2026-12-07')).toBe('# 12월 2주차 (2026-12-07 ~ 2026-12-13)\n\n메모\n- [ ] 가\n- [ ] 기존\n');
    expect(read('2026-11-30')).toBe(LAST.replace('- [ ] 가\n', '- [ ] 가 (→ 12월 2주차)\n'));
    expect(v.carry?.items.map((i) => i.text)).toEqual(['나']);
    expect(v.problem).toBeUndefined();
  });

  it('이번 주 파일이 없으면 머리와 함께 만든다 · 여러 개는 순서대로', () => {
    put('2026-11-30', LAST);
    svc.carry('2026-12-07', [
      { line: 2, text: '가' },
      { line: 3, text: '나' },
    ]);
    expect(read('2026-12-07')).toBe('# 12월 2주차 (2026-12-07 ~ 2026-12-13)\n\n- [ ] 가\n- [ ] 나\n');
    expect(svc.view('2026-12-07').carry).toBeNull();
  });

  it('지난주 줄을 못 찾으면 아무것도 쓰지 않는다', () => {
    put('2026-11-30', LAST);
    const v = svc.carry('2026-12-07', [{ line: 2, text: '없는 것' }]);
    expect(v.problem).toMatch(/[가-힣]/);
    expect(fs.existsSync(fileOf('2026-12-07'))).toBe(false);
    expect(read('2026-11-30')).toBe(LAST);
  });

  it('지난주 파일에 표시를 못 남기면 problem', () => {
    put('2026-11-30', LAST);
    let n = 0;
    hook = () => {
      // 두 번째 쓰기(지난주 파일) 직전에 지난주 파일을 바꾼다
      if (++n === 2) put('2026-11-30', LAST + '- [ ] 옵시디언이 추가\n');
    };
    const v = svc.carry('2026-12-07', [{ line: 2, text: '가' }]);
    expect(v.problem).toBe('지난주 파일에 넘김 표시를 남기지 못했습니다');
    expect(read('2026-12-07')).toContain('- [ ] 가');
  });

  it('hideCarry — 그 주 동안만 숨김 · 위키 파일 불변', () => {
    put('2026-11-30', LAST);
    const v = svc.hideCarry('2026-12-07');
    expect(v.carry).toBeNull();
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8'))).toEqual({ hiddenWeek: '2026-12-2' });
    expect(read('2026-11-30')).toBe(LAST);
    expect(svc.view('2026-12-07').carry).toBeNull();
    // 다음 주가 되면 다시 보인다
    put('2026-12-07', '- [ ] 이번 주 미완료\n');
    const next = make({ today: () => '2026-12-15' });
    expect(next.view('2026-12-14').carry?.items.map((i) => i.text)).toEqual(['이번 주 미완료']);
  });

  it('상태 파일이 깨져 있어도 숨김 없음으로 본다', () => {
    put('2026-11-30', LAST);
    fs.writeFileSync(stateFile, '{깨짐');
    expect(svc.view('2026-12-07').carry).not.toBeNull();
  });
});

describe('할 일 화면에 안 잡힌다(설계 §5.3)', () => {
  it('buildSnapshot 의 tasks 에 주간 파일의 체크 줄이 없다', () => {
    put('2026-12-07', '# 12월 2주차\n\n- [ ] 주간 전용 할 일 가나다\n- [x] 끝낸 주간 일\n');
    fs.mkdirSync(path.join(vault, '_private', 'mgmt'), { recursive: true });
    fs.writeFileSync(path.join(vault, '_private', 'mgmt', '내 할 일.md'), '- [ ] 진짜 할 일 #내할일\n');
    const snap = buildSnapshot({ wikiRoot: vault, today: '2026-12-10', holidays: [] });
    const texts = JSON.stringify(snap.tasks);
    expect(texts).toContain('진짜 할 일');
    expect(texts).not.toContain('주간 전용 할 일');
    expect(texts).not.toContain('끝낸 주간 일');
  });
});

describe('쓰기 안전(리뷰 반영)', () => {
  it('UTF-8 이 아닌 주간 파일은 고치지 않고 이유를 돌려준다', () => {
    const bad = Buffer.concat([Buffer.from('# 12월 2주차\n\n- [ ] 가\n', 'utf8'), Buffer.from([0xc7, 0xd1, 0x0a])]);
    put('2026-12-07', bad);
    const v = svc.setDone('2026-12-07', { line: 2, text: '가' }, true);
    expect(v.problem).toMatch(/UTF-8/);
    expect(fs.readFileSync(fileOf('2026-12-07')).equals(bad)).toBe(true);
  });

  it('첫 줄이 BOM 붙은 체크 줄이면 가져온 줄 앞으로 BOM 이 옮겨 가 파일 맨 앞에 남는다', () => {
    put('2026-11-30', '# 12월 1주차\n\n- [ ] 남은 일\n');
    put('2026-12-07', '\uFEFF- [ ] 이번 일\n');
    svc.carry('2026-12-07', [{ line: 2, text: '남은 일' }]);
    const t = read('2026-12-07');
    expect(t.startsWith('\uFEFF- [ ] 남은 일')).toBe(true);
    expect(t.indexOf('\uFEFF', 1)).toBe(-1);
  });
});
