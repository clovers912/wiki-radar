"""툰의 호랑이(남편 · 머리에 세잎클로버)를 배경 없는 PNG 로 — 클로버 앱 인사 띠에 넣는다.
툰 폴더의 toon2/toon3 그리기 코드를 그대로 쓴다(그림을 새로 그리지 않음).
python -X utf8 tiger_png.py <툰 폴더> <출력 png>"""
import random
import sys

from PIL import Image, ImageDraw

sys.path.insert(0, sys.argv[1])
import toon2 as T  # noqa: E402
import toon3  # noqa: E402

T.Canvas = toon3.Hand
random.seed(20260921)


class Clear(toon3.Hand):
    def __init__(self, w, h, bg=None):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w * T.S, h * T.S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)


c = Clear(400, 330)
T.tiger(c, 200, 178, 1.6, 'happy')
im = c.im.resize((c.w, c.h), Image.LANCZOS)
im = im.crop(im.getbbox())
im.save(sys.argv[2])
print(im.size)
