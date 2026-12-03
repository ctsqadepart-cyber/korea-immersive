/**
 * daynight.js — 時間與夜景模式
 * ‧ 以韓國時間設定 Cesium 時鐘，讓太陽位置、山的陰影、天空顏色跟著改變
 * ‧ 夜景模式：降低底圖亮度並偏藍、建築亮燈、景點光柱發光
 *   （不使用 Cesium 的 bloom 後製：在多數顯示卡上會讓整個畫面變黑）
 * ‧ 時間滑桿拖到晚上時會自動進入夜景，拖回白天則自動關閉
 */
import { jstJulian, bus } from './util.js';

const NIGHT_START = 18.25; // 18:15 之後視為夜晚
const NIGHT_END = 5.5;     // 05:30 之前視為夜晚
export const isNightHour = (h) => h >= NIGHT_START || h < NIGHT_END;

export function createDayNight(viewer, { layers, markers, buildings }) {
  const scene = viewer.scene;
  let hour = 12;
  let night = false;
  let dayHour = 12; // 關閉夜景時回到的時間

  /** 套用夜景／白天的視覺效果 */
  function applyNight(on) {
    if (on === night) return;
    night = on;
    // 夜晚若沿用太陽光照，地面會完全變黑；改為關閉光照、自行把底圖調暗並偏藍（月光感）
    scene.globe.enableLighting = !on;
    for (const layer of [layers.photoLayer, layers.photoHDLayer, layers.osmLayer].filter(Boolean)) {
      layer.brightness = on ? 0.32 : 1.0;
      layer.contrast = on ? 1.15 : 1.0;
      layer.saturation = on ? 0.35 : 1.0;
      layer.hue = on ? -0.08 : 0;
      layer.gamma = on ? 1.1 : 1.0;
    }
    scene.globe.atmosphereBrightnessShift = on ? -0.35 : 0;
    scene.skyAtmosphere.brightnessShift = on ? -0.3 : 0;
    scene.fog.density = on ? 2.6e-4 : 1.6e-4;
    markers.setNight(on);
    buildings.setNight(on);
    document.body.classList.toggle('night', on);
    bus.emit('night', on);
    scene.requestRender();
  }

  /** 設定時刻（0–24），並依時刻自動切換夜景 */
  function setHour(h) {
    hour = ((h % 24) + 24) % 24;
    viewer.clock.currentTime = jstJulian(hour);
    if (!isNightHour(hour)) dayHour = hour;
    applyNight(isNightHour(hour));
    bus.emit('hour', hour);
    scene.requestRender();
  }

  /** 工具列「夜景」按鈕：在 20:00 與先前的白天時刻之間切換 */
  function toggleNight(force) {
    const on = typeof force === 'boolean' ? force : !night;
    setHour(on ? 20 : dayHour);
    return on;
  }

  // 初始化：依 viewer 目前的時間
  const cur = Cesium.JulianDate.toDate(viewer.clock.currentTime);
  hour = (cur.getUTCHours() + 9 + cur.getUTCMinutes() / 60) % 24;
  dayHour = isNightHour(hour) ? 12 : hour;

  return {
    setHour,
    toggleNight,
    getHour: () => hour,
    isNight: () => night,
  };
}
