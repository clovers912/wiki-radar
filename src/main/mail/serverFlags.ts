// 서버 읽음 상태·메일함 스냅숏(포크, 2026-12-02 소유자 요청 「그룹웨어와 맞춰 달라」).
// 메일 수집기(tools/mail-collector/mailcollector/flags.py)가 데이터 폴더에 쓰는 server-flags.json 을 읽기만 한다.
// 앱은 이것으로 「안 읽음」과 메일함 이름을 그룹웨어와 맞춘다. 서버로 무엇도 보내지 않는다(앱에서 읽어도 서버는 그대로).
// electron 을 import 하지 않는다.
import fs from 'node:fs';
import type { MailKey } from '../../shared/types';
import { cleanMessageId } from '../wiki/mail';
import { mailKeyOf } from '../wiki/mailIndex';

export const SERVER_FLAGS_FILE = 'server-flags.json';
/** 너무 큰 파일은 읽지 않는다(30일 메일 수만 통이어도 수 MB 안쪽) */
export const SERVER_FLAGS_MAX_BYTES = 16 * 1024 * 1024;

/** 한 메일의 서버 상태 — 같은 Message-ID 가 여러 폴더에 있으면 폴더가 여럿(보낸편지함 + 받은편지함 등) */
export interface ServerMailState {
  folders: string[];
  /** 어느 폴더에서든 읽었으면 읽음 */
  seen: boolean;
}

export interface ServerFlags {
  /** 스냅숏을 만든 때(ISO) — 바뀌었는지 보는 데 쓴다 */
  at: string;
  /** 이 시각 이후 메일만 스냅숏에 들어 있다(로컬 자정) */
  sinceMs: number;
  byKey: ReadonlyMap<MailKey, ServerMailState>;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 파일 내용 → 스냅숏. 모양이 틀리면 null(지난 동작 — 앱 안 읽음 규칙 — 으로 돌아간다) */
export function parseServerFlags(text: string): ServerFlags | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || typeof r.at !== 'string' || typeof r.since !== 'string' || !Array.isArray(r.mails)) return null;
  const d = DATE_RE.exec(r.since);
  if (!d) return null;
  const sinceMs = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])).getTime();
  if (!Number.isFinite(sinceMs)) return null;
  const byKey = new Map<MailKey, ServerMailState>();
  for (const m of r.mails) {
    if (!m || typeof m !== 'object') continue;
    const { mid, folder, seen } = m as Record<string, unknown>;
    if (typeof folder !== 'string' || folder === '' || folder.length > 300 || typeof seen !== 'boolean') continue;
    const id = cleanMessageId(mid);
    if (!id) continue;
    const key = mailKeyOf(id, undefined, '');
    const cur = byKey.get(key);
    if (cur) {
      if (!cur.folders.includes(folder)) cur.folders.push(folder);
      cur.seen = cur.seen || seen;
    } else {
      byKey.set(key, { folders: [folder], seen });
    }
  }
  return { at: r.at, sinceMs, byKey };
}

/** 파일이 바뀔 때만 다시 읽는다(크기·수정 시각). 없거나 못 읽으면 null */
export class ServerFlagsReader {
  private stamp = '';
  private value: ServerFlags | null = null;

  constructor(private readonly file: string) {}

  current(): ServerFlags | null {
    let st: fs.Stats;
    try {
      st = fs.statSync(this.file);
    } catch {
      this.stamp = '';
      this.value = null;
      return null;
    }
    if (!st.isFile() || st.size > SERVER_FLAGS_MAX_BYTES) return null;
    const stamp = `${st.size}|${st.mtimeMs}`;
    if (stamp === this.stamp) return this.value;
    try {
      this.value = parseServerFlags(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.value = null;
    }
    this.stamp = stamp;
    return this.value;
  }
}

/** 그룹웨어 폴더 이름을 화면 이름으로 — INBOX → 받은편지함, 그 아래는 「INBOX/」를 뗀 경로, Sent → 보낸편지함 */
export function folderLabel(imapFolder: string): string {
  const f = imapFolder.trim();
  if (/^inbox$/i.test(f)) return '받은편지함';
  const sub = /^inbox[/.](.+)$/i.exec(f);
  if (sub) return sub[1];
  if (/^(sent|sent messages|sent items|보낸 ?편지함)$/i.test(f)) return '보낸편지함';
  return f;
}

/**
 * 메일함 목록 순서 — 그룹웨어처럼 받은편지함 → 그 아래 폴더(가나다) → 보낸편지함 → 그 밖(옛 분류 「_」 이름 등)
 */
export function compareFolderLabels(a: string, b: string): number {
  const rank = (n: string): number => (n === '받은편지함' ? 0 : n === '보낸편지함' ? 2 : n.startsWith('_') ? 3 : 1);
  return rank(a) - rank(b) || a.localeCompare(b, 'ko');
}
