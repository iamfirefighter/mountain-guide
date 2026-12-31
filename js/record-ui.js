// '기록' 카드: 버튼을 누르면 시각을 먼저 저장하고, 자리는 잡히는 대로 덧붙인다. 사진은 이 휴대폰의 IndexedDB에만 둔다.
import { STEPS, lastOf, newId, fresh, add, change, drop, inOrder, parse, hm, day, localInput, fromInput, zip, setFig1, photoIds, foundAt, pickFig, putFig } from './record.js';
import { values, build, reportName } from './report.js';
import { locate } from './gps.js';

const KEY = 'sanak-record', PHOTO_PX = 1600, PLACE_MS = 90000, LIVE_PHOTO_MS = 120000, WEEK_MS = 7 * 86400000, ADDR_MS = 5000;
const FIG = { fig2: '현장사진', fig3: '인계 사진' };

const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let dbp = null;
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('sanak-record', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos');
  r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); };
});
const photos = async mode => (await db()).transaction('photos', mode).objectStore('photos');
const putPhoto = async (id, blob) => wait((await photos('readwrite')).put(blob, id));
const getPhoto = async id => wait((await photos('readonly')).get(id));
const cutPhoto = async id => wait((await photos('readwrite')).delete(id)).catch(() => {});

async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, PHOTO_PX / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); img.close();
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('사진'))), 'image/jpeg', 0.85));
}

// 동향보고 그림 칸 비율(15874:11470)에 맞춰 가운데를 자른다. 그대로 넣으면 한글이 눌러 넣는다.
async function crop(blob) {
  const img = await createImageBitmap(blob), r = 15874 / 11470, w = Math.min(img.width, img.height * r), h = w / r;
  const c = document.createElement('canvas'); c.width = Math.round(Math.min(1000, w)); c.height = Math.round(c.width / r);
  c.getContext('2d').drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, c.width, c.height); img.close();
  const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  return new Uint8Array(await b.arrayBuffer());
}
function save(files, type, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zip(files, Date.now())], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// box: 카드 자리, show(html): 카드 띄우기, esc, nppn(lat, lon), alt(lat, lon, gps): 고도 글
// me(): 따라가는 중인 내 위치(없으면 null)
// address(lat, lon): 지번 주소 글(모르면 빈 글)
// look(발견 기록, 닫을 때): 그 자리를 위성 전체 화면으로 띄운다. 못 띄우면 이유 글을 돌려준다.
export function recorder({ box, show, esc, nppn, alt, look, address, me }) {
  let store = { cur: '', logs: [] }, open = '', album = false, urls = [];
  const here = () => box.querySelector('#rec');
  const say = t => { const m = box.querySelector('.rec-msg'); if (!m) return; m.textContent = t; if (t) m.scrollIntoView({ block: 'nearest' }); };
  const read = () => { try { store = parse(localStorage.getItem(KEY)); } catch { /* 저장소가 막힘: 화면에만 */ } };
  const cur = () => store.logs.find(l => l.id === store.cur);
  function write(next) {
    store = next;
    try { localStorage.setItem(KEY, JSON.stringify(store)); return true; }
    catch { say('이 휴대폰에 저장하지 못했습니다. 화면을 닫기 전에 캡처해 두세요.'); return false; }
  }
  const edit = f => { read(); return write({ ...store, logs: store.logs.map(l => (l.id === store.cur ? f(l) : l)) }); };
  const editIn = (id, f) => { read(); return write({ ...store, logs: store.logs.map(l => (l.id === id ? f(l) : l)) }); };

  function render(msg = '') {
    read();
    if (!cur()) { const l = fresh(Date.now()); write({ cur: l.id, logs: [...store.logs, l] }); }
    urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
    const log = cur(), list = inOrder(log);
    let d = '';
    const rows = list.map(e => {
      const head = day(e.at) !== d ? `<li class="rec-day">${esc(d = day(e.at))}</li>` : '';
      const spot = e.nppn ? `${esc(e.nppn)}${e.alt ? ` · 고도 ${esc(e.alt)}` : ''}${e.acc > 50 ? ` · 오차 약 ${e.acc}m` : ''}${e.old ? ` · ${e.old}분 전 위치` : ''}` : e.finding && Date.now() - e.at < PLACE_MS + 10000 ? '위치 잡는 중…' : e.finding || e.noPlace ? '위치 못 잡음' : '';
      const form = open !== e.id ? '' : `<div class="rec-form"><label>시각<input type="datetime-local" class="rec-time" value="${localInput(e.at)}"></label>
        ${e.photo ? Object.entries(FIG).map(([k, n]) => `<button type="button" class="rec-pick2" data-do="${k}" aria-pressed="${log[k] === e.id}">${log[k] === e.id ? `'${n}' 칸에 넣었음 (누르면 뺌)` : `보고서 '${n}' 칸에 넣기`}</button>`).join('') : ''}<div><button type="button" data-do="save">저장</button><button type="button" data-do="drop">지우기</button></div></div>`;
      return `${head}<li data-id="${esc(e.id)}"><button type="button" class="rec-row" data-do="open" aria-expanded="${open === e.id}"><b>${hm(e.at)}</b><span><strong>${esc(e.what)}${e.pressed ? ' <em>고침</em>' : ''}${Object.keys(FIG).filter(k => log[k] === e.id).map(k => ` <em>${FIG[k]}</em>`).join('')}</strong>${spot ? `<small>${spot}</small>` : ''}${e.note ? `<small class="rec-memo">${esc(e.note)}</small>` : ''}</span>${e.photo ? '<img alt="기록한 사진" hidden>' : ''}<i aria-hidden="true">고치기</i></button>${form}</li>`;
    }).join('');
    const pick = store.logs.length < 2 ? '' : `<label class="rec-pick">보는 기록 <select>${[...store.logs].reverse().map(l => `<option value="${esc(l.id)}"${l.id === store.cur ? ' selected' : ''}>${esc(day(inOrder(l)[0]?.at ?? l.at))} ${hm(inOrder(l)[0]?.at ?? l.at)} · ${l.entries.length}건</option>`).join('')}</select></label>`;
    show(`<div id="rec"><div class="rec-top"><h2>출동 기록</h2><button type="button" class="rec-wipe" data-do="wipe">이 기록 지우기</button></div><p class="small">누르면 그 시각이 적힙니다. 이 휴대폰에만 저장됩니다.</p>${pick}
      <div class="rec-steps">${STEPS.map((s, i) => { const e = lastOf(log, s); return `<button type="button" data-step="${i}"${e ? ' class="done"' : ''}>${esc(s.name)}${e ? `<small>${hm(e.at)}</small>` : ''}</button>`; }).join('')}</div>
      <p class="rec-msg" role="status">${esc(msg)}</p>
      ${rows ? `<ol class="rec-list">${rows}</ol>
      <h3 class="rec-h">보고서 그림</h3>
      <p class="small">칸을 눌러 넣으세요. 위치도는 위성지도가 열리고, 사진은 앨범이 열립니다.</p>
      <div class="rec-figs"><label><img id="rec-f1" alt="위치도" hidden><b>위치도</b><small>${log.fig1 ? '눌러서 바꾸기' : '눌러서 넣기'}</small><input type="file" accept="image/*" data-fig="fig1"></label>
        <label><img id="rec-f2" alt="현장사진" hidden><b>현장사진</b><small>${log.fig2 ? '눌러서 바꾸기' : '눌러서 넣기'}</small><input type="file" accept="image/*" data-fig="fig2"></label>
        <label><img id="rec-f3" alt="인계 사진" hidden><b>인계 사진</b><small>${log.fig3 ? '눌러서 바꾸기' : '눌러서 넣기'}</small><input type="file" accept="image/*" data-fig="fig3"></label></div>
      <button type="button" class="rec-send" data-do="report">동향보고 만들기 (한글 파일)</button>` : ''}
      ${rows ? '<div class="rec-end"><button type="button" data-do="new">새 출동 기록 시작</button></div>' : ''}</div>`);
    for (const id of photoIds(log)) getPhoto(id).then(b => {
      if (!b) return;
      const u = URL.createObjectURL(b); urls.push(u);
      for (const img of [box.querySelector(`[data-id="${id}"] img`), log.fig1?.id === id && box.querySelector('#rec-f1'), log.fig2 === id && box.querySelector('#rec-f2'), log.fig3 === id && box.querySelector('#rec-f3')]) if (img) { img.src = u; img.hidden = false; }
    }).catch(() => {});
  }
  // 고치는 중이면 화면을 다시 그리지 않는다(쓰던 글이 날아가지 않게).
  const redraw = () => { if (here() && !open) render(box.querySelector('.rec-msg').textContent); };

  function place(logId, id) {
    const set = patch => { editIn(logId, l => change(l, id, { finding: undefined, ...patch })); redraw(); };
    let n = 0;
    locate(navigator.geolocation, me(), async fix => {
      if (!fix) return set({ noPlace: true });
      const { lat, lon, acc, old } = fix, mine = ++n;
      set({ lat, lon, acc, old: old || undefined, nppn: nppn(lat, lon) || '', alt: undefined });
      const text = await alt(lat, lon, fix.alt).catch(() => '');
      if (text && mine === n) set({ alt: text });
    }, PLACE_MS);
  }
  function press(what, withPlace, extra = {}) {
    const e = { id: newId(), what, at: Date.now(), ...(withPlace ? { finding: true } : {}), ...extra };
    const ok = edit(l => add(l, e));
    if (withPlace) place(store.cur, e.id);
    navigator.vibrate?.(30);
    navigator.storage?.persist?.().catch(() => {});
    return { e, ok };
  }

  const photoEntry = f => {
    const now = Date.now(), at = f.lastModified > now - WEEK_MS && f.lastModified <= now ? f.lastModified : now;
    return { e: { id: newId(), what: '사진', at, photo: true, src: `${f.size}-${f.lastModified}` }, live: now - at < LIVE_PHOTO_MS };
  };
  function fig1Album() {
    open = ''; render(); box.querySelector('.rec-h')?.scrollIntoView({ block: 'start' });
    album = true; box.querySelector('[data-fig=fig1]')?.click(); album = false;
  }
  async function addFig(key, file) {
    const logId = store.cur, { e, live } = photoEntry(file);
    say('사진 저장 중…');
    try { await putPhoto(e.id, await shrink(file)); } catch { say('사진을 저장하지 못했습니다. 휴대폰 사진첩에는 남겨 두세요.'); return; }
    if (live) e.finding = true;
    editIn(logId, l => putFig(l, key, e));
    if (!store.logs.find(l => l.id === logId)?.entries.some(x => x.id === e.id)) cutPhoto(e.id);   // 이미 있던 사진
    else if (live) place(logId, e.id);
    open = ''; if (here()) render(`보고서 '${FIG[key]}' 칸에 넣었습니다.`);
  }
  async function addFig1(file) {
    const id = newId(), logId = store.cur, old = cur().fig1?.id;
    say('그림 저장 중…');
    try { await putPhoto(id, await shrink(file)); } catch { say('위치도를 저장하지 못했습니다.'); return; }
    if (editIn(logId, l => setFig1(l, { id, at: Date.now() })) && old) cutPhoto(old);
    open = ''; if (here()) render('위치도를 넣었습니다.');
  }

  async function saveReport() {
    say('동향보고 만드는 중…');
    const log = cur(), spot = foundAt(log), res = await fetch('data/report-form.json');
    if (!res.ok) throw new Error('서식');
    const form = await res.json();
    const place = spot ? await Promise.race([address(spot.lat, spot.lon).catch(() => ''), new Promise(r => setTimeout(r, ADDR_MS, ''))]) : '';
    const found = lastOf(log, STEPS[2]);
    const why = place ? '' : spot ? '주소를 받지 못해 장소가 비었습니다. 인터넷이 될 때 다시 만드세요.'
      : !found ? `장소가 비었습니다. '${STEPS[2].name}'을 누른 뒤 다시 만드세요.`
      : found.finding && Date.now() - found.at < PLACE_MS ? '아직 위치를 잡는 중이라 장소가 비었습니다. 잠시 뒤 다시 만드세요.'
      : `위치를 못 잡아 장소가 비었습니다. '내위치'가 나온 뒤 '${STEPS[2].name}'을 다시 누르고 만드세요.`;
    let lost = 0;
    const pics = await Promise.all([log.fig1?.id, log.fig2, log.fig3].map(async id => {
      if (!id) return null;
      try { return await crop(await getPhoto(id)); } catch { lost++; return null; }
    }));
    save(build(form, values(log, place, Date.now()), pics), 'application/hwp+zip', reportName(log));
    say(['내려받기 폴더에 저장했습니다. 한글에서 파란 글씨로 된 곳을 모두 고치세요.', why, spot?.old && `구조대상자 위치가 누르기 ${spot.old}분 전 것입니다. 확인하세요.`, spot?.acc > 50 && `구조대상자 위치의 오차가 약 ${spot.acc}m입니다. 확인하세요.`, lost && `사진 ${lost}장은 읽지 못해 빠졌습니다.`].filter(Boolean).join(' '));
  }

  box.addEventListener('click', async ev => {
    if (!here()) return;
    // 위치도 칸: 발견 자리를 위성지도로 띄우고, 캡처한 뒤 앨범을 연다. 띄울 수 없으면 앨범이 바로 열린다.
    if (ev.target.dataset.fig === 'fig1' && !album) {
      const spot = foundAt(cur());
      if (spot && !look(spot, fig1Album)) ev.preventDefault();
      return;
    }
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.step) {
      const s = STEPS[b.dataset.step], had = lastOf(cur(), s);
      if (had && !confirm(`'${s.name}'은 이미 기록했습니다. 한 번 더 기록할까요?`)) return;
      open = ''; const { ok } = press(s.name, s.place); if (ok) render(`${s.name} 기록했습니다.`); return;
    }
    const id = b.closest('li')?.dataset.id, act = b.dataset.do;
    if (act === 'open') { open = open === id ? '' : id; render(); }
    if (act === 'save') {
      const li = b.closest('li'), e = cur().entries.find(x => x.id === id), v = li.querySelector('.rec-time').value;
      const at = v === localInput(e.at) ? e.at : fromInput(v, Date.now());
      if (at === null) { say('시각을 다시 확인하세요. 지금보다 뒤의 시각은 적을 수 없습니다.'); box.querySelector('.rec-msg').scrollIntoView({ block: 'center' }); return; }
      const ok = edit(l => change(l, id, { at })); if (ok) { open = ''; render('고쳤습니다.'); }
    }
    if (act === 'drop' && confirm('이 줄을 지울까요? 되돌릴 수 없습니다.')) { edit(l => drop(l, id)); cutPhoto(id); open = ''; render('지웠습니다.'); }
    if (FIG[act]) { const ok = edit(l => pickFig(l, act, id)); if (ok) { open = ''; render(cur()[act] ? `보고서 '${FIG[act]}' 칸에 넣었습니다.` : `보고서 '${FIG[act]}' 칸에서 뺐습니다.`); } }
    if (act === 'report') saveReport().catch(() => say('동향보고를 만들지 못했습니다. 인터넷이 될 때 다시 누르세요.'));
    if (act === 'new' && confirm('새 출동 기록을 시작할까요? 지금 기록은 남아 있습니다.')) { const l = fresh(Date.now()); open = ''; if (write({ cur: l.id, logs: [...store.logs, l] })) render(); }
    if (act === 'wipe' && store.logs.length < 2 && !cur().entries.length && !cur().fig1) say('지울 기록이 없습니다.');
    else if (act === 'wipe' && confirm('이 출동의 기록과 사진을 모두 지울까요? 되돌릴 수 없습니다. 보고서를 다 쓴 뒤에 지우세요.')) {
      const gone = cur(), logs = store.logs.filter(l => l !== gone);
      photoIds(gone).forEach(cutPhoto);
      open = ''; if (write({ cur: logs.at(-1)?.id ?? '', logs })) render('지웠습니다.');
    }
  });
  box.addEventListener('change', ev => {
    if (!here()) return;
    const key = ev.target.dataset.fig;
    if (key) { const f = ev.target.files[0]; ev.target.value = ''; if (f) { if (key === 'fig1') addFig1(f); else addFig(key, f); } return; }
    if (ev.target.matches('.rec-pick select')) { open = ''; write({ ...store, cur: ev.target.value }); render(); }
  });
  return { show: () => { open = ''; render(); }, busy: () => !!here() };
}
