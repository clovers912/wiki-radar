# 시험용 표본 메일(고정 바이트). 실제 메일 내용을 넣지 않는다 — 전부 지어낸 것이다.
# 파일로 두지 않는 이유: git 의 줄바꿈 변환이 바이트를 바꾸지 못하게(원문은 CRLF).
import base64
import hashlib


def _crlf(text: str) -> bytes:
    return text.replace('\n', '\r\n').encode('utf-8')


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode('ascii')


PLAIN_UTF8 = _crlf(
    'From: =?utf-8?B?' + b64('김담당'.encode('utf-8')) + '?= <kim@darakwon.co.kr>\n'
    'To: yyw@kggroup.co.kr\n'
    'Cc: "박팀장" <park@kggroup.co.kr>, lee@kggroup.co.kr\n'
    'Subject: =?utf-8?B?' + b64('견적 요청'.encode('utf-8')) + '?=\n'
    'Date: Mon, 19 Oct 2026 00:30:00 +0000\n'
    'Message-ID: <plain-0001@darakwon.co.kr>\n'
    'In-Reply-To: <prev-0001@kggroup.co.kr>\n'
    'References: <root-0001@kggroup.co.kr> <prev-0001@kggroup.co.kr>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: text/plain; charset=utf-8\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64('안녕하세요.\n첨부 확인 부탁드립니다.\n'.encode('utf-8')) + '\n'
)

HTML_ONLY = _crlf(
    'From: sender@example.com\n'
    'To: yyw@kggroup.co.kr\n'
    'Subject: html\n'
    'Date: Mon, 19 Oct 2026 09:00:00 +0900\n'
    'Message-ID: <html-0001@example.com>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: text/html; charset=utf-8\n'
    '\n'
    '<html><head><style>p{color:red}</style><script>alert(1)</script></head>'
    '<body><p>a</p><p>b &amp; c</p><div>d<br>e</div></body></html>\n'
)

KS_C_5601 = _crlf(
    'From: =?ks_c_5601-1987?B?' + b64('유밥'.encode('cp949')) + '?= <a@ubob.co.kr>\n'
    'To: yyw@kggroup.co.kr\n'
    'Subject: =?ks_c_5601-1987?B?' + b64('과정 공급 안내'.encode('cp949')) + '?=\n'
    'Date: Tue, 20 Oct 2026 10:00:00 +0900\n'
    'Message-ID: <ksc-0001@ubob.co.kr>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: text/plain; charset="ks_c_5601-1987"\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64('안녕하세요 유밥입니다.'.encode('cp949')) + '\n'
)

# 문자 집합 선언 없는 8비트 cp949 본문 + 깨진 encoded-word 제목
NO_CHARSET = (
    b'From: a@example.com\r\n'
    b'To: yyw@kggroup.co.kr\r\n'
    b'Subject: =?utf-8?B?***?=\r\n'
    b'Date: Tue, 20 Oct 2026 10:00:00 +0900\r\n'
    b'Message-ID: <nocs-0001@example.com>\r\n'
    b'Content-Type: text/plain\r\n'
    b'Content-Transfer-Encoding: 8bit\r\n'
    b'\r\n'
    + '선언 없는 한글'.encode('cp949') + b'\r\n'
)

ATTACHMENT_BYTES = b'x' * 1234
ATTACHMENT_SHA12 = hashlib.sha256(ATTACHMENT_BYTES).hexdigest()[:12]

MULTIPART_ATTACH = _crlf(
    'From: kim@darakwon.co.kr\n'
    'To: yyw@kggroup.co.kr\n'
    'Subject: report\n'
    'Date: Tue, 20 Oct 2026 10:00:00 +0900\n'
    'Message-ID: <att-0001@darakwon.co.kr>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: multipart/mixed; boundary="BOUND"\n'
    '\n'
    '--BOUND\n'
    'Content-Type: multipart/alternative; boundary="ALT"\n'
    '\n'
    '--ALT\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    'plain part\n'
    '--ALT\n'
    'Content-Type: text/html; charset=utf-8\n'
    '\n'
    '<p>html part</p>\n'
    '--ALT--\n'
    '--BOUND\n'
    'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\n'
    'Content-Disposition: attachment; filename*=utf-8\'\'%EB%B3%B4%EA%B3%A0%EC%84%9C.xlsx\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(ATTACHMENT_BYTES) + '\n'
    '--BOUND--\n'
)

IMAGE_BYTES = b'\xff\xd8' + b'i' * 500
NOTE_BYTES = b'%PDF' + b'n' * 300

# 그룹웨어 실측 구조(2026-10-20, 보낸편지함 6통): 서명·인용 그림은 inline + Content-ID + 이름,
# 진짜 첨부는 attachment. 마지막 파트는 Content-ID 없는 inline 문서(일부 메일 프로그램이 첨부를 이렇게 붙인다)
INLINE_IMAGES = _crlf(
    'From: yyw@kggroup.co.kr\n'
    'To: kim@darakwon.co.kr\n'
    'Subject: re: report\n'
    'Date: Tue, 20 Oct 2026 11:00:00 +0900\n'
    'Message-ID: <inl-0001@kggroup.co.kr>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: multipart/mixed; boundary="BOUND"\n'
    '\n'
    '--BOUND\n'
    'Content-Type: multipart/related; boundary="REL"\n'
    '\n'
    '--REL\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    'reply body\n'
    '--REL\n'
    'Content-Type: image/jpeg; name="2026_1_20261020_123456789_12345.jpeg"\n'
    'Content-Disposition: inline; filename="2026_1_20261020_123456789_12345.jpeg"\n'
    'Content-ID: <img1@kggroup.co.kr>\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(IMAGE_BYTES) + '\n'
    '--REL\n'
    'Content-Type: image/jpeg; name="image001.jpg"\n'
    'Content-ID: <image001.jpg@01D00000>\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(IMAGE_BYTES) + '\n'
    '--REL--\n'
    '--BOUND\n'
    'Content-Type: application/octet-stream; name="report.xls"\n'
    'Content-Disposition: attachment; filename="report.xls"\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(ATTACHMENT_BYTES) + '\n'
    '--BOUND\n'
    'Content-Type: application/pdf; name="note.pdf"\n'
    'Content-Disposition: inline; filename="note.pdf"\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(NOTE_BYTES) + '\n'
    '--BOUND--\n'
)

# 첨부 머리에 한글 이름이 인코딩 없이(8비트 원문) 들어온 메일 — compat32 는 이 머리를 str 이 아니라 Header 로 준다
# (2026-10-20 전체 실행에서 12통이 이것으로 실패)
RAW_8BIT_DISPOSITION = _crlf(
    'From: kim@darakwon.co.kr\n'
    'To: yyw@kggroup.co.kr\n'
    'Subject: raw name\n'
    'Date: Tue, 20 Oct 2026 12:00:00 +0900\n'
    'Message-ID: <raw-0001@darakwon.co.kr>\n'
    'MIME-Version: 1.0\n'
    'Content-Type: multipart/mixed; boundary="BOUND"\n'
    '\n'
    '--BOUND\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    'raw body\n'
    '--BOUND\n'
    'Content-Type: application/octet-stream; name="보고서.xlsx"\n'
    'Content-Disposition: attachment; filename="보고서.xlsx"\n'
    'Content-Transfer-Encoding: base64\n'
    '\n'
    + b64(ATTACHMENT_BYTES) + '\n'
    '--BOUND--\n'
)

# 그룹웨어 실측(2026-10-20): 글자 본문(text/plain) 칸에 HTML 원문을 넣어 보낸다 — 맨 앞에 수신 확인용 1×1 그림,
# 그다음 <p style> 문단. 2,089통 중 약 1,100통
_TRACK = ('<img src="https://gw.example.com/mail/mailNotifyCon/recipientMail.do?q=AAAA" '
          'style="display:none;" alt="" width="1" height="1" border="0" />')
PLAIN_IS_HTML = _crlf(
    'From: sender@example.com\n'
    'Subject: plain is html\n'
    'Message-ID: <pih-0001@example.com>\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    + _TRACK + '<p style="margin: 0px;">첫 문단 &amp; 둘</p><p style="margin: 0px;"><br></p>'
    '<div><span style="font-family: 맑은 고딕;">둘째 문단</span></div>\n'
)

# 같은 경우에 HTML 칸도 있으면 그쪽을 읽는다
PLAIN_IS_HTML_ALT = _crlf(
    'From: sender@example.com\n'
    'Subject: alt\n'
    'Message-ID: <pih-0002@example.com>\n'
    'Content-Type: multipart/alternative; boundary="B"\n'
    '\n'
    '--B\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    + _TRACK + '<p style="margin: 0px;">plain 칸</p>\n'
    '--B\n'
    'Content-Type: text/html; charset=utf-8\n'
    '\n'
    '<html><body>' + _TRACK + '<p>html 칸</p></body></html>\n'
    '--B--\n'
)

# 글자 본문 칸에 편집기(DEXT5) 스타일 규칙이 글자로 남아 온다 — 실측 약 200통
_CSS = ('#dext_body { cursor:text; margin:10px; font-family:맑은 고딕; font-size:11pt; }'
        '#dext_body p { line-height:1.2; margin-top:0px; margin-bottom:0px; }')
PLAIN_CSS = _crlf(
    'From: sender@example.com\n'
    'Subject: css\n'
    'Message-ID: <css-0001@example.com>\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    '제목줄' + _CSS + '본문 내용입니다.\n'
    '{과정명} 자리는 그대로 둡니다.\n'
)

# 다른 편집기: ; 없는 선언 · [속성] 선택자. 글자 본문에 꺾쇠로 남은 수신 확인 주소(실측 75통)
PLAIN_CSS_2 = _crlf(
    'From: sender@example.com\n'
    'Subject: css2\n'
    'Message-ID: <css-0003@example.com>\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    'table p,table.cui-pasted-table td,table.cui-pasted-table th{line-height:normal}'
    'div[data-cui-alt-image],img[data-cui-alt-image]{background:url("data:image/png;base64,AAAA")}'
    '본문입니다.\n'
    '\n'
    ' <https://gw.example.com/mail/mailNotifyCon/recipientMail.do?q=AAAA=>\n'
    '끝 {시간: 3} 그대로\n'
)

PLAIN_CSS_ALT = _crlf(
    'From: sender@example.com\n'
    'Subject: css alt\n'
    'Message-ID: <css-0002@example.com>\n'
    'Content-Type: multipart/alternative; boundary="B"\n'
    '\n'
    '--B\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    '제목줄' + _CSS + 'plain 칸\n'
    '--B\n'
    'Content-Type: text/html; charset=utf-8\n'
    '\n'
    '<html><head><style>' + _CSS + '</style></head><body><p>html 칸</p></body></html>\n'
    '--B--\n'
)

# 진짜 글자 본문 — 꺾쇠 주소·부등호·중괄호가 있어도 HTML 로 보지 않는다
PLAIN_WITH_BRACKETS = _crlf(
    'From: sender@example.com\n'
    'Subject: brackets\n'
    'Message-ID: <br-0001@example.com>\n'
    'Content-Type: text/plain; charset=utf-8\n'
    '\n'
    '보낸이: 김담당 <b@example.com>\n'
    '조건: a < b 이고 c > d\n'
    '양식 {과정명} 을 채워 주세요.\n'
)

BROKEN_HEADER = _crlf(
    'Subject: no date no from\n'
    '\n'
    'body\n'
)


def long_body(n: int) -> bytes:
    return _crlf(
        'From: a@example.com\nSubject: long\nMessage-ID: <long@example.com>\n'
        'Content-Type: text/plain; charset=utf-8\n\n'
    ) + (b'a' * n) + b'\x00\x1b'
