/**
 * KOPE STUDIO - autorig/ai_mock.js : backend AI TIRUAN untuk pengujian (BUKAN model sungguhan).
 * Memverifikasi plumbing: koordinat, normalisasi, ukuran tensor, transfer ke worker — bukan kualitas segmentasi. Jangan dipakai sebagai "AI" di produksi.
 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class MockBackend {
  constructor() { this.kind = 'mock'; this.models = new Map(); this.calls = []; }
  async init() { return { version: 'mock' }; }
  async load(id) { const n = { u2netp: [['input.1'], ['d0', 'd1']], 'mobilesam-enc': [['input_image'], ['image_embeddings']], 'mobilesam-dec': [['image_embeddings', 'point_coords', 'point_labels', 'mask_input', 'has_mask_input', 'orig_im_size'], ['masks', 'iou_predictions']], migan: [['image', 'mask'], ['result']] }[id]; if (!n) throw new Error('model tiruan tak dikenal ' + id); const r = { inputNames: n[0], outputNames: n[1] }; this.models.set(id, r); return r; }
  async dispose(id) { this.models.delete(id); }
  terminate() { this.models.clear(); }
  async run(id, inp) {
    this.calls.push(id);
    if (id === 'u2netp') { // saliensi = jarak warna dari rata-rata tepi (dalam ruang ternormalisasi)
      const t = Object.values(inp)[0]; const S = t.dims[2]; const d = t.data, n = S * S; const b = [0, 0, 0]; let c = 0; for (let i = 0; i < S; i++) for (const j of [i, (S - 1) * S + i, i * S, i * S + S - 1]) { for (let k = 0; k < 3; k++) b[k] += d[k * n + j]; c++; } for (let k = 0; k < 3; k++) b[k] /= c;
      const o = new Float32Array(n); for (let i = 0; i < n; i++) { const e = Math.hypot(d[i] - b[0], d[n + i] - b[1], d[2 * n + i] - b[2]); o[i] = 1 / (1 + Math.exp(-(e - 0.35) * 8)); } return { d0: { data: o, dims: [1, 1, S, S], type: 'float32' }, d1: { data: o.slice(), dims: [1, 1, S, S], type: 'float32' } };
    }
    if (id === 'mobilesam-enc') { const t = Object.values(inp)[0]; const S = t.dims[2], g = 64, bs = S / g; const e = new Float32Array(3 * g * g); for (let k = 0; k < 3; k++) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) e[k * g * g + y * g + x] = t.data[k * S * S + Math.floor((y + 0.5) * bs) * S + Math.floor((x + 0.5) * bs)]; return { image_embeddings: { data: e, dims: [1, 3, g, g], type: 'float32' } }; }
    if (id === 'mobilesam-dec') { // pertumbuhan wilayah dari titik positif pada grid 64x64 (memeriksa skala/pad koordinat)
      const E = inp.image_embeddings.data, g = 64, pc = inp.point_coords.data, pl = inp.point_labels.data, [H, W] = inp.orig_im_size.data; const n = pl.length; const scale = 1024 / Math.max(H, W);
      const cell = (x, y) => [clamp(Math.floor(x / 16), 0, g - 1), clamp(Math.floor(y / 16), 0, g - 1)]; const col = (cx, cy) => [E[cy * g + cx], E[g * g + cy * g + cx], E[2 * g * g + cy * g + cx]];
      const seeds = [], neg = []; for (let i = 0; i < n; i++) { if (pl[i] === 1) seeds.push(cell(pc[2 * i], pc[2 * i + 1])); else if (pl[i] === 0) neg.push(cell(pc[2 * i], pc[2 * i + 1])); }
      const inM = new Uint8Array(g * g); const ref = seeds.map(([x, y]) => col(x, y)); const st = []; for (const [x, y] of seeds) { inM[y * g + x] = 1; st.push([x, y]); }
      const near = (a, b2) => Math.hypot(a[0] - b2[0], a[1] - b2[1]) < 0.5; while (st.length) { const [x, y] = st.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= g || ny >= g || inM[ny * g + nx]) continue; const c = col(nx, ny); if (ref.some((r) => near(r, c)) && !neg.some(([a, b2]) => a === nx && b2 === ny)) { inM[ny * g + nx] = 1; st.push([nx, ny]); } } }
      const o = new Float32Array(H * W); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [cx, cy] = cell(x * scale, y * scale); o[y * W + x] = inM[cy * g + cx] ? 1 : -1; } return { masks: { data: o, dims: [1, 1, H, W], type: 'float32' }, iou_predictions: { data: new Float32Array([0.9]), dims: [1, 1], type: 'float32' } };
    }
    if (id === 'migan') { const im = inp.image, mk = inp.mask; const S = im.dims[2], n = S * S; const o = new Uint8Array(3 * n); const avg = [0, 0, 0]; let c = 0; for (let i = 0; i < n; i++) if (!mk.data[i]) { for (let k = 0; k < 3; k++) avg[k] += im.data[k * n + i]; c++; } for (let k = 0; k < 3; k++) avg[k] = c ? avg[k] / c : 128; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[k * n + i] = mk.data[i] ? Math.round(avg[k]) : im.data[k * n + i]; return { result: { data: o, dims: [1, 3, S, S], type: 'uint8' } }; }
    throw new Error('mock: model tak dikenal ' + id);
  }
}
