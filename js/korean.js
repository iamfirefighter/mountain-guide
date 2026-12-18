// 잘못 들은 지명 비교: 자모 분해 → 비슷한 소리 합치기 → 가중 편집거리.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
// 받침 대표음
const JONG_REP = { ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄳ: 'ㄱ', ㄺ: 'ㄱ', ㄵ: 'ㄴ', ㄶ: 'ㄴ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㅈ: 'ㄷ', ㅊ: 'ㄷ', ㅌ: 'ㄷ', ㅎ: 'ㄷ',
  ㄻ: 'ㅁ', ㄼ: 'ㄹ', ㄽ: 'ㄹ', ㄾ: 'ㄹ', ㅀ: 'ㄹ', ㄿ: 'ㅂ', ㅍ: 'ㅂ', ㅄ: 'ㅂ' };
const CONS = { ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄸ: 'ㄷ', ㅌ: 'ㄷ', ㅃ: 'ㅂ', ㅍ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ', ㅊ: 'ㅈ' };
const VOWEL = { ㅟ: 'ㅣ', ㅢ: 'ㅣ', ㅚ: 'ㅞ', ㅙ: 'ㅞ', ㅐ: 'ㅔ', ㅒ: 'ㅔ', ㅖ: 'ㅔ' };
const SUFFIX_GROUPS = [['바위', '암'], ['봉우리', '봉', '산'], ['고개', '재', '령', '치'], ['폭포', '폭'], ['계곡', '골']];

const isSyllable = c => c >= '가' && c <= '힣';

function split(c) {
  const k = c.charCodeAt(0) - 0xAC00;
  return [CHO[Math.floor(k / 588)], JUNG[Math.floor((k % 588) / 28)], JONG[k % 28]];
}

export function toJamo(s) {
  const out = [];
  for (const c of s) {
    if (isSyllable(c)) { const [a, b, j] = split(c); out.push(a, b); if (j) out.push(j); } else out.push(c);
  }
  return out;
}

export function chosung(s) {
  let out = '';
  for (const c of s) if (isSyllable(c)) out += split(c)[0];
  return out;
}

// 소리 토큰 배열. 받침 토큰은 '_'를 앞에 붙여 구분한다(빠지면 비용 0.5).
function tokens(s) {
  const out = [];
  for (const c of s) {
    if (!isSyllable(c)) { if (/[0-9A-Za-z]/.test(c)) out.push(c.toLowerCase()); continue; }
    const [a, b, j] = split(c);
    if (a !== 'ㅇ') out.push(CONS[a] ?? a);   // 첫소리 ㅇ은 소리가 없다
    out.push(VOWEL[b] ?? b);
    if (j) out.push('_' + (JONG_REP[j] ?? j));
  }
  return out;
}

export function soundKey(s) { return tokens(s).join(''); }

function clean(s) { return String(s ?? '').replace(/^\s*\d+\)/, '').replace(/\s+/g, '').replace(/정상$/, ''); }
// 긴 이름 속 한글 낱말들(예: '귀면암 위 300m' → 귀면암). 낱말 일치는 전체 일치보다 조금 낮게 친다.
const WORD_WEIGHT = 0.95;
function words(s) { return (String(s ?? '').match(/[가-힣]{2,}/g) ?? []); }

export function stripSuffix(s) {
  for (let g = 0; g < SUFFIX_GROUPS.length; g++) {
    for (const suf of SUFFIX_GROUPS[g]) {
      if (s.length > suf.length && s.endsWith(suf)) return { stem: s.slice(0, -suf.length), suffixGroup: g };
    }
  }
  return { stem: s, suffixGroup: -1 };
}

const gap = t => (t.startsWith('_') ? 0.5 : 1);

function distance(a, b) {
  let prev = [0];
  for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + gap(b[j - 1]);
  for (let i = 1; i <= a.length; i++) {
    const cur = [prev[0] + gap(a[i - 1])];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + gap(a[i - 1]), cur[j - 1] + gap(b[j - 1]),
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function score(a, b) {
  const sa = stripSuffix(a), sb = stripSuffix(b);
  if (sa.suffixGroup >= 0 && sa.suffixGroup === sb.suffixGroup) { a = sa.stem; b = sb.stem; }
  const ta = tokens(a), tb = tokens(b);
  const n = Math.max(ta.length, tb.length);
  return n === 0 ? 0 : Math.max(0, 1 - distance(ta, tb) / n);
}

const isChosungOnly = q => q.length > 0 && [...q].every(c => CHO.includes(c));

export function similarity(query, name) {
  const q = clean(query);
  const names = [clean(name), ...String(name ?? '').split('_').map(clean)].filter(Boolean);
  const parts = words(name).filter(w => !names.includes(w));
  if (isChosungOnly(q)) {
    if (names.some(n => chosung(n).startsWith(q))) return 1;
    return parts.some(w => chosung(w).startsWith(q)) ? WORD_WEIGHT : 0;
  }
  return Math.max(0, ...names.map(n => score(q, n)), ...parts.map(w => score(q, w) * WORD_WEIGHT));
}
