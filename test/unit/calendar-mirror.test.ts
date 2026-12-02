import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CalEvent } from '../../src/shared/calendar';
import { MIRROR_REL, mirrorRange, renderMirror, writeMirror } from '../../src/main/calendar/mirror';

const ev = (p: Partial<CalEvent> & { title: string; start: string }): CalEvent => ({
  id: `${p.kind ?? 'work'}:${p.title}:${p.start}`, uid: p.title, kind: 'work', end: p.start, recurring: false, ...p,
});
const range = { from: '2026-11-01', to: '2027-03-31' };

let tmp: string;
let vault: string;
let stateFile: string;
const file = (): string => path.join(vault, ...MIRROR_REL.split('/'));
const NOW = new Date(2026, 11, 14, 9, 0, 0);
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-mirror-'));
  vault = path.join(tmp, 'vault');
  fs.mkdirSync(vault);
  stateFile = path.join(tmp, 'mirror-state.json');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('mirrorRange', () => {
  it('지난달 1일 ~ 석 달 뒤 말일', () => {
    expect(mirrorRange('2026-12-14')).toEqual(range);
    expect(mirrorRange('2026-01-31')).toEqual({ from: '2025-12-01', to: '2026-04-30' });
  });
});

describe('renderMirror', () => {
  it('고정 형식 · 날짜→시각→제목 순 · | 와 줄바꿈은 공백', () => {
    const text = renderMirror(
      [
        ev({ title: '연말 마감 주간', start: '2026-12-30', end: '2027-01-02' }),
        ev({ title: '[법정필수] 촬영', start: '2026-12-16', time: '14:00' }),
        ev({ title: '뉴스레터 배포', start: '2026-12-15' }),
        ev({ title: '가|나\n다', start: '2026-12-15', kind: 'personal' }),
      ],
      range,
      '2026-12-14T09:00',
    );
    expect(text).toBe(
      [
        '# 달력 (자동 생성)',
        '',
        '> 자동 생성 — 고치지 말 것. 정본은 구글 캘린더(업무 · 개인). 범위 2026-11-01 ~ 2027-03-31 · 생성 2026-12-14T09:00',
        '',
        '- 2026-12-15 | 개인 | 가 나 다',
        '- 2026-12-15 | 업무 | 뉴스레터 배포',
        '- 2026-12-16 14:00 | 업무 | [법정필수] 촬영',
        '- 2026-12-30~2027-01-02 | 업무 | 연말 마감 주간',
        '',
      ].join('\n'),
    );
  });
});

describe('writeMirror', () => {
  const text = (extra = '', at = '2026-12-14T09:00'): string =>
    renderMirror([ev({ title: '뉴스레터 배포' + extra, start: '2026-12-15' })], range, at);

  it('없으면 만들고 상태 파일에 해시', () => {
    expect(writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW })).toEqual({ written: true });
    expect(fs.readFileSync(file(), 'utf8')).toBe(text());
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8')).hash).toMatch(/^[0-9a-f]{40,}$/);
  });

  it('내용이 같으면(생성 시각만 달라도) 다시 쓰지 않는다', () => {
    writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    const past = new Date(2020, 0, 1);
    fs.utimesSync(file(), past, past);
    const r = writeMirror({ vaultRoot: vault, stateFile, text: text('', '2026-12-14T09:10'), now: NOW });
    expect(r).toEqual({ written: false });
    expect(fs.statSync(file()).mtimeMs).toBe(past.getTime());
  });

  it('손으로 고친 흔적이 있으면 덮어쓰지 않는다', () => {
    writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    fs.appendFileSync(file(), '- 손으로 쓴 줄\n');
    const before = fs.readFileSync(file(), 'utf8');
    const r = writeMirror({ vaultRoot: vault, stateFile, text: text('2'), now: NOW });
    expect(r).toEqual({ written: false, problem: '달력.md 를 손으로 고친 흔적이 있어 덮어쓰지 않았습니다' });
    expect(fs.readFileSync(file(), 'utf8')).toBe(before);
  });

  it('상태 없이 이미 있는 파일도 덮어쓰지 않는다', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), '내 메모\n');
    const r = writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    expect(r.written).toBe(false);
    expect(r.problem).toBeTruthy();
    expect(fs.readFileSync(file(), 'utf8')).toBe('내 메모\n');
  });

  it('갱신 전에 이전 내용을 백업한다', () => {
    writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    const old = fs.readFileSync(file(), 'utf8');
    expect(writeMirror({ vaultRoot: vault, stateFile, text: text('2'), now: NOW })).toEqual({ written: true });
    const bak = path.join(vault, '_todo-sync', 'backup', '20261214T090000', '_private', 'mgmt', '달력.md');
    expect(fs.readFileSync(bak, 'utf8')).toBe(old);
    expect(fs.readFileSync(file(), 'utf8')).toContain('뉴스레터 배포2');
  });

  it('파일은 새 내용인데 상태만 옛 해시면 복구한다(쓰기 중 끊김)', () => {
    writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    fs.writeFileSync(file(), text('2'));
    const r = writeMirror({ vaultRoot: vault, stateFile, text: text('2'), now: NOW });
    expect(r).toEqual({ written: false });
    // 복구 뒤에는 정상 갱신이 된다
    expect(writeMirror({ vaultRoot: vault, stateFile, text: text('3'), now: NOW })).toEqual({ written: true });
  });

  it('읽은 뒤 쓰기 직전에 파일이 바뀌면 덮어쓰지 않는다', () => {
    writeMirror({ vaultRoot: vault, stateFile, text: text(), now: NOW });
    const r = writeMirror({
      vaultRoot: vault, stateFile, text: text('2'), now: NOW,
      beforeWriteHook: () => fs.appendFileSync(file(), '- 옵시디언 저장\n'),
    });
    expect(r).toEqual({ written: false, problem: '달력.md 를 손으로 고친 흔적이 있어 덮어쓰지 않았습니다' });
    expect(fs.readFileSync(file(), 'utf8')).toContain('옵시디언 저장');
    expect(fs.readFileSync(file(), 'utf8')).not.toContain('뉴스레터 배포2');
  });
});
