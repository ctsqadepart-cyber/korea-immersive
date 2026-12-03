/**
 * terrain.js — 免金鑰的 3D 地形
 *
 * Cesium 內建地形（Cesium World Terrain）需要 Cesium ion 帳號，因此這裡改用：
 *   1.（選用）cfg.primary：國土地理院 dem_png 等高解析來源；韓國版留空，不使用
 *   2. AWS Open Data「Terrain Tiles（Terrarium 格式）」：全球涵蓋，免費、免金鑰、支援 CORS
 * 透過 Cesium.CustomHeightmapTerrainProvider，把 256×256 的 PNG 高程磚
 * 轉換成 Cesium 需要的高度網格（heightmap）。
 */

const TILE = 256;            // 高程磚的像素大小
const GRID = 65;             // 每塊 Cesium 地形磚的取樣點數（65×65）
const CACHE_LIMIT = 96;      // 最多快取幾張已解碼的高程磚（每張約 256 KB）

/**
 * 建立地形提供者。
 * @param {object} cfg data/config.json 的 terrain 區段
 */
export function createTerrainProvider(cfg) {
  const cache = new Map(); // key: "z/x/y" → Promise<Float32Array|null>

  /** 解碼 PNG 為 RGBA 像素（優先使用 OffscreenCanvas，舊瀏覽器退回一般 canvas） */
  async function decode(blob) {
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    let ctx;
    if (typeof OffscreenCanvas !== 'undefined') {
      ctx = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true });
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE;
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return ctx.getImageData(0, 0, TILE, TILE).data;
  }

  /** 國土地理院 dem_png：value = R·2^16 + G·2^8 + B；2^23 表示無資料；單位 0.01 m */
  function gsiToHeights(px) {
    const out = new Float32Array(TILE * TILE);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      const v = (px[p] << 16) + (px[p + 1] << 8) + px[p + 2];
      out[i] = v === 8388608 ? 0 : (v < 8388608 ? v : v - 16777216) * 0.01;
    }
    return out;
  }

  /** Terrarium：h = R·256 + G + B/256 − 32768；海底為負值，這裡壓到 0 讓海面平整 */
  function terrariumToHeights(px) {
    const out = new Float32Array(TILE * TILE);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      out[i] = Math.max(0, px[p] * 256 + px[p + 1] + px[p + 2] / 256 - 32768);
    }
    return out;
  }

  async function fetchTile(template, z, x, y, convert) {
    const url = template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const res = await fetch(url);
    if (!res.ok) return null; // 404：該處沒有資料
    return convert(await decode(await res.blob()));
  }

  /** 取得某一張高程磚（含快取與備援） */
  function getSource(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (cache.has(key)) {
      const hit = cache.get(key);
      cache.delete(key); cache.set(key, hit); // 移到最後，實作 LRU
      return hit;
    }
    const job = (async () => {
      if (cfg.primary) {
        try {
          const gsi = await fetchTile(cfg.primary, z, x, y, gsiToHeights);
          if (gsi) return gsi;
        } catch { /* 改用備援 */ }
      }
      try {
        return await fetchTile(cfg.fallback, z, x, y, terrariumToHeights);
      } catch {
        return null;
      }
    })();
    cache.set(key, job);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return job;
  }

  /**
   * Cesium 要求第 (x, y, level) 塊地形時呼叫：
   * 超過資料最大層級時，從祖先磚裁切出對應範圍再以雙線性內插取樣。
   */
  async function heightmap(x, y, level) {
    const grid = new Float32Array(GRID * GRID);
    if (level < 1) return grid; // 全球視角不需要起伏
    const maxZ = cfg.primaryMaxLevel || 14;
    const z = Math.min(level, maxZ);
    const shift = level - z;
    const sx = x >> shift;
    const sy = y >> shift;
    const src = await getSource(z, sx, sy);
    if (!src) return grid;
    // 本塊在來源磚中所占的範圍（0–1）
    const span = 1 / (1 << shift);
    const ox = (x - (sx << shift)) * span;
    const oy = (y - (sy << shift)) * span;
    for (let j = 0; j < GRID; j++) {
      // 像素中心位於 (k + 0.5)，因此換算時減 0.5
      const fy = Math.min(TILE - 1, Math.max(0, (oy + (j / (GRID - 1)) * span) * TILE - 0.5));
      const y0 = Math.floor(fy), y1 = Math.min(TILE - 1, y0 + 1), ty = fy - y0;
      for (let i = 0; i < GRID; i++) {
        const fx = Math.min(TILE - 1, Math.max(0, (ox + (i / (GRID - 1)) * span) * TILE - 0.5));
        const x0 = Math.floor(fx), x1 = Math.min(TILE - 1, x0 + 1), tx = fx - x0;
        const a = src[y0 * TILE + x0], b = src[y0 * TILE + x1];
        const c = src[y1 * TILE + x0], d = src[y1 * TILE + x1];
        grid[j * GRID + i] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    }
    return grid;
  }

  return new Cesium.CustomHeightmapTerrainProvider({
    width: GRID,
    height: GRID,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    callback: heightmap,
    credit: new Cesium.Credit(cfg.credit, false),
  });
}
