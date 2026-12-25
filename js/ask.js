// 구조대상자에게 위치를 묻는 문자와, 구조대상자가 돌려보내는 답장. 방 번호(r)가 있으면 위치공유(live.js)도 한다.
import { encode } from './nppn.js';
import { formats } from './coord.js';
import { makeLink } from './share.js';
import { isRoom } from './live.js';

export const cleanPhone = s => { const d = (s ?? '').replace(/[\s()-]/g, ''); return /^0\d{7,11}$/.test(d) ? d : ''; };
const home = href => new URL('./', href.split(/[?#]/)[0]).href;

// 답장 받을 번호는 # 뒤에 적는다(# 뒤는 서버로 보내지지 않는다).
export function askLink(href, phone, room = '') {
  const p = cleanPhone(phone), q = [room && `r=${room}`, p && `t=${p}`].filter(Boolean).join('&');
  return `${home(href)}here.html${q && `#${q}`}`;
}
export const parseAsk = hash => cleanPhone(/[#&]t=([^&]*)/.exec(hash ?? '')?.[1]);
export const parseRoom = hash => { const id = /[#&]r=([^&]*)/.exec(hash ?? '')?.[1] ?? long(/^#([0-9A-Za-z]{25})$/.exec(hash ?? '')?.[1]); return isRoom(id) ? id : ''; };

// 짧은 문자: 신호가 약한 산에서는 긴 문자보다 잘 간다. 한 통(90바이트)에 맞추려고 방 번호를 글자와 숫자로만 줄여 적고,
// here.html과 똑같은 h.html을 확장자 없이 연다(GitHub Pages가 열어 준다).
const AZ = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
function short(id) { let n = BigInt(`0x${id}`), s = ''; for (let i = 0; i < 25; i++) { s = AZ[Number(n % 62n)] + s; n /= 62n; } return s; }
function long(s) { return s ? [...s].reduce((n, c) => n * 62n + BigInt(AZ.indexOf(c)), 0n).toString(16).padStart(36, '0') : ''; }
export const askShort = (href, room) => `[119]위치확인 ${home(href)}h#${short(room)}`;

export const askText = (url, live) => live ? `[119 산악구조] 구조를 위해 지금 계신 위치를 확인하려고 합니다.
1. 아래 링크를 누르고 위치를 '허용'해 주세요.
2. 허용하면 위치가 구조대 지도에 바로 표시되고, 화면을 켜 둔 동안 3분마다 다시 보냅니다.
${url}` : `구조를 위해 지금 계신 위치를 확인하려고 합니다.
1. 아래 링크를 누르고 위치를 '허용'해 주세요.
2. 파란 '내 위치 보내기' 버튼을 눌러 주세요.
${url}`;

export function replyText({ lat, lon, acc, alt }, now, href) {
  const f = formats(lat, lon), n = encode(lat, lon);
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return ['제 위치입니다.', n && `국가지점번호: ${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}`,
    `위경도: ${f.dd}`, `도분: ${f.dm}`, `도분초: ${f.dms}`, `오차: 약 ${acc}m (${time} 기준)`,
    alt !== null && `고도: 약 ${alt}m`, makeLink(home(href), lat, lon)].filter(Boolean).join('\n');
}

export const smsHref = (phone, text, ua) => `sms:${phone}${/iPhone|iPad|iPod/.test(ua) ? '&' : '?'}body=${encodeURIComponent(text)}`;
