/**
 * speech.js — 語音導覽
 * 使用瀏覽器內建的 Web Speech API（speechSynthesis），完全免費、離線也可使用（視裝置語音而定）。
 * 長文會拆成句子逐句朗讀，避免部分瀏覽器（Chrome）朗讀超過約 15 秒自動中斷的問題。
 *
 * 繁體中文一律使用「台灣華語（國語）」聲音：
 *   ‧ 優先 zh-TW / cmn-TW / zh-Hant-TW
 *   ‧ 裝置沒有台灣聲音時，退而使用其他華語（普通話）聲音
 *   ‧ 絕對不使用香港、澳門或粵語聲音（zh-HK、zh-MO、yue…），以免念成粵語
 * 使用者也可以在「關於」視窗中手動指定聲音（記在 localStorage）。
 */
import { t } from './i18n.js';
import { toast, bus } from './util.js';

const synth = window.speechSynthesis;
const STORAGE_KEY = 'immersive.voice.';   // + 語言代碼，例如 immersive.voice.zh-TW
let voices = [];
let session = 0;       // 每次 speak() 都會遞增，用來取消舊的朗讀
let speaking = false;
let warned = false;

function loadVoices() {
  voices = synth ? synth.getVoices() : [];
  bus.emit('voices', voices);
}
if (synth) {
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
}

/** 聲音清單有時要過一下才載入（Chrome、Safari），最多等 1.5 秒 */
function waitVoices() {
  if (voices.length || !synth) return Promise.resolve();
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      loadVoices();
      if (voices.length || performance.now() - start > 1500) resolve();
      else setTimeout(tick, 100);
    };
    tick();
  });
}

/** 統一語系代碼格式：小寫、底線改連字號 */
const norm = (s = '') => s.replace(/_/g, '-').toLowerCase();

/** 這個聲音是不是粵語／香港／澳門（繁中導覽要排除） */
function isCantonese(v) {
  const lang = norm(v.lang);
  return /^(yue|zh-yue)/.test(lang) || /-(hk|mo)$/.test(lang) || lang.includes('-hk-') ||
    /cantonese|hong ?kong|粵|粤|廣東|广东|香港|澳門/i.test(v.name);
}
/** 是否為台灣華語聲音 */
function isTaiwanMandarin(v) {
  const lang = norm(v.lang);
  return !isCantonese(v) && (/^(zh|cmn)(-hant)?-tw$/.test(lang) || /台灣|臺灣|taiwan/i.test(v.name));
}
/** 是否為華語（普通話）聲音（台灣以外，例如 zh-CN） */
function isMandarin(v) {
  const lang = norm(v.lang);
  return !isCantonese(v) && /^(zh|cmn)(-|$)/.test(lang);
}

/** 依偏好排序：雲端／自然聲音音質較好，排在前面 */
const quality = (v) => (/Natural|Online|Google|Premium|Enhanced|Neural/i.test(v.name) ? 0 : 1);

/** 某語言可用的聲音清單（供「關於」視窗的選單使用），已排除粵語 */
export function voicesFor(lang) {
  const l = norm(lang);
  const byQuality = (list) => list.sort((a, b) => quality(a) - quality(b));
  if (l.startsWith('zh')) {
    // 台灣華語永遠排在其他華語（例如 zh-CN）前面；各組內再依音質排序
    return [...byQuality(voices.filter(isTaiwanMandarin)),
            ...byQuality(voices.filter((v) => isMandarin(v) && !isTaiwanMandarin(v)))];
  }
  const base = l.split('-')[0];
  const exact = voices.filter((v) => norm(v.lang) === l);
  const rest = voices.filter((v) => norm(v.lang).startsWith(base) && norm(v.lang) !== l);
  return [...byQuality(exact), ...byQuality(rest)];
}

/** 使用者手動指定的聲音名稱 */
export function getPreferredVoice(lang) {
  try { return localStorage.getItem(STORAGE_KEY + lang) || ''; } catch { return ''; }
}
export function setPreferredVoice(lang, name) {
  try {
    if (name) localStorage.setItem(STORAGE_KEY + lang, name);
    else localStorage.removeItem(STORAGE_KEY + lang);
  } catch { /* 無痕模式可能無法儲存 */ }
}

/** 依語系挑選聲音：使用者指定 → 完全符合 → 同語言（繁中只接受華語，絕不選粵語） */
function pickVoice(lang) {
  const wanted = getPreferredVoice(lang);
  const candidates = voicesFor(lang);
  if (wanted) {
    const hit = candidates.find((v) => v.name === wanted);
    if (hit) return hit;
  }
  return candidates[0] || null;   // voicesFor 已依「台灣華語／完全符合 → 其他 → 音質」排序
}

/** 把文章拆成適合朗讀的句子 */
function splitSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[。！？!?．.；;])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 是否支援語音合成 */
export const speechSupported = () => !!synth && typeof SpeechSynthesisUtterance !== 'undefined';
export const isSpeaking = () => speaking;

/**
 * 朗讀文字。
 * @param {string} text 要朗讀的內容
 * @param {string} lang 語系（例如 ja-JP、zh-TW）
 * @returns {Promise<boolean>} 正常唸完為 true，被中斷為 false
 */
export function speak(text, lang) {
  stop();
  if (!speechSupported()) { toast(t('noVoice')); return Promise.resolve(false); }
  const my = ++session;
  const parts = splitSentences(text);
  speaking = true;
  bus.emit('speech', true);

  return new Promise((resolve) => {
    let i = 0;
    let voice = null;
    const finish = (ok) => {
      if (my !== session) return resolve(false);
      speaking = false;
      bus.emit('speech', false);
      resolve(ok);
    };
    const next = () => {
      if (my !== session) return resolve(false);
      if (i >= parts.length) return finish(true);
      const u = new SpeechSynthesisUtterance(parts[i++]);
      // 一律明確指定聲音；只設 lang 時，部分瀏覽器會自行挑到粵語聲音
      u.lang = voice?.lang || lang;
      if (voice) u.voice = voice;
      u.rate = lang.startsWith('en') ? 1.0 : 1.05;
      u.onend = next;
      u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? finish(false) : next());
      synth.speak(u);
    };
    // 等聲音清單載入後再挑選；某些瀏覽器在 cancel() 後立即 speak() 會被吞掉，也需要稍等
    waitVoices().then(() => {
      if (my !== session) return resolve(false);
      voice = pickVoice(lang);
      if (!voice && !warned) { warned = true; toast(t(lang.startsWith('zh') ? 'noTaiwanVoice' : 'voiceFallback'), 5000); }
      setTimeout(next, 60);
    });
  });
}

/** 停止朗讀 */
export function stop() {
  session++;
  if (synth && (synth.speaking || synth.pending)) synth.cancel();
  if (speaking) { speaking = false; bus.emit('speech', false); }
}
