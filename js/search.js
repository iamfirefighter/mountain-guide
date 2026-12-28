// 통합 검색: 국가지점번호(전체·일부), 좌표, 지명(잘못 들은 발음 포함).
import { parseNppn, candidateAreas, decode } from './nppn.js';
import { similarity } from './korean.js';
import { parseCoord } from './coord.js';
import { OUT } from './est-find.js';

const MIN_SCORE = 0.6, MAX_RESULTS = 20, MAX_SAME = 60, TWIN_KM = 0.3, PLACE_KM = 0.7, MTN_KM = 12, AREA_KM = 2;
const MTN = /관광,명소 > (산봉우리|산|바위|고개|계곡|폭포|동굴)(?:$| )|절,사찰/;
const spotLike = e => e[1] === 'peak' || e[1] === 'landmark';
const bareOf = s => s.replace(/\s/g, '');
const lastWord = s => s.trim().split(/\s+/).at(-1);

export function classify(text) {
  const s = String(text ?? '').trim();
  const p = parseNppn(s);
  if (p) return { type: p.x.includes('?') || p.y.includes('?') ? 'nppn_partial' : 'nppn', parsed: p };
  const at = parseCoord(s);
  if (at) return { type: 'coord', ...at };
  return { type: 'name', text: s };
}

function km(lat1, lon1, lat2, lon2) {
  const k = Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
  return Math.hypot(lat1 - lat2, (lon1 - lon2) * k) * 111.32;
}

// scope: 거리를 잴 자리. radiusKm이 있으면 그 안에서만 찾는다.
export function searchNames(index, text, scope) {
  const q = String(text ?? '').trim();
  if (!q) return [];
  const bare = bareOf(q);
  const out = [];
  for (const entry of index) {
    let dist = 0;
    if (scope) {
      dist = km(scope.lat, scope.lon, entry[2], entry[3]);
      if (scope.radiusKm && dist > scope.radiusKm) continue;
    }
    const same = bareOf(entry[0]) === bare || entry[1] === 'peak' && lastWord(entry[0]) === bare;   // "대둔산 장군봉"도 장군봉이다
    const score = same ? 1 : similarity(q, entry[0]);
    if (score >= MIN_SCORE) out.push({ entry, score, dist, exact: same ? 0 : 1 });
  }
  out.sort((a, b) => b.score - a.score || a.exact - b.exact || a.dist - b.dist);
  // 같은 봉우리가 자료마다 들어 있으면 한 번만 보여 준다.
  const list = [];
  for (const r of out) {
    if (list.length >= (r.exact ? MAX_RESULTS : MAX_SAME)) break;
    const e = r.entry;
    if (spotLike(e) && list.some(({ entry: x }) => spotLike(x) && lastWord(x[0]) === lastWord(e[0]) && km(x[2], x[3], e[2], e[3]) < TWIN_KM)) continue;
    list.push({ entry: e, score: r.score, ...(scope ? { km: r.dist } : {}) });
  }
  return list;
}

// 카카오에서 찾은 곳 가운데 산과 관련된 것과 절, 그리고 찾는 말(text)과 이름이 똑같은 곳을 더한다. 우리 자료에 이미 있는 곳은 빼고, 저장하지 않는다.
// places: [{name, kind(카카오 분류), lat, lon, addr}]
export function withPlaces(index, places, text = '') {
  const more = [];
  for (const p of places) {
    if (!MTN.test(p.kind) && (bareOf(p.name) !== bareOf(text) || OUT.test(p.kind))) continue;
    const name = lastWord(p.name), had = e => e[2] && (e[1] === 'peak' || e[1] === 'landmark') && lastWord(e[0]) === name && km(e[2], e[3], p.lat, p.lon) < PLACE_KM;
    if (!index.some(had) && !more.some(had)) more.push([p.name, /산봉우리|> 산$/.test(p.kind) ? 'peak' : 'landmark', p.lat, p.lon, '', 'kakao', { addr: p.addr, ...(MTN.test(p.kind) ? {} : { kind: kindWord(p) }) }]);
  }
  return [...index, ...more];
}

// 목록에 적을 종류. 맨 끝 분류가 가게 이름이면(CU 금산점) 그 앞 분류를 쓴다.
function kindWord(p) {
  const parts = String(p.kind ?? '').split(' > ').filter(Boolean), last = parts.at(-1) ?? '';
  if (/지하철/.test(p.kind)) return '지하철역';
  return ((bareOf(p.name).startsWith(bareOf(last)) && parts.at(-2)) || last || '장소').replace(/,/g, '·');
}

// 카카오가 찾은 나머지도 모두 붙인다. 이름이 같은 곳 → 같은 이름의 곳과 역 → 찾는 말이 든 곳 → 20km 안의 발음이 비슷한 우리 자료 → 나머지 → 먼 비슷한 이름, 저마다 가까운 순.
// from: 거리를 잴 자리. 없으면 카카오가 준 순서대로 두고 거리는 적지 않는다.
export function withRest(results, places, text, from) {
  const bare = bareOf(text), words = String(text).trim().split(/\s+/), tiers = [[], [], []], seen = [];
  const had = (p, name) => results.some(({ entry: e }) => e[2] && (bareOf(e[0]) === name && km(e[2], e[3], p.lat, p.lon) < 0.05
    || MTN.test(p.kind) && spotLike(e) && lastWord(e[0]) === lastWord(p.name) && km(e[2], e[3], p.lat, p.lon) < PLACE_KM));
  for (const p of places) {
    const name = bareOf(p.name);
    if (seen.some(s => s.name === name && km(s.lat, s.lon, p.lat, p.lon) < 0.05) || had(p, name)) continue;
    seen.push({ name, lat: p.lat, lon: p.lon });
    const station = /지하철|기차역/.test(p.kind) && bareOf(p.name.split(' ').slice(0, -1).join('')) === bare;
    const tier = name === bare || station ? 0 : words.every(w => p.name.includes(w) || p.kind.includes(w)) || name.includes(bare) ? 1 : 2;
    const type = MTN.test(p.kind) ? (/산봉우리|> 산$/.test(p.kind) ? 'peak' : 'landmark') : 'place';
    tiers[tier].push({ entry: [p.name, type, p.lat, p.lon, '', 'kakao', { addr: p.addr, ...(type === 'place' ? { kind: kindWord(p) } : {}) }], score: 0, ...(from ? { km: km(from.lat, from.lon, p.lat, p.lon) } : {}) });
  }
  if (from) for (const t of tiers) t.sort((a, b) => a.km - b.km);
  const like = results.filter(r => r.score < 1), near = r => !(r.km > 20);
  return [...results.filter(r => r.score >= 1), ...tiers[0], ...tiers[1], ...like.filter(near), ...tiers[2], ...like.filter(r => !near(r))];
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

// 표지판 번호를 같은 꼴로: '지리(전남)01-05', '지리산 1-5', '지리0105' → '지리 1-5'. 번호 꼴이 아니면 ''.
function signNo(s) {
  const m = /^([가-힣]+?)산?(?:(\d{1,2})-(\d{1,2})|(\d{2})(\d{2}))$/.exec(bareOf(String(s ?? '')).replace(/\([^)]*\)/g, ''));
  return m ? `${m[1]} ${Number(m[2] ?? m[4])}-${Number(m[3] ?? m[5])}` : '';
}

export function search(index, text, scope) {
  const c = classify(text);
  if (c.type === 'nppn') {
    const code = c.parsed.letters + c.parsed.x + c.parsed.y;
    return { type: 'nppn', code, point: decode(code), results: signsWithCode(index, code) };
  }
  if (c.type === 'nppn_partial') return { type: 'nppn_partial', areas: candidateAreas(c.parsed) };
  if (c.type === 'coord') return { type: 'coord', point: { lat: c.lat, lon: c.lon } };
  // 표지판 번호는 그 번호만 보여 준다. 자료에 없으면 비슷한 번호를 내면서 없다고 알린다(missing).
  const no = signNo(c.text), signs = no ? index.filter(e => e[1] === 'sign').map(entry => ({ entry, no: signNo(entry[0]) })) : [];
  const hits = signs.filter(s => s.no === no);
  if (hits.length) {
    const results = hits.map(({ entry }) => ({ entry, score: 1, ...(scope ? { km: km(scope.lat, scope.lon, entry[2], entry[3]) } : {}) }));
    return { type: 'name', results: results.sort((a, b) => (a.km ?? 0) - (b.km ?? 0)), wide: false, sign: true };
  }
  const missing = signs.some(s => s.no && s.no.split(' ')[0] === no.split(' ')[0]);
  const m = inMountain(index, c.text, scope);
  if (m) return { type: 'name', results: m.results, wide: false, mountain: m.mountain, ...(missing ? { missing } : {}) };
  const r = searchScoped(index, c.text, scope);
  return { type: 'name', results: r.results, wide: r.wide, ...(missing ? { missing } : {}) };
}

// "설악산 울산바위"처럼 산 이름을 앞에 붙이면 그 산 안에서 찾는다. 산 이름이 아니면 null.
// 산의 자리: 그 이름의 봉우리(12km 안), 그 산 이름이 적힌 자료(2km 안). 산 안에서는 이름이 조금 달라도 찾는다(속리산 천황봉).
export function inMountain(index, text, scope) {
  const parts = String(text ?? '').trim().split(/\s+/);
  if (parts.length < 2) return null;
  const mountain = bareOf(parts.slice(0, -1).join('')), name = parts.at(-1);
  const peaks = index.filter(e => e[2] && e[1] === 'peak' && bareOf(e[0]) === mountain);
  const area = index.filter(e => e[2] && String(e[4] ?? '').split('_')[0].replace(/국립공원|도립공원|군립공원/, '') === mountain);
  if (!peaks.length && !area.length) return null;
  const inside = e => e[2] && (peaks.some(p => km(p[2], p[3], e[2], e[3]) < MTN_KM) || area.some(p => km(p[2], p[3], e[2], e[3]) < AREA_KM));
  const results = searchNames(index.filter(e => bareOf(e[0]) !== mountain && inside(e)), name, scope && { lat: scope.lat, lon: scope.lon });
  return results.length ? { results, mountain: parts.slice(0, -1).join(' ') } : null;
}

// 지금 보는 곳 안에서 먼저 찾는다. 그 안에 이름이 정확히 같은 것이 없는데 전국에는 있으면 전국 결과를 쓴다.
// 전국 결과도 지금 보는 곳에서 가까운 순이다.
export function searchScoped(index, text, scope) {
  if (!scope?.radiusKm) return { results: searchNames(index, text, scope), wide: false };
  const near = searchNames(index, text, scope);
  const all = searchNames(index, text, { ...scope, radiusKm: undefined });
  if (near.length && near[0].score >= 1) return { results: [...all.filter(a => a.score >= 1), ...near.filter(n => n.score < 1)], wide: false };
  if (!near.length || (all.length && all[0].score > near[0].score)) return { results: all, wide: true };
  return { results: near, wide: false };
}
