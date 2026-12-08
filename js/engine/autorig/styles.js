/**
 * KOPE STUDIO - autorig/styles.js : profil GAYA SENI untuk Auto Rigging (data + heuristik murni, tanpa AI/ML, tanpa DOM).
 * Lima gaya: HD 2D Art, Hand-Drawn HD 2D, Vector Graphics, HD-2D (hibrida modern), High-Res Digital Painting / Live2D.
 * Tiap profil mengatur: kerapatan mesh dasar, iterasi haluskan bobot, template rig (IK / rambut / wajah), preset render
 * (mutu + mesin; hasil render dihaluskan lagi oleh meshrefine.js sehingga tidak poligonal) dan "look" (efek adjustment layer).
 *
 * JUJUR soal "latih": ini BUKAN pelatihan model. Ambang deteksi gaya (styleMetrics → detectStyle) dikalibrasi dengan karakter
 * SINTETIS buatan sendiri (tests/synth_char.mjs) dan diukur akurasinya di tests/t_styles.mjs. Hasil deteksi hanyalah SARAN
 * (disertai tingkat keyakinan); pengguna selalu dapat memilih gaya sendiri.
 */

/** @typedef {{type:string, params:Object}} FxSpec */
export const STYLE_IDS = ['hd2dart', 'handdrawn', 'vector', 'hybrid', 'painting'];
export const STYLES = {
  hd2dart: {
    id: 'hd2dart', label: 'HD 2D Art (High-Definition 2D)', short: 'HD 2D', density: 0.03, smooth: 3,
    rig: { ik: true, hair: 0, face: true }, render: { quality: 'hd', engine: 'auto' },
    look: [{ type: 'sharpen', params: { amount: 0.35 } }],
    note: 'Seni 2D resolusi tinggi dengan tepi bersih. Mesh sedang, tepi halus 4×.',
  },
  handdrawn: {
    id: 'handdrawn', label: 'Hand-Drawn HD 2D (gambar tangan)', short: 'Gambar tangan', density: 0.035, smooth: 3,
    rig: { ik: true, hair: 2, face: true }, render: { quality: 'hd', engine: 'auto' },
    look: [{ type: 'grain', params: { amount: 0.08, size: 1, speed: 0, seed: 7 } }, { type: 'colorCorrection', params: { contrast: 0.05, saturation: 0.03 } }],
    note: 'Garis tinta dan tekstur kertas dipertahankan; rambut berbone ringan untuk goyangan.',
  },
  vector: {
    id: 'vector', label: 'Vector Graphics (grafik vektor)', short: 'Vektor', density: 0.045, smooth: 2,
    rig: { ik: true, hair: 0, face: true }, render: { quality: 'hd', engine: 'auto' },
    look: [],
    note: 'Bidang warna rata dengan tepi tajam. Mesh lebih jarang (cukup), bobot lebih tegas.',
  },
  hybrid: {
    id: 'hybrid', label: 'HD-2D (gaya hibrida modern)', short: 'HD-2D hibrida', density: 0.03, smooth: 3,
    rig: { ik: true, hair: 2, face: true }, render: { quality: 'hdr', engine: 'auto' },
    look: [
      { type: 'tiltShift', params: { focus: 0.55, band: 0.26, blur: 6, angle: 0 } },
      { type: 'glow', params: { radius: 16, intensity: 0.3, passes: 1, color: '#ffffff' } },
      { type: 'colorCorrection', params: { contrast: 0.08, saturation: 0.14 } },
      { type: 'vignette', params: { amount: 0.35, size: 0.7, color: '#000000' } },
    ],
    note: 'Sprite 2D dengan pencahayaan ala 3D: tilt-shift, bloom lembut, vignette, warna lebih kaya. Render HDR (filmic).',
  },
  painting: {
    id: 'painting', label: 'High-Res Digital Painting / Live2D', short: 'Painting / Live2D', density: 0.022, smooth: 5,
    rig: { ik: false, hair: 3, face: true }, render: { quality: 'smooth', engine: 'auto' },
    look: [{ type: 'sharpen', params: { amount: 0.25 } }],
    note: 'Lukisan digital: mesh rapat dan bobot sangat halus untuk lengkung mulus. Template setengah badan ala Live2D (tanpa IK, rambut 3 bone, wajah).',
  },
};
export const styleOf = (id) => STYLES[id] || null;
/** opsi sesi Auto Rig dari gaya: { density, smooth, ik, hair, face } */
export function sessionOptsFor(id) { const s = STYLES[id]; return s ? { density: s.density, smooth: s.smooth, ik: s.rig.ik, hair: s.rig.hair, face: s.rig.face } : null; }
/** preset render (project.settings.render) untuk gaya */
export function renderPresetFor(id) { const s = STYLES[id]; return s ? { quality: s.render.quality, engine: s.render.engine, res: 'project' } : null; }

// ---------- metrik gambar ----------
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/**
 * Ukur ciri gaya pada gambar RGBA {w,h,data} (piksel opak saja). Semua nilai 0..1 kecuali noise (level warna).
 *  flat    : porsi piksel yang sama persis dengan keempat tetangganya (bidang warna rata)
 *  smooth  : porsi piksel dengan gradasi halus (selisih tetangga 1..14) — bayangan lembut / lukisan
 *  noise   : rata-rata simpangan piksel terhadap rata-rata 3×3 pada area hampir rata (tekstur kertas/kuas)
 *  ink     : porsi piksel gelap & tak jenuh dekat tepi/garis (tinta kontur)
 *  edgeBand: lebar rata-rata pita anti-alias tepi siluet (piksel kerja) — tepi tajam ≈ 1, lukisan lembut > 2
 *  dom16   : porsi piksel milik 16 warna (4 bit/kanal) terbanyak
 */
export function styleMetrics(img, budget = 1.2e6) {
  // Resolusi ASLI dipertahankan (mengecilkan gambar menghapus tekstur/bidang rata → ambang jadi bergantung ukuran).
  // Gambar besar: ubin 96px diambil berselang agar total piksel ≤ budget.
  const { w, h, data: d } = img, T = 96, stride = Math.max(1, Math.ceil((w * h) / budget)), tw = Math.ceil(w / T);
  const op = (i) => d[i * 4 + 3] >= 250; let n = 0, flat = 0, smooth = 0, nzS = 0, nzN = 0, ink = 0; const bins = new Map();
  for (let y = 1; y < h - 1; y++) {
    const rowTile = ((y / T) | 0) * tw;
    for (let x = 1; x < w - 1; x++) {
      if (stride > 1 && (rowTile + ((x / T) | 0)) % stride !== 0) continue;
      const i = y * w + x; if (!op(i)) continue; n++;
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4); bins.set(key, (bins.get(key) || 0) + 1);
      const L = lum(r, g, b), sat = Math.max(r, g, b) - Math.min(r, g, b); if (L < 70 && sat < 60) ink++;
      if (!(op(i - 1) && op(i + 1) && op(i - w) && op(i + w))) continue;
      let mx = 0; for (const j of [i - 1, i + 1, i - w, i + w]) { const e = Math.max(Math.abs(r - d[j * 4]), Math.abs(g - d[j * 4 + 1]), Math.abs(b - d[j * 4 + 2])); if (e > mx) mx = e; }
      if (mx === 0) flat++; else if (mx <= 14) smooth++;
      if (mx <= 14 && op(i - w - 1) && op(i - w + 1) && op(i + w - 1) && op(i + w + 1)) {
        let sr = 0, sg = 0, sb = 0; for (const j of [i - w - 1, i - w, i - w + 1, i - 1, i, i + 1, i + w - 1, i + w, i + w + 1]) { sr += d[j * 4]; sg += d[j * 4 + 1]; sb += d[j * 4 + 2]; }
        nzN += (Math.abs(r - sr / 9) + Math.abs(g - sg / 9) + Math.abs(b - sb / 9)) / 3; nzS++;
      }
    }
  }
  // lebar pita tepi (seluruh gambar, murah): piksel parsial per piksel opak yang menyentuh tepi
  let partial = 0, edgeOp = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, a = d[i * 4 + 3]; if (a > 3 && a < 250) partial++; else if (a >= 250 && !(op(i - 1) && op(i + 1) && op(i - w) && op(i + w))) edgeOp++; }
  const top = [...bins.values()].sort((p, q) => q - p).slice(0, 16).reduce((p, q) => p + q, 0), N = Math.max(1, n);
  return { n, flat: flat / N, smooth: smooth / N, noise: nzS ? nzN / nzS : 0, ink: ink / N, edgeBand: edgeOp ? partial / edgeOp : 0, dom16: top / N };
}

/**
 * Saran gaya dari metrik. Aturan sederhana & transparan, ambangnya dikalibrasi pada karakter sintetis (tests/synth_char.mjs; lihat
 * tests/t_styles.mjs) — BELUM tervalidasi pada karya seni nyata, jadi perlakukan sebagai saran. 'hybrid' (HD-2D) tidak dideteksi
 * otomatis karena bergantung pada niat tampilan — hanya dipilih manual.
 * @returns {{id:string, confidence:number, metrics:Object, reason:string}}
 */
/** Ambang pita tepi: AA 1 px ≈ 0.25–0.5, tepi dilunakkan kuas/airbrush ≥ 1.4 (kalibrasi sintetis, lihat tests/t_styles.mjs) */
export const EDGE_SOFT = 0.9;

export function detectStyle(img, budget = 1.2e6) {
  const m = styleMetrics(img, budget);
  if (m.n < 200) return { id: 'hd2dart', confidence: 0.2, metrics: m, reason: 'Terlalu sedikit piksel opak untuk menilai; memakai gaya umum.' };
  let id = 'hd2dart', confidence = 0.55, reason = 'Ciri campuran (bayangan halus, tepi bersih) → gaya HD 2D umum.';
  // margin relatif terhadap ambang → keyakinan (0.5 di ambang, naik menjauhi ambang)
  const conf = (margin) => Math.min(0.97, 0.55 + Math.max(0, margin) * 0.9);
  if (m.dom16 >= 0.97 && m.flat >= 0.75) { id = 'vector'; confidence = conf((m.dom16 - 0.97) * 8 + (m.flat - 0.75) * 1.5); reason = `Warna sedikit (${(m.dom16 * 100).toFixed(0)}% di 16 warna) dan bidang rata ${(m.flat * 100).toFixed(0)}% → vektor.`; }
  else if (m.noise >= 1.15 && m.dom16 >= 0.82) { id = 'handdrawn'; confidence = conf((m.noise - 1.15) * 1.5 + (m.dom16 - 0.82)); reason = `Tekstur kertas/kuas halus (noise ${m.noise.toFixed(2)}) pada palet terbatas → gambar tangan.`; }
  else if (m.edgeBand >= EDGE_SOFT) { id = 'painting'; confidence = conf((m.edgeBand - EDGE_SOFT) * 0.9); reason = `Tepi lembut (${m.edgeBand.toFixed(2)} piksel parsial per piksel tepi) → lukisan digital.`; }
  return { id, confidence: Math.round(confidence * 100) / 100, metrics: m, reason };
}
