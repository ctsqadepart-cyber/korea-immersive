# -*- coding: utf-8 -*-
"""
依 data/places.json 產生 CREDITS.md（照片作者與授權、圖資來源）。
新增或更換照片後請重新執行：py -3 tools/make_credits.py
"""
import json
import os
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

HEADER = """# 資料來源與授權

本網站不使用任何付費 API，所有資料皆來自下列免費、開放的來源。轉載或修改本專案時，請保留本頁的出處標示。

## 地圖、地形與建築

| 資料 | 來源 | 授權／條件 |
| --- | --- | --- |
| 3D 地球引擎 | [CesiumJS](https://cesium.com/platform/cesiumjs/)（不使用 Cesium ion） | Apache License 2.0 |
| 環景檢視 | [Three.js](https://threejs.org/) | MIT License |
| 衛星影像（底圖） | [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH（含修改過的 Copernicus Sentinel 資料） | CC BY-NC-SA 4.0（非商業用途） |
| 高解析航照（近距離） | [Esri World Imagery](https://www.esri.com/)（Esri, Maxar, Earthstar Geographics, and the GIS User Community） | 依 Esri 使用條款，須標示出處；可在 `data/config.json` 移除 `imagery.photoHD` |
| 高程（全球） | [Terrain Tiles（Mapzen／AWS Open Data）](https://registry.opendata.aws/terrain-tiles/) | 依各資料來源標示（見 AWS Open Data 說明） |
| 地圖底圖 | [OpenStreetMap](https://www.openstreetmap.org/copyright) | © OpenStreetMap contributors，ODbL；圖磚使用須遵守 [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) |
| 3D 建築輪廓、市界 | OpenStreetMap（經 Overpass API、Nominatim 下載） | © OpenStreetMap contributors，ODbL |
| 街景（選用） | [Mapillary](https://www.mapillary.com/) | 依 Mapillary 使用條款；影像為 CC BY-SA 4.0 |
| 附近照片（即時查詢） | [Wikimedia Commons API](https://commons.wikimedia.org/) | 每張照片的作者與授權顯示於網站中 |
| 語音導覽 | 瀏覽器內建 Web Speech API | — |

## 景點照片（Wikimedia Commons）

以下照片皆直接由 Wikimedia Commons 顯示（未下載、未修改），作者與授權如下：

| 景點 | 照片 | 作者 | 授權 |
| --- | --- | --- | --- |
"""


def main():
    with open(os.path.join(ROOT, "data", "places.json"), encoding="utf-8") as fh:
        places = json.load(fh)["places"]
    rows = []
    for p in places:
        items = p.get("photos", []) + ([dict(p["panorama"], pano=True)] if p.get("panorama") else [])
        for ph in items:
            file_ = ph["file"].replace(" ", "_")
            url = "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(file_)
            label = file_.replace("|", "\\|") + ("（環景）" if ph.get("pano") else "")
            author = ph["author"].replace("|", "\\|")
            rows.append(f"| {p['name']['zh-TW']} | [{label}]({url}) | {author} | {ph['license']} |")
    text = HEADER + "\n".join(rows) + "\n\n「附近的實景照片」為即時從 Commons 查詢，每張照片的作者與授權顯示在照片說明中。\n"
    with open(os.path.join(ROOT, "CREDITS.md"), "w", encoding="utf-8") as fh:
        fh.write(text)
    print(f"已產生 CREDITS.md（{len(rows)} 張照片）")


if __name__ == "__main__":
    main()
