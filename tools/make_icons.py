# -*- coding: utf-8 -*-
"""
產生 PWA／iPhone 主畫面用的 PNG 圖示（與 assets/icons/icon.svg 同一個設計：雪山與薰衣草田）。
只用 Python 標準函式庫：以「點是否在多邊形內」逐像素繪製，並做 4×4 超取樣抗鋸齒。

用法：py -3 tools/make_icons.py
"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "icons")

BG = (15, 23, 32)
SUN = (255, 181, 71)
MOUNTAIN = (79, 125, 150)
SNOW = (238, 243, 248)
LAVENDER = (162, 155, 254)
# 雪山與薰衣草田（64×64 設計座標的多邊形）；前面的會蓋住後面的
PARTS = [
    (SNOW,     [(32, 18), (39, 27.5), (35, 26), (32, 29), (29, 26), (25, 27.5)]),
    (LAVENDER, [(8, 50), (56, 50), (56, 56), (8, 56)]),
    (MOUNTAIN, [(8, 50), (32, 18), (56, 50)]),
]


def inside(x, y, poly):
    """射線法判斷點是否在多邊形內"""
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def color_at(x, y, rounded):
    """回傳 64×64 設計座標中某點的顏色（None 代表透明）"""
    if rounded:
        r = 14
        cx = min(max(x, r), 64 - r)
        cy = min(max(y, r), 64 - r)
        if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
            return None
    for color, poly in PARTS:
        if inside(x, y, poly):
            return color
    if (x - 48) ** 2 + (y - 15) ** 2 <= 25:
        return SUN
    return BG


def render(size, rounded=True):
    ss = 4
    rows = []
    for py in range(size):
        row = bytearray([0])  # 每列開頭的濾波類型（0 = None）
        for px in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    x = (px + (sx + 0.5) / ss) * 64 / size
                    y = (py + (sy + 0.5) / ss) * 64 / size
                    c = color_at(x, y, rounded)
                    if c:
                        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 255
            n = ss * ss
            a = acc[3] / n
            if a:
                row += bytes([int(acc[0] / (acc[3] / 255)), int(acc[1] / (acc[3] / 255)), int(acc[2] / (acc[3] / 255)), int(a)])
            else:
                row += bytes(4)
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    os.makedirs(OUT, exist_ok=True)
    # iPhone 主畫面圖示不要透明圓角（系統會自行裁切），所以 180 用方形
    for size, rounded in ((180, False), (192, True), (512, True)):
        path = os.path.join(OUT, f"icon-{size}.png")
        with open(path, "wb") as fh:
            fh.write(render(size, rounded))
        print("已產生", os.path.relpath(path, ROOT))


if __name__ == "__main__":
    main()
