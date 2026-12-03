/**
 * buildings.js — 3D 建築（OpenStreetMap 建築輪廓擠出）
 *
 * Cesium 的 OSM Buildings 需要 ion 帳號，因此改為：
 * 事先以 tools/fetch_buildings.py 從 Overpass 下載各景點周邊的建築輪廓，
 * 並以國土地理院高程算好每棟建築的地面高度，存成 data/buildings/*.json。
 * 相機靠近某區域時才載入（節省手機流量與記憶體）。
 * 白天以受光照的材質呈現；夜景模式改用自發光的暖色，營造窗戶燈火的感覺。
 */

const LOAD_DISTANCE = 9000;  // 相機距區域中心多少公尺內開始載入
const MAX_HEIGHT = 16000;    // 相機高度超過此值不載入

/** 白天配色（依建築類別） */
const DAY_COLORS = {
  house: '#ddd5c8', large: '#c8ced6', temple: '#8d5f3f', historic: '#7d6b55', thatch: '#9c7a4c',
};
/** 夜晚配色：模擬室內燈光 */
const NIGHT_COLORS = {
  house: '#ffc66b', large: '#fff0c2', temple: '#ff9a3c', historic: '#ffb057', thatch: '#ffb347',
};

export function createBuildings(viewer) {
  const scene = viewer.scene;
  const areas = new Map(); // id → { info, state: 'idle'|'loading'|'ready', day, night }
  let night = false;

  /** 讀取索引檔（哪些區域有建築資料） */
  async function init() {
    try {
      const list = await (await fetch('data/buildings/index.json')).json();
      for (const info of list) areas.set(info.id, { info, state: 'idle' });
    } catch (err) {
      console.warn('建築索引載入失敗', err);
    }
    // 相機每次停下來時檢查是否需要載入新區域
    viewer.camera.moveEnd.addEventListener(check);
    viewer.camera.changed.addEventListener(check);
    viewer.camera.percentageChanged = 0.2;
    check();
  }

  /** 檢查相機附近有沒有尚未載入的區域 */
  function check() {
    const carto = viewer.camera.positionCartographic;
    if (carto.height > MAX_HEIGHT) return;
    const camPos = viewer.camera.positionWC;
    for (const area of areas.values()) {
      if (area.state !== 'idle') continue;
      const [w, s, e, n] = area.info.bbox;
      const center = Cesium.Cartesian3.fromDegrees((w + e) / 2, (s + n) / 2, 300);
      if (Cesium.Cartesian3.distance(camPos, center) < LOAD_DISTANCE + carto.height) load(area);
    }
  }

  /** 下載並建立單一區域的建築幾何 */
  async function load(area) {
    area.state = 'loading';
    try {
      const data = await (await fetch(area.info.file)).json();
      area.data = data.buildings;
      area.day = build(area.data, false);
      scene.primitives.add(area.day);
      if (night) setAreaNight(area, true);
      area.state = 'ready';
      scene.requestRender();
    } catch (err) {
      console.warn('建築載入失敗', area.info.id, err);
      area.state = 'error';
    }
  }

  /**
   * 將建築清單轉成一個 Primitive（數千棟合併成單一繪製呼叫，手機也跑得動）。
   * @param {Array} list 建築資料：{h 高度, b 地面標高, k 類別, c [經,緯,經,緯…]}
   * @param {boolean} lit 是否為夜晚自發光版本
   */
  function build(list, lit) {
    const instances = [];
    for (const item of list) {
      if (!item.c || item.c.length < 6) continue;
      const base = item.b - 3; // 往地下延伸 3 m，避免與地形之間出現縫隙
      let color = Cesium.Color.fromCssColorString((lit ? NIGHT_COLORS : DAY_COLORS)[item.k] || DAY_COLORS.house);
      if (lit) {
        // 夜晚每棟亮度隨機變化，看起來像不同人家的燈火
        const k = 0.45 + Math.random() * 0.55;
        color = new Cesium.Color(color.red * k, color.green * k, color.blue * k, 1);
      } else {
        const k = 0.92 + Math.random() * 0.1;
        color = new Cesium.Color(Math.min(1, color.red * k), Math.min(1, color.green * k), Math.min(1, color.blue * k), 1);
      }
      instances.push(new Cesium.GeometryInstance({
        geometry: new Cesium.PolygonGeometry({
          polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(item.c)),
          height: base,
          extrudedHeight: item.b + item.h,
          vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(color) },
      }));
    }
    return new Cesium.Primitive({
      geometryInstances: instances,
      appearance: new Cesium.PerInstanceColorAppearance({ flat: lit, translucent: false, closed: true }),
      asynchronous: true,  // 在 Web Worker 中產生幾何，不卡住畫面
      releaseGeometryInstances: true,
      allowPicking: false,
    });
  }

  function setAreaNight(area, on) {
    if (on && !area.night && area.data) {
      area.night = build(area.data, true);
      scene.primitives.add(area.night);
    }
    if (area.day) area.day.show = !on;
    if (area.night) area.night.show = on;
  }

  init();

  return {
    /** 切換夜景配色 */
    setNight(on) {
      night = on;
      for (const area of areas.values()) if (area.state === 'ready') setAreaNight(area, on);
      scene.requestRender();
    },
    /** 主動載入某區域（例如進入沉浸模式時） */
    ensure(id) {
      const area = areas.get(id);
      if (area && area.state === 'idle') load(area);
    },
  };
}
