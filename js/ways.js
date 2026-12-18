// 차 + 도보: 주차장마다 걷는 길을 찾고, 차 시간을 더해 빠른 두 곳을 고른다.
import { walk } from './walk.js';
import { away } from './rescue.js';

const MOST = 5, STARTS = 3, OTHER_M = 1000, SURE = 10;   // SURE: 차를 댈 수 있는지 모르는 출발점은 10분 넘게 빨라야 앞에 온다

export const isStart = r => r.row[3] === 'start';

// 끝까지 이어지는 주차장을 걷는 시간 순으로. 하나도 없으면 가장 가까이 가서 끊기는 곳을 준다.
// starts: 주차장이 아닌 등산로 출발점([이름, 위도, 경도, 'start']). 신호가 없어도 쓸 수 있다.
export function walkable(net, rows, to, starts = []) {
  const all = [...rows, ...starts].map(row => ({ row, w: walk(net, { lat: row[1], lon: row[2] }, to) })).filter(r => r.w);
  const through = all.filter(r => r.w.reached).sort((a, b) => a.w.min - b.w.min);
  const list = through.length ? through : all.sort((a, b) => a.w.leftM - b.w.leftM);
  const near = list.filter(isStart).slice(0, STARTS);
  return list.filter(r => near.includes(r) || !isStart(r)).filter((r, i, a) => isStart(r) || a.slice(0, i).filter(x => !isStart(x)).length < MOST - near.length);
}

// cars: 같은 순서의 [{min, km} 또는 null]. 차 시간을 모르면 걷는 시간으로 줄 세운다.
export function rank(list, cars) {
  const all = list.map((r, i) => ({ ...r, car: cars?.[i] ?? null, total: cars?.[i] ? Math.round(cars[i].min + r.w.min) : null }));
  const weight = r => (r.total ?? r.w.min) + (isStart(r) ? SURE : 0);
  all.sort((a, b) => (a.total === null) - (b.total === null) || (a.w.reached && b.w.reached ? weight(a) - weight(b) : 0));
  const [first, ...rest] = all;
  if (!first) return [];
  // 출발점이 앞이면 둘째는 확실한 주차장을 보여 준다.
  const other = (isStart(first) && rest.find(r => !isStart(r))) || rest.find(r => away(first.row[1], first.row[2], r.row[1], r.row[2]).m >= OTHER_M) || rest[0];
  return other ? [first, other] : [first];
}

const km = m => m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`;
export function wayText({ w, car }) {
  return [`${car ? `차 ${car.min}분 + ` : ''}도보 ${Math.round(w.min)}분`, km(w.m), w.up >= 10 && `오르막 ${Math.round(w.up)}m`,
    !w.reached && `여기서 끊김, 직선 ${km(w.leftM)} 남음`, w.off && '비법정·출입금지로 적힌 길 포함',
    w.guessed && '시간은 어림'].filter(Boolean).join(' · ');
}

const spot = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;
export const carUrl = (proxy, from, list) => `${proxy}/car?${new URLSearchParams({ from: spot(from.lat, from.lon), to: list.map(r => spot(r.row[1], r.row[2])).join(';') })}`;
export async function carTimes(proxy, from, list) {
  try {
    const r = await fetch(carUrl(proxy, from, list), { signal: AbortSignal.timeout(10000) });
    const got = r.ok ? await r.json() : null;
    return Array.isArray(got) && got.some(Boolean) ? got : null;
  } catch { return null; }
}
