/**
 * gallery.js — 實景照片與街景
 * ‧ 景點主圖輪播：data/places.json 中挑選過的 Wikimedia Commons 照片（含作者與授權）
 * ‧ 附近照片：即時呼叫 Commons API（geosearch，免金鑰）找景點周邊的實景照片
 * ‧ 燈箱：全螢幕看照片，支援雙指縮放、拖曳平移、左右滑動切換
 * ‧ Mapillary：若在 data/config.json 設定 mapillaryToken，則嵌入互動街景；否則提供網站連結
 */
import { $, el, commonsImage, commonsPage, stripTags, toast } from './util.js';
import { t, L } from './i18n.js';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

// =====================================================================
// 主圖輪播
// =====================================================================
/** 依景點照片產生輪播（左右滑動切換，點擊開啟燈箱） */
export function renderHero(container, place) {
  container.replaceChildren();
  const photos = place.photos || [];
  const track = el('div', { class: 'hero-track' });
  const dots = el('div', { class: 'hero-dots' });
  const items = photos.map((p) => ({
    src: commonsImage(p.file, 1280),
    full: commonsImage(p.file, 2560),
    caption: captionNode(p),
  }));
  photos.forEach((p, i) => {
    const slide = el('div', { class: 'hero-slide', onclick: () => openLightbox(items, i) }, [
      el('img', { src: commonsImage(p.file, 960), alt: L(place.name), loading: i ? 'lazy' : 'eager', decoding: 'async' }),
      el('div', { class: 'cap', text: `📷 ${p.author} · ${p.license}` }),
    ]);
    track.append(slide);
    dots.append(el('i', { class: i ? '' : 'on' }));
  });
  // 捲動時更新指示點
  track.addEventListener('scroll', () => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
  }, { passive: true });
  container.append(track, dots);
  // 桌機自動輪播（使用者沒有互動時）
  clearInterval(container._timer);
  if (photos.length > 1) {
    let paused = false;
    container.onmouseenter = () => { paused = true; };
    container.onmouseleave = () => { paused = false; };
    container._timer = setInterval(() => {
      if (paused || document.hidden || !container.isConnected) return;
      const i = Math.round(track.scrollLeft / track.clientWidth);
      const next = (i + 1) % photos.length;
      track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
    }, 6000);
  }
}

/** 照片說明：作者、授權與 Commons 連結 */
function captionNode(p) {
  return el('span', {}, [
    `${t('photoBy')}：${p.author}　${p.license}　`,
    el('a', { href: commonsPage(p.file), target: '_blank', rel: 'noopener', text: 'Wikimedia Commons' }),
  ]);
}

// =====================================================================
// 附近照片（Commons geosearch）
// =====================================================================
/**
 * 載入景點附近的照片。
 * @param {object} place 景點
 * @param {HTMLElement} grid 顯示照片的格線容器
 * @param {number} radius 搜尋半徑（公尺，最大 10000）
 */
export async function loadNearby(place, grid, radius = 600) {
  const [lon, lat] = place.coords;
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'geosearch', ggscoord: `${lat}|${lon}`, ggsradius: String(radius),
    ggsnamespace: '6', ggslimit: '40',
    prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '400',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const res = await fetch(`${COMMONS_API}?${params}`);
  if (!res.ok) throw new Error(`Commons API ${res.status}`);
  const data = await res.json();
  const used = new Set([...(place.photos || []).map((p) => p.file), ...grid._files || []]);
  const pages = (data.query?.pages || [])
    .filter((p) => p.imageinfo?.[0] && /image\/(jpeg|png|webp)/.test(p.imageinfo[0].mime))
    .filter((p) => p.imageinfo[0].width >= 800)
    .map((p) => ({
      file: p.title.replace(/^File:/, ''),
      thumb: p.imageinfo[0].thumburl,
      author: stripTags(p.imageinfo[0].extmetadata?.Artist?.value || 'Wikimedia Commons').slice(0, 60),
      license: stripTags(p.imageinfo[0].extmetadata?.LicenseShortName?.value || ''),
    }))
    .filter((p) => !used.has(p.file));
  grid._files = [...(grid._files || []), ...pages.map((p) => p.file)];
  grid._items = [...(grid._items || []), ...pages.map((p) => ({
    src: commonsImage(p.file, 1280), full: commonsImage(p.file, 2560), caption: captionNode(p),
  }))];
  const offset = grid.children.length;
  pages.forEach((p, i) => {
    grid.append(el('img', {
      src: p.thumb, alt: p.file, loading: 'lazy', decoding: 'async',
      title: `${p.author} · ${p.license}`,
      onclick: () => openLightbox(grid._items, offset + i),
    }));
  });
  return pages.length;
}

/** 清空附近照片格線 */
export function resetNearby(grid) {
  grid.replaceChildren();
  grid._files = [];
  grid._items = [];
}

// =====================================================================
// Mapillary 街景
// =====================================================================
let mapillaryViewer = null;
let mapillaryLoading = null;

/** Mapillary 網站連結（不需 Token，任何人都能開） */
export function mapillaryLink(place) {
  const [lon, lat] = place.coords;
  return `https://www.mapillary.com/app/?lat=${lat}&lng=${lon}&z=17&focus=map`;
}

/** 動態載入 MapillaryJS（只有設定 Token 時才會下載） */
function loadMapillaryJs(version) {
  if (window.mapillary) return Promise.resolve();
  if (mapillaryLoading) return mapillaryLoading;
  mapillaryLoading = new Promise((resolve, reject) => {
    const css = el('link', { rel: 'stylesheet', href: `https://unpkg.com/mapillary-js@${version}/dist/mapillary.css` });
    const js = el('script', { src: `https://unpkg.com/mapillary-js@${version}/dist/mapillary.js` });
    js.onload = resolve;
    js.onerror = reject;
    document.head.append(css, js);
  });
  return mapillaryLoading;
}

/**
 * 嵌入 Mapillary 互動街景：找出景點附近最近的一張街景影像並開啟。
 * @returns {Promise<boolean>} 是否成功嵌入
 */
export async function showMapillary(place, box, config) {
  const token = (config.mapillaryToken || '').trim();
  if (!token) { box.classList.add('hidden'); return false; }
  const [lon, lat] = place.coords;
  const d = 0.004; // 約 ±400 m
  const url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(token)}&fields=id,computed_geometry&bbox=${lon - d},${lat - d},${lon + d},${lat + d}&limit=60`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Mapillary ${res.status}`);
    const list = (await res.json()).data || [];
    if (!list.length) { box.classList.add('hidden'); return false; }
    // 選擇距離景點最近的影像
    const dist = (g) => (g ? (g.coordinates[0] - lon) ** 2 + (g.coordinates[1] - lat) ** 2 : Infinity);
    list.sort((a, b) => dist(a.computed_geometry) - dist(b.computed_geometry));
    await loadMapillaryJs(config.mapillaryJsVersion || '4.1.2');
    box.classList.remove('hidden');
    if (mapillaryViewer) {
      await mapillaryViewer.moveTo(list[0].id);
    } else {
      mapillaryViewer = new window.mapillary.Viewer({ accessToken: token, container: box, imageId: list[0].id });
    }
    return true;
  } catch (err) {
    console.warn('Mapillary 載入失敗', err);
    box.classList.add('hidden');
    return false;
  }
}

// =====================================================================
// 燈箱（全螢幕照片檢視）
// =====================================================================
const lb = { items: [], index: 0, scale: 1, x: 0, y: 0 };
const pointers = new Map();
let pinchStart = null;
let swipeStart = null;

/** 開啟燈箱 */
export function openLightbox(items, index = 0) {
  lb.items = items;
  $('#lightbox').classList.remove('hidden');
  show(index);
}

function show(i) {
  lb.index = (i + lb.items.length) % lb.items.length;
  const item = lb.items[lb.index];
  const img = $('#lbImg');
  img.src = item.src;
  // 先顯示中尺寸，再換成高解析度
  const hi = new Image();
  hi.onload = () => { if (lb.items[lb.index] === item) img.src = item.full; };
  hi.src = item.full;
  $('#lbCaption').replaceChildren(item.caption.cloneNode(true), ` （${lb.index + 1}/${lb.items.length}）`);
  resetZoom();
}

function resetZoom() { lb.scale = 1; lb.x = 0; lb.y = 0; applyZoom(); }
function applyZoom() {
  const img = $('#lbImg');
  img.style.transformOrigin = 'center center';
  img.style.transform = `translate(${lb.x}px, ${lb.y}px) scale(${lb.scale})`;
}
function closeLightbox() { $('#lightbox').classList.add('hidden'); $('#lbImg').src = ''; }

/** 綁定燈箱的操作（只需呼叫一次） */
export function initLightbox() {
  const stage = $('#lbStage');
  $('#lbClose').addEventListener('click', closeLightbox);
  $('#lbPrev').addEventListener('click', () => show(lb.index - 1));
  $('#lbNext').addEventListener('click', () => show(lb.index + 1));
  window.addEventListener('keydown', (e) => {
    if ($('#lightbox').classList.contains('hidden')) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') show(lb.index - 1);
    if (e.key === 'ArrowRight') show(lb.index + 1);
  });
  // 滾輪縮放
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    lb.scale = Math.min(6, Math.max(1, lb.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    if (lb.scale === 1) { lb.x = 0; lb.y = 0; }
    applyZoom();
  }, { passive: false });
  // 雙擊切換放大
  stage.addEventListener('dblclick', () => { lb.scale = lb.scale > 1 ? 1 : 2.5; lb.x = lb.y = 0; applyZoom(); });
  // 指標事件：單指拖曳（放大時平移、未放大時左右滑動）、雙指縮放
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), s: lb.scale };
    } else {
      swipeStart = { x: e.clientX, y: e.clientY, t: Date.now() };
    }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      lb.scale = Math.min(6, Math.max(1, pinchStart.s * Math.hypot(a.x - b.x, a.y - b.y) / pinchStart.d));
      applyZoom();
    } else if (pointers.size === 1 && lb.scale > 1) {
      lb.x += e.clientX - prev.x;
      lb.y += e.clientY - prev.y;
      applyZoom();
    }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (swipeStart && pointers.size === 0 && lb.scale === 1) {
      const dx = e.clientX - swipeStart.x;
      if (Math.abs(dx) > 60 && Date.now() - swipeStart.t < 600) show(lb.index + (dx < 0 ? 1 : -1));
      swipeStart = null;
    }
    if (lb.scale === 1) { lb.x = 0; lb.y = 0; applyZoom(); }
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
}

export { toast };
