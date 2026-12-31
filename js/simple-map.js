// 간이 지도: 신호가 없거나 카카오 지도가 안 될 때, 저장된 등산로와 지점만 직접 그린다(배경 그림 없음).
// map.js의 createMap과 같은 모양의 함수를 돌려준다. 축척 단계(level)도 카카오와 같다.
import { trailColor, PICKED } from './layers.js';

const M = 111320, MIN = 1, MAX = 13;
const kx = lat => M * Math.cos(lat * Math.PI / 180);
const clampLevel = l => Math.max(MIN, Math.min(MAX, l));

// 화면 상태 v = { lat, lon, level, w, h } (가운데 좌표, 단계, 화면 크기 px)
export const mpp = level => 0.25 * 2 ** (level - 1);
export function toScreen(v, lat, lon) {
  const s = mpp(v.level);
  return [v.w / 2 + (lon - v.lon) * kx(v.lat) / s, v.h / 2 - (lat - v.lat) * M / s];
}
export function toLatLon(v, x, y) {
  const s = mpp(v.level);
  return { lat: v.lat - (y - v.h / 2) * s / M, lon: v.lon + (x - v.w / 2) * s / kx(v.lat) };
}
export function viewBounds(v) {
  const a = toLatLon(v, 0, v.h), b = toLatLon(v, v.w, 0);
  return { south: a.lat, west: a.lon, north: b.lat, east: b.lon };
}
// (x, y) 아래의 땅이 그 자리에 있도록 단계를 바꾼다.
export function zoomAt(v, x, y, level) {
  const at = toLatLon(v, x, y), n = { ...v, level: clampLevel(level) }, s = mpp(n.level);
  n.lat = at.lat + (y - v.h / 2) * s / M;
  n.lon = at.lon - (x - v.w / 2) * s / kx(n.lat);
  return n;
}
export function fitLevel(r, w, h) {
  const mh = (r.north - r.south) * M, mw = (r.east - r.west) * kx((r.north + r.south) / 2);
  let l = MIN;
  while (l < MAX && (mh / mpp(l) > h || mw / mpp(l) > w)) l++;
  return l;
}
export function pickPoint(v, points, x, y, tol = 18) {
  let best = null, bd = tol;
  for (const p of points) {
    const [a, b] = toScreen(v, p.lat, p.lon), d = Math.hypot(a - x, b - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
export function pickTrail(v, trails, x, y, tol = 14) {
  let best = null, bd = tol;
  for (const t of trails) {
    let p = null;
    for (const [lon, lat] of t.coords) {
      const q = toScreen(v, lat, lon);
      if (p) {
        const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy;
        const s = L2 ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / L2)) : 0;
        const d = Math.hypot(p[0] + s * dx - x, p[1] + s * dy - y);
        if (d < bd) { bd = d; best = t; }
      }
      p = q;
    }
  }
  return best;
}

// 이름표 오른쪽의 ×를 눌렀는지. 손가락으로 누르기 쉽게 보이는 것보다 넓게 받는다.
export function pickDrop(v, pins, x, y) {
  return [...pins].reverse().find(p => {
    if (!p.drop) return false;
    const [a, b] = toScreen(v, p.lat, p.lon), right = a + p.w / 2;
    return x > right - 28 && x < right + 14 && y > b - 44 && y < b - 6;
  }) ?? null;
}

const trailStyle = t => ({
  color: trailColor(t),
  width: t.detail ? 4 : 3, dash: t.detail ? [] : [7, 5],
});

export function createSimpleMap(el, { center, level }) {
  const cv = document.createElement('canvas');
  cv.className = 'simple-map';
  el.appendChild(cv);
  const g = cv.getContext('2d');
  let v = { lat: center.lat, lon: center.lon, level, w: 1, h: 1 };
  let trails = [], points = [], rects = [], pins = [], picked = [], foot = null, live = [], me = null, onTrail = null, onPoint = null, onMap = null, onIdleCb = null;
  let frame = 0, idle = 0, dpr = 0;

  const draw = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const moved = () => { draw(); clearTimeout(idle); idle = setTimeout(() => onIdleCb?.(), 250); };

  function resize() {
    const r = el.getBoundingClientRect();
    dpr = globalThis.devicePixelRatio || 1;
    v = { ...v, w: r.width, h: r.height };
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    moved();
  }

  function label(text, x, y, color, taken) {
    g.font = '700 13px sans-serif';
    const w = g.measureText(text).width, b = [x - w / 2 - 2, y - 8, x + w / 2 + 2, y + 8];
    if (taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) return;
    taken.push(b);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y);
  }

  function dot(x, y, r, fill, stroke) {
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill();
    g.lineWidth = 2; g.strokeStyle = stroke; g.stroke();
  }

  function symbol(p, x, y) {
    if (p.kind === 'open') { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = 'rgba(214,160,40,.35)'; g.fillRect(-4, -4, 8, 8); g.lineWidth = 2; g.strokeStyle = '#8a5a00'; g.strokeRect(-4, -4, 8, 8); g.restore(); return; }
    if (p.kind === 'cable') { g.fillStyle = '#fff'; g.fillRect(x - 4, y - 4, 8, 8); g.lineWidth = 2.5; g.strokeStyle = '#14213a'; g.strokeRect(x - 4, y - 4, 8, 8); return; }
    if (p.kind === 'sign') return dot(x, y, 5.5, p.num_mismatch ? '#956200' : '#1f62c9', p.callable === false ? '#bb2d22' : '#fff');
    const [text, color] = { peak: ['▲', '#7a3e00'], heli: ['H', '#22874f'], entrance: ['◆', '#0f2747'], landmark: ['★', '#956200'] }[p.kind] ?? ['·', '#14213a'];
    g.font = '700 15px sans-serif'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y);
  }

  function scaleBar() {
    const s = mpp(v.level), m = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find(n => n / s >= 50) ?? 200000;
    g.strokeStyle = '#14213a'; g.lineWidth = 2; g.beginPath();
    g.moveTo(12, 14); g.lineTo(12, 20); g.lineTo(12 + m / s, 20); g.lineTo(12 + m / s, 14); g.stroke();
    g.font = '12px sans-serif'; g.fillStyle = '#14213a'; g.textAlign = 'left';
    g.fillText(m >= 1000 ? `${m / 1000}km` : `${m}m`, 18 + m / s, 17); g.textAlign = 'center';
  }

  function paint() {
    frame = 0;
    if (dpr !== (globalThis.devicePixelRatio || 1)) resize();   // 화면 배율이 바뀐 경우
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#eef2ea'; g.fillRect(0, 0, v.w, v.h);
    g.lineJoin = g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const line = (t, st) => {
      g.beginPath();
      t.coords.forEach(([lon, lat], i) => { const [x, y] = toScreen(v, lat, lon); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.strokeStyle = st.color; g.lineWidth = st.width; g.setLineDash(st.dash); g.stroke();
    };
    for (const t of trails) line(t, trailStyle(t));
    for (const t of picked) line(t, { color: '#fff', width: 11, dash: [] });
    for (const t of picked) line(t, { color: PICKED, width: 6, dash: [] });
    g.setLineDash([]);
    for (const r of rects) {
      const [x0, y0] = toScreen(v, r.north, r.west), [x1, y1] = toScreen(v, r.south, r.east);
      g.fillStyle = 'rgba(187,45,34,.12)'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeStyle = '#bb2d22'; g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    if (foot) {
      const [x0, y0] = toScreen(v, ...foot.from), [x1, y1] = toScreen(v, ...foot.to);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.setLineDash([6, 4]); g.strokeStyle = '#14213a'; g.lineWidth = 3; g.stroke(); g.setLineDash([]);
      dot(x1, y1, 5, '#fff', PICKED);
    }
    const seen = [];
    for (const p of points) {
      const [x, y] = toScreen(v, p.lat, p.lon);
      if (x > -20 && y > -20 && x < v.w + 20 && y < v.h + 20) { symbol(p, x, y); seen.push([p, x, y]); }
    }
    // 배경 지도가 없으니 이름을 함께 적는다. 봉우리 먼저, 크게 보면 표지판 번호도.
    const taken = [];
    for (const [p, x, y] of seen) if (p.kind === 'peak' && p.name) label(p.name, x, y - 16, '#7a3e00', taken);
    if (v.level <= 4) for (const [p, x, y] of seen) if (p.kind === 'sign' && p.no) label(p.no, x, y + 15, '#1f62c9', taken);
    for (const p of live) if (p.person && p.ring) {
      const [x, y] = toScreen(v, p.lat, p.lon);
      g.beginPath(); g.arc(x, y, p.ring / mpp(v.level), 0, 7); g.fillStyle = 'rgba(187,45,34,.1)'; g.fill();
      g.setLineDash([7, 5]); g.strokeStyle = '#bb2d22'; g.lineWidth = 2; g.stroke(); g.setLineDash([]);
    }
    for (const p of [...pins, ...live]) {
      const [x, y] = toScreen(v, p.lat, p.lon);
      g.font = '700 13px sans-serif';
      const text = p.drop ? `${p.label}  ×` : p.label, w = p.w = g.measureText(text).width + 16;
      const c = p.old ? '#6a7489' : p.guess ? PICKED : p.person === false ? '#1f62c9' : '#bb2d22';   // 추정 자리는 길과 같은 분홍색
      dot(x, y, 5, c, '#fff');
      g.fillStyle = c; g.beginPath(); g.rect(x - w / 2, y - 32, w, 22); g.fill();
      g.fillStyle = '#fff'; g.fillText(text, x, y - 21);
    }
    if (me) {
      const [x, y] = toScreen(v, me.lat, me.lon);
      g.beginPath(); g.arc(x, y, 16, 0, 7); g.fillStyle = 'rgba(31,98,201,.25)'; g.fill();
      dot(x, y, 8, '#1f62c9', '#fff');
    }
    scaleBar();
  }

  // 손가락 하나: 끌기·누르기, 둘: 벌려 확대
  const fingers = new Map();
  let travel = 0, multi = false;
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => {
    if (!fingers.size) { travel = 0; multi = false; }
    cv.setPointerCapture?.(e.pointerId); fingers.set(e.pointerId, at(e));
    if (fingers.size > 1) multi = true;
  });
  cv.addEventListener('pointermove', e => {
    const a = fingers.get(e.pointerId);
    if (!a) return;
    const b = at(e), other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    travel += Math.hypot(b[0] - a[0], b[1] - a[1]);
    fingers.set(e.pointerId, b);
    if (other) {
      const d0 = Math.hypot(a[0] - other[0], a[1] - other[1]), d1 = Math.hypot(b[0] - other[0], b[1] - other[1]);
      if (d0 > 0 && d1 > 0) v = zoomAt(v, (b[0] + other[0]) / 2, (b[1] + other[1]) / 2, v.level - Math.log2(d1 / d0));
      const c = toLatLon(v, v.w / 2 - (b[0] - a[0]) / 2, v.h / 2 - (b[1] - a[1]) / 2);
      v = { ...v, ...c };
    } else if (travel > 8) {
      v = { ...v, ...toLatLon(v, v.w / 2 - (b[0] - a[0]), v.h / 2 - (b[1] - a[1])) };
    }
    moved();
  });
  const lift = e => {
    if (!fingers.delete(e.pointerId) || e.type !== 'pointerup' || multi || travel > 8) return;
    const [x, y] = at(e), gone = pickDrop(v, pins, x, y), p = pickPoint(v, points, x, y);
    if (gone) return gone.drop();
    if (p) return onPoint?.(p);
    const t = pickTrail(v, trails, x, y), c = toLatLon(v, x, y);
    if (t) return onTrail?.(t, c.lat, c.lon);
    onMap?.(c.lat, c.lon);
  };
  cv.addEventListener('pointerup', lift);
  cv.addEventListener('pointercancel', lift);
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    v = zoomAt(v, ...at(e), v.level + (e.deltaY > 0 ? 0.5 : -0.5)); moved();
  }, { passive: false });
  new ResizeObserver(resize).observe(el);
  resize();

  return {
    simple: true,
    center: () => ({ lat: v.lat, lon: v.lon }),
    level: () => Math.round(v.level),
    bounds: () => viewBounds(v),
    onIdle(cb) { onIdleCb = cb; },
    resize() {},
    onClick(cb) { onMap = cb; },
    panTo(lat, lon, lvl, { left = 0, bottom = 0 } = {}) {
      v = { ...v, lat, lon, level: clampLevel(lvl ?? v.level) };
      v = { ...v, ...toLatLon(v, (v.w - left) / 2, (v.h + bottom) / 2) };
      moved();
    },
    setTrails(list, cb) { trails = list; onTrail = cb; draw(); },
    pickTrails(list) { picked = list; foot = null; draw(); },
    link(from, to) { foot = { from, to }; draw(); },
    at: (x, y) => toLatLon(v, x, y),
    setPoints(list, cb) { points = list; onPoint = cb; draw(); },
    showRects(list, pad = {}) {
      rects = list;
      if (list.length) this.fit(list.flatMap(a => [[a.south, a.west], [a.north, a.east]]), pad); else moved();
    },
    fit(points, pad = {}) {
      const lats = points.map(p => p[0]), lons = points.map(p => p[1]);
      const r = { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) };
      const left = pad.left ?? 0, bottom = pad.bottom ?? 0;
      v = { ...v, lat: (r.south + r.north) / 2, lon: (r.west + r.east) / 2, level: fitLevel(r, v.w - left - 160, v.h - bottom - 60) };
      v = { ...v, ...toLatLon(v, v.w / 2 - left / 2, v.h / 2 + bottom / 2) };
      moved();
    },
    pin(lat, lon, text, guess = false, drop = null) { pins.push({ lat, lon, label: text, guess, drop, w: 0 }); draw(); },
    clearPins() { pins = []; rects = []; draw(); },
    setLive(list) { live = list; draw(); },
    setMe(lat, lon) { me = { lat, lon }; draw(); },
    clearMe() { me = null; draw(); },
    setSatellite() {}, setVworld() {},            // 인터넷이 있어야 하는 기능
    regionName: async () => '', address: async () => '', geocode: async () => null, parking: async () => [], places: async () => [], regions: async () => [],
  };
}
