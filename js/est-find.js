// 위치추정에서 이름이나 주소로 출발한 곳·가려던 곳·내려올 곳을 찾는다.
import { similarity } from './korean.js';
import { away } from './rescue.js';
import { nearestTrail } from './tiles.js';

const TWIN_M = 700, SAME_M = 300, WALK_M = 1000, PEAK_KM = 6, REGION_KM = 10, MOST = 12, MOST_FOUND = 40, LIKE = 0.6, AHEAD_M = 30000;
const bare = s => (s ?? '').replace(/\s/g, '');
export const OUT = /^(음식점|가정,생활|부동산|의료,건강|금융,보험|교육,학문|서비스,산업|여행 > 숙박)|숙박|카페|충전소|주유소|골프|기독교|천주교/;      // 산행 출발점이 될 수 없는 곳

// 찾은 곳 [{name, addr, lat, lon, area}]. area: 'peak' 산·봉우리, 'region' 면·리, 'spot' 번지까지 적은 주소. 있으면 눌렀을 때 둘레 입구를 보여 준다.
// regions: 주소로 찾은 자리 [{name, lat, lon}]. from: 거리를 잴 자리.
export function finds(text, index, places, regions, from) {
  const q = bare(text), far = r => from ? away(from.lat, from.lon, r.lat, r.lon).m : 0, out = [];
  const add = r => { if (!out.some(o => bare(o.name) === bare(r.name) && away(o.lat, o.lon, r.lat, r.lon).m < TWIN_M)) out.push(r); };
  regions.map(r => ({ name: r.name, addr: '', lat: r.lat, lon: r.lon, area: /\d/.test(text) ? 'spot' : 'region' })).sort((a, b) => far(a) - far(b)).slice(0, 5).forEach(add);
  // 이름이 들어간 곳을 가까운 순으로. 이름이 똑같은 곳은 30km까지는 앞세운다. 이름이 없는 곳(면 안의 다른 곳)은 그 뒤.
  const same = index.filter(e => e[2] && (e[1] === 'peak' || e[1] === 'landmark') && bare(e[0]) === q).map(e => ({ name: e[0], addr: '', lat: e[2], lon: e[3], area: 'peak' }));
  const found = places.filter(p => !OUT.test(p.kind)).map(p => ({ name: p.name, addr: p.addr, lat: p.lat, lon: p.lon, ...(/> (산|산봉우리)$/.test(p.kind) ? { area: 'peak' } : {}) }));
  const order = r => { const n = bare(r.name); return n === q ? far(r) - AHEAD_M : n.includes(q) ? far(r) : far(r) + 1e9; };
  [...same, ...found].map((r, i) => ({ r, i, o: order(r) })).sort((x, y) => x.o - y.o || x.i - y.i).forEach(x => add(x.r));
  // 이름이 비슷하기만 한 자료는 다른 것이 없을 때만 보인다.
  if (!out.length) index.filter(e => e[2] && (e[1] === 'peak' || e[1] === 'landmark')).map(e => ({ e, s: similarity(text.trim(), e[0]) })).filter(x => x.s >= LIKE)
    .map(({ e, s }) => ({ s, r: { name: e[0], addr: '', lat: e[2], lon: e[3], area: 'peak' } })).sort((a, b) => b.s - a.s || far(a.r) - far(b.r)).slice(0, 8).forEach(x => add(x.r));
  return out.slice(0, MOST_FOUND);
}

// 주소로 보이는 말인지: 읍·면·동·리나 시·군·구로 끝나거나, 동·리·로·길 뒤에 번지가 있다. '중리', '서면'처럼 한 글자 이름도 많다.
// 지리산·속리산 표지판 번호(지리 01-05)는 '리'로 보이지만 주소가 아니다.
export const isPlaceName = text => !/^(지리|속리)\s*(\(.*\))?\s*[\d-]*$/.test(text.trim())
  && /[가-힣\d](읍|면|동|리|가|로|길)\s*(산\s*)?\d|[가-힣](읍|면|동|리)$|[가-힣]{2,}(시|군|구)$/.test(text.trim());

// 고른 산이나 면 둘레의 주차장과 등산로 출발점, 가까운 순. lots: [[이름, 위도, 경도]]
export function gates(c, points, lots, trails) {
  const near = r => away(c.lat, c.lon, r.lat, r.lon), km = c.area === 'region' ? REGION_KM : PEAK_KM;
  const walk = r => (nearestTrail([{ trails }], r.lat, r.lon)?.distM ?? Infinity) < WALK_M;
  const all = [...lots.map(([name, lat, lon]) => ({ name, lat, lon })).filter(walk),
    ...points.filter(p => p.kind === 'entrance').map(p => ({ name: `${(p.mtn || '').split('_')[0]} ${/주차장/.test(p.name) ? '주차장' : '등산로 출발점'}`.trim(), lat: p.lat, lon: p.lon }))];
  const out = [];
  for (const r of all) if (near(r).m < km * 1000 && out.every(o => away(o.lat, o.lon, r.lat, r.lon).m > SAME_M)) out.push(r);
  const rows = out.sort((a, b) => near(a).m - near(b).m).slice(0, MOST).map(r => ({ ...r, addr: `${c.area === 'region' ? c.name.split(' ').at(-1) : c.name}에서 ${near(r).text}` }));
  return c.area === 'region' ? rows : [...rows, { name: c.name, addr: '바로 이 자리', lat: c.lat, lon: c.lon }];
}

// 가려던 곳: 출발한 곳에서 걸어갈 수 있는 봉우리 안에서 찾는다. like는 이름이 비슷하기만 한 것.
export function goals(peaks, text) {
  const q = bare(text);
  if (!q) return [];
  return peaks.map(p => ({ p, s: bare(p.name).includes(q) ? 1 : Math.max(similarity(q, p.name), similarity(q, p.name.trim().split(/\s+/).at(-1))) }))
    .filter(x => x.s >= LIKE).sort((a, b) => b.s - a.s || a.p.min - b.p.min).slice(0, 8).map(x => x.s < 1 ? { ...x.p, like: true } : x.p);
}
