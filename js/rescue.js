// 가까운 헬기장·입구·주차장: 직선거리와 방향.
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

export const doubt = name => /착륙\s*불가/.test(name) ? '착륙 불가로 적힘'
  : /(^|[\s,(])(구|옛|폐|페)\s*헬기/.test(name) ? '안 쓰는 헬기장일 수 있음' : '';

export function label(name, mtn) {
  const m = (mtn || '').split('_')[0], plain = /^(헬기장|시종점|주차장)?$/.test(name || '');
  return plain ? m || '이름 없음' : m ? `${name} · ${m}` : name;
}
