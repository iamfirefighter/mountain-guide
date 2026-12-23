// 가까운 헬기장·주차장: 직선거리와 방향.
const DIR = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];

export function away(lat, lon, lat2, lon2) {
  const dy = (lat2 - lat) * 111320, dx = (lon2 - lon) * 111320 * Math.cos((lat + lat2) / 2 * Math.PI / 180);
  const m = Math.hypot(dx, dy);
  const dir = DIR[Math.round(((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
  const dist = m < 1000 ? `${Math.round(m / 10) * 10}m` : m < 10000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 1000)}km`;
  return { m, text: m < 15 ? '바로 여기' : `${dir}쪽 ${dist}` };
}

// rows: [이름, 위도, 경도, …]
export function nearest(rows, lat, lon, count, maxKm) {
  return rows.map(row => ({ row, ...away(lat, lon, row[1], row[2]) }))
    .filter(r => r.m <= maxKm * 1000).sort((a, b) => a.m - b.m).slice(0, count);
}

// 과거 헬기 구조 지점: 1km 안에 몇 곳인지와 가까운 3곳. 1km 안에 없으면 3km 안 가장 가까운 1곳.
export function hoistsNear(rows, lat, lon) {
  const close = nearest(rows, lat, lon, Infinity, 1);
  return { within1km: close.length, rows: close.length ? close.slice(0, 3) : nearest(rows, lat, lon, 1, 3) };
}

// 가까운 순으로 고르되, 이미 고른 곳에서 gapM 안에 있는 것은 같은 곳으로 보고 건너뛴다.
export function apart(rows, lat, lon, count, gapM) {
  const out = [];
  for (const r of nearest(rows, lat, lon, rows.length, Infinity)) {
    if (out.length < count && out.every(o => away(o.row[1], o.row[2], r.row[1], r.row[2]).m > gapM)) out.push(r);
  }
  return out;
}

export const doubt = name => /착륙\s*불가/.test(name) ? '착륙 불가로 적힘'
  : /(^|[\s,(])(구|옛|폐|페)\s*헬기/.test(name) ? '안 쓰는 헬기장일 수 있음' : '';

export function label(name, mtn) {
  const m = (mtn || '').split('_')[0], plain = /^(헬기장|시종점|주차장)?$/.test(name || '');
  return plain ? m || '이름 없음' : m ? `${name} · ${m}` : name;
}

// 산림청 말(시종점·시점·종점)을 쉬운 말로. '버스종점', '훼손지시점'처럼 다른 뜻은 그대로 둔다.
export const plainWords = s => (s ?? '').replace(/시종점/g, '출발·도착점')
  .replace(/(^|[^가-힣·])(구간|노선)?(시발점|시점|종점)(?=$|[^가-힣]|에서)/g, (_, pre, part, w) => `${pre}${part ? part + ' ' : ''}${w === '종점' ? '도착점' : '출발점'}`);
