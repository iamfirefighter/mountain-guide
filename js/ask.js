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
export const parseRoom = hash => { const id = /[#&]r=([^&]*)/.exec(hash ?? '')?.[1]; return isRoom(id) ? id : ''; };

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
