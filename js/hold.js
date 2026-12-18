// 길게 누르기(PC는 오른쪽 클릭도). 끌기·두 손가락은 빼고, 손을 뗄 때 '살짝 누름'으로 또 세지 않게 알려 준다.
const HOLD_MS = 1000, MOVE_PX = 10, AFTER_MS = 500;

export function onHold(el, cb, { set = setTimeout, clear = clearTimeout, now = Date.now } = {}) {
  const down = new Set();
  let timer = null, from = null, fired = false, until = 0;
  const stop = () => { if (timer !== null) clear(timer); timer = null; };
  const fire = (x, y) => { stop(); fired = true; until = now() + AFTER_MS; cb(x, y); };
  const on = (type, f) => el.addEventListener(type, f, true);
  on('pointerdown', e => {
    stop();
    down.add(e.pointerId);
    if (down.size > 1) return;
    fired = false; from = [e.clientX, e.clientY];
    if (e.button === 0) timer = set(() => fire(...from), HOLD_MS);
  });
  on('pointermove', e => { if (timer !== null && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > MOVE_PX) stop(); });
  const up = e => { stop(); down.delete(e.pointerId); if (fired) until = now() + AFTER_MS; };
  on('pointerup', up); on('pointercancel', up);
  on('contextmenu', e => { e.preventDefault(); if (!fired) fire(e.clientX, e.clientY); });
  return { justHeld: () => fired && (down.size > 0 || now() < until) };
}
