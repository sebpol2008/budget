"""
Genererar appens ikoner som PNG-filer utan externa bibliotek (bara Pythons standardbibliotek).

Kör från projektets rotmapp:
    python tools/make_icons.py

Skapar:
    icons/icon-192.png         (Android / manifest)
    icons/icon-512.png         (Android / manifest, splash screen)
    icons/apple-touch-icon.png (180x180, iPhone hemskärm)

Ikonen: mörk bakgrund, ett grönt mynt med tre stigande staplar.
Bakgrunden täcker hela ytan och motivet håller sig inom mittersta ~60 %,
så att ikonen även fungerar som "maskable" (Android beskär den till cirkel/droppe).
Den här mappen (tools/) behövs inte för att appen ska fungera.
"""

import math
import os
import struct
import zlib

BG = (15, 17, 21)        # --bg i style.css
COIN = (74, 222, 128)    # --accent i style.css
BAR = (15, 17, 21)       # staplarna "skärs ut" ur myntet


def clamp01(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x


def blend(dst, src, alpha):
    return tuple(round(d + (s - d) * alpha) for d, s in zip(dst, src))


def rect_coverage(px, py, x0, y0, x1, y1):
    """Hur stor del av pixeln (px, py) som täcks av rektangeln – ger mjuka kanter."""
    cx = clamp01(min(px + 1, x1) - max(px, x0))
    cy = clamp01(min(py + 1, y1) - max(py, y0))
    return cx * cy


def render(size):
    s = size
    cx = cy = s / 2
    radius = s * 0.30

    # Tre staplar, centrerade i myntet, stigande höjd
    bar_w = s * 0.075
    gap = s * 0.045
    heights = [s * 0.13, s * 0.20, s * 0.27]
    base_y = cy + s * 0.135
    total_w = 3 * bar_w + 2 * gap
    start_x = cx - total_w / 2
    bars = []
    for i, h in enumerate(heights):
        x0 = start_x + i * (bar_w + gap)
        bars.append((x0, base_y - h, x0 + bar_w, base_y))

    rows = []
    for y in range(s):
        row = bytearray([0])  # filtertyp 0 för varje rad
        for x in range(s):
            color = BG
            dist = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            coin_a = clamp01(radius - dist + 0.5)
            if coin_a > 0:
                color = blend(color, COIN, coin_a)
                bar_a = max(rect_coverage(x, y, *b) for b in bars)
                if bar_a > 0:
                    color = blend(color, BAR, bar_a * coin_a)
            row.extend(color)
        rows.append(bytes(row))
    return b"".join(rows)


def write_png(path, size):
    raw = render(size)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8 bit, RGB
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"Skapade {path} ({size}x{size})")


if __name__ == "__main__":
    os.makedirs("icons", exist_ok=True)
    write_png("icons/icon-192.png", 192)
    write_png("icons/icon-512.png", 512)
    write_png("icons/apple-touch-icon.png", 180)
