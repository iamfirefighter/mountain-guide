// 지도 층. 카카오를 아는 유일한 파일이다. 나중에 브이월드 지도로 바꿀 때 이 파일만 같은 모양으로 새로 쓴다.
// 내보내는 것: createMap(el, opts) → Promise<지도 객체>. 지도 객체의 함수는 아래 반환값에 모두 있다.
import { trailColor, PICKED } from './layers.js';


function loadSdk(key) {
  if (globalThis.kakao?.maps) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (!key) { reject(new Error('카카오 JavaScript 키가 없습니다 (web/js/config.js)')); return; }
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
    const late = setTimeout(() => reject(new Error('카카오 지도가 늦어집니다')), 10000);   // 신호가 약하면 계속 기다리지 않는다
    s.onload = () => kakao.maps.load(() => { clearTimeout(late); resolve(); });
    s.onerror = () => reject(new Error('카카오 지도를 불러오지 못했습니다 (인터넷 연결 또는 키 도메인 확인)'));
    document.head.appendChild(s);
  });
}

const SYMBOL = { peak: '▲', heli: 'H', hoist: '', open: '', cable: '', entrance: '◆', landmark: '★', spot: '·' };

export async function createMap(el, { key, center, level }) {
  await loadSdk(key);
  const K = kakao.maps;
  const map = new K.Map(el, { center: new K.LatLng(center.lat, center.lon), level });
  const geocoder = new K.services.Geocoder();
  let lines = [], marks = [], rects = [], pins = [], picked = [], live = [], me = null, vw = null;

  // 브이월드 층은 우리 선과 똑같은 자리에 깔리므로, 켜 두면 우리 선을 흐리게 해서 비교할 수 있게 한다.
  const lineOpacity = official => (vw ? 0.25 : official ? 0.9 : 0.75);
  const ll = (lat, lon) => new K.LatLng(lat, lon);
  const clear = arr => { for (const o of arr) o.setMap(null); arr.length = 0; };

  function overlay(lat, lon, cls, text, onClick, z = 3, yAnchor = 0.5) {
    const div = document.createElement('div');
    div.className = 'sym ' + cls;
    if (text) div.textContent = text;
    if (onClick) div.addEventListener('click', e => { e.stopPropagation(); onClick(); });
    const o = new K.CustomOverlay({ position: ll(lat, lon), content: div, xAnchor: 0.5, yAnchor, zIndex: z, clickable: true });
    o.setMap(map);
    return o;
  }

  return {
    center() { const c = map.getCenter(); return { lat: c.getLat(), lon: c.getLng() }; },
    level: () => map.getLevel(),
    resize() { map.relayout(); },
    bounds() {
      const b = map.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
      return { south: sw.getLat(), west: sw.getLng(), north: ne.getLat(), east: ne.getLng() };
    },
    onIdle(cb) { K.event.addListener(map, 'idle', cb); },
    onClick(cb) { K.event.addListener(map, 'click', e => cb(e.latLng.getLat(), e.latLng.getLng())); },
    // 카드가 가린 만큼(pad) 비켜서, 그 자리가 보이는 곳 한가운데에 오게 한다.
    panTo(lat, lon, lvl, { left = 0, bottom = 0 } = {}) {
      if (lvl) map.setLevel(lvl);
      const w = el.clientWidth, h = el.clientHeight, a = this.at(w / 2, h / 2), b = this.at((w + left) / 2, (h - bottom) / 2);
      map.panTo(ll(lat + a.lat - b.lat, lon + a.lon - b.lon));
    },
    setTrails(trails, onClick) {
      clear(lines);
      for (const t of trails) {
        const official = t.detail;
        const line = new K.Polyline({
          map, path: t.coords.map(([lon, lat]) => ll(lat, lon)),
          strokeWeight: official ? 4 : 3,
          strokeColor: trailColor(t),
          strokeOpacity: lineOpacity(official), strokeStyle: official ? 'solid' : 'shortdash',
        });
        K.event.addListener(line, 'click', e => onClick(t, e.latLng.getLat(), e.latLng.getLng()));
        line.official = official;
        lines.push(line);
      }
    },
    // 고른 등산로 토막들을 굵게 칠한다. 빈 목록이면 지운다.
    pickTrails(list) {
      clear(picked);
      const paths = list.map(t => t.coords.map(([lon, lat]) => ll(lat, lon)));
      for (const path of paths) for (const [w, c, z] of [[11, '#fff', 8], [6, PICKED, 9]]) picked.push(new K.Polyline({ map, path, strokeWeight: w, strokeColor: c, strokeOpacity: 0.95, zIndex: z }));
    },
    at(x, y) { const c = map.getProjection().coordsFromContainerPoint(new K.Point(x, y)); return { lat: c.getLat(), lon: c.getLng() }; },
    setPoints(points, onClick) {
      clear(marks);
      for (const p of points) {
        let cls = p.kind, text = SYMBOL[p.kind] ?? '';
        if (p.kind === 'sign') { text = ''; if (p.callable === false) cls += ' nocall'; if (p.num_mismatch) cls += ' mismatch'; }
        marks.push(overlay(p.lat, p.lon, cls, text, () => onClick(p), p.kind === 'sign' ? 4 : 3));
      }
    },
    // pad: 패널에 가리는 쪽 여백(px) {left, bottom}
    showRects(list, pad = {}) {
      clear(rects);
      for (const r of list) {
        rects.push(new K.Rectangle({ map, bounds: new K.LatLngBounds(ll(r.south, r.west), ll(r.north, r.east)),
          strokeWeight: 2, strokeColor: '#bb2d22', strokeOpacity: 0.9, fillColor: '#bb2d22', fillOpacity: 0.12 }));
      }
      if (list.length) this.fit(list.flatMap(r => [[r.south, r.west], [r.north, r.east]]), pad);
    },
    fit(points, pad = {}) {
      const b = new K.LatLngBounds();
      for (const [lat, lon] of points) b.extend(ll(lat, lon));
      map.setBounds(b, 40, 80, 30 + (pad.bottom ?? 0), 80 + (pad.left ?? 0));   // 이름표와 오른쪽 버튼 자리
    },
    // 가장 가까운 주차장(카카오 장소) → [이름, 위도, 경도] 또는 null
    parking(lat, lon) {
      return new Promise(res => new K.services.Places().categorySearch('PK6', (r, st) =>
        res(st === K.services.Status.OK ? r.map(x => [x.place_name, Number(x.y), Number(x.x)]) : []),
      { location: ll(lat, lon), radius: 10000, sort: K.services.SortBy.DISTANCE }));
    },
    // 이름으로 카카오 장소 찾기: 지금 보는 곳 둘레와 전국. [{name, kind, lat, lon, addr}]
    // got을 주면 오는 대로 거기에도 담는다. 신호가 느려도 먼저 온 것은 쓸 수 있다.
    async places(text, lat, lon, got = []) {
      const P = new K.services.Places();
      const ask = opt => new Promise(res => {
        const all = [];
        P.keywordSearch(text, (r, st, page) => {
          if (st !== K.services.Status.OK) return res(all);
          const rows = r.map(x => ({ name: x.place_name, kind: x.category_name, lat: Number(x.y), lon: Number(x.x), addr: x.address_name }));
          all.push(...rows); got.push(...rows);
          if (page?.hasNextPage) page.nextPage(); else res(all);
        }, opt);
      });
      return (await Promise.all([ask({ location: ll(lat, lon), radius: 20000, sort: K.services.SortBy.DISTANCE }), ask({ location: ll(lat, lon) })])).flat();
    },
    // 정확한 자리에는 과녁 점을, 이름표는 그 위에 띄운다.
    // drop을 주면 이름표에 ×가 붙고, 누르면 drop을 부른다.
    pin(lat, lon, label, guess = false, drop = null) {
      const c = guess ? ' guess' : '', tag = overlay(lat, lon, 'mark' + c, label, null, guess ? 13 : 11, 1.8);
      if (drop) {
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'drop'; x.textContent = '×'; x.setAttribute('aria-label', '찍은 위치 지우기');
        x.addEventListener('click', e => { e.stopPropagation(); drop(); });
        tag.getContent().append(x);
      }
      pins.push(overlay(lat, lon, 'here' + c, '', null, guess ? 12 : 10), tag);
    },
    // 찍은 자리에서 등산로의 가장 가까운 자리까지 잇는 선. 고른 길과 함께 지워진다.
    link(from, to) {
      picked.push(new K.Polyline({ map, path: [ll(...from), ll(...to)], strokeWeight: 3, strokeColor: '#14213a', strokeOpacity: 0.9, strokeStyle: 'shortdash', zIndex: 10 }),
        overlay(...to, 'foot', '', null, 9));
    },
    clearPins() { clear(pins); clear(rects); },
    // 위치공유로 받은 사람들 [{lat, lon, label, person, old}]. 검색이나 찍기로 지워지지 않는다.
    setLive(list) {
      clear(live);
      for (const p of list) { const c = `${p.person ? ' person' : ' mate'}${p.old ? ' old' : ''}`; const os = [overlay(p.lat, p.lon, 'here' + c, '', null, 14), overlay(p.lat, p.lon, 'mark' + c, p.label, null, 15, 1.8)];
        if (p.color) for (const o of os) o.getContent().style.setProperty('--c', p.color);
        if (p.person && p.ring) live.push(new K.Circle({ map, center: ll(p.lat, p.lon), radius: p.ring, strokeWeight: 2, strokeColor: '#bb2d22', strokeOpacity: 0.9, strokeStyle: 'dash', fillColor: '#bb2d22', fillOpacity: 0.1, zIndex: 6 }));
        live.push(...os); }
    },
    setMe(lat, lon) { if (me) me.setMap(null); me = overlay(lat, lon, 'me', '', null, 7); },
    clearMe() { if (me) me.setMap(null); me = null; },
    setSatellite(on) { map.setMapTypeId(on ? K.MapTypeId.HYBRID : K.MapTypeId.ROADMAP); },
    // 브이월드 WMS를 카카오 타일 위에 얹는다(EPSG:5181, 카카오 타일 체계). 키는 중계 서버가 붙인다.
    setVworld(proxy, layer) {
      if (vw) { map.removeOverlayMapTypeId(K.MapTypeId.VWORLD); vw = null; }
      const fade = () => { for (const l of lines) l.setOptions({ strokeOpacity: lineOpacity(l.official) }); };
      if (!proxy) { fade(); return; }
      K.Tileset.add('VWORLD', new K.Tileset({
        width: 256, height: 256,
        getTile(x, y, z) {
          const size = 256 * 0.25 * 2 ** (z - 1);
          const minx = -30000 + x * size, miny = -60000 + y * size;
          const img = document.createElement('img');
          img.referrerPolicy = 'origin';   // 중계 서버가 Referer로 허용한 주소인지 본다
          img.src = `${proxy}/wms?service=WMS&request=GetMap&version=1.3.0&layers=${layer}&styles=${layer}`
            + `&crs=EPSG:5181&bbox=${minx},${miny},${minx + size},${miny + size}&width=256&height=256&format=image/png&transparent=true`;
          img.width = 256; img.height = 256;
          return img;
        },
      }));
      map.addOverlayMapTypeId(K.MapTypeId.VWORLD);
      vw = true;
      fade();
    },
    regionName(lat, lon) {
      return new Promise(res => geocoder.coord2RegionCode(lon, lat, (r, st) =>
        res(st === K.services.Status.OK && r[0] ? (r.find(x => x.region_type === 'B') ?? r[0]).address_name : '')));
    },
    // 지번 주소: '충청남도 ○○군 ○○면 ○○리 산 1'. 지번을 못 찾으면 리까지만
    async address(lat, lon) {
      const area = await this.regionName(lat, lon);
      const a = await new Promise(res => geocoder.coord2Address(lon, lat, (r, st) => res(st === K.services.Status.OK && r[0]?.address)));
      if (!area || !a?.main_address_no) return area;
      return `${area} ${a.mountain_yn === 'Y' ? '산 ' : ''}${a.main_address_no}${a.sub_address_no ? `-${a.sub_address_no}` : ''}`;
    },
    // 면·리나 번지 주소로 찾기. 같은 이름이 여러 곳이면 모두 [{name, lat, lon}]. 건물 이름이 있으면 괄호로 붙인다.
    regions(text) {
      return new Promise(res => geocoder.addressSearch(text, (r, st) =>
        res(st === K.services.Status.OK ? r.map(x => ({ name: x.address_name + (x.road_address?.building_name ? ` (${x.road_address.building_name})` : ''), lat: Number(x.y), lon: Number(x.x) })) : [])));
    },
    geocode(addr) {
      return new Promise(res => geocoder.addressSearch(addr, (r, st) =>
        res(st === K.services.Status.OK && r[0] ? { lat: Number(r[0].y), lon: Number(r[0].x) } : null)));
    },
  };
}
