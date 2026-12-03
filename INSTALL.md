# 安裝與部署說明

本網站是純靜態網站（HTML＋CSS＋JavaScript＋JSON），**不需要建置步驟、不需要 npm、不需要任何金鑰**。CesiumJS 與 Three.js 由 jsDelivr CDN 載入。

## 1. 需求

| 項目 | 說明 |
| --- | --- |
| 瀏覽器 | 支援 WebGL 的新版 Chrome、Edge、Safari、Firefox（手機亦可） |
| 本機預覽 | Python 3.8 以上（只用標準函式庫，不需 `pip install`） |
| 網路 | 需要連線：地形、航空照片、照片與 CesiumJS 都是線上載入 |

## 2. 本機預覽

**Windows**：雙擊 `啟動網站.cmd`，會自動開啟瀏覽器。

**任何系統**：在專案資料夾執行

```powershell
py -3 tools/serve.py
```

（macOS／Linux 用 `python3 tools/serve.py`）然後開啟 <http://127.0.0.1:9010/>。可加上連接埠參數，例如 `py -3 tools/serve.py 9010`。

### 用手機測試

電腦與手機連同一個 Wi-Fi，執行：

```powershell
py -3 tools/serve.py --lan
```

畫面會顯示手機要開的網址（例如 `http://192.168.1.20:9010/`）。Windows 防火牆第一次會詢問是否允許，請選「私人網路」。

> 注意：iPhone／Android 的語音導覽需要使用者先點一下按鈕才能發聲；全螢幕在 iPhone 上會改為「隱藏介面」模式，從 Safari 分享選單「加入主畫面」後開啟，即可真正全螢幕。

## 3. 部署到 GitHub Pages

### 方法 A：GitHub Actions 自動部署（建議）

1. 在 GitHub 建立新的儲存庫（例如 `korea-immersive`）。
2. 把本資料夾的所有檔案推送到 `main` 分支：

   ```powershell
   git init
   git add .
   git commit -m "韓國沉浸式旅遊"
   git branch -M main
   git remote add origin https://github.com/<你的帳號>/korea-immersive.git
   git push -u origin main
   ```

3. 到儲存庫 **Settings → Pages**，**Source** 選擇 **GitHub Actions**。
4. 推送後 Actions 會自動執行 `.github/workflows/pages.yml`：先跑 `tools/check.py` 檢查資料，通過後發佈。
5. 完成後網址為 `https://<你的帳號>.github.io/korea-immersive/`（也會顯示在 Settings → Pages）。

之後每次推送到 `main` 都會自動更新網站；也可以在 **Actions** 頁面手動執行。

### 方法 B：從分支直接發佈

**Settings → Pages → Source** 選 **Deploy from a branch**，分支選 `main`、資料夾選 `/ (root)`。專案根目錄已有 `.nojekyll`，GitHub 不會用 Jekyll 處理檔案。此方法不會執行資料檢查。

### 其他靜態主機

Netlify、Cloudflare Pages、Vercel 或任何網頁伺服器都可以：把整個資料夾（`index.html`、`css/`、`js/`、`data/`、`assets/` 等）上傳即可，不需要建置指令。

## 4. 選用：啟用 Mapillary 互動街景

Mapillary 是免費服務，但官方 API 需要「Client Token」：

1. 到 <https://www.mapillary.com/dashboard/developers> 登入並註冊一個應用程式（免費）。
2. 複製 **Client Token**（以 `MLY|` 開頭）。
3. 填入 `data/config.json` 的 `"mapillaryToken"`。

設定後，景點面板「街景照片」分頁會直接嵌入最近的 Mapillary 街景。未設定時仍會提供「在 Mapillary 開啟街景」連結。

> Client Token 會隨網站公開（Mapillary 的前端 Token 本來就是公開使用的設計），請勿填入其他服務的私密金鑰。

## 5. 更新資料

所有工具都只用 Python 標準函式庫，在專案根目錄執行。

| 指令 | 用途 |
| --- | --- |
| `py -3 tools/check.py` | 檢查 JSON 格式、三語文字是否齊全、路線與檔案參照（部署前自動執行） |
| `py -3 tools/make_credits.py` | 依 `places.json` 重新產生 `CREDITS.md` |
| `py -3 tools/fetch_buildings.py` | 下載尚未下載的建築區域；加 `--force` 全部重新下載；也可指定區域，例如 `takayama` |
| `py -3 tools/fetch_outline.py` | 重新下載首爾・釜山市界 |
| `py -3 tools/make_icons.py` | 重新產生 PNG 圖示 |

新增建築區域：在 `tools/fetch_buildings.py` 的 `AREAS` 加上 `名稱: (西, 南, 東, 北)` 經緯度範圍，執行後再把景點的 `buildings` 欄位設為該名稱。

若執行工具時出現 `CERTIFICATE_VERIFY_FAILED`（例如防毒軟體攔截 HTTPS），可指定憑證檔：

```powershell
$env:SSL_CERT_FILE = "C:\path\to\cacert.pem"; py -3 tools/fetch_buildings.py
```

## 6. 升級 CesiumJS 版本

1. 修改 `index.html` 中三處 `cesium@1.145.0`，以及 `data/config.json` 的 `cesiumVersion`。
2. 重新計算 `integrity` 雜湊值（SRI），例如：

   ```powershell
   curl.exe -s https://cdn.jsdelivr.net/npm/cesium@<版本>/Build/Cesium/Cesium.js | openssl dgst -sha384 -binary | openssl base64 -A
   ```

   `Widgets/widgets.css` 也要算一次。雜湊值不符時瀏覽器會拒絕載入，網站會顯示「無法載入 CesiumJS」。

## 7. 常見問題

| 狀況 | 原因與處理 |
| --- | --- |
| 主控台出現許多 404 | 國土地理院在海上或沒有資料的地方沒有圖磚，屬正常現象，程式會自動改用備援或平地 |
| 顯示「無法載入 CesiumJS」 | 無法連到 jsDelivr，或 SRI 雜湊不符（見第 6 節） |
| 語音導覽沒有聲音 | 裝置沒有該語言的語音；Windows 可在「設定 → 時間與語言 → 語音」加入日文、中文語音 |
| 手機上很卡 | 已自動降低解析度；可改用「地圖」底圖、避免開啟夜景，或關閉其他分頁 |
| 3D 建築沒出現 | 只有景點附近（`data/buildings/index.json` 的範圍）有建築，靠近後才會載入。首爾市區建築很密集，手機上載入需要幾秒 |
| 本機預覽時建築或大型 JSON 讀取失敗 | 部分防毒軟體會截斷本機的大型回應；`tools/serve.py` 已對 64 KB 以上檔案使用 chunked 傳輸，請勿改用其他簡易伺服器 |
