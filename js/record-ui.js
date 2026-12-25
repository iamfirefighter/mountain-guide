// '기록' 카드: 버튼을 누르면 시각을 먼저 저장하고, 자리는 잡히는 대로 덧붙인다. 사진은 이 휴대폰의 IndexedDB에만 둔다.
import { STEPS, lastOf, newId, fresh, add, change, drop, inOrder, parse, hm, day, localInput, fromInput, photoName, toText, zip, setFig1, photoIds, foundAt, pickFig } from './record.js';
import { values, build, reportName } from './report.js';

const KEY = 'sanak-record', PHOTO_PX = 1600, PLACE_MS = 30000, SHARE_MAX = 10, LIVE_PHOTO_MS = 120000, WEEK_MS = 7 * 86400000, ADDR_MS = 5000;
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

// box: 카드 자리, show(html): 카드 띄우기, esc, sendText, nppn(lat, lon), alt(lat, lon, gps): 고도 글
// address(lat, lon): 지번 주소 글(모르면 빈 글)
// look(발견 기록, 닫을 때): 그 자리를 위성 전체 화면으로 띄운다. 못 띄우면 이유 글을 돌려준다.
export function recorder({ box, show, esc, sendText, nppn, alt, look, address }) {
  let store = { cur: '', logs: [] }, open = '', urls = [], blobs = new Map();
  const here = () => box.querySelector('#rec');
  const say = t => { const m = box.querySelector('.rec-msg'); if (!m) return; m.textContent = t; if (t) m.scrollIntoView({ block: 'nearest' }); };
  const read = () => { try { store = parse(localStorage.getItem(KEY)); } catch { /* 저장소가 막힘: 화면에만 */ } };
  const cur = () => store.logs.find(l => l.id === store.cur);
  function write(next) {
    store = next;
    try { localStorage.setItem(KEY, JSON.stringify(store)); return true; }
    catch { say('이 휴대폰에 저장하지 못했습니다. 화면을 닫기 전에 글을 보내 두세요.'); return false; }
  }
  const edit = f => { read(); return write({ ...store, logs: store.logs.map(l => (l.id === store.cur ? f(l) : l)) }); };
  const editIn = (id, f) => { read(); return write({ ...store, logs: store.logs.map(l => (l.id === id ? f(l) : l)) }); };

  function render(msg = '') {
    read();
    if (!cur()) { const l = fresh(Date.now()); write({ cur: l.id, logs: [...store.logs, l] }); }
    urls.forEach(u => URL.revokeObjectURL(u)); urls = []; blobs = new Map();
    const log = cur(), list = inOrder(log);
    let d = '';
    const rows = list.map(e => {
      const head = day(e.at) !== d ? `<li class="rec-day">${esc(d = day(e.at))}</li>` : '';
      const spot = e.nppn ? `${esc(e.nppn)}${e.alt ? ` · 고도 ${esc(e.alt)}` : ''}${e.acc > 50 ? ` · 오차 약 ${e.acc}m` : ''}` : e.finding && Date.now() - e.at < PLACE_MS + 10000 ? '위치 잡는 중…' : e.finding || e.noPlace ? '위치 못 잡음' : '';
      const form = open !== e.id ? '' : `<div class="rec-form"><label>시각<input type="datetime-local" class="rec-time" value="${localInput(e.at)}"></label>
        <label>메모<textarea class="rec-note" rows="2" maxlength="500" placeholder="예) 발목 부목 고정">${esc(e.note)}</textarea></label>
        ${e.photo ? Object.entries(FIG).map(([k, n]) => `<button type="button" class="rec-pick2" data-do="${k}" aria-pressed="${log[k] === e.id}">${log[k] === e.id ? `'${n}' 칸에 넣었음 (누르면 뺌)` : `보고서 '${n}' 칸에 넣기`}</button>`).join('') : ''}<div><button type="button" data-do="save">저장</button><button type="button" data-do="drop">지우기</button></div></div>`;
      return `${head}<li data-id="${esc(e.id)}"><button type="button" class="rec-row" data-do="open" aria-expanded="${open === e.id}"><b>${hm(e.at)}</b><span><strong>${esc(e.what)}${e.pressed ? ' <em>고침</em>' : ''}${Object.keys(FIG).filter(k => log[k] === e.id).map(k => ` <em>${FIG[k]}</em>`).join('')}</strong>${spot ? `<small>${spot}</small>` : ''}${e.note ? `<small class="rec-memo">${esc(e.note)}</small>` : ''}</span>${e.photo ? '<img alt="기록한 사진" hidden>' : ''}<i aria-hidden="true">고치기</i></button>${form}</li>`;
    }).join('');
    const pick = store.logs.length < 2 ? '' : `<label class="rec-pick">보는 기록 <select>${[...store.logs].reverse().map(l => `<option value="${esc(l.id)}"${l.id === store.cur ? ' selected' : ''}>${esc(day(inOrder(l)[0]?.at ?? l.at))} ${hm(inOrder(l)[0]?.at ?? l.at)} · ${l.entries.length}건</option>`).join('')}</select></label>`;
    show(`<div id="rec"><h2>출동 기록</h2><p class="small">누르면 그 시각이 적힙니다. 이 휴대폰에만 저장됩니다.</p>${pick}
      <div class="rec-steps">${STEPS.map((s, i) => { const e = lastOf(log, s); return `<button type="button" data-step="${i}"${e ? ' class="done"' : ''}>${esc(s.name)}${e ? `<small>${hm(e.at)}</small>` : ''}</button>`; }).join('')}</div>
      <div class="rec-more"><button type="button" data-do="note">메모</button><label>사진<input type="file" accept="image/*" multiple></label></div>
      <p class="rec-msg" role="status">${esc(msg)}</p>
      ${rows ? `<ol class="rec-list">${rows}</ol>
      <h3 class="rec-h">보고서 그림</h3>
      <div class="rec-figs"><div><img id="rec-f1" alt="위치도" hidden><b>위치도</b><small>${log.fig1 ? '넣었습니다.' : foundAt(log) ? '아래 버튼을 누르고 화면을 캡처하세요.' : "'구조대상자 발견 및 접촉'을 누르면 그 자리를 띄웁니다."}</small></div>
        <div><img id="rec-f2" alt="현장사진" hidden><b>현장사진</b><small>${log.fig2 ? '넣었습니다.' : '위 목록의 사진을 누르고 고르세요.'}</small></div>
        <div><img id="rec-f3" alt="인계 사진" hidden><b>인계 사진</b><small>${log.fig3 ? '넣었습니다.' : '위 목록의 사진을 누르고 고르세요.'}</small></div></div>
      <div class="rec-more"><button type="button" data-do="look"${foundAt(log) ? '' : ' disabled'}>${log.fig1 ? '위치도 다시 넣기' : '위치도 넣기'}</button><label>앨범에서 고르기<input type="file" accept="image/*" data-fig1></label></div>
      <button type="button" class="rec-send" data-do="report">동향보고 만들기 (한글 파일)</button>
      <button type="button" class="rec-file" data-do="mail">글과 사진 보내기 (메일·카톡)</button>
      <button type="button" class="rec-file" data-do="text">글만 보내기</button>
      <button type="button" class="rec-file" data-do="zip">글과 사진 파일로 저장</button>` : ''}
      <div class="rec-end">${rows ? '<button type="button" data-do="new">새 출동 기록 시작</button>' : ''}${rows || store.logs.length > 1 ? '<button type="button" data-do="wipe">이 기록 지우기</button>' : ''}</div></div>`);
    for (const id of photoIds(log)) getPhoto(id).then(b => {
      if (!b) return;
      blobs.set(id, b);
      const u = URL.createObjectURL(b); urls.push(u);
      for (const img of [box.querySelector(`[data-id="${id}"] img`), log.fig1?.id === id && box.querySelector('#rec-f1'), log.fig2 === id && box.querySelector('#rec-f2'), log.fig3 === id && box.querySelector('#rec-f3')]) if (img) { img.src = u; img.hidden = false; }
    }).catch(() => {});
  }
  // 고치는 중이면 화면을 다시 그리지 않는다(쓰던 글이 날아가지 않게).
  const redraw = () => { if (here() && !open) render(box.querySelector('.rec-msg').textContent); };

  function place(logId, id) {
    const set = patch => { editIn(logId, l => change(l, id, { finding: undefined, ...patch })); redraw(); };
    if (!navigator.geolocation) return set({ noPlace: true });
    navigator.geolocation.getCurrentPosition(async p => {
      const { latitude: lat, longitude: lon, accuracy, altitude } = p.coords;
      const got = { lat, lon, acc: Math.round(accuracy), nppn: nppn(lat, lon) || '' };
      set(got);
      const text = await alt(lat, lon, altitude).catch(() => '');
      if (text) set({ alt: text });
    }, () => set({ noPlace: true }), { enableHighAccuracy: true, timeout: PLACE_MS, maximumAge: 5000 });
  }
  function press(what, withPlace, extra = {}) {
    const e = { id: newId(), what, at: Date.now(), ...(withPlace ? { finding: true } : {}), ...extra };
    const ok = edit(l => add(l, e));
    if (withPlace) place(store.cur, e.id);
    navigator.vibrate?.(30);
    navigator.storage?.persist?.().catch(() => {});
    return { e, ok };
  }

  async function addPhotos(files) {
    const logId = store.cur; let bad = 0, n = 0;
    for (const f of files) {
      say(`사진 저장 중… ${++n}/${files.length}`);
      const now = Date.now(), at = f.lastModified > now - WEEK_MS && f.lastModified <= now ? f.lastModified : now;
      const e = { id: newId(), what: '사진', at, photo: true }, live = now - at < LIVE_PHOTO_MS;
      try { await putPhoto(e.id, await shrink(f)); } catch { bad++; continue; }
      if (live) e.finding = true;
      editIn(logId, l => add(l, e));
      if (live) place(logId, e.id);
    }
    open = ''; if (here()) render(!bad ? `사진 ${files.length}장 기록했습니다.` : `사진 ${bad}장을 저장하지 못했습니다. 휴대폰 사진첩에는 남겨 두세요.`);
  }
  async function addFig1(file) {
    const id = newId(), logId = store.cur, old = cur().fig1?.id;
    say('그림 저장 중…');
    try { await putPhoto(id, await shrink(file)); } catch { say('위치도를 저장하지 못했습니다.'); return; }
    if (editIn(logId, l => setFig1(l, { id, at: Date.now() })) && old) cutPhoto(old);
    open = ''; if (here()) render('위치도를 넣었습니다.');
  }
  // 공유 창을 띄우기만 한다. 받는 사람과 보내기는 사용자가 메일·카톡에서 직접 누른다.
  // 누른 직후에 띄워야 휴대폰이 허락하므로, 사진은 화면을 그릴 때 읽어 둔 것을 쓴다.
  async function mail() {
    const log = cur(), text = toText(log), ids = photoIds(log), got = ids.filter(id => blobs.has(id));
    const files = [new File(['\ufeff' + text.replace(/\n/g, '\r\n')], '출동기록.txt', { type: 'text/plain' }),
      ...got.map(id => new File([blobs.get(id)], photoName(log, id), { type: 'image/jpeg' }))];
    if (files.length > SHARE_MAX) return say(`한 번에 사진 ${SHARE_MAX - 1}장까지 보낼 수 있습니다. '글과 사진 파일로 저장'을 누르고 그 파일을 메일에 첨부하세요.`);
    if (!navigator.canShare?.({ files })) return say("이 기기에서는 바로 보낼 수 없습니다. '글과 사진 파일로 저장'을 누르고 그 파일을 메일에 첨부하세요.");
    try { await navigator.share({ title: '출동 기록', text, files }); say(got.length < ids.length ? `사진 ${ids.length - got.length}장은 읽지 못해 빠졌습니다.` : ''); }
    catch (e) { if (e.name !== 'AbortError') say("보내기 창을 열지 못했습니다. '글과 사진 파일로 저장'을 쓰세요."); }
  }
  async function saveZip() {
    const log = cur(), files = [{ name: '출동기록.txt', data: new TextEncoder().encode('\ufeff' + toText(log).replace(/\n/g, '\r\n')) }];
    let lost = 0;
    for (const id of photoIds(log)) {
      const b = await getPhoto(id).catch(() => null);
      if (b) files.push({ name: photoName(log, id), data: new Uint8Array(await b.arrayBuffer()) }); else lost++;
    }
    save(files, 'application/zip', `출동기록_${localInput(inOrder(log)[0].at).replace(/[-:]/g, '').replace('T', '_')}.zip`);
    say(lost ? `사진 ${lost}장은 이 휴대폰에서 찾지 못해 빠졌습니다.` : '내려받기 폴더에 저장했습니다.');
  }

  async function saveReport() {
    say('동향보고 만드는 중…');
    const log = cur(), spot = foundAt(log), res = await fetch('data/report-form.json');
    if (!res.ok) throw new Error('서식');
    const form = await res.json();
    const place = spot ? await Promise.race([address(spot.lat, spot.lon).catch(() => ''), new Promise(r => setTimeout(r, ADDR_MS, ''))]) : '';
    let lost = 0;
    const pics = await Promise.all([log.fig1?.id, log.fig2, log.fig3].map(async id => {
      if (!id) return null;
      try { return await crop(await getPhoto(id)); } catch { lost++; return null; }
    }));
    save(build(form, values(log, place, Date.now()), pics), 'application/hwp+zip', reportName(log));
    say(['내려받기 폴더에 저장했습니다. 한글에서 \'확인 필요\'라고 적힌 곳을 채우세요.', spot?.acc > 50 && `구조대상자 위치의 오차가 약 ${spot.acc}m입니다. 확인하세요.`, lost && `사진 ${lost}장은 읽지 못해 빠졌습니다.`].filter(Boolean).join(' '));
  }

  box.addEventListener('click', async ev => {
    if (!here()) return;
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.step) {
      const s = STEPS[b.dataset.step], had = lastOf(cur(), s);
      if (had && !confirm(`'${s.name}'은 이미 기록했습니다. 한 번 더 기록할까요?`)) return;
      open = ''; const { ok } = press(s.name, s.place); if (ok) render(`${s.name} 기록했습니다.`); return;
    }
    const id = b.closest('li')?.dataset.id, act = b.dataset.do;
    if (act === 'open') { open = open === id ? '' : id; render(); }
    if (act === 'note') { const { e, ok } = press('메모', true); open = e.id; if (ok) render(); box.querySelector('.rec-note')?.focus(); }
    if (act === 'save') {
      const li = b.closest('li'), e = cur().entries.find(x => x.id === id), v = li.querySelector('.rec-time').value;
      const at = v === localInput(e.at) ? e.at : fromInput(v, Date.now());
      if (at === null) { say('시각을 다시 확인하세요. 지금보다 뒤의 시각은 적을 수 없습니다.'); box.querySelector('.rec-msg').scrollIntoView({ block: 'center' }); return; }
      const ok = edit(l => change(l, id, { at, note: li.querySelector('.rec-note').value.trim() })); if (ok) { open = ''; render('고쳤습니다.'); }
    }
    if (act === 'drop' && confirm('이 줄을 지울까요? 되돌릴 수 없습니다.')) { edit(l => drop(l, id)); cutPhoto(id); open = ''; render('지웠습니다.'); }
    if (FIG[act]) { const ok = edit(l => pickFig(l, act, id)); if (ok) { open = ''; render(cur()[act] ? `보고서 '${FIG[act]}' 칸에 넣었습니다.` : `보고서 '${FIG[act]}' 칸에서 뺐습니다.`); } }
    if (act === 'look') { const why = look(foundAt(cur()), () => { open = ''; render(); box.querySelector('.rec-h')?.scrollIntoView({ block: 'start' }); box.querySelector('[data-fig1]')?.click(); }); if (why) { say(why); box.querySelector('.rec-msg').scrollIntoView({ block: 'center' }); } }
    if (act === 'report') saveReport().catch(() => say('동향보고를 만들지 못했습니다. 인터넷이 될 때 다시 누르세요.'));
    if (act === 'mail') mail();
    if (act === 'text') sendText(toText(cur()), say);
    if (act === 'zip') saveZip().catch(() => say('파일로 저장하지 못했습니다. 글로 보내기를 쓰세요.'));
    if (act === 'new' && confirm('새 출동 기록을 시작할까요? 지금 기록은 남아 있습니다.')) { const l = fresh(Date.now()); open = ''; if (write({ cur: l.id, logs: [...store.logs, l] })) render(); }
    if (act === 'wipe' && confirm('이 출동의 기록과 사진을 모두 지울까요? 되돌릴 수 없습니다. 보고서를 다 쓴 뒤에 지우세요.')) {
      const gone = cur(), logs = store.logs.filter(l => l !== gone);
      photoIds(gone).forEach(cutPhoto);
      open = ''; if (write({ cur: logs.at(-1)?.id ?? '', logs })) render('지웠습니다.');
    }
  });
  box.addEventListener('change', ev => {
    if (!here()) return;
    if (ev.target.matches('[data-fig1]')) { if (ev.target.files[0]) addFig1(ev.target.files[0]); return; }
    if (ev.target.matches('.rec-more input')) { const files = [...ev.target.files]; ev.target.value = ''; if (files.length) addPhotos(files); }
    if (ev.target.matches('.rec-pick select')) { open = ''; write({ ...store, cur: ev.target.value }); render(); }
  });
  return { show: () => { open = ''; render(); }, busy: () => !!here() };
}
