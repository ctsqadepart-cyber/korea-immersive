/**
 * viewer.js — 建立 CesiumJS 3D 場景
 * ‧ 不使用 Cesium ion（不需任何 Token）：底圖用 Sentinel-2 衛星圖＋Esri 高解析航照／OpenStreetMap
 * ‧ 地形使用 terrain.js 的 Terrarium 全球高程
 * ‧ 依裝置效能調整解析度與抗鋸齒，讓手機也能流暢操作
 */
import { createTerrainProvider } from './terrain.js';
import { isTouch, isNarrow, jstJulian, currentJstHour, clamp } from './util.js';

/** 判斷是否為效能較弱的裝置（手機或低記憶體） */
const lowPower = () => isTouch() && (isNarrow() || (navigator.deviceMemory || 8) <= 4);

/**
 * 建立 Viewer 與圖層。
 * @returns {{viewer, layers, setBaseLayer, goHome}}
 */
export function createViewer(container, config) {
  // 不使用 ion：清空預設 Token，避免任何 ion 請求
  Cesium.Ion.defaultAccessToken = '';

  const viewer = new Cesium.Viewer(container, {
    baseLayer: false,              // 不載入 ion 預設影像
    terrainProvider: createTerrainProvider(config.terrain),
    baseLayerPicker: false,
    geocoder: false,               // 預設地名搜尋需要 ion
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    creditContainer: document.getElementById('credits'),
    msaaSamples: lowPower() ? 1 : 4,
    // 只有場景有變化時才重新繪製，大幅省電（動畫模組會主動要求重繪）
    requestRenderMode: true,
    maximumRenderTimeChange: Infinity,
    showRenderLoopErrors: false,   // 不顯示 Cesium 的錯誤面板，改由下方自動復原
  });

  const scene = viewer.scene;
  const globe = scene.globe;

  // ---------- 畫質與效能 ----------
  // 手機至少以 1 倍 CSS 像素繪製（過去的 0.75 倍會讓圖釘與地圖明顯模糊）；高解析度螢幕最多 1.25 倍以兼顧效能
  const dpr = window.devicePixelRatio || 1;
  viewer.resolutionScale = lowPower() ? Math.min(dpr, 1.25) : Math.min(dpr, 1.5);
  globe.maximumScreenSpaceError = lowPower() ? 3 : 1.6;   // 數字越大越省效能、越模糊
  globe.tileCacheSize = lowPower() ? 120 : 300;
  globe.preloadSiblings = !lowPower();
  scene.fog.enabled = true;
  scene.fog.density = 1.6e-4;
  scene.fog.screenSpaceErrorFactor = 4;
  globe.depthTestAgainstTerrain = true; // 標記與建築會被山擋住，更有立體感
  globe.enableLighting = true;          // 依太陽位置計算山的陰影
  globe.dynamicAtmosphereLighting = true;
  globe.showGroundAtmosphere = true;
  globe.baseColor = Cesium.Color.fromCssColorString('#1d2a36');
  scene.highDynamicRange = false;
  scene.postProcessStages.fxaa.enabled = lowPower();

  // ---------- 時間：以韓國時間（KST, UTC+9）為準 ----------
  const startHour = clamp(currentJstHour(), 7, 17); // 開啟時若為夜晚，先顯示白天
  viewer.clock.currentTime = jstJulian(startHour);
  viewer.clock.shouldAnimate = false;

  // ---------- 相機操作手感 ----------
  const ctl = scene.screenSpaceCameraController;
  ctl.minimumZoomDistance = 60;           // 不讓相機鑽進地面
  ctl.maximumZoomDistance = 2.5e6;
  ctl.enableCollisionDetection = true;
  ctl.inertiaSpin = 0.85;
  ctl.inertiaTranslate = 0.85;

  // ---------- 底圖圖層 ----------
  const layers = viewer.imageryLayers;
  const credit = (text) => new Cesium.Credit(text, false);
  const osmProvider = new Cesium.UrlTemplateImageryProvider({
    url: config.imagery.osm.url,
    maximumLevel: config.imagery.osm.maximumLevel,
    credit: credit(`<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${config.imagery.osm.credit}</a>`),
  });
  const mkPhoto = (cfg, minLevel) => {
    const r = cfg.rectangle;
    return new Cesium.UrlTemplateImageryProvider({
      url: cfg.url,
      maximumLevel: cfg.maximumLevel,
      minimumLevel: cfg.minimumLevel ?? minLevel,
      rectangle: Cesium.Rectangle.fromDegrees(r[0], r[1], r[2], r[3]),
      credit: credit(`<a href="${cfg.creditUrl}" target="_blank" rel="noopener">${cfg.credit}</a>`),
    });
  };
  // OSM 永遠在最底層（涵蓋範圍外也有底圖），衛星圖疊在上方，近距離再疊上 Esri 高解析航照
  const osmLayer = layers.addImageryProvider(osmProvider);
  const photoLayer = layers.addImageryProvider(mkPhoto(config.imagery.photo, 2));
  const photoHDLayer = config.imagery.photoHD ? layers.addImageryProvider(mkPhoto(config.imagery.photoHD, 8)) : null;

  /** 切換底圖：'photo'＝衛星／航空照片，'map'＝OpenStreetMap */
  function setBaseLayer(kind) {
    photoLayer.show = kind === 'photo';
    if (photoHDLayer) photoHDLayer.show = kind === 'photo';
    osmLayer.show = true;
    scene.requestRender();
  }

  /** 回到全韓鳥瞰 */
  function goHome(duration = 2.2) {
    const h = config.home;
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(h.lon, h.lat, h.height),
      orientation: { heading: Cesium.Math.toRadians(h.heading), pitch: Cesium.Math.toRadians(h.pitch), roll: 0 },
      duration,
    });
  }

  // 第一次開啟時直接放到全韓鳥瞰位置
  const h = config.home;
  viewer.camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(h.lon, h.lat - 0.9, h.height * 4),
    orientation: { heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0 },
  });

  // requestRenderMode 下，自訂地形的非同步載入完成時不一定會觸發重繪，
  // 導致地形磚停在低解析度；只要還有磚在載入，就持續要求重繪
  scene.preUpdate.addEventListener(() => {
    if (!globe.tilesLoaded) scene.requestRender();
  });

  // 萬一繪製發生錯誤（例如相機位置異常），Cesium 會停止繪製迴圈：
  // 這裡把相機拉回安全的高空位置並重新啟動，避免整個畫面卡死
  scene.renderError.addEventListener((_scene, err) => {
    console.warn('繪製錯誤，自動復原', err);
    setTimeout(() => {
      try {
        if (!Cesium.Matrix4.equals(viewer.camera.transform, Cesium.Matrix4.IDENTITY)) viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
        const hm = config.home;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(hm.lon, hm.lat, hm.height),
          orientation: { heading: 0, pitch: Cesium.Math.toRadians(hm.pitch), roll: 0 },
        });
      } catch { /* 忽略 */ }
      viewer.useDefaultRenderLoop = true;
      scene.requestRender();
    }, 300);
  });

  // 視窗大小改變（手機旋轉）時要求重繪
  window.addEventListener('resize', () => scene.requestRender());

  return { viewer, layers: { osmLayer, photoLayer, photoHDLayer }, setBaseLayer, goHome };
}

/** 讀取首爾／釜山市界並畫成發光的線，讓使用者一眼看出範圍 */
export async function addPrefectureOutline(viewer, url) {
  try {
    const data = await (await fetch(url)).json();
    for (const ring of data.rings) {
      viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(ring.flat()),
          width: 3,
          clampToGround: true,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.25,
            color: Cesium.Color.fromCssColorString('#ffb547').withAlpha(0.85),
          }),
        },
      });
    }
    viewer.scene.requestRender();
  } catch (err) {
    console.warn('市界載入失敗', err);
  }
}

/**
 * 計算某經緯度的地面高度：先用場景中已載入的地形（最快），
 * 拿不到時回傳景點 JSON 中預先記錄的高度。
 */
export function groundHeight(viewer, lon, lat, fallback = 0) {
  const h = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(lon, lat));
  // 地形尚未載入到高解析度時，getHeight 可能回傳極端值（例如 −6000 m），此時改用備用高度
  return Number.isFinite(h) && h > -50 && h < 4000 ? h : fallback;
}

/** 安全讀取某位置的地面高度：無效值（NaN 或低解析度時的極端值）回傳 undefined */
export function safeGround(viewer, carto) {
  const h = viewer.scene.globe.getHeight(carto);
  return Number.isFinite(h) && h > -50 && h < 4000 ? h : undefined;
}
