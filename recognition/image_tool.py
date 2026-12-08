# Small image jobs for the Trace server where macOS `sips` isn't available (Linux servers), plus metadata cleaning.
#   size   <file>                     -> prints "width height"
#   shrink <file> <out.jpg> <max side> -> upright JPEG, long side at most <max side>
#   clean  <file> <out> <format>       -> the same picture, upright, without EXIF/GPS/XMP/text metadata
#                                        (<format> is jpeg, png or webp)
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.runtime/python-packages'))
from PIL import Image, ImageOps  # noqa: E402

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except Exception:  # HEIC support is optional
    pass

Image.MAX_IMAGE_PIXELS = 60_000_000


def flattened(image, keep_alpha):
    if keep_alpha and image.mode in ('RGBA', 'LA'):
        return image
    if image.mode in ('RGBA', 'LA', 'P'):
        image = image.convert('RGBA')
        flat = Image.new('RGB', image.size, (255, 255, 255))
        flat.paste(image, mask=image.getchannel('A'))
        return flat
    return image.convert('RGB') if image.mode != 'RGB' else image


def fresh(image):
    # A new image object carries none of the original's metadata.
    copy = Image.new(image.mode, image.size)
    copy.paste(image)
    return copy


command = sys.argv[1]
with Image.open(sys.argv[2]) as original:
    if command == 'size':
        width, height = ImageOps.exif_transpose(original).size
        print(width, height)
    elif command == 'shrink':
        image = ImageOps.exif_transpose(original)
        side = int(sys.argv[4])
        image.thumbnail((side, side), Image.LANCZOS)
        fresh(flattened(image, False)).save(sys.argv[3], 'JPEG', quality=85, optimize=True)
    elif command == 'clean':
        image = ImageOps.exif_transpose(original)
        kind = sys.argv[4]
        if kind == 'png':
            fresh(image if image.mode in ('RGB', 'RGBA', 'L', 'LA') else image.convert('RGBA')).save(sys.argv[3], 'PNG', optimize=True)
        elif kind == 'webp':
            fresh(flattened(image, True)).save(sys.argv[3], 'WEBP', quality=90)
        else:
            fresh(flattened(image, False)).save(sys.argv[3], 'JPEG', quality=92, optimize=True)
    else:
        raise SystemExit(f'Unknown command {command}')
