// 달력 서비스 — 주소 받기·캐시·문제 문장(주소 비노출)·지우기.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarService, checkCalendarUrl, nextCalendarHop } from '../../src/main/calendar/service';
import type { SecretKey } from '../../src/shared/types';

const dirs: string[] = [];
function tempDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-cal-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  vi.restoreAllMocks();
  while (dirs.length) fs.rmSync(dirs.pop() as string, { recursive: true, force: true });
});

const fixture = (name: string): string => fs.readFileSync(path.join(__dirname, '../fixtures/calendar', name), 'utf8');
const WORK_URL = 'https://calendar.google.com/calendar/ical/w/private-WORKSECRET/basic.ics';
const PERSONAL_URL = 'https://calendar.google.com/calendar/ical/p/private-PERSONALSECRET/basic.ics';
const DEC = { from: '2026-11-01', to: '2026-12-31' };

function setup(fetchText: (url: string) => Promise<string>, urls: Partial<Record<SecretKey, string>> = { 'calendar.work': WORK_URL, 'calendar.personal': PERSONAL_URL }) {
  const store = new Map<SecretKey, string>(Object.entries(urls) as [SecretKey, string][]);
  const secrets = {
    get: (k: SecretKey) => store.get(k),
    set: (k: SecretKey, v: string) => void store.set(k, v),
    clear: (k: SecretKey) => void store.delete(k),
  };
  const cacheDir = path.join(tempDir(), 'calendar');
  const svc = new CalendarService({ secrets, fetchText, cacheDir, now: () => new Date(2026, 11, 2, 9, 0), holidays: [{ date: '2026-12-25', name: '성탄절' }] });
  return { svc, store, cacheDir };
}

const okFetch = async (url: string): Promise<string> => (url.includes('WORKSECRET') ? fixture('work.ics') : fixture('personal.ics'));

describe('CalendarService', () => {
  it('fetches both and caches', async () => {
    const { svc, cacheDir } = setup(okFetch);
    await svc.refresh();
    expect(fs.existsSync(path.join(cacheDir, 'work.ics'))).toBe(true);
    expect(fs.existsSync(path.join(cacheDir, 'personal.ics'))).toBe(true);
    expect(svc.status().work.fetchedAt).toBeTruthy();
    const view = svc.view(DEC);
    expect(new Set(view.events.map((e) => e.kind))).toEqual(new Set(['work', 'personal']));
    expect(view.holidays).toEqual([{ date: '2026-12-25', name: '성탄절' }]);
  });

  it('keeps cache and reports problem on bad response', async () => {
    let fail = false;
    const { svc } = setup(async (u) => {
      if (fail) throw Object.assign(new Error(`HTTP 404 ${u}`), { code: 'HTTP404' });
      return okFetch(u);
    });
    await svc.refresh();
    const before = svc.view(DEC).events;
    const at = svc.status().work.fetchedAt;
    fail = true;
    await svc.refresh();
    expect(svc.view(DEC).events).toEqual(before);
    expect(svc.status().work.problem?.startsWith('달력을 받지 못했습니다')).toBe(true);
    expect(svc.status().work.fetchedAt).toBe(at);
  });

  it('html login page is a problem', async () => {
    let html = false;
    const { svc } = setup(async (u) => (html ? '<html><body>login</body></html>' : okFetch(u)));
    await svc.refresh();
    const before = svc.view(DEC).events;
    const at = svc.status().work.fetchedAt;
    html = true;
    await svc.refresh();
    expect(svc.status().work.problem).toContain('달력 형식이 아닙니다');
    expect(svc.view(DEC).events).toEqual(before);
    expect(svc.status().work.fetchedAt).toBe(at);
  });

  it('empty body is a problem and keeps cache', async () => {
    let empty = false;
    const { svc } = setup(async (u) => (empty ? '' : okFetch(u)));
    await svc.refresh();
    const before = svc.view(DEC).events;
    const at = svc.status().work.fetchedAt;
    empty = true;
    await svc.refresh();
    expect(svc.status().work.problem).toBeTruthy();
    expect(svc.view(DEC).events).toEqual(before);
    expect(svc.status().work.fetchedAt).toBe(at);
  });

  it('setUrl during an in-flight refresh fetches the new url and discards the old result', async () => {
    const NEW_URL = 'https://calendar.google.com/calendar/ical/n/private-NEWSECRET/basic.ics';
    let releaseOld: (t: string) => void = () => undefined;
    const fetched: string[] = [];
    const { svc, cacheDir } = setup(async (u) => {
      fetched.push(u);
      if (u === WORK_URL) return new Promise<string>((r) => (releaseOld = r));
      if (u === NEW_URL) return fixture('personal.ics');
      return fixture('personal.ics');
    });
    const running = svc.refresh();
    await new Promise((r) => setTimeout(r, 0));
    const p = svc.setUrl('work', NEW_URL);
    releaseOld(fixture('work.ics'));
    await running;
    const status = await p;
    expect(fetched).toContain(NEW_URL);
    expect(status.work.fetchedAt).toBeTruthy();
    expect(fs.readFileSync(path.join(cacheDir, 'work.ics'), 'utf8')).toBe(fixture('personal.ics'));
  });

  it('setUrl null during an in-flight fetch leaves no cache or status', async () => {
    let release: (t: string) => void = () => undefined;
    const { svc, cacheDir } = setup(async (u) => (u === WORK_URL ? new Promise<string>((r) => (release = r)) : fixture('personal.ics')));
    const running = svc.refresh();
    await new Promise((r) => setTimeout(r, 0));
    const status = await svc.setUrl('work', null);
    release(fixture('work.ics'));
    await running;
    expect(status.work).toEqual({ set: false });
    expect(svc.status().work).toEqual({ set: false });
    expect(fs.existsSync(path.join(cacheDir, 'work.ics'))).toBe(false);
  });

  it('problem text never contains url', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    let mode: 'fail' | 'html' = 'fail';
    const { svc } = setup(async (u) => {
      if (mode === 'fail') throw new Error(`fetch failed for ${u}`);
      return `<html>${u}</html>`;
    });
    await svc.refresh();
    mode = 'html';
    await svc.refresh();
    const all = JSON.stringify([svc.status(), warn.mock.calls, err.mock.calls, log.mock.calls]);
    expect(all).not.toContain('SECRET');
    expect(all).not.toContain('calendar.google.com');
  });

  it('unset source', async () => {
    const fetchText = vi.fn(okFetch);
    const { svc } = setup(fetchText, { 'calendar.work': WORK_URL });
    await svc.refresh();
    expect(svc.status().personal).toEqual({ set: false });
    expect(fetchText).toHaveBeenCalledTimes(1);
  });

  it('setUrl null clears secret and cache', async () => {
    const { svc, store, cacheDir } = setup(okFetch);
    await svc.refresh();
    const status = await svc.setUrl('work', null);
    expect(store.has('calendar.work')).toBe(false);
    expect(fs.existsSync(path.join(cacheDir, 'work.ics'))).toBe(false);
    expect(status.work).toEqual({ set: false });
    expect(fs.existsSync(path.join(cacheDir, 'personal.ics'))).toBe(true);
  });

  it('setUrl stores and refreshes', async () => {
    const { svc, store } = setup(okFetch, {});
    const status = await svc.setUrl('work', WORK_URL);
    expect(store.get('calendar.work')).toBe(WORK_URL);
    expect(status.work.set).toBe(true);
    expect(status.work.fetchedAt).toBeTruthy();
  });
});

describe('checkCalendarUrl', () => {
  it('rejects http, too long, control chars, non-string', () => {
    expect(checkCalendarUrl('http://calendar.google.com/x.ics')).not.toBeNull();
    expect(checkCalendarUrl('https://a.example/' + 'x'.repeat(2040))).not.toBeNull();
    expect(checkCalendarUrl('https://a.example/x\n.ics')).not.toBeNull();
    expect(checkCalendarUrl(5)).not.toBeNull();
    expect(checkCalendarUrl('')).not.toBeNull();
  });
  it('accepts a google private url; loopback http only when allowed', () => {
    expect(checkCalendarUrl('https://calendar.google.com/calendar/ical/x/private-y/basic.ics')).toBeNull();
    expect(checkCalendarUrl('http://127.0.0.1:8123/a.ics')).not.toBeNull();
    expect(checkCalendarUrl('http://127.0.0.1:8123/a.ics', true)).toBeNull();
    expect(checkCalendarUrl('http://example.com/a.ics', true)).not.toBeNull();
  });
  it('error text does not echo the url', () => {
    expect(checkCalendarUrl('http://secret-host.example/private-ABC')).not.toContain('secret-host');
  });
});

describe('nextCalendarHop', () => {
  const from = 'https://calendar.google.com/a.ics';
  it('follows https and relative locations', () => {
    expect(nextCalendarHop(from, 'https://other.example/b.ics')).toBe('https://other.example/b.ics');
    expect(nextCalendarHop(from, '/c.ics')).toBe('https://calendar.google.com/c.ics');
  });
  it('blocks http, missing and garbage locations; loopback http only when allowed', () => {
    expect(nextCalendarHop(from, 'http://other.example/b.ics')).toBeNull();
    expect(nextCalendarHop(from, null)).toBeNull();
    expect(nextCalendarHop(from, 'javascript:alert(1)')).toBeNull();
    expect(nextCalendarHop(from, 'http://127.0.0.1:9/b.ics')).toBeNull();
    expect(nextCalendarHop(from, 'http://127.0.0.1:9/b.ics', true)).toBe('http://127.0.0.1:9/b.ics');
  });
});
