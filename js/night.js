// 저녁 6시부터 아침 6시까지는 눈이 덜 부신 야간 색을 쓴다. 휴대폰·PC의 시계를 따른다.
export const NIGHT_FROM = 18, NIGHT_TO = 6;
export const isNight = d => d.getHours() >= NIGHT_FROM || d.getHours() < NIGHT_TO;

const often = f => {
  setInterval(f, 30000);
  document.addEventListener('visibilitychange', f);   // 화면을 껐다 켜면 바로 맞춘다
};
// 앱을 켜 둔 채로 시간이 지나도 바뀌게 한다. 바뀔 때만 set을 부른다.
export function watchNight(set, { now = () => new Date(), every = often } = {}) {
  let last;
  const check = () => { const on = isNight(now()); if (on !== last) set(last = on); };
  check(); every(check);
}
