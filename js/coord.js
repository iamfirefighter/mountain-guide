// 좌표 표시 세 가지(위경도 · 도분 · 도분초)와, 그 모양으로 적힌 글을 좌표로 읽기.
const inLat = v => v >= 33 && v <= 39, inLon = v => v >= 124 && v <= 132;
const two = v => String(v).padStart(2, '0');

// 먼저 가장 작은 단위로 반올림한 뒤 나눈다. 그래야 60분·60초가 나오지 않는다.
function dm(v) {
  const t = Math.round(v * 60000), d = Math.floor(t / 60000), m = t - d * 60000;
  return `${d}° ${two(Math.floor(m / 1000))}.${String(m % 1000).padStart(3, '0')}′`;
}
function dms(v) {
  const t = Math.round(v * 36000), d = Math.floor(t / 36000), r = t - d * 36000, m = Math.floor(r / 600), s = r - m * 600;
  return `${d}° ${two(m)}′ ${two(Math.floor(s / 10))}.${s % 10}″`;
}

export function formats(lat, lon) {
  return { dd: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, dm: `N ${dm(lat)}, E ${dm(lon)}`, dms: `N ${dms(lat)}, E ${dms(lon)}` };
}

export function parseCoord(text) {
  const s = String(text ?? '').replace(/북위|동경|위도|경도/g, ' ');
  if (!/^[\s\d.,:°˚º'"′″‘’“”NSEWnsew도분초\-]*$/.test(s)) return null;
  const n = (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (![2, 4, 6].includes(n.length)) return null;
  const k = n.length / 2;
  const val = a => (a.slice(1).some(x => x >= 60) || a.slice(0, -1).some(x => !Number.isInteger(x)) ? NaN
    : a[0] + (a[1] ?? 0) / 60 + (a[2] ?? 0) / 3600);
  const a = val(n.slice(0, k)), b = val(n.slice(k));
  if (inLat(a) && inLon(b)) return { lat: a, lon: b };
  if (inLon(a) && inLat(b)) return { lat: b, lon: a };
  return null;
}
