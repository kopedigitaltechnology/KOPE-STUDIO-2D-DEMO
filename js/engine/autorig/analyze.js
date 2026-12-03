/**
 * KOPE STUDIO - autorig/analyze.js : analisis karakter dari siluet (geometri murni, tanpa AI, tanpa DOM).
 * Mendeteksi: kepala, leher, bahu, siku, pergelangan, pinggul, lutut, pergelangan kaki, serta rambut/mata/mulut (warna),
 * tangan/kaki, pakaian (klaster warna) dan komponen lepas (aksesori). Hasil bersifat HEURISTIK: paling akurat untuk karakter
 * menghadap depan, berdiri, anggota tubuh terpisah (A-pose/T-pose/santai). Semua titik dapat dikoreksi manual di UI.
 * Konvensi sisi: ".L" = sisi kiri KARAKTER = sisi kanan GAMBAR (x lebih besar dari sumbu tubuh).
 */
import { resizeImg, alphaMask, keepComponents, components, dilate, bboxOfMask, maskArea, rgb2lab, labDist, kmeansColors } from './imgops.js';

export function rowRuns(mask, w, y, gap = 1) {
  const runs = []; let s = -1, last = -1000;
  for (let x = 0; x < w; x++) {
    if (mask[y * w + x]) { if (s < 0) s = x; last = x; }
    else if (s >= 0 && x - last > gap) { runs.push([s, last]); s = -1; }
  }
  if (s >= 0) runs.push([s, last]); return runs;
}
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const smooth = (a, r) => a.map((_, i) => { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const v = a[i + k]; if (v !== undefined) { s += v; n++; } } return s / n; });
const pt = (x, y) => ({ x, y });

/** proporsi kanonik (±7 kepala) bila deteksi gagal; bbox = kotak tubuh dalam piksel */
export function defaultLandmarks(b, axisX = null) {
  const cx = axisX ?? b.x + b.w / 2, H = b.h, T = b.y, y = (f) => T + H * f; const lm = { axisX: cx, shoulder: {}, elbow: {}, wrist: {}, hip: {}, knee: {}, ankle: {}, handTip: {}, toe: {} };
  lm.head = { x: cx, y: y(0.07), rx: H * 0.065, ry: H * 0.075, top: T, bottom: y(0.15) }; lm.neck = pt(cx, y(0.16));
  for (const [side, sg] of [['L', 1], ['R', -1]]) {
    lm.shoulder[side] = pt(cx + sg * H * 0.125, y(0.22)); lm.elbow[side] = pt(cx + sg * H * 0.15, y(0.39)); lm.wrist[side] = pt(cx + sg * H * 0.165, y(0.54)); lm.handTip[side] = pt(cx + sg * H * 0.17, y(0.6));
    lm.hip[side] = pt(cx + sg * H * 0.055, y(0.5)); lm.knee[side] = pt(cx + sg * H * 0.06, y(0.73)); lm.ankle[side] = pt(cx + sg * H * 0.065, y(0.955)); lm.toe[side] = pt(cx + sg * H * 0.1, y(0.99));
  }
  lm.pelvis = pt(cx, y(0.5)); lm.chest = pt(cx, y(0.3)); lm.spine = pt(cx, y(0.41)); lm.chestTop = pt(cx, y(0.21)); lm.bottom = T + H; return lm;
}

/**
 * @param img {w,h,data} RGBA (latar sudah transparan)
 * @returns {{lm, conf, warnings, pose, scale, bbox, extras, face, clothing, work}} lm dalam piksel GAMBAR ASLI
 */
export function analyzeCharacter(img, o = {}) {
  const maxWork = o.maxWork || 512, thr = o.alphaThr || 24, warnings = [], conf = {};
  const k = Math.min(1, maxWork / Math.max(img.w, img.h)); const wk = k < 1 ? resizeImg(img, img.w * k, img.h * k) : img; const { w, h } = wk;
  const raw = alphaMask(wk, thr); if (!maskArea(raw)) throw new Error('Gambar tidak berisi piksel karakter (alpha kosong). Hapus latar dulu atau pakai PNG transparan.');
  // kelompok tubuh = komponen terbesar setelah dilatasi kecil; sisanya = komponen lepas (aksesori)
  const dil = dilate(raw, w, h, Math.max(1, Math.round(Math.max(w, h) * 0.004))); const cc = components(dil, w, h); const mainId = cc.comps[0].id;
  const body = new Uint8Array(w * h); for (let i = 0; i < body.length; i++) body[i] = raw[i] && cc.labels[i] === mainId ? 1 : 0;
  const totalArea = maskArea(raw), extras = [];
  for (const c of cc.comps.slice(1)) { let a = 0; for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (raw[y * w + x] && cc.labels[y * w + x] === c.id) a++; if (a >= totalArea * 0.0015) extras.push({ x: c.x, y: c.y, w: c.w, h: c.h, area: a, id: c.id }); }
  const B = bboxOfMask(body, w, h), H = B.h, T = B.y, bottom = B.y + B.h - 1; const Hf = (f) => f * H;
  if (H < 40) warnings.push('Karakter sangat kecil (<40 px); hasil bisa kurang akurat.');
  const aspect = B.w / B.h; const gapPx = Math.max(1, Math.round(Hf(0.003)));
  const runs = new Array(h); for (let y = B.y; y <= bottom; y++) runs[y] = rowRuns(body, w, y, gapPx);
  const centralRun = (y, ax) => { const r = runs[y] || []; let best = null, bd = 1e9; for (const q of r) { const d = ax >= q[0] && ax <= q[1] ? 0 : Math.min(Math.abs(q[0] - ax), Math.abs(q[1] - ax)); if (d < bd) { bd = d; best = q; } } return best; };
  // sumbu tubuh dari rentang kepala
  const centers = []; for (let y = T; y <= Math.min(bottom, T + Math.round(Hf(0.11))); y++) { const r = centralRun(y, B.x + B.w / 2); if (r) centers.push((r[0] + r[1]) / 2); }
  const axisX = centers.length ? median(centers) : B.x + B.w / 2;
  const cw = []; for (let y = T; y <= bottom; y++) { const r = centralRun(y, axisX); cw.push(r ? r[1] - r[0] + 1 : 0); } const cwS = smooth(cw, Math.max(1, Math.round(Hf(0.006))));
  const tw = []; for (let y = T; y <= bottom; y++) tw.push((runs[y] || []).reduce((s, r) => s + r[1] - r[0] + 1, 0));
  // ----- leher: penyempitan pertama di bawah kepala -----
  const yLo = Math.round(Hf(0.07)), yHi = Math.round(Hf(0.42)); let neckI = -1, mx = 0; const win = Math.max(2, Math.round(Hf(0.02)));
  for (let i = 0; i < Math.min(cwS.length, yHi); i++) {
    mx = Math.max(mx, cwS[i]); if (i < yLo) continue; let isMin = true; for (let q = -win; q <= win; q++) if (cwS[i + q] !== undefined && cwS[i + q] < cwS[i] - 0.01) { isMin = false; break; }
    if (!isMin || cwS[i] > mx * 0.78) continue; let up = 0; for (let q = 1; q <= Math.round(Hf(0.14)); q++) up = Math.max(up, tw[i + q] || 0); if (up >= Math.max(cwS[i] * 1.5, Hf(0.1))) { neckI = i; break; }
  }
  let neckY;
  if (o.hints && Number.isFinite(o.hints.neckY)) { neckY = o.hints.neckY * k; conf.neck = 0.85; } else if (neckI >= 0) { neckY = T + neckI; conf.neck = 0.85; } else { let hw0 = 0; for (let i = 0; i < Math.min(cw.length, Math.round(Hf(0.4))); i++) hw0 = Math.max(hw0, cw[i]); neckY = T + Math.max(Hf(0.16), Math.min(Hf(0.4), hw0 * 1.1)); conf.neck = 0.25; warnings.push('Leher tidak terdeteksi jelas (rambut panjang/kepala besar?). Posisi diperkirakan dari proporsi — periksa & geser titik leher.'); }
  const neckW = Math.max(2, cwS[Math.min(cwS.length - 1, Math.round(neckY - T))] || Hf(0.04));
  let headW = 0; for (let i = 0; i < Math.round(neckY - T); i++) headW = Math.max(headW, cw[i]);
  const head = { x: axisX, y: T + (neckY - T) * 0.5, rx: headW / 2, ry: (neckY - T) / 2, top: T, bottom: neckY };
  // ----- bahu: baris pertama di bawah leher yang lebarnya melonjak -----
  let shY = neckY + Hf(0.05); conf.shoulder = 0.3;
  for (let y = Math.round(neckY) + 1; y < T + Hf(0.5); y++) { if ((tw[y - T] || 0) >= Math.max(neckW * 2.0, Hf(0.1))) { shY = y + Hf(0.024); conf.shoulder = 0.8; break; } }
  // ----- selangkangan: telusuri dua kaki dari bawah ke atas sampai menyatu -----
  const yb = Math.round(bottom - Hf(0.12)); let crotchY = null; let cL = null, cR = null, legR = null, legL = null;
  { const r = runs[yb] || []; const cand = r.filter((q) => Math.abs((q[0] + q[1]) / 2 - axisX) < Hf(0.2) && q[1] - q[0] >= Hf(0.015)); const left = cand.filter((q) => (q[0] + q[1]) / 2 < axisX), right = cand.filter((q) => (q[0] + q[1]) / 2 >= axisX);
    if (left.length && right.length) { const a = left.reduce((p, q) => ((q[0] + q[1]) / 2 > (p[0] + p[1]) / 2 ? q : p)), b = right.reduce((p, q) => ((q[0] + q[1]) / 2 < (p[0] + p[1]) / 2 ? q : p)); cR = (a[0] + a[1]) / 2; cL = (b[0] + b[1]) / 2; } }
  const legCenters = {}; // y -> [cR,cL]
  if (cL != null) {
    for (let y = yb; y > T + Hf(0.3); y--) {
      const r = runs[y] || []; const inRun = (x) => r.findIndex((q) => x >= q[0] - 2 && x <= q[1] + 2); const iR = inRun(cR), iL = inRun(cL);
      if (iR < 0 || iL < 0) break; if (iR === iL) { crotchY = y; break; }
      const a = r[iR], b = r[iL]; if (a[1] - a[0] > Hf(0.22) || b[1] - b[0] > Hf(0.22)) { crotchY = y; break; } cR = (a[0] + a[1]) / 2; cL = (b[0] + b[1]) / 2; legCenters[y] = [cR, cL];
    }
  }
  let skirt = false;
  if (crotchY == null || crotchY > T + Hf(0.72) || crotchY < T + Hf(0.35)) { skirt = true; crotchY = T + Hf(0.54); conf.hip = 0.3; warnings.push('Kaki tidak terpisah jelas (rok/jubah/pose menyilang). Pinggul & lutut diperkirakan dari proporsi — periksa manual.'); } else conf.hip = 0.8;
  // rok mengembang: saat dua kaki menyatu di hem, lebar menyatu >> jumlah lebar kaki. Pinggul dipindah ke atas hem (di antara pinggang dan hem)
  let hemY = null, waistTop = null, skirtHalf = null;
  if (!skirt && crotchY != null) {
    const yb2 = Math.min(bottom, Math.round(crotchY + Hf(0.035))); const rb = runs[yb2] || []; const near = rb.filter((q) => Math.abs((q[0] + q[1]) / 2 - axisX) < Hf(0.2)); const sumLeg = near.reduce((a, q) => a + (q[1] - q[0] + 1), 0);
    if (near.length >= 2) {
      let hy = null; for (let y = Math.round(crotchY); y > crotchY - Hf(0.09) && y > T; y--) { const q = centralRun(y, axisX); if (q && q[1] - q[0] + 1 > 1.45 * sumLeg && q[1] - q[0] + 1 > Hf(0.1)) { hy = y; break; } }
      if (hy != null) { // rok mengembang melebar ke bawah; sisa rambut/jubah lurus (lebar tetap) bukan rok
        const qA = centralRun(hy, axisX), qU = centralRun(Math.round(hy - Hf(0.08)), axisX); if (qA && qU && qA[1] - qA[0] < 1.12 * (qU[1] - qU[0])) hy = null;
      }
      if (hy != null) {
        { const qh = centralRun(hy, axisX); skirtHalf = qh ? (qh[1] - qh[0] + 1) / 2 : null; }
        hemY = hy; waistTop = o.hints && Number.isFinite(o.hints.waistY) ? o.hints.waistY * k : crotchY - Hf(0.2);
        const hipDesired = waistTop + 0.4 * (hemY - waistTop); crotchY = hipDesired + Hf(0.04); conf.hip = 0.75; warnings.push('Rok mengembang terdeteksi: pinggul diletakkan di atas hem rok, rok mengikuti tulang pinggul.');
      }
    }
  }
  const legAt = (y) => { const ys = Object.keys(legCenters).map(Number); if (!ys.length) return null; let best = ys[0]; for (const q of ys) if (Math.abs(q - y) < Math.abs(best - y)) best = q; return legCenters[best]; };
  // ----- pinggul / lutut / pergelangan kaki -----
  const lm = { axisX, head, neck: pt(axisX, neckY), shoulder: {}, elbow: {}, wrist: {}, handTip: {}, hip: {}, knee: {}, ankle: {}, toe: {} };
  const hipY = crotchY - Hf(0.04), ankleY = bottom - Hf(0.035), kneeY = hipY + (ankleY - hipY) * 0.5; const dflt = defaultLandmarks({ x: B.x, y: T, w: B.w, h: H }, axisX);
  for (const [side, sg] of [['L', 1], ['R', -1]]) {
    const ix = side === 'L' ? 1 : 0;
    const lc = (y, fb) => { const c = legAt(y); return c ? c[ix] : fb; };
    lm.hip[side] = pt(skirt ? dflt.hip[side].x : lc(crotchY + Hf(0.05), axisX + sg * Hf(0.05)), hipY);
    lm.knee[side] = pt(skirt ? dflt.knee[side].x : lc(kneeY, axisX + sg * Hf(0.055)), kneeY);
    lm.ankle[side] = pt(skirt ? dflt.ankle[side].x : lc(ankleY, axisX + sg * Hf(0.06)), ankleY);
    // ujung kaki: titik paling jauh ke samping pada 6% terbawah, di sisi tersebut
    let tx = lm.ankle[side].x; for (let y = Math.round(bottom - Hf(0.05)); y <= bottom; y++) for (const q of runs[y] || []) { const cx0 = (q[0] + q[1]) / 2; if ((cx0 - axisX) * sg > 0 && Math.abs(cx0 - lm.ankle[side].x) < Hf(0.12)) tx = sg > 0 ? Math.max(tx, q[1]) : Math.min(tx, q[0]); }
    lm.toe[side] = pt(tx, bottom - Hf(0.01));
  }
  conf.knee = skirt ? 0.3 : 0.75; conf.ankle = skirt ? 0.3 : 0.8;
  // ----- badan: trapesium torso -----
  const yMid = Math.round((shY + crotchY) / 2); let nMidRuns = 0; for (let y = yMid - 2; y <= yMid + 2; y++) nMidRuns = Math.max(nMidRuns, (runs[y] || []).length);
  const cMid = centralRun(yMid, axisX); const midHalf = cMid ? (cMid[1] - cMid[0] + 1) / 2 : Hf(0.1);
  const detached = nMidRuns >= 3; let Tw, Ts;
  if (detached) { Tw = midHalf; Ts = Math.max(Tw * 1.25, Hf(0.1)); } else { Tw = Math.max(midHalf * 0.68, Hf(0.06)); Ts = Math.max(Tw * 1.25, Hf(0.1)); }
  const Th = Math.max(Tw * 1.1, Hf(0.07));
  // lebar torso terukur: baris dengan >=3 gumpalan => gumpalan tengah = torso saja; baris lain diinterpolasi/ekstrapolasi
  const V = []; const cwAt = (y) => cw[y - T] || 0; let dropY = null; { const dy = Math.max(2, Math.round(Hf(0.03))); for (let y = Math.round(shY); y < Math.round(crotchY) - dy; y++) if (cwAt(y + dy) < 0.65 * cwAt(y) && cwAt(y) > Hf(0.2)) { dropY = y + dy; break; } }
  for (let y = Math.round(neckY + Hf(0.03)); y <= Math.round(crotchY); y++) { const r = runs[y] || []; const c = centralRun(y, axisX); if (!c || Math.abs((c[0] + c[1]) / 2 - axisX) > Hf(0.08)) continue; const half = (c[1] - c[0] + 1) / 2; if (half < neckW * 1.3 || half > Hf(0.2)) continue; if (r.length >= 3 || (dropY != null && y >= dropY && r.length === 1)) V.push([y, half]); }
  const prior = (y) => { if (y <= shY) return Ts; if (y <= yMid) return Ts + (Tw - Ts) * ((y - shY) / Math.max(1, yMid - shY)); return Tw + (Th - Tw) * Math.min(1, (y - yMid) / Math.max(1, crotchY - yMid)); };
  let torsoHalf = prior;
  if (V.length >= 5) {
    const y0v = V[0][0], h0 = V[0][1], yl = V[V.length - 1][0], hl = V[V.length - 1][1]; const slope = (hl - h0) / Math.max(1, yl - y0v);
    torsoHalf = (y) => { if (y <= y0v) return Math.min(h0 * 1.35, Math.max(h0 * 0.8, h0 + slope * (y - y0v))); if (y >= yl) return hl; let a = 0; while (a < V.length - 2 && V[a + 1][0] < y) a++; const [ya, ha] = V[a], [yb2, hb] = V[a + 1]; return ha + (hb - ha) * ((y - ya) / Math.max(1, yb2 - ya)); };
    Ts = torsoHalf(shY); conf.torso = 0.8; if (o.debug) console.log("V", V.length, V[0], V[V.length-1], "Ts", Ts, "shY", shY, "h0", h0, "slope", slope);
  } else conf.torso = 0.4;
  // ----- lengan: piksel di luar trapesium torso, bawah bahu, bukan kaki -----
  const legMask = new Uint8Array(w * h); if (!skirt) for (let y = Math.round(crotchY); y <= bottom; y++) for (const q of runs[y] || []) { const c = (q[0] + q[1]) / 2; if (Math.abs(c - axisX) < Hf(0.17) && q[1] - q[0] < Hf(0.2)) for (let x = q[0]; x <= q[1]; x++) legMask[y * w + x] = 1; }
  const armCand = new Uint8Array(w * h);
  for (let y = Math.max(T, Math.round(shY - Hf(0.05))); y <= bottom; y++) { if (y < neckY + Hf(0.01)) continue; const th = torsoHalf(Math.max(y, shY)); for (let x = B.x; x < B.x + B.w; x++) if (body[y * w + x] && !legMask[y * w + x] && Math.abs(x - axisX) > th) armCand[y * w + x] = 1; }
  const acc = components(armCand, w, h); const armComps = { L: null, R: null };
  for (const c of acc.comps) { if (c.area < totalArea * 0.004) continue; const cxm = c.x + c.w / 2; const side = cxm > axisX ? 'L' : 'R'; if (!armComps[side]) armComps[side] = c; }
  const armPts = (c) => { const p = []; for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (acc.labels[y * w + x] === c.id) p.push([x, y]); return p; };
  const armTotal = Hf(0.34); let armsOK = 0;
  for (const [side, sg] of [['L', 1], ['R', -1]]) {
    const S = pt(axisX + sg * Ts * 0.92, shY); lm.shoulder[side] = S;
    const c = armComps[side];
    if (c) {
      const pts = armPts(c); let tip = pts[0], bd = -1; for (const p of pts) { const d = Math.hypot(p[0] - S.x, p[1] - S.y); if (d > bd) { bd = d; tip = p; } }
      const L = bd; const d = [(tip[0] - S.x) / (L || 1), (tip[1] - S.y) / (L || 1)]; const step = Math.max(2, Hf(0.015)), n = Math.max(2, Math.ceil(L / step)); const poly = [[S.x, S.y]];
      for (let i = 0; i < n; i++) { const t0 = i * step, t1 = t0 + step; let sx = 0, sy = 0, cnt = 0; for (const p of pts) { const pr = (p[0] - S.x) * d[0] + (p[1] - S.y) * d[1]; if (pr >= t0 && pr < t1) { sx += p[0]; sy += p[1]; cnt++; } } if (cnt) poly.push([sx / cnt, sy / cnt]); }
      poly.push([tip[0], tip[1]]);
      const cum = [0]; for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1])); const tot = cum[cum.length - 1] || 1;
      const at = (f) => { const t = f * tot; for (let i = 1; i < cum.length; i++) if (cum[i] >= t) { const u = (t - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]); return pt(poly[i - 1][0] + (poly[i][0] - poly[i - 1][0]) * u, poly[i - 1][1] + (poly[i][1] - poly[i - 1][1]) * u); } return pt(tip[0], tip[1]); };
      lm.elbow[side] = at(0.44); lm.wrist[side] = at(0.84); lm.handTip[side] = pt(tip[0], tip[1]); armsOK++;
    } else { // lengan menempel badan: perkirakan lurus ke bawah di sisi torso
      const x = axisX + sg * (Ts + Hf(0.02)); lm.elbow[side] = pt(x, shY + Hf(0.17)); lm.wrist[side] = pt(x + sg * Hf(0.01), shY + Hf(0.31)); lm.handTip[side] = pt(x + sg * Hf(0.012), shY + Hf(0.37));
    }
  }
  conf.arm = armsOK === 2 ? 0.8 : armsOK === 1 ? 0.45 : 0.25;
  if (armsOK < 2) warnings.push('Lengan menempel ke badan sehingga sulit dipisahkan dari siluet. Siku/pergelangan diperkirakan — periksa & geser, atau pakai segmentasi AI/manual.');
  lm.pelvis = pt(axisX, hipY); lm.chestTop = pt(axisX, shY - Hf(0.01)); lm.chest = pt(axisX, shY + (hipY - shY) * 0.28); lm.spine = pt(axisX, shY + (hipY - shY) * 0.62); lm.bottom = bottom;
  lm.torso = { shY, crotchY, Ts, Tw, Th, hemY, waistY: waistTop, skirtHalf }; lm.torsoSamples = []; for (let y = Math.round(neckY); y <= Math.round(crotchY); y += 2) lm.torsoSamples.push([y, torsoHalf(Math.max(y, shY))]);
  // ----- pose -----
  const wSh = Math.max(...tw.slice(Math.round(shY - T), Math.round(shY - T + Hf(0.12))));
  const armDy = Math.abs(lm.wrist.L.y - lm.shoulder.L.y) / H; const pose = !armsOK ? 'unknown' : armDy < 0.1 ? 't-pose' : armDy < 0.3 ? 'a-pose' : 'lengan-turun';
  // ----- bagian wajah & pakaian (warna) -----
  const face = detectFace(wk, body, head, lm, neckW, Hf); const clothing = detectClothing(wk, body, lm, face, neckY, Hf);
  // ----- skala kembali ke piksel gambar asli -----
  const sc = 1 / k; const up = (p) => ({ x: p.x * sc, y: p.y * sc });
  const out = { neckW: neckW * sc, axisX: axisX * sc, head: { x: head.x * sc, y: head.y * sc, rx: head.rx * sc, ry: head.ry * sc, top: head.top * sc, bottom: head.bottom * sc }, neck: up(lm.neck), pelvis: up(lm.pelvis), chest: up(lm.chest), spine: up(lm.spine), chestTop: up(lm.chestTop), bottom: lm.bottom * sc, shoulder: {}, elbow: {}, wrist: {}, handTip: {}, hip: {}, knee: {}, ankle: {}, toe: {}, torso: { shY: shY * sc, crotchY: crotchY * sc, Ts: Ts * sc, Tw: Tw * sc, Th: Th * sc, hemY: hemY == null ? null : hemY * sc, waistY: waistTop == null ? null : waistTop * sc, skirtHalf: skirtHalf == null ? null : skirtHalf * sc }, torsoSamples: lm.torsoSamples.map(([y, hh]) => [y * sc, hh * sc]) };
  for (const s of ['L', 'R']) for (const g of ['shoulder', 'elbow', 'wrist', 'handTip', 'hip', 'knee', 'ankle', 'toe']) out[g][s] = up(lm[g][s]);
  const bboxSrc = { x: B.x * sc, y: B.y * sc, w: B.w * sc, h: B.h * sc };
  return { lm: out, conf, warnings, pose, skirt, scale: k, bbox: bboxSrc, extras: extras.map((e) => ({ x: e.x * sc, y: e.y * sc, w: e.w * sc, h: e.h * sc, area: e.area })), face: faceToSource(face, sc), clothing, work: { w, h, body, labels: cc.labels, mainId } };
}
const faceToSource = (f, sc) => ({ skin: f.skin, hairArea: f.hairArea, eyes: f.eyes && Object.fromEntries(Object.entries(f.eyes).map(([s, e]) => [s, { x: e.x * sc, y: e.y * sc, r: e.r * sc }])), mouth: f.mouth && { x: f.mouth.x * sc, y: f.mouth.y * sc }, masks: f.masks, found: f.found });

/** warna kulit dari leher/wajah; rambut = piksel non-kulit di kepala yang menyambung ke tepi atas; mata = gumpalan gelap simetris */
export function detectFace(wk, body, head, lm, neckW, Hf) {
  const { w, h, data } = wk; const res = { skin: null, masks: null, eyes: null, mouth: null, found: false, hairArea: 0 };
  const y0 = Math.round(head.top), y1 = Math.round(head.bottom); if (y1 - y0 < 8) return res;
  const hx0 = Math.max(0, Math.round(head.x - head.rx * 1.25)), hx1 = Math.min(w - 1, Math.round(head.x + head.rx * 1.25));
  const labOf = (i) => rgb2lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  // sampel kulit: bagian tengah leher; cadangan: tengah wajah
  const samp = []; const ny0 = Math.round(head.bottom - Hf(0.004)), ny1 = Math.round(head.bottom + Hf(0.025));
  for (let y = ny0; y <= ny1; y++) for (let x = Math.round(head.x - neckW * 0.3); x <= Math.round(head.x + neckW * 0.3); x++) if (body[y * w + x]) samp.push(labOf(y * w + x));
  if (samp.length < 8) for (let y = Math.round(head.y); y <= Math.round(head.y + head.ry * 0.5); y++) for (let x = Math.round(head.x - head.rx * 0.5); x <= Math.round(head.x + head.rx * 0.5); x++) if (body[y * w + x]) samp.push(labOf(y * w + x));
  if (!samp.length) return res; const m = [0, 1, 2].map((c) => median(samp.map((s) => s[c]))); res.skin = m;
  const skinLike = new Uint8Array(w * h), nonSkin = new Uint8Array(w * h); const tol = 26;
  for (let y = y0; y <= y1; y++) for (let x = hx0; x <= hx1; x++) { const i = y * w + x; if (!body[i]) continue; if (labDist(labOf(i), m) < tol) skinLike[i] = 1; else nonSkin[i] = 1; }
  // rambut = komponen non-kulit yang menyentuh baris teratas kepala (atau terbesar)
  const cc = components(nonSkin, w, h); const hairIds = new Set();
  for (const c of cc.comps) { if (c.y <= y0 + Math.max(2, (y1 - y0) * 0.12) && c.area >= (y1 - y0) * 2) hairIds.add(c.id); }
  if (!hairIds.size && cc.comps.length && cc.comps[0].area > (y1 - y0) * 4) hairIds.add(cc.comps[0].id);
  const hair = new Uint8Array(w * h); let hairArea = 0; for (let i = 0; i < hair.length; i++) if (hairIds.has(cc.labels[i])) { hair[i] = 1; hairArea++; }
  // mata: komponen non-kulit non-rambut di pita vertikal wajah, berpasangan simetris
  const headArea = Math.PI * head.rx * head.ry; const cand = [];
  for (const c of cc.comps) { if (hairIds.has(c.id)) continue; const cy = c.y + c.h / 2, cx = c.x + c.w / 2; if (c.area < headArea * 0.004 || c.area > headArea * 0.12) continue; if (cy < head.top + (y1 - y0) * 0.25 || cy > head.top + (y1 - y0) * 0.85) continue; cand.push({ cx, cy, area: c.area, id: c.id, r: Math.sqrt(c.area / Math.PI), c }); }
  let eyes = null, mouth = null, best = Infinity;
  for (const a of cand) for (const b of cand) { if (a.cx <= head.x || b.cx >= head.x || a === b) continue; const sc = Math.abs(a.cy - b.cy) / head.ry + Math.abs((a.cx - head.x) + (b.cx - head.x)) / head.rx + Math.abs(a.area - b.area) / Math.max(a.area, b.area); if (sc < best && sc < 0.9) { best = sc; eyes = { L: a, R: b }; } }
  if (eyes) { const ey = (eyes.L.cy + eyes.R.cy) / 2; const mc = cand.filter((c) => c !== eyes.L && c !== eyes.R && c.cy > ey + head.ry * 0.12 && Math.abs(c.cx - head.x) < head.rx * 0.5).sort((p, q) => q.area - p.area)[0]; if (mc) mouth = { x: mc.cx, y: mc.cy, area: mc.area, id: mc.id }; }
  const eyeMask = new Uint8Array(w * h), mouthMask = new Uint8Array(w * h);
  if (eyes) for (let i = 0; i < eyeMask.length; i++) { const l = cc.labels[i]; if (l === eyes.L.id || l === eyes.R.id) eyeMask[i] = 1; if (mouth && l === mouth.id) mouthMask[i] = 1; }
  res.masks = { hair, eyes: eyeMask, mouth: mouthMask, skinLike }; res.hairArea = hairArea; res.found = !!eyes || hairArea > 0;
  res.eyes = eyes && { L: { x: eyes.L.cx, y: eyes.L.cy, r: eyes.L.r }, R: { x: eyes.R.cx, y: eyes.R.cy, r: eyes.R.r } }; res.mouth = mouth; res.eyeIds = eyes ? [eyes.L.id, eyes.R.id] : []; res.mouthId = mouth?.id ?? null; res.labels = cc.labels;
  return res;
}
/** pakaian = piksel tubuh (di bawah leher) yang bukan warna kulit & bukan rambut; kembalikan palet dominan */
export function detectClothing(wk, body, lm, face, neckY, Hf) {
  const { w, h } = wk; const mask = new Uint8Array(w * h); const skin = face.skin; let n = 0;
  for (let y = Math.round(neckY); y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!body[i]) continue; const l = rgb2lab(wk.data[i * 4], wk.data[i * 4 + 1], wk.data[i * 4 + 2]); if (!skin || labDist(l, skin) > 30) { mask[i] = 1; n++; } }
  if (n < 30) return { palette: [], frac: 0 };
  const km = kmeansColors(wk, mask, 4, 6, 3000); const cnt = km.centers.map(() => 0); for (let i = 0; i < km.assign.length; i++) if (km.assign[i] >= 0) cnt[km.assign[i]]++;
  const lab2rgb = (L) => { const fy = (L[0] + 16) / 116, fx = fy + L[1] / 500, fz = fy - L[2] / 200; const f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787); const X = f(fx) * 0.95047, Y = f(fy), Z = f(fz) * 1.08883; const lin = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z]; return lin.map((v) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)))); };
  return { palette: km.centers.map((c, i) => ({ rgb: lab2rgb(c), frac: cnt[i] / n })).filter((p) => p.frac > 0.03).sort((a, b) => b.frac - a.frac), frac: n / maskArea(body), mask };
}
