// 대시보드 설정 저장소(<데이터 폴더>/dashboard.json). electron 을 import 하지 않는다.
// 파일이 없으면 시드를 써 넣고(이후 시드는 다시 안 씀), 깨진 파일은 옆으로 치우고 시드로 시작한다.
import fs from 'node:fs';
import type { DashboardSettings, ToolEntry } from '../../shared/dashboard';
import { setAsideBroken, writeJsonAtomic } from '../queue';

export const FORK_SEED: DashboardSettings = {
  greetingName: '영욱',
  newsKeywords: ['HRD', '기업교육', '이러닝', '생성형 AI'],
  studyDir: 'D:\\윤영욱\\다운로드\\윤영욱2\\00_AILAB\\05_개인\\STUDY\\AI논문브리핑\\briefings',
  tools: [
    { id: 'seed-web', name: '관리업무 상황판', path: 'D:\\윤영욱\\다운로드\\윤영욱2\\00_AILAB\\웹실행.bat' },
    { id: 'seed-check', name: '점검 실행', path: 'D:\\윤영욱\\다운로드\\윤영욱2\\00_AILAB\\점검실행.bat' },
  ],
  show: { work: true, personal: true },
};

interface StoredFile extends DashboardSettings { lastLaunch?: string }

function clone(s: DashboardSettings): DashboardSettings {
  return JSON.parse(JSON.stringify(s)) as DashboardSettings;
}

/** 읽은 JSON 을 설정 모양으로 맞춘다 — 빠진 칸만 시드로 채운다. 모양이 아예 다르면 null */
function normalize(raw: unknown, seed: DashboardSettings): StoredFile | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const tools: ToolEntry[] = Array.isArray(o.tools)
    ? o.tools.filter((t): t is ToolEntry => {
        const e = t as Record<string, unknown> | null;
        return !!e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.path === 'string';
      }).map((t) => ({ id: t.id, name: t.name, path: t.path }))
    : seed.tools;
  const show = (o.show ?? {}) as Record<string, unknown>;
  const out: StoredFile = {
    greetingName: typeof o.greetingName === 'string' ? o.greetingName : seed.greetingName,
    newsKeywords:
      Array.isArray(o.newsKeywords) && o.newsKeywords.every((k) => typeof k === 'string')
        ? [...new Set(o.newsKeywords as string[])]
        : seed.newsKeywords,
    studyDir: typeof o.studyDir === 'string' ? o.studyDir : seed.studyDir,
    tools,
    show: {
      work: typeof show.work === 'boolean' ? show.work : seed.show.work,
      personal: typeof show.personal === 'boolean' ? show.personal : seed.show.personal,
    },
  };
  if (typeof o.lastLaunch === 'string') out.lastLaunch = o.lastLaunch;
  return out;
}

export class DashboardStore {
  private data: StoredFile;

  constructor(private readonly file: string, private readonly seed: DashboardSettings) {
    this.data = this.load();
  }

  private load(): StoredFile {
    let text: string | null = null;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    if (text !== null) {
      let parsed: StoredFile | null = null;
      try {
        parsed = normalize(JSON.parse(text), this.seed);
      } catch {
        parsed = null;
      }
      if (parsed) return parsed;
      setAsideBroken(this.file, 'move');
    }
    const fresh: StoredFile = clone(this.seed);
    writeJsonAtomic(this.file, fresh);
    return fresh;
  }

  private settingsOf(): DashboardSettings {
    const { lastLaunch: _ignored, ...rest } = this.data;
    void _ignored;
    return clone(rest);
  }

  get(): DashboardSettings {
    return this.settingsOf();
  }

  update(patch: Partial<DashboardSettings>): DashboardSettings {
    const next: StoredFile = { ...this.data };
    if (patch.greetingName !== undefined) next.greetingName = patch.greetingName;
    if (patch.newsKeywords !== undefined) next.newsKeywords = [...patch.newsKeywords];
    if (patch.studyDir !== undefined) next.studyDir = patch.studyDir;
    if (patch.tools !== undefined) next.tools = patch.tools.map((t) => ({ ...t }));
    if (patch.show !== undefined) next.show = { ...patch.show };
    writeJsonAtomic(this.file, next);
    this.data = next;
    return this.settingsOf();
  }

  /** 그날 첫 실행이면 true (마지막 실행 날짜는 같은 파일의 lastLaunch) */
  markLaunch(today: string): boolean {
    if (this.data.lastLaunch === today) return false;
    const next: StoredFile = { ...this.data, lastLaunch: today };
    writeJsonAtomic(this.file, next);
    this.data = next;
    return true;
  }
}
