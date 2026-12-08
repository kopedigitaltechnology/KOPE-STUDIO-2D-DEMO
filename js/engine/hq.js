/**
 * KOPE STUDIO - hq.js : mesin render mutu tinggi (sambungan DOM untuk renderq / softraster / meshrefine).
 *  - drawMeshHQ : menggambar layer mesh dengan mesh yang dihaluskan; mesin 'soft' = rasterizer perangkat lunak buatan sendiri,
 *                 mesin 'canvas' = jalur segitiga kanvas (dengan mesh ter-refine).
 *  - createHQ   : render satu frame dengan banyak lintasan jitter (anti-alias sub-piksel + motion blur sub-frame),
 *                 diakumulasi float lalu di-resolve (sharpen, filmic, dither).
 * Dipakai hanya bila opts.q diberikan (ekspor/render HQ). Pratinjau biasa tidak berubah.
 */
import { M, makeCanvas } from '../core/util.js';
import { refinedFor, adaptiveLevels } from './meshrefine.js';
import { buildMips, createLayerBuffer, meshBounds, rasterMesh, flatten } from './softraster.js';
import { Accum, jitterOffsets, timeOffsets } from './renderq.js';

// ---------- tekstur (cache per sumber; sesi baru = cache lama tak dipakai) ----------
let epoch = 1; const texCache = new WeakMap();
/** panggil di awal tiap ekspor/render HQ agar piksel layer raster yang berubah terbaca ulang */
export function hqSession() { epoch++; }
const MAX_TEX_PX = 36e6;
export function textureFor(src) {
  const c = texCache.get(src); if (c && c.epoch === epoch) return c.tex;
  const w = src.naturalWidth || src.videoWidth || src.width, h = src.naturalHeight || src.videoHeight || src.height;
  if (!w || !h || w * h > MAX_TEX_PX) return null;
  const cv = makeCanvas(w, h), cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(src, 0, 0);
  const tex = buildMips(cx.getImageData(0, 0, w, h).data, w, h); texCache.set(src, { epoch, tex }); return tex;
}
let scratch = null;
const scratchCanvas = (w, h) => { if (!scratch || scratch.width < w || scratch.height < h) scratch = makeCanvas(Math.max(w, scratch ? scratch.width : 0), Math.max(h, scratch ? scratch.height : 0)); return scratch; };

/** pilih mesin untuk profil efektif q: 'soft' | 'canvas' */
export function engineOf(q) { return q.engine === 'canvas' ? 'canvas' : q.engine === 'soft' || q.refine > 0 ? 'soft' : 'canvas'; }

/** @returns true bila sudah digambar (false → pemanggil memakai jalur lama) */
export function drawMeshHQ(R, ctx, l, src) {
  const q = R.opts.q, m = l.mesh; if (!q || !m || !m.v || !m.t || !m.t.length) return false;
  const B = M.mul(R.base, R.xf.space(l.id)), lv = adaptiveLevels(m, M.scaleOf(B)[0], q.edge || 14, q.refine | 0);
  const rf = refinedFor(m, lv, q.wsmooth | 0), mesh = rf ? rf.mesh : m;
  const P = R.xf.meshVerts(l.id, mesh), n = P.length >> 1, D = new Float32Array(P.length);
  for (let i = 0; i < n; i++) { const x = P[2 * i], y = P[2 * i + 1]; D[2 * i] = B[0] * x + B[2] * y + B[4]; D[2 * i + 1] = B[1] * x + B[3] * y + B[5]; }
  if (engineOf(q) === 'soft') {
    const tex = textureFor(src); if (!tex) return false;
    const bb = meshBounds(D, mesh.t, R.w, R.h, 1); if (!bb) return true;
    const buf = createLayerBuffer(bb.x0, bb.y0, bb.w, bb.h);
    rasterMesh(buf, tex, D, mesh.v, mesh.t, { samples: q.passes > 1 ? 4 : 8, cubic: true, lodBias: q.mipBias || 0 });
    const sc = scratchCanvas(bb.w, bb.h), sx = sc.getContext('2d'); sx.setTransform(1, 0, 0, 1, 0, 0); sx.clearRect(0, 0, bb.w, bb.h);
    sx.putImageData(new ImageData(flatten(buf), bb.w, bb.h), 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(sc, 0, 0, bb.w, bb.h, bb.x0, bb.y0, bb.w, bb.h); ctx.restore();
    return true;
  }
  // mesin kanvas dengan mesh ter-refine (jalur segitiga seperti semula)
  const v = mesh.v, t = mesh.t;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const s0x = v[2 * a], s0y = v[2 * a + 1], s1x = v[2 * b], s1y = v[2 * b + 1], s2x = v[2 * c], s2y = v[2 * c + 1];
    const d0x = D[2 * a], d0y = D[2 * a + 1], d1x = D[2 * b], d1y = D[2 * b + 1], d2x = D[2 * c], d2y = D[2 * c + 1];
    const den = s0x * (s1y - s2y) + s1x * (s2y - s0y) + s2x * (s0y - s1y); if (Math.abs(den) < 1e-9) continue;
    const A = (d0x * (s1y - s2y) + d1x * (s2y - s0y) + d2x * (s0y - s1y)) / den, Bc = (d0y * (s1y - s2y) + d1y * (s2y - s0y) + d2y * (s0y - s1y)) / den;
    const C = (d0x * (s2x - s1x) + d1x * (s0x - s2x) + d2x * (s1x - s0x)) / den, Dd = (d0y * (s2x - s1x) + d1y * (s0x - s2x) + d2y * (s1x - s0x)) / den;
    const E = (d0x * (s1x * s2y - s2x * s1y) + d1x * (s2x * s0y - s0x * s2y) + d2x * (s0x * s1y - s1x * s0y)) / den, Fv = (d0y * (s1x * s2y - s2x * s1y) + d1y * (s2x * s0y - s0x * s2y) + d2y * (s0x * s1y - s1x * s0y)) / den;
    const cx = (d0x + d1x + d2x) / 3, cy = (d0y + d1y + d2y) / 3, ex = (x, y) => { const dx = x - cx, dy = y - cy, dl = Math.hypot(dx, dy) || 1; return [x + (dx / dl) * 0.6, y + (dy / dl) * 0.6]; };
    const q0 = ex(d0x, d0y), q1 = ex(d1x, d1y), q2 = ex(d2x, d2y);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.lineTo(q2[0], q2[1]); ctx.closePath(); ctx.clip();
    ctx.setTransform(A, Bc, C, Dd, E, Fv); ctx.drawImage(src, 0, 0); ctx.restore();
  }
  return true;
}

// ---------- render banyak lintasan ----------
/**
 * @param plan hasil planRender (w,h,passes,accum,profile). @returns {render(ctx, frame, draw, fillBg, seed)}
 * draw(c2d, frameFloat, jx, jy) menggambar SATU lintasan; jx/jy = offset sub-piksel (piksel) yang harus ditambahkan ke matriks dasar.
 */
export function createHQ(W, H, plan) {
  const n = Math.max(1, plan.passes | 0), J = jitterOffsets(n), T = timeOffsets(n, plan.profile.shutter);
  const tmp = n > 1 ? makeCanvas(W, H) : null, tctx = tmp ? tmp.getContext('2d', { willReadFrequently: plan.accum === 'float' }) : null;
  const acc = n > 1 && plan.accum === 'float' ? new Accum(W, H) : null, out = acc ? new ImageData(W, H) : null, pr = plan.profile;
  const fill = (c, bg) => { if (bg) { c.fillStyle = bg; c.fillRect(0, 0, W, H); } };
  return {
    passes: n, accum: acc ? 'float' : n > 1 ? 'canvas' : 'none',
    render(ctx, frame, draw, fillBg = null, seed = 0) {
      hqSession();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      if (n <= 1) { fill(ctx, fillBg); draw(ctx, frame, 0, 0); return ctx.canvas; }
      if (acc) { acc.buf.fill(0); acc.n = 0; }
      for (let i = 0; i < n; i++) {
        tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, W, H); fill(tctx, fillBg);
        draw(tctx, Math.max(0, frame + T[i]), J[i][0], J[i][1]);
        if (acc) acc.add(tctx.getImageData(0, 0, W, H).data);
        else { ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(tmp, 0, 0); ctx.globalAlpha = 1; }
      }
      if (acc) { acc.resolve(out.data, { sharpen: pr.sharpen, tone: pr.tone, dither: pr.dither, seed }); ctx.putImageData(out, 0, 0); }
      return ctx.canvas;
    },
  };
}
