# -*- coding: utf-8 -*-
"""
從 OpenStreetMap（Overpass API）下載各景點周邊的建築物輪廓，
並以 Terrain Tiles（Terrarium 格式，AWS Open Data）取得每棟建築的地面高度，
輸出成前端可直接讀取的精簡 JSON（data/buildings/<區域>.json）。

‧ 只使用 Python 標準函式庫（不需 pip install）。
‧ Overpass 與 Terrain Tiles 皆為免費、免金鑰的服務；請勿高頻率重複執行。

用法（在專案根目錄）：
    py -3 tools/fetch_buildings.py            # 下載尚未下載的區域（--force 全部重抓）
    py -3 tools/fetch_buildings.py gamcheon   # 只下載指定區域
若出現 SSL 憑證錯誤，可設定環境變數 SSL_CERT_FILE 指向 certifi 的 cacert.pem。
"""
import json
import math
import os
import struct
import sys
import time
import urllib.parse
import urllib.request
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "data", "buildings")
UA = {"User-Agent": "korea-immersive-build/1.0 (static site data build)"}
# Overpass 公共伺服器（主站忙碌時依序改用鏡像站）
OVERPASS_SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
DEM_Z = 14  # Terrarium 取到 z14（赤道約 9 m 網格；韓國緯度約 7 m）

# 區域範圍：西、南、東、北（經緯度）
AREAS = {
    # --- 首爾 ---
    "gyeongbok":   (126.9730, 37.5770, 126.9830, 37.5840),  # 景福宮・光化門
    "bukchon":     (126.9830, 37.5790, 126.9890, 37.5850),  # 北村韓屋村
    "changdeok":   (126.9890, 37.5780, 126.9960, 37.5830),  # 昌德宮
    "jongmyo":     (126.9930, 37.5720, 127.0000, 37.5770),  # 宗廟
    "deoksu":      (126.9730, 37.5630, 126.9800, 37.5680),  # 德壽宮・市政廳
    "cheonggye":   (126.9800, 37.5670, 126.9900, 37.5710),  # 清溪川
    "ddp":         (127.0060, 37.5650, 127.0140, 37.5700),  # 東大門設計廣場
    "namsan":      (126.9840, 37.5490, 126.9930, 37.5540),  # 南山首爾塔
    "myeongdong":  (126.9830, 37.5610, 126.9910, 37.5650),  # 明洞聖堂
    "banpo":       (126.9930, 37.5100, 127.0010, 37.5160),  # 盤浦大橋
    "lotte":       (127.0990, 37.5090, 127.1090, 37.5150),  # 樂天世界塔・石村湖
    # --- 釜山 ---
    "haeundae":    (129.1560, 35.1570, 129.1680, 35.1630),  # 海雲台
    "gwangalli":   (129.1100, 35.1500, 129.1200, 35.1560),  # 廣安里
    "cinema":      (129.1230, 35.1690, 129.1310, 35.1740),  # 釜山影像中心（Centum City）
    "yonggungsa":  (129.2200, 35.1860, 129.2260, 35.1910),  # 海東龍宮寺
    "oryukdo":     (129.1200, 35.0970, 129.1270, 35.1020),  # 五六島
    "beomeosa":    (129.0630, 35.2805, 129.0700, 35.2850),  # 梵魚寺
    "gamcheon":    (129.0070, 35.0950, 129.0140, 35.1000),  # 甘川洞文化村
    "jagalchi":    (129.0270, 35.0940, 129.0345, 35.0984),  # 札嘎其市場
    "yongdusan":   (129.0300, 35.0990, 129.0360, 35.1030),  # 龍頭山公園・釜山塔
    "taejongdae":  (129.0830, 35.0490, 129.0910, 35.0540),  # 太宗臺
    "songdo":      (129.0150, 35.0740, 129.0220, 35.0790),  # 松島
    "un-memorial": (129.0920, 35.1260, 129.1000, 35.1310),  # 聯合國紀念公園
}


def http_get(url, data=None, retries=4):
    """下載網址內容；遇到暫時性錯誤（429/5xx）時等待後重試。"""
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers=UA)
            with urllib.request.urlopen(req, timeout=180) as res:
                return res.read()
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if err.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(15 * (attempt + 1))
                continue
            raise
    return None


# ---------- PNG 解碼（標準函式庫版，僅支援地理院磚使用的 8-bit RGB/RGBA/索引色） ----------
def decode_png(raw):
    """把 PNG 位元組解成 (寬, 高, 每列 RGB tuple 清單)。"""
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("不是 PNG 檔")
    pos, idat, palette = 8, b"", None
    width = height = color_type = 0
    while pos < len(raw):
        length = struct.unpack(">I", raw[pos:pos + 4])[0]
        ctype = raw[pos + 4:pos + 8]
        body = raw[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, depth, color_type = struct.unpack(">IIBB", body[:10])
            if depth != 8:
                raise ValueError("只支援 8-bit PNG")
        elif ctype == b"PLTE":
            palette = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif ctype == b"IDAT":
            idat += body
        elif ctype == b"IEND":
            break
    bpp = {2: 3, 6: 4, 3: 1}[color_type]
    data = zlib.decompress(idat)
    stride = width * bpp
    rows, prev = [], bytearray(stride)
    i = 0
    for _ in range(height):
        ftype = data[i]
        line = bytearray(data[i + 1:i + 1 + stride])
        i += 1 + stride
        # 依 PNG 規格還原每列的濾波
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if ftype == 1:
                line[x] = (line[x] + a) & 255
            elif ftype == 2:
                line[x] = (line[x] + b) & 255
            elif ftype == 3:
                line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif ftype == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        prev = line
        if color_type == 3:
            rows.append([palette[v] for v in line])
        else:
            rows.append([tuple(line[k:k + 3]) for k in range(0, stride, bpp)])
    return width, height, rows


_dem_cache = {}


def dem_tile(x, y):
    """取得（並快取）一張 z14 高程磚，回傳 256×256 的高度陣列（公尺，無資料為 None）。"""
    key = (x, y)
    if key not in _dem_cache:
        raw = http_get(DEM_URL.format(z=DEM_Z, x=x, y=y))
        heights = None
        if raw:
            _, _, rows = decode_png(raw)
            heights = []
            for row in rows:
                out = []
                for r, g, b in row:
                    # Terrarium：h = R·256 + G + B/256 − 32768；海面與海底壓到 0
                    out.append(max(0.0, r * 256 + g + b / 256 - 32768))
                heights.append(out)
        _dem_cache[key] = heights
    return _dem_cache[key]


def elevation(lon, lat):
    """以 z14 高程磚取得某點的標高（公尺）。"""
    n = 2 ** DEM_Z
    fx = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    fy = (1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * n
    tx, ty = int(fx), int(fy)
    tile = dem_tile(tx, ty)
    if not tile:
        return 0.0
    px = min(255, int((fx - tx) * 256))
    py = min(255, int((fy - ty) * 256))
    v = tile[py][px]
    return v if v is not None else 0.0


# ---------- 建築高度推估 ----------
def building_height(tags):
    """依 OSM 標籤推估建築高度（公尺）。"""
    for key in ("height", "building:height"):
        if key in tags:
            try:
                return max(2.5, min(700.0, float(tags[key].replace("m", "").strip())))
            except ValueError:
                pass
    if "building:levels" in tags:
        try:
            return max(1, float(tags["building:levels"])) * 3.2 + 1.0
        except ValueError:
            pass
    kind = tags.get("building", "yes")
    if kind in ("shed", "garage", "garages", "roof", "hut", "carport"):
        return 3.0
    if kind in ("temple", "shrine", "church", "cathedral"):
        return 9.0
    if kind in ("apartments", "commercial", "hotel", "office", "retail", "hospital", "school"):
        return 12.0
    return 8.0  # 一般低層住宅（韓國多為 2–3 層）


def kind_of(tags):
    """把建築分成前端配色用的幾種類別。"""
    kind = tags.get("building", "yes")
    roof = tags.get("roof:material", "")
    if roof in ("thatch", "grass") or tags.get("building:architecture") == "gassho-zukuri":
        return "thatch"
    if kind in ("temple", "shrine") or "amenity" in tags and tags["amenity"] == "place_of_worship":
        return "temple"
    if tags.get("historic") or kind == "castle":
        return "historic"
    if kind in ("apartments", "commercial", "hotel", "office", "retail", "hospital", "school"):
        return "large"
    return "house"


def fetch_area(name, bbox):
    """下載單一區域並寫出 JSON。"""
    w, s, e, n = bbox
    query = f"""
[out:json][timeout:120];
way["building"]({s},{w},{n},{e});
out body geom;
"""
    body = urllib.parse.urlencode({"data": query}).encode()
    raw, last_err = None, None
    for server in OVERPASS_SERVERS:
        try:
            raw = http_get(server, data=body, retries=2)
            if raw:
                break
        except Exception as err:  # 換下一個伺服器
            last_err = err
    if not raw:
        raise RuntimeError(f"Overpass 下載失敗：{last_err}")
    ways = json.loads(raw)["elements"]
    items = []
    for way in ways:
        geom = way.get("geometry") or []
        if len(geom) < 4:
            continue
        coords = []
        for pt in geom[:-1]:  # 最後一點與第一點相同，省略
            coords += [round(pt["lon"], 6), round(pt["lat"], 6)]
        clon = sum(coords[0::2]) / (len(coords) / 2)
        clat = sum(coords[1::2]) / (len(coords) / 2)
        tags = way.get("tags", {})
        items.append({
            "h": round(building_height(tags), 1),
            "b": round(elevation(clon, clat), 1),
            "k": kind_of(tags),
            "c": coords,
        })
    out = {"area": name, "bbox": list(bbox), "count": len(items),
           "source": "© OpenStreetMap contributors (ODbL)；標高：Terrain Tiles (Mapzen, AWS Open Data)",
           "fetched": time.strftime("%Y-%m-%d"), "buildings": items}
    path = os.path.join(OUT_DIR, f"{name}.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"{name}: {len(items)} 棟 → {os.path.relpath(path, ROOT)}")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv  # 加 --force 才會重新下載已存在的區域
    names = args or list(AREAS)
    for name in names:
        if name not in AREAS:
            print("未知區域：", name)
            continue
        if not force and not args and os.path.exists(os.path.join(OUT_DIR, f"{name}.json")):
            print(f"{name}: 已存在，略過（加 --force 重新下載）")
            continue
        try:
            fetch_area(name, AREAS[name])
        except Exception as err:
            print(f"{name}: 失敗 → {err}")
        sys.stdout.flush()
        time.sleep(5)  # 對 Overpass 公共伺服器保持禮貌
    # 寫出索引檔，前端依此判斷何時載入哪個區域
    index = []
    for name, bbox in AREAS.items():
        path = os.path.join(OUT_DIR, f"{name}.json")
        if os.path.exists(path):
            index.append({"id": name, "bbox": list(bbox), "file": f"data/buildings/{name}.json"})
    with open(os.path.join(OUT_DIR, "index.json"), "w", encoding="utf-8") as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
