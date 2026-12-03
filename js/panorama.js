/**
 * panorama.js — 以 Three.js 呈現「環景照片」
 * Wikimedia Commons 上的寬幅全景照片（非 360° 球面）會被貼在圓柱內側，
 * 使用者站在圓柱中心拖曳環顧、滾輪或雙指縮放，產生身歷其境的感覺。
 * Three.js 只在第一次開啟環景時才從 CDN 動態載入，不影響首頁速度。
 */
import { $, commonsThumbUrl, commonsPage, el, toast } from './util.js';
import { t } from './i18n.js';

let THREE = null;
let state = null; // { renderer, scene, camera, mesh, raf, ... }

/** 動態載入 Three.js（ES 模組） */
async function loadThree(version) {
  if (!THREE) THREE = await import(`https://cdn.jsdelivr.net/npm/three@${version}/build/three.module.js`);
  return THREE;
}

/**
 * 開啟環景檢視。
 * @param {object} pano places.json 的 panorama 欄位：{file, author, license, width, height}
 * @param {string} version Three.js 版本
 */
export async function openPanorama(pano, version = '0.170.0') {
  const box = $('#panoView');
  const host = $('#panoCanvas');
  box.classList.remove('hidden');
  $('#panoCaption').replaceChildren(
    `${t('photoBy')}：${pano.author}　${pano.license}　`,
    el('a', { href: commonsPage(pano.file), target: '_blank', rel: 'noopener', text: 'Wikimedia Commons' }),
  );
  const T = await loadThree(version);

  // ---------- 場景 ----------
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.outputColorSpace = T.SRGBColorSpace;
  host.replaceChildren(renderer.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color('#05080c');
  const camera = new T.PerspectiveCamera(65, host.clientWidth / host.clientHeight, 0.1, 100);

  // ---------- 圓柱幾何：依照片長寬比推算水平涵蓋角度 ----------
  const aspect = pano.width / pano.height;
  const arc = Math.min(Math.PI * 2, Math.max(Math.PI / 2, aspect * T.MathUtils.degToRad(45)));
  const radius = 10;
  const height = (radius * arc) / aspect; // 保持照片比例不變形
  const geometry = new T.CylinderGeometry(radius, radius, height, 128, 1, true, Math.PI - arc / 2, arc);
  let texture;
  try {
    const url = await commonsThumbUrl(pano.file, 3840); // 直接網址才有 CORS，可當 WebGL 貼圖
    texture = await new T.TextureLoader().setCrossOrigin('anonymous').loadAsync(url);
  } catch (err) {
    console.warn('環景照片載入失敗', err);
    geometry.dispose(); renderer.dispose(); renderer.domElement.remove();
    box.classList.add('hidden');
    toast(t('panoError'));
    return;
  }
  if (box.classList.contains('hidden')) { // 載入期間使用者已關閉
    texture.dispose(); geometry.dispose(); renderer.dispose(); renderer.domElement.remove();
    return;
  }
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = T.RepeatWrapping;
  texture.repeat.x = -1; // 從圓柱內側觀看，需左右翻轉
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map: texture, side: T.BackSide }));
  scene.add(mesh);

  // ---------- 操作：拖曳環顧、縮放 ----------
  // 垂直視角不可超過照片高度，否則上下會露出黑邊（寬螢幕時再多留一些餘裕）
  const maxFov = T.MathUtils.radToDeg(2 * Math.atan(height / 2 / radius)) * (camera.aspect > 1.4 ? 0.78 : 0.95);
  const minFov = Math.min(30, maxFov * 0.5);
  let yaw = 0, pitch = 0, fov = maxFov;
  const vLimit = () => Math.max(0, Math.atan2(height / 2, radius) - T.MathUtils.degToRad(fov / 2));
  const hLimit = () => (arc >= Math.PI * 2 ? Infinity : Math.max(0, arc / 2 - T.MathUtils.degToRad(fov * camera.aspect / 2) * 0.9));
  const pointers = new Map();
  let pinch = null;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), f: fov }; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size === 2 && pinch) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pointers.values()];
      fov = T.MathUtils.clamp(pinch.f * pinch.d / Math.hypot(a.x - b.x, a.y - b.y), minFov, maxFov);
      return;
    }
    const k = (fov / 60) * 0.0035;
    yaw += (e.clientX - p.x) * k;
    pitch += (e.clientY - p.y) * k;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); fov = T.MathUtils.clamp(fov + e.deltaY * 0.03, minFov, maxFov); }, { passive: false });

  const onResize = () => {
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
  };
  window.addEventListener('resize', onResize);

  // ---------- 動畫迴圈：未操作時緩慢左右擺動 ----------
  let idle = 0, last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    idle = pointers.size ? 0 : idle + dt;
    if (idle > 2.5) yaw += Math.sin(now / 4000) * dt * 0.08;
    const hl = hLimit(), vl = vLimit();
    yaw = T.MathUtils.clamp(yaw, -hl, hl);
    pitch = T.MathUtils.clamp(pitch, -vl, vl);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    renderer.render(scene, camera);
    state.raf = requestAnimationFrame(loop);
  };
  state = { renderer, geometry, texture, mesh, onResize, raf: requestAnimationFrame(loop) };
}

/** 關閉環景並釋放 GPU 資源 */
export function closePanorama() {
  $('#panoView').classList.add('hidden');
  if (!state) return;
  cancelAnimationFrame(state.raf);
  window.removeEventListener('resize', state.onResize);
  state.geometry.dispose();
  state.texture.dispose();
  state.mesh.material.dispose();
  state.renderer.dispose();
  state.renderer.domElement.remove();
  state = null;
}
