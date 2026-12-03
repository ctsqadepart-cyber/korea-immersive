/**
 * flight.js — 自由飛行模式
 * 桌機：W/S 前進後退、A/D 平移、Q/E 下降上升、方向鍵或拖曳滑鼠轉向、Shift 加速、Esc 離開
 * 手機：左下虛擬搖桿移動、右側按鈕升降與加速、在畫面上拖曳轉向
 * 飛行速度會隨離地高度自動調整（低空慢、高空快），並防止撞進地面。
 */
import { $, clamp, isTouch, bus } from './util.js';
import { t } from './i18n.js';
import { safeGround } from './viewer.js';

export function createFlight(viewer) {
  const scene = viewer.scene;
  const camera = viewer.camera;
  const ctl = scene.screenSpaceCameraController;
  const hud = $('#flightHud');
  const keys = new Set();
  let active = false;
  let heading = 0, pitch = 0;
  let joy = { x: 0, y: 0 };      // 搖桿輸入（-1～1）
  let vertical = 0;              // 觸控升降按鈕（-1、0、1）
  let boost = false;
  let lastTime = 0;
  let speedKmh = 0;
  let look = null;               // 拖曳轉向的起點

  // ---------- 鍵盤 ----------
  const KEYMAP = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyC'];
  window.addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.code === 'Escape') { exit(); return; }
    if (KEYMAP.includes(e.code)) { keys.add(e.code); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  // ---------- 拖曳轉向（滑鼠與觸控共用 Pointer Events） ----------
  const canvas = scene.canvas;
  canvas.addEventListener('pointerdown', (e) => {
    if (!active) return;
    look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || !look || e.pointerId !== look.id) return;
    const k = isTouch() ? 0.0045 : 0.0028;
    heading += (e.clientX - look.x) * k;
    pitch = clamp(pitch - (e.clientY - look.y) * k, -1.45, 1.2);
    look.x = e.clientX; look.y = e.clientY;
  });
  const endLook = (e) => { if (look && e.pointerId === look.id) look = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);

  // ---------- 觸控搖桿 ----------
  const stick = $('#joystick');
  const knob = stick.querySelector('.knob');
  let stickId = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, max = r.width / 2 - 20;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx *= max / len; dy *= max / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy = { x: dx / max, y: -dy / max };
  };
  stick.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e); });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  const releaseStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null; joy = { x: 0, y: 0 }; knob.style.transform = '';
  };
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);

  // 升降與加速按鈕（按住才有作用）
  const hold = (id, onDown, onUp) => {
    const b = $(id);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); onDown(b); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => onUp(b));
  };
  hold('#vUp', () => { vertical = 1; }, () => { if (vertical > 0) vertical = 0; });
  hold('#vDown', () => { vertical = -1; }, () => { if (vertical < 0) vertical = 0; });
  $('#vBoost').addEventListener('click', (e) => { boost = !boost; e.currentTarget.classList.toggle('on', boost); });

  // ---------- 每一幀更新相機 ----------
  scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!active || dt === 0) return;

    // 方向鍵轉向
    const turn = 1.2 * dt;
    if (keys.has('ArrowLeft')) heading -= turn;
    if (keys.has('ArrowRight')) heading += turn;
    if (keys.has('ArrowUp')) pitch = Math.min(1.2, pitch + turn * 0.7);
    if (keys.has('ArrowDown')) pitch = Math.max(-1.45, pitch - turn * 0.7);

    // 輸入合成：前後、左右、上下
    let fwd = joy.y, side = joy.x, up = vertical;
    if (keys.has('KeyW')) fwd += 1;
    if (keys.has('KeyS')) fwd -= 1;
    if (keys.has('KeyD')) side += 1;
    if (keys.has('KeyA')) side -= 1;
    if (keys.has('KeyE') || keys.has('Space')) up += 1;
    if (keys.has('KeyQ') || keys.has('KeyC')) up -= 1;
    fwd = clamp(fwd, -1, 1); side = clamp(side, -1, 1); up = clamp(up, -1, 1);

    // 速度依離地高度調整
    const carto = camera.positionCartographic;
    const ground = safeGround(viewer, carto) ?? 0;
    const agl = Math.max(1, carto.height - ground);
    const fast = boost || keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = clamp(agl * 0.9, 25, 4000) * (fast ? 3 : 1); // 公尺/秒

    camera.setView({ orientation: { heading, pitch, roll: 0 } });
    if (fwd) camera.moveForward(fwd * speed * dt);
    if (side) camera.moveRight(side * speed * dt);
    if (up) {
      const normal = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(camera.positionWC, new Cesium.Cartesian3());
      camera.move(normal, up * speed * 0.7 * dt);
    }

    // 防止撞地：至少離地 12 公尺
    const c2 = camera.positionCartographic;
    const g2 = safeGround(viewer, c2);
    if (Number.isFinite(g2) && c2.height < g2 + 12) {
      camera.setView({
        destination: Cesium.Cartesian3.fromRadians(c2.longitude, c2.latitude, g2 + 12),
        orientation: { heading, pitch, roll: 0 },
      });
    }
    speedKmh = (fwd || side || up) ? speed * Math.max(Math.abs(fwd), Math.abs(side), Math.abs(up)) * 3.6 : 0;
    scene.requestRender();
  });

  // HUD 數字每 0.2 秒更新一次即可
  setInterval(() => {
    if (!active) return;
    $('#fAlt').textContent = Math.round(camera.positionCartographic.height).toLocaleString();
    $('#fSpd').textContent = Math.round(speedKmh).toLocaleString();
  }, 200);

  function enter() {
    if (active) return;
    bus.emit('flight', true); // 讓其他模式（沉浸、路線）先結束
    if (!Cesium.Matrix4.equals(camera.transform, Cesium.Matrix4.IDENTITY)) camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    active = true;
    heading = camera.heading;
    pitch = clamp(camera.pitch, -1.2, 0.3);
    // 從太高的地方開始飛不好玩：超過 6 km 時先降到 2.5 km
    const carto = camera.positionCartographic;
    if (carto.height > 6000) {
      camera.setView({
        destination: Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, 2500),
        orientation: { heading, pitch: (pitch = -0.25), roll: 0 },
      });
    }
    ctl.enableInputs = false; // 關閉預設的地圖操作，改由本模組控制
    hud.classList.remove('hidden');
    hud.classList.toggle('touch', isTouch());
    $('#flightHelp').textContent = isTouch() ? t('flightHelpTouch') : t('flightHelpDesk');
    $('#btnFlight').classList.add('on');
    lastTime = 0;
  }

  function exit() {
    if (!active) return;
    active = false;
    keys.clear(); joy = { x: 0, y: 0 }; vertical = 0; look = null;
    ctl.enableInputs = true;
    hud.classList.add('hidden');
    $('#btnFlight').classList.remove('on');
    bus.emit('flight', false);
  }

  $('#flightExit').addEventListener('click', exit);
  bus.on('lang', () => { if (active) $('#flightHelp').textContent = isTouch() ? t('flightHelpTouch') : t('flightHelpDesk'); });

  return { enter, exit, toggle: () => (active ? exit() : enter()), isActive: () => active };
}
