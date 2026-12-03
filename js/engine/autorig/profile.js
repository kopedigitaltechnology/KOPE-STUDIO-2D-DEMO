/**
 * KOPE STUDIO - autorig/profile.js : analisis karakter TAMPAK SAMPING (geometri + warna, tanpa AI, tanpa DOM).
 * Dipakai bila wajah terdeteksi menghadap ke samping (atau pengguna memilih "Samping"). Berbeda dari analyze.js (simetris depan):
 *  - badan = koridor sempit (ketebalan kemeja pada garis pinggang), pinggul & bahu satu titik (sedikit digeser kiri/kanan);
 *  - lengan = komponen kulit/lengan di luar koridor, ditelusuri lewat garis tengah (jalur terpendek berbobot jarak ke tepi);
 *  - kaki = dua komponen di bawah hem rok/celana; lutut = titik tengah jalur, pergelangan = di atas telapak;
 *  - ".L" = sisi kanan GAMBAR (x lebih besar) seperti konvensi analyze.js; arah hadap disimpan di lm.facingDir.
 * Hasil HEURISTIK: pose berjalan/berdiri tampak samping dengan anggota tubuh terpisah dari badan. Lengan yang tertutup badan
 * tidak terlihat sehingga posisinya diperkirakan (peringatan diberikan). Semua titik dapat digeser manual di UI.
 */
import { resizeImg, alphaMask, components, erode, dilate, rgb2lab } from './imgops.js';
import { rowRuns } from './analyze.js';
import { isSkin } from './hair.js';

const pt = (x, y) => ({ x, y });
const med = (a) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };

/** antrian prioritas biner minimal */
class Heap { constructor() { this.a = []; } push(c, v) { const a = this.a; a.push([c, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a; const top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; } get size() { return this.a.length; } }

function dijkstra(mask, w, h, start, cost) {
  const dist = new Float64Array(w * h).fill(1e30), prev = new Int32Array(w * h).fill(-1); const hp = new Heap(); dist[start] = 0; hp.push(0, start);
  while (hp.size) { const [d, i] = hp.pop(); if (d > dist[i]) continue; const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (!mask[j]) continue; const nd = d + (dx && dy ? 1.414 : 1) * cost(j); if (nd < dist[j]) { dist[j] = nd; prev[j] = i; hp.push(nd, j); } } }
  return { dist, prev };
}
/** jalur garis tengah dari piksel awal ke piksel terjauh (jarak geometri) di dalam komponen; mengembalikan titik-titik [x,y] */
function centrePath(mask, w, h, dtc, start, endHint) {
  const g = dijkstra(mask, w, h, start, () => 1); let tip = start, best = -1;
  if (endHint != null) tip = endHint; else for (let i = 0; i < mask.length; i++) if (mask[i] && g.dist[i] < 1e29 && g.dist[i] > best) { best = g.dist[i]; tip = i; }
  const c = dijkstra(mask, w, h, start, (j) => 1 + 14 / (1 + dtc[j]) ** 2); const path = []; for (let i = tip; i >= 0; i = c.prev[i]) { path.push([i % w, (i / w) | 0]); if (i === start) break; } path.reverse(); return { path, tip: [tip % w, (tip / w) | 0] };
}
function polyAt(poly, t) { let L = 0; const seg = []; for (let i = 1; i < poly.length; i++) { const d = Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]); seg.push(d); L += d; } let target = t * L; for (let i = 0; i < seg.length; i++) { if (target <= seg[i] || i === seg.length - 1) { const u = seg[i] ? Math.min(1, target / seg[i]) : 0; return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * u, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * u]; } target -= seg[i]; } return poly[poly.length - 1]; }
function dtOf(mask, w, h) { // jarak ke tepi (Chamfer) di dalam mask
  const d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e9 : 0; const A = 1, B = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; let v = d[i]; if (x > 0) v = Math.min(v, d[i - 1] + A); if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; let v = d[i]; if (x < w - 1) v = Math.min(v, d[i + 1] + A); if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); } d[i] = v; } return d;
}

/**
 * @param img RGBA tanpa rambut badan (lihat hair.js removeBodyHair)
 * @param o { maxWork, hints:{neckY, waistY, faceX, torsoX0, torsoX1, hairLab, hairTol} } — semua koordinat piksel img
 */
export function analyzeProfile(img, o = {}) {
  const hints = o.hints || {}, warnings = [], conf = { head: 0.7, neck: 0.8, shoulder: 0.6, arms: 0.5, hip: 0.6, legs: 0.6 };
  const maxWork = o.maxWork || 512, k = Math.min(1, maxWork / Math.max(img.w, img.h));
  const wk = k < 1 ? resizeImg(img, Math.max(8, Math.round(img.w * k)), Math.max(8, Math.round(img.h * k))) : img; const { w, h } = wk;
  const sil0 = alphaMask(wk, 24); const cc = components(sil0, w, h); if (!cc.comps.length) throw new Error('Siluet kosong.');
  // badan = semua komponen besar (kepala bisa terputus dari badan setelah rambut dibuang di depan leher)
  const totalA = cc.comps.reduce((a, c) => a + c.area, 0); const keepIds = new Set(cc.comps.filter((c) => c.area >= totalA * 0.02).map((c) => c.id)); if (!keepIds.size) keepIds.add(cc.comps[0].id);
  const body = new Uint8Array(w * h); for (let i = 0; i < body.length; i++) body[i] = keepIds.has(cc.labels[i]) ? 1 : 0;
  const kept = cc.comps.filter((c) => keepIds.has(c.id)); const main = { x: Math.min(...kept.map((c) => c.x)), y: Math.min(...kept.map((c) => c.y)), area: kept.reduce((a, c) => a + c.area, 0) }; main.w = Math.max(...kept.map((c) => c.x + c.w)) - main.x; main.h = Math.max(...kept.map((c) => c.y + c.h)) - main.y;
  const T = main.y, Bt = main.y + main.h - 1, H = Bt - T + 1, Hf = (f) => H * f; const bodyArea = main.area;
  const neckY = Number.isFinite(hints.neckY) ? hints.neckY * k : T + Hf(0.19), waistY = Number.isFinite(hints.waistY) ? hints.waistY * k : T + Hf(0.42);
  // ---- warna: gelap (rambut/rok/stoking) & kulit ----
  const lab = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) if (body[i]) { const l = rgb2lab(wk.data[i * 4], wk.data[i * 4 + 1], wk.data[i * 4 + 2]); lab[i * 3] = l[0]; lab[i * 3 + 1] = l[1]; lab[i * 3 + 2] = l[2]; }
  const hl = hints.hairLab, tol = (hints.hairTol ?? 16) + 4; const dark = new Uint8Array(w * h), skin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { if (!body[i]) continue; const L0 = lab[i * 3], A0 = lab[i * 3 + 1], B0 = lab[i * 3 + 2]; dark[i] = hl ? (Math.hypot((L0 - hl[0]) / 1.6, A0 - hl[1], B0 - hl[2]) < tol ? 1 : 0) : (L0 < 35 ? 1 : 0); skin[i] = !dark[i] && isSkin(L0, A0, B0) ? 1 : 0; }
  // ---- kepala ----
  let hx0 = 1e9, hx1 = -1; for (let y = T; y <= Math.min(Bt, Math.round(neckY)); y++) for (let x = 0; x < w; x++) if (body[y * w + x]) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; }
  const head = { x: (hx0 + hx1) / 2, y: (T + neckY) / 2, rx: Math.max(2, (hx1 - hx0) / 2), ry: Math.max(2, (neckY - T) / 2), top: T, bottom: neckY };
  const faceX = Number.isFinite(hints.faceX) ? hints.faceX * k : null; let f = 1;
  if (faceX != null && Math.abs(faceX - head.x) > head.rx * 0.08) f = faceX > head.x ? 1 : -1; else warnings.push('Arah hadap wajah tidak jelas; diasumsikan menghadap kanan.');
  // ---- koridor badan ----
  let x0 = Number.isFinite(hints.torsoX0) ? hints.torsoX0 * k : null, x1 = Number.isFinite(hints.torsoX1) ? hints.torsoX1 * k : null;
  if (x0 == null || x1 == null || x1 - x0 < Hf(0.03)) { const xs = []; for (let y = Math.round(waistY - Hf(0.05)); y < waistY; y++) { const rr = rowRuns(body, w, y, 1); const q = rr.find((r) => head.x >= r[0] && head.x <= r[1]) || rr[0]; if (q) { xs.push(q[0], q[1]); } } x0 = xs.length ? med(xs.filter((_, i) => i % 2 === 0)) : head.x - Hf(0.05); x1 = xs.length ? med(xs.filter((_, i) => i % 2 === 1)) : head.x + Hf(0.05); warnings.push('Ketebalan badan diperkirakan dari siluet (pakaian terang tidak terdeteksi).'); conf.shoulder = 0.45; }
  const axisX = (x0 + x1) / 2, Th = Math.max(Hf(0.025), (x1 - x0) / 2);
  const shY = neckY + 0.27 * (waistY - neckY);
  // ---- hem rok/celana: baris pertama di bawah lebar maksimum yang menyempit ----
  const centralW = (y) => { const rr = rowRuns(body, w, y, 1); let best = null, bd = 1e9; for (const r of rr) { const c = axisX >= r[0] - 1 && axisX <= r[1] + 1 ? 0 : Math.min(Math.abs(axisX - r[0]), Math.abs(axisX - r[1])); if (c < bd) { bd = c; best = r; } } return best && bd < Hf(0.04) ? best[1] - best[0] + 1 : 0; };
  let maxW = 0, yMax = Math.round(waistY); const yEnd = Math.min(Bt, Math.round(waistY + Hf(0.3)));
  for (let y = Math.round(waistY + Hf(0.01)); y <= Math.round(waistY + Hf(0.22)) && y <= Bt; y++) { const cw = centralW(y); if (cw > maxW) { maxW = cw; yMax = y; } }
  let hemY = null; for (let y = yMax; y <= yEnd; y++) { if (centralW(y) < maxW * 0.7) { hemY = y - 1; break; } }
  if (hemY == null) { hemY = Math.round(waistY + Hf(0.17)); warnings.push('Hem rok/celana tidak jelas; diperkirakan dari proporsi.'); conf.hip = 0.4; }
  const flare = maxW > 2.1 * Th * 1.0 + 2; // rok lebih lebar dari badan
  const hipY = hemY - waistY > Hf(0.03) ? waistY + 0.4 * (hemY - waistY) : hemY - Hf(0.05); const crotchY = hipY + Hf(0.04);
  // ---- lengan: piksel kulit/lengan di luar koridor, di bawah leher, di atas hem ----
  const armMask = new Uint8Array(w * h); const gap = Math.max(1, Math.round(Hf(0.004))); const yTop = Math.round(shY - Hf(0.02)), yBot = Math.round(hemY);
  for (let y = Math.max(yTop, Math.round(neckY)); y <= yBot; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!body[i]) continue; if (Math.abs(x - axisX) <= Th + gap) continue; if (!skin[i]) continue; armMask[i] = 1; }
  const am = dilate(erode(armMask, w, h, 1), w, h, 1); const ac = components(am, w, h).comps.filter((c) => c.area >= bodyArea * 0.004); const aLab = components(am, w, h).labels;
  const armPts = [];
  const mkArm = (c) => { const m = new Uint8Array(w * h); let sumx = 0, n = 0; for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) { const i = y * w + x; if (aLab[i] === c.id) { m[i] = 1; sumx += x; n++; } } const dtc = dtOf(m, w, h);
    let st = -1, bd = 1e30; for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) { const i = y * w + x; if (!m[i]) continue; const d = Math.hypot(x - axisX, y - shY); if (d < bd) { bd = d; st = i; } }
    const { path, tip } = centrePath(m, w, h, dtc, st); if (o.debug) console.log('arm', { bbox: [c.x, c.y, c.w, c.h], n, start: [st % w, (st / w) | 0], tip, pathLen: path.length });
    const poly = [[axisX, shY], ...path]; return { cx: sumx / Math.max(1, n), poly, tip, area: c.area }; };
  for (const c of ac.slice(0, 3)) armPts.push(mkArm(c));
  armPts.sort((a, b) => b.area - a.area); const arms = armPts.slice(0, 2).sort((a, b) => b.cx - a.cx); // [L(kanan gambar), R]
  const lm = { axisX, shoulder: {}, elbow: {}, wrist: {}, hip: {}, knee: {}, ankle: {}, handTip: {}, toe: {} };
  const dflt = (sg) => ({ el: pt(axisX + sg * Th * 0.3, shY + Hf(0.17)), wr: pt(axisX + sg * Th * 0.4, shY + Hf(0.31)), tp: pt(axisX + sg * Th * 0.4, shY + Hf(0.38)) });
  let armsOK = 0; for (const [side, sg, idx] of [['L', 1, 0], ['R', -1, 1]]) {
    lm.shoulder[side] = pt(axisX + sg * Hf(0.008), shY); const a = arms[idx];
    if (a && a.poly.length > 1) { const e = polyAt(a.poly, 0.44), wr = polyAt(a.poly, 0.84); lm.elbow[side] = pt(e[0], e[1]); lm.wrist[side] = pt(wr[0], wr[1]); lm.handTip[side] = pt(a.tip[0], a.tip[1]); armsOK++; }
    else { const d = dflt(sg); lm.elbow[side] = d.el; lm.wrist[side] = d.wr; lm.handTip[side] = d.tp; }
  }
  if (armsOK < 2) { warnings.push(armsOK ? 'Satu lengan tertutup badan: posisinya diperkirakan lurus ke bawah. Geser titiknya di Perbaiki Titik.' : 'Lengan tidak terdeteksi di luar badan: diperkirakan lurus ke bawah. Geser titiknya di Perbaiki Titik.'); conf.arms = armsOK ? 0.5 : 0.25; }
  // ---- kaki: lacak dua jalur dari dekat telapak ke atas sampai menyatu (bentuk V terbalik saat melangkah) ----
  const legInfo = []; { const yb = Math.round(Bt - Hf(0.1)), yMinL = Math.round(hemY + Hf(0.006)); const minWd = Math.max(2, Hf(0.012));
    const r0 = rowRuns(body, w, yb, 1).filter((r) => r[1] - r[0] + 1 >= minWd).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 2).sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    if (r0.length === 2) {
      const tr = r0.map((r) => ({ c: (r[0] + r[1]) / 2, pts: [[(r[0] + r[1]) / 2, yb]], bot: yb, ext: r })); let ym = yMinL;
      const pick = (rs, c) => { let b = null, bd = 1e9; for (const r of rs) { const d = c >= r[0] && c <= r[1] ? 0 : Math.min(Math.abs(c - r[0]), Math.abs(c - r[1])); if (d < bd) { bd = d; b = r; } } return [b, bd]; };
      for (let y = yb - 1; y >= yMinL; y--) { const rs = rowRuns(body, w, y, 1); if (!rs.length) break; const [ra, da] = pick(rs, tr[0].c), [rb, db] = pick(rs, tr[1].c); if (!ra || !rb || ra === rb || da > Hf(0.1) || db > Hf(0.1)) { ym = y + 1; break; } tr[0].c = (ra[0] + ra[1]) / 2; tr[1].c = (rb[0] + rb[1]) / 2; tr[0].pts.unshift([tr[0].c, y]); tr[1].pts.unshift([tr[1].c, y]); }
      for (const t of tr) { let c = t.c0 = (t.pts[t.pts.length - 1][0]); let ca = c; t.tail = []; for (let y = yb + 1; y <= Bt; y++) { const rs = rowRuns(body, w, y, 1); const [r, d] = pick(rs, ca); if (!r || d > Hf(0.08)) continue; ca = (r[0] + r[1]) / 2; t.pts.push([ca, y]); t.bot = y; t.ext = r; t.tail.push([y, r]); } }
      for (const t of tr) { const ankleY = t.bot - Hf(0.055); let ai = t.pts.findIndex((p) => p[1] >= ankleY); if (ai < 0) ai = t.pts.length - 1; const ankle = t.pts[ai]; const poly = [[axisX, hipY], ...t.pts.slice(0, Math.max(2, ai + 1))]; const kn = polyAt(poly, 0.5);
        let tox = f > 0 ? -1e9 : 1e9; for (const [y, r] of t.tail) if (y >= t.bot - Hf(0.04)) { const v = f > 0 ? r[1] : r[0]; if (f > 0 ? v > tox : v < tox) tox = v; } if (!Number.isFinite(tox) || Math.abs(tox) > 1e8) tox = ankle[0] + f * Hf(0.04);
        legInfo.push({ ankle, knee: kn, toe: [tox, t.bot - Hf(0.01)] }); }
      legInfo.sort((a, b) => b.ankle[0] - a.ankle[0]); if (o.debug) console.log('legs', JSON.stringify(legInfo), 'ym', ym);
    } }
  for (const [side, sg, idx] of [['L', 1, 0], ['R', -1, 1]]) {
    lm.hip[side] = pt(axisX + sg * Hf(0.012), hipY); const li = legInfo[idx];
    if (li && legInfo.length === 2) { lm.knee[side] = pt(li.knee[0], li.knee[1]); lm.ankle[side] = pt(li.ankle[0], li.ankle[1]); lm.toe[side] = pt(li.toe[0], li.toe[1]); }
    else { const ky = hipY + (Bt - Hf(0.05) - hipY) * 0.5; lm.knee[side] = pt(axisX + sg * Th * 0.3, ky); lm.ankle[side] = pt(axisX + sg * Th * 0.3, Bt - Hf(0.05)); lm.toe[side] = pt(axisX + sg * Th * 0.3 + f * Hf(0.05), Bt - Hf(0.01)); }
  }
  if (legInfo.length < 2) { warnings.push('Dua kaki tidak terpisah di bawah hem (bertumpuk?): posisi lutut/pergelangan diperkirakan lurus. Geser titiknya di Perbaiki Titik.'); conf.legs = 0.3; }
  // ---- sumbu & titik badan ----
  lm.head = head; lm.neck = pt(axisX, neckY + Hf(0.01)); lm.pelvis = pt(axisX, hipY); lm.chestTop = pt(axisX, shY - Hf(0.01)); lm.chest = pt(axisX, shY + (hipY - shY) * 0.28); lm.spine = pt(axisX, shY + (hipY - shY) * 0.62); lm.bottom = Bt;
  const neckW = Math.max(2, Th * 0.8);
  lm.torso = { shY, crotchY, Ts: Th, Tw: Th, Th, hemY: flare ? hemY : null, waistY: flare ? waistY : null, skirtHalf: flare ? maxW / 2 : null }; lm.torsoSamples = []; for (let y = Math.round(neckY); y <= Math.round(crotchY); y += 2) lm.torsoSamples.push([y, Th]);
  if (flare) warnings.push('Rok mengembang terdeteksi: pinggul diletakkan di atas hem rok, rok mengikuti tulang pinggul.');
  warnings.push('Tampak samping: ".L" = sisi kanan gambar, ".R" = sisi kiri gambar (bukan kiri/kanan anatomi). Lengan/kaki yang berpapasan dapat tertukar saat animasi.');
  // ---- skala kembali ke piksel gambar ----
  const sc = 1 / k, up = (p) => ({ x: p.x * sc, y: p.y * sc }); const out = { neckW: neckW * sc, axisX: axisX * sc, head: { x: head.x * sc, y: head.y * sc, rx: head.rx * sc, ry: head.ry * sc, top: head.top * sc, bottom: head.bottom * sc }, neck: up(lm.neck), pelvis: up(lm.pelvis), chest: up(lm.chest), spine: up(lm.spine), chestTop: up(lm.chestTop), bottom: lm.bottom * sc, shoulder: {}, elbow: {}, wrist: {}, handTip: {}, hip: {}, knee: {}, ankle: {}, toe: {},
    torso: { shY: shY * sc, crotchY: crotchY * sc, Ts: Th * sc, Tw: Th * sc, Th: Th * sc, hemY: lm.torso.hemY == null ? null : lm.torso.hemY * sc, waistY: lm.torso.waistY == null ? null : lm.torso.waistY * sc, skirtHalf: lm.torso.skirtHalf == null ? null : lm.torso.skirtHalf * sc }, torsoSamples: lm.torsoSamples.map(([y, hh]) => [y * sc, hh * sc]), profile: true, facingDir: f > 0 ? 'right' : 'left' };
  for (const s of ['L', 'R']) for (const g of ['shoulder', 'elbow', 'wrist', 'handTip', 'hip', 'knee', 'ankle', 'toe']) out[g][s] = up(lm[g][s]);
  return { lm: out, conf, warnings, pose: 'samping', skirt: false, scale: k, bbox: { x: main.x * sc, y: main.y * sc, w: main.w * sc, h: main.h * sc }, extras: [], face: null, clothing: null, work: { w, h, body } };
}

/** tebak arah: wajah (kulit) bergeser dari pusat kepala-berambut => tampak samping. Mengembalikan rasio 0..1+ */
export function profileScore(hr, headBox) { if (!hr || !Number.isFinite(hr.faceX) || !headBox) return 0; return Math.abs(hr.faceX - headBox.x) / Math.max(1, headBox.rx); }
