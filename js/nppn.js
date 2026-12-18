// 국가지점번호: 위경도 ↔ 번호, 일부만 아는 번호의 후보 영역. build/geo.py와 같은 식.
const A = 6378137.0, F = 1 / 298.257222101, E2 = F * (2 - F), EP2 = E2 / (1 - E2);
const LON0 = 127.5, LAT0 = 38.0, K0 = 0.9996, FE = 1000000, FN = 2000000;
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
export const LETTERS = '가나다라마바사아';

function meridian(p) {
  const e4 = E2 * E2, e6 = e4 * E2;
  return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * p
    - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * p)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * p)
    - (35 * e6 / 3072) * Math.sin(6 * p));
}

export function toUtmk(lat, lon) {
  const p = rad(lat), n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = Math.tan(p) ** 2, c = EP2 * Math.cos(p) ** 2, a = rad(lon - LON0) * Math.cos(p);
  const x = FE + K0 * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5 / 120);
  const y = FN + K0 * (meridian(p) - meridian(rad(LAT0)) + n * Math.tan(p) * (a * a / 2
    + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6 / 720));
  return { x, y };
}

export function fromUtmk(x, y) {
  const m = meridian(rad(LAT0)) + (y - FN) / K0;
  const mu = m / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const c = EP2 * Math.cos(p) ** 2, t = Math.tan(p) ** 2;
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2), r = A * (1 - E2) / (1 - E2 * Math.sin(p) ** 2) ** 1.5;
  const d = (x - FE) / (n * K0);
  const lat = p - (n * Math.tan(p) / r) * (d * d / 2 - (5 + 3 * t + 10 * c - 4 * c * c - 9 * EP2) * d ** 4 / 24
    + (61 + 90 * t + 298 * c + 45 * t * t - 252 * EP2 - 3 * c * c) * d ** 6 / 720);
  const lon = (d - (1 + 2 * t + c) * d ** 3 / 6 + (5 - 2 * c + 28 * t - 3 * c * c + 8 * EP2 + 24 * t * t) * d ** 5 / 120) / Math.cos(p);
  return { lat: deg(lat), lon: LON0 + deg(lon) };
}

const pad4 = v => String(v).padStart(4, '0');

export function encode(lat, lon) {
  const { x, y } = toUtmk(lat, lon);
  const i = Math.floor((x - 700000) / 100000), j = Math.floor((y - 1300000) / 100000);
  if (i < 0 || i > 6 || j < 0 || j > 7) return null;
  return LETTERS[i] + LETTERS[j] + pad4(Math.floor((x % 100000) / 10)) + pad4(Math.floor((y % 100000) / 10));
}

export function parseNppn(text) {
  const s = String(text ?? '').replace(/[\s\-]/g, '').replace(/[*_]/g, '?');
  const m = /^([가-힣])([가-힣])([\d?]{4})([\d?]{4})$/.exec(s);
  if (!m || !LETTERS.includes(m[1]) || !LETTERS.includes(m[2])) return null;
  return { letters: m[1] + m[2], x: m[3], y: m[4] };
}

export function decode(code) {
  const p = parseNppn(code);
  if (!p || p.x.includes('?') || p.y.includes('?')) return null;
  const [bx, by] = base(p.letters);
  return fromUtmk(bx + Number(p.x) * 10 + 5, by + Number(p.y) * 10 + 5);
}

function base(letters) {
  return [700000 + LETTERS.indexOf(letters[0]) * 100000, 1300000 + LETTERS.indexOf(letters[1]) * 100000];
}

// "1?3?" 같은 틀에 맞는 0..9999 값들을 연속 구간 [시작, 끝]으로 묶는다.
function ranges(pattern) {
  const re = new RegExp('^' + pattern.replace(/\?/g, '\\d') + '$');
  const out = [];
  for (let v = 0; v < 10000; v++) {
    if (!re.test(pad4(v))) continue;
    const last = out[out.length - 1];
    if (last && last[1] === v - 1) last[1] = v; else out.push([v, v]);
  }
  return out;
}

function rectOf(bx, by, xr, yr) {
  const corners = [[xr[0], yr[0]], [xr[0], yr[1] + 1], [xr[1] + 1, yr[0]], [xr[1] + 1, yr[1] + 1]]
    .map(([u, v]) => fromUtmk(bx + u * 10, by + v * 10));
  return {
    south: Math.min(...corners.map(c => c.lat)), north: Math.max(...corners.map(c => c.lat)),
    west: Math.min(...corners.map(c => c.lon)), east: Math.max(...corners.map(c => c.lon)),
  };
}

export function candidateAreas(parsed, maxRects = 200) {
  if (!parsed) return [];
  const [bx, by] = base(parsed.letters);
  const xs = ranges(parsed.x), ys = ranges(parsed.y);
  if (xs.length * ys.length > maxRects) {
    return { tooMany: true, bbox: rectOf(bx, by, [xs[0][0], xs[xs.length - 1][1]], [ys[0][0], ys[ys.length - 1][1]]) };
  }
  const rects = [];
  for (const xr of xs) for (const yr of ys) rects.push(rectOf(bx, by, xr, yr));
  return rects;
}
