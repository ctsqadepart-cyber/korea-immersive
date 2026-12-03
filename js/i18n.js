/**
 * i18n.js — 多語言（繁體中文／日本語／한국어／English）
 * 介面字串存放在 data/i18n.json；景點內容的多語文字直接寫在 places.json 中。
 * HTML 元素可用 data-i18n、data-i18n-title、data-i18n-placeholder 屬性自動翻譯。
 */
import { $$, bus } from './util.js';

const STORAGE_KEY = 'korea-immersive.lang';
let dict = {};
let languages = [];
let current = 'zh-TW';

/** 初始化：載入字典並決定語言（網址 ?lang= ＞ 上次選擇 ＞ 瀏覽器語言 ＞ 預設） */
export function initI18n(data, fallback = 'zh-TW') {
  dict = data.strings;
  languages = data.languages;
  const codes = languages.map((l) => l.code);
  const fromUrl = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* 無痕模式可能無法存取 */ }
  const nav = (navigator.language || '').toLowerCase();
  const fromBrowser = nav.startsWith('ja') ? 'ja' : nav.startsWith('ko') ? 'ko' : nav.startsWith('zh') ? 'zh-TW' : nav.startsWith('en') ? 'en' : null;
  current = [fromUrl, saved, fromBrowser, fallback].find((c) => c && codes.includes(c)) || codes[0];
  applyDom();
}

/** 取得目前語言代碼 */
export const getLang = () => current;
/** 取得所有可用語言 */
export const getLanguages = () => languages;
/** 目前語言對應的語音合成語系（例如 ja-JP） */
export const speechLang = () => languages.find((l) => l.code === current)?.speech || current;

/** 切換語言，並通知其他模組重新繪製 */
export function setLang(code) {
  if (code === current) return;
  current = code;
  try { localStorage.setItem(STORAGE_KEY, code); } catch { /* 忽略 */ }
  applyDom();
  bus.emit('lang', code);
}

/** 依 key 取得介面字串 */
export function t(key) {
  const entry = dict[key];
  if (!entry) return key;
  return entry[current] ?? entry['zh-TW'] ?? key;
}

/** 從多語物件（{"zh-TW": "...", "ja": "...", "ko": "...", "en": "..."}）取出目前語言的文字 */
export function L(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj[current] ?? obj['zh-TW'] ?? Object.values(obj)[0] ?? '';
}

/** 將頁面上所有標記 data-i18n 的元素翻譯成目前語言 */
export function applyDom() {
  const htmlLang = { 'zh-TW': 'zh-Hant-TW', ja: 'ja', ko: 'ko', en: 'en' }[current] || current;
  document.documentElement.lang = htmlLang;
  $$('[data-i18n]').forEach((node) => { node.textContent = t(node.dataset.i18n); });
  $$('[data-i18n-title]').forEach((node) => {
    node.title = t(node.dataset.i18nTitle);
    node.setAttribute('aria-label', node.title);
  });
  $$('[data-i18n-placeholder]').forEach((node) => { node.placeholder = t(node.dataset.i18nPlaceholder); });
  document.title = `${t('appName')}｜Korea Immersive Travel`;
}
