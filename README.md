# 韓國沉浸式旅遊：首爾與釜山 Korea Immersive Travel

類似 Google Immersive View 的**韓國首爾與釜山 3D 互動旅遊網站**（由 `korea-immersive` 改作），首爾與釜山各分兩區、各 6 個景點。

**不使用任何付費 API，也不需要任何金鑰**（Mapillary 街景為選用，見下方說明）。

## 功能

| # | 功能 | 說明 |
| --- | --- | --- |
| 1 | 3D 地圖視圖 | CesiumJS 3D 地球；Terrain Tiles 全球高程＋衛星／航空照片，景點周邊有 OpenStreetMap 3D 建築 |
| 2 | 自由飛行 | 桌機 W/A/S/D、Q/E、滑鼠拖曳轉向、Shift 加速；手機虛擬搖桿＋升降鈕；自動防撞地 |
| 3 | 景點標記 | 24 個景點，依類別（湖泊、岬角、花田、溫泉、山岳、城郭、老街、動物園等）顯示圖示、光柱與名稱；可依地區篩選、三語搜尋 |
| 4 | 沉浸模式 | 點景點後以電影運鏡飛入並自動環繞，可隨時拖曳改變角度 |
| 5 | 街景照片 | 精選 Wikimedia Commons 照片輪播＋即時查詢附近照片；燈箱支援縮放、滑動；Three.js 環景照片；Mapillary 街景 |
| 6 | 模擬旅遊路線 | 6 條路線，無人機沿空中弧線飛行、鏡頭追蹤，每站自動環繞並朗讀介紹 |
| 7 | 景點歷史資訊 | 每個景點有簡介、歷史、旅遊提示與維基百科連結 |
| 8 | 語音導覽 | 瀏覽器內建語音合成（Web Speech API），依語言自動選擇聲音 |
| 9 | 多語言 | 繁體中文／日本語／한국어／English，介面與景點內容皆完整翻譯 |
| 10 | 夜景模式 | 底圖轉為夜色、建築亮燈、光柱發光；時間滑桿可調整太陽位置與陰影 |
| 11 | 全螢幕模式 | Fullscreen API；iPhone 改為隱藏介面，並可「加入主畫面」以 App 形式全螢幕開啟 |
| 12 | 支援手機 | 底部抽屜式面板、觸控手勢、依裝置效能自動調整畫質 |
| 13 | JSON 資料 | 景點、路線、介面文字、設定、建築皆為 `data/` 下的 JSON |

## 景點（四區，共 24 個）

| 區域 | 景點 |
| --- | --- |
| 首爾・古都與北漢山 | 景福宮・光化門、昌德宮・後苑、北村韓屋村、宗廟、德壽宮・石牆路、北漢山國立公園 |
| 首爾・都心、漢江與江南 | 清溪川、東大門設計廣場（DDP）、南山・N 首爾塔、明洞聖堂、盤浦大橋・月光彩虹噴泉、樂天世界塔・石村湖 |
| 釜山・海雲台與東部 | 海雲台海水浴場、廣安里・廣安大橋、海東龍宮寺、釜山電影殿堂、五六島、梵魚寺 |
| 釜山・南浦與西南部 | 甘川洞文化村、札嘎其市場、龍頭山公園・釜山塔、太宗臺、松島海水浴場、釜山聯合國紀念公園 |

路線：首爾宮殿巡禮、首爾都心與夜景、首爾山與城、釜山海岸線與夜景、釜山南浦老街與港口、縱貫韓國（首爾→釜山）。

## 與韓國／日本版的差異

- 底圖：Sentinel-2 cloudless（EOX）＋近距離 Esri World Imagery；地形：Terrain Tiles（Terrarium）。日本國土地理院圖資不涵蓋韓國。
- 時間以韓國時間（UTC+9）為準；範圍外的圖磚由 OpenStreetMap 補底。
- Esri 圖層可在 `data/config.json` 刪除 `imagery.photoHD` 關閉（解析度會降為約 10 m）。
- 市界：`tools/fetch_outline.py`（首爾、釜山）；建築：`tools/fetch_buildings.py`（23 個區域）。
- 預設連接埠 9010（`KOREA_PORT`）；全域變數 `window.koreaApp`。

## 快速開始

```powershell
py -3 tools/serve.py
```

開啟 <http://127.0.0.1:9010/>。Windows 也可以直接雙擊 `啟動網站.cmd`。詳細的安裝、部署到 GitHub Pages、手機測試與資料更新方式請見 **[INSTALL.md](INSTALL.md)**。

> 網站使用 ES 模組與 `fetch()` 讀取 JSON，直接雙擊 `index.html`（`file://`）無法執行，必須透過 HTTP 開啟。

## 專案結構

```text
korea-immersive/
├─ index.html               網頁主體（工具列、清單、詳細面板、各種 HUD）
├─ manifest.webmanifest     PWA 設定（加入主畫面後全螢幕開啟）
├─ css/style.css            全站樣式（桌機＋手機）
├─ js/
│  ├─ main.js               進入點：讀取資料、建立模組、綁定按鈕
│  ├─ viewer.js             建立 Cesium 場景、底圖、道界
│  ├─ terrain.js            國土地理院高程 → Cesium 地形（免 ion）
│  ├─ markers.js            景點圖釘、光柱、名稱標籤
│  ├─ buildings.js          OSM 3D 建築（靠近時才載入，夜晚亮燈）
│  ├─ immersive.js          沉浸模式：飛入、環繞、展望台視角
│  ├─ flight.js             自由飛行（鍵盤、滑鼠、觸控搖桿）
│  ├─ tour.js               模擬旅遊路線（弧線飛行、追蹤鏡頭、語音）
│  ├─ gallery.js            照片輪播、附近照片、燈箱、Mapillary
│  ├─ panorama.js           Three.js 環景照片檢視
│  ├─ daynight.js           時間與夜景模式
│  ├─ speech.js             語音導覽（Web Speech API）
│  ├─ i18n.js               多語言
│  ├─ ui.js                 清單、篩選、面板內容
│  └─ util.js               共用工具與事件匯流排
├─ data/
│  ├─ config.json           網站設定（圖資網址、起始視角、Mapillary Token）
│  ├─ places.json           景點（座標、三語文字、照片、鏡頭角度）
│  ├─ routes.json           旅遊路線
│  ├─ i18n.json             介面文字
│  ├─ korea-outline.json       首爾・釜山市界
│  └─ buildings/            各區域 3D 建築（index.json＋每區一檔）
├─ assets/icons/            網站與主畫面圖示
├─ tools/                   Python 工具（全部只用標準函式庫）
│  ├─ serve.py              本機預覽伺服器（大檔案以 chunked 傳輸）
│  ├─ check.py              資料檢查（部署前自動執行）
│  ├─ fetch_buildings.py    從 OSM 下載建築＋計算地面高度
│  ├─ fetch_outline.py      下載首爾・釜山市界
│  ├─ make_credits.py       依 places.json 產生 CREDITS.md
│  └─ make_icons.py         產生 PNG 圖示
├─ .github/workflows/pages.yml   自動部署到 GitHub Pages
├─ CREDITS.md               資料來源與照片授權
├─ INSTALL.md               安裝與部署說明
└─ 啟動網站.cmd              Windows 一鍵預覽
```

## 新增或修改景點

1. 在 `data/places.json` 的 `places` 加入一筆資料（可複製現有景點修改）：
   - `coords`：`[經度, 緯度]`；`elevation`：地面標高（公尺）
   - `camera`：沉浸模式的鏡頭方位 `heading`（度，北＝0）、俯角 `pitch`（負值往下看）、距離 `range`（公尺）
   - `name`／`summary`／`history`／`tips`：三種語言的文字
   - `photos`：Wikimedia Commons 檔名、作者、授權
   - 選用：`panorama`（寬幅全景照片）、`viewpoint`（展望台座標）、`buildings`（建築區域 id）、`wiki`
2. 要加到路線，在 `data/routes.json` 的 `stops` 加上景點 `id`。
3. 執行 `py -3 tools/make_credits.py` 更新授權清單，再執行 `py -3 tools/check.py` 檢查。

## 使用的技術與為何不需要付費 API

- **CesiumJS**：只用開源引擎本身，不連 Cesium ion（ion 的地形、建築、地名搜尋需要帳號）。
- **地形**：`terrain.js` 把國土地理院的 PNG 高程磚即時轉成 Cesium 地形；日本以外改用 AWS Open Data 的 Terrain Tiles。
- **3D 建築**：事先用 Overpass API 下載 OSM 建築輪廓並算好地面高度，存成 JSON 隨網站發佈。
- **照片**：直接顯示 Wikimedia Commons 的圖片並標示作者與授權；附近照片用 Commons 公開 API 即時查詢。
- **語音**：瀏覽器內建的語音合成，不經過任何雲端服務。
- **Mapillary**：官方 API 需要（免費的）存取權杖。未設定時網站提供「在 Mapillary 開啟」連結；設定後會直接嵌入互動街景（見 INSTALL.md）。

## 授權

程式碼可依需要自行選擇授權後發佈；照片與圖資的授權請見 [CREDITS.md](CREDITS.md)。使用 OpenStreetMap 圖磚時請遵守其 [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)，流量大時應改用自架或其他圖磚服務。
