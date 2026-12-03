/**
 * KOPE STUDIO - autorig/psdmap.js : mode PSD berlayer (tanpa AI, ringan).
 *  1) flattenPSD       : hasil parsePSD -> daftar layer datar (urutan file bawah->atas) + jalur grup
 *  2) classifyName     : kamus nama layer multibahasa (Inggris, Indonesia, Jepang) -> bagian tubuh + sisi
 *  3) classifyGeometry : layer tanpa nama berguna dipetakan lewat posisi (suara terbanyak piksel pada peta segmentasi hasil analisis komposit)
 *  4) analyzePSD       : orkestrasi -> {flat, comp, lm, entries, warnings}; landmark diperhalus dari batas antar-layer (siku, pergelangan, lutut, mata kaki)
 *  5) entri pemetaan dapat diubah manual (setEntryPart) dan disimpan/dimuat (exportMapping/applyMapping)
 * Modul ini bebas DOM sehingga bisa diuji di Node.
 */
import { analyzeCharacter, defaultLandmarks } from './analyze.js';
import { symmetrize } from './skeleton.js';
import { assignParts, compositeLayers } from './segment.js';
import { PART_DEFS, PART_BY_KEY } from './parts.js';
import { resizeImg, distanceTransform } from './imgops.js';
import { M } from '../../core/util.js';

// ---------- definisi bagian tambahan khusus PSD ----------
/** mode 'rigid' = bone utama + tetangga (blending sendi); 'smooth' = layer melintasi banyak bone -> bobot jarak relatif ke seluruh rantai */
const X = (key, label, bone, nb, mode, group, side) => ({ key, label, bone, nb, mode, group, side, z: 7 });
export const PSD_EXTRA_DEFS = [
  X('arm.L', 'Lengan penuh kiri', 'UpperArm.L', ['Shoulder.L', 'Forearm.L', 'Hand.L'], 'smooth', 'arm', 'L'), X('arm.R', 'Lengan penuh kanan', 'UpperArm.R', ['Shoulder.R', 'Forearm.R', 'Hand.R'], 'smooth', 'arm', 'R'),
  X('leg.L', 'Kaki penuh kiri', 'Thigh.L', ['Pelvis', 'Shin.L', 'Foot.L'], 'smooth', 'leg', 'L'), X('leg.R', 'Kaki penuh kanan', 'Thigh.R', ['Pelvis', 'Shin.R', 'Foot.R'], 'smooth', 'leg', 'R'),
  X('legs', 'Kedua kaki (satu layer)', 'Pelvis', ['Thigh.L', 'Shin.L', 'Foot.L', 'Thigh.R', 'Shin.R', 'Foot.R'], 'smooth', 'leg'),
  X('body', 'Badan penuh (dada-pinggul)', 'Chest', ['Spine', 'Pelvis', 'Neck', 'Shoulder.L', 'Shoulder.R', 'Thigh.L', 'Thigh.R'], 'smooth', 'body'),
  X('skirt', 'Rok / jubah', 'Pelvis', ['Spine', 'Thigh.L', 'Thigh.R'], 'smooth', 'body'),
  X('brow.L', 'Alis kiri', 'Head', [], 'rigid', 'face', 'L'), X('brow.R', 'Alis kanan', 'Head', [], 'rigid', 'face', 'R'),
  X('ear.L', 'Telinga kiri', 'Head', [], 'rigid', 'face', 'L'), X('ear.R', 'Telinga kanan', 'Head', [], 'rigid', 'face', 'R'),
  X('nose', 'Hidung', 'Head', [], 'rigid', 'face'), X('faceExtra', 'Detail wajah (pipi/blush)', 'Head', [], 'rigid', 'face'),
  { key: 'accessory', label: 'Aksesori (bone terdekat)', bone: null, nb: [], mode: 'rigid', group: 'extra', z: 14 },
  { key: 'ignore', label: 'Abaikan (tidak ikut rig)', bone: null, nb: [], mode: 'rigid', group: 'none', z: 0 },
];
const ALL_DEFS = [...PART_DEFS.map((p) => ({ mode: 'rigid', ...p })), ...PSD_EXTRA_DEFS];
export const PSD_PART_BY_KEY = Object.fromEntries(ALL_DEFS.map((p) => [p.key, p]));
export const PSD_PART_LIST = ALL_DEFS;
export const partDef = (k) => PSD_PART_BY_KEY[k] || PSD_PART_BY_KEY.accessory;

// ---------- kamus nama ----------
const norm = (s) => String(s || '').normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/[_\-./\\()[\]{}:;,+|]+/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
const RULES = [
  ['ignore', /\b(background|backdrop|bg|latar|guide|sketch|sket|reference|watermark|canvas|paper|kertas)\b|背景|下書き|ラフ|参考/],
  ['accessory', /ribbon|pita\b|\bhat\b|topi\b|glasses|kacamata|earring|anting|necklace|kalung|\bbags?\b|\btas\b|\bbelt\b|sabuk|scarf|syal|(?<!twin )(?<!pony )\btail\b|ekor|\bwings?\b|sayap|weapon|senjata|sword|pedang|accessor|aksesori|\bacc\b|crown|mahkota|\bbow\b|head ?band|bando|hair ?pin|jepit|\bmask\b|masker|\bcape\b|jubah|cloak|\bitems?\b|\bprops?\b|リボン|帽子|眼鏡|アクセ|尻尾|羽/],
  ['hairBack', /(hair|rambut|kami|髪)\s*(back|belakang|rear|behind|ushiro)\b|\b(back|rear|belakang)\s*(hair|rambut)|後ろ髪|後髪|奥髪/],
  ['hairFront', /(hair|rambut|kami|髪)\s*(front|depan|mae)\b|\b(front|depan)\s*(hair|rambut)|\bbangs?\b|fringe|\bponi\b|前髪/],
  ['hair', /hair|rambut|kuncir|pony ?tail|twin ?tail|pigtail|kepang|braid|髪|ヘア/],
  ['brow', /brow|\balis\b|眉|まゆ/],
  ['eye', /\beyes?\b|eyeball|\biris\b|pupil|lash|eyelid|kelopak|\bmata\b|瞳|目|眼|まぶた|まつげ/],
  ['mouth', /mouth|mulut|\blips?\b|bibir|teeth|tooth|\bgigi\b|tongue|lidah|口|唇|歯|舌|くち/],
  ['nose', /\bnose\b|hidung|鼻/],
  ['ear', /\bears?\b|telinga|耳/],
  ['blush', /blush|cheek|\bpipi\b|頬|チーク|\btears?\b|air mata|sweat|keringat/],
  ['head', /\bhead\b|kepala|\bface\b|wajah|\bmuka\b|skull|顔|頭|かお|あたま/],
  ['neck', /\bneck\b|leher|throat|(?<![足手])首|くび/],
  ['skirt', /skirt|\brok\b|\bkilt\b|スカート/],
  ['foreArm', /fore ?arm|lower ?arm|lengan bawah|elbow|siku|前腕|下腕|肘/],
  ['upperArm', /upper ?arm|lengan atas|bicep|上腕|shoulder|\bbahu\b|肩/],
  ['hand', /\bhands?\b|finger|\bpalm\b|wrist|\bjari\b|telapak tangan|pergelangan tangan|glove|sarung tangan|拳|指|手(?!前)/],
  ['handAmb', /\btangan\b/],
  ['arm', /\barms?\b|lengan|腕|sleeve|udeh/],
  ['foot', /\bfoot\b|\bfeet\b|shoes?|sepatu|boots?|sandal|\bsocks?\b|kaos kaki|ankle|\btoes?\b|靴|つま先|足首/],
  ['shin', /\bshin\b|calf|lower ?leg|betis|\bknee\b|lutut|下腿|脛|膝|ふくらはぎ/],
  ['thigh', /thigh|upper ?leg|\bpaha\b|太もも|大腿|もも/],
  ['legAmb', /\bkaki\b|足/],
  ['leg', /\blegs?\b|stocking|stoking|tights|\bpants\b|trousers?|celana|jeans|脚|ズボン|パンツ/],
  ['pelvis', /pelvis|\bhips?\b|waist|pinggul|pinggang|panty|underwear|腰|ウエスト/],
  ['torso', /torso|\bchest\b|\bdada\b|breast|\bbust\b|\bshirt\b|\btops?\b|jacket|jaket|\bcoat\b|\bbaju\b|\bkaos\b|blouse|kemeja|\bvest\b|rompi|hoodie|sweater|胴|胸|体幹/],
  ['body', /\bbody\b|badan|tubuh|\bdress\b|outfit|uniform|seragam|cloth|身体|体|服|ドレス|衣/],
];
const SIDE_L = /(^| )(l|left|kiri|hidari)( |$)|左/, SIDE_R = /(^| )(r|right|kanan|migi)( |$)|右/;
/** @returns {{word,side:'L'|'R'|null,matched}|null} word = kunci kasar (mis. 'upperArm','hair','handAmb') */
export function classifyName(name, path = []) {
  const tryOne = (s) => { const n = norm(s); if (!n) return null; for (const [word, re] of RULES) if (re.test(n)) { const l = SIDE_L.test(n), r = SIDE_R.test(n); return { word, side: l && !r ? 'L' : r && !l ? 'R' : null, matched: n }; } return null; };
  const own = tryOne(name); if (own) { if (!own.side) { const side = sideFromText(name); own.side = side; } if (!own.side) for (const g of [...path].reverse()) { const s = sideFromText(g); if (s) { own.side = s; break; } } return { ...own, via: 'name', conf: 0.92 }; }
  for (const g of [...path].reverse()) { const r = tryOne(g); if (r) return { ...r, via: 'group', conf: 0.7, side: r.side || sideFromText(name) }; }
  return null;
}
function sideFromText(s) { const n = norm(s); const l = SIDE_L.test(n), r = SIDE_R.test(n); return l && !r ? 'L' : r && !l ? 'R' : null; }

// ---------- datar-kan PSD ----------
/** @param psd hasil parsePSD ; o {maxDim: batas sisi terpanjang kanvas (skala turun bila lebih)} */
export function flattenPSD(psd, o = {}) {
  const maxDim = o.maxDim || 2048; const k = Math.min(1, maxDim / Math.max(psd.width, psd.height)); const flat = []; const stack = [[]];
  for (const it of psd.items) {
    if (it.type === 'close') stack.push([]);
    else if (it.type === 'open') { const inner = stack.length > 1 ? stack.pop() : []; for (const L of inner) L.path.unshift(it.name || ''); if (!it.visible) for (const L of inner) L.visible = false; stack[stack.length - 1].push(...inner); }
    else {
      let img = { w: it.w, h: it.h, data: it.rgba }; let x = it.x, y = it.y;
      if (k < 1) { const nw = Math.max(1, Math.round(it.w * k)), nh = Math.max(1, Math.round(it.h * k)); img = resizeImg(img, nw, nh); x = Math.round(it.x * k); y = Math.round(it.y * k); }
      const L = { idx: 0, name: it.name || 'Layer', path: [], x, y, w: img.w, h: img.h, img, visible: it.visible !== false, opacity: it.opacity ?? 1, blend: it.blend || 'source-over', clip: !!it.clip };
      stack[stack.length - 1].push(L);
    }
  }
  while (stack.length > 1) { const t = stack.pop(); stack[stack.length - 1].push(...t); }
  stack[0].forEach((L, i) => { L.idx = i; flat.push(L); });
  return { width: Math.round(psd.width * k), height: Math.round(psd.height * k), scale: k, layers: flat };
}
/** layer yang hampir menutup seluruh kanvas dengan piksel buram = latar (bukan bagian karakter) */
export function isFullCanvasLayer(L, F) {
  if (L.w * L.h < F.width * F.height * 0.8) return false; const step = Math.max(1, Math.floor(Math.max(L.w, L.h) / 120)); let n = 0, op = 0;
  for (let y = 0; y < L.h; y += step) for (let x = 0; x < L.w; x += step) { n++; if (L.img.data[(y * L.w + x) * 4 + 3] > 240) op++; }
  return op / n > 0.85;
}
/** komposit layer terlihat (normal blend) -> gambar RGBA penuh kanvas. skip = Set indeks layer yang dilewati (latar/abaikan) */
export function compositeFlat(F, { onlyVisible = true, skip = null } = {}) {
  const ls = F.layers.filter((L) => (!onlyVisible || L.visible) && !(skip && skip.has(L.idx))).map((L) => {
    if (L.opacity >= 0.999) return L; const d = new Uint8ClampedArray(L.img.data); for (let i = 3; i < d.length; i += 4) d[i] = Math.round(d[i] * L.opacity); return { ...L, img: { w: L.w, h: L.h, data: d } };
  });
  return compositeLayers(ls, F.width, F.height);
}

// ---------- bantu geometri ----------
const bboxUnion = (ls) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const L of ls) { x0 = Math.min(x0, L.x); y0 = Math.min(y0, L.y); x1 = Math.max(x1, L.x + L.w); y1 = Math.max(y1, L.y + L.h); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
/** bbox & pusat massa piksel buram layer (dalam koordinat kanvas) */
export function layerStats(L, thr = 40) {
  const step = Math.max(1, Math.floor(Math.max(L.w, L.h) / 160)); let n = 0, sx = 0, sy = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let y = 0; y < L.h; y += step) for (let x = 0; x < L.w; x += step) if (L.img.data[(y * L.w + x) * 4 + 3] > thr) { n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!n) return { n: 0, cx: L.x + L.w / 2, cy: L.y + L.h / 2, bbox: { x: L.x, y: L.y, w: L.w, h: L.h } };
  return { n, cx: L.x + sx / n, cy: L.y + sy / n, bbox: { x: L.x + x0, y: L.y + y0, w: x1 - x0 + step, h: y1 - y0 + step } };
}
function opaqueSamples(L, maxN = 900, thr = 64) {
  const step = Math.max(1, Math.floor(Math.sqrt((L.w * L.h) / maxN))); const out = [];
  for (let y = 0; y < L.h; y += step) for (let x = 0; x < L.w; x += step) if (L.img.data[(y * L.w + x) * 4 + 3] > thr) out.push([L.x + x, L.y + y]);
  return out;
}
const alphaAt = (L, gx, gy) => { const x = Math.floor(gx - L.x), y = Math.floor(gy - L.y); return x < 0 || y < 0 || x >= L.w || y >= L.h ? 0 : L.img.data[(y * L.w + x) * 4 + 3]; };
/** titik sambungan dua layer: pusat irisan piksel buram bila bertumpuk; bila bersebelahan, titik tengah pasangan terdekat */
export function junction(A, B) {
  const x0 = Math.max(A.x, B.x), y0 = Math.max(A.y, B.y), x1 = Math.min(A.x + A.w, B.x + B.w), y1 = Math.min(A.y + A.h, B.y + B.h);
  if (x1 > x0 && y1 > y0) {
    const step = Math.max(1, Math.floor(Math.max(x1 - x0, y1 - y0) / 80)); let n = 0, sx = 0, sy = 0;
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) if (alphaAt(A, x, y) > 64 && alphaAt(B, x, y) > 64) { n++; sx += x; sy += y; }
    if (n >= 3) return { x: sx / n, y: sy / n, overlap: n };
  }
  const SA = opaqueSamples(A, 500), SB = opaqueSamples(B, 500); if (!SA.length || !SB.length) return null;
  let best = 1e18, pa = null, pb = null; for (const a of SA) for (const b of SB) { const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; if (d < best) { best = d; pa = a; pb = b; } }
  return { x: (pa[0] + pb[0]) / 2, y: (pa[1] + pb[1]) / 2, overlap: 0, gap: Math.sqrt(best) };
}
/** piksel buram terjauh dari titik p (ujung tangan/kaki) */
function farthest(L, p, dirFilter) {
  let best = -1, q = null; for (const s of opaqueSamples(L, 1500)) { if (dirFilter && !dirFilter(s)) continue; const d = (s[0] - p.x) ** 2 + (s[1] - p.y) ** 2; if (d > best) { best = d; q = s; } } return q ? { x: q[0], y: q[1] } : null;
}
/** perkiraan ketebalan layer (px): 2 × jarak maksimum ke tepi, dihitung pada resolusi turun */
export function estimateThickness(img) {
  const k = Math.min(1, 128 / Math.max(img.w, img.h)); const s = k < 1 ? resizeImg(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k))) : img;
  const m = new Uint8Array(s.w * s.h); for (let i = 0; i < m.length; i++) m[i] = s.data[i * 4 + 3] > 40 ? 1 : 0; const dt = distanceTransform(m, s.w, s.h); let mx = 0; for (const v of dt) if (v > mx) mx = v; return (mx * 2) / k;
}

// ---------- pemetaan ----------
const SIDED = new Set(['foreArm', 'upperArm', 'hand', 'foot', 'shin', 'thigh', 'eye', 'brow', 'ear', 'arm', 'leg']);
const FIXED = { hairBack: 'hairBack', hairFront: 'hairFront', head: 'head', neck: 'neck', pelvis: 'pelvis', torso: 'torso', body: 'body', mouth: 'mouth', nose: 'nose', blush: 'faceExtra', skirt: 'skirt', accessory: 'accessory', ignore: 'ignore' };
const CHAINS = [{ key: (s) => 'arm.' + s, keys: (s) => [`upperArm.${s}`, `foreArm.${s}`, `hand.${s}`] }, { key: (s) => 'leg.' + s, keys: (s) => [`thigh.${s}`, `shin.${s}`, `foot.${s}`] }];

function makeEntry(L, part, side, conf, via, extra = {}) {
  const d = partDef(part); return { idx: L.idx, name: L.name, path: L.path.slice(), part, side: d.side || side || null, conf, via, label: d.label, bone: d.bone, nb: d.nb.slice(), mode: d.mode || 'rigid', visible: L.visible, manual: false, needsReview: conf < 0.6, ...extra };
}
/** ubah pemetaan satu entri secara manual (UI) */
export function setEntryPart(e, part, opts = {}) {
  const d = partDef(part); e.part = part; e.side = d.side || e.side; e.label = d.label; e.bone = opts.bone !== undefined ? opts.bone : d.bone; e.nb = (opts.nb || d.nb).slice(); e.mode = opts.mode || d.mode || 'rigid'; e.conf = 1; e.via = 'manual'; e.manual = true; e.needsReview = false; return e;
}

/** menentukan suara geometri dari peta kepemilikan segmentasi -> {key,fractions,span:[keys]} */
export function classifyGeometry(L, seg, W, H) {
  const votes = {}; let n = 0; const step = Math.max(1, Math.floor(Math.sqrt((L.w * L.h) / 3000)));
  for (let y = 0; y < L.h; y += step) for (let x = 0; x < L.w; x += step) {
    if (L.img.data[(y * L.w + x) * 4 + 3] < 96) continue; const gx = L.x + x, gy = L.y + y; if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue; const o = seg.owner[gy * W + gx]; if (!o) continue; const k = seg.parts[o - 1].extra ? 'accessory' : seg.parts[o - 1].key; votes[k] = (votes[k] || 0) + 1; n++;
  }
  if (!n) return null; const fr = Object.entries(votes).map(([k, v]) => [k, v / n]).sort((a, b) => b[1] - a[1]);
  // rantai anggota badan: bila >=2 bagian rantai yang sama masing-masing >=33% (bagian yang cuma tumpang tindih tipis tidak dihitung) -> layer melintasi sendi
  for (const ch of CHAINS) for (const s of ['L', 'R']) { const ks = ch.keys(s); const got = ks.filter((k) => (votes[k] || 0) / n >= 0.33); if (got.length >= 2) return { key: ch.key(s), fractions: fr, span: got, composite: true }; }
  const bodyFr = (votes.torso || 0) / n + (votes.pelvis || 0) / n; if ((votes.torso || 0) / n >= 0.38 && (votes.pelvis || 0) / n >= 0.38) return { key: 'body', fractions: fr, span: ['torso', 'pelvis'], composite: true, bodyFr };
  const top = fr[0]; return { key: top[0], fractions: fr, span: [top[0]], composite: false };
}

/**
 * Petakan semua layer PSD. ctx {lm, axisX, H, seg (hasil assignParts atas komposit) | null, W, Hpx}
 * @returns {entries:[...], warnings:[], sideConvention:'character'|'screen'}
 */
export function mapLayers(F, ctx) {
  const warnings = []; const ax = ctx.lm.axisX; const H = ctx.H; const stats = F.layers.map((L) => layerStats(L)); const entries = [];
  const pre = F.layers.map((L) => classifyName(L.name, L.path));
  // konvensi sisi: bandingkan nama L/R terhadap posisi layer (L bermakna sisi kiri KARAKTER = kanan gambar)
  let agree = 0, flip = 0; F.layers.forEach((L, i) => { const c = pre[i]; if (!c || !c.side || !SIDED.has(c.word)) return; const right = stats[i].cx > ax; if (Math.abs(stats[i].cx - ax) < H * 0.03) return; if ((c.side === 'L') === right) agree++; else flip++; });
  const sideConvention = flip > agree ? 'screen' : 'character'; if (sideConvention === 'screen') warnings.push('Nama layer "L/Kiri" berada di sisi kiri GAMBAR (konvensi layar). Sisi dibalik otomatis agar sesuai konvensi KOPE (L = kiri karakter = kanan gambar).');
  const sideOfName = (s) => (s && sideConvention === 'screen' ? (s === 'L' ? 'R' : 'L') : s);
  const headIdx = F.layers.map((L, i) => (pre[i]?.word === 'head' ? L.idx : -1)).filter((i) => i >= 0);
  const sideByPos = (st) => (st.cx > ax ? 'L' : 'R'); const straddle = (L, st) => st.bbox.x < ax - st.bbox.w * 0.2 && st.bbox.x + st.bbox.w > ax + st.bbox.w * 0.2 && Math.abs(st.cx - ax) < st.bbox.w * 0.2;
  const geo = (L) => (ctx.seg ? classifyGeometry(L, ctx.seg, ctx.W, ctx.Hpx) : null);
  F.layers.forEach((L, i) => {
    const st = stats[i]; const c = pre[i]; let part = null, side = null, conf = 0.5, via = 'posisi', extra = {};
    if (F.bg && F.bg.has(L.idx)) { entries.push(makeEntry(L, 'ignore', null, 0.9, c?.word === 'ignore' ? 'name' : 'posisi', { note: 'Latar / panduan.' })); return; }
    if (c) {
      let w = c.word; side = sideOfName(c.side); conf = c.conf; via = c.via;
      const hFrac = st.bbox.h / H, wFrac = st.bbox.w / H;
      if (w === 'hair') { const hd = headIdx.length ? Math.max(...headIdx) : -1; w = hd >= 0 && L.idx < hd ? 'hairBack' : 'hairFront'; conf = Math.min(conf, 0.75); extra.note = 'Rambut tanpa kata depan/belakang: ditentukan dari urutan layer terhadap kepala.'; }
      if (w === 'handAmb') { w = hFrac > 0.28 ? 'arm' : 'hand'; conf = Math.min(conf, 0.7); }
      if (w === 'legAmb') { w = hFrac > 0.35 ? 'leg' : 'foot'; conf = Math.min(conf, 0.65); }
      if (SIDED.has(w)) {
        if (!side) { if (straddle(L, st)) side = 'both'; else { side = sideByPos(st); conf = Math.min(conf, 0.75); } }
        if (side === 'both') { if (['eye', 'brow', 'ear'].includes(w)) { side = sideByPos(st); } else if (['leg', 'foot', 'shin', 'thigh'].includes(w)) { part = 'legs'; conf = Math.min(conf, 0.7); } else { part = 'body'; conf = Math.min(conf, 0.5); extra.note = 'Layer lengan di tengah (dua sisi) -> dipetakan ke badan; periksa manual.'; } }
        else { // konflik nama vs posisi
          if (Math.abs(st.cx - ax) > H * 0.04 && (side === 'L') !== (st.cx > ax)) { conf = Math.min(conf, 0.5); extra.note = `Sisi "${side}" dari nama berlawanan dengan posisi layer.`; }
        }
        if (!part) part = w + '.' + side;
        if (!PSD_PART_BY_KEY[part]) part = FIXED[w] || 'accessory';
      } else if (w === 'body') { const g = geo(L); part = g && ['torso', 'pelvis'].includes(g.key) ? g.key : 'body'; } else part = FIXED[w] || 'accessory';
      // verifikasi dengan geometri bila ada: nama hanya "kelas", geometri menandai ketidakcocokan kuat
      const g = geo(L); if (g && conf < 0.95 && g.fractions[0][1] > 0.6 && !PSD_PART_BY_KEY[part]?.group?.startsWith?.('none')) { const gk = g.key; if (gk !== part && PSD_PART_BY_KEY[gk] && partDef(gk).group !== partDef(part).group && c.via !== 'name') { part = gk; via = 'posisi'; conf = 0.55; } }
    } else {
      const g = geo(L);
      if (g) { part = g.key; conf = Math.min(0.85, 0.35 + g.fractions[0][1] * 0.5); via = 'posisi'; extra.votes = g.fractions.slice(0, 3).map(([k, f]) => `${k} ${(f * 100) | 0}%`); if (g.key === 'hairBack' || g.key === 'hairFront') { /* biarkan */ } }
      else { part = 'accessory'; conf = 0.3; via = 'posisi'; extra.note = 'Tidak ada nama dikenal dan tidak ada peta segmentasi; dipetakan ke aksesori.'; }
    }
    entries.push(makeEntry(L, part, side, conf, via, extra));
  });
  return { entries, warnings, sideConvention };
}

/** perhalus landmark memakai batas antar-layer yang sudah dipetakan; hanya diterima bila dekat dengan estimasi siluet (<0.25H) */
export function refineLandmarks(lm0, F, entries, H, warnings = []) {
  const lm = JSON.parse(JSON.stringify(lm0)); const ax = lm.axisX; const find = (key) => { const e = entries.filter((x) => x.part === key && x.visible).map((x) => F.layers[x.idx]); return e; };
  const accept = (name, p, base) => { if (!p) return null; if (base && Math.hypot(p.x - base.x, p.y - base.y) > H * 0.25) { warnings.push(`Landmark ${name} dari layer terlalu jauh dari estimasi siluet; memakai estimasi siluet.`); return null; } return { x: p.x, y: p.y }; };
  const info = [];
  const heads = find('head'); if (heads.length) { const b = bboxUnion(heads); const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }; if (Math.hypot(c.x - lm.head.x, c.y - lm.head.y) < H * 0.3) { lm.head = { x: c.x, y: c.y, rx: b.w / 2, ry: b.h / 2, top: b.y, bottom: b.y + b.h }; info.push('kepala'); } }
  for (const s of ['L', 'R']) {
    const g = (a) => find(a + '.' + s)[0];
    const [ua, fa, hd, th, sh, ft] = [g('upperArm'), g('foreArm'), g('hand'), g('thigh'), g('shin'), g('foot')];
    if (ua && fa) { const p = accept('siku.' + s, junction(ua, fa), lm.elbow[s]); if (p) { lm.elbow[s] = p; info.push('siku.' + s); } }
    if (fa && hd) { const p = accept('pergelangan.' + s, junction(fa, hd), lm.wrist[s]); if (p) { lm.wrist[s] = p; info.push('pergelangan.' + s); } }
    if (hd) { const q = farthest(hd, lm.wrist[s]); if (q && Math.hypot(q.x - lm.handTip[s].x, q.y - lm.handTip[s].y) < H * 0.25) lm.handTip[s] = q; }
    if (th && sh) { const p = accept('lutut.' + s, junction(th, sh), lm.knee[s]); if (p) { lm.knee[s] = p; info.push('lutut.' + s); } }
    if (sh && ft) { const p = accept('mata kaki.' + s, junction(sh, ft), lm.ankle[s]); if (p) { lm.ankle[s] = p; info.push('mata kaki.' + s); } }
    if (ft) { const sg = s === 'L' ? 1 : -1; const q = farthest(ft, lm.ankle[s], (pt) => (pt[0] - ax) * sg > 0); if (q && Math.hypot(q.x - lm.toe[s].x, q.y - lm.toe[s].y) < H * 0.25) lm.toe[s] = q; }
  }
  return { lm, refined: info };
}

/**
 * Orkestrasi lengkap untuk PSD.
 * @param psd hasil parsePSD ; o {maxDim}
 * @returns {{flat,comp,lm,analysis,entries,seg,warnings,sideConvention,H}}
 */
export async function analyzePSD(psd, o = {}, progress = () => {}) {
  const warnings = []; progress(0.02, 'Menyusun layer PSD');
  const F = flattenPSD(psd, o); if (!F.layers.length) throw new Error('PSD tidak berisi layer bergambar.');
  if (F.scale < 1) warnings.push(`PSD diperkecil ${(F.scale * 100).toFixed(0)}% agar ringan di perangkat ini (batas ${o.maxDim || 2048}px).`);
  if (F.layers.some((L) => L.clip)) warnings.push('Ada layer clipping mask; hasilnya dipakai apa adanya (tanpa menerapkan masker).');
  if (F.layers.some((L) => L.blend !== 'source-over')) warnings.push('Beberapa layer memakai blend mode; dipertahankan pada layer tetapi analisis komposit memakai Normal.');
  progress(0.1, 'Membuat komposit'); const bgSet = new Set(F.layers.filter((L) => classifyName(L.name, L.path)?.word === 'ignore' || isFullCanvasLayer(L, F)).map((L) => L.idx)); F.bg = bgSet;
  if (bgSet.size) warnings.push(`${bgSet.size} layer latar/panduan diabaikan dari analisis dan tidak ikut rig.`);
  if (bgSet.size === F.layers.length) throw new Error('Semua layer terdeteksi sebagai latar; tidak ada karakter untuk dirig.');
  const comp = compositeFlat(F, { skip: bgSet });
  progress(0.2, 'Menganalisis siluet'); let analysis = null, lm;
  try { analysis = analyzeCharacter(comp); lm = symmetrize(analysis.lm); warnings.push(...analysis.warnings); }
  catch (e) { const b = bboxUnion(F.layers); lm = defaultLandmarks(b); warnings.push('Analisis siluet gagal (' + e.message + '); memakai proporsi standar dari kotak layer.'); }
  const H = Math.max(40, lm.bottom - lm.head.top);
  // tahap 1: klasifikasi nama (tanpa peta) -> perhalus landmark -> peta segmentasi -> klasifikasi lengkap
  progress(0.35, 'Klasifikasi nama layer'); let m1 = mapLayers(F, { lm, H, seg: null, W: F.width, Hpx: F.height });
  const rf = refineLandmarks(lm, F, m1.entries.filter((e) => e.via === 'name' || e.via === 'group'), H, warnings); let lm2 = rf.lm;
  let seg = null; progress(0.5, 'Memetakan layer lewat posisi');
  try { seg = await assignParts(comp, lm2, { skirt: analysis?.skirt }, (p) => progress(0.5 + p * 0.3, 'Segmentasi komposit')); } catch (e) { warnings.push('Segmentasi komposit dilewati: ' + e.message); }
  const m2 = mapLayers(F, { lm: lm2, H, seg, W: F.width, Hpx: F.height }); warnings.push(...m2.warnings);
  const rf2 = refineLandmarks(lm2, F, m2.entries.filter((e) => e.conf >= 0.6), H, warnings); lm2 = rf2.lm;
  const miss = ['head']; const have = new Set(m2.entries.map((e) => e.part)); const needLimb = (k) => ['L', 'R'].some((s) => have.has(`${k}.${s}`));
  for (const k of miss) if (!have.has(k)) warnings.push('Tidak ada layer kepala yang dikenali; bone kepala dibuat dari estimasi siluet.');
  if (!(have.has('torso') || have.has('body'))) warnings.push('Tidak ada layer badan yang dikenali.');
  if (!(needLimb('upperArm') || needLimb('arm'))) warnings.push('Tidak ada layer lengan yang dikenali; periksa pemetaan manual.');
  if (!(needLimb('thigh') || needLimb('leg') || have.has('legs'))) warnings.push('Tidak ada layer kaki yang dikenali; periksa pemetaan manual.');
  const review = m2.entries.filter((e) => e.needsReview).length; if (review) warnings.push(`${review} layer perlu diperiksa (keyakinan rendah) — ubah di tabel pemetaan.`);
  progress(1, 'Selesai'); return { flat: F, comp, lm: lm2, analysis, entries: m2.entries, seg, warnings, sideConvention: m2.sideConvention, H, refined: rf2.refined };
}

/** tetapkan bone untuk entri 'accessory' berdasarkan bone terdekat (butuh rig). W = restWorlds(rig). */
export function resolveAccessoryBones(F, entries, rig, ids, W) {
  const cand = ['Head', 'Neck', 'Chest', 'Spine', 'Pelvis', 'UpperArm.L', 'UpperArm.R', 'Forearm.L', 'Forearm.R', 'Hand.L', 'Hand.R', 'Thigh.L', 'Thigh.R', 'Shin.L', 'Shin.R', 'Foot.L', 'Foot.R'].filter((n) => ids[n]);
  const seg = (n) => { const b = rig.bones[ids[n]], m = W[ids[n]]; return [M.pt(m, 0, 0), M.pt(m, b.len, 0)]; };
  const dist = (p, [a, c]) => { const dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a[0] - dx * t, p.y - a[1] - dy * t); };
  for (const e of entries) {
    if (e.part !== 'accessory' || e.bone) continue; const st = layerStats(F.layers[e.idx]); let best = null, bd = 1e18; for (const n of cand) { const d = dist({ x: st.cx, y: st.cy }, seg(n)); if (d < bd) { bd = d; best = n; } }
    e.bone = best || 'Chest'; e.nb = [];
  }
}

/** spesifikasi layer siap rig (bentuk sama dengan keluaran buildLayers) + entri yang diabaikan */
export function buildPSDSpecs(F, entries) {
  const specs = [], ignored = [];
  for (const e of entries) {
    const L = F.layers[e.idx]; if (e.part === 'ignore') { ignored.push(e); continue; }
    specs.push({ key: e.part + '#' + e.idx, part: e.part, label: e.name, bone: e.bone, nb: e.nb, mode: e.mode, group: partDef(e.part).group, side: e.side, z: e.idx, x: L.x, y: L.y, w: L.w, h: L.h, img: L.img, thick: estimateThickness(L.img), visible: e.visible, opacity: L.opacity, blend: L.blend, psdIdx: e.idx, fromPSD: true });
  }
  return { specs, ignored };
}

// ---------- simpan / muat pemetaan manual ----------
export const exportMapping = (entries) => ({ v: 1, entries: entries.map((e) => ({ idx: e.idx, name: e.name, part: e.part, side: e.side, bone: e.bone, nb: e.nb, mode: e.mode })) });
export function applyMapping(entries, saved) {
  if (!saved || !Array.isArray(saved.entries)) return 0; let n = 0;
  for (const s of saved.entries) { const e = entries.find((x) => x.idx === s.idx && x.name === s.name) || entries.find((x) => x.name === s.name); if (e && PSD_PART_BY_KEY[s.part]) { setEntryPart(e, s.part, { bone: s.bone, nb: s.nb, mode: s.mode }); if (s.side) e.side = s.side; n++; } }
  return n;
}
export { PART_BY_KEY };
