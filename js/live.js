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

// 이 휴대폰·PC가 연 사건(방) 목록 [{id, me, at, place}]. 새 사건이 위, 오가도 순서는 그대로. 방은 7일 뒤 닫히니 화면에서는 빼되(recent), 서버에서 지울 때까지는 적어 둔다(sweep).
const KEEP_MS = 604800000, MAX_ROOMS = 30, MAX_KEPT = 300;
export function remember(list, e, now) {
  const old = list.find(x => x.id === e.id), next = { ...old, ...e, at: old?.at ?? now };
  return (old ? list.map(x => x.id === e.id ? next : x) : [next, ...list]).slice(0, MAX_KEPT);
}
export const recent = (list, now) => list.filter(x => now - x.at < KEEP_MS).slice(0, MAX_ROOMS);
// 상황 종료를 깜빡한 사건: 7일이 지났으면 서버에서도 지운다. 지워진(또는 이미 없는) 방 번호를 돌려준다.
// 휴대폰 시계는 틀릴 수 있으니, 서버가 7일이 지났다며 읽기를 막을 때(401)만 지운다. 신호가 없으면 다음에 다시 한다.
export async function sweep(list, now, open) {
  const shut = e => e.status === 401 || e.status === 403, gone = [];
  for (const { id } of list.filter(x => now - x.at >= KEEP_MS)) try {
    const r = open(id), left = await r.read().catch(e => { if (shut(e)) return 'old'; throw e; });
    if (left === 'old') await r.end().catch(e => { if (!shut(e)) throw e; });   // 그 사이 다른 휴대폰이 지웠으면 401
    if (!left || left === 'old') gone.push(id);
  } catch { /* 신호 없음 */ }
  return gone;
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
// 오차가 크면(100m 넘음) 지도에 오차만큼 원을 그린다. 원이 화면에 들어오는 지도 단계(카카오 단계: 3단계가 1px에 1m).
export const rough = acc => acc > 100;
export const roughLevel = acc => (rough(acc) ? Math.min(12, Math.max(4, Math.ceil(Math.log2(acc * 2 / 220 / 0.25)) + 1)) : 4);
export const stale = (ts, now) => now - ts > OLD_MS;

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

// ms 뒤에 요청을 끊는 신호. 오래된 아이폰(iOS 15 이하)에는 AbortSignal.timeout이 없다.
export function cutoff(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal;
}

const SOON_MS = 5000, LATER_MS = 30000, WAIT_ASKS = 120;
export function room(db, id, get = (...a) => fetch(...a)) {
  const at = path => `${db}/rooms/${id}${path}.json`;
  const ask = async (path, opt) => {
    const r = await get(at(path), { signal: cutoff(WAIT_MS), ...opt });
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
    // 계속 붙잡고 있지 않고 잠깐씩 물어본다(무료 동시 연결 100개를 쓰지 않는다). 바뀌었으면 onChange(방), 끝난 방이면 onChange(null).
    // 구조대상자를 기다릴 때는 5초마다, 받은 뒤나 10분 넘게 기다렸으면 30초마다. 화면이 꺼져 있으면 묻지 않는다.
    // 돌려주는 함수를 부르면 그만두고, 그 함수의 now()는 바로 한 번 묻는다.
    watch({ onChange, onDown }, { page = document, clock = { set: (f, ms) => setTimeout(f, ms), clear: t => clearTimeout(t) } } = {}) {
      let last, timer = null, busy = false, more = false, done = false, waited = 0;
      const later = ms => { clock.clear(timer); timer = done || page.hidden ? null : clock.set(look, ms); };
      async function look() {
        if (done || page.hidden) return;
        if (busy) { more = true; return; }
        clock.clear(timer); timer = null; busy = true;
        let next = SOON_MS;
        try {
          const state = await (await ask('')).json(), text = JSON.stringify(state);
          if (done) return;
          if (!real(state?.person)) waited++;
          if (real(state?.person) || waited > WAIT_ASKS) next = LATER_MS;
          if (!state) stop();
          if (text !== last) { last = text; onChange(state); }
        } catch (e) {
          if (done) return;
          last = undefined;
          if (e.status === 401 || e.status === 403) stop();
          onDown(done);
        } finally { busy = false; }
        if (more) { more = false; look(); } else later(next);
      }
      const seen = () => { if (page.hidden) later(0); else look(); };
      function stop() { done = true; clock.clear(timer); timer = null; page.removeEventListener('visibilitychange', seen); }
      page.addEventListener('visibilitychange', seen);
      look();
      return Object.assign(stop, { now: look });
    },
  };
}
