// 범례: 지도에 그리는 선·마크의 종류와 켜고 끄기. icon은 범례에 그릴 모양(css .lg-…).
export const LAYERS = [
  { id: 'official', name: '공식 등산로', note: '산림청·국립공원' },
  { id: 'gpx', name: '봉우리 대표 코스', note: '실제로 걸은 GPS 기록' },
  { id: 'osm', name: '비공식 길', note: '시민이 만든 지도(OSM) 자료, 확대하면 보임' },
  { id: 'peak', name: '봉우리' },
  { id: 'sign', name: '위치 표지판', note: '빨간 테두리: 통화 불가, 노란색: 번호가 위치와 다름' },
  { id: 'entrance', name: '등산로 출발점·주차장' },
  { id: 'heli', name: '헬기장' },
  { id: 'cable', name: '케이블카·모노레일', note: '타는 곳과 내리는 곳을 직선으로 이음. 모노레일은 실제 노선과 다를 수 있음' },
  { id: 'hoist', name: '과거 헬기 구조 지점', note: '헬기 호이스트 구조를 했던 곳. 지금도 된다는 뜻은 아님' },
  { id: 'open', name: '트인 땅(참고)', note: '임상도상 나무 없는 땅(암석지·묘지 등), 등산로 50m 안. 헬기 가능 여부 확인 필요', off: true },
  { id: 'landmark', name: '명소', off: true, since: 2 },
  { id: 'spot', name: '기타 지점', note: '구급함·안내판·쉼터, 많이 확대하면 보임', off: true, since: 2 },
];

export function layerOf(x) {
  if (x.kind) return LAYERS.some(l => l.id === x.kind) ? x.kind : 'spot';
  return x.src === 'osm' || x.src === 'gpx' ? x.src : 'official';
}

// since: 저장 판 번호. 그 전에 저장된 '켜짐'은 처음부터 켜져 있던 것이라 따르지 않는다(명소·기타 지점은 v62부터 꺼 둠).
const VERSION = 2;
export const store = shown => JSON.stringify({ ...shown, v: VERSION });
// 저장된 글 → { 종류: 켜짐 }. 저장이 없거나 깨졌으면 모두 켠다(off 표시한 층은 끈다).
export function restore(text) {
  let s = null;
  try { s = JSON.parse(text); } catch { /* 모두 켬 */ }
  return Object.fromEntries(LAYERS.map(l => [l.id, l.off ? s?.[l.id] === true && (s.v ?? 1) >= (l.since ?? 1) : s?.[l.id] !== false]));
}

export const trailColor = t => t.detail ? '#c2410c' : t.src === 'cable' ? '#14213a' : t.src === 'osm' ? '#6d28d9' : '#1d4ed8';

// cable.json 한 줄 [이름, 아랫역 위도, 경도, 윗역 위도, 경도, 길이, 종류, 전화] → 지도에 그릴 직선과 두 승강장
export function cableMarks(row, i) {
  const [name, la1, lo1, la2, lo2] = row;
  return {
    line: { id: `cable${i}`, src: 'cable', kind: 'cable', name, coords: [[lo1, la1], [lo2, la2]], cable: row },
    stations: [[la1, lo1, '아랫역'], [la2, lo2, '윗역']].map(([lat, lon, end]) => ({ kind: 'cable', name: `${name} ${end}`, lat, lon, cable: row })),
  };
}

export const PICKED = '#e6007e';   // 고른 등산로

// 산림청 위험 문구(2016년)에서 잘 바뀌지 않는 지형 위험만 남긴다. 통제·시설·동물 이야기는 버린다.
const TERRAIN = [
  ['암벽·바위', /암벽|압벽|암석|암반|암봉|암릉|바위|돌출암/], ['절벽', /벼랑|절벽|낭떠러지/], ['급경사', /[급금]경사|가파|비탈|경사.*[심급]/],
  ['추락', /추락|낙상/], ['미끄러움', /미끄/], ['낙석·산사태', /낙석|산사태|무너/], ['늪', /늪/], ['험한 길', /(^|[^위])험함/],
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
