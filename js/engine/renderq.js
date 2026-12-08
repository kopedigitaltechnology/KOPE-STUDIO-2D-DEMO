/**
 * KOPE STUDIO - renderq.js : profil mutu render (Medium / HD / Smooth / HDR), preset resolusi sampai 4K,
 * rencana render per perangkat (memori → turun mutu secara jujur), jitter sub-piksel (Halton), akumulator float
 * dan "resolve" (sharpen halus + tone-map filmic + dither). MURNI (tanpa DOM) sehingga dapat diuji di Node.
 *
 * Catatan jujur: "HDR" di sini = akumulasi presisi float + kurva filmic (S) + dither (tanpa banding). Ini BUKAN keluaran
 * HDR10/PQ dan bukan gamut lebar; gambar/video yang dihasilkan tetap SDR 8-bit.
 */
import { clamp } from '../core/util.js';

export const MAX_LONG = 4096;      // sisi terpanjang maksimum (4K DCI)
export const LONG_4K = 3840;       // 4K UHD

/** profil mutu. passes = jumlah lintasan jitter (AA spasial + waktu bila shutter>0). refine = BATAS tingkat subdivisi mesh (dipilih adaptif
 *  sampai sisi segitiga ≤ `edge` piksel layar). wsmooth = iterasi haluskan bobot. */
export const QUALITY = {
  medium: { id: 'medium', label: 'Medium', note: 'Cepat. Cocok untuk draft dan perangkat sederhana.', passes: 1, shutter: 0, refine: 0, edge: 14, wsmooth: 0, sharpen: 0, dither: false, tone: 'none', float: false, mipBias: 0 },
  hd: { id: 'hd', label: 'HD', note: 'Tepi halus 4× dan mesh dihaluskan (tidak poligonal).', passes: 4, shutter: 0, refine: 2, edge: 14, wsmooth: 2, sharpen: 0.12, dither: true, tone: 'none', float: true, mipBias: 0 },
  smooth: { id: 'smooth', label: 'Smooth', note: 'Tepi 8× + gerak sangat halus (motion blur sub-frame) + mesh sangat halus.', passes: 8, shutter: 0.4, refine: 3, edge: 10, wsmooth: 3, sharpen: 0.1, dither: true, tone: 'none', float: true, mipBias: -0.15 },
  hdr: { id: 'hdr', label: 'HDR', note: 'Presisi float, kurva filmic (S) dan tanpa banding. Keluaran tetap SDR 8-bit.', passes: 8, shutter: 0.25, refine: 3, edge: 10, wsmooth: 3, sharpen: 0.2, dither: true, tone: 'filmic', float: true, mipBias: -0.15 },
};
export const QUALITY_ORDER = ['medium', 'hd', 'smooth', 'hdr'];

/** preset resolusi berdasarkan sisi terpanjang (aspek projek dipertahankan) */
export const RES_PRESETS = [
  { id: 'project', label: 'Ukuran projek', long: 0 },
  { id: '480', label: '480p', long: 854 },
  { id: '720', label: 'HD 720p', long: 1280 },
  { id: '1080', label: 'Full HD 1080p', long: 1920 },
  { id: '1440', label: 'QHD 1440p', long: 2560 },
  { id: '2160', label: '4K UHD', long: LONG_4K },
  { id: '4096', label: '4K DCI', long: MAX_LONG },
];
const RES_LONGS = RES_PRESETS.filter((r) => r.long).map((r) => r.long).sort((a, b) => b - a);

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** ukuran keluaran dari ukuran projek (pw×ph) dan sisi terpanjang yang diminta (0 = ukuran projek) */
export function fitResolution(pw, ph, long = 0) {
  pw = Math.max(1, pw | 0); ph = Math.max(1, ph | 0);
  if (!long) return { w: pw, h: ph, scale: 1 };
  const L = clamp(Math.round(long), 16, MAX_LONG), k = L / Math.max(pw, ph);
  return { w: Math.max(1, Math.round(pw * k)), h: Math.max(1, Math.round(ph * k)), scale: k };
}
export function fitResolutionEven(pw, ph, long = 0) { const r = fitResolution(pw, ph, long); return { ...r, w: even(r.w), h: even(r.h) }; }

/** nilai-nilai Pengaturan Render projek (disimpan di project.settings.render) → lengkap + tervalidasi */
export const RENDER_DEFAULTS = Object.freeze({ quality: 'hd', engine: 'auto', res: 'project', passes: 0, shutter: -1, sharpen: -1, refine: -1 });
export function normalizeRender(s) {
  const o = { ...RENDER_DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
  if (!QUALITY[o.quality]) o.quality = RENDER_DEFAULTS.quality;
  if (!['auto', 'canvas', 'soft'].includes(o.engine)) o.engine = 'auto';
  if (!RES_PRESETS.some((r) => r.id === o.res)) o.res = 'project';
  o.passes = Number.isFinite(+o.passes) ? clamp(Math.round(+o.passes), 0, 32) : 0;           // 0 = ikut profil
  o.shutter = Number.isFinite(+o.shutter) ? clamp(+o.shutter, -1, 1) : -1;                    // -1 = ikut profil
  o.sharpen = Number.isFinite(+o.sharpen) ? clamp(+o.sharpen, -1, 1) : -1;
  o.refine = Number.isFinite(+o.refine) ? clamp(Math.round(+o.refine), -1, 3) : -1;
  return o;
}
/** profil efektif = profil mutu + override pengguna */
export function effectiveProfile(settings) {
  const s = normalizeRender(settings), p = { ...QUALITY[s.quality] };
  if (s.passes > 0) p.passes = s.passes;
  if (s.shutter >= 0) p.shutter = s.shutter;
  if (s.sharpen >= 0) p.sharpen = s.sharpen;
  if (s.refine >= 0) p.refine = s.refine;
  p.engine = s.engine; p.res = s.res;
  return p;
}
export const resLong = (resId) => (RES_PRESETS.find((r) => r.id === resId) || RES_PRESETS[0]).long;

// ---------- rencana render (anggaran memori) ----------
/** perkiraan memori kerja (MB): pool buffer kompositor + kanvas keluaran + akumulator */
export function estimateMB(w, h, accum) {
  const px = w * h, pool = 8 * px * 4, out = px * 4, acc = accum === 'float' ? px * 16 : accum === 'canvas' ? px * 4 : 0;
  return Math.round((pool + out + acc) / 1048576);
}
/** anggaran memori (MB) dari memori perangkat (GB, navigator.deviceMemory; tak diketahui → 4) */
export const budgetMB = (deviceMemoryGB) => Math.round(clamp(Number(deviceMemoryGB) || 4, 0.5, 16) * 1024 * 0.28);

/**
 * Susun rencana render. Bila anggaran memori tak cukup, mutu diturunkan bertahap dan alasannya DILAPORKAN
 * (tidak diam-diam): float→kanvas→tanpa akumulasi→resolusi turun.
 * @returns {{w,h,passes,accum:'float'|'canvas'|'none',estMB,budget,degraded:string[],profile}}
 */
export function planRender({ pw, ph, settings, deviceMemoryGB, long, even: ev = false } = {}) {
  const profile = effectiveProfile(settings), degraded = [], budget = budgetMB(deviceMemoryGB);
  let L = long != null ? long : resLong(profile.res);
  const fit = (Lg) => (ev ? fitResolutionEven(pw, ph, Lg) : fitResolution(pw, ph, Lg));
  let r = fit(L), passes = Math.max(1, profile.passes);
  let accum = passes <= 1 ? 'none' : (profile.float ? 'float' : 'canvas');
  const cur = () => estimateMB(r.w, r.h, accum);
  if (accum === 'float' && cur() > budget) { accum = 'canvas'; degraded.push('Akumulasi float diganti kanvas 8-bit (memori perangkat terbatas).'); }
  if (accum === 'canvas' && cur() > budget) { accum = 'none'; passes = 1; degraded.push('Anti-alias multi-lintasan dimatikan (memori perangkat terbatas).'); }
  if (cur() > budget) {
    const start = L || Math.max(pw, ph), steps = RES_LONGS.filter((x) => x < start);
    for (const Ls of steps) { r = fit(Ls); if (cur() <= budget) { degraded.push(`Resolusi diturunkan ke sisi terpanjang ${Ls}px (memori perangkat terbatas).`); break; } }
    if (cur() > budget && steps.length) { r = fit(steps[steps.length - 1]); degraded.push(`Resolusi diturunkan ke ${r.w}×${r.h} (batas terendah).`); }
  }
  return { w: r.w, h: r.h, scale: r.scale, passes, accum, estMB: cur(), budget, degraded, profile };
}

// ---------- urutan jitter ----------
export function halton(i, base) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }
/** offset sub-piksel [dx,dy] ∈ (-0.5,0.5) per lintasan; n=1 → [0,0] (identik dengan render biasa) */
export function jitterOffsets(n) { const o = []; for (let i = 0; i < n; i++) o.push(n <= 1 ? [0, 0] : [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]); return o; }
/** offset waktu (satuan frame) per lintasan, tersebar pada jendela shutter; tanpa korelasi dengan jitter spasial */
export function timeOffsets(n, shutter) { const o = []; for (let i = 0; i < n; i++) o.push(n <= 1 || !(shutter > 0) ? 0 : (halton(i + 1, 5) - 0.5) * shutter); return o; }

// ---------- tone mapping ----------
const FILMIC_C = 0.22, TAU = Math.PI * 2;
/**
 * 'filmic' = kurva-S ternormalisasi untuk nilai tampilan (sudah ter-gamma): 0→0, 0.5→0.5, 1→1, bayangan lebih dalam dan
 * sorot lebih cerah, monoton (c<1). 'soft' = hanya meredam sorot. 'none' = identitas.
 */
export function toneMap(x, mode) {
  if (mode === 'filmic') { x = clamp(x, 0, 1); return clamp(x - (FILMIC_C * Math.sin(TAU * x)) / TAU, 0, 1); }
  if (mode === 'soft') { x = Math.max(0, x); return x < 0.8 ? x : 0.8 + 0.2 * Math.tanh((x - 0.8) / 0.2); }
  return x;
}
/** derau terarah (interleaved gradient noise) ∈ [-0.5,0.5) */
export const ign = (x, y, seed = 0) => { const v = 52.9829189 * (((0.06711056 * (x + seed * 5.588238) + 0.00583715 * y) % 1 + 1) % 1); return (v % 1) - 0.5; };

// ---------- akumulator & resolve ----------
/** akumulator rata-rata ber-alfa-premultiplied (Float32). add() menerima RGBA 8-bit tidak-premultiplied (getImageData). */
export class Accum {
  constructor(w, h) { this.w = w; this.h = h; this.n = 0; this.buf = new Float32Array(w * h * 4); }
  add(d) {
    const b = this.buf, len = this.w * this.h * 4;
    for (let i = 0; i < len; i += 4) {
      const a = d[i + 3]; if (!a) continue; const k = a / 255 / 255;
      b[i] += d[i] * k; b[i + 1] += d[i + 1] * k; b[i + 2] += d[i + 2] * k; b[i + 3] += a / 255;
    }
    this.n++;
  }
  /**
   * Hasilkan RGBA 8-bit tidak-premultiplied: sharpen (unsharp 5-tap pada ruang premultiplied → tanpa halo warna),
   * un-premultiply, tone-map, dither, kuantisasi.
   */
  resolve(out, { sharpen = 0, tone = 'none', dither = false, seed = 0 } = {}) {
    const { w, h, buf: b } = this, inv = 1 / Math.max(1, this.n), sh = clamp(sharpen, 0, 1) * 0.6;
    const at = (x, y, c) => b[((y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)) * 4 + c] * inv;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; let r = b[o] * inv, g = b[o + 1] * inv, bl = b[o + 2] * inv, a = b[o + 3] * inv;
      if (sh > 0) {
        const lap = (c, v) => v * 4 - at(x - 1, y, c) - at(x + 1, y, c) - at(x, y - 1, c) - at(x, y + 1, c);
        r += sh * lap(0, r); g += sh * lap(1, g); bl += sh * lap(2, bl); a += sh * lap(3, a);
        a = a < 0 ? 0 : a > 1 ? 1 : a; r = r < 0 ? 0 : r > a ? a : r; g = g < 0 ? 0 : g > a ? a : g; bl = bl < 0 ? 0 : bl > a ? a : bl;
      }
      if (a <= 1e-6) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
      r /= a; g /= a; bl /= a;
      if (tone !== 'none') { r = toneMap(r, tone); g = toneMap(g, tone); bl = toneMap(bl, tone); }
      const n = dither ? ign(x, y, seed) : 0;
      out[o] = clamp(Math.round(r * 255 + n), 0, 255); out[o + 1] = clamp(Math.round(g * 255 + n), 0, 255); out[o + 2] = clamp(Math.round(bl * 255 + n), 0, 255);
      out[o + 3] = clamp(Math.round(a * 255 + (dither ? ign(x + 17, y + 31, seed) * 0.5 : 0)), 0, 255);
    }
    return out;
  }
}
