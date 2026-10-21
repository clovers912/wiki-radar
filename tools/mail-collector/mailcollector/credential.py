"""비밀번호 저장(명세 §2) — 윈도우 DPAPI(CryptProtectData, 현재 사용자 범위). 같은 윈도우 계정에서만 풀린다.
비밀번호는 이 모듈 밖으로 평문 파일·로그가 되지 않는다."""
import ctypes
import sys
from ctypes import wintypes

_CRYPTPROTECT_UI_FORBIDDEN = 0x01
_ENTROPY = b'wiki-radar-mail-collector'


class _Blob(ctypes.Structure):
    _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_char))]


def _blob(data: bytes) -> tuple[_Blob, ctypes.Array]:
    buf = ctypes.create_string_buffer(data, len(data))
    return _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), buf


def _call(fn_name: str, data: bytes) -> bytes:
    if sys.platform != 'win32':
        raise OSError('DPAPI 는 윈도우에서만 쓸 수 있습니다')
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    src, _keep_src = _blob(data)
    ent, _keep_ent = _blob(_ENTROPY)
    out = _Blob()
    fn = getattr(crypt32, fn_name)
    # 두 함수의 인자 모양이 같다: (입력, 설명, 엔트로피, 예약, 프롬프트, 플래그, 출력)
    ok = fn(ctypes.byref(src), None, ctypes.byref(ent), None, None, _CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out))
    if not ok:
        raise OSError(f'{fn_name} 실패(오류 {ctypes.GetLastError()})')
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        kernel32.LocalFree(out.pbData)


def protect(data: bytes) -> bytes:
    return _call('CryptProtectData', data)


def unprotect(blob: bytes) -> bytes:
    return _call('CryptUnprotectData', blob)
