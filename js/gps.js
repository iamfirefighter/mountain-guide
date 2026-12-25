// 내 위치 따라가기. 찾는 중인지, 왜 안 되는지를 꼭 말해 준다.
// onFix({lat, lon, acc, alt(m 또는 null), first}) · onStatus(글, 멈췄는지). 돌려주는 함수를 부르면 멈춘다.
// 휴대폰에 따라 해수면이 아닌 다른 기준으로 재서 한국에서는 20~30m 높게 나올 수 있다.

export function follow(geo, { onFix, onStatus }) {
  if (!geo) { onStatus('이 기기에서는 위치를 쓸 수 없습니다.', true); return () => {}; }
  let got = false, id = null, done = false;
  const stop = () => { done = true; if (id !== null) geo.clearWatch(id); };
  onStatus('위치를 찾는 중입니다. 신호가 없는 곳에서는 하늘이 보이는 밖에서 1~2분 걸릴 수 있습니다.', false);
  id = geo.watchPosition(
    ({ coords: c }) => {
      if (done) return;
      const first = !got; got = true;
      onFix({ lat: c.latitude, lon: c.longitude, acc: Math.round(c.accuracy), alt: Number.isFinite(c.altitude) ? Math.round(c.altitude) : null, first });
    },
    err => {
      if (done) return;
      if (err.code === 1) {
        stop();
        onStatus('위치 권한이 꺼져 있습니다. 휴대폰 설정에서 위치(GPS)를 켜고, 브라우저의 이 사이트 위치 권한을 허용한 뒤 다시 눌러 주세요.', true);
      } else if (!got) {
        onStatus('아직 위치를 못 잡았습니다. 계속 찾고 있습니다. 하늘이 보이는 곳으로 나가고, 휴대폰의 위치(GPS)가 켜져 있는지 확인해 주세요.', false);
      }
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  if (done) geo.clearWatch(id);
  return stop;
}

// 기록용 위치 한 번. last: 따라가는 중인 내 위치 {lat, lon, acc, alt, at}(없으면 null). 15초 안의 것이면 그대로 쓴다.
// 더 오래됐으면(30분까지) 일단 쓰고 old(몇 분 전)를 달아 두었다가 새 위치가 오면 바꾼다. 끝내 못 잡으면 set(null).
export function locate(geo, last, set, ms = 90000) {
  const age = last ? Date.now() - last.at : Infinity, use = age <= 30 * 60000;
  if (use) { const { at, ...fix } = last; set({ ...fix, old: age <= 15000 ? 0 : Math.max(1, Math.round(age / 60000)) }); if (age <= 15000) return; }
  let stop = null, timer = null, over = false;
  const end = fix => { if (over) return; over = true; clearTimeout(timer); stop?.(); if (fix || !use) set(fix); };
  stop = follow(geo, { onFix: ({ first, ...fix }) => end({ ...fix, old: 0 }), onStatus: (_, stopped) => { if (stopped) end(null); } });
  if (over) stop(); else timer = setTimeout(end, ms, null);
}
