// 산림청·국립공원 길은 짧은 토막으로 나뉘어 있다. 이름이 같고 서로 이어진 토막을 한 길로 모은다.
import { nearestTrail } from './tiles.js';

const JOIN_M = 30, TAP_PX = 14;

function touches(a, b) {
  const k = Math.cos(a.coords[0][1] * Math.PI / 180);
  const near = (p, q) => Math.hypot((p[0] - q[0]) * k, p[1] - q[1]) * 111320 <= JOIN_M;
  const ends = t => [t.coords[0], t.coords.at(-1)];
  return ends(a).some(p => b.coords.some(q => near(p, q))) || ends(b).some(p => a.coords.some(q => near(p, q)));
}

export function sameRoute(trail, trails) {
  const key = t => t.name || t.way || '';      // way: 가까운 지명으로 붙인 이름
  if (!key(trail)) return [trail];
  const left = new Map(trails.filter(t => t.id !== trail.id && key(t) === key(trail) && t.src === trail.src && t.mtn === trail.mtn).map(t => [t.id, t]));
  const out = [trail];
  for (let i = 0; i < out.length; i++) {
    for (const [id, t] of left) if (touches(out[i], t)) { out.push(t); left.delete(id); }
  }
  return out;
}

// 선이 가늘어 손가락으로 딱 맞히기 어려우므로, 누른 곳 가까이의 길을 고른다.
export function tapped(trails, lat, lon, mPerPx) {
  const near = nearestTrail({ shown: { trails } }, lat, lon);
  return near && near.distM <= TAP_PX * mPerPx ? near.trail : null;
}
