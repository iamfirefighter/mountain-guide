// 위치 링크 만들기·읽기. 위치는 # 뒤에 적는다(# 뒤는 서버로 보내지지 않는다).
const NAME_MAX = 40;

export function makeLink(href, lat, lon, name = '') {
  const base = href.split(/[?#]/)[0], n = name.trim().slice(0, NAME_MAX);
  // 괄호는 문자 앱이 링크를 끊는 일이 있어 함께 바꿔 적는다.
  const enc = encodeURIComponent(n).replace(/[()'!*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `${base}#p=${lat.toFixed(5)},${lon.toFixed(5)}${n ? `&n=${enc}` : ''}`;
}

export function parseLink(hash) {
  const m = /^#p=(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:&n=([^&]*))?/.exec(hash ?? '');
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  if (lat < 33 || lat > 39 || lon < 124 || lon > 132) return null;
  let name = '';
  try { name = decodeURIComponent(m[3] ?? '').slice(0, NAME_MAX); } catch { /* 이름이 깨졌으면 위치만 */ }
  return { lat, lon, name };
}

// 카드 내용을 문자로 보낼 글로 바꾼다. 무전으로 부를 번호와 좌표가 먼저 오게 한다.
const FIRST = ['국가지점번호', '위경도', '도분', '도분초'];
export function cardText({ title, tags, rows }) {
  const rank = k => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
  return [`[산악길라잡이] ${title}`, ...tags,
    ...rows.filter(r => r[1]).sort((a, b) => rank(a[0]) - rank(b[0])).map(([k, v]) => `${k}: ${v}`)].join('\n');
}

export const message = (name, nppn, url) => [`[산악길라잡이] ${name}`, nppn && `국가지점번호 ${nppn}`, url].filter(Boolean).join('\n');

// 카카오맵 길찾기. 도착지 이름과 좌표만 넘긴다(구조대상자 위치는 보내지 않는다).
// 쉼표와 빗금은 카카오 주소에서 칸을 나누는 글자라 이름에서 뺀다.
export function driveLink(name, lat, lon) {
  const n = (name ?? '').replace(/[,/?#%\\]+/g, ' ').trim().slice(0, NAME_MAX) || '도착지';
  return `https://map.kakao.com/link/to/${encodeURIComponent(n)},${lat.toFixed(5)},${lon.toFixed(5)}`;
}
