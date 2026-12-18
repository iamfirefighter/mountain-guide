// 서비스워커: 앱 파일은 설치 때 저장, data/는 네트워크 먼저·실패하면 저장본, 카카오 SDK 스크립트는 저장본도 둔다.
const APP = 'sanak-app-v1', DATA = 'sanak-data', SDK = 'sanak-sdk';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/config.js', 'js/map.js', 'js/search.js',
  'js/nppn.js', 'js/korean.js', 'js/tiles.js', 'data/manifest.json', 'data/index.json'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sanak-app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) ?? (await caches.match(req)) ?? Response.error();
  }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    e.respondWith(networkFirst(e.request, url.pathname.includes('/data/') ? DATA : APP));
  } else if (url.hostname === 'dapi.kakao.com' || url.hostname.endsWith('daumcdn.net') && url.pathname.endsWith('.js')) {
    e.respondWith(networkFirst(e.request, SDK));
  }
});
