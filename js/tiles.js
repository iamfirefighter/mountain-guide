// 0.1° 조각 불러오기. 네트워크 먼저, 안 되면 저장본(Cache API). 받은 조각은 저장한다.
export const TILE_DEG = 0.1;

export function key(lat, lon) {
  return `${Math.floor(lat / TILE_DEG + 1e-9)}_${Math.floor(lon / TILE_DEG + 1e-9)}`;
}

export function keysForBounds(south, west, north, east, maxTiles = 64) {
  const i0 = Math.floor(south / TILE_DEG + 1e-9), i1 = Math.floor(north / TILE_DEG + 1e-9);
  const j0 = Math.floor(west / TILE_DEG + 1e-9), j1 = Math.floor(east / TILE_DEG + 1e-9);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > maxTiles) return null;
  const out = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) out.push(`${i}_${j}`);
  return out;
}

// manifest에 없는 조각(산이 없는 곳)은 부르지 않도록 화면에서 거른다. 여기서는 받은 것만 돌려준다.
export async function load(keys, { fetch = globalThis.fetch, cache = null, base = 'data/tiles/' } = {}) {
  const data = {}, missing = [];
  let offline = false;
  await Promise.all(keys.map(async k => {
    const url = `${base}${k}.json`;
    try {
      const res = await fetch(url);
      if (res.ok) {
        if (cache) await cache.put(url, res.clone());
        data[k] = await res.json();
        return;
      }
      if (res.status === 404) return;
      throw new Error(`HTTP ${res.status}`);
    } catch {
      offline = true;
      const hit = cache ? await cache.match(url) : undefined;
      if (hit) data[k] = await hit.json(); else missing.push(k);
    }
  }));
  return { data, missing, offline };
}

// 받아 둔 조각들 안에서 점에 가장 가까운 등산로와 거리(m).
export function nearestTrail(data, lat, lon) {
  const k = Math.cos(lat * Math.PI / 180), M = 111320;
  let best = null;
  for (const tile of Object.values(data)) {
    for (const t of tile.trails ?? []) {
      const c = t.coords;
      for (let i = 1; i < c.length; i++) {
        const ax = (c[i - 1][0] - lon) * M * k, ay = (c[i - 1][1] - lat) * M;
        const bx = (c[i][0] - lon) * M * k, by = (c[i][1] - lat) * M;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const s = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
        const d = Math.hypot(ax + s * dx, ay + s * dy);
        if (!best || d < best.distM) best = { trail: t, distM: d, lat: lat + (ay + s * dy) / M, lon: lon + (ax + s * dx) / (M * k), h: t.h ? t.h[i - 1] + s * (t.h[i] - t.h[i - 1]) : null };
      }
    }
  }
  return best;
}

// 점이 든 조각과 그 둘레 8개. 가장 가까운 등산로는 이 안에서만 찾는다(다른 지역 자료를 쓰지 않도록).
export function keysAround(lat, lon, r = 1) {
  const i = Math.floor(lat / TILE_DEG + 1e-9), j = Math.floor(lon / TILE_DEG + 1e-9), out = [];
  for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) out.push(`${i + di}_${j + dj}`);
  return out;
}

// 고도(등산로 점마다 있는 지도 자료의 높이). 뾰족한 정상에서는 실제보다 10~40m 낮게 나와 10m 단위로만 적는다.
const ten = v => Math.round(v / 10) * 10;
// gps: 내 위치일 때 휴대폰이 준 높이. 고도가 두 개 적히면 헷갈리므로 더 믿을 만한 하나만 적는다.
export function heightText(near, gps = null) {
  if (gps !== null && !(Number.isFinite(near?.h) && near.distM <= 100)) return `약 ${ten(gps)}m (GPS라 실제와 수십 m 다를 수 있음)`;
  if (!near || !Number.isFinite(near.h) || near.distM > 300) return '';
  return `약 ${ten(near.h)}m${near.distM > 30 ? ` (${ten(near.distM)}m 떨어진 길의 높이)` : ''}`;
}
export function heightRange(h) {
  if (!h?.length) return '';
  const lo = ten(Math.min(...h)), hi = ten(Math.max(...h));
  return lo === hi ? `약 ${lo}m` : `약 ${lo}~${hi}m`;
}
