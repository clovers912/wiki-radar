# 메일 요청·브리핑 갈래(명세 §10.8)의 순수 함수 — 본문 자르기 · 기한 뽑기 · 내 이름 줄 고르기
import unittest
from datetime import date

from mailcollector.request import brief_items, due_of, own_text, request_due

SENT = date(2026, 10, 20)
ME = ['윤영욱']


class OwnTextTest(unittest.TestCase):
    def test_body_only_and_quote_cut(self):
        doc = ('---\nsubject: "x"\n---\n\n# x\n\n- **받는사람**: 윤영욱\n\n## 본문\n\n'
               '윤영욱 대리님 확인 부탁드립니다.\n\n-----Original Message-----\nFrom: 윤영욱\n옛 내용\n\n## 첨부\n\n- a.xlsx\n')
        t = own_text(doc)
        self.assertIn('확인 부탁드립니다', t)
        self.assertNotIn('Original', t)
        self.assertNotIn('받는사람', t)   # 본문 앞 머리 정보는 보지 않는다
        self.assertNotIn('a.xlsx', t)

    def test_header_lines_removed(self):
        doc = '## 본문\n\n안녕하세요\nCc : 김가, 윤영욱, 이나\n받는 사람: 윤영욱\n검토 요청드립니다\n'
        t = own_text(doc)
        self.assertNotIn('윤영욱', t)
        self.assertIn('검토 요청', t)

    def test_cut_on_korean_reply_marker(self):
        t = own_text('## 본문\n\n좋습니다.\n\n보낸 사람: 윤영욱 <yyw@kggroup.co.kr>\n윤영욱 대리님께 요청\n')
        self.assertNotIn('윤영욱', t)


class DueTest(unittest.TestCase):
    def test_forms(self):
        cases = {
            '10/28(수) 12:00까지 입력': date(2026, 10, 28),
            '~10/26 월': date(2026, 10, 26),
            '10월 23일까지 회신': date(2026, 10, 23),
            '(11/3 (화) 마감 · 윤영욱 대리 공동)': date(2026, 11, 3),
            '11/5 (목) 18:00 마감': date(2026, 11, 5),
            '오늘 17:00 회신': SENT,
            '금일 중 제출': SENT,
            '내일 오전까지': date(2026, 10, 21),
            '금요일까지 부탁': date(2026, 10, 23),   # 10/20 은 화요일
            '차주 월요일까지': date(2026, 10, 26),
        }
        for text, want in cases.items():
            with self.subTest(text=text):
                self.assertEqual(due_of(text, SENT)[0], want)

    def test_none_and_plain_dates(self):
        self.assertIsNone(due_of('10/14 기준 현황 공유', SENT)[0])   # 마감 표지 없는 날짜는 기한이 아니다
        self.assertIsNone(due_of('잘 부탁드립니다', SENT)[0])

    def test_past_dates(self):
        self.assertIsNone(due_of('10/13 마감 건', SENT)[0])             # 요청: 메일 날짜보다 앞선 날짜는 버린다
        self.assertEqual(due_of('10/13 마감 · 7일 지남', SENT, allow_past=True)[0], date(2026, 10, 13))
        self.assertEqual(due_of('10/13 마감, 10/27까지 다시', SENT)[0], date(2026, 10, 27))

    def test_year_rollover(self):
        self.assertEqual(due_of('1/5까지', date(2026, 12, 20))[0], date(2027, 1, 5))

    def test_no_newline_crossing(self):
        self.assertIsNone(due_of('10/23 (금)\n전 공유드린', SENT)[0])


class RequestDueTest(unittest.TestCase):
    def test_paragraph_near_name_wins(self):
        body = '9/9 금일까지 회신 바랍니다.\n\n일정표\n9/18(금) 오후 3시 윤영욱 과정별 계약 맵핑\n'
        self.assertEqual(request_due(body, '인수인계 일정 공유', date(2026, 9, 9), ME), date(2026, 9, 18))

    def test_subject_when_paragraph_has_none(self):
        body = '법정필수(7행)는 윤영욱 대리 담당으로 바뀌었습니다. 작성 요청드립니다.'
        self.assertEqual(request_due(body, '중점추진과제 작성 요청 — 10/22(목)까지', SENT, ME), date(2026, 10, 22))

    def test_plain_date_only_near_name(self):
        body = '10/22 기준 현황입니다.\n\n윤영욱 대리 회귀검수 요청 — 10/23(금) 오전\n'
        self.assertEqual(request_due(body, '현황', SENT, ME), date(2026, 10, 23))
        # 표지 없는 날짜는 요일이 붙어야 일정으로 본다 — 「10/22 기준」은 기한이 아니다
        self.assertIsNone(request_due('10/22 기준 현황, 윤영욱 대리 검토 요청', '현황', SENT, ME))

    def test_none(self):
        self.assertIsNone(request_due('윤영욱 대리님 검토 부탁드립니다', '검토 요청', SENT, ME))


class BriefTest(unittest.TestCase):
    BODY = ('윤영욱 대리님, 좋은 아침입니다.\n\n'
            '- [DF-075] 과정검수 > 목차별 검수 : 학습시간 산정\n'
            '(10/27 마감 · 7일 지남 · In progress 약 13일째 · 주 담당 윤영욱(우리) · 개발 쪽 김다은)\n'
            'https[:]//flow.team/main.act?postId=1\n'
            '- 테스터 : 차주부터 콘텐츠개발팀은 윤영욱 대리 1인 수행\n'
            '콘텐츠개발팀 윤영욱 대리님 · 이은영 님 (참석 확정으로 필참 X)\n')

    def test_items(self):
        items = brief_items(self.BODY, SENT, ME)
        texts = [i.text for i in items]
        self.assertEqual(len(items), 2, texts)   # 인사·참석 안내는 할 일이 아니다
        df = items[0]
        self.assertEqual(df.key, 'DF-075')
        self.assertEqual(df.due, date(2026, 10, 27))   # 지난 기한도 브리핑에는 남긴다
        self.assertIn('[DF-075] 과정검수', df.text)
        self.assertIn('주 담당 윤영욱', df.text)
        self.assertIn('1인 수행', items[1].text)
        self.assertIsNone(items[1].due)

    def test_long_key_is_hashed_and_stable(self):
        sentence = '담당 변경: 윤영욱 대리 회귀검수 ' + '가나다라마바사 ' * 60 + '(3일 지남)'
        a = brief_items(sentence, SENT, ME)[0].key
        b = brief_items(sentence.replace('3일', '9일'), SENT, ME)[0].key
        self.assertTrue(a.startswith('h:'))
        self.assertEqual(a, b)
        self.assertLessEqual(len('brief:' + a), 300)

    def test_key_ignores_day_counters(self):
        a = brief_items('담당 변경: 윤영욱 대리 회귀검수 (3일 지남 · 약 5일째)', SENT, ME)[0].key
        b = brief_items('담당 변경: 윤영욱 대리 회귀검수 (4일 지남 · 약 6일째)', SENT, ME)[0].key
        self.assertEqual(a, b)

    def test_self_intro_is_not_task(self):
        self.assertEqual(brief_items('KG에듀원 윤영욱입니다. 확인 요청 드립니다.', SENT, ME), [])


class FixRoundTest(unittest.TestCase):
    def test_past_due_picks_nearest_year(self):
        d, _ = due_of('12/28 마감 · 8일 지남', date(2027, 1, 5), allow_past=True)
        self.assertEqual(d, date(2026, 12, 28))
        d, _ = due_of('1/3 마감', date(2026, 12, 28), allow_past=True)
        self.assertEqual(d, date(2027, 1, 3))

    def test_plain_rule_keeps_text(self):
        t = own_text('## 본문\n안녕\n-----\n윤영욱 대리 12/18까지 회신 요청\n')
        self.assertIn('윤영욱 대리 12/18까지', t)

    def test_rule_before_header_is_cut(self):
        t = own_text('## 본문\n안녕\n-----\nFrom: 김\n윤영욱 옛 내용\n')
        self.assertIn('안녕', t)
        self.assertNotIn('옛 내용', t)
        t = own_text('## 본문\n안녕\n_____\n\n보낸 사람: 김\n옛 내용\n')
        self.assertNotIn('옛 내용', t)

    def test_long_whitespace_is_fast(self):
        import time
        body = '## 본문\n' + '\t' * 20000 + '윤영욱 12/18까지 회신 요청' + '\t' * 20000 + '\n'
        t0 = time.perf_counter()
        txt = own_text(body)
        self.assertEqual(request_due(txt, '', SENT, ME), date(2026, 12, 18))
        self.assertLess(time.perf_counter() - t0, 0.5)

    def test_mid_line_date_word_is_not_header(self):
        t = own_text('## 본문\nDue date: 12/18 윤영욱 회신 요청\n보낸 사람: x\n')
        self.assertIn('Due date: 12/18', t)
        self.assertNotIn('보낸 사람', t)


if __name__ == '__main__':
    unittest.main()
