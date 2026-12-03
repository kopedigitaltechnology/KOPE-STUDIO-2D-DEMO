/**
 * KOPE STUDIO - autorig/inpaint.js : pengisian area tersembunyi TANPA AI (push-pull / piramida warna).
 * Menyebarkan warna dari piksel yang diketahui ke area `hole` secara halus. Cocok untuk warna datar/gradasi halus (anime/kartun);
 * TIDAK merekonstruksi detail/tekstur yang hilang — untuk itu gunakan model AI inpainting opsional atau lukis manual.
 */
/**
 * @param src {w,h,data} sumber (hanya piksel known yang dibaca)
 * @param known Uint8Array 1 = piksel valid sebagai sumber warna
 * @param fill Uint8Array 1 = piksel yang akan diisi (ditulis ke out; alpha=255)
 * @returns salinan data RGBA baru dengan piksel fill terisi
 */
export function pushPullFill(src, known, fill) {
  const { w, h } = src; const levels = [];
  let cw = w, ch = h, col = new Float32Array(w * h * 3), wt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) if (known[i]) { col[i * 3] = src.data[i * 4]; col[i * 3 + 1] = src.data[i * 4 + 1]; col[i * 3 + 2] = src.data[i * 4 + 2]; wt[i] = 1; }
  levels.push({ w: cw, h: ch, col, wt });
  while (cw > 1 || ch > 1) { // push: kecilkan dengan rata-rata berbobot
    const nw = Math.max(1, (cw + 1) >> 1), nh = Math.max(1, (ch + 1) >> 1), nc = new Float32Array(nw * nh * 3), nwt = new Float32Array(nw * nh), L = levels[levels.length - 1];
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x, j = (y >> 1) * nw + (x >> 1), q = L.wt[i]; if (!q) continue; nc[j * 3] += L.col[i * 3] * q; nc[j * 3 + 1] += L.col[i * 3 + 1] * q; nc[j * 3 + 2] += L.col[i * 3 + 2] * q; nwt[j] += q; }
    for (let j = 0; j < nw * nh; j++) if (nwt[j]) { nc[j * 3] /= nwt[j]; nc[j * 3 + 1] /= nwt[j]; nc[j * 3 + 2] /= nwt[j]; nwt[j] = Math.min(1, nwt[j]); }
    levels.push({ w: nw, h: nh, col: nc, wt: nwt }); cw = nw; ch = nh;
  }
  for (let l = levels.length - 2; l >= 0; l--) { // pull: isi lubang dari level lebih kasar (bilinear)
    const F = levels[l], C = levels[l + 1];
    for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
      const i = y * F.w + x; if (F.wt[i] >= 1) continue;
      const fx = Math.min(C.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), fy = Math.min(C.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(C.w - 1, x0 + 1), y1 = Math.min(C.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      let r = 0, g = 0, b = 0, ws = 0; for (const [xx, yy, q] of [[x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty]]) { const j = yy * C.w + xx, k = q * C.wt[j]; if (!k) continue; r += C.col[j * 3] * k; g += C.col[j * 3 + 1] * k; b += C.col[j * 3 + 2] * k; ws += k; }
      if (ws > 0) { const a = F.wt[i]; F.col[i * 3] = (F.col[i * 3] * a + (r / ws) * (1 - a)); F.col[i * 3 + 1] = (F.col[i * 3 + 1] * a + (g / ws) * (1 - a)); F.col[i * 3 + 2] = (F.col[i * 3 + 2] * a + (b / ws) * (1 - a)); F.wt[i] = 1; }
    }
  }
  const out = new Uint8ClampedArray(src.data), L0 = levels[0];
  for (let i = 0; i < w * h; i++) if (fill[i] && !known[i]) { out[i * 4] = L0.col[i * 3]; out[i * 4 + 1] = L0.col[i * 3 + 1]; out[i * 4 + 2] = L0.col[i * 3 + 2]; out[i * 4 + 3] = 255; }
  return { w, h, data: out };
}
