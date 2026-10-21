"""IMAP 폴더 이름의 수정 UTF-7(RFC 3501 §5.1.3)을 푼다. 깨진 조각은 원문 그대로 둔다."""
import base64
import binascii


def decode(name: str) -> str:
    out: list[str] = []
    i = 0
    while i < len(name):
        c = name[i]
        if c != '&':
            out.append(c)
            i += 1
            continue
        j = name.find('-', i)
        if j < 0:
            out.append(name[i:])
            break
        chunk = name[i + 1:j]
        if chunk == '':
            out.append('&')
        else:
            b64 = chunk.replace(',', '/')
            b64 += '=' * (-len(b64) % 4)
            try:
                out.append(base64.b64decode(b64, validate=True).decode('utf-16-be'))
            except (binascii.Error, UnicodeDecodeError, ValueError):
                out.append(name[i:j + 1])
        i = j + 1
    return ''.join(out)
