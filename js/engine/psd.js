/**
 * KOPE STUDIO - psd.js : pembaca PSD (RGB 8-bit; RAW/RLE/ZIP), bebas DOM supaya bisa dipakai modul auto-rigging dan diuji di Node.
 * Dipindahkan apa adanya dari importers.js (importers.js tetap mengekspor parsePSD).
 */
const BLEND_MAP = { 'norm': 'source-over', 'mul ': 'multiply', 'scrn': 'screen', 'over': 'overlay', 'dark': 'darken', 'lite': 'lighten', 'div ': 'color-dodge', 'idiv': 'color-burn', 'hLit': 'hard-light', 'sLit': 'soft-light', 'diff': 'difference', 'smud': 'exclusion', 'hue ': 'hue', 'sat ': 'saturation', 'colr': 'color', 'lum ': 'luminosity', 'lddg': 'lighter' };
async function inflateZlib(u8) { const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate')); return new Uint8Array(await new Response(s).arrayBuffer()); }
function unpackBits(src, off, count, outLen) {
  const out = new Uint8Array(outLen); let o = 0, i = off; const end = off + count;
  while (i < end && o < outLen) { const n = (src[i++] << 24) >> 24; if (n >= 0) { for (let k = 0; k <= n && o < outLen; k++) out[o++] = src[i++]; } else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n && o < outLen; k++) out[o++] = v; } }
  return out;
}
/** parsePSD(ArrayBuffer) -> {width,height,items:[{type:'layer'|'open'|'close', name, x,y,w,h, opacity, visible, blend, groupOpen, rgba?}]} */
export async function parsePSD(buf) {
  const u8 = new Uint8Array(buf), v = new DataView(buf); let p = 0;
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u8[p++]); return s; };
  if (str(4) !== '8BPS') throw new Error('Bukan berkas PSD');
  const ver = v.getUint16(p); p += 2; if (ver !== 1) throw new Error('PSB (berkas besar) belum didukung');
  p += 6; const channels = v.getUint16(p); p += 2; const height = v.getUint32(p); p += 4; const width = v.getUint32(p); p += 4; const depth = v.getUint16(p); p += 2; const mode = v.getUint16(p); p += 2;
  if (depth !== 8) throw new Error(`PSD ${depth}-bit belum didukung (hanya 8-bit)`); if (mode !== 3) throw new Error('Hanya mode warna RGB yang didukung untuk PSD');
  p += 4 + v.getUint32(p); p += 4 + v.getUint32(p); // color mode data, image resources
  const lmLen = v.getUint32(p); p += 4; const lmEnd = p + lmLen; if (!lmLen) throw new Error('PSD tidak memiliki layer');
  const liLen = v.getUint32(p); p += 4; const liEnd = p + liLen; let count = v.getInt16(p); p += 2; count = Math.abs(count);
  const recs = [];
  for (let i = 0; i < count; i++) {
    const r = { top: v.getInt32(p), left: v.getInt32(p + 4), bottom: v.getInt32(p + 8), right: v.getInt32(p + 12) }; p += 16; const nc = v.getUint16(p); p += 2; r.ch = [];
    for (let c = 0; c < nc; c++) { r.ch.push({ id: v.getInt16(p), len: v.getUint32(p + 2) }); p += 6; }
    p += 4; r.blend = str(4); r.opacity = u8[p++]; r.clip = u8[p++]; const flags = u8[p++]; p++; r.visible = !(flags & 2);
    const exLen = v.getUint32(p); p += 4; const exEnd = p + exLen;
    p += 4 + v.getUint32(p); p += 4 + v.getUint32(p); // mask, blending ranges
    const nl = u8[p]; r.name = new TextDecoder('latin1').decode(u8.subarray(p + 1, p + 1 + nl)); p += 1 + nl; p += (4 - ((1 + nl) % 4)) % 4;
    r.sect = 0;
    while (p + 12 <= exEnd) { const sig = str(4); const key = str(4); const l = v.getUint32(p); p += 4; const d = p; if (key === 'lsct') r.sect = v.getInt32(d); else if (key === 'luni') { const n = v.getUint32(d); let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(v.getUint16(d + 4 + k * 2)); r.name = s; } p = d + l; if (sig !== '8BIM' && sig !== '8BIB') break; }
    p = exEnd; recs.push(r);
  }
  // data kanal
  for (const r of recs) {
    const w = Math.max(0, r.right - r.left), h = Math.max(0, r.bottom - r.top); r.w = w; r.h = h; r.chan = {};
    for (const c of r.ch) {
      const start = p; const comp = v.getUint16(p); p += 2; const dataLen = c.len - 2;
      if (w * h > 0 && (c.id >= -1)) {
        let px;
        if (comp === 0) px = u8.subarray(p, p + w * h);
        else if (comp === 1) { let q = p; const counts = []; for (let y = 0; y < h; y++) { counts.push(v.getUint16(q)); q += 2; } px = new Uint8Array(w * h); for (let y = 0; y < h; y++) { px.set(unpackBits(u8, q, counts[y], w), y * w); q += counts[y]; } }
        else if (comp === 2 || comp === 3) { px = await inflateZlib(u8.subarray(p, p + dataLen)); if (comp === 3) for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) px[y * w + x] = (px[y * w + x] + px[y * w + x - 1]) & 255; }
        else throw new Error('Kompresi PSD tidak dikenal: ' + comp);
        r.chan[c.id] = px;
      }
      p = start + c.len;
    }
  }
  // susun item (urutan file = bawah -> atas; folder: pembatas(3) ... folder(1/2))
  const items = [];
  for (const r of recs) {
    if (r.sect === 3) { items.push({ type: 'close' }); continue; }
    if (r.sect === 1 || r.sect === 2) { items.push({ type: 'open', name: r.name, visible: r.visible, opacity: r.opacity / 255, blend: BLEND_MAP[r.blend] || 'source-over', groupOpen: r.sect === 1 }); continue; }
    if (!r.w || !r.h) continue;
    const rgba = new Uint8ClampedArray(r.w * r.h * 4), R = r.chan[0], G = r.chan[1], B = r.chan[2], A = r.chan[-1];
    for (let i = 0; i < r.w * r.h; i++) { rgba[i * 4] = R ? R[i] : 0; rgba[i * 4 + 1] = G ? G[i] : 0; rgba[i * 4 + 2] = B ? B[i] : 0; rgba[i * 4 + 3] = A ? A[i] : 255; }
    items.push({ type: 'layer', name: r.name, x: r.left, y: r.top, w: r.w, h: r.h, opacity: r.opacity / 255, visible: r.visible, blend: BLEND_MAP[r.blend] || 'source-over', rgba, clip: !!r.clip });
  }
  return { width, height, items };
}
