/**
 * KOPE STUDIO - muxers.js : muxer MP4 (H.264 + AAC) dan WebM (VP8/VP9) minimal untuk keluaran WebCodecs,
 * plus encoder GIF (LZW + median-cut) yang bisa dijalankan di Web Worker.
 */

// ================= MP4 =================
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const str4 = (s) => [...s].map((c) => c.charCodeAt(0));
function box(type, ...parts) {
  const body = []; let len = 8;
  for (const p of parts) { const a = p instanceof Uint8Array ? p : Uint8Array.from(p); body.push(a); len += a.length; }
  const out = new Uint8Array(len); out.set([...u32(len), ...str4(type)], 0); let o = 8; for (const b of body) { out.set(b, o); o += b.length; } return out;
}
const full = (type, ver, flags, ...parts) => box(type, [ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts);
const cat = (...arrs) => { const n = arrs.reduce((s, a) => s + a.length, 0), o = new Uint8Array(n); let p = 0; for (const a of arrs) { o.set(a, p); p += a.length; } return o; };
const matrix = () => Uint8Array.from([...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)]);

export class Mp4Muxer {
  /** video: {width,height,fps,avcC(Uint8Array)}; audio (opsional): {sampleRate,channels,asc(Uint8Array)} */
  constructor(video, audio = null) { this.v = video; this.a = audio; this.vs = []; this.as = []; }
  addVideo(data, isKey, durTicks) { this.vs.push({ d: data, key: isKey, dur: durTicks }); }
  addAudio(data) { this.as.push({ d: data }); }
  _stbl(kind, offset) {
    const s = kind === 'v' ? this.vs : this.as; const sizes = s.map((x) => x.d.length);
    let stsd, stts, stss = new Uint8Array(0);
    if (kind === 'v') {
      const v = this.v;
      const avc1 = box('avc1', [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], u16(v.width), u16(v.height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(0x18), u16(0xffff), box('avcC', v.avcC));
      stsd = full('stsd', 0, 0, u32(1), avc1);
      const ents = []; let run = 0, last = null; for (const x of s) { if (x.dur === last) run++; else { if (last !== null) ents.push([run, last]); last = x.dur; run = 1; } } if (last !== null) ents.push([run, last]);
      stts = full('stts', 0, 0, u32(ents.length), ...ents.map(([c, d]) => [...u32(c), ...u32(d)]));
      const ks = []; s.forEach((x, i) => { if (x.key) ks.push(i + 1); }); stss = full('stss', 0, 0, u32(ks.length), ...ks.map(u32));
    } else {
      const a = this.a; const asc = a.asc;
      const esds = full('esds', 0, 0, [0x03, 23 + asc.length, 0, 1, 0, 0x04, 15 + asc.length, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, asc.length], asc, [0x06, 1, 0x02]);
      const mp4a = box('mp4a', [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], u16(a.channels), u16(16), u16(0), u16(0), u16(a.sampleRate), u16(0), esds);
      stsd = full('stsd', 0, 0, u32(1), mp4a); stts = full('stts', 0, 0, u32(1), u32(s.length), u32(1024));
    }
    const stsc = full('stsc', 0, 0, u32(1), u32(1), u32(s.length), u32(1)); const stsz = full('stsz', 0, 0, u32(0), u32(sizes.length), ...sizes.map(u32)); const stco = full('stco', 0, 0, u32(1), u32(offset));
    return box('stbl', stsd, stts, stss, stsc, stsz, stco);
  }
  _moov(voff, aoff) {
    const ts = 1000; const vticks = this.vs.reduce((q, x) => q + x.dur, 0); const vdurMs = Math.round((vticks / 90000) * 1000);
    const adurMs = this.a ? Math.round(((this.as.length * 1024) / this.a.sampleRate) * 1000) : 0; const dur = Math.max(vdurMs, adurMs);
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(ts), u32(dur), u32(0x10000), u16(0x100), u16(0), u32(0), u32(0), matrix(), new Uint8Array(24), u32(this.a ? 3 : 2));
    const trak = (id, kind) => {
      const isV = kind === 'v'; const mdurTs = isV ? this.vs.reduce((q, x) => q + x.dur, 0) : this.as.length * 1024; const mts = isV ? 90000 : this.a.sampleRate;
      const tkhd = full('tkhd', 0, 7, u32(0), u32(0), u32(id), u32(0), u32(isV ? vdurMs : adurMs), u32(0), u32(0), u16(0), u16(0), u16(isV ? 0 : 0x100), u16(0), matrix(), u32(isV ? this.v.width << 16 : 0), u32(isV ? this.v.height << 16 : 0));
      const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(mts), u32(mdurTs), u16(0x55c4), u16(0));
      const hdlr = full('hdlr', 0, 0, u32(0), str4(isV ? 'vide' : 'soun'), u32(0), u32(0), u32(0), [...str4(isV ? 'FiheraVideo' : 'FiheraAudio'), 0]);
      const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
      const mhd = isV ? full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)) : full('smhd', 0, 0, u16(0), u16(0));
      return box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', mhd, dinf, this._stbl(kind, isV ? voff : aoff))));
    };
    return box('moov', mvhd, trak(1, 'v'), ...(this.a ? [trak(2, 'a')] : []));
  }
  finish() {
    const ftyp = box('ftyp', str4('isom'), u32(512), str4('isom'), str4('iso2'), str4('avc1'), str4('mp41'));
    const vlen = this.vs.reduce((q, x) => q + x.d.length, 0); const m0 = this._moov(0, 0); const base = ftyp.length + m0.length + 8;
    const moov = this._moov(base, base + vlen);
    const mdat = cat(Uint8Array.from([...u32(8 + vlen + this.as.reduce((q, x) => q + x.d.length, 0)), ...str4('mdat')]), ...this.vs.map((x) => x.d), ...this.as.map((x) => x.d));
    return new Blob([ftyp, moov, mdat], { type: 'video/mp4' });
  }
}

// ================= WebM =================
function vint(n) { // ukuran EBML 8 byte
  const o = new Uint8Array(8); o[0] = 1; let v = BigInt(n); for (let i = 7; i >= 1; i--) { o[i] = Number(v & 255n); v >>= 8n; } return o;
}
const idBytes = (id) => { const a = []; let n = id; while (n > 0) { a.unshift(n & 255); n = Math.floor(n / 256); } return Uint8Array.from(a); };
const el = (id, ...parts) => { const p = cat(...parts.map((x) => (x instanceof Uint8Array ? x : Uint8Array.from(x)))); return cat(idBytes(id), vint(p.length), p); };
const uint = (n) => { const a = []; do { a.unshift(n & 255); n = Math.floor(n / 256); } while (n > 0); return Uint8Array.from(a); };
const f64 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return b; };
export class WebmMuxer {
  constructor({ width, height, codec = 'V_VP9', fps = 24 }) { this.w = width; this.h = height; this.codec = codec; this.frames = []; this.fps = fps; }
  add(data, tsMs, isKey) { this.frames.push({ d: data, t: Math.round(tsMs), key: isKey }); }
  finish() {
    const last = this.frames[this.frames.length - 1]; const duration = last ? last.t + 1000 / this.fps : 0;
    const ebml = el(0x1a45dfa3, el(0x4286, uint(1)), el(0x42f7, uint(1)), el(0x42f2, uint(4)), el(0x42f3, uint(8)), el(0x4282, [...str4('webm')]), el(0x4287, uint(4)), el(0x4285, uint(2)));
    const info = el(0x1549a966, el(0x2ad7b1, uint(1000000)), el(0x4489, f64(duration)), el(0x4d80, [...str4('FIHERA STUDIO')]), el(0x5741, [...str4('FIHERA STUDIO')]));
    const tracks = el(0x1654ae6b, el(0xae, el(0xd7, uint(1)), el(0x73c5, uint(1)), el(0x83, uint(1)), el(0x86, [...str4(this.codec)]), el(0xe0, el(0xb0, uint(this.w)), el(0xba, uint(this.h)))));
    const clusters = []; let i = 0;
    while (i < this.frames.length) {
      const t0 = this.frames[i].t; const blocks = [];
      while (i < this.frames.length && (blocks.length === 0 || (this.frames[i].t - t0 < 5000 && !(this.frames[i].key && blocks.length > 0)))) { const f = this.frames[i]; const rel = f.t - t0; blocks.push(el(0xa3, [0x81, (rel >> 8) & 255, rel & 255, f.key ? 0x80 : 0], f.d)); i++; }
      clusters.push(el(0x1f43b675, el(0xe7, uint(t0)), ...blocks));
    }
    const seg = el(0x18538067, info, tracks, ...clusters);
    return new Blob([ebml, seg], { type: 'video/webm' });
  }
}

// ================= GIF =================
/** Pabrik encoder GIF; mandiri (tanpa referensi luar) sehingga dapat di-stringify untuk Web Worker. */
export function makeGifEncoder() {
  return class GifEncoder {
    constructor(w, h, { loop = 0, transparent = false } = {}) { this.w = w; this.h = h; this.out = []; this.transparent = transparent; this.err = 0; this.n = 0; this.head(loop); }
    byte(b) { this.out.push(b); }
    word(v) { this.out.push(v & 255, (v >> 8) & 255); }
    head(loop) { for (const c of 'GIF89a') this.byte(c.charCodeAt(0)); this.word(this.w); this.word(this.h); this.byte(0x70); this.byte(0); this.byte(0); this.byte(0x21); this.byte(0xff); this.byte(11); for (const c of 'NETSCAPE2.0') this.byte(c.charCodeAt(0)); this.byte(3); this.byte(1); this.word(loop); this.byte(0); }
    /** median-cut pada histogram RGB555 -> {pal:Uint8Array(768), lut:Uint8Array(32768)} */
    quantize(rgba) {
      const hist = new Uint32Array(32768); const tr = this.transparent;
      for (let i = 0; i < rgba.length; i += 4) { if (tr && rgba[i + 3] < 128) continue; hist[((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)]++; }
      let cols = []; for (let k = 0; k < 32768; k++) if (hist[k]) cols.push(k);
      const maxC = tr ? 255 : 256; let boxes = [cols];
      const rng = (bx) => { let r0 = 31, r1 = 0, g0 = 31, g1 = 0, b0 = 31, b1 = 0; for (const k of bx) { const r = k >> 10, g = (k >> 5) & 31, b = k & 31; if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (b < b0) b0 = b; if (b > b1) b1 = b; } return [r1 - r0, g1 - g0, b1 - b0]; };
      while (boxes.length < maxC) {
        let bi = -1, best = 0; for (let i = 0; i < boxes.length; i++) { if (boxes[i].length < 2) continue; const r = rng(boxes[i]); const sc = Math.max(...r) * Math.sqrt(boxes[i].length); if (sc > best) { best = sc; bi = i; } }
        if (bi < 0) break; const bx = boxes[bi]; const r = rng(bx); const ch = r[0] >= r[1] && r[0] >= r[2] ? 0 : r[1] >= r[2] ? 1 : 2; const key = (k) => (ch === 0 ? k >> 10 : ch === 1 ? (k >> 5) & 31 : k & 31);
        bx.sort((a, b) => key(a) - key(b)); let tot = 0; for (const k of bx) tot += hist[k]; let acc = 0, cut = 1; for (let i = 0; i < bx.length; i++) { acc += hist[bx[i]]; if (acc >= tot / 2) { cut = Math.min(bx.length - 1, Math.max(1, i + 1)); break; } }
        boxes.splice(bi, 1, bx.slice(0, cut), bx.slice(cut));
      }
      const pal = new Uint8Array(768), lut = new Uint8Array(32768); const off = tr ? 1 : 0;
      boxes.forEach((bx, i) => { let r = 0, g = 0, b = 0, w = 0; for (const k of bx) { const c = hist[k]; r += (k >> 10) * c; g += ((k >> 5) & 31) * c; b += (k & 31) * c; w += c; } w = w || 1; const idx = i + off; pal[idx * 3] = Math.round((r / w) * 8 + 4); pal[idx * 3 + 1] = Math.round((g / w) * 8 + 4); pal[idx * 3 + 2] = Math.round((b / w) * 8 + 4); for (const k of bx) lut[k] = idx; });
      // warna yang tidak ada di histogram -> terdekat (hanya perlu bila dipakai; semua piksel frame ada di hist)
      return { pal, lut, n: boxes.length + off };
    }
    addFrame(rgba, fps) {
      const { pal, lut } = this.quantize(rgba); const tr = this.transparent; const px = new Uint8Array(this.w * this.h);
      for (let i = 0, p = 0; i < rgba.length; i += 4, p++) px[p] = tr && rgba[i + 3] < 128 ? 0 : lut[((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)];
      const exact = 100 / fps + this.err; const delay = Math.max(2, Math.round(exact)); this.err = exact - delay;
      this.byte(0x21); this.byte(0xf9); this.byte(4); this.byte(tr ? 0x09 : 0x04); this.word(delay); this.byte(0); this.byte(0);
      this.byte(0x2c); this.word(0); this.word(0); this.word(this.w); this.word(this.h); this.byte(0x87); for (let i = 0; i < 768; i++) this.byte(pal[i]);
      this.lzw(px); this.n++;
    }
    lzw(px) {
      const min = 8; this.byte(min); const clear = 256, eoi = 257; let size = 9, next = 258; let dict = new Map(); const buf = []; let cur = 0, bits = 0;
      const emit = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { buf.push(cur & 255); cur >>>= 8; bits -= 8; } };
      emit(clear); let prefix = px[0];
      for (let i = 1; i < px.length; i++) {
        const k = px[i], key = (prefix << 8) | k; const v = dict.get(key);
        if (v !== undefined) prefix = v;
        else { emit(prefix); if (next < 4096) { dict.set(key, next++); if (next - 1 === (1 << size) && size < 12) size++; } else { emit(clear); dict = new Map(); size = 9; next = 258; } prefix = k; }
      }
      emit(prefix); emit(eoi); if (bits > 0) buf.push(cur & 255);
      for (let i = 0; i < buf.length; i += 255) { const n = Math.min(255, buf.length - i); this.byte(n); for (let j = 0; j < n; j++) this.byte(buf[i + j]); } this.byte(0);
    }
    finish() { this.byte(0x3b); return new Uint8Array(this.out); }
  };
}
export const gifWorkerSource = () => `const makeGifEncoder=(${makeGifEncoder.toString()});let enc=null;onmessage=(e)=>{const m=e.data;if(m.t==='init'){enc=new (makeGifEncoder())(m.w,m.h,{transparent:m.transparent});postMessage({t:'ready'});}else if(m.t==='frame'){enc.addFrame(new Uint8ClampedArray(m.buf),m.fps);postMessage({t:'ack'});}else if(m.t==='done'){const o=enc.finish();postMessage({t:'done',buf:o.buffer},[o.buffer]);}};`;
