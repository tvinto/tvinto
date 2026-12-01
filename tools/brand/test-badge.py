# The test app's icons and TV banner (app.tvinto.test, android build.gradle):
# the real ones with an orange TEST badge, so the two apps are told apart on
# the home screen and in Settings > Apps. Run after install-icons.js.
#   python tools/brand/test-badge.py   (needs Pillow; Windows' Arial Bold)
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

RES = Path(__file__).resolve().parents[2] / 'frontend/android/app/src'
MAIN, TEST = RES / 'main/res', RES / 'testApp/res'
ORANGE, FONT = (255, 122, 0, 255), 'C:/Windows/Fonts/arialbd.ttf'


def badge(image, box):
    """An orange pill reading TEST, filling `box` (fractions of the image)."""
    w, h = image.size
    x0, y0, x1, y1 = box[0] * w, box[1] * h, box[2] * w, box[3] * h
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((x0, y0, x1, y1), radius=(y1 - y0) / 4, fill=ORANGE)
    font = ImageFont.truetype(FONT, max(6, int((y1 - y0) * 0.72)))
    draw.text(((x0 + x1) / 2, (y0 + y1) / 2), 'TEST', font=font, fill='white', anchor='mm')


def make(pattern, box):
    for source in sorted(MAIN.glob(pattern)):
        image = Image.open(source).convert('RGBA')
        badge(image, box)
        target = TEST / source.relative_to(MAIN)
        target.parent.mkdir(parents=True, exist_ok=True)
        image.save(target)


make('mipmap-*/ic_launcher.png', (0.08, 0.62, 0.92, 0.92))
make('mipmap-*/ic_launcher_round.png', (0.12, 0.6, 0.88, 0.88))
# Inside the adaptive icon's safe zone, the middle 66 of its 108 units.
make('mipmap-*/ic_launcher_foreground.png', (0.24, 0.6, 0.76, 0.76))
make('drawable-*/tv_banner.png', (0.62, 0.06, 0.95, 0.3))
