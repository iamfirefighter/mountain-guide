// 위치공유: 구조대상자와 구조대가 같은 방에 자기 위치를 올린다(Firebase Realtime Database, 프로그램 없이 주소로만).
// 방 번호를 아는 사람만 볼 수 있다. 무엇을 허용하는지는 infra/firebase/rules.json이 정한다.
import { follow } from './gps.js';

export const EVERY_MS = 180000;
const OLD_MS = 600000, AGAIN_MS = 10000, GOOD_M = 30, LOOK_MS = 90000, FRESH_MS = 60000, WAIT_MS = 15000;

const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
export const roomId = () => hex(18);
// 대원 ID: n + 번호 두 자리 + 무작위 13글자(규칙은 16글자만 본다). 번호를 ID에 넣어 두어 한 팀이 나가도 다른 팀 번호가 안 바뀐다.
export const memberId = (n = 0) => `n${String(n).padStart(2, '0')}${hex(7).slice(0, 13)}`;
export const numberOf = id => Number(/^n(\d\d)[0-9a-f]{13}$/.exec(id ?? '')?.[1] ?? 0);
// 팀 색. 구조대상자(빨강)와 걷는 길(분홍)과 겹치지 않게 골랐다.
const COLORS = ['#1f62c9', '#16803c', '#d97706', '#7c3aed', '#0e7490', '#8a5a14', '#334155', '#65a30d'];
// 대원 이름: 빈칸 정리, 12글자까지. 비면 구조대원 번호를 쓴다.
export const defaultName = n => `구조대원${n}`;
export const teamName = s => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 12) : '';
export const teamColor = n => COLORS[(Math.max(1, n) - 1) % COLORS.length];
// 번호 없는 옛 ID는 번호 있는 대원 뒤에 차례로 번호를 준다.
function numbers(team) {
  const keys = Object.keys(team ?? {}), out = new Map();
  let top = 0;
  for (const k of keys) if (numberOf(k)) { out.set(k, numberOf(k)); top = Math.max(top, numberOf(k)); }
  for (const k of keys.filter(k => !numberOf(k)).sort()) out.set(k, ++top);
  return out;
}
// 새로 공유를 시작할 때 쓸 번호. 내 번호를 아무도 안 쓰고 있으면 그대로, 아니면 지금 가장 큰 번호 다음.
export function nextNumber(state, mine) {
  const used = numbers(state?.team), n = numberOf(mine);
  if (n && ![...used].some(([k, v]) => k !== mine && v === n)) return n;
  return Math.max(0, ...used.values()) + 1;
}
// 두 팀이 동시에 같은 번호를 받았으면 ID가 뒤인 쪽이 번호를 바꾼다.
export const clash = (state, mine) => !!numberOf(mine) && Object.keys(state?.team ?? {}).some(k => k !== mine && k < mine && numberOf(k) === numberOf(mine));
export const isRoom = s => /^[0-9a-f]{36}$/.test(s ?? '');

// 이 휴대폰·PC가 연 사건(방) 목록 [{id, me, at, place}]. 새 사건이 위, 오가도 순서는 그대로. 방은 7일 뒤 닫히니 목록에서도 뺀다.
const KEEP_MS = 604800000, MAX_ROOMS = 30;
export function remember(list, e, now) {
  const old = list.find(x => x.id === e.id), next = { ...old, ...e, at: old?.at ?? now };
  return (old ? list.map(x => x.id === e.id ? next : x) : [next, ...list]).filter(x => now - x.at < KEEP_MS).slice(0, MAX_ROOMS);
}
export const forget = (list, id) => list.filter(x => x.id !== id);
export function parseRooms(s) {
  try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter(x => isRoom(x?.id) && Number.isFinite(x.at)) : []; } catch { return []; }
}

// 방 번호는 # 뒤에 적는다(# 뒤는 홈페이지 서버로 보내지지 않는다).
export const teamLink = (href, id) => `${new URL('./', href.split(/[?#]/)[0]).href}index.html#live=${id}`;
export const parseTeam = hash => { const id = /^#live=(.*)$/.exec(hash ?? '')?.[1]; return isRoom(id) ? id : ''; };

export function ago(ts, now) {
  const m = Math.max(0, Math.round((now - ts) / 60000)), h = Math.floor(m / 60);
  if (m < 1) return '방금';
  if (h < 1) return `${m}분 전`;
  if (h < 24) return `${h}시간${m % 60 ? ` ${m % 60}분` : ''} 전`;
  return `${Math.floor(h / 24)}일${h % 24 ? ` ${h % 24}시간` : ''} 전`;
}
export const stale = (ts, now) => now - ts > OLD_MS;

// 서버가 보내는 바뀐 부분(path, data)을 지금 가진 방에 반영한다. merge: 적힌 것만 덮어쓴다.
export function apply(state, path, data, merge = false) {
  const keys = path.split('/').filter(Boolean);
  const put = (node, [k, ...rest]) => {
    if (k === undefined) return merge && data && node ? { ...node, ...data } : data;
    const next = { ...node }, v = put(node?.[k], rest);
    if (v === null || v === undefined) delete next[k]; else next[k] = v;
    return next;
  };
  return put(state, keys);
}

const real = p => p && [p.lat, p.lon, p.acc, p.ts].every(Number.isFinite) && p.lat >= 33 && p.lat <= 39 && p.lon >= 124 && p.lon <= 132;
export function people(state, mine) {
  const no = numbers(state?.team);
  return { person: real(state?.person) ? state.person : null, me: no.get(mine) ?? 0,
    team: [...no].filter(([k]) => k !== mine && real(state.team[k])).sort((a, b) => a[1] - b[1])
      .map(([k, n]) => ({ ...state.team[k], n, label: teamName(state.team[k].name) || defaultName(n), color: teamColor(n) })) };
}

// 처음엔 바로, 훨씬 정확해지면 한 번 더, 그 뒤로는 3분마다.
export const due = (last, fix, now) => !last || now - last.at >= EVERY_MS || now - last.at >= AGAIN_MS && fix.acc < last.acc * 0.7;

// 내 위치를 계속 올린다. 정확해지면 GPS를 쉬게 해서 배터리를 아낀다.
// onState: 'sent' 보냄 · 'fail' 못 보냄(곧 다시 함)
export function sharer(geo, { put, clear, onFix = () => {}, onStatus = () => {}, onState = () => {}, now = Date.now }) {
  let fix = null, last = null, rest = null, since = 0, busy = null, done = false;
  const sleep = () => { rest?.(); rest = null; };
  function look() {
    sleep(); since = now();
    rest = follow(geo, {
      onFix(f) { if (done) return; fix = { ...f, at: now() }; onFix(f); send(); },
      onStatus(text, stopped) { if (!done) onStatus(text, stopped); },
    });
  }
  async function send() {
    if (done || busy || !fix || !due(last, fix, now())) return;
    const f = fix;
    busy = put(f).then(() => { last = { at: now(), acc: f.acc }; if (!done) onState('sent'); }, e => { if (!done) onState('fail', e); });
    await busy; busy = null;
    if (!done && last && (last.acc <= GOOD_M || now() - since > LOOK_MS)) sleep();
  }
  look();
  return {
    tick() {
      if (done) return;
      if (fix && now() - fix.at < FRESH_MS) send();
      else if ((!rest || now() - since > LOOK_MS) && (!last || now() - last.at >= EVERY_MS)) look();
    },
    again: () => { if (!done) look(); },
    // erase: 서버에 올린 내 위치도 지운다. 보내던 것이 끝난 뒤에 지워야 뒤늦게 되살아나지 않는다.
    async stop(erase) { done = true; sleep(); await busy; if (erase) await clear(); },
  };
}

export function room(db, id, get = (...a) => fetch(...a)) {
  const at = path => `${db}/rooms/${id}${path}.json`;
  const ask = async (path, opt) => {
    const r = await get(at(path), { signal: AbortSignal.timeout(WAIT_MS), ...opt });
    if (!r.ok) throw Object.assign(new Error(`live ${r.status}`), { status: r.status });
    return r;
  };
  const write = (path, v) => ask(path, { method: 'PUT', body: JSON.stringify(v) });
  const TS = { '.sv': 'timestamp' };       // 시각은 휴대폰 시계가 아니라 서버 시계로 적는다
  return {
    id,
    open: () => write('/made', TS),
    put: (who, { lat, lon, acc, alt, name }) => write(`/${who}`, { lat, lon, acc, ...(Number.isFinite(alt) ? { alt } : {}), ...(teamName(name) ? { name: teamName(name) } : {}), ts: TS }),
    remove: who => ask(`/${who}`, { method: 'DELETE' }),
    end: () => ask('', { method: 'DELETE' }),
    read: async () => (await ask('')).json(),          // 끝난 방이면 null
    // 바뀔 때마다 onChange(방). 끊기면 브라우저가 스스로 다시 잇는다.
    watch({ onChange, onDown }) {
      let state = null;
      const es = new EventSource(at(''));
      for (const kind of ['put', 'patch']) es.addEventListener(kind, e => { const { path, data } = JSON.parse(e.data); state = apply(state, path, data, kind === 'patch'); onChange(state); });
      es.addEventListener('cancel', () => { es.close(); onDown(true); });
      es.onerror = () => onDown(es.readyState === 2);
      return () => es.close();
    },
  };
}
