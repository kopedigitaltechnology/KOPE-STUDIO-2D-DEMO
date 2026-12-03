/**
 * KOPE STUDIO - zip.js : penulis/pembaca ZIP minimal (STORE untuk tulis; STORE + DEFLATE untuk baca).
 * Dipakai untuk .kopeproject / .kopechar / image sequence / backup aset.
 */
const T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

import { LIMITS } from '../security/validate.js';
const enc = new TextEncoder(), dec = new TextDecoder();
async function toU8(d) {
  if (d instanceof Uint8Array) return d; if (typeof d === 'string') return enc.encode(d);
  if (d instanceof ArrayBuffer) return new Uint8Array(d); if (d && d.arrayBuffer) return new Uint8Array(await d.arrayBuffer()); throw new Error('Tipe data ZIP tidak didukung');
}
export class ZipWriter {
  constructor() { this.files = []; }
  async add(name, data) { const u8 = await toU8(data); this.files.push({ name, u8, crc: crc32(u8) }); return this; }
  blob() {
    const parts = [], cd = []; let off = 0; const now = new Date();
    const dt = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), tm = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    for (const f of this.files) {
      const nm = enc.encode(f.name); const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, tm, true); h.setUint16(12, dt, true);
      h.setUint32(14, f.crc, true); h.setUint32(18, f.u8.length, true); h.setUint32(22, f.u8.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, nm, f.u8);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, tm, true); c.setUint16(14, dt, true);
      c.setUint32(16, f.crc, true); c.setUint32(20, f.u8.length, true); c.setUint32(24, f.u8.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cd.push(c.buffer, nm); off += 30 + nm.length + f.u8.length;
    }
    const cdSize = cd.reduce((s, b) => s + (b.byteLength ?? b.length), 0); const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.files.length, true); e.setUint16(10, this.files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cd, e.buffer], { type: 'application/zip' });
  }
}
async function inflateRaw(u8, max = Infinity) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Browser tidak mendukung DecompressionStream untuk membuka ZIP terkompresi');
  const rd = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); const parts = []; let n = 0; // plafon ukuran keluaran: cegah "zip bomb"
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { rd.cancel().catch(() => {}); throw new Error('Isi ZIP melebihi ukuran yang dinyatakan (dicurigai zip bomb)'); } parts.push(value); }
  const out = new Uint8Array(n); let o = 0; for (const c of parts) { out.set(c, o); o += c.length; } return out;
}
/** baca ZIP -> Map nama => {read(), text()} */
export async function readZip(blobOrBuf) {
  const buf = blobOrBuf instanceof ArrayBuffer ? blobOrBuf : await blobOrBuf.arrayBuffer(); const u8 = new Uint8Array(buf), v = new DataView(buf);
  let e = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65600); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Bukan berkas ZIP/.kopeproject yang valid');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const map = new Map(); let total = 0;
  if (n > LIMITS.zipEntries) throw new Error('ZIP berisi terlalu banyak berkas');
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    if ((total += usize) > LIMITS.zipTotal || usize > LIMITS.project) throw new Error('ZIP melebihi batas ukuran terbuka');
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (nl > 512 || /(^|\/)\.\.(\/|$)|^\/|\\/.test(name)) throw new Error('Nama berkas di dalam ZIP tidak aman');
    const ll = v.getUint16(lo + 26, true), lx = v.getUint16(lo + 28, true), ds = lo + 30 + ll + lx;
    const raw = u8.subarray(ds, ds + csize);
    map.set(name, { name, read: async () => (method === 0 ? raw : method === 8 ? inflateRaw(raw, usize) : Promise.reject(new Error('Metode kompresi ZIP tidak didukung'))), async text() { return dec.decode(await this.read()); } });
  }
  return map;
}
