// 화면 설정. 카카오 JavaScript 키는 화면에 들어가는 키라 여기 둔다(카카오 콘솔에서 도메인 제한).
// 브이월드 키는 여기 넣지 않는다. 중계 서버(infra/vworld-proxy) 주소만 적는다.
export const KAKAO_JS_KEY = 'ff4d39d8f84bb2dc42104710dd42ed65';
export const VWORLD_PROXY = 'https://kq4myp82hsknz06n.cx7.lambda-web.ap-northeast-2.on.aws';   // 브이월드 중계 서버(AWS, 키는 거기에만 있음)
export const VWORLD_LAYER = 'lt_l_frstclimb';   // 산림청 등산로. 2026-12-18 대둔산에서 위치가 맞는 것 확인
export const NAVI_PROXY = 'https://9j3cy3287lwxk2sg.cx7.lambda-web.ap-northeast-2.on.aws';   // 카카오 자동차 시간 중계 서버(AWS, infra/navi-proxy). 비어 있으면 걷는 시간만 보여 준다
// 위치공유 저장소(Firebase, 싱가포르). 주소는 공개되어도 되고, 보호는 규칙(infra/firebase/rules.json)이 한다. 비우면 위치공유 없이 문자 답장만 쓴다.
export const LIVE_DB = 'https://mountain-guide-e0d03-default-rtdb.asia-southeast1.firebasedatabase.app';
export const START = { lat: 36.1235, lon: 127.3215, level: 6 };   // 금산 대둔산
export const TILE_MAX_LEVEL = 7;    // 이보다 넓게 보면 조각을 받지 않는다
export const OSM_MAX_LEVEL = 5;     // 비공식(OSM) 선은 이 레벨 이하에서만 그린다
