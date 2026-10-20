# 비밀번호 저장(명세 §2) — 윈도우 DPAPI. 다른 OS 에서는 건너뛴다.
import sys
import unittest

from mailcollector import credential


@unittest.skipUnless(sys.platform == 'win32', 'DPAPI 는 윈도우에서만')
class CredentialTest(unittest.TestCase):
    def test_round_trip(self):
        blob = credential.protect(b'pw-1234')
        self.assertNotIn(b'pw-1234', blob)
        self.assertEqual(credential.unprotect(blob), b'pw-1234')

    def test_broken_blob(self):
        with self.assertRaises(OSError):
            credential.unprotect(b'not a dpapi blob')


if __name__ == '__main__':
    unittest.main()
