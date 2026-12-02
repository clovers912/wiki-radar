// 업무딸깍 — 등록한 툴 실행. electron 을 import 하지 않는다(openPath·spawn 은 주입).
import type { spawn as nodeSpawn } from 'node:child_process';
import path from 'node:path';
import { TOOL_EXTS } from '../../shared/dashboard';

export type LaunchSpec =
  | { kind: 'spawn'; command: string; args: string[]; cwd: string; verbatim?: boolean }
  | { kind: 'open'; path: string };

const PATH_MAX = 1024;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;

function extOf(p: string): string {
  return path.win32.extname(p).toLowerCase();
}

/** 허용 확장자가 아니면 null */
export function launchSpecOf(toolPath: string): LaunchSpec | null {
  const ext = extOf(toolPath);
  const cwd = path.win32.dirname(toolPath);
  switch (ext) {
    case '.exe': return { kind: 'spawn', command: toolPath, args: [], cwd };
    case '.bat':
    // cmd 는 & ( ) 를 명령 구분으로 읽는다 — /s /c ""경로"" 를 그대로(verbatim) 넘겨야 「R&D」 폴더도 한 경로로 실행된다
    case '.cmd': return { kind: 'spawn', command: 'cmd.exe', args: ['/d', '/s', '/c', `""${toolPath}""`], cwd, verbatim: true };
    case '.ps1': return { kind: 'spawn', command: 'powershell.exe', args: ['-NoProfile', '-File', toolPath], cwd };
    case '.lnk': return { kind: 'open', path: toolPath };
    default: return null;
  }
}

/** 툴 경로 검사 — 문제가 있으면 한국어 문장, 없으면 null */
export function toolPathProblem(p: unknown): string | null {
  if (typeof p !== 'string' || p === '') return '툴 경로가 비어 있습니다';
  if (p.length > PATH_MAX) return `툴 경로는 ${PATH_MAX}자까지입니다`;
  if (CONTROL_RE.test(p)) return '툴 경로에 제어 문자는 쓸 수 없습니다';
  if (!path.win32.isAbsolute(p)) return '툴 경로는 전체 경로여야 합니다';
  if (!(TOOL_EXTS as readonly string[]).includes(extOf(p))) return `허용 확장자는 ${TOOL_EXTS.join(' ')} 입니다`;
  // 따옴표 안에서도 cmd 가 %이름% 을 펼치고 ^ " 는 인용을 깬다
  if ((extOf(p) === '.bat' || extOf(p) === '.cmd') && /[%^"]/.test(p)) return '배치 파일 경로에 % ^ " 는 쓸 수 없습니다 — 폴더나 파일 이름을 바꿔 주세요';
  return null;
}

export interface LaunchDeps {
  spawn: typeof nodeSpawn;
  openPath(p: string): Promise<string>;
}

/** 실행하고 끝을 기다리지 않는다. 시작 못 하면 거부 */
export async function launchTool(spec: LaunchSpec, deps: LaunchDeps): Promise<void> {
  if (spec.kind === 'open') {
    const err = await deps.openPath(spec.path);
    if (err) throw new Error(err);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = deps.spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      ...(spec.verbatim ? { windowsVerbatimArguments: true } : {}),
    });
    // 시작 실패(ENOENT 등)는 error 이벤트로 온다 — 비동기이므로 한 틱 뒤에 성공으로 본다
    child.once('error', reject);
    child.unref();
    setTimeout(resolve, 0);
  });
}
