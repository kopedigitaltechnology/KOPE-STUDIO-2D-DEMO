/**
 * KOPE STUDIO - autorig/modelstore.js : penyimpanan model AI offline (IndexedDB TERPISAH: "kope-models", tidak menyentuh basis data proyek "kopestudio").
 *  - download dengan progres, pembatalan, pengecekan isi (bukan halaman HTML/galat), ukuran, dan SHA-256
 *  - verifikasi ulang kapan saja, hapus, impor dari berkas, URL kustom
 *  - setelah terpasang, model dibaca dari IndexedDB: tidak diunduh ulang tiap aplikasi dibuka, dan bekerja tanpa internet
 * Tidak ada gambar pengguna yang dikirim ke mana pun: hanya permintaan GET untuk berkas model/runtime.
 */
import { MODEL_REGISTRY, MODEL_BY_ID } from './models.js';

// ---------- SHA-256 ----------
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
/** SHA-256 murni JS (cadangan bila crypto.subtle tidak ada, mis. HTTP non-aman). Bekerja pada Uint8Array. */
export function sha256Js(u8) {
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]); const n = u8.length; const total = ((n + 9 + 63) >> 6) << 6; const w = new Uint32Array(64);
  const blockAt = (off, buf) => { for (let i = 0; i < 16; i++) { const j = off + i * 4; w[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]; } };
  const rr = (x, k) => (x >>> k) | (x << (32 - k));
  const compress = () => {
    for (let i = 16; i < 64; i++) { const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) | 0, S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0; h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0; }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  };
  const full = n - (n % 64); for (let off = 0; off < full; off += 64) { blockAt(off, u8); compress(); }
  const tail = new Uint8Array(total - full); tail.set(u8.subarray(full)); tail[n - full] = 0x80; const bits = n * 8; const dv = new DataView(tail.buffer); dv.setUint32(tail.length - 8, Math.floor(bits / 4294967296)); dv.setUint32(tail.length - 4, bits >>> 0);
  for (let off = 0; off < tail.length; off += 64) { blockAt(off, tail); compress(); }
  return [...H].map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
export async function sha256Hex(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { if (globalThis.crypto?.subtle) { const d = await globalThis.crypto.subtle.digest('SHA-256', u8); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); } } catch { /* jatuh ke JS */ }
  return sha256Js(u8);
}

// ---------- backend penyimpanan ----------
/** backend memori (tes Node / cadangan bila IndexedDB tidak ada: model hanya bertahan selama sesi) */
export class MemoryBackend {
  constructor() { this.m = new Map(); this.persistent = false; }
  async get(id) { return this.m.get(id) || null; } async put(rec) { this.m.set(rec.id, rec); } async del(id) { this.m.delete(id); } async all() { return [...this.m.values()]; }
  async getMeta(k) { return this.m.get('meta:' + k)?.v ?? null; } async setMeta(k, v) { this.m.set('meta:' + k, { id: 'meta:' + k, v }); }
}
/** IndexedDB: DB 'kope-models' v1 (store 'models' keyPath id, store 'meta' keyPath k) */
export class IDBBackend {
  constructor(factory = globalThis.indexedDB, name = 'kope-models') { this.f = factory; this.name = name; this.db = null; this.persistent = true; }
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = this.f.open(this.name, 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('models')) d.createObjectStore('models', { keyPath: 'id' }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' }); };
      r.onsuccess = () => { this.db = r.result; this.db.onversionchange = () => this.db.close(); res(this.db); }; r.onerror = () => rej(r.error || new Error('IndexedDB gagal dibuka')); r.onblocked = () => rej(new Error('IndexedDB terblokir'));
    });
  }
  async tx(store, mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction(store, mode); const s = t.objectStore(store); let out; const rq = fn(s); if (rq) rq.onsuccess = () => { out = rq.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('transaksi dibatalkan (penyimpanan penuh?)')); }); }
  get(id) { return this.tx('models', 'readonly', (s) => s.get(id)).then((v) => v || null); } put(rec) { return this.tx('models', 'readwrite', (s) => s.put(rec)); } del(id) { return this.tx('models', 'readwrite', (s) => s.delete(id)); } all() { return this.tx('models', 'readonly', (s) => s.getAll()).then((v) => v || []); }
  getMeta(k) { return this.tx('meta', 'readonly', (s) => s.get(k)).then((v) => (v ? v.v : null)); } setMeta(k, v) { return this.tx('meta', 'readwrite', (s) => s.put({ k, v })); }
}

const looksLikeHtml = (u8) => { const s = new TextDecoder().decode(u8.subarray(0, 64)).trimStart().toLowerCase(); return s.startsWith('<!doctype') || s.startsWith('<html') || s.startsWith('<?xml') || s.startsWith('{"'); };
export class DownloadError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

/** ModelStore: status, unduh, impor, verifikasi, hapus. opts {backend, fetchFn, registry, now} */
export class ModelStore {
  constructor(opts = {}) {
    this.backend = opts.backend || (globalThis.indexedDB ? new IDBBackend() : new MemoryBackend()); this.fetchFn = opts.fetchFn || ((...a) => globalThis.fetch(...a)); this.registry = opts.registry || MODEL_REGISTRY;
    this.active = new Map(); this.listeners = new Set(); this.progress = new Map(); this.errors = new Map();
  }
  get persistent() { return !!this.backend.persistent; }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(id) { for (const f of this.listeners) { try { f(id); } catch { /* UI */ } } }
  def(id) { return this.registry.find((m) => m.id === id) || MODEL_BY_ID[id]; }
  async customUrl(id) { try { return (await this.backend.getMeta('url:' + id)) || null; } catch { return null; } }
  async setCustomUrl(id, url) { if (url && !/^https?:\/\//i.test(url)) throw new DownloadError('URL harus diawali http:// atau https://', 'bad-url'); await this.backend.setMeta('url:' + id, url || null); this.emit(id); }
  /** daftar status semua model: {def, status:'none'|'downloading'|'installed'|'error', size, sha256, installedAt, verified, progress, error} */
  async list() {
    const recs = new Map((await this.backend.all().catch(() => [])).filter((r) => !String(r.id).startsWith('meta:')).map((r) => [r.id, r])); const out = [];
    for (const d of this.registry) {
      const r = recs.get(d.id); const prog = this.progress.get(d.id);
      out.push({ def: d, status: this.active.has(d.id) ? 'downloading' : r ? 'installed' : this.errors.has(d.id) ? 'error' : 'none', size: r?.size || 0, sha256: r?.sha256 || null, installedAt: r?.installedAt || null, source: r?.source || null, hashMatchesRegistry: r ? (d.sha256 ? r.sha256 === d.sha256 : null) : null, progress: prog || null, error: this.errors.get(d.id) || null, customUrl: await this.customUrl(d.id) });
    }
    return out;
  }
  async isInstalled(id) { return !!(await this.backend.get(id)); }
  /** baca blob/ArrayBuffer model dari penyimpanan lokal (offline) */
  async read(id) { const r = await this.backend.get(id); if (!r) return null; const d = r.data; return d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : d instanceof ArrayBuffer ? new Uint8Array(d) : d; }
  async usage() { const recs = await this.backend.all().catch(() => []); const total = recs.reduce((s, r) => s + (r.size || 0), 0); let est = null; try { est = await globalThis.navigator?.storage?.estimate?.(); } catch { /* abaikan */ } return { models: total, quota: est?.quota ?? null, usage: est?.usage ?? null }; }
  async requestPersist() { try { return (await globalThis.navigator?.storage?.persist?.()) ?? false; } catch { return false; } }

  async _commit(id, u8, source, extra = {}) {
    const d = this.def(id); const sha = await sha256Hex(u8); const rec = { id, data: typeof Blob === 'function' ? new Blob([u8]) : u8, size: u8.length, sha256: sha, installedAt: Date.now(), source, verifiedRegistry: d?.sha256 ? d.sha256 === sha : null, ...extra };
    if (d?.sha256 && d.sha256 !== sha) throw new DownloadError(`Hash SHA-256 tidak cocok dengan daftar (unduhan rusak atau sumber berubah). Diterima ${sha.slice(0, 16)}…`, 'hash-mismatch');
    try { await this.backend.put(rec); } catch (e) { if (typeof Blob === 'function') { try { await this.backend.put({ ...rec, data: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) }); } catch (e2) { throw new DownloadError('Gagal menyimpan ke IndexedDB (penyimpanan penuh atau diblokir): ' + (e2.message || e2), 'storage'); } } else throw new DownloadError('Gagal menyimpan: ' + (e.message || e), 'storage'); }
    return rec;
  }
  _validate(d, u8) {
    if (u8.length < 1024) throw new DownloadError(`Berkas terlalu kecil (${u8.length} byte) untuk ${d.name}.`, 'too-small');
    if (looksLikeHtml(u8)) throw new DownloadError('Server mengembalikan halaman/galat, bukan berkas model (periksa URL atau CORS).', 'not-model');
    const exp = d.sizeMB * 1048576; if (d.sizeMB >= 2 && (u8.length < exp * 0.5 || u8.length > exp * 2.5)) throw new DownloadError(`Ukuran ${(u8.length / 1048576).toFixed(1)} MB jauh berbeda dari perkiraan ${d.sizeMB} MB; unduhan dibatalkan agar tidak menyimpan berkas yang salah.`, 'size');
  }
  /** unduh model. opts {url, signal, onProgress({loaded,total,pct})}. Mengembalikan rekaman tersimpan. */
  async download(id, opts = {}) {
    const d = this.def(id); if (!d) throw new DownloadError('Model tidak dikenal: ' + id, 'unknown');
    if (this.active.has(id)) throw new DownloadError('Unduhan sedang berjalan.', 'busy');
    const urls = [opts.url, await this.customUrl(id), ...d.urls].filter(Boolean); if (!urls.length) throw new DownloadError('Belum ada URL untuk model ini. Masukkan URL sendiri atau impor berkas .onnx.', 'no-url');
    const ac = new AbortController(); if (opts.signal) opts.signal.addEventListener('abort', () => ac.abort(), { once: true }); this.active.set(id, ac); this.errors.delete(id); this.emit(id);
    let lastErr = null;
    try {
      for (const url of [...new Set(urls)]) {
        try {
          const res = await this.fetchFn(url, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
          if (!res.ok) throw new DownloadError(`Server menjawab HTTP ${res.status} untuk ${new URL(url, 'http://x').host}`, 'http');
          const total = Number(res.headers?.get?.('content-length')) || d.sizeMB * 1048576; const chunks = []; let loaded = 0;
          if (res.body?.getReader) { const rd = res.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); loaded += value.length; const p = { loaded, total, pct: Math.min(100, (loaded / total) * 100) }; this.progress.set(id, p); opts.onProgress?.(p); this.emit(id); } }
          else { const ab = new Uint8Array(await res.arrayBuffer()); chunks.push(ab); loaded = ab.length; }
          const u8 = new Uint8Array(loaded); let o = 0; for (const c of chunks) { u8.set(c, o); o += c.length; }
          this._validate(d, u8); const rec = await this._commit(id, u8, url); this.progress.delete(id); this.emit(id); return rec;
        } catch (e) { if (ac.signal.aborted) throw new DownloadError('Unduhan dibatalkan.', 'aborted'); lastErr = e; if (e.code === 'hash-mismatch' || e.code === 'storage') break; }
      }
      const msg = lastErr instanceof DownloadError ? lastErr.message : `Gagal mengunduh (${lastErr?.message || 'jaringan/CORS'}). Jika Anda offline atau sumber memblokir akses lintas-situs, unduh berkas secara manual lalu gunakan "Impor dari berkas".`;
      throw new DownloadError(msg, lastErr?.code || 'network');
    } catch (e) { this.errors.set(id, e.message); throw e; } finally { this.active.delete(id); this.progress.delete(id); this.emit(id); }
  }
  cancel(id) { this.active.get(id)?.abort(); }
  /** impor dari berkas lokal (File/Blob/ArrayBuffer) — tanpa jaringan */
  async importFile(id, file) {
    const d = this.def(id); if (!d) throw new DownloadError('Model tidak dikenal: ' + id, 'unknown');
    const u8 = file instanceof Uint8Array ? file : new Uint8Array(await (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer())); this._validate(d, u8);
    const rec = await this._commit(id, u8, 'impor berkas: ' + (file.name || 'tanpa nama'), { imported: true }); this.errors.delete(id); this.emit(id); return rec;
  }
  /** hitung ulang SHA-256 isi tersimpan -> {ok, sha256, expected, note} */
  async verify(id) {
    const r = await this.backend.get(id); if (!r) return { ok: false, note: 'Belum terpasang.' }; const u8 = await this.read(id); const sha = await sha256Hex(u8); const d = this.def(id);
    if (sha !== r.sha256) return { ok: false, sha256: sha, expected: r.sha256, note: 'Isi berubah/rusak sejak disimpan (hash berbeda dari saat diunduh).' };
    if (d?.sha256) return { ok: sha === d.sha256, sha256: sha, expected: d.sha256, note: sha === d.sha256 ? 'Cocok dengan hash daftar.' : 'Tidak cocok dengan hash daftar.' };
    return { ok: true, sha256: sha, expected: null, note: 'Utuh (sama dengan hash saat diunduh). Hash resmi belum ada di daftar — cocokkan manual dengan sumber.' };
  }
  async remove(id) { await this.backend.del(id); this.errors.delete(id); this.emit(id); }
}
