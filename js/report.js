// 출동 기록으로 동향보고 한글 파일(hwpx)을 채운다. 서식은 data/report-form.json(build/report_form.py가 만든다).
// 앱이 모르는 것은 지어내지 않고 '확인 필요'로 둔다. 성명·성별/나이·거주지는 빈칸이다.
import { STEPS, lastOf, inOrder, foundAt, hm, localInput } from './record.js';

const ASK = '확인 필요', TOWN = '○○면';
const FIGS = [['FIG1', 'photo1'], ['FIG2', 'photo2'], ['FIG3', 'photo3']];   // 위치도, 현장사진, 인계
const day = t => { const d = new Date(t); return `${d.getMonth() + 1}. ${d.getDate()}.(${'일월화수목금토'[d.getDay()]}) ${hm(t)}`; };

export function values(log, place, now) {
  const call = lastOf(log, STEPS[0]), spot = foundAt(log);
  const ways = STEPS.filter(s => s.by), by = ways.filter(s => lastOf(log, s));
  return {
    REPORT: day(now), CALL: call ? `’${String(new Date(call.at).getFullYear()).slice(2)}. ${day(call.at)}` : ASK,
    AREA: place.split(' ').slice(1).find(w => /[읍면동]$/.test(w)) ?? TOWN, PLACE: place || ASK,
    POINT: spot ? `위도 ${spot.lat.toFixed(6)} 경도 ${spot.lon.toFixed(6)}` : `위도·경도 ${ASK}`,
    STORY: ASK, PEOPLE: ASK, CARS: ASK, HURT: ASK, HOSPITAL: ASK,
    HANDOVER: by.length === 1 ? by[0].by : '인계',
    // 버튼마다 한 줄. 인계는 누른 쪽만 쓴다. 메모는 넣지 않는다.
    rows: STEPS.filter(s => !s.by || by.includes(s) || !by.length && s === ways[0])
      .map(s => { const e = lastOf(log, s); return `(${e ? hm(e.at) : ASK}) ${s.by && !e ? '인계' : s.name}`; }),
  };
}

const safe = s => String(s).replace(/[\u0000-\u001f]+/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

// 고쳐야 할 말만 파란 글자 모양으로 떼어 낸다. blue: { 원래 모양: 파란 모양 }
const RUN = /<hp:run charPrIDRef="(\d+)"><hp:t>([^<]*)<\/hp:t><\/hp:run>/g, FIX = new RegExp(`(${ASK}|${TOWN})`);
const mark = (xml, blue) => xml.replace(RUN, (all, id, text) => (!FIX.test(text) || !blue[id] ? all
  : text.split(FIX).filter(Boolean).map(t => `<hp:run charPrIDRef="${FIX.test(t) ? blue[id] : id}"><hp:t>${t}</hp:t></hp:run>`).join('')));

// photos: [위치도, 현장사진, 인계] JPEG(없으면 null). 돌려주는 목록을 그대로 묶으면 hwpx다.
export function build(form, v, photos) {
  const { rows, ...rest } = v, map = Object.fromEntries(Object.entries(rest).map(([k, s]) => [k, safe(s)]));
  map.ROWS = rows.map(r => form.row.replace('{{ROW}}', () => safe(r))).join('');
  const have = FIGS.filter((_, i) => photos[i]);
  for (const [key, id] of FIGS) map[key] = have.some(f => f[1] === id)
    ? `<hc:fillBrush><hc:imgBrush mode="TOTAL"><hc:img binaryItemIDRef="${id}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/></hc:imgBrush></hc:fillBrush>` : '';
  map.IMAGES = have.map(([, id]) => `<opf:item id="${id}" href="BinData/${id}.jpg" media-type="image/jpg" isEmbeded="1"/>`).join('');
  const files = form.files.map(f => ({ name: f.name,
    data: f.b64 ? bytes(f.b64) : new TextEncoder().encode(mark(f.text.replace(/\{\{(\w+)\}\}/g, (all, k) => map[k] ?? all), form.blue)) }));
  FIGS.forEach(([, id], i) => { if (photos[i]) files.push({ name: `BinData/${id}.jpg`, data: photos[i] }); });
  return files;
}

export const reportName = log => `동향보고_${localInput(inOrder(log)[0].at).replace(/[-:]/g, '').replace('T', '_')}.hwpx`;
