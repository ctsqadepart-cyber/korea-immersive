# -*- coding: utf-8 -*-
"""
下載首爾與釜山行政界（OpenStreetMap，經 Nominatim 簡化）並存成 data/korea-outline.json。
前端用它在 3D 地球上畫出發光的市界線。只使用 Python 標準函式庫。

用法（在專案根目錄）：
    py -3 tools/fetch_outline.py
"""
import json
import os
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "korea-outline.json")
# 以 Nominatim 取得首爾特別市、釜山廣域市的行政界（OSM relation 簡化版）
QUERIES = [("서울특별시", "首爾"), ("부산광역시", "釜山")]


def fetch(q):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({
        "q": q, "countrycodes": "kr", "format": "json", "limit": 1,
        "polygon_geojson": 1, "polygon_threshold": 0.0008,  # 約 80 m 的簡化容許值
    })
    req = urllib.request.Request(url, headers={"User-Agent": "korea-immersive-build/1.0"})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)[0]["geojson"]


def main():
    rings = []
    for q, _ in QUERIES:
        geom = fetch(q)
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        # 只保留外框（環），座標四捨五入到小數點 5 位以縮小檔案
        rings += [[[round(x, 5), round(y, 5)] for x, y in poly[0]] for poly in polys]
        time.sleep(2)  # Nominatim 使用規範：每秒最多 1 次
    rings.sort(key=len, reverse=True)
    data = {"name": "首爾・釜山", "source": "© OpenStreetMap contributors (ODbL)",
            "fetched": time.strftime("%Y-%m-%d"), "rings": rings}
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
    print("市界點數：", sum(len(r) for r in rings), "→", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
