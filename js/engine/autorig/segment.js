/**
 * KOPE STUDIO - autorig/segment.js : memisahkan satu gambar karakter menjadi layer bagian tubuh (tanpa AI; geometri + warna).
 *  1) assignParts : tiap piksel siluet -> bagian (kepala, leher, badan, pinggul, lengan atas/bawah/tangan, paha/betis/telapak, rambut, mata, mulut, aksesori)
 *  2) buildLayers : tiap bagian jadi layer transparan; area tersembunyi di bawah bagian yang lebih tinggi diisi (push-pull) agar sendi tidak berlubang saat bergerak
 * Peta kepemilikan `owner` (Uint8Array, 0 = kosong, i+1 = indeks parts[]) dapat diedit manual (kuas) sebelum layer dibuat.
 */
import { alphaMask, components, dilate, erode, distanceTransform, bboxOfMask, maskArea, rgb2lab } from './imgops.js';
import { rowRuns, detectFace } from './analyze.js';
import { isSkin } from './hair.js';
import { PART_DEFS, PART_BY_KEY } from './parts.js';
import { pushPullFill } from './inpaint.js';

const yieldUI = () => new Promise((r) => setTimeout(r, 0)); // bukan rAF: rAF berhenti total saat tab tersembunyi
const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t); };

/** profil lebar torso (interpolasi dari sampel analisis) */
function torsoHalfFn(lm) {
  const S = lm.torsoSamples; if (!S || S.length < 2) { const t = lm.torso; return (y) => (y <= t.shY ? t.Ts : t.Tw + (t.Th - t.Tw) * Math.max(0, Math.min(1, (y - (t.shY + t.crotchY) / 2) / ((t.crotchY - t.shY) / 2)))); }
  return (y) => { if (y <= S[0][0]) return S[0][1]; if (y >= S[S.length - 1][0]) return S[S.length - 1][1]; let a = 0; while (a < S.length - 2 && S[a + 1][0] < y) a++; const [ya, ha] = S[a], [yb, hb] = S[a + 1]; return ha + (hb - ha) * ((y - ya) / Math.max(1e-6, yb - ya)); };
}

/**
 * @param S gambar karakter RGBA (latar sudah transparan) ; lm landmark (piksel S) ; o {skirt, minExtraFrac}
 * @returns {owner, parts:[{key,label,bone,nb,z,extra?}], face, sil}
 */
export async function assignParts(S, lm, o = {}, progress = () => {}) {
  const { w, h } = S; const sil = alphaMask(S, 24); const H = Math.max(40, lm.bottom - lm.head.top); const Hf = (f) => f * H; const ax = lm.axisX;
  // komponen lepas => aksesori
  const dil = dilate(sil, w, h, Math.max(1, Math.round(Math.max(w, h) * 0.004))), cc = components(dil, w, h), mainId = cc.comps[0].id, total = maskArea(sil), extraIds = new Map();
  for (const c of cc.comps.slice(1)) { let a = 0; for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (sil[y * w + x] && cc.labels[y * w + x] === c.id) a++; if (a >= total * (o.minExtraFrac ?? 0.0015)) extraIds.set(c.id, a); }
  const parts = PART_DEFS.map((p) => ({ ...p })); const idx = Object.fromEntries(parts.map((p, i) => [p.key, i + 1]));
  const extraIdx = new Map(); let ex = 0; for (const id of extraIds.keys()) { parts.push({ key: 'extra.' + ++ex, label: 'Aksesori ' + ex, bone: null, nb: [], z: 14 + ex * 0.01, group: 'extra', extra: true }); extraIdx.set(id, parts.length); }
  // wajah (di resolusi S)
  const neckW = Math.max(4, lm.neckW || Hf(0.04));
  const bodyMask = new Uint8Array(w * h); for (let i = 0; i < bodyMask.length; i++) bodyMask[i] = sil[i] && cc.labels[i] === mainId ? 1 : 0;
  const face = detectFace(S, bodyMask, lm.head, lm, neckW, Hf);
  progress(0.15, 'Wajah & rambut dideteksi');
  // segmen tulang per sisi
  const ext = (a, b, f) => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return [b.x + (dx / l) * f, b.y + (dy / l) * f]; };
  const arm = {}, leg = {}; const poolA = (sd) => (lm.profile ? (arm.L || []).concat(arm.R || []) : arm[sd]), poolL = (sd) => (lm.profile ? (leg.L || []).concat(leg.R || []) : leg[sd]);
  for (const s of ['L', 'R']) {
    const sh = lm.shoulder[s], el = lm.elbow[s], wr = lm.wrist[s], ht = lm.handTip[s], hp = lm.hip[s], kn = lm.knee[s], an = lm.ankle[s], toe = lm.toe[s];
    arm[s] = [[[sh.x, sh.y], [el.x, el.y], idx['upperArm.' + s]], [[el.x, el.y], [wr.x, wr.y], idx['foreArm.' + s]], [[wr.x, wr.y], ext(wr, ht, Hf(0.03)), idx['hand.' + s]]];
    leg[s] = [[[hp.x, hp.y], [kn.x, kn.y], idx['thigh.' + s]], [[kn.x, kn.y], [an.x, an.y], idx['shin.' + s]], [[an.x, an.y], [toe.x, toe.y], idx['foot.' + s]], [[an.x, an.y], [an.x, lm.bottom], idx['foot.' + s]]];
  }
  const tHalf = torsoHalfFn(lm); const neckCut = lm.neck.y, hipY = lm.hip.L.y / 2 + lm.hip.R.y / 2, crotch = lm.torso.crotchY, shY = lm.torso.shY;
  const headReach = Math.max(lm.head.rx * 2.4, Hf(0.12)); const skirtEnd = o.skirt ? lm.knee.L.y - (lm.knee.L.y - hipY) * 0.1 : crotch; const owner = new Uint8Array(w * h);
  const hairMask = o.hairMask && o.hairMask.length === w * h ? o.hairMask : null; const hemY = lm.torso.hemY, wTop = lm.torso.waistY;
  // rok mengembang: per baris, lari tengah siluet tanpa rambut = rok (mengikuti tulang pinggul)
  let skirtRun = null; if (hemY != null && wTop != null) { skirtRun = new Map(); const gap = Math.max(2, Math.round(Hf(0.004))); for (let y = Math.max(0, Math.floor(wTop)); y <= Math.min(h - 1, Math.ceil(hemY)); y++) { let s0 = -1, last = -1e9, best = null; for (let x = 0; x <= w; x++) { const on = x < w && sil[y * w + x] && !(hairMask && hairMask[y * w + x]); if (on) { if (s0 < 0) s0 = x; last = x; } else if (s0 >= 0 && (x >= w || x - last > gap)) { if (ax >= s0 - 2 && ax <= last + 2) best = [s0, last]; s0 = -1; } } if (best) skirtRun.set(y, best); } }
  // warna rok = median Lab piksel inti rok (±25% lebar lari, 30–100% tinggi rok). Piksel gelap di dalam lari rok yang warnanya jauh dari kelas ini = helai rambut (rim-light) yang menempel di sisi rok
  let skirtLab = null; if (skirtRun && hairMask) { const A = [], B = [], C = []; const y0 = Math.ceil(wTop + (hemY - wTop) * 0.3); for (let y = y0; y <= Math.floor(hemY); y += 2) { const r = skirtRun.get(y); if (!r) continue; const hw = (r[1] - r[0]) * 0.25, cx = (r[0] + r[1]) / 2; for (let x = Math.ceil(cx - hw); x <= cx + hw; x += 2) { const i = y * w + x; if (!sil[i]) continue; const l = rgb2lab(S.data[i * 4], S.data[i * 4 + 1], S.data[i * 4 + 2]); if (l[0] < 35 && !isSkin(l[0], l[1], l[2])) { A.push(l[0]); B.push(l[1]); C.push(l[2]); } } } const md = (v) => { v.sort((a, b) => a - b); return v[v.length >> 1]; }; if (A.length > 40) skirtLab = [md(A), md(B), md(C)]; }
  const offSkirt = (i) => { if (!skirtLab) return false; const l = rgb2lab(S.data[i * 4], S.data[i * 4 + 1], S.data[i * 4 + 2]); return l[0] < 35 && !isSkin(l[0], l[1], l[2]) && Math.hypot((l[0] - skirtLab[0]) / 1.6, l[1] - skirtLab[1], l[2] - skirtLab[2]) > 8; };
  const isSkinPx = (i) => { const l = rgb2lab(S.data[i * 4], S.data[i * 4 + 1], S.data[i * 4 + 2]); return isSkin(l[0], l[1], l[2]); };
  const nearest = (list, px, py) => { let bi = 0, bd = 1e12; for (const [a, b, id] of list) { const d = segDist(px, py, a, b); if (d < bd) { bd = d; bi = id; } } return [bi, bd]; };
  for (let y = 0; y < h; y++) {
    if ((y & 63) === 0) { progress(0.15 + 0.6 * (y / h), 'Memisahkan bagian tubuh'); if ((y & 255) === 0) await yieldUI(); }
    for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!sil[i]) continue; const lab = cc.labels[i];
      if (lab !== mainId && extraIdx.has(lab)) { owner[i] = extraIdx.get(lab); continue; }
      const side = x >= ax ? 'L' : 'R', dx = Math.abs(x - ax);
      if (hairMask && hairMask[i] && !(y < neckCut && dx < headReach)) { owner[i] = idx.hairBack; continue; }
      if (y < neckCut && dx < headReach) { owner[i] = idx.head; continue; }
      if (skirtRun && y > wTop && y <= hemY) { const r = skirtRun.get(y); if (r && x >= r[0] && x <= r[1]) { if (offSkirt(i)) { owner[i] = idx.hairBack; continue; } if (isSkinPx(i)) { const [ai3, ad3] = nearest(poolA(side), x, y); if (ad3 < Hf(0.05)) { owner[i] = ai3; continue; } } owner[i] = idx.pelvis; continue; } if (hairMask && !isSkinPx(i) && rgb2lab(S.data[i * 4], S.data[i * 4 + 1], S.data[i * 4 + 2])[0] < 45) { owner[i] = idx.hairBack; continue; } /* di luar lari rok & gelap & bukan kulit = ujung rambut, bukan rok */ const [ai2, ad2] = nearest(poolA(side), x, y); owner[i] = ad2 < Hf(0.06) && y < lm.wrist[side].y + Hf(0.08) ? ai2 : idx.pelvis; continue; }
      if (y < shY && dx <= Math.max(neckW * 0.62, 3) && y >= neckCut) { owner[i] = idx.neck; continue; }
      if (y < crotch || o.skirt) {
        if (y < skirtEnd && dx <= tHalf(Math.min(y, crotch)) + 1) { owner[i] = y >= hipY ? idx.pelvis : idx.torso; continue; }
        if (y < skirtEnd) { const [id] = nearest(poolA(side), x, y); owner[i] = id; continue; }
      }
      // di bawah selangkangan: bandingkan jarak ke kaki vs lengan pada sisi tersebut
      const [li, ld] = nearest(poolL(side), x, y), [ai, ad] = nearest(poolA(side), x, y);
      owner[i] = ad < ld * 0.8 && y < lm.wrist[side].y + Hf(0.08) ? ai : li;
    }
  }
  // rambut kepala berdasarkan mask warna (andal untuk tampak samping/depan): poni = rambut yang menempel pada wajah, sisanya rambut belakang
  if (hairMask) {
    const base = new Uint8Array(w * h); let nb = 0; for (let i = 0; i < base.length; i++) if (owner[i] === idx.head && !hairMask[i]) { base[i] = 1; nb++; }
    let hull = null; if (nb > lm.head.rx * lm.head.ry * 0.05) { const rr = Math.max(3, Math.round(lm.head.ry * 0.16)); hull = erode(dilate(base, w, h, rr * 2), w, h, rr); }
    const fx = lm.head.x, fy = lm.head.y + lm.head.ry * 0.05, frx = lm.head.rx * 0.82, fry = lm.head.ry * 0.9;
    for (let i = 0; i < owner.length; i++) if (owner[i] === idx.head && hairMask[i]) { const x = i % w, y = (i / w) | 0; owner[i] = (hull ? hull[i] : ((x - fx) / frx) ** 2 + ((y - fy) / fry) ** 2 <= 1) ? idx.hairFront : idx.hairBack; }
  }
  // wajah: rambut depan/belakang, mata, mulut
  if (face.found && face.masks) {
    const fx = lm.head.x, fy = lm.head.y + lm.head.ry * 0.05, frx = lm.head.rx * 0.82, fry = lm.head.ry * 0.9;
    // poni = rambut yang menempel pada wajah (kulit+mata+mulut dikembangkan lalu ditutup); sisa rambut kepala = rambut belakang. Bila kulit tak terdeteksi, pakai elips.
    let hull = null; { const base = new Uint8Array(w * h); let nb = 0; for (let i = 0; i < base.length; i++) if (face.masks.skinLike[i] || face.masks.eyes[i] || face.masks.mouth[i]) { base[i] = 1; nb++; }
      if (nb > lm.head.rx * lm.head.ry * 0.05) { const rr = Math.max(3, Math.round(lm.head.ry * 0.16)); hull = erode(dilate(base, w, h, rr * 2), w, h, rr); } }
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] !== idx.head) continue; const hair = face.masks.hair[i], eye = face.masks.eyes[i], mouth = face.masks.mouth[i];
      if (eye) { const x = i % w; owner[i] = x >= ax ? idx['eye.L'] : idx['eye.R']; } else if (mouth) owner[i] = idx.mouth;
      else if (hair && !hairMask) { const x = i % w, y = (i / w) | 0; owner[i] = (hull ? hull[i] : ((x - fx) / frx) ** 2 + ((y - fy) / fry) ** 2 <= 1) ? idx.hairFront : idx.hairBack; }
    }
    // beri tepi anti-alias 2px pada mata/mulut (alpha-edge ikut bagian itu)
    for (const key of ['eye.L', 'eye.R', 'mouth']) { const id = idx[key]; const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = owner[i] === id ? 1 : 0; if (!maskArea(m)) continue; const dm = dilate(m, w, h, 2); for (let i = 0; i < m.length; i++) if (dm[i] && owner[i] === idx.head && sil[i]) owner[i] = id; }
  }
  progress(0.8, 'Membersihkan serpihan');
  cleanOwner(owner, w, h, parts);
  return { owner, parts, face, sil, w, h, idx };
}

/** serpihan terpisah (bukan komponen terbesar bagian itu, kecil) dialihkan ke pemilik tetangga terbanyak */
export function cleanOwner(owner, w, h, parts, maxFrac = 0.06) {
  for (let pi = 1; pi <= parts.length; pi++) {
    const m = new Uint8Array(w * h); let n = 0; for (let i = 0; i < m.length; i++) if (owner[i] === pi) { m[i] = 1; n++; } if (n < 8) continue;
    const { labels, comps } = components(m, w, h); if (comps.length < 2) continue;
    for (const c of comps.slice(1)) {
      if (c.area > Math.max(6, n * maxFrac)) continue; const votes = new Map();
      for (let y = Math.max(0, c.y - 1); y < Math.min(h, c.y + c.h + 1); y++) for (let x = Math.max(0, c.x - 1); x < Math.min(w, c.x + c.w + 1); x++) { const i = y * w + x; if (labels[i] === c.id) { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const o2 = owner[ny * w + nx]; if (o2 && o2 !== pi) votes.set(o2, (votes.get(o2) || 0) + 1); } } }
      let best = 0, bv = 0; for (const [k, v] of votes) if (v > bv) { bv = v; best = k; } if (!best) continue;
      for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (labels[y * w + x] === c.id) owner[y * w + x] = best;
    }
  }
}

/**
 * Bangun layer transparan per bagian. Tiap bagian meluas (diisi push-pull dari warnanya sendiri) ke area yang dimiliki bagian ber-z LEBIH TINGGI,
 * sehingga tertutup saat diam dan mengisi celah saat sendi berputar.
 * @returns [{key,label,bone,z,x,y,w,h,img:{w,h,data},area,ov}]
 */
export async function buildLayers(S, seg, lm, o = {}, progress = () => {}) {
  const { w, h } = S; const { owner, parts, sil } = seg; const H = Math.max(40, lm.bottom - lm.head.top); const out = [];
  const zOf = (id) => parts[id - 1].z; const minArea = o.minArea ?? Math.max(24, w * h * 0.00004);
  for (let pi = 1; pi <= parts.length; pi++) {
    const part = parts[pi - 1]; progress((pi - 1) / parts.length, 'Membuat layer: ' + part.label);
    let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (owner[y * w + x] === pi) { area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (area < minArea) continue;
    // ketebalan -> lebar tumpang tindih
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; const pad0 = 4; const cx0 = Math.max(0, x0 - pad0), cy0 = Math.max(0, y0 - pad0), cw0 = Math.min(w, x1 + pad0 + 1) - cx0, ch0 = Math.min(h, y1 + pad0 + 1) - cy0;
    const M0 = new Uint8Array(cw0 * ch0); for (let y = 0; y < ch0; y++) for (let x = 0; x < cw0; x++) if (owner[(cy0 + y) * w + cx0 + x] === pi) M0[y * cw0 + x] = 1;
    const dt0 = distanceTransform(M0, cw0, ch0); let thick = 0; for (const v of dt0) if (v > thick) thick = v; thick *= 2;
    const overlay = ['eye', 'mouth', 'hairFront'].some((k) => part.key.startsWith(k)); const big = part.key === 'hairBack';
    const ov = overlay ? 2 : Math.round(Math.min(Math.max(3, thick * (big ? 0.8 : 0.5)), H * 0.07));
    // kotak kerja diperbesar oleh ov
    const px0 = Math.max(0, x0 - ov - 2), py0 = Math.max(0, y0 - ov - 2), px1 = Math.min(w, x1 + ov + 3), py1 = Math.min(h, y1 + ov + 3), cw = px1 - px0, ch = py1 - py0;
    const sub = { w: cw, h: ch, data: new Uint8ClampedArray(cw * ch * 4) }; const M = new Uint8Array(cw * ch), under = new Uint8Array(cw * ch), interior = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const gi = (py0 + y) * w + px0 + x, li = y * cw + x, o2 = owner[gi]; for (let k = 0; k < 4; k++) sub.data[li * 4 + k] = S.data[gi * 4 + k]; if (o2 === pi) M[li] = 1; else if (o2 && zOf(o2) > part.z) under[li] = 1; if (S.data[gi * 4 + 3] >= 250) interior[li] = 1; }
    // zona perluasan: dilatasi M sejauh ov, hanya pada piksel milik bagian yang lebih tinggi
    const dm = dilate(M, cw, ch, ov); const Z = new Uint8Array(cw * ch); let zArea = 0;
    for (let i = 0; i < Z.length; i++) if (!M[i] && under[i] && interior[i] && dm[i]) { Z[i] = 1; zArea++; }
    if (part.key === 'head' && seg.face?.found) { // kepala: isi seluruh area wajah yang tertutup poni/mata/mulut
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const li = y * cw + x, o2 = owner[(py0 + y) * w + px0 + x]; if (!M[li] && o2 && ['hairFront', 'eye.L', 'eye.R', 'mouth'].includes(parts[o2 - 1].key) && interior[li]) { Z[li] = 1; zArea++; } }
    }
    let img = sub;
    if (zArea) { const filled = o.fillFn ? await o.fillFn(sub, M, Z) : null; img = filled || pushPullFill(sub, M, Z); }
    // alpha akhir: M = alpha asli; Z = 255 (hanya interior); lainnya 0
    const fin = { w: cw, h: ch, data: new Uint8ClampedArray(cw * ch * 4) }; let fx0 = cw, fy0 = ch, fx1 = -1, fy1 = -1;
    for (let i = 0; i < cw * ch; i++) { if (M[i]) { for (let k = 0; k < 4; k++) fin.data[i * 4 + k] = sub.data[i * 4 + k]; } else if (Z[i]) { for (let k = 0; k < 3; k++) fin.data[i * 4 + k] = img.data[i * 4 + k]; fin.data[i * 4 + 3] = 255; } else continue; const x = i % cw, y = (i / cw) | 0; if (x < fx0) fx0 = x; if (x > fx1) fx1 = x; if (y < fy0) fy0 = y; if (y > fy1) fy1 = y; }
    if (fx1 < 0) continue; const lw = fx1 - fx0 + 1, lh = fy1 - fy0 + 1; const crop = { w: lw, h: lh, data: new Uint8ClampedArray(lw * lh * 4) };
    for (let y = 0; y < lh; y++) crop.data.set(fin.data.subarray(((fy0 + y) * cw + fx0) * 4, ((fy0 + y) * cw + fx0 + lw) * 4), y * lw * 4);
    out.push({ key: part.key, label: part.label, bone: part.bone, nb: part.nb, z: part.z, group: part.group, side: part.side, extra: !!part.extra, x: px0 + fx0, y: py0 + fy0, w: lw, h: lh, img: crop, area, ov, thick, extended: zArea });
    if (pi % 3 === 0) await yieldUI();
  }
  out.sort((a, b) => a.z - b.z); return out;
}

/** gabungkan layer (source-over) ke kanvas penuh — dipakai tes rekonstruksi pose istirahat */
export function compositeLayers(layers, w, h) {
  const out = new Float32Array(w * h * 4);
  for (const L of layers) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const gx = L.x + x, gy = L.y + y; if (gx < 0 || gy < 0 || gx >= w || gy >= h) continue; const si = (y * L.w + x) * 4, oi = (gy * w + gx) * 4, a = L.img.data[si + 3] / 255; if (!a) continue;
    const oa = out[oi + 3], na = a + oa * (1 - a); for (let k = 0; k < 3; k++) out[oi + k] = (L.img.data[si + k] * a + out[oi + k] * oa * (1 - a)) / (na || 1); out[oi + 3] = na;
  }
  const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d[i * 4] = out[i * 4]; d[i * 4 + 1] = out[i * 4 + 1]; d[i * 4 + 2] = out[i * 4 + 2]; d[i * 4 + 3] = out[i * 4 + 3] * 255; }
  return { w, h, data: d };
}
/** PSNR/selisih alpha antara dua gambar RGBA (rekonstruksi pose istirahat harus ≈ asli) */
export function imageDiff(a, b) {
  let se = 0, n = 0, ad = 0, maxd = 0; for (let i = 0; i < a.w * a.h; i++) { const aa = a.data[i * 4 + 3] / 255, ba = b.data[i * 4 + 3] / 255; ad += Math.abs(aa - ba); if (aa > 0.5 || ba > 0.5) { for (let k = 0; k < 3; k++) { const d = a.data[i * 4 + k] - b.data[i * 4 + k]; se += d * d; maxd = Math.max(maxd, Math.abs(d)); n++; } } }
  const mse = se / Math.max(1, n); return { psnr: mse > 0 ? 10 * Math.log10(255 * 255 / mse) : 99, alphaMeanDiff: ad / (a.w * a.h), maxColorDiff: maxd };
}
export { PART_BY_KEY };
