// 활성 창 읽기(3단계 명세 §2) — koffi 로 Win32 를 부른다. koffi 는 미리 빌드된 바이너리라 설치 때 컴파일이 없다.
// koffi 는 index.ts 의 loadKoffi 로 받는다(설치본은 resources/koffi, 개발은 node_modules — 알림 보류 감지와 같은 로더).
// 불러오지 못하면(다른 OS 등) null 을 돌려주고 맥락 리콜만 꺼진다.
// 창 제목은 돌려주기만 하고 어디에도 남기지 않는다(경고 문장에도 넣지 않는다).

export interface WindowSample {
  /** 창 핸들(문자열) */
  hwnd: string;
  pid: number;
  /** 실행 파일 전체 경로(못 읽으면 '') */
  exe: string;
  title: string;
}

export type WindowReader = () => WindowSample | null;

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TITLE_CHARS = 512;
const PATH_CHARS = 1024;

/** UTF-16 버퍼에서 앞의 n 글자를 문자열로 */
function utf16(buf: Uint16Array, n: number): string {
  return String.fromCharCode(...buf.subarray(0, Math.max(0, Math.min(n, buf.length))));
}

export function createWin32WindowReader(loadKoffi: () => unknown, warn: (message: string) => void = () => undefined): WindowReader | null {
  if (process.platform !== 'win32') return null;
  try {
    const mod = loadKoffi() as { default?: typeof import('koffi') } & typeof import('koffi');
    const koffi = mod.default ?? mod;
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
    const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void *hWnd, _Out_ uint16_t *lpString, int nMaxCount)');
    const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)');
    const OpenProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t dwDesiredAccess, bool bInheritHandle, uint32_t dwProcessId)');
    const QueryFullProcessImageNameW = kernel32.func(
      'bool __stdcall QueryFullProcessImageNameW(void *hProcess, uint32_t dwFlags, _Out_ uint16_t *lpExeName, _Inout_ uint32_t *lpdwSize)',
    );
    const CloseHandle = kernel32.func('bool __stdcall CloseHandle(void *hObject)');

    return () => {
      const hwnd = GetForegroundWindow() as unknown;
      if (!hwnd) return null;
      const titleBuf = new Uint16Array(TITLE_CHARS);
      const len = GetWindowTextW(hwnd, titleBuf, TITLE_CHARS) as number;
      const pidOut = [0];
      GetWindowThreadProcessId(hwnd, pidOut);
      const pid = pidOut[0] ?? 0;
      let exe = '';
      const handle = pid ? (OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) as unknown) : null;
      if (handle) {
        try {
          const pathBuf = new Uint16Array(PATH_CHARS);
          const size = [PATH_CHARS];
          if (QueryFullProcessImageNameW(handle, 0, pathBuf, size)) exe = utf16(pathBuf, size[0] ?? 0);
        } finally {
          CloseHandle(handle);
        }
      }
      return { hwnd: String(koffi.address(hwnd)), pid, exe, title: utf16(titleBuf, len) };
    };
  } catch (err) {
    warn(`활성 창을 읽을 수 없어 맥락 리콜을 끕니다 (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}
