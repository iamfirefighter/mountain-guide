// 출동 기록: 버튼을 누른 시각·자리·메모·사진. 이 휴대폰에만 두고 서버로 보내지 않는다.
// 기록 하나 = { id, at(시작), entries: [{ id, what, at, pressed(고쳤을 때 누른 시각), lat, lon, acc, nppn, alt, note, photo }] }
// place: 자리도 남긴다(신고·출동·귀소는 관서에서 누르므로 남기지 않는다). many: 여러 번 누르는 일이 보통이다.
export const STEPS = [
  { name: '신고 접수' }, { name: '출동' }, { name: '현장 도착', place: true }, { name: '산행 시작', place: true },
  { name: '구조대상자 발견', place: true }, { name: '응급처치', place: true, many: true }, { name: '이송 시작', place: true },
  { name: '구급차·헬기 인계', place: true }, { name: '귀소' },
];

export const newId = () => Math.random().toString(36).slice(2, 10);
export const fresh = now => ({ id: newId(), at: now, entries: [] });
export const add = (log, entry) => ({ ...log, entries: [...log.entries, entry] });
export function drop(log, id) {
  const n = { ...log, entries: log.entries.filter(e => e.id !== id) };
  if (n.fig2 === id) delete n.fig2;
  return n;
}
// 보고서 그림: 그림 1 = 구조대상자 위치(위성 화면 캡처, 시간표에는 안 넣음), 그림 2 = 현장 사진 중 고른 한 장의 id
export const FOUND = '구조대상자 발견';
export const setFig1 = (log, { id, at }) => ({ ...log, fig1: { id, at } });
export const foundAt = log => inOrder(log).filter(e => e.what === FOUND && Number.isFinite(e.lat)).at(-1);
export const photoIds = log => [...inOrder(log).filter(e => e.photo).map(e => e.id), ...(log.fig1 ? [log.fig1.id] : [])];
export function change(log, id, patch) {
  return { ...log, entries: log.entries.map(e => {
    if (e.id !== id) return e;
    const n = { ...e, ...patch };
    if (n.at !== e.at) { const first = e.pressed ?? e.at; if (n.at === first) delete n.pressed; else n.pressed = first; }
    return n;
  }) };
}
export const inOrder = log => [...log.entries].sort((a, b) => a.at - b.at);

const good = l => l && typeof l.id === 'string' && Number.isFinite(l.at) && Array.isArray(l.entries)
  && l.entries.every(e => e && typeof e.id === 'string' && typeof e.what === 'string' && Number.isFinite(e.at));
export function parse(text) {
  let s = null;
  try { s = JSON.parse(text); } catch { /* 새로 시작 */ }
  const logs = Array.isArray(s?.logs) ? s.logs.filter(good) : [];
  return { cur: logs.some(l => l.id === s.cur) ? s.cur : logs[0]?.id ?? '', logs };
}

const two = n => String(n).padStart(2, '0');
export const hm = t => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const day = t => `${ymd(t)}(${'일월화수목금토'[new Date(t).getDay()]})`;
export const localInput = t => `${ymd(t)}T${hm(t)}`;
export function fromInput(v, now) {
  const t = new Date(v).getTime();
  return v && Number.isFinite(t) && t <= now ? t : null;
}

export function photoName(log, id) {
  if (log.fig1?.id === id) return '그림1_위치.jpg';
  const list = inOrder(log).filter(e => e.photo), i = list.findIndex(e => e.id === id);
  return i < 0 ? '' : `사진${two(i + 1)}_${hm(list[i].at).replace(':', '')}.jpg`;
}

export function toText(log) {
  const out = ['[산악길라잡이] 출동 기록'];
  let last = '';
  for (const e of inOrder(log)) {
    if (day(e.at) !== last) out.push('', last = day(e.at));
    out.push([`${hm(e.at)} ${e.what}`, e.photo && photoName(log, e.id), e.nppn && `국가지점번호 ${e.nppn}`,
      Number.isFinite(e.lat) && `위경도 ${e.lat.toFixed(5)}, ${e.lon.toFixed(5)}`, Number.isFinite(e.acc) && `오차 약 ${e.acc}m`,
      e.alt && `고도 ${e.alt}`, e.pressed && `시각 고침(누른 시각 ${hm(e.pressed)}${Number.isFinite(e.lat) ? ', 위치는 누른 자리' : ''})`].filter(Boolean).join(' · '));
    if (e.note) out.push(`  메모: ${e.note}`);
  }
  const two = log.fig2 && photoName(log, log.fig2);
  if (log.fig1 || two) out.push('');
  if (log.fig1) out.push(`그림 1 구조대상자 위치: ${photoName(log, log.fig1.id)}`);
  if (two) out.push(`그림 2 현장 사진: ${two}`);
  return out.join('\n');
}

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// 압축하지 않고 묶기만 한다(사진은 이미 압축된 파일이다). files: [{ name, data: Uint8Array }]
export function zip(files, now) {
  const d = new Date(now), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
  const date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  const list = files.map(f => ({ ...f, n: new TextEncoder().encode(f.name), crc: crc32(f.data) }));
  const size = list.reduce((s, f) => s + 76 + 2 * f.n.length + f.data.length, 22);
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  let p = 0;
  const put = (...parts) => { for (const [bytes, val] of parts) { if (bytes === 4) v.setUint32(p, val, true); else v.setUint16(p, val, true); p += bytes; } };
  const raw = b => { out.set(b, p); p += b.length; };
  const common = f => [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, f.crc], [4, f.data.length], [4, f.data.length], [2, f.n.length], [2, 0]];
  for (const f of list) { f.at = p; put([4, 0x04034b50], ...common(f)); raw(f.n); raw(f.data); }
  const dir = p;
  for (const f of list) { put([4, 0x02014b50], [2, 20], ...common(f), [2, 0], [2, 0], [2, 0], [4, 0], [4, f.at]); raw(f.n); }
  put([4, 0x06054b50], [2, 0], [2, 0], [2, list.length], [2, list.length], [4, p - dir], [4, dir], [2, 0]);
  return out;
}
