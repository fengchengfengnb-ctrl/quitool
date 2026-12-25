#!/usr/bin/env python3
"""Builds deterministic, local-only test fixtures from CC0 photographs.

The source photographs are stored in tests/fixtures/source and credited in
tests/fixtures/README.md. Watermarks and usability fixtures are painted here;
they are not present in the original photographs.
"""

from __future__ import annotations

import json
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
SOURCE = FIXTURES / "source"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_CN = "/System/Library/Fonts/Hiragino Sans GB.ttc"


def load_photo(name: str) -> Image.Image:
    image = ImageOps.exif_transpose(Image.open(SOURCE / name)).convert("RGB")
    return image


def font(size: int, chinese: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_CN if chinese else FONT_BOLD, size)


def draw_watermark(
    image: Image.Image,
    *,
    color: tuple[int, int, int] = (255, 255, 255),
    opacity: int = 176,
    location: str = "bottom-right",
    text: str = "© WALLPAPER STUDIO",
    scale: float = 1.0,
) -> dict:
    """Draws a translucent icon + text and returns its bounding box."""
    width, height = image.size
    base_size = max(13, int(min(width, height) * 0.026 * scale))
    font_size = max(12, int(width * 0.019 * scale))
    text_font = font(font_size)
    icon_size = int(base_size * 1.35)
    margin_x = max(12, int(width * 0.018))
    margin_y = max(10, int(height * 0.024))

    temporary = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(temporary)
    text_box = draw.textbbox((0, 0), text, font=text_font)
    text_w = text_box[2] - text_box[0]
    text_h = text_box[3] - text_box[1]
    gap = max(5, int(icon_size * 0.32))
    group_w = icon_size + gap + text_w
    group_h = max(icon_size, text_h)
    if location.endswith("right"):
        left = width - margin_x - group_w
    else:
        left = margin_x
    if location.startswith("top"):
        top = margin_y
    else:
        top = height - margin_y - group_h
    left = max(1, int(left))
    top = max(1, int(top))
    icon_left = left
    icon_top = top + (group_h - icon_size) // 2
    text_left = left + icon_size + gap
    text_top = top + (group_h - text_h) // 2 - text_box[1]

    # Soft shadow makes the pale overlay readable on light backgrounds and
    # gives the candidate finder a realistic semi-transparent text sample.
    shadow = Image.new("RGBA", image.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_color = (0, 0, 0, 70) if color == (255, 255, 255) else (255, 255, 255, 45)
    shadow_draw.ellipse(
        (icon_left + 1, icon_top + 2, icon_left + icon_size + 1, icon_top + icon_size + 2),
        outline=shadow_color,
        width=max(1, icon_size // 13),
    )
    shadow_draw.text((text_left + 1, text_top + 2), text, font=text_font, fill=shadow_color)
    shadow = shadow.filter(ImageFilter.GaussianBlur(0.8))

    ink = Image.new("RGBA", image.size, (0, 0, 0, 0))
    ink_draw = ImageDraw.Draw(ink)
    stroke = max(1, icon_size // 14)
    ink_draw.ellipse(
        (icon_left, icon_top, icon_left + icon_size, icon_top + icon_size),
        outline=(*color, opacity),
        width=stroke,
    )
    ink_draw.text((text_left, text_top), text, font=text_font, fill=(*color, opacity))

    image.paste(shadow, (0, 0), shadow)
    image.paste(ink, (0, 0), ink)
    padding = max(5, int(font_size * 0.22))
    return {
        "x": max(0, left - padding),
        "y": max(0, top - padding),
        "width": min(width - max(0, left - padding), group_w + padding * 2),
        "height": min(height - max(0, top - padding), group_h + padding * 2),
    }


def save_jpeg(image: Image.Image, path: Path, quality: int = 90) -> None:
    image.save(path, format="JPEG", quality=quality, optimize=True, progressive=False, subsampling=1)


def make_gradient_sky(width: int, height: int, seed: int = 1) -> Image.Image:
    rng = random.Random(seed)
    image = Image.new("RGB", (width, height))
    pixels = image.load()
    for y in range(height):
        t = y / max(1, height - 1)
        if t < 0.58:
            u = t / 0.58
            r = int(65 + 105 * u)
            g = int(120 + 95 * u)
            b = int(205 + 35 * (1 - u))
        else:
            u = (t - 0.58) / 0.42
            r = int(173 + 58 * u)
            g = int(199 - 13 * u)
            b = int(224 - 36 * u)
        for x in range(width):
            pixels[x, y] = (r, g, b)
    draw = ImageDraw.Draw(image)
    draw.ellipse((width * 0.72, height * 0.13, width * 0.82, height * 0.13 + width * 0.1), fill=(255, 240, 190))
    points = [(0, height)]
    for x in range(0, width + 1, max(1, width // 40)):
        y = height * 0.67 + (rng.random() - 0.5) * height * 0.09
        points.append((x, int(y)))
    points.extend([(width, height)])
    draw.polygon(points, fill=(66, 92, 110))
    for index in range(8):
        rx = rng.randint(0, width)
        ry = rng.randint(int(height * 0.6), height - 1)
        rw = rng.randint(width // 80, width // 35)
        rh = rng.randint(height // 60, height // 25)
        shade = 52 + index * 5
        draw.ellipse((rx, ry, rx + rw, ry + rh), fill=(shade, shade + 24, shade + 28))
    return image


def draw_subtitle(image: Image.Image, text: str = "今晚的风，刚好适合散步。") -> None:
    draw = ImageDraw.Draw(image)
    subtitle_font = font(max(18, image.width // 34), chinese=True)
    box = draw.textbbox((0, 0), text, font=subtitle_font, stroke_width=2)
    text_width = box[2] - box[0]
    x = (image.width - text_width) // 2
    y = image.height - max(50, image.height // 11)
    draw.text((x, y), text, font=subtitle_font, fill=(255, 255, 255), stroke_width=3, stroke_fill=(0, 0, 0))


def draw_station_sign(image: Image.Image) -> None:
    draw = ImageDraw.Draw(image)
    sign_font = font(max(20, image.width // 38), chinese=True)
    label = "人民广场站"
    box = draw.textbbox((0, 0), label, font=sign_font)
    text_w, text_h = box[2] - box[0], box[3] - box[1]
    left, top = 22, 22
    pad_x, pad_y = 15, 10
    draw.rounded_rectangle(
        (left, top, left + text_w + pad_x * 2, top + text_h + pad_y * 2 + 3),
        radius=10,
        fill=(12, 88, 184),
    )
    draw.text((left + pad_x, top + pad_y - box[1]), label, font=sign_font, fill=(255, 255, 255))


def make_transparent_fixture() -> None:
    width, height = 480, 320
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    # Opaque decorative area with a soft gradient, so transparency is obvious
    # against both the checkerboard and the JPG background preview.
    for y in range(38, height - 38):
        for x in range(34, 210):
            u = (x - 34) / 176
            v = (y - 38) / (height - 76)
            image.putpixel((x, y), (int(24 + 70 * u), int(134 + 80 * v), int(228 - 30 * u), 255))
    draw = ImageDraw.Draw(image)
    label_font = font(27)
    draw.text((58, 128), "PNG", font=label_font, fill=(255, 255, 255, 255))
    draw.text((58, 165), "透明示例", font=font(20, chinese=True), fill=(255, 255, 255, 225))
    watermark = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    temp = ImageDraw.Draw(watermark)
    wm_font = font(18)
    text = "© CLEAR SAMPLE"
    box = temp.textbbox((0, 0), text, font=wm_font)
    w, h = box[2] - box[0], box[3] - box[1]
    left = width - 18 - w
    top = height - 20 - h
    temp.text((left, top), text, font=wm_font, fill=(255, 255, 255, 175))
    image.alpha_composite(watermark)
    image.save(FIXTURES / "transparent-fixture.png")
    return {
        "watermark": {"x": max(0, left - 4), "y": max(0, top - 4), "width": w + 9, "height": h + 9},
        "width": width,
        "height": height,
    }


def main() -> None:
    FIXTURES.mkdir(parents=True, exist_ok=True)
    batch = FIXTURES / "batch"
    batch.mkdir(exist_ok=True)
    (batch / "same-name-a").mkdir(exist_ok=True)
    (batch / "same-name-b").mkdir(exist_ok=True)

    metadata: dict[str, dict] = {}

    coffee = load_photo("coffee-shop.jpg")
    street = load_photo("street.jpg")
    pavement = load_photo("pavement.jpg")

    # Clean photographs full of real signs, shopfront lettering and street
    # numbers. These are false-positive checks for the candidate finder.
    save_jpeg(coffee, FIXTURES / "coffee-shop-clean.jpg")
    save_jpeg(street, FIXTURES / "street-clean.jpg")
    save_jpeg(pavement, FIXTURES / "pavement-clean.jpg")
    # A clean copy with a bottom-centre subtitle: subtitles must never become
    # automatic candidates (the detector only searches corner windows).
    subtitle_image = coffee.copy()
    draw_subtitle(subtitle_image)
    save_jpeg(subtitle_image, FIXTURES / "subtitle-clean.jpg")

    # Top-left station sign. Kept as a known false-positive stress fixture.
    station_image = street.copy()
    draw_station_sign(station_image)
    save_jpeg(station_image, FIXTURES / "station-sign.jpg")

    # Watermarked real photographs. The watermark is added here, never baked
    # into the CC0 source materials.
    pavement_wm = pavement.copy()
    box = draw_watermark(pavement_wm, color=(255, 255, 255), opacity=205, text="© GARDEN REVIEW", scale=0.92)
    save_jpeg(pavement_wm, FIXTURES / "pavement-watermark-light.jpg")
    metadata["pavement-watermark-light.jpg"] = {
        "width": pavement_wm.width,
        "height": pavement_wm.height,
        "source": "Stone bricks for pavement (2).jpg",
        "watermark": box,
        "kind": "light translucent text + icon on textured stone",
    }

    coffee_wm = coffee.copy()
    box = draw_watermark(coffee_wm, color=(255, 255, 255), opacity=186, text="© STREET JOURNAL", scale=0.9)
    save_jpeg(coffee_wm, FIXTURES / "coffee-watermark-light.jpg")
    metadata["coffee-watermark-light.jpg"] = {
        "width": coffee_wm.width,
        "height": coffee_wm.height,
        "source": "Green New York coffee shop entrance (Unsplash).jpg",
        "watermark": box,
        "kind": "light translucent text + icon over shopfront",
    }

    street_wm = street.copy()
    box = draw_watermark(street_wm, color=(255, 255, 255), opacity=183, text="© CITY WANDER", scale=0.9)
    save_jpeg(street_wm, FIXTURES / "street-watermark-light.jpg")
    metadata["street-watermark-light.jpg"] = {
        "width": street_wm.width,
        "height": street_wm.height,
        "source": "7th Avenue in Ybor City, Tampa, Florida, on 16 January 2025.jpg",
        "watermark": box,
        "kind": "light translucent text + icon over street photo",
    }

    # Dark translucent watermark at top-left over a bright sky.
    dark_wm = street.copy()
    box = draw_watermark(
        dark_wm,
        color=(12, 20, 30),
        opacity=164,
        location="top-left",
        text="© CITY WANDER",
        scale=0.88,
    )
    save_jpeg(dark_wm, FIXTURES / "street-watermark-dark.jpg")
    metadata["street-watermark-dark.jpg"] = {
        "width": dark_wm.width,
        "height": dark_wm.height,
        "source": "7th Avenue in Ybor City, Tampa, Florida, on 16 January 2025.jpg",
        "watermark": box,
        "kind": "dark translucent text + icon on sky",
    }

    # A smooth synthetic image for the fast (diffusion) mode.
    gradient = make_gradient_sky(900, 600, seed=11)
    box = draw_watermark(
        gradient,
        color=(255, 255, 255),
        opacity=170,
        text="© SKYLINE STUDIO",
        scale=1.04,
    )
    save_jpeg(gradient, FIXTURES / "gradient-watermark-light.jpg")
    metadata["gradient-watermark-light.jpg"] = {
        "width": gradient.width,
        "height": gradient.height,
        "source": "generated locally by scripts/generate_fixtures.py",
        "watermark": box,
        "kind": "light translucent text + icon on a smooth gradient",
    }

    # A high-frequency repeating stone pattern for fine-mode evaluation.
    texture = pavement.crop((0, 0, 900, 600)).copy()
    box = draw_watermark(
        texture,
        color=(255, 255, 255),
        opacity=180,
        text="© STONE FLOOR",
        scale=1.0,
    )
    save_jpeg(texture, FIXTURES / "texture-watermark-light.jpg")
    metadata["texture-watermark-light.jpg"] = {
        "width": texture.width,
        "height": texture.height,
        "source": "Stone bricks for pavement (2).jpg (cropped)",
        "watermark": box,
        "kind": "light translucent text + icon on textured pavement",
    }

    transparent_meta = make_transparent_fixture()
    metadata["transparent-fixture.png"] = {
        "width": transparent_meta["width"],
        "height": transparent_meta["height"],
        "source": "generated locally by scripts/generate_fixtures.py",
        "watermark": transparent_meta["watermark"],
        "kind": "transparent PNG; JPG export background test",
    }

    # EXIF orientation 6: stored raw pixels are 540×360 and must be displayed
    # and processed as a 360×540 portrait after orientation correction.
    oriented = pavement.crop((320, 0, 960, 960)).resize((360, 540), Image.Resampling.LANCZOS)
    oriented_box = draw_watermark(
        oriented,
        color=(255, 255, 255),
        opacity=188,
        text="© EXIF PHOTO",
        scale=1.1,
    )
    stored_raw = oriented.rotate(90, expand=True)
    exif = Image.Exif()
    exif[0x0112] = 6
    stored_raw.save(
        FIXTURES / "exif-oriented.jpg",
        format="JPEG",
        quality=90,
        optimize=True,
        exif=exif,
    )
    metadata["exif-oriented.jpg"] = {
        "width": 360,
        "height": 540,
        "watermark": oriented_box,
        "source": "Stone bricks for pavement (2).jpg (cropped)",
        "exif_orientation": 6,
        "kind": "EXIF-rotated portrait; must become 360×540",
    }

    # 20-item batch: mixed dimensions and aspect ratios, plus two different
    # images that deliberately share the same filename.
    sources = [
        ("coffee-shop.jpg", (220, 30, 1060, 850)),
        ("street.jpg", (100, 40, 1180, 700)),
        ("pavement.jpg", (60, 100, 1220, 930)),
    ]
    sizes = [
        (560, 420), (480, 320), (640, 360), (520, 520), (720, 405),
        (420, 315), (600, 450), (480, 640), (640, 400), (540, 360),
        (720, 480), (450, 300), (500, 500), (620, 413), (480, 360),
        (640, 426), (540, 405), (720, 540), (420, 336), (600, 400),
    ]
    rng = random.Random(2026)
    for index, (w, h) in enumerate(sizes, start=1):
        filename = f"batch-{index:02d}.jpg"
        src_name, crop = sources[index % len(sources)]
        base = load_photo(src_name).crop(crop).resize((w, h), Image.Resampling.LANCZOS)
        # Use varied subtle colour changes to avoid identical pixel output while
        # keeping the watermark in the same relative position.
        layer = Image.new("RGB", (w, h), (rng.randint(0, 18), rng.randint(0, 15), rng.randint(0, 14)))
        base = Image.blend(base, layer, 0.055)
        box = draw_watermark(
            base,
            color=(255, 255, 255),
            opacity=188,
            text="© WALLPAPER STUDIO",
            scale=1.05,
        )
        save_jpeg(base, batch / filename, quality=82)
        metadata[f"batch/{filename}"] = {
            "width": w,
            "height": h,
            "watermark": box,
            "source": src_name,
        }

    # Same filename, different dimensions/images. The ZIP must number them.
    for short, src_name, crop, (w, h) in [
        ("a", "coffee-shop.jpg", (220, 30, 1060, 850), (500, 380)),
        ("b", "street.jpg", (100, 40, 1180, 700), (520, 340)),
    ]:
        base = load_photo(src_name).crop(crop).resize((w, h), Image.Resampling.LANCZOS)
        box = draw_watermark(
            base,
            color=(255, 255, 255),
            opacity=188,
            text="© SAME NAME",
            scale=1.05,
        )
        path = batch / f"same-name-{short}" / "同名图片.jpg"
        save_jpeg(base, path, quality=82)
        metadata[f"batch/same-name-{short}/同名图片.jpg"] = {
            "width": w,
            "height": h,
            "watermark": box,
            "source": src_name,
        }

    (FIXTURES / "fixtures.json").write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Generated {len(metadata)} fixture entries in {FIXTURES}")


if __name__ == "__main__":
    main()
