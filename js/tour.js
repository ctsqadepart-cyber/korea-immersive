/**
 * tour.js — 模擬旅遊路線
 * 依 data/routes.json 的站點順序：
 *   1. 在空中畫出各站之間的飛行弧線
 *   2. 一架「導覽無人機」沿弧線飛行，相機跟在後方（追蹤鏡頭）
 *   3. 抵達每站後進入沉浸環繞，並以語音朗讀景點介紹
 * 可暫停、上一站／下一站、結束；所有等待都能被取消，切換很即時。
 */
import { $, bus, clamp, sleep } from './util.js';
import { L, t, speechLang } from './i18n.js';
import { speak, stop as stopSpeech } from './speech.js';
import { safeGround } from './viewer.js';

const SAMPLES = 96;          // 每段弧線的取樣點數
const MIN_DWELL = 9000;      // 每站至少停留毫秒數（即使沒有語音）

export function createTour(viewer, { placesById, immersive, showPlace }) {
  const scene = viewer.scene;
  const camera = viewer.camera;
  const hud = $('#tourHud');
  let route = null;
  let run = 0;              // 每次開始/跳站都遞增，用來取消舊流程
  let paused = false;
  let index = 0;
  let pathEntities = [];
  let drone = null;
  let dronePos = null;      // 無人機目前位置（Cartesian3）
  let travel = null;        // 目前飛行段 { points, t, duration }
  let lastTime = 0;
  let camPos = null;        // 追蹤相機的平滑位置

  /** 產生兩景點之間的拋物線弧（經緯度線性內插，高度為正弦拱形） */
  function arc(a, b, cruise) {
    const [lon0, lat0] = a.coords, [lon1, lat1] = b.coords;
    const h0 = (a.elevation ?? 0) + 250, h1 = (b.elevation ?? 0) + 250;
    const top = Math.max(cruise, h0 + 500, h1 + 500);
    const pts = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const s = i / SAMPLES;
      const base = h0 + (h1 - h0) * s;
      const h = base + (top - base) * Math.sin(Math.PI * s) ** 0.6;
      pts.push(Cesium.Cartesian3.fromDegrees(lon0 + (lon1 - lon0) * s, lat0 + (lat1 - lat0) * s, h));
    }
    return pts;
  }

  /** 在場景中畫出整條路線與無人機 */
  function drawRoute() {
    clearRoute();
    const color = Cesium.Color.fromCssColorString(route.color || '#ffb547');
    const stops = route.stops.map((id) => placesById.get(id));
    for (let i = 1; i < stops.length; i++) {
      pathEntities.push(viewer.entities.add({
        polyline: {
          positions: arc(stops[i - 1], stops[i], route.cruiseAltitude),
          width: 8,
          material: new Cesium.PolylineGlowMaterialProperty({ glowPower: 0.3, color: color.withAlpha(0.9) }),
        },
      }));
      // 在地面投影一條虛線，方便看出路徑經過哪裡
      pathEntities.push(viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([...stops[i - 1].coords, ...stops[i].coords]),
          width: 3,
          clampToGround: true,
          material: new Cesium.PolylineDashMaterialProperty({ color: color.withAlpha(0.8), dashLength: 18 }),
        },
      }));
    }
    const first = stops[0];
    dronePos = Cesium.Cartesian3.fromDegrees(first.coords[0], first.coords[1], (first.elevation ?? 0) + 250);
    drone = viewer.entities.add({
      position: new Cesium.CallbackProperty(() => dronePos, false),
      point: {
        pixelSize: 16, color: Cesium.Color.WHITE,
        outlineColor: color, outlineWidth: 5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    scene.requestRender();
  }

  function clearRoute() {
    for (const e of pathEntities) viewer.entities.remove(e);
    pathEntities = [];
    if (drone) viewer.entities.remove(drone);
    drone = null;
  }

  // ---------- 每一幀：推進無人機與追蹤鏡頭 ----------
  scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!travel || paused || dt === 0) return;
    travel.t = Math.min(1, travel.t + dt / travel.duration);
    // smoothstep：起飛與降落時較慢，中段較快
    const e = travel.t * travel.t * (3 - 2 * travel.t);
    const f = e * SAMPLES;
    const i = Math.min(SAMPLES - 1, Math.floor(f));
    const p = Cesium.Cartesian3.lerp(travel.points[i], travel.points[i + 1], f - i, new Cesium.Cartesian3());
    // 前方參考點：接近終點時改用整段的末端方向，避免零向量造成 NaN
    let ahead = travel.points[Math.min(SAMPLES, i + 6)];
    if (Cesium.Cartesian3.distance(ahead, p) < 1) {
      ahead = Cesium.Cartesian3.add(p, Cesium.Cartesian3.subtract(travel.points[SAMPLES], travel.points[SAMPLES - 6], new Cesium.Cartesian3()), new Cesium.Cartesian3());
    }
    dronePos = p;

    // 追蹤相機：位於無人機後上方，往前看向無人機與前方
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(p);
    const up = Cesium.Matrix4.multiplyByPointAsVector(enu, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3());
    const fwd = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(ahead, p, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    // 去掉垂直分量，讓鏡頭保持水平跟隨
    const vert = Cesium.Cartesian3.multiplyByScalar(up, Cesium.Cartesian3.dot(fwd, up), new Cesium.Cartesian3());
    const flatRaw = Cesium.Cartesian3.subtract(fwd, vert, new Cesium.Cartesian3());
    if (Cesium.Cartesian3.magnitude(flatRaw) < 1e-6) return; // 幾乎垂直移動時略過這一幀
    const flat = Cesium.Cartesian3.normalize(flatRaw, new Cesium.Cartesian3());
    const desired = Cesium.Cartesian3.add(p,
      Cesium.Cartesian3.add(Cesium.Cartesian3.multiplyByScalar(flat, -1100, new Cesium.Cartesian3()),
        Cesium.Cartesian3.multiplyByScalar(up, 420, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
      new Cesium.Cartesian3());
    camPos = camPos ? Cesium.Cartesian3.lerp(camPos, desired, clamp(dt * 2.2, 0, 1), new Cesium.Cartesian3()) : desired;
    // 不要讓相機鑽進山裡
    const c = Cesium.Cartographic.fromCartesian(camPos);
    const g = safeGround(viewer, c);
    if (Number.isFinite(g) && c.height < g + 120) camPos = Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, g + 120);
    const lookTarget = Cesium.Cartesian3.add(p, Cesium.Cartesian3.multiplyByScalar(flat, 600, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const dir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(lookTarget, camPos, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const right = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(dir, up, new Cesium.Cartesian3()), new Cesium.Cartesian3());
    const camUp = Cesium.Cartesian3.cross(right, dir, new Cesium.Cartesian3());
    if (![dir.x, dir.y, dir.z, camUp.x, camPos.x].every(Number.isFinite)) return; // 保護：不把 NaN 交給相機
    camera.setView({ destination: camPos, orientation: { direction: dir, up: camUp } });
    scene.requestRender();
  });

  /** 等待條件成立；流程被取消時回傳 false。暫停期間不會計時 */
  async function waitFor(my, cond, minMs = 0) {
    let elapsed = 0, last = performance.now();
    while (my === run) {
      const now = performance.now();
      if (!paused) elapsed += now - last;
      last = now;
      if (!paused && elapsed >= minMs && cond()) return true;
      await sleep(100);
    }
    return false;
  }

  /** 沿弧線飛到下一站 */
  async function flyLeg(my, from, to) {
    const points = arc(from, to, route.cruiseAltitude);
    const km = Cesium.Cartesian3.distance(points[0], points[SAMPLES]) / 1000;
    setStatus(`${t('flyingTo')}：${L(to.name)}`);
    camPos = null;
    travel = { points, t: 0, duration: clamp(5 + km * 0.22, 6, 20) };
    const ok = await waitFor(my, () => travel && travel.t >= 1);
    travel = null;
    return ok;
  }

  /** 在景點停留：環繞＋語音導覽 */
  async function dwell(my, place) {
    setStatus(`${t('arrived')}：${L(place.name)}`);
    showPlace(place, { fromTour: true });
    await immersive.enter(place, { duration: 2.2 });
    if (my !== run) return false;
    let spoken = false;
    const talk = () => {
      spoken = false;
      speak(`${L(place.name)}。${L(place.summary)}${L(place.history)}`, speechLang()).then(() => { spoken = true; });
    };
    talk();
    // 暫停時停止語音；繼續時從這一站重新朗讀
    const onPause = (p) => { if (p) stopSpeech(); else talk(); };
    bus.on('tour-pause', onPause);
    const ok = await waitFor(my, () => spoken, MIN_DWELL);
    bus.off('tour-pause', onPause);
    stopSpeech();
    return ok;
  }

  /** 從第 start 站開始執行（jump=true 表示直接飛到該站，不走弧線） */
  async function play(start, jump) {
    const my = ++run;
    paused = false;
    updatePlayIcon();
    const stops = route.stops.map((id) => placesById.get(id));
    for (let i = start; i < stops.length; i++) {
      index = i;
      updateProgress();
      immersive.release();
      if (i > start || (!jump && i > 0)) {
        if (!(await flyLeg(my, stops[i - 1], stops[i]))) return;
      }
      if (!(await dwell(my, stops[i]))) return;
    }
    if (my !== run) return;
    index = stops.length;
    updateProgress();
    setStatus(t('tourDone'));
    await sleep(2500);
    if (my === run) stopTour();
  }

  function setStatus(text) { $('#tourStatus').textContent = text; }
  function updateProgress() {
    const n = route.stops.length;
    $('#tourStep').textContent = `${Math.min(index + 1, n)} / ${n} ${t('stops')}`;
    $('#tourBar').style.width = `${(Math.min(index, n) / n) * 100}%`;
  }
  function updatePlayIcon() {
    $('#tourPlayIcon').setAttribute('d', paused ? 'M8 5l11 7-11 7z' : 'M8 5h3v14H8zM13 5h3v14h-3z');
    $('#tourPlay').title = paused ? t('resume') : t('pause');
  }

  /** 開始一條路線 */
  async function startTour(r) {
    bus.emit('tour', true); // 讓自由飛行等模式先結束
    route = r;
    hud.classList.remove('hidden');
    $('#tourName').textContent = L(r.name);
    drawRoute();
    play(0, true);
  }

  function stopTour() {
    run++;
    travel = null;
    paused = false;
    stopSpeech();
    clearRoute();
    hud.classList.add('hidden');
    immersive.release();
    if (route) bus.emit('tour', false);
    route = null;
  }

  // ---------- HUD 按鈕 ----------
  $('#tourPlay').addEventListener('click', () => {
    if (!route) return;
    paused = !paused;
    immersive.setOrbit(!paused);
    updatePlayIcon();
    bus.emit('tour-pause', paused);
  });
  // 下一站：沿弧線飛過去；上一站：直接跳回
  $('#tourNext').addEventListener('click', () => { if (route && index < route.stops.length - 1) { stopSpeech(); play(index + 1, false); } });
  $('#tourPrev').addEventListener('click', () => { if (route && index > 0) { stopSpeech(); play(index - 1, true); } });
  $('#tourStop').addEventListener('click', stopTour);
  bus.on('lang', () => { if (route) { $('#tourName').textContent = L(route.name); updateProgress(); updatePlayIcon(); } });

  return { start: startTour, stop: stopTour, isActive: () => !!route };
}
