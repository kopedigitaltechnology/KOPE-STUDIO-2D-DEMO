/**
 * KOPE STUDIO - autorig/ai_ops.js : pra/pasca-proses model AI (murni, tanpa DOM, bisa diuji di Node).
 * Mengikuti antarmuka publik model: U²-Net (rembg) dan Segment Anything (SAM/MobileSAM) ONNX. Karena bobot asli tidak dapat diunduh di lingkungan
 * pengembangan, bagian ini diuji dengan model tiruan yang memeriksa KOORDINAT & NORMALISASI (bukan kualitas segmentasi sebenarnya).
 */
import { resizeImg, makeImg, keepComponents, fillHoles, alphaMask } from './imgops.js';

/** komposit ke latar putih dan kembalikan RGB (model U²-Net tidak mengenal alpha) */
function flattenWhite(im) { const o = makeImg(im.w, im.h); for (let i = 0; i < im.w * im.h; i++) { const a = im.data[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) o.data[i * 4 + k] = im.data[i * 4 + k] * a + 255 * (1 - a); o.data[i * 4 + 3] = 255; } return o; }

/** U²-Net: resize ke SxS (tanpa mempertahankan rasio, seperti rembg), bagi dengan nilai maks, normalisasi ImageNet -> Float32 NCHW */
export function prepU2(img, io = { size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] }) {
  const S = io.size; const r = resizeImg(flattenWhite(img), S, S); let mx = 1; for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) if (r.data[i * 4 + k] > mx) mx = r.data[i * 4 + k];
  const t = new Float32Array(3 * S * S); for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) t[k * S * S + i] = (r.data[i * 4 + k] / mx - io.mean[k]) / io.std[k];
  return { data: t, dims: [1, 3, S, S], size: S };
}
/** keluaran U²-Net [1,1,S,S] -> mask 0..255 berukuran asli (min-max normalisasi + bilinear) */
export function postU2(out, S, w, h) {
  let mn = Infinity, mx = -Infinity; const n = S * S; for (let i = 0; i < n; i++) { const v = out[i]; if (v < mn) mn = v; if (v > mx) mx = v; } const den = mx - mn || 1; const m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = (out[i] - mn) / den;
  const res = new Uint8ClampedArray(w * h); const sx = S / w, sy = S / h;
  for (let y = 0; y < h; y++) { const fy = Math.min(S - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(S - 1, y0 + 1), ty = fy - y0; for (let x = 0; x < w; x++) { const fx = Math.min(S - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(S - 1, x0 + 1), tx = fx - x0; res[y * w + x] = 255 * ((m[y0 * S + x0] * (1 - tx) + m[y0 * S + x1] * tx) * (1 - ty) + (m[y1 * S + x0] * (1 - tx) + m[y1 * S + x1] * tx) * ty); } }
  return res;
}
/** terapkan mask ke alpha: biner di tengah ambang -> buang pulau kecil -> isi lubang -> tepi 1 piksel diberi alpha lembut. @returns {img, coverage} */
export function applyMaskToImage(img, mask, { thr = 127, minFrac = 0.004 } = {}) {
  const { w, h } = img; const bin = new Uint8Array(w * h); for (let i = 0; i < bin.length; i++) bin[i] = mask[i] > thr ? 1 : 0;
  let keep = keepComponents(bin, w, h, minFrac); keep = fillHoles(keep, w, h); const out = makeImg(w, h); out.data.set(img.data); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let a = 0;
    if (keep[i]) { a = 255; n++; }
    else { const nb = (x > 0 && keep[i - 1]) || (x < w - 1 && keep[i + 1]) || (y > 0 && keep[i - w]) || (y < h - 1 && keep[i + w]); if (nb && mask[i] > 80) a = Math.round(((mask[i] - 80) / (thr - 80 + 1e-6)) * 200); }
    out.data[i * 4 + 3] = Math.round((a * img.data[i * 4 + 3]) / 255);
  }
  return { img: out, coverage: n / (w * h) };
}

// ---------- SAM ----------
export const SAM_MEAN = [123.675, 116.28, 103.53], SAM_STD = [58.395, 57.12, 57.375];
/** SAM encoder: sisi terpanjang -> 1024, normalisasi piksel 0..255, padding nol ke 1024x1024 (kanan/bawah) */
export function prepSAM(img, S = 1024) {
  const flat = flattenWhite(img); const scale = S / Math.max(img.w, img.h); const nw = Math.round(img.w * scale), nh = Math.round(img.h * scale); const r = resizeImg(flat, nw, nh);
  const t = new Float32Array(3 * S * S); for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const i = (y * nw + x) * 4; for (let k = 0; k < 3; k++) t[k * S * S + y * S + x] = (r.data[i + k] - SAM_MEAN[k]) / SAM_STD[k]; }
  return { data: t, dims: [1, 3, S, S], scale, newW: nw, newH: nh };
}
/** masukan decoder SAM standar: titik (koordinat gambar asli) -> koordinat 1024 + titik pad (label -1) */
export function samDecoderInputs(points, scale, w, h) {
  const n = points.length + 1; const coords = new Float32Array(n * 2), labels = new Float32Array(n);
  points.forEach((p, i) => { coords[2 * i] = p.x * scale; coords[2 * i + 1] = p.y * scale; labels[i] = p.label ?? 1; }); coords[2 * (n - 1)] = 0; coords[2 * (n - 1) + 1] = 0; labels[n - 1] = -1;
  return { point_coords: { data: coords, dims: [1, n, 2] }, point_labels: { data: labels, dims: [1, n] }, mask_input: { data: new Float32Array(256 * 256), dims: [1, 1, 256, 256] }, has_mask_input: { data: new Float32Array([0]), dims: [1] }, orig_im_size: { data: new Float32Array([h, w]), dims: [2] } };
}
/** logit masker (>0 = objek) -> Uint8Array 0/1 ukuran w*h. Mendukung keluaran [1,K,h,w]: pilih masker K dengan skor IoU tertinggi bila ada */
export function samMaskToBinary(masks, dims, w, h, scores = null) {
  const K = dims.length === 4 ? dims[1] : 1, mh = dims[dims.length - 2], mw = dims[dims.length - 1]; let best = 0; if (scores && K > 1) { let bs = -1e9; for (let k = 0; k < K; k++) if (scores[k] > bs) { bs = scores[k]; best = k; } }
  const out = new Uint8Array(w * h), off = best * mh * mw; for (let y = 0; y < h; y++) { const sy = Math.min(mh - 1, Math.floor(((y + 0.5) * mh) / h)); for (let x = 0; x < w; x++) { const sx = Math.min(mw - 1, Math.floor(((x + 0.5) * mw) / w)); out[y * w + x] = masks[off + sy * mw + sx] > 0 ? 1 : 0; } }
  return out;
}

// ---------- inpainting (MI-GAN, eksperimental) ----------
/** pipeline ONNX MI-GAN: image uint8 [1,3,H,W] (0..255) + mask uint8 [1,1,H,W] (255 = area diisi); dipotong ke 512 */
export function prepInpaint(sub, M, Z, S = 512) {
  const w = sub.w, h = sub.h; const r = resizeImg(flattenWhite(sub), S, S); const img = new Uint8Array(3 * S * S), mk = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i++) { for (let k = 0; k < 3; k++) img[k * S * S + i] = r.data[i * 4 + k]; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const sx = Math.min(w - 1, Math.floor((x + 0.5) * w / S)), sy = Math.min(h - 1, Math.floor((y + 0.5) * h / S)); const j = sy * w + sx; mk[y * S + x] = Z[j] || !M[j] ? 255 : 0; }
  return { image: { data: img, dims: [1, 3, S, S], type: 'uint8' }, mask: { data: mk, dims: [1, 1, S, S], type: 'uint8' }, S };
}
export function postInpaint(out, S, sub, Z) {
  const res = { w: sub.w, h: sub.h, data: new Uint8ClampedArray(sub.data) }; const w = sub.w, h = sub.h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!Z[y * w + x]) continue; const sx = Math.min(S - 1, Math.floor((x + 0.5) * S / w)), sy = Math.min(S - 1, Math.floor((y + 0.5) * S / h)); for (let k = 0; k < 3; k++) res.data[(y * w + x) * 4 + k] = out[k * S * S + sy * S + sx]; res.data[(y * w + x) * 4 + 3] = 255; }
  return res;
}
export { alphaMask };
