// 서비스워커: 앱 파일은 설치 때 저장. 네트워크 먼저, 안 되거나 WAIT_MS 넘게 늦으면 저장본.
// 카카오 지도는 저장하지 않는다. 신호가 없으면 화면이 간이 지도(js/simple-map.js)로 바꿔 그린다.
const APP = 'sanak-app-v11', DATA = 'sanak-data', WAIT_MS = 5000;
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/config.js', 'js/map.js', 'js/simple-map.js', 'js/gps.js', 'js/coord.js', 'js/layers.js', 'js/share.js', 'js/rescue.js', 'js/hold.js', 'js/route.js', 'data/heli.json',
  'js/search.js',
  'js/nppn.js', 'js/korean.js', 'js/tiles.js', 'data/manifest.json', 'data/index.json'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k === 'sanak-sdk' || k.startsWith('sanak-app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  const saved = async () => (await cache.match(req)) ?? (await caches.match(req));
  // 앱 파일은 브라우저가 잠깐 갖고 있던 옛 파일을 쓰지 않게 서버에 매번 확인한다(새 파일과 섞이면 고장 난다).
  const net = (name === APP ? fetch(req, { cache: 'no-cache' }) : fetch(req)).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
  // 산에서는 신호가 끊기지 않고 약하기만 할 때가 많다. 저장본이 있으면 오래 기다리지 않는다.
  let timer;
  const slow = new Promise(resolve => { timer = setTimeout(async () => { const hit = await saved(); if (hit) resolve(hit); }, WAIT_MS); });
  try {
    return await Promise.race([net, slow]);
  } catch {
    return (await saved()) ?? Response.error();
  } finally { clearTimeout(timer); }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    e.respondWith(networkFirst(e.request, url.pathname.includes('/data/') ? DATA : APP));
  }
});
