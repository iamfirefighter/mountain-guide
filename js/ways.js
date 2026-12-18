// 차 + 도보: 주차장마다 걷는 길을 찾고, 차 시간을 더해 빠른 두 곳을 고른다.
import { walk } from './walk.js';
import { away } from './rescue.js';

const MOST = 5, STARTS = 3, OTHER_M = 1000, SURE = 10;   // SURE: 차를 댈 수 있는지 모르는 출발점은 10분 넘게 빨라야 앞에 온다

// 구조대는 보통 걸음(walk.js)보다 1.2배 빠르다고 본다. 위치추정(guess.js)은 구조대상자 걸음이라 보통 걸음 그대로 쓴다.
const TEAM = 1.2;
const team = w => w && { ...w, min: w.min / TEAM };

export const isStart = r => !!r.row[3];     // 'start' 등산로 출발점, 'road' 찻길이 끝나는 곳. 둘 다 차를 댈 수 있는지는 모른다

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
  const all = list.map((r, i) => ({ ...r, car: cars?.[i] ?? null, total: cars?.[i] ? Math.round(cars[i].min + r.w.min) : null }));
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
export function wayText({ w, car, noCar }) {
  if (!w.reached) return `등산로가 중간에 끊김 · 거기서 직선 ${km(w.leftM)} 남음`;
  return [noCar && '차 시간 모름', `${car ? `차 ${car.min}분 + ` : ''}도보 ${spend(w.min)}`, km(w.m + (w.startM ?? 0) + (w.endM ?? 0)), w.up >= 10 && `오르막 ${Math.round(w.up)}m`,
    w.direct && '등산로 없이 직선거리', w.off && '비법정·출입금지로 적힌 길 포함',
    w.guessed && '시간은 어림'].filter(Boolean).join(' · ');
}

const spot = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;
export const carUrl = (proxy, from, list) => `${proxy}/car?${new URLSearchParams({ from: spot(from.lat, from.lon), to: list.map(r => spot(r.row[1], r.row[2])).join(';') })}`;
export async function carTimes(proxy, from, list, waitMs = 10000) {
  try {
    const r = await fetch(carUrl(proxy, from, list), { signal: AbortSignal.timeout(waitMs) });
    const got = r.ok ? await r.json() : null;
    return Array.isArray(got) && got.some(Boolean) ? got : null;
  } catch { return null; }
}

// 상대 가까이까지 찻길이 있으면 그 끝에서 걷는 길. car: 상대 위치를 목적지로 물은 답(end: 찻길이 끝나는 자리).
const DIRECT_M = 300, OFF_PACE = 25;
export function roadEnd(net, car, to) {
  if (!car?.end) return null;
  const [lat, lon] = car.end, gap = away(lat, lon, to.lat, to.lon).m;
  const w = team(walk(net, { lat, lon }, to)), off = gap / 1000 * OFF_PACE / TEAM;
  const row = ['찻길 끝', lat, lon, 'road'];
  if (gap <= DIRECT_M && !(w?.reached && w.min <= off * 3)) return { row, w: { reached: true, direct: true, m: gap, min: off, up: 0, leftM: 0, path: [[lon, lat], [to.lon, to.lat]] } };
  return w?.reached ? { row, w } : null;
}
