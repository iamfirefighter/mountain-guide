// 등산로 조각을 이어 걷는 길을 찾는다. 산림청 자료의 시간은 경사를 넣지 않은 계산값이라 쓰지 않고,
// 높이 자료(h)로 잰다: 평지 1km 15분, 오르막 100m마다 10분, 내리막 100m마다 3분. 높이를 모르면 1km 25분으로 어림한다.
const JOIN_M = 30, CELL = 60, START_MAX = 1500, END_MAX = 300, NEAR_EXTRA = 150, GUESS = 25, OFF_PACE = 25;
const AVOID = 3;   // 비법정·출입금지 길과 길 없는 곳은 다른 길이 있으면 피한다(고를 때만 쓰고 시간에는 넣지 않는다)
const minutes = (m, rise, guess) => guess ? m / 1000 * GUESS : m / 1000 * 15 + (rise > 0 ? rise / 10 : -rise * 0.03);

export function network(trails) {
  const net = { xs: [], ys: [], adj: [], segs: [], cells: new Map(), k: 0, lat0: 0, lon0: 0 };
  if (!trails.length) return net;
  [net.lon0, net.lat0] = trails[0].coords[0];
  net.k = Math.cos(net.lat0 * Math.PI / 180) * 111320;
  const { xs, ys, adj, segs, cells } = net, same = new Map();
  const node = (x, y) => {
    const key = `${Math.round(x)},${Math.round(y)}`;
    let n = same.get(key);
    if (n === undefined) { n = xs.length; xs.push(x); ys.push(y); adj.push([]); same.set(key, n); }
    return n;
  };
  const ends = [];
  trails.forEach((t, ti) => {
    const h = t.h?.length === t.coords.length ? t.h : null;
    let prev = -1;
    t.coords.forEach(([lon, lat], i) => {
      const n = node((lon - net.lon0) * net.k, (lat - net.lat0) * 111320);
      if (prev >= 0 && n !== prev) segs.push({ a: prev, b: n, ti, id: t.id, rise: h ? h[i] - h[i - 1] : 0, guess: !h, off: !!t.off, farm: !!t.farm, cut: [] });
      if (i === 0 || i === t.coords.length - 1) ends.push([n, ti]);
      prev = n;
    });
  });
  segs.forEach((s, si) => eachCell(net, s, c => { const l = cells.get(c); if (l) l.push(si); else cells.set(c, [si]); }));
  // 끝이 다른 길 가까이에 닿으면 잇는다.
  const links = [];
  for (const [n, ti] of ends) {
    const best = new Map();
    for (const si of around(net, xs[n], ys[n], JOIN_M)) {
      const s = segs[si];
      if (s.ti === ti) continue;
      const f = foot(net, s, xs[n], ys[n]);
      if (f.d <= JOIN_M && !(best.get(s.ti)?.d <= f.d)) best.set(s.ti, { ...f, s });
    }
    for (const b of best.values()) links.push([n, cutAt(net, b.s, b.s1, node), b.d]);
  }
  // 서로 가로지르는 곳도 갈림길이다.
  for (const list of cells.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const s = segs[list[i]], t = segs[list[j]];
    if (s.ti === t.ti || s.a === t.a || s.a === t.b || s.b === t.a || s.b === t.b) continue;
    const h = hit(net, s, t);
    if (h) links.push([cutAt(net, s, h[0], node), cutAt(net, t, h[1], node), 0]);
  }
  const join = (a, b, m, rise, guess, id, off, farm) => {
    if (a === b) return;
    adj[a].push(edge({ to: b, m, rise, guess, id, off, farm }));
    adj[b].push(edge({ to: a, m, rise: -rise, guess, id, off, farm }));
  };
  for (const s of segs) {
    const pts = [[0, s.a], ...s.cut.sort((a, b) => a[0] - b[0]), [1, s.b]];
    for (let i = 1; i < pts.length; i++) join(pts[i - 1][1], pts[i][1], dist(net, pts[i - 1][1], pts[i][1]), s.rise * (pts[i][0] - pts[i - 1][0]), s.guess, s.id, s.off, s.farm);
  }
  for (const [a, b, d] of links) join(a, b, d, 0, false, null, false);
  return net;
}

const edge = e => { e.min = minutes(e.m, e.rise, e.guess); e.cost = e.min * (e.off ? AVOID : 1); e.in = minutes(e.m, -e.rise, e.guess) * (e.off ? AVOID : 1); return e; };
const dist = (net, a, b) => Math.hypot(net.xs[a] - net.xs[b], net.ys[a] - net.ys[b]);
function cutAt(net, s, u, node) {
  if (u <= 0.001) return s.a;
  if (u >= 0.999) return s.b;
  const n = node(net.xs[s.a] + u * (net.xs[s.b] - net.xs[s.a]), net.ys[s.a] + u * (net.ys[s.b] - net.ys[s.a]));
  if (n !== s.a && n !== s.b && !s.cut.some(c => c[1] === n)) s.cut.push([u, n]);
  return n;
}
function eachCell(net, s, f) {
  const x0 = net.xs[s.a], y0 = net.ys[s.a], x1 = net.xs[s.b], y1 = net.ys[s.b];
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (CELL / 2)) || 1, seen = new Set();
  for (let i = 0; i <= steps; i++) {
    const c = `${Math.floor((x0 + (x1 - x0) * i / steps) / CELL)},${Math.floor((y0 + (y1 - y0) * i / steps) / CELL)}`;
    if (!seen.has(c)) { seen.add(c); f(c); }
  }
}
function around(net, x, y, r) {
  const out = new Set(), n = Math.ceil(r / CELL) + 1, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const s of net.cells.get(`${cx + i},${cy + j}`) ?? []) out.add(s);
  return out;
}
function foot(net, s, x, y) {
  const ax = net.xs[s.a], ay = net.ys[s.a], dx = net.xs[s.b] - ax, dy = net.ys[s.b] - ay, L = dx * dx + dy * dy;
  const s1 = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
  return { s1, d: Math.hypot(ax + s1 * dx - x, ay + s1 * dy - y) };
}
function hit(net, s, t) {
  const { xs, ys } = net, ax = xs[s.a], ay = ys[s.a], bx = xs[s.b] - ax, by = ys[s.b] - ay;
  const cx = xs[t.a], cy = ys[t.a], dx = xs[t.b] - cx, dy = ys[t.b] - cy, det = bx * dy - by * dx;
  if (!det) return null;
  const u = ((cx - ax) * dy - (cy - ay) * dx) / det, v = ((cx - ax) * by - (cy - ay) * bx) / det;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}
// 한 점에서 걸어 들어갈 수 있는 길의 자리들
export function entries(net, p, max, sign) {
  const x = (p.lon - net.lon0) * net.k, y = (p.lat - net.lat0) * 111320, best = new Map();
  for (const i of around(net, x, y, max)) {
    const s = net.segs[i], f = foot(net, s, x, y);
    if (f.d <= max && !(best.get(s.ti)?.d <= f.d)) best.set(s.ti, { d: f.d, s, u: f.s1 });
  }
  // 가까운 길을 두고 먼 길로 산을 가로질러 건너뛰지 않게, 가장 가까운 길과 비슷한 거리의 길만 쓴다.
  const limit = Math.min(...[...best.values()].map(b => b.d)) + NEAR_EXTRA;
  return { x, y, list: [...best.values()].filter(b => b.d <= limit).flatMap(b => [[b.s.a, b.u, -b.u], [b.s.b, 1 - b.u, 1 - b.u]].map(([n, u, r]) => {
    const m = u * dist(net, b.s.a, b.s.b), rise = sign * r * b.s.rise;
    return edge({ n, at: [net.xs[b.s.a] + b.u * (net.xs[b.s.b] - net.xs[b.s.a]), net.ys[b.s.a] + b.u * (net.ys[b.s.b] - net.ys[b.s.a])], away: b.d, m, rise, guess: b.s.guess, id: b.s.id, off: b.s.off });
  })) };
}

// 들어간 자리들에서 온 길로 퍼져 나간다. by: 'cost'(길 고르기용 벌점 포함), 'min'(걷는 시간), 'in'(거꾸로 그 자리에서 걸어 들어오는 벌점 시간)
export function flood(net, list, by) {
  const N = net.xs.length, cost = new Float64Array(N).fill(Infinity), back = new Array(N), heap = [];
  const push = (c, n) => { let i = heap.length; heap.push([c, n]); while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
    return top;
  };
  for (const e of list) {
    const c = e.away / 1000 * OFF_PACE * (by === 'min' ? 1 : AVOID) + e[by];
    if (c < cost[e.n]) { cost[e.n] = c; back[e.n] = { from: -1, e }; push(c, e.n); }
  }
  while (heap.length) {
    const [c, n] = pop();
    if (c > cost[n]) continue;
    for (const e of net.adj[n]) if (c + e[by] < cost[e.to]) { cost[e.to] = c + e[by]; back[e.to] = { from: n, e }; push(cost[e.to], e.to); }
  }
  return { cost, back };
}

// from(주차장·내 위치)에서 to(상대)까지. 이어지지 않으면 갈 수 있는 데까지와 남은 직선거리를 준다.
export function walk(net, from, to) {
  if (!net.segs.length) return null;
  const A = entries(net, from, START_MAX, 1), B = entries(net, to, END_MAX, -1);
  if (!A.list.length) return null;
  const N = net.xs.length, { cost, back } = flood(net, A.list, 'cost');
  let end = -1, tail = null, least = Infinity;
  for (const e of B.list) {
    const c = cost[e.n] + e.cost + e.away / 1000 * OFF_PACE * AVOID;
    if (c < least) { least = c; end = e.n; tail = e; }
  }
  const reached = end >= 0;
  let leftM = 0;
  if (!reached) {   // 갈 수 있는 곳 가운데 상대에게 가장 가까운 자리
    leftM = Infinity;
    for (let n = 0; n < N; n++) if (cost[n] < Infinity) { const d = Math.hypot(net.xs[n] - B.x, net.ys[n] - B.y); if (d < leftM) { leftM = d; end = n; } }
  }
  const endM = tail?.away ?? 0;
  let min = (tail?.min ?? 0) + endM / 1000 * OFF_PACE, offM = tail?.off ? tail.m : 0, m = tail ? tail.m : 0, up = Math.max(0, tail?.rise ?? 0), guessed = !!tail?.guess && tail.m > 1, n = end, startM = 0;
  const ids = tail?.id && tail.m > 1 ? [tail.id] : [], path = [];
  const geo = (x, y) => [net.lon0 + x / net.k, net.lat0 + y / 111320], ll = i => geo(net.xs[i], net.ys[i]);
  if (tail) path.push(geo(...tail.at));
  while (n >= 0) {
    path.push(ll(n));
    const { from: p, e } = back[n];
    m += e.m; min += e.min; up += Math.max(0, e.rise);
    if (e.m > 1) { guessed ||= !!e.guess; if (e.off) offM += e.m; if (e.id && ids.at(-1) !== e.id) ids.push(e.id); }
    if (p < 0) { path.push(geo(...e.at)); startM = e.away; min += startM / 1000 * OFF_PACE; }
    n = p;
  }
  return { reached, m, up, min, guessed, off: offM > 50, startM, endM, leftM, ids: ids.reverse(), path: path.reverse() };
}
