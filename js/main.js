/**
 * main.js — 程式進入點
 * 讀取 JSON 資料 → 建立 3D 場景 → 建立各功能模組 → 綁定按鈕與事件。
 *
 * 模組關係：
 *   viewer.js（Cesium 場景）← terrain.js（地形）
 *   markers.js（景點標記）、buildings.js（3D 建築）、daynight.js（時間／夜景）
 *   immersive.js（沉浸環繞）、flight.js（自由飛行）、tour.js（路線模擬）
 *   gallery.js（照片、街景）、panorama.js（Three.js 環景）、speech.js（語音導覽）
 *   ui.js（清單與面板）、i18n.js（多語言）
 * 各模組之間以 util.js 的事件匯流排（bus）溝通。
 */
import { $, $$, el, loadJSON, toast, bus, isIOS, isNarrow } from './util.js';
import { initI18n, t, L, setLang, getLang, getLanguages, speechLang } from './i18n.js';
import { createViewer, addPrefectureOutline } from './viewer.js';
import { createMarkers } from './markers.js';
import { createBuildings } from './buildings.js';
import { createDayNight } from './daynight.js';
import { createImmersive } from './immersive.js';
import { createFlight } from './flight.js';
import { createTour } from './tour.js';
import { createSidebar, fillDetail, setTimeLabel, attachSwipe } from './ui.js';
import { renderHero, loadNearby, resetNearby, initLightbox, mapillaryLink, showMapillary } from './gallery.js';
import { openPanorama, closePanorama } from './panorama.js';
import { speak, stop as stopSpeech, isSpeaking, voicesFor, getPreferredVoice, setPreferredVoice } from './speech.js';

/** 顯示致命錯誤（例如 CDN 無法連線、不支援 WebGL） */
function fatal(message) {
  const loader = $('#loader');
  loader.querySelector('.loader-bar')?.remove();
  loader.querySelector('.loader-text').replaceWith(el('div', { class: 'error', text: message }));
}

/** 檢查瀏覽器是否支援 WebGL */
function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

async function boot() {
  // ---------- 1. 讀取資料 ----------
  const [config, i18n, placeData, routeData] = await Promise.all([
    loadJSON('data/config.json'),
    loadJSON('data/i18n.json'),
    loadJSON('data/places.json'),
    loadJSON('data/routes.json'),
  ]);
  initI18n(i18n, config.defaultLanguage);
  const places = placeData.places;
  const regions = placeData.regions;
  const routes = routeData.routes;
  const placesById = new Map(places.map((p) => [p.id, p]));

  if (!window.Cesium) return fatal(t('cesiumError'));
  if (!hasWebGL()) return fatal(t('webglError'));

  // ---------- 2. 建立 3D 場景與各模組 ----------
  const { viewer, layers, setBaseLayer, goHome } = createViewer('cesium', config);
  addPrefectureOutline(viewer, config.prefectureOutline);
  const markers = createMarkers(viewer, places);
  const buildings = createBuildings(viewer);
  const daynight = createDayNight(viewer, { layers, markers, buildings });
  const immersive = createImmersive(viewer);
  const flight = createFlight(viewer);
  let current = null; // 目前開啟的景點
  const tour = createTour(viewer, {
    placesById,
    immersive,
    showPlace: (place) => openPlace(place.id, { fromTour: true }),
  });
  const sidebar = createSidebar({ places, regions, routes }, {
    onPlace: (id) => openPlace(id),
    onRoute: (route) => { if (isNarrow()) sidebar.close(); tour.start(route); },
  });
  initLightbox();
  window.koreaApp = { viewer, immersive, flight, tour, daynight }; // 方便在主控台除錯

  // ---------- 3. 語言選單 ----------
  const langSelect = $('#langSelect');
  langSelect.replaceChildren(...getLanguages().map((l) => el('option', { value: l.code, text: l.label })));
  langSelect.value = getLang();
  langSelect.addEventListener('change', () => setLang(langSelect.value));

  // ---------- 4. 底圖切換（記住使用者的選擇） ----------
  let base = 'photo';
  try { base = localStorage.getItem('korea-immersive.layer') || 'photo'; } catch { /* 忽略 */ }
  const applyLayer = () => {
    setBaseLayer(base);
    $('#layerLabel').textContent = base === 'photo' ? t('layerPhoto') : t('layerMap');
    $('#btnLayer').title = base === 'photo' ? t('layerPhoto') : t('layerMap');
  };
  applyLayer();
  $('#btnLayer').addEventListener('click', () => {
    base = base === 'photo' ? 'map' : 'photo';
    try { localStorage.setItem('korea-immersive.layer', base); } catch { /* 忽略 */ }
    applyLayer();
  });

  // ---------- 5. 夜景與時間 ----------
  const updateNightButton = (on) => {
    $('#btnNight').classList.toggle('on', on);
    $('#nightLabel').textContent = on ? t('day') : t('night');
  };
  $('#btnNight').addEventListener('click', () => {
    const on = daynight.toggleNight();
    toast(on ? t('toastNightOn') : t('toastNightOff'));
  });
  bus.on('night', updateNightButton);
  bus.on('hour', setTimeLabel);
  $('#timeSlider').addEventListener('input', (e) => daynight.setHour(parseFloat(e.target.value)));
  setTimeLabel(daynight.getHour());

  // ---------- 6. 全螢幕 ----------
  const fsSupported = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  $('#btnFullscreen').addEventListener('click', async () => {
    if (fsSupported && !isIOS()) {
      try {
        if (isFs()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        else await (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen).call(document.documentElement);
      } catch { /* 使用者拒絕或瀏覽器限制 */ }
    } else {
      // iPhone 不支援網頁全螢幕：改為隱藏所有介面，只留 3D 畫面
      document.body.classList.add('ui-hidden');
      $('#showUi').classList.remove('hidden');
      toast(t('iosFullscreen'), 5000);
    }
  });
  $('#showUi').addEventListener('click', () => {
    document.body.classList.remove('ui-hidden');
    $('#showUi').classList.add('hidden');
  });
  const onFsChange = () => {
    $('#fsLabel').textContent = isFs() ? t('exitFullscreen') : t('fullscreen');
    $('#btnFullscreen').classList.toggle('on', isFs());
    viewer.scene.requestRender();
  };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  // ---------- 7. 景點詳細面板（沉浸模式） ----------
  const detail = $('#detail');
  let streetLoaded = false;

  /** 開啟景點：飛過去、環繞、顯示面板 */
  function openPlace(id, opt = {}) {
    const place = placesById.get(id);
    if (!place) return;
    if (!opt.fromTour && tour.isActive()) tour.stop();
    if (flight.isActive()) flight.exit();
    stopSpeech();
    current = place;
    markers.select(id);
    sidebar.setActive(id);
    if (isNarrow()) sidebar.collapse(true);
    if (place.buildings) buildings.ensure(place.buildings);
    fillDetail(place, regions);
    renderHero($('#detailHero'), place);
    selectDetailTab('history');
    streetLoaded = false;
    resetNearby($('#nearbyGrid'));
    $('#mapillaryLink').href = mapillaryLink(place);
    $('#mapillaryBox').classList.add('hidden');
    $('#btnOrbit').classList.toggle('on', immersive.isOrbit());
    detail.classList.remove('hidden');
    // 手機：面板先只露出標題與按鈕，3D 景點留在畫面中央；點把手或上滑展開完整內容
    detail.classList.toggle('peek', isNarrow());
    $('.detail-body', detail).scrollTop = 0;
    if (!opt.fromTour) immersive.enter(place);
    history.replaceState(null, '', `#/place/${id}`);
  }

  /** 關閉面板並離開沉浸模式 */
  function closePlace() {
    if (tour.isActive()) tour.stop();
    immersive.exit();
    hideDetail();
  }
  function hideDetail() {
    stopSpeech();
    current = null;
    detail.classList.add('hidden');
    markers.select(null);
    sidebar.setActive(null);
    sidebar.collapse(false);
    history.replaceState(null, '', location.pathname + location.search);
  }
  $('#detailClose').addEventListener('click', closePlace);
  bus.on('immersive', ({ state }) => { if (state === 'exit' && !tour.isActive()) hideDetail(); });
  bus.on('select-place', ({ id }) => openPlace(id));

  // 面板內的分頁（歷史／街景照片）
  function selectDetailTab(name) {
    $$('.dtab').forEach((b) => b.classList.toggle('active', b.dataset.dtab === name));
    $$('.dtab-body').forEach((b) => b.classList.toggle('hidden', b.dataset.dbody !== name));
    if (name === 'street' && current && !streetLoaded) {
      streetLoaded = true;
      loadStreet(current);
    }
  }
  $$('.dtab').forEach((b) => b.addEventListener('click', () => selectDetailTab(b.dataset.dtab)));

  let nearbyRadius = 600;
  async function loadStreet(place) {
    nearbyRadius = 600;
    showMapillary(place, $('#mapillaryBox'), config);
    try {
      const n = await loadNearby(place, $('#nearbyGrid'), nearbyRadius);
      if (!n) $('#nearbyGrid').append(el('p', { class: 'muted', text: t('noNearby') }));
    } catch (err) {
      console.warn(err);
      $('#nearbyGrid').append(el('p', { class: 'muted', text: t('noNearby') }));
    }
  }
  $('#btnNearby').addEventListener('click', async () => {
    if (!current) return;
    nearbyRadius = Math.min(10000, nearbyRadius * 2.5); // 擴大搜尋範圍
    const n = await loadNearby(current, $('#nearbyGrid'), nearbyRadius).catch(() => 0);
    if (!n) toast(t('noNearby'));
  });

  // 語音導覽
  $('#btnSpeak').addEventListener('click', () => {
    if (!current) return;
    if (isSpeaking()) { stopSpeech(); return; }
    speak(`${L(current.name)}。${L(current.summary)}${L(current.history)}${t('tips')}：${L(current.tips)}`, speechLang());
  });
  bus.on('speech', (on) => {
    const b = $('#btnSpeak');
    b.classList.toggle('playing', on);
    b.querySelector('span').textContent = on ? t('stopGuide') : t('playGuide');
  });

  // 環繞開關、環景、展望台、分享
  $('#btnOrbit').addEventListener('click', (e) => {
    const on = !immersive.isOrbit();
    immersive.setOrbit(on);
    e.currentTarget.classList.toggle('on', on);
  });
  $('#btnPano').addEventListener('click', () => current?.panorama && openPanorama(current.panorama, config.threeVersion));
  $('#panoClose').addEventListener('click', closePanorama);
  $('#btnViewpoint').addEventListener('click', () => current && immersive.viewpoint(current));
  $('#btnShare').addEventListener('click', async () => {
    const url = location.href;
    try {
      if (navigator.share && isNarrow()) await navigator.share({ title: L(current?.name), url });
      else { await navigator.clipboard.writeText(url); toast(t('copied')); }
    } catch { /* 使用者取消分享 */ }
  });

  // 手機：點面板把手或上下滑動，在「完整」與「只露一點」之間切換
  $('.sheet-handle', detail).addEventListener('click', () => detail.classList.toggle('peek'));
  attachSwipe(detail, (dir) => detail.classList.toggle('peek', dir === 'down'));

  // ---------- 8. 其他工具列按鈕 ----------
  $('#btnHome').addEventListener('click', () => {
    if (tour.isActive()) tour.stop();
    if (flight.isActive()) flight.exit();
    if (current) closePlace();
    goHome();
  });
  $('#btnFlight').addEventListener('click', () => flight.toggle());
  $('#btnMenu').addEventListener('click', () => {
    sidebar.collapse(false);
    $('#sidebar').classList.toggle('open');
  });
  $('#btnAbout').addEventListener('click', () => { fillVoices(); $('#aboutDlg').classList.remove('hidden'); });

  // 語音導覽聲音選單：依目前語言列出可用聲音（繁中只列華語、不含粵語），選擇會記在瀏覽器
  function fillVoices() {
    const lang = speechLang();
    const list = voicesFor(lang);
    const sel = $('#voiceSelect');
    const chosen = getPreferredVoice(lang);
    sel.replaceChildren(
      el('option', { value: '', text: list.length ? t('voiceAuto') : t('voiceNone') }),
      ...list.map((v) => el('option', { value: v.name, text: `${v.name}（${v.lang}）` })),
    );
    sel.value = list.some((v) => v.name === chosen) ? chosen : '';
  }
  $('#voiceSelect').addEventListener('change', (e) => setPreferredVoice(speechLang(), e.target.value));
  $('#voiceTest').addEventListener('click', () => speak(t('voiceSample'), speechLang()));
  bus.on('voices', () => { if (!$('#aboutDlg').classList.contains('hidden')) fillVoices(); });
  bus.on('lang', fillVoices);
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));

  // 模式互斥：開始飛行或路線時，結束其他模式
  bus.on('flight', (on) => {
    if (!on) return;
    if (tour.isActive()) tour.stop();
    if (current) { immersive.exit(); hideDetail(); }
    if (isNarrow()) sidebar.collapse(true);
  });
  bus.on('flight', (on) => { if (!on) sidebar.collapse(false); });
  bus.on('tour', (on) => {
    if (on) {
      if (flight.isActive()) flight.exit();
      sidebar.collapse(true); // 路線播放時收起清單，讓出畫面給 3D 與控制列
    } else {
      hideDetail();
    }
  });

  // Esc：關閉燈箱以外的最上層視窗
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || flight.isActive()) return;
    if (!$('#lightbox').classList.contains('hidden')) return;
    if (!$('#panoView').classList.contains('hidden')) return closePanorama();
    if (!$('#aboutDlg').classList.contains('hidden')) return $('#aboutDlg').classList.add('hidden');
    if (current) closePlace();
  });

  // ---------- 9. 語言切換後重新繪製 ----------
  bus.on('lang', () => {
    langSelect.value = getLang();
    sidebar.render();
    markers.refreshLabels();
    applyLayer();
    updateNightButton(daynight.isNight());
    onFsChange();
    if (current) {
      fillDetail(current, regions);
      renderHero($('#detailHero'), current);
    }
  });

  // 網址 #/place/<id> 變更時（例如使用者貼上分享連結）開啟該景點
  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#\/place\/([\w-]+)/);
    if (m && placesById.has(m[1]) && current?.id !== m[1]) openPlace(m[1]);
  });

  // ---------- 10. 載入完成 ----------
  let hidden = false;
  const hideLoader = () => {
    if (hidden) return;
    hidden = true;
    $('#loader').classList.add('done');
    const m = location.hash.match(/^#\/place\/([\w-]+)/);
    if (m && placesById.has(m[1])) openPlace(m[1]);
    else goHome(3.2);
    setTimeout(() => toast(t('dragHint')), 3600);
  };
  // 第一批地形與影像載入完成時隱藏載入畫面（最多等 9 秒）
  const remove = viewer.scene.globe.tileLoadProgressEvent.addEventListener((queue) => {
    if (queue === 0 && viewer.scene.globe.tilesLoaded) { remove(); hideLoader(); }
  });
  setTimeout(hideLoader, 9000);
}

boot().catch((err) => {
  console.error(err);
  fatal(`${err.message || err}`);
});
