// 통합 검색: 국가지점번호(전체·일부), 좌표, 지명(잘못 들은 발음 포함).
import { parseNppn, candidateAreas, decode } from './nppn.js';
import { similarity } from './korean.js';

const MIN_SCORE = 0.6, MAX_RESULTS = 20;
const inLat = v => v >= 33 && v <= 39, inLon = v => v >= 124 && v <= 132;

export function classify(text) {
  const s = String(text ?? '').trim();
  const p = parseNppn(s);
  if (p) return { type: p.x.includes('?') || p.y.includes('?') ? 'nppn_partial' : 'nppn', parsed: p };
  const nums = s.match(/-?\d+(?:\.\d+)?/g);
  if (nums && nums.length === 2 && /^[\s\d.,\-NSEWnsew°]*$/.test(s)) {
    const [a, b] = nums.map(Number);
    if (inLat(a) && inLon(b)) return { type: 'coord', lat: a, lon: b };
    if (inLon(a) && inLat(b)) return { type: 'coord', lat: b, lon: a };
  }
  return { type: 'name', text: s };
}

function km(lat1, lon1, lat2, lon2) {
  const k = Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
  return Math.hypot(lat1 - lat2, (lon1 - lon2) * k) * 111.32;
}

export function searchNames(index, text, scope) {
  const q = String(text ?? '').trim();
  if (!q) return [];
  const bare = q.replace(/\s/g, '');
  const out = [];
  for (const entry of index) {
    let dist = 0;
    if (scope) {
      dist = km(scope.lat, scope.lon, entry[2], entry[3]);
      if (dist > scope.radiusKm) continue;
    }
    const score = similarity(q, entry[0]);
    if (score >= MIN_SCORE) out.push({ entry, score, dist, exact: entry[0].replace(/\s/g, '') === bare ? 0 : 1 });
  }
  out.sort((a, b) => b.score - a.score || a.exact - b.exact || a.dist - b.dist);
  return out.slice(0, MAX_RESULTS).map(({ entry, score }) => ({ entry, score }));
}

// 번호가 잘못 적힌 표지판은 그 번호로도 색인에 들어 있다. 같은 표지판의 다른 줄(위치번호)을 돌려준다.
function signsWithCode(index, code) {
  const ids = new Set(index.filter(e => e[1] === 'sign' && e[0].replace(/\s/g, '') === code && e[6]?.id)
    .map(e => e[6].id));
  const out = [], seen = new Set();
  for (const e of index) {
    const id = e[6]?.id;
    if (e[1] === 'sign' && ids.has(id) && !seen.has(id) && e[0].replace(/\s/g, '') !== code) {
      seen.add(id);
      out.push({ entry: e, score: 1 });
    }
  }
  return out;
}

export function search(index, text, scope) {
  const c = classify(text);
  if (c.type === 'nppn') {
    const code = c.parsed.letters + c.parsed.x + c.parsed.y;
    return { type: 'nppn', code, point: decode(code), results: signsWithCode(index, code) };
  }
  if (c.type === 'nppn_partial') return { type: 'nppn_partial', areas: candidateAreas(c.parsed) };
  if (c.type === 'coord') return { type: 'coord', point: { lat: c.lat, lon: c.lon } };
  const r = searchScoped(index, c.text, scope);
  return { type: 'name', results: r.results, wide: r.wide };
}

// 지금 보는 곳 안에서 먼저 찾는다. 그 안에 이름이 정확히 같은 것이 없는데 전국에는 있으면 전국 결과를 쓴다.
export function searchScoped(index, text, scope) {
  if (!scope) return { results: searchNames(index, text), wide: false };
  const near = searchNames(index, text, scope);
  if (near.length && near[0].score >= 1) return { results: near, wide: false };
  const all = searchNames(index, text);
  if (!near.length || (all.length && all[0].score > near[0].score)) return { results: all, wide: true };
  return { results: near, wide: false };
}
