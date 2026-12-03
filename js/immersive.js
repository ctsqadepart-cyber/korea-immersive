/**
 * immersive.js — 沉浸模式
 * 點選景點後：相機以電影運鏡飛到景點，接著緩慢環繞（類似 Google Immersive View），
 * 使用者可隨時拖曳改變角度；停止操作數秒後自動恢復環繞。
 */
import { flyToAsync, bus } from './util.js';
import { groundHeight } from './viewer.js';

const ORBIT_SPEED = Cesium.Math.toRadians(4.5); // 每秒環繞角度
const RESUME_AFTER = 6000;                      // 使用者停止操作後幾毫秒恢復環繞

export function createImmersive(viewer) {
  const scene = viewer.scene;
  const camera = viewer.camera;
  let current = null;     // 目前的景點
  let center = null;      // 環繞中心（Cartesian3）
  let orbiting = false;   // 是否正在環繞
  let autoOrbit = true;   // 使用者是否開啟環繞
  let lastTime = 0;
  let lastInteract = 0;
  let flying = false;

  // 使用者觸碰／拖曳畫面時暫停自動環繞
  const canvas = scene.canvas;
  const markInteract = () => { lastInteract = performance.now(); };
  canvas.addEventListener('pointerdown', markInteract);
  canvas.addEventListener('wheel', markInteract, { passive: true });
  canvas.addEventListener('touchstart', markInteract, { passive: true });

  // 每一幀更新環繞角度
  scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!orbiting || !autoOrbit || flying || !center) return;
    if (now - lastInteract < RESUME_AFTER) return;
    // lookAt 模式下，rotateRight 會繞著中心點水平旋轉
    camera.rotateRight(ORBIT_SPEED * dt);
    scene.requestRender();
  });

  /** 解除 lookAt 鎖定（回到一般自由操作） */
  function release() {
    orbiting = false;
    if (!Cesium.Matrix4.equals(camera.transform, Cesium.Matrix4.IDENTITY)) {
      camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    }
  }

  /**
   * 景點的環繞中心點。
   * 使用 places.json 預先以地理院高程算好的標高（與地形同一來源），
   * 不依賴當下載入的地形解析度，避免剛開啟時相機被放到地面以下。
   */
  function placeCenter(place) {
    const [lon, lat] = place.coords;
    const h = place.elevation ?? groundHeight(viewer, lon, lat, 0);
    return Cesium.Cartesian3.fromDegrees(lon, lat, h + 15);
  }

  /**
   * 進入景點沉浸模式。
   * @param {object} place 景點資料
   * @param {object} opt  duration：飛行秒數；fly=false 則直接從目前位置開始環繞
   */
  async function enter(place, opt = {}) {
    release();
    current = place;
    center = placeCenter(place);
    const cam = place.camera || { heading: 0, pitch: -25, range: 900 };
    const hpr = new Cesium.HeadingPitchRange(
      Cesium.Math.toRadians(cam.heading), Cesium.Math.toRadians(cam.pitch), cam.range);
    bus.emit('immersive', { place, state: 'enter' });
    if (opt.fly !== false) {
      flying = true;
      // 依距離決定飛行時間：遠的地方飛久一點，形成「從空中俯衝進入」的效果
      const dist = Cesium.Cartesian3.distance(camera.positionWC, center);
      const duration = opt.duration ?? Cesium.Math.clamp(dist / 9000, 1.6, 4.5);
      const ok = await flyToAsync(camera, {
        destination: offsetPosition(center, hpr),
        orientation: { heading: hpr.heading, pitch: hpr.pitch, roll: 0 },
        duration,
        maximumHeight: Math.max(4000, Math.min(dist * 0.35, 60000)),
        easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
      });
      flying = false;
      if (!ok || current !== place) return false; // 飛行途中被其他動作取消
    }
    // 鎖定中心點：之後使用者拖曳會以景點為中心旋轉
    camera.lookAt(center, hpr);
    orbiting = true;
    lastInteract = 0;
    scene.requestRender();
    return true;
  }

  /** 依 HeadingPitchRange 算出相機位置（用於 flyTo 的目的地） */
  function offsetPosition(target, hpr) {
    const transform = Cesium.Transforms.eastNorthUpToFixedFrame(target);
    const offset = new Cesium.Cartesian3();
    const cosP = Math.cos(hpr.pitch);
    // 相機位於「視線方向的反方向」range 公尺處（東、北、上 三個分量）
    offset.x = -Math.sin(hpr.heading) * cosP * hpr.range;
    offset.y = -Math.cos(hpr.heading) * cosP * hpr.range;
    offset.z = -Math.sin(hpr.pitch) * hpr.range;
    return Cesium.Matrix4.multiplyByPoint(transform, offset, new Cesium.Cartesian3());
  }

  /** 前往景點的展望台視角（例如白川鄉的荻町城跡展望台） */
  async function viewpoint(place) {
    if (!place.viewpoint) return;
    release();
    flying = true;
    const [lon, lat] = place.viewpoint.coords;
    const from = Cesium.Cartesian3.fromDegrees(lon, lat, (place.viewpoint.elevation ?? 0) + 40);
    const to = placeCenter(place);
    // 計算從展望台望向景點的方位角
    const a = Cesium.Cartographic.fromCartesian(from);
    const b = Cesium.Cartographic.fromCartesian(to);
    const heading = Math.atan2(
      Math.sin(b.longitude - a.longitude) * Math.cos(b.latitude),
      Math.cos(a.latitude) * Math.sin(b.latitude) - Math.sin(a.latitude) * Math.cos(b.latitude) * Math.cos(b.longitude - a.longitude));
    await flyToAsync(camera, {
      destination: from,
      orientation: { heading, pitch: Cesium.Math.toRadians(-14), roll: 0 },
      duration: 2.5,
    });
    flying = false;
  }

  return {
    enter,
    viewpoint,
    /** 離開沉浸模式 */
    exit() {
      if (!current) return;
      const place = current;
      current = null;
      center = null;
      release();
      bus.emit('immersive', { place, state: 'exit' });
      scene.requestRender();
    },
    /** 開關自動環繞 */
    setOrbit(on) { autoOrbit = on; lastInteract = 0; },
    isOrbit: () => autoOrbit,
    current: () => current,
    release,
  };
}
