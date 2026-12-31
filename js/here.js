// 구조대상자가 보는 화면. 신호가 약해도 뜨도록 지도를 부르지 않는다.
import { follow } from './gps.js';
import { encode } from './nppn.js';
import { formats } from './coord.js';
import { parseAsk, parseRoom, replyText, smsHref } from './ask.js';
import { LIVE_DB } from './config.js';
import { sharer, room, people, ago } from './live.js';

const $ = id => document.getElementById(id), phone = parseAsk(location.hash), roomNo = LIVE_DB && parseRoom(location.hash);
let fix = null, at = null, stop = null, waiting = false, share = null;

function start() {
  stop?.(); $('again').hidden = true;
  stop = follow(navigator.geolocation, { onFix: showFix, onStatus: showStatus });
}
const TAIL = $('tail').textContent;
// 권한이 꺼져 보낼 위치가 없을 때(blocked)는 문자 버튼을 숨기고 '위치 다시 찾기'를 크게 한다.
function blocked(on) {
  document.body.classList.toggle('blocked', on);
  $('tail').textContent = on ? '그래도 안 되면 119에 전화해서 가까운 표지판 번호나 주변에 보이는 것을 말해 주세요.' : TAIL;
}
function showFix(f) {
  blocked(false);
  fix = f; at = new Date();
  const n = encode(f.lat, f.lon), rough = f.acc > 100;
  $('where').hidden = false;
  $('nppn').textContent = n ? `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}` : '격자 밖';
  $('dd').textContent = formats(f.lat, f.lon).dd;
  $('acc').textContent = `오차 약 ${f.acc}m`; $('acc').className = rough ? 'bad' : '';
  $('status').className = rough ? '' : 'fine';
  $('status').textContent = rough ? '아직 정확하지 않습니다. 하늘이 보이는 곳에서 잠시 기다리면 더 정확해집니다. 급하면 바로 보내세요.'
    : share ? '위치를 찾았습니다.' : '위치를 찾았습니다. 아래 파란 버튼을 눌러 주세요.';
  if (waiting) { waiting = false; send(); }
}
function showStatus(text, stopped) { if (!fix || stopped) { $('status').textContent = text; $('status').className = ''; } $('again').hidden = !stopped; blocked(!!stopped && !fix); }

// 방 번호가 있는 링크: 허용하면 바로 구조대 지도에 올리고, 화면이 켜져 있는 동안 3분마다 다시 올린다.
function startLive() {
  const r = room(LIVE_DB, roomNo), box = $('live');
  let coming = false, clock = null, sentAt = 0;
  // 전해졌으면 성공했다는 말을 크게, 문자 버튼은 작게(ok). 못 전했으면 파란 문자 버튼이 다시 커진다.
  const say = (text, bad = false, title = '') => {
    box.hidden = false; box.textContent = text; box.className = bad ? 'bad' : '';
    document.body.classList.toggle('ok', !!title);
    if (title) { const b = document.createElement('b'); b.textContent = title; box.prepend(b); }
  };
  // 위치를 공유한 대원이 있을 때만 '가고 있다'고 한다. 거리는 직선이라 오해하기 쉬워 적지 않는다.
  const sent = () => say(`${ago(sentAt, Date.now())} 구조대에 전해졌습니다. ${coming ? '구조대가 신속하게 출동하고 있습니다. 움직이지 말고 ' : ''}안전한 곳에서 기다리면서, 구조대가 전화하면 꼭 받아 주세요.`, false, '위치 보내기를 성공하였습니다');
  const over = text => { clearInterval(clock); clearInterval(mates); share = null; $('stop').hidden = true; $('how').textContent = '버튼을 눌러야만 위치가 전해집니다.'; $('send').textContent = '내 위치 보내기'; say(text); };
  async function look() {
    if (!sentAt) return;
    try {
      const state = await r.read();
      if (!share) return;
      if (!state) { share.stop(false); over('상황이 종료되어 위치 공유를 멈췄습니다.'); return; }
      coming = people(state).team.length > 0;
      if (!box.className) sent();
    } catch { /* 신호가 없으면 다음에 다시 본다 */ }
  }
  // 화면이 꺼지면 다시 보내기가 멈춘다. 꺼도 된다는 말은 한 번 전해진 뒤에만 한다.
  const how = ok => { $('how').textContent = `위치를 '허용'하면 구조대에 바로 전해지고, 화면을 켜 둔 동안 3분마다 다시 보냅니다. ${ok ? '배터리를 아끼려면 화면을 꺼도 됩니다. ' : ''}마지막 위치는 구조대 지도에 남고, 상황이 끝나면 지웁니다.`; };
  how(false);
  $('send').textContent = '문자로 보내기'; $('stop').hidden = false;
  share = sharer(navigator.geolocation, {
    put: f => r.put('person', f), clear: () => r.remove('person'), onFix: showFix, onStatus: showStatus,
    onState(s, e) { if (s === 'sent') { const first = !sentAt; sentAt = Date.now(); how(true); $('send').textContent = '문자로 한 번 더 보내기'; sent(); if (first) look(); } else if (e.status === 401 && !sentAt) say('위치 공유가 끝났거나 아직 준비되지 않은 링크입니다. 파란 버튼을 눌러 문자로 보내 주세요.', true); else say('아직 구조대에 전달되지 않았습니다. 계속 다시 보내고 있으니 화면을 끄지 말고 기다려 주세요. 급하면 파란 버튼을 눌러 문자로 보내 주세요.', true); },
  });
  clock = setInterval(() => share?.tick(), 15000);
  const mates = setInterval(look, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) share?.tick(); });
  $('stop').addEventListener('click', async () => {
    if (!share || !confirm('구조대 지도에서 내 위치가 지워집니다. 멈출까요?')) return;
    const s = share;
    over('위치를 지우는 중입니다.');
    try { await s.stop(true); say('위치 공유를 멈추고 내 위치를 지웠습니다.'); }
    catch { say('공유는 멈췄지만 신호가 약해 마지막 위치를 지우지 못했습니다.', true); }
  });
}

$('send').addEventListener('click', () => {
  if (fix) return send();
  waiting = true;                // 위치가 잡히는 대로 이어서 보낸다
  $('done').textContent = '위치를 찾는 중입니다. 찾으면 바로 이어집니다.';
  if (!$('again').hidden) again();
});

async function send() {
  const text = replyText(fix, at, location.href);
  if (phone) {
    $('done').textContent = '문자 창이 열리면 보내기를 눌러 주세요.';
    location.href = smsHref(phone, text, navigator.userAgent);
    return;
  }
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; if (e.name === 'NotAllowedError') { $('done').textContent = '위치를 찾았습니다. 파란 버튼을 한 번 더 눌러 주세요.'; return; } } }
  try { await navigator.clipboard.writeText(text); $('done').textContent = '복사했습니다. 받은 문자에 답장으로 붙여 넣어 주세요.'; }
  catch { $('done').textContent = '문자로 위의 번호를 적어 보내 주세요.'; }
}
const again = () => { if (share) { $('again').hidden = true; share.again(); } else start(); };
$('again').addEventListener('click', again);
if (roomNo) startLive(); else start();
