// 위치추정: 출발한 곳과 지난 시간으로 지금쯤 있을 구간을 낸다. 참고용 어림이다.
// 걷는 시간(walk.js)은 보통 걸음 기준이라, 빠른 사람은 1.25배, 느리고 자주 쉬는 사람은 0.6배만 갔다고 본다.
import { entries, flood as spread } from './walk.js';

const QUICK = 1.25, SLOW = 0.6, START_M = 1500, PEAK_M = 150, TOP_MIN = 10, MOST_MIN = 600, OFF_PACE = 25, KM_PER_H = 3.5, MOST_TILES = 4;
export const flood = (net, p) => { const a = net.segs.length ? entries(net, p, START_M, 1) : null; return a?.list.length ? spread(net, a.list, 'min') : null; };

// '10:30' → 지금까지 몇 분. 지금보다 늦은 시각이면 어제 출발한 것으로 본다.
export function elapsed(text, now = new Date()) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text ?? '');
  if (!m) return null;
  const d = now.getHours() * 60 + now.getMinutes() - (Number(m[1]) * 60 + Number(m[2]));
  return d < 0 ? d + 1440 : d;
}

const geo = (net, x, y) => [net.lon0 + x / net.k, net.lat0 + y / 111320];
// 걸은 시간이 lo~hi분인 자리들의 선분
export function band(net, cost, lo, hi) {
  const out = [];
  for (let a = 0; a < cost.length; a++) {
    if (!(cost[a] < hi)) continue;
    for (const e of net.adj[a]) {
      if (e.farm || !e.m) continue;
      // 반대쪽에서 먼저 닿는 자리부터는 그쪽 몫이다. 같은 길을 두 번 칠하지 않는다.
      const other = net.adj[e.to].find(x => x.to === a && x.id === e.id)?.min ?? e.min;
      const meet = Math.min(1, (cost[e.to] + other - cost[a]) / (e.min + other));
      const u0 = Math.max(0, (lo - cost[a]) / e.min), u1 = Math.min(meet, (hi - cost[a]) / e.min);
      if (u1 - u0 > 1e-6) out.push(piece(net, a, e.to, u0, u1));
    }
  }
  return chain(out);
}
const piece = (net, a, b, u0, u1) => {
  const f = u => geo(net, net.xs[a] + u * (net.xs[b] - net.xs[a]), net.ys[a] + u * (net.ys[b] - net.ys[a]));
  return [f(u0), f(u1)];
};

// 끝이 맞닿은 선분을 이어 선의 수를 줄인다(갈림길에서는 끊는다).
function chain(list) {
  const key = c => `${c[0].toFixed(6)},${c[1].toFixed(6)}`, ends = new Map(), used = new Set(), out = [];
  list.forEach((s, i) => { for (const c of s) { const k = key(c); ends.has(k) ? ends.get(k).push(i) : ends.set(k, [i]); } });
  const next = (c, i) => { const l = ends.get(key(c)); const j = l.length === 2 ? l.find(x => x !== i) : undefined; return j === undefined || used.has(j) ? undefined : j; };
  list.forEach((s, i) => {
    if (used.has(i)) return;
    used.add(i);
    const line = [...s];
    for (const [tip, add] of [[() => line.at(-1), c => line.push(c)], [() => line[0], c => line.unshift(c)]]) {
      for (let at = i, j; (j = next(tip(), at)) !== undefined; at = j) { used.add(j); const [p, q] = list[j]; add(key(p) === key(tip()) ? q : p); }
    }
    out.push({ coords: line });
  });
  return out;
}

// 목적지까지의 걷는 시간. 등산로에서 떨어진 곳이면 null
function arrive(net, f, p, max = PEAK_M) {
  let best = null;
  for (const e of entries(net, p, max, -1).list) { const t = f.cost[e.n] + e.min + e.away / 1000 * OFF_PACE; if (t < Infinity && !(best?.min <= t)) best = { min: t, n: e.n, e }; }
  return best;
}
// 걸어간 차례대로 [앞 자리, 뒷자리, 가는 분, 되돌아오는 분]
function route(net, f, end) {
  const xy = i => [net.xs[i], net.ys[i]], out = [[xy(end.n), end.e.at, end.e.min, end.e.min]];
  for (let n = end.n; n >= 0;) {
    const { from: p, e } = f.back[n];
    out.push(p >= 0 ? [xy(p), xy(n), e.min, net.adj[n].find(x => x.to === p && x.id === e.id)?.min ?? e.min] : [e.at, xy(n), e.min, e.min]);
    n = p;
  }
  return out.reverse();
}

// 갈 만한 봉우리·명소를 가까운 순으로. 같은 이름이 붙어 있으면 하나만 둔다.
export function reachable(net, from, points, f = flood(net, from)) {
  if (!f) return [];
  const out = new Map();
  for (const p of points) {
    if (!['peak', 'landmark'].includes(p.kind) || !p.name) continue;
    const a = arrive(net, f, p);
    if (a && a.min <= MOST_MIN && !(out.get(p.name)?.min <= a.min)) out.set(p.name, { name: p.name, lat: p.lat, lon: p.lon, min: a.min });
  }
  return [...out.values()].sort((a, b) => a.min - b.min);
}

// 출발점 둘레로 자료 칸(약 10km)을 몇 겹 볼지. 오래 걸었거나 멀리 넘어가는 코스면 넓힌다.
export function reachTiles(from, min, out = null) {
  const far = out ? Math.hypot((out.lat - from.lat) * 111, (out.lon - from.lon) * 90) : 0;
  return Math.max(1, Math.min(MOST_TILES, Math.ceil(Math.max((min ?? 0) / 60 * KM_PER_H, far) / 9)));
}

// 지난 시간(분)으로 있을 만한 구간.
// goal(가려던 봉우리)만 알면 그 길로 갔다가 되돌아온 것으로, out(내려올 곳)도 알면 넘어가는 코스로 본다.
// via: 종주코스에서 차례로 지나는 자리들. passes에 자리마다 보통 걸음으로 닿는 때(분)를 준다.
export function guess(net, from, min, { goal = null, via = goal ? [goal] : [], out = null, f = flood(net, from) } = {}) {
  if (!f) return null;
  const lo = min * SLOW, hi = min * QUICK;
  if (!via.length && !out) {
    const parts = band(net, f.cost, lo, hi);
    return { parts, lo, hi, past: !parts.length && !f.cost.some(c => c > lo && c < Infinity) };
  }
  const steps = [], parts = [], sum = i => steps.reduce((s, x) => s + x[i], 0), passes = [{ name: from.name, min: 0 }];
  let begin = 0, spread = f;
  for (const stop of out ? [...via, out] : via) {
    const end = spread && arrive(net, spread, stop, stop === out ? START_M : PEAK_M);
    if (!end) return null;
    const more = route(net, spread, end);
    if (!steps.length) begin = end.min - (stop === out ? end.e.away / 1000 * OFF_PACE : 0) - more.reduce((s, x) => s + x[2], 0);
    steps.push(...more);
    passes.push({ name: stop.name, min: begin + sum(2) });
    if (stop !== out) spread = flood(net, stop);
  }
  const goalMin = goal ? passes[1].min : null, km = steps.reduce((s, [P, Q]) => s + Math.hypot(Q[0] - P[0], Q[1] - P[1]), 0) / 1000;
  const paint = (P, Q, u0, u1) => { if (u1 - u0 > 1e-6) parts.push([u0, u1].map(u => geo(net, P[0] + u * (Q[0] - P[0]), P[1] + u * (Q[1] - P[1])))); };
  const cut = v => Math.max(0, Math.min(1, v));
  const endMin = begin + sum(2) + (out ? 0 : sum(3));
  const phase = lo >= endMin ? 'back' : min >= endMin ? 'late' : goal && Math.abs(min - goalMin) <= TOP_MIN ? 'top' : out ? 'way' : min < goalMin ? 'up' : 'down';
  let t = begin, T = endMin, spot = null;      // spot: 보통 걸음이면 지금 있을 자리
  for (const [P, Q, up, down] of steps) {
    const A = up ? [cut((lo - t) / up), cut((hi - t) / up)] : [0, 0];
    const B = down && !out ? [cut((T - hi) / down), cut((T - lo) / down)] : [0, 0];
    // T: 이 선분의 앞 자리로 되돌아오는 때. 내려오는 길은 거꾸로 걷는다.
    if (phase === 'back') paint(P, Q, 0, 1);      // 이미 내려왔을 시간: 멈춰 있을 수 있으니 그 길 전체
    else if (A[0] <= B[1] && B[0] <= A[1] && A[1] > A[0] && B[1] > B[0]) paint(P, Q, Math.min(A[0], B[0]), Math.max(A[1], B[1]));
    else { paint(P, Q, ...A); paint(P, Q, ...B); }
    const u = min >= t && min < t + up ? (min - t) / up : !out && min <= T && min > T - down ? (T - min) / down : null;
    if (u !== null && !spot) { const [lon, lat] = geo(net, P[0] + u * (Q[0] - P[0]), P[1] + u * (Q[1] - P[1])); spot = { lat, lon }; }
    t += up; T -= down;
  }
  return { parts: chain(parts), lo, hi, goalMin, [out ? 'outMin' : 'homeMin']: endMin, phase, passes, km, spot };
}
