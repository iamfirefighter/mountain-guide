// 차 + 도보: 주차장마다 걷는 길을 찾고, 차 시간을 더해 빠른 두 곳을 고른다.
import { walk, entries, flood } from './walk.js';
import { away } from './rescue.js';
import { cutoff } from './live.js';

const MOST = 5, STARTS = 3, OTHER_M = 1000, SAME_M = 300, SURE = 10;   // SURE: 차를 댈 수 있는지 모르는 출발점은 10분 넘게 빨라야 앞에 온다

// 구조대는 보통 걸음(walk.js)보다 1.2배 빠르다고 본다. 위치추정(guess.js)은 구조대상자 걸음이라 보통 걸음 그대로 쓴다.
const TEAM = 1.2;
const team = w => w && { ...w, min: w.min / TEAM };

export const isStart = r => !!r.row[3] && r.row[3] !== 'cable';     // 'start' 등산로 출발점, 'road' 찻길이 끝나는 곳, 'osm' OSM 길로 들어가는 곳. 모두 차를 댈 수 있는지는 모른다

// 끝까지 이어지는 주차장을 걷는 시간 순으로. 하나도 없으면 가장 가까이 가서 끊기는 곳을 준다.
// starts: 주차장이 아닌 등산로 출발점([이름, 위도, 경도, 'start']). 신호가 없어도 쓸 수 있다.
export function walkable(net, rows, to, starts = []) {
  const all = [...rows, ...starts].map(row => ({ row, w: team(walk(net, { lat: row[1], lon: row[2] }, to)) })).filter(r => r.w);
  const through = all.filter(r => r.w.reached).sort((a, b) => a.w.min - b.w.min);
  const list = through.length ? through : all.sort((a, b) => a.w.leftM - b.w.leftM);
  const near = list.filter(isStart).slice(0, STARTS);
  return list.filter(r => near.includes(r) || !isStart(r)).filter((r, i, a) => isStart(r) || a.slice(0, i).filter(x => !isStart(x)).length < MOST - near.length);
}

// cars: 같은 순서의 [{min, km} 또는 null]. 차 시간을 모르면 걷는 시간으로 줄 세운다.
export function rank(list, cars) {
  const timed = list.map((r, i) => ({ ...r, car: cars?.[i] ?? null, total: cars?.[i] ? Math.round(cars[i].min + r.w.min) : null }));
  const two = withCable(best(timed.filter(r => r.row[3] !== 'osm' && r.row[3] !== 'cable')), timed.filter(r => r.row[3] === 'cable')), osm = timed.find(r => r.row[3] === 'osm');
  // OSM 길은 비공식 자료라 가장 빨라도 맨 뒤(3번)에 둔다. 앞의 길과 같은 자리에서 더 빠르지도 않거나, 앞의 두 길보다 다 느리면 뺀다.
  const again = osm && two.some(r => r.w.reached && away(r.row[1], r.row[2], osm.row[1], osm.row[2]).m < SAME_M && osm.w.min > r.w.min - 1);
  const slower = osm && two.length > 1 && two.every(r => r.w.reached && r.w.min < osm.w.min);
  return osm && !again && !slower ? [...two, osm] : two;
}
// 케이블카는 멈춰 있을 수 있으니, 1번이 되어도 걷는 길을 2번에 남긴다. 걷는 것보다 느리면 뺀다.
function withCable(two, cables) {
  const [walk, other] = two;
  const cost = (r, from) => r.total !== null && from.total !== null ? r.total : r.w.min;
  const cable = cables.sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity) || a.w.min - b.w.min)[0];
  if (!cable || !walk) return cable ? [cable] : two;
  const saves = walk.w.reached ? cost(walk, cable) - cost(cable, walk) : Infinity;
  if (saves <= 0) return two;
  return saves > SURE && !cable.row[5]?.startsWith('staff') ? [cable, walk] : [walk, cable];
}
function best(all) {
  const weight = r => (r.total ?? r.w.min) + (isStart(r) ? SURE : 0);
  all.sort((a, b) => b.w.reached - a.w.reached || (a.total === null) - (b.total === null) || (a.w.reached && b.w.reached ? weight(a) - weight(b) : 0));
  const [first, ...rest] = all;
  if (!first) return [];
  // 차 시간을 못 받은 주차장이 더 가까이 있으면 빼지 않고 둘째로 알려 준다.
  const unknown = first.total !== null && rest.filter(r => r.total === null && r.w.reached && r.w.min < first.w.min).sort((a, b) => a.w.min - b.w.min)[0];
  if (unknown) return [first, { ...unknown, noCar: true }];
  // 출발점이 앞이면 둘째는 확실한 주차장을 보여 준다.
  const other = (isStart(first) && rest.find(r => !isStart(r))) || rest.find(r => away(first.row[1], first.row[2], r.row[1], r.row[2]).m >= OTHER_M) || rest[0];
  return other ? [first, other] : [first];
}

// 케이블카를 타고 올라가 윗역에서 걷는 길. rows: cable.json([이름, 아랫역 위도, 경도, 윗역 위도, 경도, 길이 m, 종류, 전화, 승강장 위치가 어림이면 1])
// 타는 시간은 1초에 3m(대둔산·설악산 케이블카가 5분쯤)로 어림하고, 기다림 10분을 더한다.
// 모노레일은 걷는 만큼 느려 1분에 60m로 본다.
const RIDE_M_MIN = 180, MONO_M_MIN = 60, WAIT = 10, TOP_M = 800, FAR_M = 100, NEAR_TOP_M = 500;
export function cableWays(net, rows, to) {
  return rows.flatMap(([name, lat, lon, topLat, topLon, m, kind, tel, rough]) => {
    let w = team(walk(net, { lat: topLat, lon: topLon }, to));
    if (!w?.reached || w.startM > TOP_M) w = null;
    // 내리는 곳과 등산로 사이에 있는 사람은 등산로로 돌아가지 않고 바로 걸어간다.
    const gap = away(topLat, topLon, to.lat, to.lon).m;
    if (gap <= NEAR_TOP_M && !(w && w.min <= gap / 1000 * OFF_PACE / TEAM * 3)) w = straight(topLat, topLon, to, gap);
    const ride = WAIT + Math.round(m / (kind.endsWith('mono') ? MONO_M_MIN : RIDE_M_MIN));
    return w ? [{ row: [name, lat, lon, 'cable', true, kind, !!rough], tel, top: [topLat, topLon], w: { ...w, ride, min: w.min + ride } }] : [];
  });
}
// 좌표 자료가 없어 카카오에 그때그때 두 역을 물어보는 곳: [이름, 대략 위도, 경도, 타는 곳, 내리는 곳, 종류, 전화]. 카카오 좌표는 저장하지 않는다.
const ASK_M = 8000, ASKED = [
  ['가리왕산 케이블카', 37.46, 128.60, '정선가리왕산케이블카 숙암역', '정선가리왕산케이블카 상부정류장', 'gondola', '033-560-3467'],
  ['속리산 모노레일', 36.50, 127.80, '속리산테마파크 모노레일', '속리산테마파크 모노레일 상부 승강장', 'mono', '043-542-7998'],
];
// find(이름) → [[이름, 위도, 경도]]. 이름이 똑같은 곳만 믿고, 두 역이 다 나오지 않으면 쓰지 않는다.
export async function askedCables(find, lat, lon) {
  const got = await Promise.all(ASKED.filter(a => away(lat, lon, a[1], a[2]).m < ASK_M).map(async ([name, , , low, high, kind, tel]) => {
    const [a, b] = await Promise.all([low, high].map(async q => (await find(q)).find(p => p[0] === q)));
    return a && b && [name, a[1], a[2], b[1], b[2], Math.round(away(a[1], a[2], b[1], b[2]).m), kind, tel];
  }));
  return got.filter(Boolean);
}
const CABLE = { cable: ['케이블카'], gondola: ['곤도라'], mono: ['모노레일'], staffmono: ['모노레일', '직원 전용이라 협의 필요'], lift: ['리프트', '환자는 태워 내려올 수 없음'], staff: ['삭도', '직원 전용이라 협의 필요'] };

// 산림청 자료에 출발점이 없는 OSM 길로 들어갈 만한 자리: OSM 길이 끝나는 곳과 농로에 닿는 곳. 걸어 들어오는 시간 순.
// 산속에서 그냥 끊기는 끝도 섞여 있으므로, 차가 닿는지 꼭 물어본 뒤(byRoad) 써야 한다.
export function osmStarts(net, to, count = 10) {
  if (!net.segs.length) return [];
  const { cost } = flood(net, entries(net, to, 300, 1).list, 'in'), found = [];
  net.adj.forEach((es, n) => {
    if (cost[n] === Infinity || !es.some(e => !e.farm && e.id?.startsWith('o:'))) return;
    if (new Set(es.map(e => e.to)).size === 1 || es.some(e => e.farm)) found.push(n);
  });
  const out = [];
  for (const n of found.sort((a, b) => cost[a] - cost[b])) {
    const row = ['비공식 길', net.lat0 + net.ys[n] / 111320, net.lon0 + net.xs[n] / net.k, 'osm'];
    if (out.every(o => away(o[1], o[2], row[1], row[2]).m > SAME_M) && out.push(row) === count) break;
  }
  return out;
}

// 카카오가 찻길로 데려다주는 출발점만 남긴다. answers: 같은 순서의 차 시간 답(null이면 차로 못 감, 없으면 모름).
// 산림청 '시종점'에는 산속 갈림길도 섞여 있어, 높이로는 고갯길 주차장과 구별할 수 없다.
const ROAD_M = 500, STOP_M = 100;
export function byRoad(starts, answers) {
  return starts.flatMap((row, i) => {
    const a = answers?.[i];
    if (a === undefined) return [row];
    if (!a) return [];
    const gap = a.end ? away(a.end[0], a.end[1], row[1], row[2]).m : 0;
    // 차가 앞에서 멈추면 그 자리를 출발점으로 삼는다. 그래야 걷는 시간과 길찾기가 맞는다.
    return gap > ROAD_M ? [] : [[row[0], ...gap > STOP_M ? a.end : row.slice(1, 3), row[3], true]];
  });
}

export const spend = min => min < 1 ? '1분 안' : `${Math.round(min)}분`;
const km = m => m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`;
export function wayText({ w, car, noCar, row }) {
  if (!w.reached) return `등산로가 중간에 끊김 · 거기서 직선 ${km(w.leftM)} 남음`;
  const cable = w.ride && CABLE[row[5]];
  return [noCar && '차 시간 확인 필요', `${car ? `차 ${car.min}분 + ` : ''}${cable ? `${cable[0]} ${w.ride}분 + ` : ''}도보 ${spend(w.min - (w.ride ?? 0))}`, km(w.m + (w.startM ?? 0) + (w.endM ?? 0)), w.up >= 10 && `오르막 ${Math.round(w.up)}m`,
    w.direct && '등산로 없이 직선거리', w.off && '비법정·출입금지로 적힌 길 포함',
    cable && '기다림 10분 넣음, 운행 확인', cable?.[1], cable && row[6] && '승강장 위치는 어림', cable && w.startM > FAR_M && `내린 뒤 등산로까지 길 없이 ${km(w.startM)}`, w.guessed && '시간은 어림'].filter(Boolean).join(' · ');
}

const spot = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;
export const carUrl = (proxy, from, list) => `${proxy}/car?${new URLSearchParams({ from: spot(from.lat, from.lon), to: list.map(r => spot(r.row[1], r.row[2])).join(';') })}`;
export async function carTimes(proxy, from, list, waitMs = 10000) {
  try {
    const r = await fetch(carUrl(proxy, from, list), { signal: cutoff(waitMs) });
    const got = r.ok ? await r.json() : null;
    return Array.isArray(got) && got.some(Boolean) ? got : null;
  } catch { return null; }
}

// 상대 가까이까지 찻길이 있으면 그 끝에서 걷는 길. car: 상대 위치를 목적지로 물은 답(end: 찻길이 끝나는 자리).
const DIRECT_M = 300, OFF_PACE = 25;
const straight = (lat, lon, to, m) => ({ reached: true, direct: true, m, min: m / 1000 * OFF_PACE / TEAM, up: 0, leftM: 0, path: [[lon, lat], [to.lon, to.lat]] });
export function roadEnd(net, car, to) {
  if (!car?.end) return null;
  const [lat, lon] = car.end, gap = away(lat, lon, to.lat, to.lon).m;
  const w = team(walk(net, { lat, lon }, to)), off = gap / 1000 * OFF_PACE / TEAM;
  const row = ['찻길 끝', lat, lon, 'road'];
  if (gap <= DIRECT_M && !(w?.reached && w.min <= off * 3)) return { row, w: straight(lat, lon, to, gap) };
  return w?.reached ? { row, w } : null;
}
