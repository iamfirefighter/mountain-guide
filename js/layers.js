// 범례: 지도에 그리는 선·마크의 종류와 켜고 끄기. icon은 범례에 그릴 모양(css .lg-…).
export const LAYERS = [
  { id: 'official', name: '공식 등산로', note: '산림청·국립공원' },
  { id: 'gpx', name: '봉우리 대표 코스', note: '실제로 걸은 GPS 기록' },
  { id: 'osm', name: 'OSM 길', note: '비공식. 확대하면 보입니다' },
  { id: 'peak', name: '봉우리' },
  { id: 'sign', name: '위치 표지판', note: '빨간 테두리: 통화 불가 · 노란색: 번호가 위치와 다름' },
  { id: 'entrance', name: '입구·주차장' },
  { id: 'heli', name: '헬기장' },
  { id: 'landmark', name: '명소' },
  { id: 'spot', name: '기타 지점', note: '구급함·안내판·쉼터 등. 많이 확대하면 보입니다' },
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

// 통제 문구는 오래된 자료이고 구조대는 통제와 상관없이 들어가므로 보여 주지 않는다.
export const hazard = t => /통제/.test(t.risk || '') ? '' : t.risk || '';

export const filter = (items, on) => items.filter(x => on[layerOf(x)]);
