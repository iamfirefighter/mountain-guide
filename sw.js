// 서비스워커: 앱 파일은 설치 때 저장. 네트워크 먼저, 안 되거나 WAIT_MS 넘게 늦으면 저장본.
// 카카오 지도는 저장하지 않는다. 신호가 없으면 화면이 간이 지도(js/simple-map.js)로 바꿔 그린다.
const APP = 'sanak-app-v71', DATA = 'sanak-data', WAIT_MS = 5000;
// 파일 주소마다 판 번호(?v=)를 붙여 옛 파일과 새 파일이 섞이지 않게 한다. 올릴 때 이 번호와
// index.html·here.html의 번호를 함께 올린다(build/bump.py). 맞지 않으면 시험이 실패한다.
const V = APP.split('-v')[1];
const JS = ['app', 'ask', 'config', 'coord', 'courses', 'est-find', 'gps', 'guess', 'here', 'hold', 'korean', 'layers', 'live', 'map', 'night', 'nppn', 'record', 'record-ui', 'report', 'rescue', 'route', 'search', 'share', 'simple-map', 'tiles', 'walk', 'ways'];
const SHELL = ['./', 'index.html', 'here.html', 'guide.html', `css/app.css?v=${V}`, ...JS.map(f => `js/${f}.js?v=${V}`),
  'data/manifest.json', 'data/index.json', 'data/heli.json', 'data/cable.json', 'data/hoist.json', 'data/report-form.json'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k === 'sanak-sdk' || k.startsWith('sanak-app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  const how = req.mode === 'navigate' ? { ignoreSearch: true } : undefined;
  const saved = async () => (await cache.match(req, how)) ?? (await caches.match(req, how));
  // 브라우저가 잠깐 갖고 있던 옛 것을 쓰지 않게 서버에 매번 확인한다.
  const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
  // 산에서는 신호가 끊기지 않고 약하기만 할 때가 많다. 저장본이 있으면 오래 기다리지 않는다.
  let timer;
  const slow = new Promise(resolve => { timer = setTimeout(async () => { const hit = await saved(); if (hit) resolve(hit); }, WAIT_MS); });
  try {
    return await Promise.race([net, slow]);
  } catch {
    return (await saved()) ?? Response.error();
  } finally { clearTimeout(timer); }
}

// 판 번호가 붙은 파일은 바뀌지 않으므로 저장본을 바로 쓴다(신호가 약해도 빨리 뜬다).
async function savedFirst(req) {
  const cache = await caches.open(APP), hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    if (/\.(js|css)$/.test(url.pathname) && url.searchParams.has('v')) { e.respondWith(savedFirst(e.request)); return; }
    e.respondWith(networkFirst(e.request, url.pathname.includes('/data/') ? DATA : APP));
  }
});
