/**
 * markers.js — 景點標記
 * 在 3D 地圖上為每個景點放置圖釘（依類別顯示不同圖示）、名稱標籤（HTML 疊加，手機上也清晰）與光柱，
 * 點擊標記即通知主程式進入該景點的沉浸模式。
 */
import { L } from './i18n.js';
import { bus } from './util.js';

/** 各類別的圖示與顏色 */
export const CATEGORY_STYLE = {
  lake:      { icon: '💧', color: '#48dbfb' },
  zoo:       { icon: '🐻', color: '#ff9f43' },
  church:    { icon: '⛪', color: '#dfe6e9' },
  cape:      { icon: '🧭', color: '#54a0ff' },
  flower:    { icon: '💜', color: '#a29bfe' },
  gusuku:    { icon: '🏯', color: '#e17055' },
  beach:     { icon: '🏝️', color: '#00cec9' },
  memorial:  { icon: '🕊️', color: '#dfe6e9' },
  garden:    { icon: '🌸', color: '#ff9ff3' },
  landmark:  { icon: '🗼', color: '#feca57' },
  food:      { icon: '🍢', color: '#ff7eb6' },
  tomb:      { icon: '🏞️', color: '#1dd1a1' },
  mountain:  { icon: '⛰️', color: '#10ac84' },
  airport:   { icon: '✈️', color: '#54a0ff' },
  aquarium:  { icon: '🐋', color: '#48dbfb' },
  park:      { icon: '🌳', color: '#1dd1a1' },
  temple:    { icon: '🔔', color: '#ff9f43' },
  shrine:    { icon: '⛩️', color: '#ff5e57' },
  palace:    { icon: '🏯', color: '#c8a2ff' },
  coast:     { icon: '🌊', color: '#54a0ff' },
  village:   { icon: '🛖', color: '#1dd1a1' },
  castle:    { icon: '🏯', color: '#ff9f43' },
  culture:   { icon: '🎏', color: '#ff6b6b' },
  history:   { icon: '⚔️', color: '#c8a2ff' },
  nature:    { icon: '🌲', color: '#1dd1a1' },
  townscape: { icon: '🏮', color: '#feca57' },
  onsen:     { icon: '♨️', color: '#ff7eb6' },
  heritage:  { icon: '🌏', color: '#54a0ff' },
};

const iconCache = new Map();

/** 以 Canvas 畫出水滴形圖釘（含類別圖示），回傳 data URL；night=true 時加上發光 */
function pinImage(category, night = false, selected = false) {
  const key = `${category}|${night}|${selected}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const style = CATEGORY_STYLE[category] || CATEGORY_STYLE.culture;
  const ratio = 2; // 高解析度，避免在手機上模糊
  const w = 56 * ratio, h = 72 * ratio;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.scale(ratio, ratio);
  if (night || selected) { g.shadowColor = style.color; g.shadowBlur = 16; }
  // 水滴外形
  g.beginPath();
  g.moveTo(28, 70);
  g.bezierCurveTo(22, 56, 6, 44, 6, 28);
  g.arc(28, 28, 22, Math.PI, 0);
  g.bezierCurveTo(50, 44, 34, 56, 28, 70);
  g.closePath();
  g.fillStyle = selected ? '#ffffff' : style.color;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = 3;
  g.strokeStyle = selected ? style.color : 'rgba(255,255,255,0.95)';
  g.stroke();
  // 內圈與圖示
  g.beginPath();
  g.arc(28, 28, 16, 0, Math.PI * 2);
  g.fillStyle = 'rgba(15,23,32,0.88)';
  g.fill();
  g.font = '19px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(style.icon, 28, 29);
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}

/**
 * 建立所有景點標記。
 * @returns 控制物件：refreshLabels（換語言）、setNight、select、entityToPlace
 */
export function createMarkers(viewer, places) {
  const entities = new Map(); // placeId → { pin, beam }
  let night = false;
  let selectedId = null;

  // 彼此距離很近的景點（例如高山三町與高山陣屋）在遠處時標籤會重疊：
  // 清單中較後面的那個只在靠近時才顯示名稱
  const near = (a, b) => Math.hypot((a.coords[0] - b.coords[0]) * 90, (a.coords[1] - b.coords[1]) * 111) < 4; // 約 4 km
  const labelFar = new Map(places.map((p, i) => [p.id, places.slice(0, i).some((q) => near(p, q)) ? 18000 : 140000]));

  // 名稱標籤改用 HTML 疊在地圖上：Cesium 的 label 是畫在 WebGL 畫布裡，
  // 手機為了省電會降低畫布解析度，文字被放大後就變得模糊；HTML 文字在任何解析度下都清晰。
  const labelLayer = document.createElement('div');
  labelLayer.className = 'pin-labels';
  viewer.container.appendChild(labelLayer);

  for (const place of places) {
    const [lon, lat] = place.coords;
    const base = place.elevation ?? 0;
    const color = Cesium.Color.fromCssColorString(CATEGORY_STYLE[place.category]?.color || '#ffb547');

    // 光柱：從地面往上延伸，遠看也能找到景點（Immersive View 風格）
    const beam = viewer.entities.add({
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArrayHeights([lon, lat, base, lon, lat, base + 260]),
        width: 6,
        material: new Cesium.PolylineGlowMaterialProperty({ glowPower: 0.35, color: color.withAlpha(0.55) }),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 400000),
      },
    });

    const pin = viewer.entities.add({
      id: `place:${place.id}`,
      position: Cesium.Cartesian3.fromDegrees(lon, lat, base + 260),
      billboard: {
        image: pinImage(place.category),
        width: 40, height: 52,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, // 不被山擋住
        scaleByDistance: new Cesium.NearFarScalar(2000, 1.15, 150000, 0.5), // 遠看時縮小，市區景點密集也不會擠成一團
      },
    });
    // 名稱標籤（HTML，見下方 placeLabels）
    const label = document.createElement('div');
    label.className = 'pin-label';
    label.textContent = L(place.name);
    label.style.display = 'none';
    label.addEventListener('click', () => bus.emit('select-place', { id: place.id, source: 'map' }));
    labelLayer.appendChild(label);
    entities.set(place.id, { pin, beam, place, label, far: labelFar.get(place.id), labelShown: false });
  }

  // ---------- 點擊與滑鼠游標 ----------
  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  const pickPlace = (pos) => {
    const picked = viewer.scene.pick(pos);
    const id = picked?.id?.id;
    return typeof id === 'string' && id.startsWith('place:') ? id.slice(6) : null;
  };
  handler.setInputAction((e) => {
    const id = pickPlace(e.position);
    if (id) bus.emit('select-place', { id, source: 'map' });
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  handler.setInputAction((e) => {
    viewer.scene.canvas.style.cursor = pickPlace(e.endPosition) ? 'pointer' : '';
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  // ---------- 每次畫面重繪後，把 HTML 標籤移到圖釘下方 ----------
  const scratch = new Cesium.Cartesian2();
  // 遠看時縮小（2 km 內 1.0 倍，250 km 外 0.75 倍），與原本 Cesium 標籤的 scaleByDistance 相同
  const labelScale = (d) => 1 - 0.25 * Cesium.Math.clamp((d - 2000) / 248000, 0, 1);
  function placeLabels() {
    const scene = viewer.scene;
    const camPos = scene.camera.positionWC;
    const occluder = new Cesium.EllipsoidalOccluder(scene.globe.ellipsoid, camPos);
    const now = viewer.clock.currentTime;
    for (const e of entities.values()) {
      const pos = e.pin.show ? e.pin.position.getValue(now) : null;
      let ok = false;
      if (pos) {
        const d = Cesium.Cartesian3.distance(camPos, pos);
        // 太遠、或在地球背面時不顯示
        if (d <= e.far && occluder.isPointVisible(pos)) {
          const w = Cesium.SceneTransforms.worldToWindowCoordinates(scene, pos, scratch);
          if (w && Number.isFinite(w.x) && Number.isFinite(w.y)) {
            ok = true;
            e.label.style.transform = `translate(${w.x.toFixed(1)}px, ${(w.y + 6).toFixed(1)}px) translateX(-50%) scale(${labelScale(d).toFixed(3)})`;
          }
        }
      }
      if (e.labelShown !== ok) { e.label.style.display = ok ? '' : 'none'; e.labelShown = ok; }
    }
  }
  viewer.scene.postRender.addEventListener(placeLabels);

  function redrawPins() {
    for (const [id, { pin, beam, place }] of entities) {
      const sel = id === selectedId;
      pin.billboard.image = pinImage(place.category, night, sel);
      pin.billboard.width = sel ? 44 : 40;
      pin.billboard.height = sel ? 57 : 52;
      // 沉浸模式中，選取的景點把圖釘降到接近地面、隱藏光柱，避免擋住實景
      const [lon, lat] = place.coords;
      pin.position = Cesium.Cartesian3.fromDegrees(lon, lat, (place.elevation ?? 0) + (sel ? 45 : 260));
      beam.show = !sel;
    }
    viewer.scene.requestRender();
  }

  return {
    /** 語言切換後更新標籤文字 */
    refreshLabels() {
      for (const { label, place } of entities.values()) label.textContent = L(place.name);
      viewer.scene.requestRender();
    },
    /** 夜景模式：圖釘發光、光柱加強 */
    setNight(on) {
      night = on;
      for (const { beam, place } of entities.values()) {
        const color = Cesium.Color.fromCssColorString(CATEGORY_STYLE[place.category]?.color || '#ffb547');
        beam.polyline.material = new Cesium.PolylineGlowMaterialProperty({ glowPower: on ? 0.45 : 0.35, color: color.withAlpha(on ? 0.95 : 0.55) });
        beam.polyline.width = on ? 9 : 6;
      }
      redrawPins();
    },
    /** 標示目前選取的景點 */
    select(id) { selectedId = id; redrawPins(); },
    /** 隱藏／顯示全部標記（例如環景檢視時） */
    show(on) { for (const { pin, beam } of entities.values()) { pin.show = on; beam.show = on; } viewer.scene.requestRender(); },
  };
}
