// 화면 연결: 검색 · 조각 그리기 · 카드 · 버튼 · 신호 끊김 표시.
import { KAKAO_JS_KEY, VWORLD_PROXY, VWORLD_LAYER, NAVI_PROXY, LIVE_DB, START, TILE_MAX_LEVEL, OSM_MAX_LEVEL } from './config.js';
import { search, classify, withPlaces, withRest } from './search.js';
import { encode } from './nppn.js';
import { keysForBounds, keysAround, load, nearestTrail, heightText, heightRange } from './tiles.js';
import { createMap } from './map.js';
import { createSimpleMap } from './simple-map.js';
import { follow } from './gps.js';
import { formats } from './coord.js';
import { LAYERS, restore, store, filter, hazard, cableMarks } from './layers.js';
import { parseLink, cardText, driveLink } from './share.js';
import { askLink, askShort, askText, cleanPhone, smsHref } from './ask.js';
import { remember, forget, recent, sweep, parseRooms, roomId, memberId, numberOf, teamName, defaultName, nextNumber, clash, isRoom, teamLink, parseTeam, ago, stale, people, sharer, room, rough, roughLevel } from './live.js';
import { sameRoute, tapped } from './route.js';
import { onHold } from './hold.js';
import { recorder } from './record-ui.js';
import { hm } from './record.js';
import { watchNight } from './night.js';
import { network } from './walk.js';
import { askedCables, cableWays, osmStarts, walkable, rank, isStart, wayText, carTimes, roadEnd, byRoad, spend } from './ways.js';
import { COURSES, plan, fillTrails, between } from './courses.js';
import { finds, gates, goals, isPlaceName } from './est-find.js';
import { elapsed, flood, guess, reachable, reachTiles } from './guess.js';
import { away, nearest, apart, doubt, label, plainWords, hoistsNear } from './rescue.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const KIND = { peak: '봉우리', trail: '등산로', course: '금산군 코스', landmark: '명소', sign: '표지판', spot: '지점', addr: '주소' };
const SRC = { hoist: '소방헬기운항정보시스템 통계(2024년 이후, 좌표만)', imsang: '산림청 임상도(1:5,000)', cable: '노선 © OpenStreetMap contributors, 전화 한국삭도협회 명단(2026년)', forest: '산림청', nps: '국립공원공단', nps_scene: '국립공원공단', gpx: '봉우리 GPX', osm: 'OSM', geumsan: '금산군', kakao: '카카오맵' };
const DATE = { forest: 'forest', nps: 'nps_trail', gpx: 'gpx', osm: 'osm', geumsan: 'geumsan' };

// 저장소를 막아 둔 브라우저에서도 앱은 돌아가야 한다.
function saved(k) { try { return localStorage.getItem(k); } catch { return null; } }
function keep(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장만 안 될 뿐 */ } }

let rec = null, hold = null, cables = [], helis = [], hoists = [], helisReady = null, lastPark = null, lastNet = null, myPos = null, myFix = null;
let manifest = { tiles: [], sources: {} }, index = [], indexReady = null, map = null, loaded = {}, tileSet = new Set();
let offlineTiles = false, missingTiles = false, stopGps = null, searchSeq = 0, cardSeq = 0;
let shown = restore(saved('sanak-layers')), drawn = { trails: [], points: [] };

function srcLine(src, kind) {
  const key = kind === 'sign' && src === 'nps' ? 'nps_sign' : src === 'nps' && kind !== 'trail' ? 'nps_scene' : DATE[src] ?? src;
  const date = manifest.sources?.[key];
  return `${esc(SRC[src] ?? src)}${date ? ` · 자료 기준일 ${esc(date)}` : ''}`;
}

function band() {
  const msgs = [];
  if (!navigator.onLine || offlineTiles) msgs.push('신호 없음 — 저장된 자료로 표시 중');
  else if (map?.simple) msgs.push('카카오 지도를 불러오지 못해 등산로만 표시 중 — 새로 고치면 다시 시도합니다');
  if (missingTiles) msgs.push('이 지역은 아직 저장되지 않았습니다');
  $('band').hidden = !msgs.length;
  $('band').textContent = msgs.join(' · ');
}

// 결과 패널이 지도를 가리는 크기(넓은 화면은 왼쪽, 좁은 화면은 아래)
function panelPad() {
  const el = $('panel');
  if (el.classList.contains('empty')) return {};
  return innerWidth >= 1024 ? { left: el.offsetWidth } : { bottom: el.offsetHeight };
}

// 카드를 띄운 뒤에 부른다. 그래야 카드에 가리지 않는 한가운데로 간다.
const go = (lat, lon, lvl) => map?.panTo(lat, lon, lvl, panelPad());

function closeLegend() { $('legend').hidden = true; $('btn-legend').setAttribute('aria-pressed', false); }
function panel() { $('panel').classList.toggle('empty', !$('results').innerHTML && !$('card').innerHTML); }
function showCard(html) { if (html) closeLegend(); map?.pickTrails([]); $('card').innerHTML = html ? `<div class="card"><button class="close" aria-label="닫기">×</button>${html}</div>` : ''; panel(); }
function showResults(html) { $('results').innerHTML = html; panel(); }

const spaced = n => n && `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}`;
function nppnRow(lat, lon) {
  return `<dt>국가지점번호</dt><dd class="big">${esc(spaced(encode(lat, lon)) || '격자 밖')}</dd>`;
}
function coordRows(lat, lon) {
  const f = formats(lat, lon);
  return `<dt>위경도</dt><dd>${f.dd}</dd><dt>도분</dt><dd>${f.dm}</dd><dt>도분초</dt><dd>${f.dms}</dd><dt class="alt" hidden>고도</dt><dd class="alt" hidden></dd>`;
}
// 카드의 고도 칸. 둘레 등산로 자료에서 어림하고, 가까운 길이 없으면 칸을 숨긴 채 둔다.
async function fillAlt(lat, lon) {
  const seq = cardSeq, near = nearestTrail(await nearbyTiles(lat, lon), lat, lon);
  if (seq !== cardSeq) return;
  altNear = near; putAlt();
}
let altNear = null, myAlt = null;
function putAlt() {
  const text = heightText(altNear, $('gps-alt') ? myAlt : null);
  if (!text) return;
  const cells = $('card').querySelectorAll('.alt');
  if (cells[1]) cells[1].textContent = text;
  cells.forEach(x => { x.hidden = false; });
}

// 카드 아래 '위치 보내기'. 누르면 휴대폰은 공유 창(문자·카톡), PC는 복사.
// team: 구조대상자 카드. 위치를 받으면 다음 일은 대원들과 함께 보는 것이라, 위치공유 링크를 보내는 버튼을 둔다.
function shareRow(team = false) {
  const msg = '<span class="share-msg" role="status"></span><pre class="preview" hidden></pre>';
  return team ? `<button class="team-link" type="button">우리 대원에게 공유하기<small>내 위치도 같이 보입니다</small></button>${msg}`
    : `<button class="share" type="button">위치 보내기</button>${msg}`;
}
// 화면의 카드에서 보낼 내용을 읽는다. 출처와 화면용 표시(data-skip)는 뺀다.
function readCard() {
  const card = $('card').querySelector('.card').cloneNode(true);
  card.querySelectorAll('[data-skip]').forEach(x => x.remove());
  const say = el => el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  return {
    title: say(card.querySelector('h2')),
    tags: [...card.querySelectorAll('.card > .tag')].map(say),
    rows: [...card.querySelectorAll('dt')].map(dt => [say(dt), say(dt.nextElementSibling)]).filter(r => r[0] !== '출처'),
  };
}
// 보냈거나 복사했으면 true, 공유 창에서 그만두면 false.
async function sendText(text, say) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  try { await navigator.clipboard.writeText(text); say('복사했습니다. 문자나 카톡에 붙여 넣으세요.'); }
  catch { say(''); return prompt('아래 내용을 복사해서 보내세요', text.replace(/\n/g, ' ')) !== null; }
  return true;
}
async function sharePlace(row) {
  const text = cardText(readCard());
  const pre = $('card').querySelector('.preview');
  pre.textContent = text; pre.hidden = false;
  await sendText(text, t => { row.textContent = t; });
}

// 구조대상자에게 위치를 묻는 문자. 내 번호는 이 기기에만 기억하고, 구조대상자 번호는 어디에도 남기지 않는다.
function askCard() {
  cardSeq++;
  const fresh = LIVE_DB && navigator.onLine ? roomId() : '';
  let id = fresh;
  showCard(`<h2>구조대상자에게 위치 요청</h2>
    <label class="ask-phone">구조대상자 번호
      <input id="ask-to" type="tel" inputmode="tel" autocomplete="off" placeholder="숫자만 입력"></label>
    <span class="tag warn" id="ask-to-bad" hidden>번호를 다시 확인하세요</span>
    <label class="ask-phone">답장 받을 내 번호 <small>(안 적어도 됩니다)</small>
      <input id="ask-phone" type="tel" inputmode="tel" placeholder="숫자만 입력" value="${esc(saved('sanak-ask-phone') ?? '')}"></label>
    <span class="tag warn" id="ask-bad" hidden>번호를 다시 확인하세요</span>
    ${live && fresh ? `<div class="ask-which" role="radiogroup"><label><input type="radio" name="ask-which" value="new" checked> 새 사건 (다른 신고)</label><label><input type="radio" name="ask-which" value="same"> 지금 보는 사건에 다시 보내기${rooms.find(r => r.id === live.id)?.place ? ` · ${esc(rooms.find(r => r.id === live.id).place)}` : ''}</label></div>` : ''}
    <p class="ask-head">보낼 내용</p><pre class="preview" id="ask-text"></pre>
    <button class="ask-send" type="button">요청 문자 보내기</button><span class="share-msg" role="status"></span>
    ${fresh ? `<p class="ask-head">통화가 자꾸 끊기면</p><p class="small">긴 문자는 안 갈 수 있습니다. 링크만 든 짧은 문자를 보내세요. 누르고 허용하면 똑같이 지도에 뜹니다.</p>
    <pre class="preview" id="ask-mini"></pre><button class="ask-short" type="button">짧은 문자로 보내기</button>` : ''}`);
  const input = $('ask-phone'), phone = () => cleanPhone(input.value), to = $('ask-to');
  const say = t => { $('card').querySelector('.share-msg').textContent = t; };
  to.addEventListener('input', () => { $('ask-to-bad').hidden = !to.value.trim() || !!cleanPhone(to.value); });
  const text = () => askText(askLink(location.href, phone(), id), !!id);
  const show = () => { $('ask-text').textContent = text(); if (id) $('ask-mini').textContent = askShort(location.href, id); $('ask-bad').hidden = !input.value.trim() || !!phone(); };
  input.addEventListener('input', show); show();
  $('card').querySelectorAll('[name=ask-which]').forEach(r => r.addEventListener('change', () => { id = r.value === 'same' && r.checked ? live?.id ?? fresh : fresh; show(); }));
  const send = body => {
    if (!$('ask-to-bad').hidden) { to.focus(); return; }
    if (!$('ask-bad').hidden) { input.focus(); return; }
    keep('sanak-ask-phone', input.value.trim());
    if (id && live?.id !== id) joinLive(id, true);
    // 휴대폰에서 번호를 적었으면 받는 사람과 내용이 채워진 문자 창을 연다.
    if (cleanPhone(to.value) && matchMedia('(pointer: coarse)').matches) {
      say('문자 창이 열리면 보내기만 누르세요.');
      location.href = smsHref(cleanPhone(to.value), body(), navigator.userAgent);
      return;
    }
    sendText(body(), say);
  };
  $('card').querySelector('.ask-send').addEventListener('click', () => send(text));
  $('card').querySelector('.ask-short')?.addEventListener('click', () => send(() => askShort(location.href, id)));
}

// 위치공유: 요청 문자를 보내면 방이 생기고, 구조대상자가 허용하면 위치가 지도에 바로 찍힌다.
let live = null;
// 이 화면이 연 사건 목록. 상황실은 여러 사건(계룡산, 서대산…)을 오가며 본다.
let kept = parseRooms(saved('sanak-rooms')), rooms = recent(kept, Date.now());      // kept: 7일이 지나 서버에서 지워야 할 것까지
const keepRooms = e => { kept = e.id ? remember(kept, e, Date.now()) : forget(kept, e.gone); rooms = recent(kept, Date.now()); keep('sanak-rooms', JSON.stringify(kept)); };
// 상황 종료를 깜빡한 사건은 7일이 지나면 저절로 지운다. 앱을 열 때와, 계속 켜 두는 상황실 기기를 위해 한 시간마다.
const sweepRooms = async () => { const gone = await sweep(kept, Date.now(), id => room(LIVE_DB, id)); gone.forEach(id => keepRooms({ gone: id })); if (gone.length && !live) drawLive(); };
const hhmm = ts => { const t = new Date(ts); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
// 사건 이름: 구조대상자 가까운 산과 읍면. 처음 위치가 왔을 때 한 번 정한다.
async function placeOf(p) {
  // 가까운 봉우리 자료에 산 이름이 있으면 그 산, 없으면 3km 안의 '○○산', 그것도 없으면 봉우리 이름.
  let best = null, d = 5, hill = null, h = 3;
  for (const e of index) if (e[1] === 'peak' && e[2]) {
    const k = away(p.lat, p.lon, e[2], e[3]).m / 1000;
    if (k < d) { d = k; best = e; }
    if (k < h && /산$/.test(e[0])) { h = k; hill = e; }
  }
  const mtn = best ? String(best[4] || '').split('_')[0] || hill?.[0] || best[0] : '';
  const region = map ? (await map.regionName(p.lat, p.lon).catch(() => '')).split(' ').slice(1, 3).join(' ') : '';
  return [mtn && `${mtn} 부근`, region].filter(Boolean).join(' · ');
}
function joinLive(id, make = false) {
  leaveLive();
  let me = kept.find(r => r.id === id)?.me ?? '';
  if (!me) try { const s = JSON.parse(saved('sanak-live')); if (s.id === id) me = s.me; } catch { /* 처음 */ }
  keepRooms({ id, me });
  const l = live = { id, me, room: room(LIVE_DB, id), state: null, open: !make, down: false, show: true, share: null, say: () => {}, close: null, seen: null, card: -1 };
  keep('sanak-live', JSON.stringify({ id, me: l.me }));
  l.tick = setInterval(() => { if (!l.open) openRoom(l); else if (!l.close) listen(l); l.share?.tick(); drawLive(); }, 15000);
  if (make) openRoom(l); else listen(l);
  drawLive();
}
// 방을 만든다. 답만 못 받았을 수도 있으니, 실패하면 이미 있는지 본다.
async function openRoom(l) {
  try { await l.room.open(); l.open = true; } catch { l.open = !!await l.room.read().catch(() => null); }
  if (l !== live) return;
  l.down = !l.open;
  if (l.open && !l.close) listen(l);
  drawLive();
}
function listen(l) {
  l.close = l.room.watch({
    onChange(state) {
      if (l !== live) return;
      l.down = false; l.state = state;
      if (!state) { keepRooms({ gone: l.id }); leaveLive('상황이 종료되어 위치공유가 끝났습니다. 서버의 위치는 지워졌습니다.'); return; }
      const { person } = people(state, l.me);
      if (l.share && clash(state, l.me)) renumber(l);
      if (person && !rooms.find(r => r.id === l.id)?.place) placeOf(person).then(place => { if (place) { keepRooms({ id: l.id, place }); if (l === live) drawLive(); } });
      if (person && asking() && l.show) { l.show = false; go(person.lat, person.lon, roughLevel(person.acc)); }   // 묻는 동안에도 지도는 그 자리로
      if (person && !est && !asking() && (l.show || l.card === cardSeq && away(person.lat, person.lon, l.seen.lat, l.seen.lon).m > 30)) showPerson(person, l.show);
      drawLive();
    },
    onDown(closed) { if (l !== live) return; l.down = true; if (closed) { l.close?.(); l.close = null; } drawLive(); },
  });
}
function leaveLive(note = '') {
  if (live) { live.close?.(); clearInterval(live.tick); live.share?.stop(false); if (note) keep('sanak-live', ''); }
  live = null; map?.setLive([]); drawLive(note);
  if (note && parseTeam(location.hash)) history.replaceState(null, '', location.pathname);
}
function showPerson(p, move) {
  const t = new Date(p.ts), l = live;
  if (l.show) navigator.vibrate?.([80, 60, 80]);
  l.show = false; l.seen = p;
  if (move) { map?.clearPins(); showResults(''); }
  pointCard(p.lat, p.lon, '구조대상자', `<span class="tag ${p.acc > 100 ? 'warn' : 'ok'}">위치공유 · 오차 약 ${Math.round(p.acc)}m · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')} 기준</span>${rough(p.acc) ? '<p class="rough" data-skip>위치가 정확하지 않습니다. 지도의 <b>붉은 원 안</b> 어딘가일 가능성이 큽니다. 전화로 주변에 보이는 것을 물어보세요.</p>' : ''}`, true, rough(p.acc))
    .then(() => { if (l === live) { drawLive(); if (move) go(p.lat, p.lon); } });
  l.card = cardSeq;
  go(p.lat, p.lon, move ? roughLevel(p.acc) : undefined);
}
// 내 위치 공유를 시작한다. 번호는 ID에 들어 있어서, 한 번 받으면 멈췄다 다시 켜도 같은 번호를 쓴다(다른 팀이 가져가지 않았으면).
function startShare(l) {
  l.me = memberId(nextNumber(l.state, l.me));
  keepRooms({ id: l.id, me: l.me });
  const me = l.me, mine = () => live === l && l.me === me && $('live-mine');
  l.share = sharer(navigator.geolocation, {
    put: f => { l.fix = f; return l.room.put(`team/${me}`, { ...f, name: saved('sanak-team-name') ?? '' }); }, clear: () => l.room.remove(`team/${me}`),
    onFix: f => { myPos = { lat: f.lat, lon: f.lon }; map?.setMe(f.lat, f.lon); },
    onStatus: (t, stopped) => { if (l.me !== me) return; l.say(t); if (stopped) { l.share = null; keepOn(l); drawLive(); if (mine()) { $('live-mine').setAttribute('aria-pressed', false); $('live-mine').textContent = '내 위치도 공유하기'; } } },
    onState: s => { if (s === 'sent') l.close?.now?.(); if (l.me === me) { l.say(s === 'sent' ? `내 위치를 보냈습니다. 지도에 '${teamName(saved('sanak-team-name')) || defaultName(people(l.state, me).me || numberOf(me))}'(으)로 나옵니다.` : '내 위치를 아직 못 보냈습니다. 계속 다시 보냅니다.'); drawLive(); } },
  });
  keepOn(l);
}
// 내 기본 이름: 이미 번호를 받았으면 그 번호, 아니면 공유를 켜면 받을 번호.
const myDefault = () => defaultName(live ? people(live.state, live.me).me || nextNumber(live.state, live.me) : 1);
// 다른 팀과 같은 번호를 동시에 받았으면 내 것을 지우고 새 번호로 다시 올린다.
async function renumber(l) {
  const s = l.share; l.share = null;
  await s.stop(true).catch(() => {});
  if (live === l) { startShare(l); drawLive(); }
}
const liveLine = () => {
  const { person, team, me } = people(live.state, live.me), now = Date.now();
  const what = person ? `구조대상자 ${ago(person.ts, now)} · 오차 약 ${Math.round(person.acc)}m` : live.open ? '구조대상자 위치를 기다리는 중' : '위치공유 준비 중';
  return { person, text: live.down ? `연결 안 됨 · ${person ? what : '다시 잇는 중'}` : what + (team.length ? ` · ${team.map(t => t.label).join('·')}` : '') + (live.share && me ? ` · 나는 ${teamName(saved('sanak-team-name')) || defaultName(me)}` : '') };
};
function drawLive(note = '') {
  const bar = $('live');
  if (!live) {
    bar.hidden = !note && !rooms.length; bar.className = 'live';
    if (note) bar.textContent = note + (rooms.length ? ` 남은 사건 ${rooms.length}건은 눌러서 고르세요.` : ''); else bar.innerHTML = `<b>위치공유</b><span>진행 중인 사건 ${rooms.length}건 · 눌러서 고르기</span><i aria-hidden="true">›</i>`;
    return;
  }
  const { person, text } = liveLine(), now = Date.now(), { team } = people(live.state, live.me);
  bar.hidden = false; bar.innerHTML = `<b>위치공유${rooms.length > 1 ? ` ${rooms.length}건` : ''}</b><span>${esc(text)}</span><i aria-hidden="true">›</i>`;
  bar.className = `live${live.down ? ' down' : person ? ' on' : ''}`;
  map?.setLive([...team.map(p => ({ ...p, person: false, color: p.color, old: stale(p.ts, now), label: `${p.label} · ${ago(p.ts, now)}` })),
    ...(person ? [{ ...person, person: true, ring: rough(person.acc) ? person.acc : 0, old: stale(person.ts, now), label: `구조대상자 · ${ago(person.ts, now)}` }] : [])]);
  const line = $('live-line');
  if (line) { line.textContent = text; $('live-person').hidden = !person; }
}
// 진행 중인 사건 목록. 보고 있는 사건은 표시하고, 나머지는 서버에 한 번 물어 끝난 것은 뺀다.
function roomList() {
  if (!rooms.length || rooms.length === 1 && rooms[0].id === live?.id) return '';
  return `<div class="rooms"><b>진행 중인 사건 ${rooms.length}건</b><ul>${rooms.map(r => `<li><button type="button" data-room="${r.id}"${r.id === live?.id ? ' aria-current="true"' : ''}>
    <strong>${esc(r.place || '구조대상자 위치 기다리는 중')}</strong><small><span>${hhmm(r.at)} 요청</span><span class="rs">${r.id === live?.id ? '지금 보는 사건' : '확인 중…'}</span></small></button></li>`).join('')}</ul></div>`;
}
function bindRooms() {
  const seq = cardSeq;
  $('card').querySelectorAll('[data-room]').forEach(b => {
    const id = b.dataset.room;
    b.addEventListener('click', () => { if (id !== live?.id) { joinLive(id); liveCard(); } });
    if (id === live?.id) return;
    room(LIVE_DB, id).read().then(async s => {
      if (seq !== cardSeq) return;
      if (!s) { keepRooms({ gone: id }); b.closest('li')?.remove(); drawLive(); return; }
      const { person } = people(s, '');
      b.querySelector('.rs').textContent = person ? `구조대상자 ${ago(person.ts, Date.now())}` : '구조대상자 위치 기다리는 중';
      if (person && !rooms.find(r => r.id === id)?.place) { const place = await placeOf(person); if (place) { keepRooms({ id, place }); b.querySelector('strong').textContent = place; } }
    }, () => { if (seq === cardSeq) b.querySelector('.rs').textContent = '연결 안 됨'; });
  });
}
// 출동대원에게 위치공유 링크를 보낸다. 링크를 열면 같은 사건을 함께 본다.
async function sendTeam(say) {
  const l = live;
  if (!l || !await sendText(`[산악길라잡이] 구조대상자 위치공유\n링크를 열고 '방에 들어가기'를 누르면 구조대상자와 서로의 위치가 보입니다. 출동대원만 보세요.\n${teamLink(location.href, live.id)}`, say)) return;
  // 보낸 대원의 위치도 같이 보이게 한다. 상황실처럼 한 번 끈 기기에서는 켜지 않는다.
  if (l === live && !l.share && !saved('sanak-share-off')) { startShare(l); drawLive(); }
}
async function stopShare(l, say = () => {}) {
  const s = l.share; l.share = null; keepOn(l); drawLive();
  await s?.stop(true).then(() => { l.close?.now?.(); say('내 위치를 지웠습니다.'); drawLive(); }, () => say('신호가 약해 마지막 위치를 지우지 못했습니다.'));
}
// 내 위치를 보내던 중이었는지 적어 둔다. 앱을 다시 열면 이어서 들어갈지 물어본다.
const keepOn = l => keep('sanak-live', JSON.stringify({ id: l.id, me: l.me, on: !!l.share }));
// 링크로 들어온 대원에게 먼저 묻는다: 서로의 위치를 같이 볼지, 보기만 할지.
const asking = () => !!$('card').querySelector('.join-go');
function joinCard() {
  const l = live;
  stopEst(); cardSeq++;
  showCard(`<h2>구조대상자 위치공유</h2>
    <button type="button" class="join-go">방에 들어가기<small>내 위치도 대원들에게 보입니다</small></button>
    <button type="button" class="join-look">내 위치 없이 보기만 하기</button>`);
  const enter = on => {
    if (l !== live) return;
    if (on) { keep('sanak-share-off', ''); if (!l.share) startShare(l); } else { keep('sanak-share-off', '1'); keepOn(l); }
    const { person } = people(l.state, l.me);
    if (person) showPerson(person, true); else liveCard();
    drawLive();
  };
  $('card').querySelector('.join-go').addEventListener('click', () => enter(true));
  $('card').querySelector('.join-look').addEventListener('click', () => enter(false));
}
function liveCard() {
  stopEst(); cardSeq++;
  if (!live) { showCard(`<h2>위치공유</h2>${roomList() || '<p>진행 중인 사건이 없습니다.</p>'}`); bindRooms(); return; }
  const on = () => !!live?.share;
  showCard(`<h2>위치공유</h2>${roomList()}<p id="live-line"></p>
    <div class="live-acts"><button type="button" id="live-person" hidden>구조대상자 위치 보기</button>
    <button type="button" id="live-team">우리 대원에게 공유하기</button>
    <button type="button" id="live-end">상황 종료 · 위치 모두 지우기</button></div>
    <span class="share-msg" role="status"></span>
    <details class="live-more"><summary>더보기</summary><div class="live-acts">
    <button type="button" id="live-mine" aria-pressed="${on()}">${on() ? '내 위치 공유 멈추기' : '내 위치도 공유하기'}</button>
    <button type="button" id="live-text">좌표만 글자로 보내기</button>
    <form class="live-name" id="live-name"><label>지도에 나올 내 이름 <input id="live-name-in" maxlength="12" autocomplete="off" placeholder="${esc(myDefault())}" value="${esc(teamName(saved('sanak-team-name')) || myDefault())}"></label><button type="submit">이름 바꾸기</button></form></div>
    <p class="small">화면이 켜져 있는 동안 3분마다 새 위치를 보냅니다. 10분 넘게 새 위치가 없으면 회색으로 바뀝니다. 링크를 받은 사람은 모두 위치를 볼 수 있으니 출동대원에게만 보내세요.</p></details>`);
  const say = live.say = t => { const m = $('card').querySelector('.share-msg'); if (m && $('live-line')) m.textContent = t; };
  bindRooms();
  $('live-person').addEventListener('click', () => { const { person } = people(live?.state, live?.me); if (person) showPerson(person, true); });
  $('live-mine').addEventListener('click', async () => {
    const l = live;
    if (!l) return;
    if (l.share) { keep('sanak-share-off', '1'); const gone = stopShare(l, t => say(t)); liveCard(); await gone; return; }
    keep('sanak-share-off', ''); startShare(l);
    $('live-mine').setAttribute('aria-pressed', true); $('live-mine').textContent = '내 위치 공유 멈추기';
  });
  $('live-name').addEventListener('submit', async e => {
    e.preventDefault();
    const l = live, typed = teamName($('live-name-in').value), name = typed === myDefault() ? '' : typed;
    keep('sanak-team-name', name); $('live-name-in').value = name || myDefault();
    if (l?.share && l.fix) { await l.room.put(`team/${l.me}`, { ...l.fix, name }).then(() => l.close?.now?.()).then(() => say(`이름을 바꿨습니다. 다른 대원 지도에 '${name || myDefault()}'(으)로 나옵니다.`), () => say('신호가 약해 이름을 아직 못 보냈습니다. 다음 위치와 함께 보냅니다.')); drawLive(); }
    else say(`이름을 저장했습니다. 내 위치를 공유하면 '${name || myDefault()}'(으)로 나옵니다.`);
  });
  $('live-team').addEventListener('click', () => sendTeam(say));
  $('live-text').addEventListener('click', () => {
    const { person: q } = people(live?.state, live?.me);
    if (!q) { say('구조대상자 위치가 아직 없습니다.'); return; }
    const f = formats(q.lat, q.lon);
    sendText(cardText({ title: '구조대상자', tags: [`오차 약 ${Math.round(q.acc)}m · ${hhmm(q.ts)} 기준`], rows: [['국가지점번호', spaced(encode(q.lat, q.lon))], ['위경도', f.dd], ['도분', f.dm], ['도분초', f.dms]] }), say);
  });
  $('live-end').addEventListener('click', async () => {
    const l = live;
    if (!l || !confirm('구조대상자와 대원의 위치가 서버에서 모두 지워지고, 모두의 공유가 끝납니다. 상황을 종료할까요?')) return;
    say('지우는 중…');
    try { await l.share?.stop(false); l.share = null; await l.room.end(); keepRooms({ gone: l.id }); if (l === live) { leaveLive('상황을 종료했습니다. 서버의 위치를 모두 지웠습니다.'); showCard(''); } }
    catch { say('지우지 못했습니다. 신호가 있는 곳에서 다시 눌러 주세요.'); }
  });
  drawLive();
}

// 카드 순서: 위치 → 보내기 → '가는 길' → 맨 아래 '가까운 곳'(헬기장). 누르면 두 곳이 함께 보이게 지도를 맞춘다.
// 산림청 '시종점'은 등산로 조각의 끝점이라 능선 위에도 있다. 산 입구로 안내하지 않는다.
const nearBox = '<div class="near ways" id="ways"><h3>가는 길</h3><p>주차장에서 걷는 길을 찾는 중…</p></div>', padBox = '<div class="near wait" id="near">가까운 헬기장을 찾는 중…</div>';
async function fillNear(lat, lon, vague = false) {
  const seq = cardSeq;
  if (!vague) fillAlt(lat, lon);   // 오차가 크면 고도도 믿을 수 없다
  await helisReady;
  const hz = hoistsNear(hoists, lat, lon);
  const pads = [...hz.rows.map(r => ({ ...r, kind: '헬기 구조', mtn: '' })), ...nearest(helis, lat, lon, 2, 30).map(r => ({ ...r, kind: '헬기장', mtn: r.row[3] }))];
  const draw = (park, parkNote) => {
    const el = $('near');
    if (seq !== cardSeq || !el) return;
    const list = [...pads, ...park];
    el.classList.remove('wait');
    el.innerHTML = `<h3>가까운 곳 <small>직선거리</small></h3>${hz.within1km ? `<p class="hoist-sum"><b>1km 안 과거 헬기 구조 ${hz.within1km}곳</b>${hz.within1km > 3 ? ' · 가까운 3곳' : ''}</p>` : hz.rows.length ? '<p class="hoist-sum">1km 안에는 과거 헬기 구조 지점이 없습니다. 가장 가까운 곳:</p>' : ''}${list.map((r, i) => `<div class="near-row"><button type="button" data-n="${i}">
      <b>${r.kind}</b><span>${esc(plainWords(label(r.row[0], r.mtn)))}${doubt(r.row[0]) ? ` <i class="tag warn">${doubt(r.row[0])}</i>` : ''}</span><em>${esc(r.text)}</em></button>${r.kind === '헬기장' || r.kind === '헬기 구조' ? '' : `<a href="${esc(driveLink(plainWords(label(r.row[0], r.mtn)), r.row[1], r.row[2]))}" target="_blank" rel="noopener noreferrer" aria-label="${r.kind}까지 카카오맵 길찾기">길찾기</a>`}</div>`).join('')}${parkNote ? `<div class="none"><b>주차장</b><span>${parkNote}</span></div>` : ''}
      ${pads.some(r => r.kind === '헬기장') ? '' : '<p>30km 안에 자료에 있는 헬기장이 없습니다.</p>'}
      ${pads.some(r => r.kind === '헬기 구조') ? '<p>헬기 구조는 과거에 호이스트 구조를 했던 곳입니다. 지금도 된다는 뜻은 아닙니다. 최종 판단은 조종사와 지상팀이 합니다.</p>' : ''}
      <p>헬기장은 대부분 2016년 자료입니다. 지금 내릴 수 있는지는 항공대에 확인하세요.</p>`;
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const r = list[Number(b.dataset.n)];
      if (!map) return;
      map.clearPins(); map.pin(lat, lon, '여기', false, dropper(lat, lon)); map.pin(r.row[1], r.row[2], `${r.kind} ${r.text}`, false, placeDropper(lat, lon));
      map.fit([[lat, lon], [r.row[1], r.row[2]]], panelPad());
    }));
  };
  draw([], '');
  // 걸어가며 자꾸 새로 그릴 때 카카오에 매번 묻지 않도록 300m 안에서는 앞의 답을 쓴다.
  if (!lastPark || away(lat, lon, lastPark.lat, lastPark.lon).m > 300) {
    const rows = navigator.onLine && map ? await map.parking(lat, lon) : [];
    lastPark = rows.length ? { lat, lon, rows } : null;
  }
  if (seq !== cardSeq) return;
  const tiles = await nearbyTiles(lat, lon);
  if (seq !== cardSeq) return;
  const key = Object.keys(tiles).sort().join();
  if (lastNet?.key !== key) lastNet = { key, net: network([...new Map(Object.values(tiles).flatMap(x => x.trails).map(t => [t.id, t])).values()]) };
  const begins = Object.values(tiles).flatMap(x => x.points).filter(p => p.kind === 'entrance')
    .map(p => [/주차장/.test(p.name) ? `${p.mtn || ''} 주차장`.trim() : `${(p.mtn || '').split('_')[0]} 등산로 출발점`.trim(), p.lat, p.lon, 'start']);
  const to = { lat, lon }, lots = lastPark ? apart(lastPark.rows, lat, lon, 15, 300).map(r => r.row) : [];
  // 찻길이 상대 가까이까지 나 있으면 그 끝에서 걷는 길을 더한다. 차 출발지는 길이 있는 아무 곳이면 된다.
  // 같은 물음에 등산로 출발점도 넣어, 차가 못 가는 산속 출발점을 뺀다. 가까운 주차장(lots[0])은 답이 제대로 오는지 보는 기준이다.
  const base = lots.at(-1), from = base ? { lat: base[1], lon: base[2] } : myPos;
  let starts = apart(begins, lat, lon, 15, 300).map(r => r.row), list, car = null;
  for (let turn = 0; ; turn++) {
    list = walkable(lastNet.net, lots, to, starts);
    const asked = list.map(r => r.row).filter(r => r[3] === 'start' && !r[4]);
    if (turn === 3 || !NAVI_PROXY || !navigator.onLine || !from || turn && !asked.length) break;
    const goals = [...asked, ...turn ? [] : [['', lat, lon]], ...lots.length > 1 ? [lots[0]] : []];
    const got = await carTimes(NAVI_PROXY, from, goals.map(row => ({ row })), 6000);
    if (seq !== cardSeq) return;
    if (!got) break;
    if (!turn) car = got[asked.length];
    starts = [...byRoad(asked, got), ...starts.filter(s => !asked.includes(s))];
  }
  const road = roadEnd(lastNet.net, car, to);
  if (road) list.splice(0, list.length, road, ...list.filter(r => r.w.reached).slice(0, 4));
  // 3번: OSM 길로 가장 빨리 걸어 들어가는 곳. 산속에서 끊긴 길이 많아 차가 닿는 것을 확인한 곳만 쓴다.
  if (NAVI_PROXY && navigator.onLine && from) {
    const tries = osmStarts(lastNet.net, to);
    const got = await Promise.all([tries.slice(0, 5), tries.slice(5)].map(async part => {
      const cars = part.length ? await carTimes(NAVI_PROXY, from, part.map(row => ({ row })), 6000) : null;
      return cars ? byRoad(part, cars) : [];
    }));
    if (seq !== cardSeq) return;
    const osm = walkable(lastNet.net, got.flat().filter(r => r[4]).map(r => r.slice(0, 3)), to).find(r => r.w.reached && r.w.ids.some(id => id.startsWith('o:')));
    if (osm) list.splice(4, list.length, { ...osm, row: [...osm.row, 'osm', true] });
  }
  // 차 시간은 한 번에 다섯 곳까지만 물을 수 있어, 케이블카를 넣으면 걷는 곳 하나를 줄인다.
  const find = async q => (await map.places(q, lat, lon)).map(p => [p.name, p.lat, p.lon]);
  const live = map && navigator.onLine ? await Promise.race([askedCables(find, lat, lon).catch(() => []), new Promise(res => setTimeout(res, 3000, []))]) : [];
  if (seq !== cardSeq) return;
  const cable = cableWays(lastNet.net, [...cables, ...live].filter(c => away(lat, lon, c[3], c[4]).m < 8000), to).sort((a, b) => a.w.min - b.w.min)[0];
  if (cable) {
    const walks = list.filter(r => r.w.reached), osm = walks.filter(r => r.row[3] === 'osm');
    list = [...walks.filter(r => r.row[3] !== 'osm').slice(0, 4 - osm.length), cable, ...osm];
  }
  // 걷는 길로 이어지는 주차장이 없어도 가까운 주차장은 알려 준다.
  if (!list.length && lastPark) draw(apart(lastPark.rows, lat, lon, 2, 1000).map(r => ({ ...r, kind: '주차장' })));
  await fillWays(seq, list, lat, lon);
}

// 차 + 도보로 빠른 두 길. 누르면 걷는 길을 지도에 굵게 칠한다.
async function fillWays(seq, list, lat, lon) {
  const draw = (cars, note) => {
    const el = $('ways');
    if (seq !== cardSeq || !el) return;
    const two = rank(list, cars);
    el.innerHTML = `<h3>가는 길 <small>${cars ? '차 + 도보' : '차에서 내려 걷는 시간'}</small></h3>${two.map((r, i) => `<div class="near-row"><button type="button" data-n="${i}" aria-pressed="false">
      <b class="no">${i + 1}</b><span><strong>${esc(r.row[0])}</strong><small>${esc(wayText(r))}</small></span><em>${r.w.reached ? (r.total ? `${r.total}분` : spend(r.w.min)) : '끊김'}</em></button><a href="${esc(driveLink(r.row[0], r.row[1], r.row[2]))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(r.row[0])}까지 카카오맵 길찾기">길찾기</a></div>${isStart(r) ? `<button type="button" class="look" data-at="${i}">${r.row[3] === 'road' ? '군부대·차단기로 막힌 길일 수 있음 · 위성으로 보기' : r.row[4] ? '주차장 아님 · 주차위치 위성으로 보기' : '차로 갈 수 있는지 확인 필요 · 위성으로 보기'}</button>` : ''}${r.tel ? `<a class="look" href="tel:${esc(r.tel)}">운행 확인 전화 ${esc(r.tel)}</a>` : ''}`).join('')
      || '<p>주차장에서 여기까지 이어지는 등산로를 못 찾았습니다.</p>'}${note}${two.length ? '<p data-skip>도보는 보통 걸음보다 1.2배 빠른 구조대 걸음 기준입니다. 누르면 지도에 길을 칠합니다.</p>' : ''}`;
    el.querySelectorAll('button[data-n]').forEach(b => b.addEventListener('click', () => {
      el.querySelectorAll('button[data-n]').forEach(x => x.setAttribute('aria-pressed', x === b));
      showWay(two[Number(b.dataset.n)], lat, lon);
    }));
    el.querySelectorAll('button.look').forEach(b => b.addEventListener('click', () => {
      const { row } = two[Number(b.dataset.at)];
      satellite(true); map?.clearPins(); map?.pin(row[1], row[2], row[0], false, dropper(lat, lon) ?? placeDropper(lat, lon)); go(row[1], row[2], 1);
    }));
    el.querySelector('.my-pos')?.addEventListener('click', e => {
      e.currentTarget.textContent = '내 위치를 찾는 중…';
      navigator.geolocation.getCurrentPosition(p => { myPos = { lat: p.coords.latitude, lon: p.coords.longitude }; fillWays(seq, list, lat, lon); },
        () => draw(null, '<p>내 위치를 못 받아 차 시간은 뺐습니다.</p>'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  };
  const here = myPos && away(myPos.lat, myPos.lon, lat, lon).m < 300;
  if (!list.length || !NAVI_PROXY || here) { draw(null, ''); return; }
  if (!myPos) { draw(null, '<button type="button" class="my-pos">내 위치에서 차 시간까지 더하기</button>'); return; }
  draw(null, '<p>차 시간을 묻는 중…</p>');
  const cars = await carTimes(NAVI_PROXY, myPos, list);
  draw(cars, cars ? '' : '<p>차 시간을 못 받아 걷는 시간만 보여 줍니다.</p>');
}

function showWay(r, lat, lon) {
  if (!map) return;
  const { path } = r.w, end = path.at(-1);
  map.clearPins(); map.pin(r.row[1], r.row[2], r.row[0], false, placeDropper(lat, lon)); map.pin(lat, lon, '여기', false, dropper(lat, lon));
  if (r.top) map.pin(...r.top, '내리는 곳');
  map.pickTrails([{ coords: path }]);
  map.link([r.row[1], r.row[2]], [path[0][1], path[0][0]]);
  map.link([lat, lon], [end[1], end[0]]);
  map.fit([[lat, lon], [r.row[1], r.row[2]], ...path.map(([x, y]) => [y, x])], panelPad());
}

// 위치추정: 출발한 곳을 검색하거나 1초 눌러 찍고 출발 시각을 넣으면 지금쯤 있을 구간을 칠한다.
// est가 있는 동안은 길게 누르기와 지점 누르기가 출발점 찍기가 된다.
let est = null, estSeq = 0;
function stopEst() {
  if (!est) return;
  clearInterval(est.tick); est = null; estSeq++;
  $('btn-est').setAttribute('aria-pressed', false); $('hold-hint').hidden = true;
}
function startEst() {
  stopEst(); cardSeq++;
  est = { start: null, time: '', goal: '', out: null, pick: 'start', course: null, back: false, from: 0, peaks: [], net: null, flood: null, points: [], words: {}, open: '', found: null, more: [], tick: setInterval(() => estResult(false), 60000) };
  $('btn-est').setAttribute('aria-pressed', true);
  map?.clearPins(); showResults(''); estCard();
}
// 한 칸: 고르기 전이면 검색 칸과 찾은 목록, 고른 뒤에는 이름과 '바꾸기'.
function estStep(slot, no, title, hint, name) {
  if (name && est.open !== slot) return `<div class="step done"><b class="no">${no}</b><span>${title}: <strong>${esc(name)}</strong></span><button type="button" class="est-change" data-slot="${slot}">바꾸기</button></div>`;
  const f = est.found?.slot === slot ? est.found : null;
  return `<form class="est-find" data-slot="${slot}"><p class="step"><b class="no">${no}</b><label>${title} <input id="est-q-${slot}" type="search" enterkeyhint="search" autocomplete="off" placeholder="${hint}" value="${esc(est.words[slot] ?? '')}"></label><button type="submit">찾기</button></p>
    ${f ? `<p class="est-say" role="status">${esc(f.say)}</p><ul class="est-list">${f.rows.map((r, i) => `<li><button type="button" data-i="${i}"><strong>${esc(r.name)}</strong><small>${esc(r.note)}</small></button></li>`).join('')}</ul>`
      : `<p class="est-say">${slot === 'goal' ? est.start ? '모르면 비워 두세요' : '출발한 곳을 먼저 고르세요' : '지도에서 1초 눌러 찍어도 됩니다'}</p>`}</form>`;
}
function estCard() {
  // 종주코스는 가끔만 쓰므로 맨 아래에 두고, 고르면 맨 위에서 보인다.
  const pick = `<p class="step"><label>종주코스 <select id="est-course"><option value="">아님</option>${COURSES.map((c, i) => `<option value="${i}"${c === est.course ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></p>`;
  const goal = est.peaks.find(p => p.name === est.goal), typing = $('card').contains(document.activeElement) && document.activeElement.id?.startsWith('est-q-') ? document.activeElement : null;
  showCard(`<h2>위치추정</h2>
    <div id="est-out" role="status"></div>
    ${est.course ? pick : ''}
    ${est.course ? `<p class="step done"><b class="no">1</b><label>출발한 곳 <select id="est-from">${plan(est.course, est.back).all.slice(0, -1).map((p, i) => `<option value="${i}"${i === est.from ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label></p>
    <div class="ago"><button type="button" id="est-back">내려올 곳: ${esc(est.out.name)} · 반대로 바꾸기</button></div>` : ''}
    ${est.course ? '' : estStep('start', 1, '출발한 곳', '절·주차장·산·면 이름', est.start?.name)}
    <p class="step"><b class="no">2</b><label>출발 시각 <input id="est-time" type="time" value="${esc(est.time)}"></label></p>
    <div class="ago">${[1, 2, 3, 4].map(h => `<button type="button" data-h="${h}">${h}시간 전</button>`).join('')}</div>
    ${est.course ? '' : `${estStep('goal', 3, '가려던 곳', '봉우리 이름', goal && `${plainWords(goal.name)} (보통 ${spell(goal.min)})`)}
    ${est.pick === 'out' || est.out ? estStep('out', 4, '내려올 곳', '절·주차장·산·면 이름', est.out?.name) : '<p class="step"><b class="no">4</b><span>내려올 곳: <strong>출발한 곳으로 되돌아옴</strong></span></p>'}
    <div class="ago"><button type="button" id="est-way">${est.pick === 'out' || est.out ? '되돌아오는 코스로 바꾸기' : '다른 곳으로 넘어가는 코스'}</button></div>${pick}`}`);
  if (typing) { const el = $(typing.id); el?.focus(); }
  $('card').querySelectorAll('form.est-find').forEach(f => {
    const slot = f.dataset.slot, box = f.querySelector('input');
    box.addEventListener('input', () => { est.words[slot] = box.value; });
    f.addEventListener('submit', e => { e.preventDefault(); box.blur(); estFind(slot, box.value.trim()); });
  });
  $('card').querySelectorAll('.est-change').forEach(b => b.addEventListener('click', () => {
    est.open = b.dataset.slot; est.found = null;
    if (est.open !== 'goal') est.pick = est.open;
    estCard(); $(`est-q-${est.open}`)?.focus();
  }));
  $('card').querySelectorAll('.est-list button').forEach(b => b.addEventListener('click', () => estChoose(est.found.rows[Number(b.dataset.i)])));
  const time = $('est-time');
  time.addEventListener('change', () => { est.time = time.value; estLoad(); });
  $('est-way')?.addEventListener('click', () => {
    if (est.pick === 'out' || est.out) { est.pick = 'start'; est.out = null; estPins(); } else est.pick = 'out';
    est.open = ''; est.found = null; est.words.out = '';
    estCard();
  });
  $('est-course').addEventListener('change', e => {
    Object.assign(est, { course: COURSES[e.target.value] ?? null, back: false, from: 0, goal: '', pick: 'start', start: null, out: null, words: {}, open: '', found: null });
    estCourse(); $('panel').scrollTop = 0;
  });
  $('est-from')?.addEventListener('change', e => { est.from = Number(e.target.value); estCourse(); });
  $('est-back')?.addEventListener('click', () => { est.back = !est.back; est.from = 0; estCourse(); });
  $('card').querySelectorAll('.ago button[data-h]').forEach(b => b.addEventListener('click', () => {
    const d = new Date(Date.now() - Number(b.dataset.h) * 3600000);
    est.time = time.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    estLoad();
  }));
  estResult();
}
const spell = min => { const m = Math.round(min); return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`; };
// 고른 종주코스의 출발·도착을 찍고 코스 전체가 보이게 한다.
function estCourse() {
  map.clearPins(); map.pickTrails([]);
  if (!est.course) { estSeq++; estCard(); return; }
  const p = plan(est.course, est.back, est.from);
  Object.assign(est, { start: { ...p.start, fixed: true }, out: { ...p.out, fixed: true }, via: p.via });
  $('hold-hint').hidden = true; estPins();
  map.fit(p.all.map(x => [x.lat, x.lon]), panelPad());
  estLoad();
}
function estPins() {
  if (!map) return;
  map.clearPins();
  if (est.start) map.pin(est.start.lat, est.start.lon, '출발');
  if (est.out) map.pin(est.out.lat, est.out.lon, '내려올 곳');
}
// 지도에서 누른 곳을 출발점(또는 내려올 곳)으로 삼는다.
function estPlace(lat, lon, name) {
  if (est.course) Object.assign(est, { course: null, out: null });      // 지도를 누르면 직접 찍기로 돌아간다
  est[est.pick] = { lat, lon, name: name || '', fixed: !!name };
  est.pick = 'start'; est.open = ''; est.found = null; $('hold-hint').hidden = true;
  estPins(); estLoad();
}
// 이름이나 주소로 찾기. 가려던 곳은 출발한 곳에서 걸어갈 수 있는 봉우리 안에서만 찾는다.
let findSeq = 0;
async function estFind(slot, text) {
  const seq = ++findSeq, job = est, show = (say, rows = []) => { if (est === job && seq === findSeq) { est.found = { slot, say, rows }; estCard(); } };
  if (slot === 'goal') {
    if (!est.start) return show('출발한 곳을 먼저 고르세요');
    let hit = text ? goals(est.peaks, text) : est.peaks.slice(0, 12);
    // 우리 자료에 그 이름이 없으면(대둔산 마천대) 카카오에서 찾아, 등산로로 닿는 곳만 쓴다.
    if (text && !hit.some(p => !p.like) && map && navigator.onLine && est.flood) {
      show('찾는 중…');
      const { net, start, flood: f } = est;
      const got = await Promise.race([map.places(text, start.lat, start.lon).catch(() => []), new Promise(res => setTimeout(res, 4000, []))]);
      if (est !== job || seq !== findSeq) return;
      const more = finds(text, [], got, [], start).filter(r => r.name.replace(/\s/g, '').includes(text.replace(/\s/g, ''))).map(r => ({ ...r, kind: 'landmark' }));
      const near = reachable(net, start, more, f).slice(0, 8);
      if (near.length) { est.more = [...est.more, ...more.filter(m => near.some(n => n.name === m.name && n.lat === m.lat))]; est.peaks = [...est.peaks, ...near.filter(n => !est.peaks.some(p => p.name === n.name))]; hit = near; }
    }
    const rows = (hit.length ? hit : est.peaks.slice(0, 12)).map(p => ({ ...p, goal: p.name, name: plainWords(p.name), note: `출발한 곳에서 보통 ${spell(p.min)}` }));
    return show(!rows.length ? '출발한 곳에서 걸어갈 수 있는 봉우리를 찾지 못했습니다' : hit.length ? '눌러서 고르세요' : `걸어갈 수 있는 곳 가운데 '${text}' 이름이 없습니다. 아래는 가까운 곳입니다`, rows);
  }
  if (!text) return show('이름을 적어 주세요');
  show('찾는 중…');
  if (!index.length) await indexReady;
  const mine = await whereAmI(), from = mine ?? map?.center(), at = from;
  const wait = p => Promise.race([p.catch(() => []), new Promise(res => setTimeout(res, 4000, []))]);
  const [places, regions] = map && navigator.onLine ? await Promise.all([wait(map.places(text, at.lat, at.lon)), isPlaceName(text) ? wait(map.regions(text)) : []]) : [[], []];
  const rows = finds(text, index, places, regions, from).map(r => ({ ...r, note: [r.addr, r.area ? '누르면 근처 입구가 나옵니다' : '', from ? away(from.lat, from.lon, r.lat, r.lon).text : ''].filter(Boolean).join(' · ') }));
  // 우리 자료의 산은 주소가 없어 어느 고장인지 채운다.
  if (map) await Promise.race([Promise.all(rows.filter(r => !r.addr && r.area === 'peak').slice(0, 8).map(async r => { const a = await map.regionName(r.lat, r.lon).catch(() => ''); if (a) r.note = `${a.split(' ').slice(0, 3).join(' ')} · ${r.note}`; })), new Promise(res => setTimeout(res, 2000))]);
  show(rows.length ? `눌러서 고르세요 · ${mine ? '내 위치' : '지금 보는 곳'}에서 가까운 순` : navigator.onLine ? '찾은 곳이 없습니다. 다른 이름으로 찾거나 지도에서 1초 누르세요' : '인터넷이 안 돼 산 이름만 찾을 수 있습니다', rows);
}
// 산이나 면을 누르면 그 둘레 입구를 보여 주고, 입구를 누르면 그곳으로 정한다.
async function estChoose(r) {
  const slot = est.found.slot, job = est;
  if (r.goal) { est.goal = r.goal; est.open = ''; est.found = null; estCard(); $('panel').scrollTop = 0; return; }
  if (!r.area) { est.pick = slot; estPlace(r.lat, r.lon, r.name); $('panel').scrollTop = 0; return; }
  const seq = ++findSeq;
  est.found = { slot, say: '근처 입구를 찾는 중…', rows: [] }; estCard();
  map?.fit([[r.lat - 0.04, r.lon - 0.04], [r.lat + 0.04, r.lon + 0.04]], panelPad());
  const [tiles, lots] = await Promise.all([nearbyTiles(r.lat, r.lon), navigator.onLine && map ? Promise.race([map.parking(r.lat, r.lon).catch(() => []), new Promise(res => setTimeout(res, 4000, []))]) : []]);
  if (est !== job || seq !== findSeq) return;
  const all = Object.values(tiles), rows = gates(r, all.flatMap(x => x.points), lots, all.flatMap(x => x.trails)).map(g => ({ ...g, note: g.addr }));
  est.found = { slot, say: rows.length ? `${r.name} 근처 입구입니다. 어느 쪽인지 물어보고 고르세요` : '근처에 등산로 입구가 없습니다. 다른 이름으로 찾거나 지도에서 1초 누르세요', rows };
  estCard();
}
// 걸은 시간과 내려올 곳에 맞춰 둘레 자료를 불러와 다시 계산한다.
async function estLoad() {
  if (!est.start) { estCard(); return; }
  const seq = ++estSeq, { start, out } = est, course = est.course;
  $('est-out').innerHTML = '<p>계산 중…</p>';
  const tiles = course ? Object.assign({}, ...await Promise.all(plan(course).all.map(p => nearbyTiles(p.lat, p.lon)))) : await nearbyTiles(start.lat, start.lon, reachTiles(start, elapsed(est.time), out));
  if (seq !== estSeq || !est) return;
  const all = Object.values(tiles), key = Object.keys(tiles).sort().join() + (course?.fill ? course.name : ''), points = all.flatMap(x => x.points);
  if (lastNet?.key !== key) lastNet = { key, net: network([...new Map([...all.flatMap(x => x.trails), ...fillTrails(course)].map(t => [t.id, t])).values()]) };
  const named = points.filter(p => p.name && (p.kind === 'entrance' || p.kind === 'peak'))
    .map(p => [/시종점|시점|종점/.test(p.name) ? `${(p.mtn || '').split('_')[0]} 등산로 출발점`.trim() : plainWords(p.name), p.lat, p.lon]);
  for (const p of [start, out]) if (p && !p.fixed) { const [by] = nearest(named, p.lat, p.lon, 1, 0.3); p.name = by ? `${by.row[0]} 근처` : '찍은 곳'; }
  Object.assign(est, { net: lastNet.net, points, flood: flood(lastNet.net, start) });
  est.peaks = est.flood && !course ? [...reachable(est.net, start, points, est.flood).slice(0, 80), ...reachable(est.net, start, est.more, est.flood)] : [];
  if (!est.peaks.some(p => p.name === est.goal)) est.goal = '';
  estCard();
}
// fit: 구간이 다 보이게 지도를 맞춘다(1분마다 다시 셀 때는 보던 자리를 그대로 둔다)
function estResult(fit = true) {
  const out = $('est-out');
  if (!est || !out) return;
  map?.pickTrails([]);
  if (est.start) estPins();
  const min = elapsed(est.time);
  const goal = est.peaks.find(p => p.name === est.goal) ?? null, exit = est.out;
  if (!est.start || min === null && (!est.flood || !goal && !exit)) { out.innerHTML = ''; return; }
  // 시각을 모르면(아주 오래 지난 것으로 세면) 출발한 곳에서 가려던 곳·내려올 곳까지 길 전체가 나온다.
  const g = guess(est.net, est.start, min ?? 1e6, est.course ? { via: est.via, out: exit, f: est.flood } : { goal, out: exit, f: est.flood }), leg = est.course && g ? between(g.passes, min) : null;
  if (!g && est.flood && exit) { out.innerHTML = '<p class="tag warn">두 곳이 등산로로 이어지지 않아 계산할 수 없습니다. 내려올 곳을 다른 등산로 입구로 바꿔 보세요.</p>'; return; }
  if (!g) { out.innerHTML = '<p class="tag warn">출발한 곳 1.5km 안에 등산로가 없습니다. 출발점을 다시 찍어 주세요.</p>'; return; }
  if (min === null) {
    out.innerHTML = `<p><i class="picked">분홍색</i>은 ${est.course ? '코스 전체' : '가는 길 전체'}입니다. 출발 시각을 넣으면 지금쯤 있을 구간만 남깁니다.</p>`;
    map?.pickTrails(g.parts);
    if (fit) map?.fit([[est.start.lat, est.start.lon], ...(exit ? [[exit.lat, exit.lon]] : []), ...g.parts.flatMap(t => t.coords.map(([x, y]) => [y, x]))], panelPad());
    return;
  }
  const say = { up: '올라가는 중', top: '봉우리 근처', down: '내려오는 중', way: '넘어가는 중', late: '거의 다 내려왔을 시간', back: '이미 내려왔을 시간' }[g.phase];
  const seen = [...new Set(est.points.filter(p => (p.kind === 'peak' || p.kind === 'landmark') && p.name && g.parts.length && nearestTrail([{ trails: g.parts }], p.lat, p.lon).distM < 80).map(p => plainWords(p.name)))].slice(0, 6);
  out.innerHTML = `<h3>${spell(min)} 지남${say ? ` · ${say}` : ''}</h3>
    ${g.phase === 'back' ? '<p><i class="picked">분홍색</i>은 그 길 전체입니다. 다쳐서 멈췄거나 쉬고 있을 수 있고, 길을 잃어 벗어났을 수도 있습니다.</p>' : g.parts.length ? `<p><i class="picked">분홍색</i> 길 어딘가로 봅니다. 느린 걸음부터 빠른 걸음까지 넣은 범위입니다.${g.spot ? ' <strong>지금쯤 여기</strong> 표시는 보통 걸음일 때 자리입니다.' : ''}</p>` : `<p>${g.past ? '이 시간이면 이미 산을 벗어났을 수 있습니다. 길을 잃었거나 쉬고 있을 수도 있습니다.' : '아직 등산로에 들어서기 전일 수 있습니다.'}</p>`}
    ${leg ? `<p>보통 걸음이면 <strong>${esc(leg.join(' ~ '))}</strong> 사이</p>` : ''}
    ${goal ? `<p>${esc(plainWords(goal.name))}까지 보통 ${spell(g.goalMin)}${exit ? '' : `, 갔다 오면 ${spell(g.homeMin)}`}</p>` : g.parts.length && !exit ? '<p>가려던 곳을 고르면 범위가 좁아집니다.</p>' : ''}
    ${exit ? `<p>내려올 곳까지 보통 ${spell(g.outMin)}${est.course ? ` (${g.km.toFixed(1)}km)` : ''}</p>` : ''}
    ${est.course && g.outMin > 600 ? '<p>대피소에서 잤다면 아래에서 오늘 아침 출발한 곳과 시각으로 바꾸세요.</p>' : ''}
    ${seen.length ? `<p>통화하며 물어볼 곳: <strong>${esc(seen.join(', '))}</strong></p>` : ''}
    <p class="small">보통 걸음으로 어림한 참고용입니다. 실제 위치는 위치요청이나 표지판 번호로 확인하세요.</p>`;
  if (!g.parts.length) return;
  map?.pickTrails(g.parts);
  if (g.spot) map?.pin(g.spot.lat, g.spot.lon, '지금쯤 여기(추정)', true);
  if (fit) map?.fit([[est.start.lat, est.start.lon], ...(exit ? [[exit.lat, exit.lon]] : []), ...g.parts.flatMap(t => t.coords.map(([x, y]) => [y, x]))], panelPad());
}

// 받은 링크로 열었을 때: 그 자리로 가서 찍는다.
function openLink() {
  const team = LIVE_DB && parseTeam(location.hash);
  if (team) { stopEst(); if (live?.id !== team) { joinLive(team); joinCard(); } return true; }
  const p = parseLink(location.hash);
  if (!p) return false;
  stopEst();
  const name = p.name || '받은 위치';
  map.clearPins(); map.pin(p.lat, p.lon, name);
  showResults('');
  pointCard(p.lat, p.lon, name, '<span class="tag info" data-skip>링크로 받은 위치</span>');
  go(p.lat, p.lon, 4);
  return true;
}

async function nearbyTiles(lat, lon, wide = 1) {
  const keys = keysAround(lat, lon, wide).filter(k => tileSet.has(k));
  const have = Object.fromEntries(keys.filter(k => loaded[k]).map(k => [k, loaded[k]]));
  const need = keys.filter(k => !loaded[k]);
  if (!need.length) return have;
  const cache = 'caches' in globalThis ? await caches.open('sanak-data') : null;
  return { ...have, ...(await load(need, { cache })).data };
}

// 고른 길을 분홍색으로 칠한다.
const paint = (t, tiles) => map?.pickTrails(sameRoute(t, Object.values(tiles).flatMap(x => x.trails)));

// 가장 가까운 등산로는 그 지점 둘레 조각에서만 찾는다(보던 지역의 자료를 쓰지 않는다).
async function pointCard(lat, lon, title = '선택한 지점', note = '', team = false, vague = false) {
  const seq = ++cardSeq;
  const body = trail => `<h2>${esc(title)}</h2>${note}<dl><dt>가까운 등산로</dt><dd>${trail}</dd></dl>
    <dl>${nppnRow(lat, lon)}${coordRows(lat, lon)}</dl>${shareRow(team)}${nearBox}${padBox}`;
  showCard(body('불러오는 중…'));
  const around = await nearbyTiles(lat, lon), near = nearestTrail(Object.values(around).map(x => ({ trails: x.trails.filter(t => !t.farm) })), lat, lon);
  if (seq !== cardSeq) return;
  const text = near ? `${esc(near.trail.name || near.trail.way || near.trail.mtn || '이름 없는 길')} ${vague ? '<span data-skip>' : `(${near.distM < 15 ? '길 바로 옆' : `${away(lat, lon, near.lat, near.lon).text}에 길`}) <span data-skip>`}<i class="picked">분홍색</i> · ${srcLine(near.trail.src, 'trail')}</span>`
    : '근처 자료 없음';
  showCard(body(text));
  if (near) { paint(near.trail, around); if (near.distM > 5 && !vague) map?.link([lat, lon], [near.lat, near.lon]); }
  fillNear(lat, lon, vague);
}

function trailCard(t) {
  if (est) return;          // 위치추정 중에는 길을 눌러도 추정 카드를 그대로 둔다
  if (t.kind === 'cable') return cableCard(t.cable);
  cardSeq++;
  const tags = [];
  if (t.src === 'gpx') tags.push('<span class="tag info">상세 등산로 없음(대표 코스만)</span>');
  if (t.src === 'osm') tags.push('<span class="tag info">비공식 길</span>');
  if (!t.name && t.way) tags.push('<span class="tag info">실제 길 이름이 아니라 가까운 지명으로 붙인 이름</span>');
  const time = [t.up_min && `오르막 ${t.up_min}분`, t.down_min && `내리막 ${t.down_min}분`].filter(Boolean).join(' · ');
  showCard(`<h2>${esc(t.name || t.way || t.mtn || '이름 없는 길')}</h2>${tags.join('')}<dl>
    ${t.course ? `<dt>코스</dt><dd>${esc(t.course)}</dd>` : ''}
    ${t.mtn ? `<dt>산</dt><dd>${esc(t.mtn)}</dd>` : ''}
    ${t.len_km ? `<dt>거리</dt><dd>${t.len_km} km</dd>` : ''}
    ${heightRange(t.h) ? `<dt>고도</dt><dd>${heightRange(t.h)}</dd>` : ''}
    ${time ? `<dt>시간</dt><dd>${time}</dd>` : ''}
    ${hazard(t) ? `<dt>위험(과거 조사)</dt><dd>${esc(hazard(t))}</dd>` : ''}
    <dt>출처</dt><dd>${srcLine(t.src, 'trail')}</dd></dl>`);
  paint(t, loaded);
}

function signCard(p) {
  cardSeq++;
  const tags = [];
  if (p.callable === false) tags.push('<span class="tag warn">통화 불가</span>');
  if (p.num_mismatch) tags.push('<span class="tag warn">표지판 번호가 실제 위치와 다름</span>');
  if (p.moved_reason) tags.push(`<span class="tag info">${esc(p.moved_reason)}</span>`);
  const src = p.nppn_src && p.nppn_src.replace(/\s/g, '') !== p.nppn ? `<dt>표지판에 적힌 번호</dt><dd>${esc(p.nppn_src)}${
    p.num_mismatch ? ` (그 번호 자리는 여기서 ${p.nppn_dist_m}m)` : ''}</dd>` : '';
  showCard(`<h2>${esc(p.no || '번호 없음')}</h2>${tags.join('')}<dl>
    <dt>위치명</dt><dd>${esc(plainWords(p.name))}</dd>
    ${p.org ? `<dt>관리기관</dt><dd>${esc(p.org)}</dd>` : ''}
    <dt>출처</dt><dd>${srcLine(p.src, 'sign')}</dd></dl><dl>${nppnRow(p.lat, p.lon)}${src}${coordRows(p.lat, p.lon)}
    ${p.orig_lat ? `<dt data-skip>원래 좌표</dt><dd data-skip>${p.orig_lat}, ${p.orig_lon}</dd>` : ''}</dl>
    ${shareRow()}${nearBox}${padBox}`);
  fillNear(p.lat, p.lon);
}

// 자리를 모르는 봉우리: 틀린 자리를 찍지 않고 코스 범위만 네모로 보여 준다.
function unknownCard(e) {
  cardSeq++;
  const [south, west, north, east] = e[6].box;
  showCard(`<h2>${esc(e[0])}</h2><span class="tag warn">정확한 위치 확인 필요</span>
    <p>이 봉우리로 가는 코스는 있지만 봉우리 자리를 확인하지 못했습니다. 빨간 네모 안 어딘가입니다. 지도 글씨에서 같은 이름을 찾아보세요.</p>
    <dl><dt>출처</dt><dd>${srcLine(e[5], 'peak')}</dd></dl>`);
  map?.showRects([{ south, west, north, east }], panelPad());
}

function placeCard(p) {
  if (est) { estPlace(p.lat, p.lon, /시종점|시점|종점/.test(p.name ?? '') ? '' : plainWords(p.name ?? '')); return; }
  cardSeq++;
  if (p.kind === 'sign') return signCard(p);
  if (p.kind === 'open') return openCard(p);
  if (p.kind === 'cable') return cableCard(p.cable);
  const tags = p.estimated ? '<span class="tag info">추정 위치</span>' : p.kind === 'hoist' ? `<span class="tag info">과거에 헬기 호이스트 구조를 했던 곳${p.rough ? ' · 좌표 어림(약 100m)' : ''}</span><p class="small">지금도 된다는 뜻은 아닙니다. 나무가 자라거나 날씨·장애물에 따라 다릅니다. 최종 판단은 조종사와 지상팀이 합니다.</p>` : '';
  showCard(`<h2>${esc(plainWords(p.name) || KIND[p.kind] || p.kind)}</h2>${tags}<dl>
    <dt>종류</dt><dd>${esc(KIND[p.kind] ?? (p.kind === 'heli' ? '헬기장' : p.kind === 'hoist' ? '과거 헬기 구조 지점' : p.kind === 'entrance' ? (/주차장/.test(p.name) ? '주차장' : '등산로 출발점') : p.kind))}</dd>
    ${p.mtn ? `<dt>산</dt><dd>${esc(p.mtn)}</dd>` : ''}
    <dt>출처</dt><dd>${srcLine(p.src, p.kind)}${p.pos_src ? ` · 위치는 ${p.pos_src === 'osm' ? 'OSM' : '국립공원공단'}` : ''}</dd></dl><dl>${nppnRow(p.lat, p.lon)}${coordRows(p.lat, p.lon)}</dl>${shareRow()}${nearBox}${padBox}`);
  fillNear(p.lat, p.lon);
}

function cableCard(c) {
  cardSeq++;
  const [name, la1, lo1, la2, lo2, m, kind, tel] = c;
  const what = { cable: '케이블카', gondola: '곤도라', lift: '리프트', mono: '모노레일', staff: '직원 전용 삭도', staffmono: '직원 전용 모노레일' }[kind] ?? '케이블카';
  const note = kind === 'lift' ? '올라갈 때만 탈 수 있습니다.' : /^staff/.test(kind) ? '직원 전용입니다. 운영처와 협의해야 탈 수 있습니다.' : '운행 시간과 날씨에 따라 멈출 수 있습니다. 출동 전에 전화로 확인하세요.';
  showCard(`<h2>${esc(name)}</h2><span class="tag info">${esc(what)}</span>
    <p class="small">${note}${/mono/.test(kind) ? ' 지도의 선은 타는 곳과 내리는 곳을 직선으로 이은 것이라 실제 노선과 다를 수 있습니다.' : ''}</p><dl>
    <dt>길이</dt><dd>약 ${Number(m).toLocaleString('ko-KR')}m</dd>${tel ? `<dt>전화</dt><dd><a href="tel:${esc(tel)}">${esc(tel)}</a></dd>` : ''}
    <dt>아랫역</dt><dd>${la1.toFixed(5)}, ${lo1.toFixed(5)}</dd><dt>윗역</dt><dd>${la2.toFixed(5)}, ${lo2.toFixed(5)}</dd>
    <dt>출처</dt><dd>${srcLine('cable')}</dd></dl>${shareRow()}`);
}

function openCard(p) {
  const kind = p.name.replace(/^트인 땅 · /, '');
  const what = { 암석지: '바위가 드러난 곳', 묘지: '묘지', 임도: '임도', 미립목지: '나무를 베어 냈거나 아직 자라지 않은 곳', 관목덤불: '키 작은 덤불', 초지: '풀밭' }[kind] ?? '나무가 없는 땅(암석지·묘지 등)';
  showCard(`<h2>트인 땅(참고)</h2><span class="tag info">임상도상 ${esc(what)}</span>
    <p class="small">헬기 호이스트가 된다는 뜻은 아닙니다. 지도 자료라 실제와 다를 수 있습니다. 바위·경사·전선은 현장에서 확인하고, 최종 판단은 조종사와 지상팀이 합니다.</p><dl>
    <dt>종류</dt><dd>${esc(kind)}</dd>${p.area ? `<dt>넓이</dt><dd>약 ${Number(p.area).toLocaleString('ko-KR')}㎡</dd>` : ''}
    <dt>출처</dt><dd>${srcLine('imsang')}</dd></dl><dl>${nppnRow(p.lat, p.lon)}${coordRows(p.lat, p.lon)}</dl>${shareRow()}${nearBox}${padBox}`);
  fillNear(p.lat, p.lon);
}

async function courseCard(entry) {
  cardSeq++;
  const x = entry[6] ?? {};
  showCard(`<h2>${esc(x.course ?? entry[0])}</h2><dl>
    <dt>노선</dt><dd>${esc(x.route)}</dd><dt>출발점</dt><dd>${esc(x.start_addr)}</dd>
    <dt>출처</dt><dd>${srcLine('geumsan')}</dd></dl>`);
  if (map && x.start_addr) {
    const at = await map.geocode(x.start_addr);
    if (at) map.pin(at.lat, at.lon, '◆ 출발점 (주소 기준 위치)');
  }
}

let drawSeq = 0;
async function refresh() {
  if (!map) return;
  const seq = ++drawSeq;      // 늦게 도착한 앞 자리의 자료가 지금 화면을 덮어쓰지 않게 한다
  const lvl = map.level();
  keep('sanak-view', JSON.stringify({ ...map.center(), level: lvl }));
  $('hint').hidden = lvl <= TILE_MAX_LEVEL;
  if (lvl > TILE_MAX_LEVEL) { drawn = { trails: [], points: [] }; redraw(); return; }
  const b = map.bounds();
  const keys = (keysForBounds(b.south, b.west, b.north, b.east) ?? []).filter(k => tileSet.has(k));
  const cache = 'caches' in globalThis ? await caches.open('sanak-data') : null;
  const r = await load(keys, { cache });
  if (seq !== drawSeq) return;
  loaded = r.data; offlineTiles = r.offline; missingTiles = r.missing.length > 0; band();
  const trails = [], points = [], seen = new Set();
  for (const t of Object.values(loaded)) {
    for (const tr of t.trails) if (!tr.farm && !seen.has(tr.id) && (tr.src !== 'osm' || lvl <= OSM_MAX_LEVEL)) { seen.add(tr.id); trails.push(tr); }
    for (const p of t.points) if (p.kind !== 'spot' || lvl <= 4) points.push(p);
  }
  cables.forEach((c, i) => {
    if (Math.max(c[1], c[3]) < b.south || Math.min(c[1], c[3]) > b.north || Math.max(c[2], c[4]) < b.west || Math.min(c[2], c[4]) > b.east) return;
    const m = cableMarks(c, i); trails.push(m.line); points.push(...m.stations);
  });
  drawn = { trails, points };
  redraw();
}

// 범례에서 켠 것만 그린다.
function redraw() {
  const tap = f => x => { if (!hold?.justHeld()) f(x); };
  map.setTrails(filter(drawn.trails, shown), tap(trailCard));
  map.setPoints(filter(drawn.points, shown), tap(placeCard));
}

function legend() {
  const row = l => `<label><input type="checkbox" data-id="${l.id}"${shown[l.id] ? ' checked' : ''}><i class="lg lg-${l.id}" aria-hidden="true"></i>
    <span>${esc(l.name)}${l.note ? `<small>${esc(l.note)}</small>` : ''}</span></label>`;
  const btn = $('btn-legend'), box = $('legend');
  box.innerHTML = `<div class="lg-head"><b>지도에 표시할 것</b><button type="button" data-all>모두 켜기</button></div><h3>길</h3>${LAYERS.slice(0, 3).map(row).join('')}<h3>지점</h3>${LAYERS.slice(3).map(row).join('')}
    <button type="button" id="btn-vw" aria-pressed="false">브이월드 지도 겹치기</button>
    <p class="lg-src">고도는 지도 자료로 어림한 값입니다. 뾰족한 정상은 10~40m 낮게 나올 수 있습니다.<br>높이 자료: Copernicus DEM © DLR e.V. 2010-2014, © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved</p>`;
  const apply = () => { keep('sanak-layers', store(shown)); if (map) redraw(); };
  box.addEventListener('change', e => { shown[e.target.dataset.id] = e.target.checked; apply(); });
  box.querySelector('[data-all]').addEventListener('click', () => {
    box.querySelectorAll('input').forEach(i => { i.checked = true; shown[i.dataset.id] = true; }); apply();
  });
  btn.addEventListener('click', () => { box.hidden = !box.hidden; btn.setAttribute('aria-pressed', !box.hidden); });
}

// 검색 순서를 잴 휴대폰 위치. 5분 안에 잰 것이 있으면 그것을 쓰고, 못 재면 마지막 위치(없으면 null).
let sortPos = null;
function whereAmI() {
  return new Promise(res => {
    const last = () => res(sortPos ?? myPos);
    if (myFix && Date.now() - myFix.at < 300000) return res({ lat: myFix.lat, lon: myFix.lon });
    if (!navigator.geolocation) return last();
    setTimeout(last, 5000);
    navigator.geolocation.getCurrentPosition(p => { sortPos = { lat: p.coords.latitude, lon: p.coords.longitude }; res(sortPos); }, last, { maximumAge: 300000, timeout: 5000 });
  });
}
let askSeq = 0;
async function runSearch(text) {
  if (!index.length) { showResults('<div class="r-head">검색 자료를 불러오는 중…</div>'); await indexReady; }
  if (map && !est) map.clearPins();
  const ask = ++askSeq, named = classify(text).type === 'name' && text.trim();
  // 내 위치에서 가까운 순. 내 위치를 모르면 지금 보는 곳에서, 전국이 보일 만큼 멀리 보고 있으면 순서 없이.
  const mine = named ? await whereAmI() : null, from = mine ?? (map && map.level() <= 9 ? map.center() : null);
  if (ask !== askSeq) return;
  const scope = from ? { ...from, radiusKm: 20 } : undefined;
  let pool = index, addrs = [], more = [];
  if (map && navigator.onLine && classify(text).type === 'name' && text.trim()) {
    showResults('<div class="r-head">찾는 중…</div>');
    const at = from ?? map.center();
    // 카카오에서 찾은 곳을 보탠다. 3초까지 온 것만 쓰고, 하나도 안 왔으면 5초 더 기다린다.
    const wait = p => Promise.race([p.catch(() => []), new Promise(res => setTimeout(res, 3000, []))]);
    const all = map.places(text.trim(), at.lat, at.lon, more).catch(() => []), late = ms => Promise.race([all, new Promise(res => setTimeout(res, ms))]);
    const [, found] = await Promise.all([late(3000).then(() => more.length || late(5000)), isPlaceName(text) ? wait(map.regions(text.trim())) : []]);
    if (ask !== askSeq) return;
    pool = withPlaces(index, more, text);
    addrs = found.map(a => ({ entry: [a.name, 'addr', a.lat, a.lon, '', 'kakao', { addr: '주소로 찾은 대략 위치' }], score: 1, ...(from ? { km: away(from.lat, from.lon, a.lat, a.lon).m / 1000 } : {}) })).sort((a, b) => a.km - b.km);
  }
  const r = search(pool, text, scope);
  if (addrs.length) r.results = [...addrs, ...r.results.filter(x => x.score >= 1)];   // 주소를 찾았으면 비슷하기만 한 이름은 뺀다
  // 표지판 번호를 찾는 중이면 가게 따위를 섞지 않는다
  if (r.type === 'name' && !r.sign && !r.missing && more.length) { r.results = withRest(r.results, more, text, from); r.mountain = ''; }
  const wide = !!r.wide && !addrs.length && !r.results.some(x => x.km <= 20);
  if (r.type === 'coord' || r.type === 'nppn') {
    if (!r.point) { showResults('<div class="r-head">번호를 해석하지 못했습니다</div>'); return; }
    if (est) { showResults(''); estCard(); go(r.point.lat, r.point.lon, 5); return; }
    const wrong = r.results ?? [];
    const note = wrong.length ? `<span class="tag warn">이 번호는 표지판 ${esc(wrong.map(x => x.entry[0]).join(', '))}에 잘못 적힌 번호입니다.
      실제 표지판 위치는 목록에서 고르세요.</span>` : '';
    if (map) {
      spot = { lat: r.point.lat, lon: r.point.lon };
      map.pin(r.point.lat, r.point.lon, r.type === 'nppn' ? r.code : '좌표', false, dropSpot);
      for (const x of wrong) map.pin(x.entry[2], x.entry[3], `표지판 ${x.entry[0]} 실제 위치`);
    }
    pointCard(r.point.lat, r.point.lon, r.type === 'nppn' ? `국가지점번호 ${r.code}` : '입력한 좌표', note); if (spot) spot.card = cardSeq;
    showResults(wrong.length ? listHtml(wrong, '이 번호가 적힌 표지판(번호가 실제 위치와 다름)') : '');
    bindResults(wrong);
    go(r.point.lat, r.point.lon, 4);
    return;
  }
  if (r.type === 'nppn_partial') {
    if (r.areas.tooMany) { showResults('<div class="r-head">후보가 너무 넓습니다. 숫자를 더 입력하세요.</div>'); if (map) map.showRects([r.areas.bbox], panelPad()); return; }
    showResults(`<div class="r-head">일부 번호 — 후보 영역 ${r.areas.length}곳</div>`); showCard('');
    if (map) map.showRects(r.areas, panelPad());
    return;
  }
  showResults(r.results.length ? listHtml(r.results, r.missing ? `'${text.trim()}' 표지판은 자료에 없습니다. 아래는 번호가 비슷한 다른 표지판입니다. 번호를 다시 물어보세요` : r.mountain ? `${r.mountain} 안에서 찾음 · 가까운 순` : `${wide ? '20km 안에 같은 이름이 없어 전국에서 찾음 · ' : ''}${!scope ? '전국' : `${mine ? '내 위치' : '지금 보는 곳'}에서 가까운 순`}`)
    : '<div class="r-head">찾은 곳이 없습니다</div>');
  showCard('');
  bindResults(r.results);
}

function listHtml(results, head) {
  return `<div class="r-head">${esc(head)}</div><ul>${results.map((x, i) => {
    const e = x.entry, extra = e[6] ?? {};
    const label = e[1] === 'course' && extra.course && extra.course !== e[0] ? `${e[0]} — ${extra.course}` : e[0];
    return `<li><button data-i="${i}"><span class="r-name">${esc(plainWords(label))}</span><span class="r-meta">${[esc(extra.kind ?? KIND[e[1]] ?? e[1]), extra.unknown ? '정확한 위치 확인 필요' : e[4] !== e[0] && esc(e[4]), x.km !== undefined && !extra.unknown && `<b>${x.km < 1 ? `${Math.round(x.km * 100) * 10}m` : `${x.km < 10 ? x.km.toFixed(1) : Math.round(x.km)}km`}</b>`].filter(Boolean).join(' · ')}</span><span class="r-meta rg" data-i="${i}">${esc(extra.addr ?? '')}</span></button></li>`;
  }).join('')}</ul>`;
}

// 지도 이름표에 쓸 짧은 주소: 건물 이름, 없으면 읍·면 아래만.
const shortAddr = n => / \((.+)\)$/.exec(n)?.[1] ?? n.replace(/^.*[가-힣](시|군|구|읍|면) /, '');
function bindResults(results) {
  $('results').querySelectorAll('button[data-i]').forEach(btn => btn.addEventListener('click', async () => {
    const e = results[Number(btn.dataset.i)].entry;
    $('panel').scrollTop = 0;   // 카드는 목록 위에 있다
    if (est && !e[6]?.unknown) { showResults(''); estCard(); go(e[2], e[3], 5); return; }
    if (e[6]?.unknown) { map?.clearPins(); return unknownCard(e); }
    spot = { lat: e[2], lon: e[3] };
    if (map) { map.clearPins(); map.pin(e[2], e[3], e[1] === 'addr' ? shortAddr(e[0]) : e[0], false, dropSpot); }
    if (e[1] === 'course') courseCard(e);
    else if (e[1] === 'sign' && e[6]?.sign) signCard(e[6].sign);
    else pointCard(e[2], e[3], e[0], e[1] === 'addr' ? '<span class="tag warn">주소로 찾은 대략 위치</span>' : '');
    spot.card = cardSeq;
    go(e[2], e[3], 4);
  }));
  const seq = ++searchSeq;
  // 주소는 여섯 곳씩 나눠 물어 위에서부터 채운다.
  let next = 0;
  const fill = async () => {
    while (next < results.length && seq === searchSeq) {
      const i = next++, e = results[i].entry;
      if (e[6]?.addr || e[6]?.unknown) continue;
      const name = await map.regionName(e[2], e[3]), span = $('results').querySelector(`.rg[data-i="${i}"]`);
      if (seq === searchSeq && span && name) span.textContent = name;   // 그 사이 다른 검색을 했으면 버린다
    }
  };
  if (map) for (let n = 0; n < 6; n++) fill();
}

const satellite = on => { $('btn-sat').setAttribute('aria-pressed', on); map?.setSatellite(on); };

function buttons() {
  $('btn-sat').addEventListener('click', e => satellite(e.currentTarget.getAttribute('aria-pressed') !== 'true'));
  $('btn-gps').addEventListener('click', e => {
    const btn = e.currentTarget, on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', on);
    if (on) stopEst();
    myFix = null;
    if (!on) { stopGps?.(); stopGps = null; map?.clearMe(); return; }
    let at = null;
    stopGps = follow(navigator.geolocation, {
      async onFix({ lat, lon, acc, alt, first }) {
        map?.setMe(lat, lon); myPos = { lat, lon }; myFix = { lat, lon, acc, alt, at: Date.now() };
        let card = null;
        myAlt = alt;
        // 내 위치 카드가 떠 있는 동안 20m 넘게 움직이면 좌표도 새로 적는다.
        const moved = first || ($('gps-alt') && Math.hypot(lat - at.lat, (lon - at.lon) * 0.8) * 111320 > 20);
        if (moved) { at = { lat, lon }; card = pointCard(lat, lon, `내 위치 (오차 약 ${acc}m)`, '<i id="gps-alt" hidden></i>'); }
        go(lat, lon);
        await card;
        if ($('gps-alt')) putAlt();
      },
      onStatus(text, stopped) {
        if (stopped) btn.setAttribute('aria-pressed', false);
        if (rec.busy()) return;       // 기록을 쓰는 중에는 카드를 바꾸지 않는다
        cardSeq++;
        showCard(`<h2>내 위치</h2><p>${esc(text)}</p>`);
      },
    });
  });
  $('live').addEventListener('click', () => { if (live || rooms.length) liveCard(); else $('live').hidden = true; });
  // 위치도용: 발견 자리를 위성 전체 화면으로. 사용자가 휴대폰으로 캡처한다(카카오 표시는 가리지 않는다).
  const look = (e, done) => {
    if (!map || $('btn-sat').hidden) return '위성지도는 인터넷이 될 때만 볼 수 있습니다. 신호가 잡히면 앱을 껐다 켠 뒤 다시 누르세요. 기록은 남아 있습니다.';
    const was = $('btn-sat').getAttribute('aria-pressed') === 'true';
    document.body.classList.add('shot'); showCard('');
    $('shot').querySelector('p').textContent = `구조대상자 위치 · ${hm(e.at)}${e.nppn ? ` · 국가지점번호 ${e.nppn}` : ''}${e.alt ? ` · 고도 ${e.alt}` : ''}`;
    $('shot').hidden = false; satellite(true); map.resize(); map.clearPins(); map.pin(e.lat, e.lon, '구조대상자'); map.panTo(e.lat, e.lon, 3);
    $('shot').querySelector('button').onclick = () => { $('shot').hidden = true; document.body.classList.remove('shot'); satellite(was); map.resize(); map.clearPins(); done(); };
    return '';
  };
  rec = recorder({ look, me: () => myFix, address: async (lat, lon) => (map ? map.address(lat, lon) : ''), box: $('card'), show: showCard, esc, nppn: (lat, lon) => spaced(encode(lat, lon)),
    alt: async (lat, lon, gps) => heightText(nearestTrail(await nearbyTiles(lat, lon), lat, lon), gps) });
  $('btn-rec').addEventListener('click', () => { stopEst(); cardSeq++; showResults(''); rec.show(); });
  $('btn-ask').addEventListener('click', () => { stopEst(); askCard(); $('panel').scrollTop = 0; });
  $('btn-est').addEventListener('click', () => { if (est) { stopEst(); map?.clearPins(); showCard(''); } else startEst(); });
  $('btn-vw').addEventListener('click', e => {
    if (!VWORLD_PROXY) { showCard('<h2>브이월드 층</h2><p>브이월드 중계 서버 주소가 아직 없습니다 (web/js/config.js).</p>'); return; }
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', on); map?.setVworld(on ? VWORLD_PROXY : '', VWORLD_LAYER);
  });
  $('search').addEventListener('submit', e => { e.preventDefault(); runSearch($('q').value); });
  $('card').addEventListener('click', e => {
    if (e.target.closest('.close')) { if (est) { stopEst(); map?.clearPins(); } showCard(''); }
    if (e.target.closest('.team-link')) sendTeam(t => { const m = $('card').querySelector('.share-msg'); if (m) m.textContent = t; });
    const send = e.target.closest('.share');
    if (send) sharePlace($('card').querySelector('.share-msg'));
  });
  addEventListener('hashchange', () => { if (map) openLink(); });
  addEventListener('online', band); addEventListener('offline', band);
}

// 찍거나 찾은 자리. 이름표의 ×를 누르면 표시와 그 카드를 지운다. 링크로 받은 구조대상자 위치에는 ×가 없다.
let spot = null;
const dropper = (lat, lon) => (spot?.lat === lat && spot.lon === lon ? dropSpot : null);
// 구조대상자까지 가는 길을 볼 때 뜨는 주차장·헬기장 이름표의 ×: 그 표시와 길만 지우고 구조대상자와 카드는 남긴다.
const placeDropper = (lat, lon) => (dropper(lat, lon) ? null : () => {
  if (hold?.justHeld()) return;
  map.clearPins(); map.pickTrails([]);
  if (live?.seen?.lat !== lat || live.seen.lon !== lon) map.pin(lat, lon, '여기');
  $('ways')?.querySelectorAll('button[data-n]').forEach(b => b.setAttribute('aria-pressed', false));
});
function dropSpot() {
  if (hold?.justHeld()) return;
  map.clearPins();
  if (spot?.card === cardSeq) { cardSeq++; showCard(''); }
  spot = null;
}

function markPlace(cx, cy) {
  const r = $('map').getBoundingClientRect(), x = cx - r.left, y = cy - r.top, at = map.at(x, y);
  if (est) { navigator.vibrate?.(30); estPlace(at.lat, at.lon); return; }
  spot = { lat: at.lat, lon: at.lon };
  map.clearPins(); map.pin(at.lat, at.lon, '찍은 위치', false, dropSpot);
  showResults('');
  pointCard(at.lat, at.lon, '찍은 위치'); spot.card = cardSeq;
  navigator.vibrate?.(30);
  $('hold-hint').hidden = true; keep('sanak-hold-hint', '1');
  // 찍은 자리가 카드에 가려지면 보이는 곳으로 옮긴다.
  const pad = panelPad(), left = pad.left ?? 0, bottom = pad.bottom ?? 0;
  if (y > r.height - bottom - 50 || x < left + 50) {
    go(at.lat, at.lon);
  }
}

// 길게 누르기는 모르는 사람이 많아, 한 번 써 볼 때까지 열 때마다 잠깐 알려 준다.
function holdHint() {
  if (saved('sanak-hold-hint')) return;
  const el = $('hold-hint');
  el.hidden = false; setTimeout(() => { el.hidden = true; }, 8000);
}

// 마지막으로 보던 곳에서 다시 연다. 신호가 없을 때 저장된 지역이 바로 보이게 하려는 것.
function lastView() {
  try {
    const s = JSON.parse(saved('sanak-view'));
    if ([s.lat, s.lon, s.level].every(Number.isFinite)) return s;
  } catch { /* 없거나 깨졌으면 처음 위치 */ }
  return START;
}

async function main() {
  watchNight(on => {
    document.documentElement.classList.toggle('night', on);
    document.querySelector('meta[name=theme-color]').content = on ? '#1c1c1c' : '#0f2747';
  });
  legend(); buttons(); panel(); band();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // 지도를 먼저 띄우고, 큰 검색 색인은 뒤에서 받는다.
  indexReady = fetch('data/index.json').then(r => r.json()).then(idx => { index = idx; });
  fetch('data/cable.json').then(r => r.json()).then(c => { cables = c; }).catch(() => {});
  helisReady = Promise.all([fetch('data/heli.json').then(r => r.json()).then(h => { helis = h; }).catch(() => {}),
    fetch('data/hoist.json').then(r => r.json()).then(h => { hoists = h.map(([lat, lon, rough]) => ['과거 헬기 구조 지점', lat, lon, '', rough]); }).catch(() => {})]);
  manifest = await fetch('data/manifest.json').then(r => r.json());
  tileSet = new Set(manifest.tiles);
  const at = lastView();
  try {
    if (!navigator.onLine) throw new Error('신호 없음');
    map = await createMap($('map'), { key: KAKAO_JS_KEY, center: at, level: at.level });
  } catch (err) {
    console.warn(err.message);
    map = createSimpleMap($('map'), { center: at, level: at.level });
    $('btn-sat').hidden = $('btn-vw').hidden = true;   // 인터넷이 있어야 하는 기능
    band();
  }
  map.onIdle(refresh);
  // 빈 곳을 살짝 누르면 카드만 닫고, 길게 누르면 그 자리를 찍는다.
  map.onClick((lat, lon) => {
    if (hold.justHeld()) return;
    const a = map.at(0, 0), b = map.at(0, 100);
    const t = tapped(filter(drawn.trails, shown), lat, lon, Math.abs(a.lat - b.lat) * 1113.2);
    if (t) return trailCard(t);
    cardSeq++; showCard('');
  });
  hold = onHold($('map'), markPlace);
  holdHint();
  if (!openLink() || !live) try { const s = JSON.parse(saved('sanak-live')); if (LIVE_DB && isRoom(s.id)) { joinLive(s.id); if (s.on) joinCard(); else live.show = false; } } catch { /* 이어 볼 방 없음 */ }
  if (LIVE_DB) { sweepRooms(); setInterval(sweepRooms, 3600000); }
  refresh();
}

main();
