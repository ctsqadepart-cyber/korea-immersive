/**
 * ui.js — 介面繪製
 * 左側（手機為底部抽屜）的景點／路線清單、地區篩選、搜尋，以及景點詳細面板的內容。
 */
import { $, $$, el, commonsImage, isNarrow, formatHour } from './util.js';
import { t, L, getLang } from './i18n.js';
import { CATEGORY_STYLE } from './markers.js';

/**
 * 建立清單介面。
 * @param {object} data { places, regions, routes }
 * @param {object} actions { onPlace(id), onRoute(route) }
 */
export function createSidebar(data, actions) {
  const sidebar = $('#sidebar');
  let region = 'all';
  let query = '';
  let activeId = null;

  // ---------- 分頁切換 ----------
  $$('.tab', sidebar).forEach((tab) => tab.addEventListener('click', () => {
    $$('.tab', sidebar).forEach((x) => x.classList.toggle('active', x === tab));
    $$('.tab-body', sidebar).forEach((b) => b.classList.toggle('hidden', b.dataset.body !== tab.dataset.tab));
    if (isNarrow()) sidebar.classList.add('open'); // 手機：點分頁時展開抽屜
  }));

  // ---------- 搜尋（同時比對三種語言的名稱） ----------
  $('#searchBox').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); renderPlaces(); });

  function renderChips() {
    const chips = [{ id: 'all', name: null }, ...data.regions];
    $('#regionChips').replaceChildren(...chips.map((r) => el('button', {
      class: `chip${r.id === region ? ' active' : ''}`,
      text: r.id === 'all' ? t('allRegions') : L(r.name),
      onclick: () => { region = r.id; renderChips(); renderPlaces(); },
    })));
  }

  function renderPlaces() {
    const regionName = (id) => L(data.regions.find((r) => r.id === id)?.name);
    const list = data.places.filter((p) => {
      if (region !== 'all' && p.region !== region) return false;
      if (!query) return true;
      return Object.values(p.name).some((n) => n.toLowerCase().includes(query));
    });
    $('#placeList').replaceChildren(...list.map((p) => el('li', {
      class: `place-item${p.id === activeId ? ' active' : ''}`,
      dataset: { id: p.id },
      onclick: () => actions.onPlace(p.id),
    }, [
      el('img', { src: commonsImage(p.photos?.[0]?.file || '', 240), alt: '', loading: 'lazy', decoding: 'async' }),
      el('div', {}, [
        el('div', { class: 'pi-name', text: `${CATEGORY_STYLE[p.category]?.icon || ''} ${L(p.name)}` }),
        el('div', { class: 'pi-sub', text: `${regionName(p.region)} · ${t(`cat_${p.category}`)}` }),
      ]),
    ])));
  }

  function renderRoutes() {
    const byId = new Map(data.places.map((p) => [p.id, p]));
    $('#routeList').replaceChildren(...data.routes.map((r) => el('li', { class: 'route-item', style: `border-left-color:${r.color}` }, [
      el('h4', { text: L(r.name) }),
      el('p', { text: L(r.description) }),
      el('div', { class: 'stops', text: `${r.stops.length} ${t('stops')} · ${L(r.duration)}：${r.stops.map((id) => L(byId.get(id)?.name)).join(' → ')}` }),
      el('button', { class: 'pill primary', onclick: () => actions.onRoute(r) }, [
        el('span', { text: `▶ ${t('playRoute')}` }),
      ]),
    ])));
  }

  // ---------- 手機抽屜：點把手或往上滑展開、往下滑收合 ----------
  const handle = $('.sheet-handle', sidebar);
  handle.addEventListener('click', () => sidebar.classList.toggle('open'));
  attachSwipe(sidebar, (dir) => {
    if (dir === 'up') sidebar.classList.add('open');
    if (dir === 'down') sidebar.classList.remove('open');
  });

  function renderAll() { renderChips(); renderPlaces(); renderRoutes(); }
  renderAll();

  return {
    render: renderAll,
    setActive(id) {
      activeId = id;
      $$('.place-item').forEach((li) => li.classList.toggle('active', li.dataset.id === id));
    },
    /** 收合／展開清單（沉浸模式時收起，讓畫面留給 3D） */
    collapse(on) {
      sidebar.classList.toggle('collapsed', on);
      if (on) sidebar.classList.remove('open');
    },
    close() { sidebar.classList.remove('open'); },
  };
}

/**
 * 在面板頂部偵測上下滑動手勢（手機抽屜用）。
 * 只在面板頂端（把手與分頁一帶）或內容已捲到最上方時才觸發，避免干擾清單捲動。
 */
export function attachSwipe(panel, onSwipe) {
  let start = null;
  panel.addEventListener('touchstart', (e) => {
    const scroller = e.target.closest('.tab-body, .detail-body');
    if (scroller && scroller.scrollTop > 0) { start = null; return; }
    start = { y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });
  panel.addEventListener('touchend', (e) => {
    if (!start) return;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Date.now() - start.t < 700 && Math.abs(dy) > 50) onSwipe(dy < 0 ? 'up' : 'down');
    start = null;
  }, { passive: true });
}

/** 把景點資料填入詳細面板（不含照片輪播，照片由 gallery.js 處理） */
export function fillDetail(place, regions) {
  $('#detailTitle').textContent = L(place.name);
  $('#detailRegion').textContent = L(regions.find((r) => r.id === place.region)?.name);
  $('#detailCat').textContent = `${CATEGORY_STYLE[place.category]?.icon || ''} ${t(`cat_${place.category}`)}`;
  $('#detailElev').textContent = `${t('elevation')} ${Math.round(place.elevation ?? 0).toLocaleString()} m`;
  $('#detailSummary').textContent = L(place.summary);
  $('#detailHistory').textContent = L(place.history);
  $('#detailTips').textContent = L(place.tips);
  // 維基百科連結：依語言挑選，日文條目最完整，其他語言沒有時退回日文
  const lang = getLang();
  const wiki = place.wiki || {};
  const target = lang === 'en' && wiki.en ? ['en', wiki.en] : lang === 'zh-TW' && wiki.zh ? ['zh', wiki.zh] : lang === 'ko' && wiki.ko ? ['ko', wiki.ko] : wiki.ja ? ['ja', wiki.ja] : wiki.en ? ['en', wiki.en] : null;
  const a = $('#detailWiki');
  if (target) {
    a.href = `https://${target[0]}.wikipedia.org/wiki/${encodeURIComponent(target[1].replace(/ /g, '_'))}`;
    a.textContent = `${t('readMore')}：${target[1]} ↗`;
    a.classList.remove('hidden');
  } else {
    a.classList.add('hidden');
  }
  $('#btnPano').classList.toggle('hidden', !place.panorama);
  $('#btnViewpoint').classList.toggle('hidden', !place.viewpoint);
}

/** 更新時間滑桿的顯示文字 */
export function setTimeLabel(hour) {
  $('#timeSlider').value = String(hour);
  $('#timeValue').textContent = formatHour(hour);
}
