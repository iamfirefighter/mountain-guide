// 구조대상자가 보는 화면. 신호가 약해도 뜨도록 지도를 부르지 않는다.
import { follow } from './gps.js';
import { encode } from './nppn.js';
import { formats } from './coord.js';
import { parseAsk, replyText, smsHref } from './ask.js';

const $ = id => document.getElementById(id), phone = parseAsk(location.hash);
let fix = null, at = null, stop = null, waiting = false;

function start() {
  stop?.(); $('again').hidden = true;
  stop = follow(navigator.geolocation, {
    onFix(f) {
      fix = f; at = new Date();
      const n = encode(f.lat, f.lon), rough = f.acc > 100;
      $('where').hidden = false;
      $('nppn').textContent = n ? `${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}` : '격자 밖';
      $('dd').textContent = formats(f.lat, f.lon).dd;
      $('acc').textContent = `오차 약 ${f.acc}m`; $('acc').className = rough ? 'bad' : '';
      $('status').textContent = rough ? '아직 정확하지 않습니다. 하늘이 보이는 곳에서 잠시 기다리면 더 정확해집니다. 급하면 바로 보내세요.'
        : '위치를 찾았습니다. 아래 파란 버튼을 눌러 주세요.';
      if (waiting) { waiting = false; send(); }
    },
    onStatus(text, stopped) { if (!fix || stopped) $('status').textContent = text; $('again').hidden = !stopped; },
  });
}

$('send').addEventListener('click', () => {
  if (fix) return send();
  waiting = true;                // 위치가 잡히는 대로 이어서 보낸다
  $('done').textContent = '위치를 찾는 중입니다. 찾으면 바로 이어집니다.';
  if (!$('again').hidden) start();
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
$('again').addEventListener('click', start);
start();
