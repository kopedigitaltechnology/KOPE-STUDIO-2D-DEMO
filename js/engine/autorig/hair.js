/**
 * KOPE STUDIO - autorig/hair.js : deteksi RAMBUT PANJANG berbasis warna + struktur (tanpa AI, tanpa DOM).
 * Masalah yang diselesaikan: pada ilustrasi anime berambut panjang, siluet rambut menutupi badan/lengan sehingga analisis siluet
 * (leher, bahu, lengan, pinggul) meleset. Di sini rambut dipisahkan lebih dulu:
 *   1. warna rambut = median piksel di pita teratas siluet (hampir selalu rambut);
 *   2. kandidat = piksel bertoleransi warna sama; piksel yang "terkurung" kulit/kain terang di kiri & kanan pada baris yang sama
 *      (kerah, pita, lipatan baju) dianggap PAKAIAN, bukan rambut;
 *   3. hanya komponen yang tersambung ke kepala yang diambil, dibatasi sampai garis pinggang (rok/stoking gelap tidak ikut);
 *   4. tepi diperhalus di resolusi penuh dengan warna.
 * Hasilnya HEURISTIK: bekerja baik bila pakaian cukup terang/berbeda dari rambut; pakaian gelap serupa rambut dapat tercampur
 * (lihat `confidence` & `warning`). Selalu dapat dikoreksi dengan kuas bagian di UI.
 */
import { resizeImg, alphaMask, components, dilate, erode, rgb2lab, maskArea, bboxOfMask } from './imgops.js';

const med = (a) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };

/**
 * @param img RGBA (latar transparan)
 * @param A   hasil analyzeCharacter tahap-1 (butuh lm.neck, lm.pelvis, lm.head, bbox) — koordinat piksel gambar
 * @returns {mask:Uint8Array(w*h) | null, fraction, belowNeck, color, tol, confidence, warning}
 */
export function detectHair(img, A, o = {}) {
  const maxWork = o.maxWork || 640, k = Math.min(1, maxWork / Math.max(img.w, img.h));
  const wk = k < 1 ? resizeImg(img, Math.max(8, Math.round(img.w * k)), Math.max(8, Math.round(img.h * k))) : img; const { w, h } = wk;
  const sil = alphaMask(wk, 24); const bb = bboxOfMask(sil, w, h); if (!bb) return { mask: null, fraction: 0, belowNeck: 0, confidence: 0, warning: 'Siluet kosong.' };
  const T = bb.y, Bt = bb.y + bb.h - 1, H = bb.h; const sx = w / img.w, sy = h / img.h;
  const _a = A || {};
  // ---- Lab per piksel ----
  const lab = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) if (sil[i]) { const l = rgb2lab(wk.data[i * 4], wk.data[i * 4 + 1], wk.data[i * 4 + 2]); lab[i * 3] = l[0]; lab[i * 3 + 1] = l[1]; lab[i * 3 + 2] = l[2]; }
  // ---- 1. warna rambut dari pita teratas ----
  const bandEnd = T + Math.max(3, Math.round(H * 0.035)); const bl = [], ba = [], bb2 = [];
  for (let y = T; y <= bandEnd; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (sil[i]) { bl.push(lab[i * 3]); ba.push(lab[i * 3 + 1]); bb2.push(lab[i * 3 + 2]); } }
  if (bl.length < 12) return { mask: null, fraction: 0, belowNeck: 0, confidence: 0, warning: 'Pita atas kepala terlalu kecil untuk menaksir warna rambut.' };
  const hairLab = [med(bl), med(ba), med(bb2)];
  const dist = (i) => Math.hypot((lab[i * 3] - hairLab[0]) / 1.6, lab[i * 3 + 1] - hairLab[1], lab[i * 3 + 2] - hairLab[2]);
  const dv = []; for (let y = T; y <= bandEnd; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (sil[i]) dv.push(dist(i)); }
  const mad = med(dv.map((v) => Math.abs(v - med(dv)))); const tol = Math.max(14, Math.min(26, 13 + 1.8 * mad + (o.tolBoost || 0)));
  const D = new Uint8Array(w * h); for (let i = 0; i < D.length; i++) if (sil[i] && dist(i) < tol) D[i] = 1;
  // ---- 1b. wajah (kulit) -> garis dagu/leher ; pakaian terang -> garis pinggang ----
  const face = findChin(lab, sil, D, w, h, T, H); const neckY = face.chinY; if (neckY == null) return { mask: null, fraction: 0, belowNeck: 0, confidence: 0, warning: 'Wajah/kulit tidak ditemukan; rambut tidak dipisahkan.' };
  const waist = findWaist(lab, sil, D, w, h, neckY, H, Bt); const waistY = waist.y ?? Math.min(Bt, Math.round(T + H * 0.5));
  // ---- 2. "terang" = badan/pakaian non-rambut (piksel tipis seperti sorot rambut dibuang lewat pembukaan) ----
  const lightRaw = new Uint8Array(w * h); for (let i = 0; i < lightRaw.length; i++) if (sil[i] && !D[i]) lightRaw[i] = 1;
  const light = dilate(erode(lightRaw, w, h, 1), w, h, 1);
  const dmax = Math.max(6, Math.round(H * (o.encloseFrac ?? 0.16))); const cand = new Uint8Array(w * h);
  const nearL = new Int32Array(w), nearR = new Int32Array(w);
  for (let y = T; y <= waistY; y++) {
    let last = -1e9; for (let x = 0; x < w; x++) { if (light[y * w + x]) last = x; nearL[x] = x - last; }
    last = 1e9; for (let x = w - 1; x >= 0; x--) { if (light[y * w + x]) last = x; nearR[x] = last - x; }
    for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; const enclosed = y > neckY && nearL[x] <= dmax && nearR[x] <= dmax; if (!enclosed) cand[i] = 1; }
  }
  // ---- 3. komponen yang tersambung ke kepala ----
  const { labels, comps } = components(cand, w, h); const headRows = T + Math.round(H * 0.2); const keep = new Set(); const silA = maskArea(sil);
  for (const c of comps) { if (c.y <= headRows + 2 && c.area >= H * 2) keep.add(c.id); }
  if (!keep.size && comps.length) keep.add(comps[0].id);
  // jembatani celah sempit (bahu/leher yang menutup rambut) : komponen besar dekat massa rambut ikut
  const br = Math.max(3, Math.round(H * 0.05)), minA = silA * 0.004;
  for (let it = 0; it < 3; it++) {
    const cur = new Uint8Array(w * h); for (let i = 0; i < cur.length; i++) if (keep.has(labels[i])) cur[i] = 1; const dk = dilate(cur, w, h, br); let added = false;
    for (const c of comps) { if (keep.has(c.id) || c.area < minA) continue; let hit = false; for (let y = c.y; y < c.y + c.h && !hit; y++) for (let x = c.x; x < c.x + c.w; x++) { const i = y * w + x; if (labels[i] === c.id && dk[i]) { hit = true; break; } } if (hit) { keep.add(c.id); added = true; } }
    if (!added) break;
  }
  let M = new Uint8Array(w * h); for (let i = 0; i < M.length; i++) if (keep.has(labels[i])) M[i] = 1;
  // tutup sorot rambut yang tipis (lubang kecil) tanpa melewati batas siluet
  { const cl = erode(dilate(M, w, h, 2), w, h, 2); for (let i = 0; i < M.length; i++) if (cl[i] && sil[i] && !(y_of(i, w) > neckY && lightEnclosedStrong(light, i, w, dmax))) M[i] = 1; }
  for (let i = 0; i < M.length; i++) if (((i / w) | 0) > waistY) M[i] = 0;
  // ---- 3b. ujung rambut di bawah pinggang: hanya piksel di LUAR koridor rok (lebar pinggang -> lebar hem), tersambung ke massa rambut ----
  let torsoExt = null; let hx0 = 1e9, hx1 = -1; for (let y = T; y <= neckY; y++) for (let x = 0; x < w; x++) if (sil[y * w + x]) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; }
  if (waist.y != null) {
    const nsl = (i) => sil[i] && !D[i] && !isSkin(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]);
    const pct = (arr, q) => { if (!arr.length) return null; const t = Float64Array.from(arr).sort(); return t[Math.max(0, Math.min(t.length - 1, Math.round(q * (t.length - 1))))]; };
    const xs0 = []; for (let y = waistY - 6; y < waistY; y++) for (let x = 0; x < w; x++) if (nsl(y * w + x)) xs0.push(x);
    const wl = pct(xs0, 0.04) ?? 1e9, wr = pct(xs0, 0.96) ?? -1; if (wr > wl) torsoExt = [wl / sx, wr / sx];
    const xs1 = []; let hy0 = -1, hy1 = -1; const lim = Math.min(Bt, waistY + Math.round(H * 0.2));
    for (let y = waistY + 2; y <= lim; y++) { let c = 0; const row = []; for (let x = 0; x < w; x++) if (nsl(y * w + x)) { c++; row.push(x); } if (c > waist.base * 0.25) { if (hy0 < 0) hy0 = y; hy1 = y; for (const x of row) xs1.push(x); } }
    const hl = pct(xs1, 0.01) ?? 1e9, hr = pct(xs1, 0.99) ?? -1;
    if (o.debug) console.log("hair3b", { wl, wr, hl, hr, hy0, hy1, base: waist.base, waistY });
    if (wr > wl && hr > hl && hy0 > 0) {
      const hemY = (hy0 + hy1) / 2, mg = Math.max(2, Math.round(H * 0.022)); const rowsEnd = Math.min(Bt, waistY + Math.round(H * 0.16)); const low = new Uint8Array(w * h);
      for (let y = waistY + 1; y <= rowsEnd; y++) { const t = Math.min(1, (y - waistY) / Math.max(1, hemY - waistY)); const cl = wl + (hl - wl) * t - mg, cr = wr + (hr - wr) * t + mg; for (let x = 0; x < w; x++) if (D[y * w + x] && (x < cl || x > cr)) low[y * w + x] = 1; }
      const lc = components(low, w, h); const near = dilate(M, w, h, Math.max(2, Math.round(H * 0.01))); const keepL = new Set();
      for (const c of lc.comps) { let hit = false; for (let y = c.y; y < c.y + c.h && !hit; y++) for (let x = c.x; x < c.x + c.w; x++) { const i = y * w + x; if (lc.labels[i] === c.id && near[i]) { hit = true; break; } } if (hit) keepL.add(c.id); }
      for (let i = 0; i < M.length; i++) if (keepL.has(lc.labels[i])) M[i] = 1;
    }
  }
  // ---- 4. resolusi penuh ----
  const W = img.w, Hh = img.h; const full = new Uint8Array(W * Hh); const up = new Uint8Array(W * Hh);
  for (let y = 0; y < Hh; y++) { const wy = Math.min(h - 1, (y * sy) | 0); for (let x = 0; x < W; x++) up[y * W + x] = M[wy * w + Math.min(w - 1, (x * sx) | 0)]; }
  const sil2 = alphaMask(img, 24); const band = Math.max(2, Math.round(3 / k)); const inner = erode(up, W, Hh, band), outer = dilate(up, W, Hh, band);
  const tolF = tol + 7; let belowNeck = 0, total = 0; const neckFull = neckY / sy;
  for (let i = 0; i < full.length; i++) {
    if (!sil2[i]) continue; let v = 0;
    if (inner[i]) v = 1; else if (outer[i]) { const l = rgb2lab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]); const d = Math.hypot((l[0] - hairLab[0]) / 1.6, l[1] - hairLab[1], l[2] - hairLab[2]); v = d < tolF ? 1 : 0; }
    if (v) { full[i] = 1; total++; if (((i / W) | 0) > neckFull) belowNeck++; }
  }
  const silArea = maskArea(sil2); const fraction = total / silArea, belowFrac = belowNeck / silArea;
  // keyakinan: rambut yang terdeteksi harus tersambung (satu massa utama) dan tidak menelan seluruh badan
  const mainFrac = comps.length && keep.has(comps[0].id) ? 1 : 0.6; let confidence = Math.max(0, Math.min(1, 0.55 + 0.45 * mainFrac - Math.max(0, fraction - 0.5)));
  let warning = null; if (fraction > 0.6) { warning = 'Rambut terdeteksi terlalu luas (>60% siluet): pakaian gelap kemungkinan tercampur.'; confidence *= 0.5; }
  if (waist.y == null) { confidence *= 0.7; warning = warning || 'Garis pinggang tidak terdeteksi (pakaian gelap?); batas bawah rambut diperkirakan dari proporsi.'; }
  return { mask: full, fraction, belowNeck: belowFrac, color: hairLab, tol, confidence, warning, neckY: neckY / sy, waistY: waistY / sy, faceX: face.x / sx, skin: face.skin, headX0: hx0 / sx, headX1: hx1 / sx, torsoX0: torsoExt ? torsoExt[0] : null, torsoX1: torsoExt ? torsoExt[1] : null, work: { w, h, k } };
}
export const isSkin = (l0, l1, l2) => l0 > 55 && l1 > 2.5 && l1 < 32 && l2 > 3 && l2 < 40 && l2 > l1 * 0.35;
/** wajah = komponen kulit-hangat terbesar yang atasnya berada di bagian atas siluet; dagu = baris pertama setelah lebar maksimum di mana lebar < 55% lebar maks */
function findChin(lab, sil, D, w, h, T, H) {
  const sk = new Uint8Array(w * h); for (let i = 0; i < sk.length; i++) if (sil[i] && !D[i] && isSkin(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2])) sk[i] = 1;
  const { labels, comps } = components(sk, w, h); let face = null;
  // pusat horizontal kepala = median x siluet pada pita atas; komponen kulit yang jauh dari pusat (tangan T-pose) diberi bobot kecil
  const xs = []; for (let y = T; y < Math.min(h, T + Math.max(2, Math.round(H * 0.05))); y++) for (let x = 0; x < w; x++) if (sil[y * w + x]) xs.push(x); xs.sort((a, b) => a - b); const cx0 = xs.length ? xs[xs.length >> 1] : w / 2; let best = 0;
  for (const c of comps) { if (c.y > T + H * 0.3 || c.area < H * H * 0.0006) continue; const dx = (c.x + c.w / 2 - cx0) / (H * 0.1), sc = c.area / (1 + dx * dx); if (sc > best) { best = sc; face = c; } }
  if (!face) return { chinY: null };
  const wid = new Float32Array(h); let sx = 0, n = 0; const sl = [], sa = [], sb = [];
  for (let y = face.y; y < face.y + face.h; y++) { let lo = 1e9, hi = -1; for (let x = face.x; x < face.x + face.w; x++) if (labels[y * w + x] === face.id) { if (x < lo) lo = x; if (x > hi) hi = x; sx += x; n++; if (y < face.y + face.h * 0.7) { const i = y * w + x; sl.push(lab[i * 3]); sa.push(lab[i * 3 + 1]); sb.push(lab[i * 3 + 2]); } } wid[y] = hi >= lo ? hi - lo + 1 : 0; }
  for (let y = face.y + 1; y < face.y + face.h - 1; y++) wid[y] = (wid[y - 1] + wid[y] + wid[y + 1]) / 3;
  let mx = 0, my = face.y; const upto = Math.min(h - 1, face.y + Math.round(H * 0.25)); for (let y = face.y; y <= upto; y++) if (wid[y] > mx) { mx = wid[y]; my = y; }
  let chin = null; for (let y = my; y < face.y + face.h; y++) { if (wid[y] < mx * 0.55) { chin = y; break; } }
  if (chin == null) chin = Math.min(face.y + face.h - 1, my + Math.round(H * 0.05));
  return { chinY: chin, x: sx / Math.max(1, n), skin: [med(sl), med(sa), med(sb)], face };
}
/** pinggang = baris pertama di bawah dada di mana massa "terang" (kemeja) anjlok; roknya gelap. null bila tidak ada */
function findWaist(lab, sil, D, w, h, neckY, H, Bt) {
  const cnt = new Float32Array(h); for (let y = neckY; y <= Bt; y++) { let c = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (sil[i] && !D[i] && !isSkin(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2])) c++; } cnt[y] = c; }
  const a = neckY + Math.round(H * 0.03), b = Math.min(Bt, neckY + Math.round(H * 0.22)); const win = []; for (let y = a; y <= b; y++) win.push(cnt[y]); const base = med(win);
  if (base < H * 0.04) return { y: null };
  const run = Math.max(3, Math.round(H * 0.012)); let lowRun = 0;
  const lim = Math.min(Bt - run, Bt - H + 1 + Math.round(H * 0.58)); // pinggang tidak mungkin berada di bawah ~58% tinggi figur
  for (let y = b; y <= lim; y++) { if (cnt[y] < base * 0.3) { lowRun++; if (lowRun >= run) return { y: y - run + 1, base }; } else lowRun = 0; }
  return { y: null };
}
const y_of = (i, w) => (i / w) | 0;
function lightEnclosedStrong(light, i, w, dmax) { const y = (i / w) | 0, x = i % w; let l = false, r = false; for (let d = 1; d <= dmax && !(l && r); d++) { if (!l && x - d >= 0 && light[y * w + x - d]) l = true; if (!r && x + d < w && light[y * w + x + d]) r = true; } return l && r; }

/** gambar tanpa rambut badan (alpha 0 di bawah garis leher) untuk analisis siluet; kepala tetap utuh */
export function removeBodyHair(img, hair, neckY) {
  const out = { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) }; const y0 = Math.round(neckY);
  for (let y = y0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const i = y * img.w + x; if (hair.mask[i]) out.data[i * 4 + 3] = 0; }
  return out;
}
