/**
 * KOPE STUDIO - autorig/ai.js : mesin AI lokal (ONNX Runtime Web di Web Worker).
 *  - Semua inferensi di perangkat; gambar pengguna TIDAK dikirim ke server mana pun.
 *  - Runtime dicari: (1) vendor/ort/ di folder aplikasi, (2) berkas runtime yang diunduh lewat Model Manager (IndexedDB). Tanpa keduanya: galat jelas, bukan macet.
 *  - Bila AI tidak tersedia (RAM/penyimpanan/WASM kurang, model belum diunduh), pemanggil memakai jalur geometri tanpa AI (selalu tersedia).
 *  - Backend dapat disuntik (MockBackend) untuk pengujian; kode worker nyata diuji dengan ONNX Runtime tiruan.
 */
import { trustedWorkerURL } from '../../security/tt.js';
import { prepU2, postU2, applyMaskToImage, prepSAM, samDecoderInputs, samMaskToBinary, prepInpaint, postInpaint } from './ai_ops.js';
import { MODEL_BY_ID } from './models.js';

export class NeedModelError extends Error { constructor(ids, msg) { super(msg); this.name = 'NeedModelError'; this.ids = ids; } }
export class AIUnavailableError extends Error { constructor(msg, reasons = []) { super(msg); this.name = 'AIUnavailableError'; this.reasons = reasons; } }

/** jembatan ke Web Worker: permintaan/balasan dengan timeout; worker dimatikan bila macet */
export class WorkerBackend {
  constructor(workerFactory) { this.factory = workerFactory || (() => new Worker(trustedWorkerURL(new URL('./ai_worker.js', import.meta.url).href))); this.w = null; this.seq = 0; this.pending = new Map(); this.cfg = null; this.models = new Map(); }
  _spawn() {
    this.w = this.factory(); this.w.onmessage = (e) => { const p = this.pending.get(e.data.id); if (!p) return; this.pending.delete(e.data.id); clearTimeout(p.t); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error || 'galat worker')); };
    this.w.onerror = (e) => { const err = new Error('Worker AI gagal: ' + (e.message || 'tidak dapat dimuat')); for (const p of this.pending.values()) { clearTimeout(p.t); p.rej(err); } this.pending.clear(); };
  }
  call(msg, transfer = [], timeout = 120000) {
    if (!this.w) this._spawn(); const id = ++this.seq;
    return new Promise((res, rej) => { const t = setTimeout(() => { this.pending.delete(id); this.terminate(); rej(new Error(`Inferensi melebihi ${timeout / 1000} dtk dan dihentikan (perangkat terlalu lambat?). Coba mode ringan atau jalur geometri.`)); }, timeout); this.pending.set(id, { res, rej, t }); this.w.postMessage({ ...msg, id }, transfer); });
  }
  async init(cfg) { this.cfg = cfg; return this.call({ type: 'init', ...cfg }, [], 45000); }
  async load(model, bytes, providers) { const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); const r = await this.call({ type: 'load', model, buffer: buf, providers }, [buf], 120000); this.models.set(model, r); return r; }
  async run(model, inputs) { const tr = Object.values(inputs).map((t) => t.data.buffer); const r = await this.call({ type: 'run', model, inputs }, tr, 180000); return r.outputs; }
  async dispose(model) { this.models.delete(model); if (this.w) await this.call({ type: 'dispose', model }, [], 15000).catch(() => {}); }
  terminate() { try { this.w?.terminate(); } catch { /* sudah mati */ } this.w = null; this.models.clear(); for (const p of this.pending.values()) clearTimeout(p.t); this.pending.clear(); }
}

export class AIEngine {
  /** o {store: ModelStore, caps, rec, backend?, vendorPath?:'vendor/ort/', fetchFn?} */
  constructor(o) { this.store = o.store; this.caps = o.caps; this.rec = o.rec; this.backend = o.backend || null; this.vendorPath = o.vendorPath ?? 'vendor/ort/'; this.fetchFn = o.fetchFn || ((...a) => globalThis.fetch(...a)); this.state = 'idle'; this.runtime = null; this.error = null; this.loaded = new Set(); this._chain = Promise.resolve(); this._emb = null; this.blobUrls = []; this.log = []; }
  _note(m) { this.log.push(m); if (this.log.length > 30) this.log.shift(); }
  /** serialkan pekerjaan AI agar dua aksi UI tidak saling menimpa */
  _serial(fn) { const p = this._chain.then(fn, fn); this._chain = p.catch(() => {}); return p; }
  available() { if (!this.rec?.aiAllowed) return { ok: false, reasons: this.rec?.reasons?.length ? this.rec.reasons : ['AI dinonaktifkan pada mode ini'] }; return { ok: true, reasons: [] }; }

  async _resolveRuntime() {
    const abs = (p) => new URL(p, globalThis.location?.href || 'http://localhost/').href;
    if (this.vendorPath) { try { const url = abs(this.vendorPath + 'ort.min.js'); const r = await this.fetchFn(url, { method: 'HEAD', cache: 'no-store' }); if (r.ok) return { src: 'vendor', ortUrl: url, wasmPaths: abs(this.vendorPath) }; } catch { /* lanjut ke penyimpanan */ } }
    const needJs = await this.store.isInstalled('ort-js'), needWasm = await this.store.isInstalled('ort-wasm'); const simdOk = this.caps?.wasm?.simd && (await this.store.isInstalled('ort-wasm-simd'));
    if (needJs && needWasm) {
      const mk = async (id) => { const u8 = await this.store.read(id); const type = id === 'ort-js' ? 'text/javascript' : 'application/wasm'; const url = URL.createObjectURL(new Blob([u8], { type })); this.blobUrls.push(url); return url; };
      const ortUrl = await mk('ort-js'); const paths = { 'ort-wasm.wasm': await mk('ort-wasm') }; if (simdOk) paths['ort-wasm-simd.wasm'] = await mk('ort-wasm-simd'); return { src: 'store', ortUrl, wasmPaths: paths, simd: !!simdOk };
    }
    const missing = ['ort-js', 'ort-wasm'].filter((id) => !(id === 'ort-js' ? needJs : needWasm));
    throw new NeedModelError(missing, 'Runtime ONNX belum tersedia. Unduh "ONNX Runtime Web" di Model Manager (sekali, lalu offline) atau letakkan berkasnya di folder vendor/ort/.');
  }
  async init(progress = () => {}) {
    if (this.state === 'ready') return this; const av = this.available(); if (!av.ok) throw new AIUnavailableError('AI tidak tersedia di perangkat/mode ini: ' + av.reasons[0], av.reasons);
    this.state = 'initializing'; this.error = null;
    try {
      if (!this.backend) { progress(0.1, 'Mencari runtime ONNX'); const rt = await this._resolveRuntime(); this.runtime = rt.src; this.backend = new WorkerBackend(); progress(0.4, 'Menyalakan worker'); const threads = this.caps?.wasm?.threads ? Math.min(4, Math.max(1, (this.caps.cores || 2) - 1)) : 1; const r = await this.backend.init({ ortUrl: rt.ortUrl, wasmPaths: rt.wasmPaths, simd: rt.simd ?? this.caps?.wasm?.simd, threads: this.rec.mode === 'light' ? 1 : threads }); this._note('runtime ' + rt.src + ' v' + r.version); }
      else { this.runtime = this.backend.kind || 'injected'; await this.backend.init?.({}); }
      this.state = 'ready'; progress(1, 'Mesin AI siap'); return this;
    } catch (e) { this.state = 'error'; this.error = e.message; if (this.backend instanceof WorkerBackend) { this.backend.terminate(); this.backend = null; } throw e; }
  }
  async _ensureModel(id, progress = () => {}) {
    if (this.loaded.has(id)) return; const bytes = await this.store.read(id); if (!bytes) throw new NeedModelError([id], `Model "${MODEL_BY_ID[id]?.name || id}" belum diunduh. Buka Model Manager untuk mengunduhnya (sekali), atau pakai jalur geometri.`);
    progress(0.1, 'Memuat model ' + id); const info = await this.backend.load(id, bytes, ['wasm']); this.loaded.add(id); return info;
  }
  async unload(id) { if (this.loaded.has(id)) { await this.backend.dispose?.(id); this.loaded.delete(id); } }
  _after(id) { if (this.rec?.mode !== 'full') return this.unload(id); } // mode ringan: bebaskan RAM setelah dipakai
  dispose() { this.backend?.terminate?.(); this.backend = this.backend instanceof WorkerBackend ? null : this.backend; this.loaded.clear(); this._emb = null; this.state = 'idle'; for (const u of this.blobUrls) { try { URL.revokeObjectURL(u); } catch { /* abaikan */ } } this.blobUrls = []; }

  /** hapus latar dengan U²-Net-P. @returns {img, mask, coverage, ok} */
  removeBackground(img, { progress = () => {} } = {}) {
    return this._serial(async () => {
      await this.init(progress); progress(0.05, 'Menyiapkan model U²-Net-P'); const info = await this._ensureModel('u2netp', progress); const io = MODEL_BY_ID.u2netp.io; const inName = info?.inputNames?.[0] || io.input;
      progress(0.3, 'Menyiapkan gambar'); const t = prepU2(img, io); progress(0.4, 'Inferensi (di Web Worker)');
      const out = await this.backend.run('u2netp', { [inName]: { data: t.data, dims: t.dims, type: 'float32' } }); const first = (info?.outputNames || Object.keys(out))[0]; const o = out[first] || Object.values(out)[0]; if (!o || o.data.length < t.size * t.size) throw new Error('Keluaran U²-Net tidak sesuai (model salah?). Ukuran ' + (o?.data?.length ?? 0));
      progress(0.8, 'Menerapkan masker'); const mask = postU2(o.data, t.size, img.w, img.h); const r = applyMaskToImage(img, mask); await this._after('u2netp'); progress(1, 'Selesai');
      return { img: r.img, mask, coverage: r.coverage, ok: r.coverage > 0.01 && r.coverage < 0.95 };
    });
  }
  /** segmentasi interaktif SAM: points [{x,y,label:1|0}] dalam piksel gambar. key = id gambar untuk cache embedding. @returns {mask Uint8Array 0/1} */
  segmentPoints(img, points, { key = 'img', progress = () => {} } = {}) {
    return this._serial(async () => {
      if (!points?.length) throw new Error('Beri minimal satu titik.'); await this.init(progress);
      if (!this._emb || this._emb.key !== key || this._emb.w !== img.w || this._emb.h !== img.h) {
        await this._ensureModel('mobilesam-enc', progress); progress(0.2, 'Mengenkode gambar (sekali per gambar)'); const t = prepSAM(img); const inName = this.backend.models?.get?.('mobilesam-enc')?.inputNames?.[0] || 'input_image';
        const out = await this.backend.run('mobilesam-enc', { [inName]: { data: t.data, dims: t.dims, type: 'float32' } }); const o = Object.values(out)[0]; if (!o) throw new Error('Encoder SAM tidak mengembalikan embedding'); this._emb = { key, w: img.w, h: img.h, data: o.data, dims: o.dims, scale: t.scale }; await this._after('mobilesam-enc');
      }
      const info = await this._ensureModel('mobilesam-dec', progress); const names = info?.inputNames || []; if (names.length && !['image_embeddings', 'point_coords', 'point_labels'].every((n) => names.includes(n))) throw new Error('Decoder MobileSAM memakai antarmuka tak dikenal: [' + names.join(', ') + '].');
      progress(0.7, 'Menghitung masker'); const inp = samDecoderInputs(points, this._emb.scale, img.w, img.h); const feeds = { image_embeddings: { data: this._emb.data.slice(), dims: this._emb.dims, type: 'float32' } };
      for (const [k, v] of Object.entries(inp)) feeds[k] = { ...v, type: 'float32' }; const out = await this.backend.run('mobilesam-dec', feeds);
      const mk = out.masks || Object.values(out)[0]; const sc = out.iou_predictions?.data || null; if (!mk) throw new Error('Decoder SAM tidak mengembalikan masker'); const mask = samMaskToBinary(mk.data, mk.dims, img.w, img.h, sc); await this._after('mobilesam-dec'); progress(1, 'Selesai');
      return { mask, area: mask.reduce((s, v) => s + v, 0) };
    });
  }
  clearEmbedding() { this._emb = null; }
  /** fillFn untuk buildLayers: MI-GAN bila terpasang, selain itu null (pemanggil memakai push-pull). Tidak pernah melempar. */
  makeFillFn() {
    return async (sub, M, Z) => {
      try {
        if (!(await this.store.isInstalled('migan'))) return null; if (this.state !== 'ready') await this.init(); const info = await this._ensureModel('migan'); const names = info?.inputNames || ['image', 'mask'];
        if (!(names.includes('image') && names.includes('mask'))) { this._note('MI-GAN: antarmuka tak dikenal [' + names.join(',') + '] -> dilewati'); return null; }
        const p = prepInpaint(sub, M, Z); const out = await this.backend.run('migan', { image: p.image, mask: p.mask }); const o = Object.values(out)[0]; if (!o || o.data.length < 3 * p.S * p.S) return null; return postInpaint(o.data, p.S, sub, Z);
      } catch (e) { this._note('MI-GAN gagal, memakai push-pull: ' + e.message); return null; }
    };
  }
}
