import { describe, expect, it, vi } from 'vitest';
import { launchSpecOf, launchTool, toolPathProblem } from '../../src/main/dashboard/tools';

describe('launchSpecOf', () => {
  it('.bat · .cmd → cmd.exe /d /s /c ""경로"" 를 그대로(R&D 같은 폴더가 둘로 쪼개지지 않게)', () => {
    expect(launchSpecOf('D:\\a b\\웹실행.bat')).toEqual({ kind: 'spawn', command: 'cmd.exe', args: ['/d', '/s', '/c', '""D:\\a b\\웹실행.bat""'], cwd: 'D:\\a b', verbatim: true });
    expect(launchSpecOf('D:\\R&D\\x.bat')).toMatchObject({ args: ['/d', '/s', '/c', '""D:\\R&D\\x.bat""'], verbatim: true });
    expect(launchSpecOf('D:\\a\\x.cmd')).toMatchObject({ kind: 'spawn', command: 'cmd.exe' });
  });
  it('.exe 는 자신, .PS1 대문자도 허용', () => {
    expect(launchSpecOf('D:\\a\\x.exe')).toEqual({ kind: 'spawn', command: 'D:\\a\\x.exe', args: [], cwd: 'D:\\a' });
    expect(launchSpecOf('D:\\a\\x.PS1')).toEqual({ kind: 'spawn', command: 'powershell.exe', args: ['-NoProfile', '-File', 'D:\\a\\x.PS1'], cwd: 'D:\\a' });
  });
  it('.lnk → open', () => {
    expect(launchSpecOf('D:\\a\\x.lnk')).toEqual({ kind: 'open', path: 'D:\\a\\x.lnk' });
  });
  it('허용 밖 확장자 → null', () => {
    expect(launchSpecOf('D:\\a\\x.js')).toBeNull();
    expect(launchSpecOf('D:\\a\\x.vbs')).toBeNull();
    expect(launchSpecOf('D:\\a\\x')).toBeNull();
  });
});

describe('toolPathProblem', () => {
  it('정상은 null', () => {
    expect(toolPathProblem('D:\\a\\x.bat')).toBeNull();
  });
  it('상대경로 · 제어문자 · 1024자 초과 · 확장자 · 문자열 아님', () => {
    expect(toolPathProblem('a\\x.bat')).toEqual(expect.any(String));
    expect(toolPathProblem('D:\\a\\x\n.bat')).toEqual(expect.any(String));
    expect(toolPathProblem(`D:\\${'a'.repeat(1030)}.bat`)).toEqual(expect.any(String));
    expect(toolPathProblem('D:\\a\\x.js')).toEqual(expect.any(String));
    expect(toolPathProblem(5)).toEqual(expect.any(String));
  });
});

describe('launchTool', () => {
  it('spawn 은 detached · stdio ignore · unref', async () => {
    const unref = vi.fn();
    const spawn = vi.fn(() => ({ unref, once: vi.fn() })) as never;
    const openPath = vi.fn(async () => '');
    await launchTool({ kind: 'spawn', command: 'cmd.exe', args: ['/d', '/c', 'x.bat'], cwd: 'D:\\a' }, { spawn, openPath });
    expect(spawn).toHaveBeenCalledWith('cmd.exe', ['/d', '/c', 'x.bat'], { cwd: 'D:\\a', detached: true, stdio: 'ignore', windowsHide: false });
    expect(unref).toHaveBeenCalledOnce();
    expect(openPath).not.toHaveBeenCalled();
  });
  it('open 은 openPath, 빈 문자열이 아니면 던진다', async () => {
    const spawn = vi.fn() as never;
    await launchTool({ kind: 'open', path: 'D:\\a.lnk' }, { spawn, openPath: async () => '' });
    await expect(launchTool({ kind: 'open', path: 'D:\\a.lnk' }, { spawn, openPath: async () => '실패' })).rejects.toThrow();
  });
  it('spawn 이 error 를 내면 거부한다', async () => {
    const spawn = vi.fn(() => ({
      unref: vi.fn(),
      once: (ev: string, cb: (e: Error) => void) => {
        if (ev === 'error') queueMicrotask(() => cb(new Error('ENOENT')));
      },
    })) as never;
    await expect(launchTool({ kind: 'spawn', command: 'x.exe', args: [], cwd: 'D:\\' }, { spawn, openPath: async () => '' })).rejects.toThrow();
  });
});

describe('toolPathProblem — 배치 파일 경로의 cmd 특수 문자', () => {
  it('% ^ " 가 든 .bat/.cmd 경로는 거부, .exe 는 허용', () => {
    expect(toolPathProblem('D:\\a\\%PATH%.bat')).toMatch(/% \^ "/);
    expect(toolPathProblem('D:\\a^b\\x.cmd')).not.toBeNull();
    expect(toolPathProblem('D:\\R&D\\x.bat')).toBeNull();
    expect(toolPathProblem('D:\\a%b\\x.exe')).toBeNull();
  });
});
