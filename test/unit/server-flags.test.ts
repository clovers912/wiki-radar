// 서버 읽음 상태·메일함 스냅숏(포크, 2026-12-02) — 수집기가 쓴 server-flags.json 을 읽어 안 읽음·메일함을 그룹웨어와 맞춘다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareFolderLabels, folderLabel, parseServerFlags, ServerFlagsReader } from '../../src/main/mail/serverFlags';
import { mailFlags } from '../../src/main/mail/mailState';
import { mailKeyOf } from '../../src/main/wiki/mailIndex';

const snap = (mails: unknown[], since = '2026-11-02') => JSON.stringify({ version: 1, at: '2026-12-02T17:00:00+09:00', since, folders: [], mails });

describe('parseServerFlags', () => {
  it('Message-ID 를 앱 메일 키로 바꾸고, 여러 폴더에 있으면 폴더를 모으고 하나라도 읽었으면 읽음', () => {
    const f = parseServerFlags(
      snap([
        { mid: '<A@x>', folder: 'Sent', seen: true },
        { mid: '<a@x>', folder: 'INBOX', seen: false },
        { mid: '<b@x>', folder: 'INBOX/도입/알엠피', seen: false },
        { mid: '', folder: 'INBOX', seen: false },
        { mid: '<c@x>', folder: 'INBOX', seen: 'yes' },
      ]),
    )!;
    expect(f.byKey.size).toBe(2);
    expect(f.byKey.get(mailKeyOf('a@x', undefined, ''))).toEqual({ folders: ['Sent', 'INBOX'], seen: true });
    expect(f.byKey.get(mailKeyOf('b@x', undefined, ''))).toEqual({ folders: ['INBOX/도입/알엠피'], seen: false });
    expect(f.sinceMs).toBe(new Date(2026, 10, 2).getTime());
  });
  it('모양이 틀리면 null', () => {
    expect(parseServerFlags('{')).toBeNull();
    expect(parseServerFlags(JSON.stringify({ version: 2, at: 'x', since: '2026-11-02', mails: [] }))).toBeNull();
    expect(parseServerFlags(JSON.stringify({ version: 1, at: 'x', since: '11/02', mails: [] }))).toBeNull();
  });
  it('읽는 쪽은 파일이 바뀔 때만 다시 읽고, 없으면 null', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-flags-'));
    const file = path.join(dir, 'server-flags.json');
    const r = new ServerFlagsReader(file);
    expect(r.current()).toBeNull();
    fs.writeFileSync(file, snap([{ mid: '<a@x>', folder: 'INBOX', seen: true }]));
    expect(r.current()?.byKey.size).toBe(1);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(r.current()).toBeNull();
  });
});

describe('메일함 이름·순서', () => {
  it('INBOX → 받은편지함 · 그 아래는 INBOX/ 를 뗀 경로 · Sent → 보낸편지함', () => {
    expect(folderLabel('INBOX')).toBe('받은편지함');
    expect(folderLabel('INBOX/도입/알엠피')).toBe('도입/알엠피');
    expect(folderLabel('Sent')).toBe('보낸편지함');
    expect(folderLabel('회신완료')).toBe('회신완료');
  });
  it('받은편지함 → 그 아래(가나다) → 보낸편지함 → 옛 분류', () => {
    const names = ['_미분류', '보낸편지함', '제휴/롯데', '받은편지함', '도입/알엠피'];
    expect(names.sort(compareFolderLabels)).toEqual(['받은편지함', '도입/알엠피', '제휴/롯데', '보낸편지함', '_미분류']);
  });
});

describe('mailFlags — 서버 읽음 상태와 맞춤', () => {
  const baseline = new Date('2026-11-01T00:00:00+09:00').getTime();
  const since = new Date('2026-11-02T00:00:00+09:00').getTime();
  const mail = { mine: false, muted: false, dateMs: new Date('2026-12-01T09:00:00+09:00').getTime() };
  it('스냅숏에 있으면 서버 읽음 여부를 따른다', () => {
    expect(mailFlags(mail, undefined, baseline, { sinceMs: since, seen: true }).unread).toBe(false);
    expect(mailFlags(mail, undefined, baseline, { sinceMs: since, seen: false }).unread).toBe(true);
  });
  it('기간보다 오래된 메일은 읽음 · 기간 안인데 스냅숏에 없으면 받을 때 상태', () => {
    const old = { ...mail, dateMs: new Date('2026-10-20T09:00:00+09:00').getTime() };
    expect(mailFlags(old, undefined, baseline - 30 * 86_400_000, { sinceMs: since }).unread).toBe(false);
    expect(mailFlags({ ...mail, serverSeen: true }, undefined, baseline, { sinceMs: since }).unread).toBe(false);
    expect(mailFlags({ ...mail, serverSeen: false }, undefined, baseline, { sinceMs: since }).unread).toBe(true);
  });
  it('앱에서 직접 한 표시가 먼저다', () => {
    expect(mailFlags(mail, { read: '2026-12-02T10:00:00Z' }, baseline, { sinceMs: since, seen: false }).unread).toBe(false);
    expect(mailFlags(mail, { unread: '2026-12-02T10:00:00Z' }, baseline, { sinceMs: since, seen: true }).unread).toBe(true);
  });
  it('스냅숏이 없으면 예전 규칙', () => {
    expect(mailFlags({ ...mail, serverSeen: true }, undefined, baseline).unread).toBe(true);
  });
});
