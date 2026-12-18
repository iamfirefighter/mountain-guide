// 화면 설정. 카카오 JavaScript 키는 화면에 들어가는 키라 여기 둔다(카카오 콘솔에서 도메인 제한).
// 브이월드 키는 여기 넣지 않는다. 중계 서버(infra/vworld-proxy) 주소만 적는다.
export const KAKAO_JS_KEY = 'ff4d39d8f84bb2dc42104710dd42ed65';
export const VWORLD_PROXY = '';                 // 예: https://xxxx.lambda-url.ap-northeast-2.on.aws
export const VWORLD_LAYER = 'lt_l_frstclimb';   // 확인 전 후보 이름(infra/vworld-proxy/README.md)
export const START = { lat: 36.1235, lon: 127.3215, level: 6 };   // 금산 대둔산
export const TILE_MAX_LEVEL = 7;    // 이보다 넓게 보면 조각을 받지 않는다
export const OSM_MAX_LEVEL = 5;     // 비공식(OSM) 선은 이 레벨 이하에서만 그린다
