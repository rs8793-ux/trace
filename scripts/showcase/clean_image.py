# Re-saves one image for the public showcase: turned upright, shrunk to at most MAX pixels on its long side
# (0 keeps the size), and written without camera, location or other metadata.
# Usage: python3 clean_image.py <source> <destination.jpg|.png> <max side>
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / '.runtime/python-packages'))
from PIL import Image, ImageOps  # noqa: E402

source, destination, max_side = sys.argv[1], sys.argv[2], int(sys.argv[3])
with Image.open(source) as original:
    image = ImageOps.exif_transpose(original)
    if max_side and max(image.size) > max_side:
        image.thumbnail((max_side, max_side), Image.LANCZOS)
    if destination.endswith('.png'):
        if image.mode not in ('RGB', 'RGBA', 'L', 'LA'):
            image = image.convert('RGBA')
        # A fresh image carries no text, EXIF or time chunks over from the original.
        clean = Image.new(image.mode, image.size)
        clean.paste(image)
        clean.save(destination, 'PNG', optimize=True)
    else:
        if image.mode in ('RGBA', 'LA', 'P'):
            image = image.convert('RGBA')
            flat = Image.new('RGB', image.size, (255, 255, 255))
            flat.paste(image, mask=image.getchannel('A'))
            image = flat
        elif image.mode != 'RGB':
            image = image.convert('RGB')
        clean = Image.new('RGB', image.size)
        clean.paste(image)
        clean.save(destination, 'JPEG', quality=85, optimize=True, progressive=True)
    print(f'{clean.size[0]}x{clean.size[1]}')
