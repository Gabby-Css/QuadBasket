"""Renders brand/*.svg into every icon the apps need. Needs Chrome, playwright and Pillow."""
import io, os
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
p = lambda *a: os.path.join(ROOT, *a)


def save(img, path, **kw):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, **kw)


def render():
    out = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        page = browser.new_page(viewport={'width': 1024, 'height': 1024})
        for name in ('icon', 'icon-rounded', 'mono'):
            svg = open(p('brand', name + '.svg'), encoding='utf-8').read()
            page.set_content('<style>*{margin:0;background:transparent}svg{display:block}</style>' + svg)
            if name == 'icon':
                out['full'] = shot(page)
                page.evaluate("document.getElementById('bg').remove()")
                out['art'] = shot(page)
            else:
                out[name] = shot(page)
        browser.close()
    return out


def shot(page):
    return Image.open(io.BytesIO(page.screenshot(omit_background=True))).convert('RGBA')


def size(img, s):
    return img.resize((s, s), Image.LANCZOS)


def layer(img):
    """An adaptive icon layer: 108 dp at xxxhdpi, the art kept inside the safe circle."""
    canvas = Image.new('RGBA', (432, 432), (0, 0, 0, 0))
    canvas.alpha_composite(size(img, 232), (100, 100))
    return canvas


im = render()
rounded = im['icon-rounded']
for s in (16, 24, 32, 48, 64, 128, 256, 512):
    save(size(rounded, s), p(f'desktop/res/icons/{s}x{s}.png'))
save(rounded, p('desktop/res/icon.ico'), sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
save(size(rounded, 32), p('desktop/tray.png'))
save(size(rounded, 512), p('brand/icon-512.png'))
save(im['full'].convert('RGB'), p('ios/Resources/Assets.xcassets/AppIcon.appiconset/icon.png'))
res = 'android/app/src/main/res'
for density, s in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
    save(size(rounded, s), p(res, f'mipmap-{density}/ic_launcher.png'))
save(layer(im['art']), p(res, 'mipmap-xxxhdpi/ic_launcher_foreground.png'))
save(layer(im['mono']), p(res, 'mipmap-xxxhdpi/ic_launcher_monochrome.png'))
print('done')
