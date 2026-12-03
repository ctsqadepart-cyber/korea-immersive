# -*- coding: utf-8 -*-
"""
專案檢查（部署前或 GitHub Actions 中自動執行）。只用 Python 標準函式庫。

檢查項目：
  1. data/*.json 都是合法 JSON
  2. 每個景點都有四種語言的名稱、簡介、歷史、提示，以及座標、照片
  3. 路線引用的景點都存在；景點引用的建築區域檔都存在
  4. i18n.json 每個字串都有四種語言
  5. index.html 參照的本機檔案都存在
  6. CREDITS.md 與 places.json 的照片清單一致（不一致請執行 tools/make_credits.py）

用法：py -3 tools/check.py   （有錯誤時結束代碼為 1）
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = ("zh-TW", "ja", "ko", "en")
errors = []


def load(rel):
    path = os.path.join(ROOT, rel)
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception as err:  # noqa: BLE001
        errors.append(f"{rel}：無法讀取或不是合法 JSON（{err}）")
        return None


def need_langs(obj, where):
    if not isinstance(obj, dict) or any(not obj.get(l) for l in LANGS):
        errors.append(f"{where}：缺少語言 {[l for l in LANGS if not (isinstance(obj, dict) and obj.get(l))]}")


def main():
    config = load("data/config.json")
    places_doc = load("data/places.json")
    routes_doc = load("data/routes.json")
    i18n = load("data/i18n.json")
    bindex = load("data/buildings/index.json") or []
    load("data/korea-outline.json")
    for b in bindex:
        load(b["file"])

    ids = set()
    if places_doc:
        region_ids = {r["id"] for r in places_doc["regions"]}
        for r in places_doc["regions"]:
            need_langs(r["name"], f"地區 {r['id']}")
        building_ids = {b["id"] for b in bindex}
        for p in places_doc["places"]:
            pid = p.get("id", "?")
            if pid in ids:
                errors.append(f"景點 id 重複：{pid}")
            ids.add(pid)
            for key in ("name", "summary", "history", "tips"):
                need_langs(p.get(key), f"景點 {pid}.{key}")
            lon, lat = p.get("coords", [0, 0])
            if not (125.5 < lon < 130.0 and 34.5 < lat < 38.0):
                errors.append(f"景點 {pid}：座標 {p.get('coords')} 不在首爾／釜山附近")
            if p.get("region") not in region_ids:
                errors.append(f"景點 {pid}：未知地區 {p.get('region')}")
            if not p.get("photos"):
                errors.append(f"景點 {pid}：沒有照片")
            for ph in p.get("photos", []) + ([p["panorama"]] if p.get("panorama") else []):
                if not (ph.get("file") and ph.get("author") and ph.get("license")):
                    errors.append(f"景點 {pid}：照片缺少 file/author/license → {ph}")
            if p.get("buildings") and p["buildings"] not in building_ids:
                errors.append(f"景點 {pid}：找不到建築區域 {p['buildings']}")
    if routes_doc:
        for r in routes_doc["routes"]:
            for key in ("name", "description", "duration"):
                need_langs(r.get(key), f"路線 {r['id']}.{key}")
            for s in r["stops"]:
                if s not in ids:
                    errors.append(f"路線 {r['id']}：找不到景點 {s}")
            if len(r["stops"]) < 2:
                errors.append(f"路線 {r['id']}：至少需要兩站")
    if i18n:
        codes = [l["code"] for l in i18n["languages"]]
        if tuple(codes) != LANGS:
            errors.append(f"i18n.json 語言清單應為 {LANGS}，目前是 {codes}")
        for key, val in i18n["strings"].items():
            need_langs(val, f"介面字串 {key}")
    if config and config.get("mapillaryToken", "").startswith("MLY|") and os.environ.get("CI"):
        print("提醒：config.json 含 Mapillary Token，部署後任何人都看得到（Mapillary 的 client token 本來就設計為公開，但請確認是你的帳號）。")

    # index.html 參照的本機檔案
    with open(os.path.join(ROOT, "index.html"), encoding="utf-8") as fh:
        html = fh.read()
    for ref in re.findall(r'(?:src|href)="([^"#:]+)"', html):
        if not os.path.exists(os.path.join(ROOT, ref)):
            errors.append(f"index.html 參照的檔案不存在：{ref}")
    for mod in re.findall(r"from '\./([\w-]+\.js)'", "".join(
            open(os.path.join(ROOT, "js", f), encoding="utf-8").read() for f in os.listdir(os.path.join(ROOT, "js")))):
        if not os.path.exists(os.path.join(ROOT, "js", mod)):
            errors.append(f"找不到 JS 模組：js/{mod}")

    # CREDITS.md 是否涵蓋所有照片
    credits_path = os.path.join(ROOT, "CREDITS.md")
    if places_doc and os.path.exists(credits_path):
        with open(credits_path, encoding="utf-8") as fh:
            credits = fh.read()
        for p in places_doc["places"]:
            for ph in p.get("photos", []) + ([p["panorama"]] if p.get("panorama") else []):
                if ph["file"].replace(" ", "_") not in credits:
                    errors.append(f"CREDITS.md 缺少照片 {ph['file']}（請執行 py -3 tools/make_credits.py）")

    if errors:
        print(f"發現 {len(errors)} 個問題：")
        for e in errors:
            print("  ✗", e)
        sys.exit(1)
    print(f"檢查通過：{len(ids)} 個景點、{len(routes_doc['routes']) if routes_doc else 0} 條路線、{len(bindex)} 個建築區域。")


if __name__ == "__main__":
    main()
