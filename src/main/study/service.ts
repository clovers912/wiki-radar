// 스터디 브리핑 폴더 읽기·감시. electron 을 쓰지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import {
  STUDY_FILE_RE, STUDY_MAX_BYTES, STUDY_MAX_ITEMS, isoWeekMonday, parseBriefing,
  type StudyItem, type StudyView,
} from '../../shared/study';

export const STUDY_MISSING = '스터디 폴더를 찾을 수 없습니다 — 설정';
const DEBOUNCE_MS = 300;

export class StudyService {
  private watcher: fs.FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private deps: { dir(): string; onChange(): void }) {}

  private listFiles(dir: string): string[] | null {
    try {
      if (!fs.statSync(dir).isDirectory()) return null;
      return fs.readdirSync(dir).filter((f) => STUDY_FILE_RE.test(f)).sort().reverse();
    } catch {
      return null;
    }
  }

  view(): StudyView {
    const dir = this.deps.dir();
    const files = this.listFiles(dir);
    if (!files) return { items: [], problem: STUDY_MISSING };
    const items: StudyItem[] = [];
    for (const file of files) {
      if (items.length >= STUDY_MAX_ITEMS) break;
      try {
        const full = path.join(dir, file);
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > STUDY_MAX_BYTES) continue;
        const { title, todo } = parseBriefing(fs.readFileSync(full, 'utf8'));
        const year = Number(file.slice(0, 4));
        const week = Number(file.slice(6, 8));
        items.push({ file, week: `W${file.slice(6, 8)}`, monday: isoWeekMonday(year, week), title, todo });
      } catch {
        /* 읽을 수 없는 파일은 건너뛴다 */
      }
    }
    return { items };
  }

  /** 폴더 안에 실제로 있는 브리핑 파일의 경로. 아니면 null. */
  resolve(file: string): string | null {
    if (typeof file !== 'string' || !STUDY_FILE_RE.test(file)) return null;
    const dir = this.deps.dir();
    try {
      const full = path.join(dir, file);
      if (!fs.statSync(full).isFile()) return null;
      if (path.dirname(fs.realpathSync(full)) !== fs.realpathSync(dir)) return null;
      return full;
    } catch {
      return null;
    }
  }

  watch(): void {
    this.close();
    try {
      this.watcher = fs.watch(this.deps.dir(), { persistent: false }, () => {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.timer = null; this.deps.onChange(); }, DEBOUNCE_MS);
      });
      this.watcher.on('error', () => this.close());
    } catch {
      this.watcher = null; // 폴더가 없으면 감시하지 않는다(설정 변경 뒤 다시 watch)
    }
  }

  close(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.watcher?.close();
    this.watcher = null;
  }
}
