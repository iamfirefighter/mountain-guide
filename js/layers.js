// 범례: 지도에 그리는 선·마크의 종류와 켜고 끄기. icon은 범례에 그릴 모양(css .lg-…).
export const LAYERS = [
  { id: 'official', name: '공식 등산로', note: '산림청·국립공원' },
  { id: 'gpx', name: '봉우리 대표 코스', note: '실제로 걸은 GPS 기록' },
  { id: 'osm', name: 'OSM 길', note: '비공식, 확대하면 보임' },
  { id: 'peak', name: '봉우리' },
  { id: 'sign', name: '위치 표지판', note: '빨간 테두리: 통화 불가, 노란색: 번호가 위치와 다름' },
  { id: 'entrance', name: '등산로 끝점·주차장', note: '끝점은 능선 위에도 있어 입구가 아닐 수 있음' },
  { id: 'heli', name: '헬기장' },
  { id: 'landmark', name: '명소' },
  { id: 'spot', name: '기타 지점', note: '구급함·안내판·쉼터, 많이 확대하면 보임' },
];

export function layerOf(x) {
  if (x.kind) return LAYERS.some(l => l.id === x.kind) ? x.kind : 'spot';
  return x.src === 'osm' || x.src === 'gpx' ? x.src : 'official';
}

// 저장된 글 → { 종류: 켜짐 }. 저장이 없거나 깨졌으면 모두 켠다.
export function restore(text) {
  let s = null;
  try { s = JSON.parse(text); } catch { /* 모두 켬 */ }
  return Object.fromEntries(LAYERS.map(l => [l.id, s?.[l.id] !== false]));
}

export const trailColor = t => t.detail ? '#c2410c' : t.src === 'osm' ? '#6d28d9' : '#1d4ed8';

export const PICKED = '#e6007e';   // 고른 등산로

// 산림청 위험 문구(2016년)에서 잘 바뀌지 않는 지형 위험만 남긴다. 통제·시설·동물 이야기는 버린다.
const TERRAIN = [
  ['암벽·바위', /암벽|압벽|암석|암반|암봉|암릉|바위|돌출암/], ['절벽', /벼랑|절벽|낭떠러지/], ['급경사', /[급금]경사|가파|비탈|경사.*[심급]/],
  ['추락', /추락|낙상/], ['미끄러움', /미끄/], ['낙석·산사태', /낙석|산사태|무너/], ['늪', /늪/], ['험한 길', /(?<!위)험함/],
];
const STALE = /로프|밧줄|난간|계단|시설|정비|표지|폐쇄|관리|설치|뿌리/;

export function hazard(t) {
  if (!t.risk || /통제/.test(t.risk)) return '';
  const out = [];
  let whole = true;
  for (const part of t.risk.split(/[,/](?![^(]*\))/)) {
    const tags = TERRAIN.filter(([, re]) => re.test(part)).map(([name]) => name);
    if (!tags.length || STALE.test(part)) whole = false;
    if (tags.length) out.push(...(STALE.test(part) ? tags : [part.trim()]));
  }
  return whole ? t.risk : [...new Set(out)].join(' · ');
}

export const filter = (items, on) => items.filter(x => on[layerOf(x)]);
