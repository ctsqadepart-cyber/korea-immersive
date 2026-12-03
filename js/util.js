/**
 * util.js — 共用小工具
 * 包含 DOM 操作、提示訊息、Wikimedia Commons 圖片網址、時間換算等。
 */

/** 以 CSS 選擇器取得單一元素 */
export const $ = (sel, root = document) => root.querySelector(sel);
/** 以 CSS 選擇器取得多個元素（陣列） */
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * 建立 DOM 元素。
 * @param {string} tag 標籤名稱
 * @param {object} attrs 屬性（class、text、html、on* 事件、dataset 等）
 * @param {Array|Node|string} children 子元素
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** 讀取 JSON 檔（相對於網站根目錄），失敗時丟出含網址的錯誤 */
export async function loadJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

let toastTimer = 0;
/** 在畫面上方顯示短暫提示訊息 */
export function toast(message, ms = 2600) {
  const box = $('#toast');
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), ms);
}

/** 是否為觸控裝置（手機、平板） */
export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
/** 是否為窄螢幕（手機版面） */
export const isNarrow = () => matchMedia('(max-width: 760px)').matches;
/** 是否為 iOS（iPhone／iPad Safari 不支援元素全螢幕） */
export const isIOS = () => /iP(hone|od|ad)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 數值夾在 [min, max] 範圍內 */
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Wikimedia Commons 圖片網址：透過 Special:FilePath 取得指定寬度的縮圖，
 * 不需 API 金鑰，並會自動轉址到 upload.wikimedia.org。
 */
export function commonsImage(file, width = 960) {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`;
}
/**
 * 取得 Commons 縮圖的「直接網址」（upload.wikimedia.org）。
 * Special:FilePath 的轉址回應沒有 CORS 標頭，WebGL 貼圖（Three.js）無法使用；
 * 透過 Commons API（origin=* 支援 CORS）查出真正的縮圖網址即可。
 */
export async function commonsThumbUrl(file, width = 3840) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    titles: `File:${file}`, prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(width),
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
  const info = (await res.json()).query?.pages?.[0]?.imageinfo?.[0];
  if (!info) throw new Error(`Commons 找不到檔案：${file}`);
  return info.thumburl || info.url;
}

/** Commons 檔案說明頁（顯示作者與授權用） */
export function commonsPage(file) {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`;
}

/**
 * 移除 HTML 標籤（Commons 的作者欄位常含連結）。
 * 使用 DOMParser 解析成「非作用中」的文件，內容中的腳本與圖片事件都不會執行，避免 XSS。
 */
export function stripTags(html = '') {
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * 取得「今天」韓國時間（KST, UTC+9，與日本同為 UTC+9）指定小時的 Cesium JulianDate。
 * @param {number} hour 0–24，可含小數（例如 18.5 = 18:30）
 */
export function jstJulian(hour) {
  const now = new Date();
  // 以韓國當地日期為準
  const jstNow = new Date(now.getTime() + 9 * 3600e3);
  const utcMs = Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate()) + (hour - 9) * 3600e3;
  return Cesium.JulianDate.fromDate(new Date(utcMs));
}

/** 目前韓國時間的小時（含小數） */
export function currentJstHour() {
  const d = new Date(Date.now() + 9 * 3600e3);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

/** 將小時數格式化為 HH:MM */
export function formatHour(hour) {
  const h = Math.floor(hour) % 24;
  const m = Math.round((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 簡單的事件匯流排，讓各模組彼此通知而不互相依賴 */
const listeners = new Map();
export const bus = {
  on(type, fn) { (listeners.get(type) || listeners.set(type, new Set()).get(type)).add(fn); },
  off(type, fn) { listeners.get(type)?.delete(fn); },
  emit(type, detail) { listeners.get(type)?.forEach((fn) => fn(detail)); },
};

/** 等待指定毫秒 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 以 Promise 包裝 Cesium 相機飛行，飛行完成或被取消時 resolve */
export function flyToAsync(camera, options) {
  return new Promise((resolve) => {
    camera.flyTo({ ...options, complete: () => resolve(true), cancel: () => resolve(false) });
  });
}
