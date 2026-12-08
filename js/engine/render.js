/**
 * KOPE STUDIO - render.js : Rendering engine (Canvas 2D).
 * Kompositor layer: transform dunia, mesh/skinning, vektor, teks, partikel, efek, mask, matte, clipping, adjustment layer,
 * kamera (zoom/rotasi/follow/shake/parallax) dan transisi antar scene.
 */
import { sceneLen } from '../core/duration.js';
import { M, clamp, lerp, rad, rgba, hexToRgb, rng, noise1, makeCanvas } from '../core/util.js';
import { layerDrawable } from '../core/app.js';
import { isContainer } from '../core/model.js';
import { evaluateScene } from './anim.js';
import { makeXform, textBlock, worldBBox } from './layers.js';
import { buildPath2D } from './paths.js';
import { BufferPool, FX, drawBlurred, FILTER_OK } from './effects.js';
import { drawMeshHQ } from './hq.js';

export const pool = new BufferPool();
const ID = [1, 0, 0, 1, 0, 0];

// ---------- kamera ----------
export function camMatrix(pw, ph, c, p = 1) {
  const cx = lerp(pw / 2, c.x, p), cy = lerp(ph / 2, c.y, p), z = Math.max(0.01, lerp(1, c.zoom, p)), r = c.rot * p;
  return M.mul(M.translate(pw / 2, ph / 2), M.mul(M.scale(z, z), M.mul(M.rotate(-r), M.translate(-cx, -cy))));
}
export function cameraState(scene, anim, frame, fps, pw, ph) {
  const c = scene.camera, g = (k) => anim?.[`cam.${k}`] ?? c[k];
  let x = g('x'), y = g('y');
  if (c.follow && scene.layers[c.follow]) {
    const lag = Math.min(24, Math.round(c.followLag || 0)); let sx = 0, sy = 0, sw = 0;
    for (let j = 0; j <= lag; j++) {
      const fr = Math.max(0, frame - j); const a = j === 0 ? anim : evaluateScene(scene, fr);
      const w = makeXform(scene, a, null).world(c.follow); const k = Math.pow(0.82, j); sx += w[4] * k; sy += w[5] * k; sw += k;
    }
    x = sx / sw + (c.followOffX || 0); y = sy / sw + (c.followOffY || 0);
  }
  let rot = g('rot'); const amp = g('shake');
  if (amp > 0) { const t = (frame / fps) * (c.shakeFreq || 6), s = c.shakeSeed || 1; x += noise1(t, s) * amp; y += noise1(t + 71, s + 1) * amp; rot += noise1(t + 143, s + 2) * amp * 0.05; }
  return { x, y, zoom: Math.max(0.01, g('zoom')), rot, enabled: c.enabled !== false };
}

// ---------- API utama ----------
/**
 * @param target {ctx,w,h} konteks tujuan (piksel)
 * @param o {base, cameraView, anim, transparent, noBg, clipFrame, skip:Set, onlyIds:Set, project}
 */
export function renderScene(target, scene, frame, o) {
  const { ctx, w, h } = target; const pw = o.pw, ph = o.ph, fps = o.fps;
  pool.resize(w, h);
  const anim = o.anim || evaluateScene(scene, frame);
  const camera = cameraState(scene, anim, frame, fps, pw, ph);
  const useCam = o.cameraView && camera.enabled;
  const F = camMatrix(pw, ph, camera), base = o.base;
  const camBase = useCam ? M.mul(base, F) : base;
  const xf = makeXform(scene, anim, useCam ? { F, Fp: (p) => camMatrix(pw, ph, camera, p) } : null);
  const root = pool.get();
  const R = { scene, xf, anim, base: camBase, scale: M.scaleOf(camBase)[0], frame, fps, pw, ph, w, h, opts: o, F, useCam };
  if (!o.transparent && !o.noBg) drawBackground(root.ctx, scene, base, pw, ph, o.cameraView && !useCam ? null : null);
  drawContainer(R, root.ctx, scene.root);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (o.clipFrame) { ctx.beginPath(); const p = [M.pt(base, 0, 0), M.pt(base, pw, 0), M.pt(base, pw, ph), M.pt(base, 0, ph)]; ctx.moveTo(...p[0]); for (let i = 1; i < 4; i++) ctx.lineTo(...p[i]); ctx.closePath(); ctx.clip(); }
  ctx.drawImage(root.canvas, 0, 0); ctx.restore(); pool.release(root);
  return { anim, camera, xf, F };
}
function drawBackground(ctx, scene, base, pw, ph) {
  const bg = scene.background; if (!bg || bg.mode === 'transparent') return;
  ctx.save(); ctx.setTransform(...base);
  if (bg.mode === 'gradient') { const a = rad(bg.angle || 90), r = Math.hypot(pw, ph) / 2, g = ctx.createLinearGradient(pw / 2 - Math.cos(a) * r, ph / 2 - Math.sin(a) * r, pw / 2 + Math.cos(a) * r, ph / 2 + Math.sin(a) * r); g.addColorStop(0, bg.color); g.addColorStop(1, bg.color2); ctx.fillStyle = g; }
  else ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, pw, ph); ctx.restore();
}

// ---------- kontainer & layer ----------
function activeFx(R, l) { return (l.fx || []).filter((f) => f.enabled !== false && FX[f.type]); }
function drawContainer(R, ctx, ids) {
  const L = R.scene.layers;
  for (let i = 0; i < ids.length; i++) {
    const l = L[ids[i]]; if (!l || !l.visible) continue;
    if (R.opts.skip && R.opts.skip.has(l.id)) continue;
    if (l.isMatte) continue;
    const clipped = [];
    while (i + 1 < ids.length && L[ids[i + 1]]?.clip && L[ids[i + 1]].visible && !L[ids[i + 1]].isMatte && L[ids[i + 1]].kind !== 'adjustment') { clipped.push(L[ids[i + 1]]); i++; }
    if (l.kind === 'adjustment') { drawAdjustment(R, ctx, l); continue; }
    drawLayer(R, ctx, l, clipped);
  }
}
function drawLayer(R, ctx, l, clipped) {
  const op = R.xf.val(l, 'opacity'); if (op <= 0.001) return;
  const fxs = activeFx(R, l);
  const iso = clipped.length || fxs.length || l.mask?.shape || l.matte || (isContainer(l) && (op < 1 || l.blend !== 'source-over'));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!iso) { ctx.globalAlpha = op; ctx.globalCompositeOperation = l.blend; contentInto(R, ctx, l); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; return; }
  let buf = layerBuffer(R, l);
  if (clipped.length) {
    const comp = pool.get(); comp.ctx.drawImage(buf.canvas, 0, 0);
    for (const c of clipped) {
      const cb = layerBuffer(R, c); cb.ctx.globalCompositeOperation = 'destination-in'; cb.ctx.drawImage(buf.canvas, 0, 0); cb.ctx.globalCompositeOperation = 'source-over';
      comp.ctx.globalAlpha = R.xf.val(c, 'opacity'); comp.ctx.globalCompositeOperation = c.blend === 'source-over' ? 'source-atop' : c.blend; comp.ctx.drawImage(cb.canvas, 0, 0); comp.ctx.globalAlpha = 1; comp.ctx.globalCompositeOperation = 'source-over'; pool.release(cb);
    }
    pool.release(buf); buf = comp;
  }
  ctx.globalAlpha = op; ctx.globalCompositeOperation = l.blend; ctx.drawImage(buf.canvas, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; pool.release(buf);
}
/** konten layer + efek + mask + matte, tanpa opasitas/blend */
function layerBuffer(R, l, asMatte = false) {
  let buf = pool.get(); contentInto(R, buf.ctx, l);
  const fxs = activeFx(R, l);
  if (fxs.length) {
    const env = { pool, scale: R.scale, frame: R.frame, fps: R.fps };
    const bb = fxBBox(R, l); if (bb) { env.bbox = bb; env.warpCenter = { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 }; }
    for (const fx of fxs) { const p = {}; for (const d of FX[fx.type].params) p[d.k] = R.anim[`${l.id}.fx.${fx.id}.${d.k}`] ?? fx.params[d.k] ?? d.def; buf = FX[fx.type].apply(buf, p, env) || buf; }
  }
  if (l.mask?.shape) applyPathMask(R, buf, l);
  if (l.matte && R.scene.layers[l.matte.layer]) applyMatte(R, buf, l);
  return buf;
}
function fxBBox(R, l) {
  try { const b = worldBBox(R.scene, R.xf, l.id); if (b.empty) return null; const pts = [M.pt(R.base, b.x, b.y), M.pt(R.base, b.x + b.w, b.y), M.pt(R.base, b.x + b.w, b.y + b.h), M.pt(R.base, b.x, b.y + b.h)]; const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; } catch { return null; }
}
function applyPathMask(R, buf, l) {
  const m = l.mask; const t = pool.get(); t.ctx.setTransform(...M.mul(R.base, R.xf.world(l.id))); t.ctx.fillStyle = '#fff'; t.ctx.fill(buildPath2D(m.shape)); t.ctx.setTransform(1, 0, 0, 1, 0, 0);
  let mk = t; if (m.feather > 0) { const t2 = pool.get(); drawBlurred(t2, t.canvas, m.feather * R.scale, { pool }); pool.release(t); mk = t2; }
  buf.ctx.setTransform(1, 0, 0, 1, 0, 0); buf.ctx.globalCompositeOperation = m.invert ? 'destination-out' : 'destination-in'; buf.ctx.drawImage(mk.canvas, 0, 0); buf.ctx.globalCompositeOperation = 'source-over'; pool.release(mk);
}
function applyMatte(R, buf, l) {
  const ml = R.scene.layers[l.matte.layer]; const mb = layerBuffer(R, ml, true); const mode = l.matte.mode || 'alpha';
  if (mode.includes('luma')) { const W = pool.w, H = pool.h; const id = mb.ctx.getImageData(0, 0, W, H), d = id.data; for (let i = 0; i < d.length; i += 4) { const lu = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * (d[i + 3] / 255); d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = lu; } mb.ctx.putImageData(id, 0, 0); }
  buf.ctx.setTransform(1, 0, 0, 1, 0, 0); buf.ctx.globalCompositeOperation = mode.startsWith('inv') ? 'destination-out' : 'destination-in'; buf.ctx.drawImage(mb.canvas, 0, 0); buf.ctx.globalCompositeOperation = 'source-over'; pool.release(mb);
}
function drawAdjustment(R, ctx, l) {
  const op = R.xf.val(l, 'opacity'); if (op <= 0.001) return; const fxs = activeFx(R, l); if (!fxs.length) return;
  let buf = pool.get(); buf.ctx.drawImage(ctx.canvas, 0, 0);
  const env = { pool, scale: R.scale, frame: R.frame, fps: R.fps, bbox: { x: 0, y: 0, w: pool.w, h: pool.h } };
  for (const fx of fxs) { const p = {}; for (const d of FX[fx.type].params) p[d.k] = R.anim[`${l.id}.fx.${fx.id}.${d.k}`] ?? fx.params[d.k] ?? d.def; buf = FX[fx.type].apply(buf, p, env) || buf; }
  if (l.mask?.shape) applyPathMask(R, buf, l);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (op >= 0.999 && l.blend === 'source-over') { ctx.globalCompositeOperation = 'copy'; ctx.drawImage(buf.canvas, 0, 0); ctx.globalCompositeOperation = 'source-over'; }
  else { ctx.globalAlpha = op; ctx.globalCompositeOperation = l.blend; ctx.drawImage(buf.canvas, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
  pool.release(buf);
}
function contentInto(R, ctx, l) {
  switch (l.kind) {
    case 'group': case 'armature': drawContainer(R, ctx, l.children); break;
    case 'image': case 'raster': drawBitmap(R, ctx, l); break;
    case 'vector': drawVector(R, ctx, l); break;
    case 'text': drawText(R, ctx, l); break;
    case 'particles': drawParticles(R, ctx, l); break;
    default: break;
  }
}

// ---------- bitmap & mesh ----------
function drawBitmap(R, ctx, l) {
  const src = layerDrawable(l, R.xf.val(l, 'variant')); if (!src) return;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (l.mesh && l.mesh.v && l.mesh.t && l.mesh.t.length) { drawMesh(R, ctx, l, src); return; }
  ctx.setTransform(...M.mul(R.base, R.xf.world(l.id))); ctx.drawImage(src, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
function drawMesh(R, ctx, l, src) {
  // mutu HD/Smooth/HDR (opts.q): mesh dihaluskan + rasterizer perangkat lunak. Tanpa opts.q → jalur lama di bawah, tidak berubah.
  if (R.opts.q && drawMeshHQ(R, ctx, l, src)) return;
  const m = l.mesh, P = R.xf.meshVerts(l.id), B = M.mul(R.base, R.xf.space(l.id)), v = m.v, t = m.t;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const s0x = v[2 * a], s0y = v[2 * a + 1], s1x = v[2 * b], s1y = v[2 * b + 1], s2x = v[2 * c], s2y = v[2 * c + 1];
    const d0x = P[2 * a], d0y = P[2 * a + 1], d1x = P[2 * b], d1y = P[2 * b + 1], d2x = P[2 * c], d2y = P[2 * c + 1];
    const den = s0x * (s1y - s2y) + s1x * (s2y - s0y) + s2x * (s0y - s1y); if (Math.abs(den) < 1e-9) continue;
    const A = (d0x * (s1y - s2y) + d1x * (s2y - s0y) + d2x * (s0y - s1y)) / den, Bc = (d0y * (s1y - s2y) + d1y * (s2y - s0y) + d2y * (s0y - s1y)) / den;
    const C = (d0x * (s2x - s1x) + d1x * (s0x - s2x) + d2x * (s1x - s0x)) / den, D = (d0y * (s2x - s1x) + d1y * (s0x - s2x) + d2y * (s1x - s0x)) / den;
    const E = (d0x * (s1x * s2y - s2x * s1y) + d1x * (s2x * s0y - s0x * s2y) + d2x * (s0x * s1y - s1x * s0y)) / den, Fv = (d0y * (s1x * s2y - s2x * s1y) + d1y * (s2x * s0y - s0x * s2y) + d2y * (s0x * s1y - s1x * s0y)) / den;
    // segitiga tujuan dalam piksel, diperluas ~0.7px agar tak ada celah
    const p0 = M.pt(B, d0x, d0y), p1 = M.pt(B, d1x, d1y), p2 = M.pt(B, d2x, d2y), cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
    const ex = (p) => { const dx = p[0] - cx, dy = p[1] - cy, d = Math.hypot(dx, dy) || 1; return [p[0] + (dx / d) * 0.8, p[1] + (dy / d) * 0.8]; };
    const q0 = ex(p0), q1 = ex(p1), q2 = ex(p2);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.lineTo(q2[0], q2[1]); ctx.closePath(); ctx.clip();
    ctx.setTransform(...M.mul(B, [A, Bc, C, D, E, Fv])); ctx.drawImage(src, 0, 0); ctx.restore();
  }
}

// ---------- vektor, teks, partikel ----------
function paintOf(ctx, f) {
  if (!f || f.type === 'none') return null;
  if (f.type === 'solid') return f.color;
  let g;
  if (f.type === 'radial') g = ctx.createRadialGradient(f.x1, f.y1, 0, f.x1, f.y1, Math.max(1, Math.hypot(f.x2 - f.x1, f.y2 - f.y1)));
  else g = ctx.createLinearGradient(f.x1, f.y1, f.x2, f.y2);
  for (const s of f.stops) g.addColorStop(clamp(s.o, 0, 1), s.c); return g;
}
function drawVector(R, ctx, l) {
  ctx.setTransform(...M.mul(R.base, R.xf.world(l.id)));
  for (const s of l.shapes) {
    if (!s.nodes.length) continue; const p = buildPath2D(s);
    const fill = s.closed || true ? paintOf(ctx, s.fill) : null;
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (s.stroke && s.stroke.width > 0) { ctx.strokeStyle = s.stroke.color; ctx.lineWidth = s.stroke.width; ctx.lineCap = s.stroke.cap || 'round'; ctx.lineJoin = s.stroke.join || 'round'; ctx.setLineDash(s.stroke.dash > 0 ? [s.stroke.dash, s.stroke.dash] : []); ctx.stroke(p); ctx.setLineDash([]); }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
function drawText(R, ctx, l) {
  const t = textBlock(l); ctx.setTransform(...M.mul(R.base, R.xf.world(l.id)));
  ctx.font = `${l.italic ? 'italic ' : ''}${l.weight} ${l.size}px ${l.font}`; ctx.textAlign = l.align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  t.lines.forEach((ln, i) => { const y = -t.h / 2 + t.lh / 2 + i * t.lh; if (l.strokeWidth > 0) { ctx.lineWidth = l.strokeWidth; ctx.strokeStyle = l.strokeColor; ctx.strokeText(ln, 0, y); } ctx.fillStyle = l.fill; ctx.fillText(ln, 0, y); });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
const lerpCol = (a, b, t) => { const A = hexToRgb(a), B = hexToRgb(b); return [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]; };
export function drawParticles(R, ctx, l) {
  const E = { ...l.emitter }; for (const k in E) { const v = R.anim[`${l.id}.p.${k}`]; if (v !== undefined) E[k] = v; }
  const t = R.frame / R.fps + (E.prewarm || 0), maxLife = E.life + E.lifeVar;
  const n1 = Math.floor(t * E.rate), n0 = Math.max(0, Math.floor((t - maxLife) * E.rate));
  ctx.setTransform(...M.mul(R.base, R.xf.world(l.id))); if (E.glow) ctx.globalCompositeOperation = 'lighter';
  for (let n = n0; n <= n1 && n - n0 < (E.max || 400); n++) {
    const rg = rng((E.seed * 7919 + n * 104729) | 0); const life = Math.max(0.05, E.life + (rg() * 2 - 1) * E.lifeVar), age = t - n / E.rate; if (age < 0 || age > life) continue;
    const sp = Math.max(0, E.speed + (rg() * 2 - 1) * E.speedVar), an = rad(E.angle + (rg() - 0.5) * E.spread), u = age / life;
    const x = (E.w ? (rg() - 0.5) * E.w : 0) + Math.cos(an) * sp * age, y = (E.h ? (rg() - 0.5) * E.h : 0) + Math.sin(an) * sp * age + 0.5 * E.gravity * age * age;
    const sz = lerp(E.size, E.sizeEnd, u), al = clamp(lerp(E.alpha, E.alphaEnd, u), 0, 1), c = lerpCol(E.color, E.colorEnd, u);
    ctx.globalAlpha = al; ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    if (E.shape === 'square') ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz); else { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, sz / 2), 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------- urutan scene & transisi ----------
export function sceneSequence(project) {
  const out = []; let start = 0;
  project.scenes.forEach((s, i) => {
    const next = project.scenes[i + 1]; const d = next && s.transition.type !== 'none' ? Math.min(s.transition.duration, sceneLen(s) - 1, sceneLen(next) - 1) : 0;
    out.push({ scene: s, start, len: sceneLen(s), overlap: Math.max(0, d), type: s.transition.type });
    start += sceneLen(s) - Math.max(0, d);
  });
  return { items: out, total: out.length ? out[out.length - 1].start + out[out.length - 1].len : 0 };
}
export function renderProjectFrame(project, seq, T, target, o) {
  const items = seq.items; const cur = items.filter((it) => T >= it.start && T < it.start + it.len);
  if (!cur.length) return;
  const mk = (it, f) => { const b = pool.get(); renderScene({ ctx: b.ctx, w: target.w, h: target.h }, it.scene, f, o); return b; };
  if (cur.length === 1) { const it = cur[0]; renderScene(target, it.scene, T - it.start, o); return; }
  const A = cur[0], Bn = cur[1]; const t = clamp((T - Bn.start + 0.5) / Math.max(1, A.overlap), 0, 1);
  const ba = mk(A, T - A.start), bb = mk(Bn, T - Bn.start);
  composeTransition(target.ctx, target.w, target.h, ba.canvas, bb.canvas, A.type, t);
  pool.release(ba); pool.release(bb);
}
export function composeTransition(ctx, W, H, a, b, type, t) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  switch (type) {
    case 'slide': ctx.drawImage(a, -t * W, 0); ctx.drawImage(b, (1 - t) * W, 0); break;
    case 'slideUp': ctx.drawImage(a, 0, -t * H); ctx.drawImage(b, 0, (1 - t) * H); break;
    case 'wipe': ctx.drawImage(a, 0, 0); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W * t, H); ctx.clip(); ctx.drawImage(b, 0, 0); ctx.restore(); break;
    case 'zoom': ctx.globalAlpha = 1 - t; ctx.drawImage(a, -W * t * 0.25, -H * t * 0.25, W * (1 + t * 0.5), H * (1 + t * 0.5)); ctx.globalAlpha = t; const s = 0.85 + 0.15 * t; ctx.drawImage(b, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s); break;
    case 'blur': { const bl = (x) => { ctx.filter = FILTER_OK ? `blur(${x * Math.max(W, H) * 0.03}px)` : 'none'; }; if (t < 0.5) { bl(t * 2); ctx.globalAlpha = 1 - t * 2; ctx.drawImage(a, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-over'; } else { ctx.drawImage(a, 0, 0); ctx.filter = 'none'; bl((1 - t) * 2); ctx.globalAlpha = (t - 0.5) * 2; ctx.drawImage(b, 0, 0); } ctx.filter = 'none'; break; }
    default: ctx.drawImage(a, 0, 0); ctx.globalAlpha = t; ctx.drawImage(b, 0, 0); // fade / dissolve
  }
  ctx.restore();
}
export const TRANSITIONS = [['none', 'Tanpa transisi'], ['fade', 'Fade (cross-dissolve)'], ['slide', 'Geser kiri'], ['slideUp', 'Geser atas'], ['wipe', 'Wipe'], ['zoom', 'Zoom'], ['blur', 'Blur']];

/** render satu frame scene ke canvas baru (untuk ekspor/thumbnail) */
export function renderToCanvas(project, scene, frame, { width, height, transparent = false, cameraView = true, motionBlur = 0, shutter = 0.5 } = {}) {
  const pw = project.settings.width, ph = project.settings.height;
  const c = makeCanvas(width, height), ctx = c.getContext('2d');
  const base = [width / pw, 0, 0, height / ph, 0, 0];
  const opts = { base, cameraView, pw, ph, fps: project.settings.fps, transparent, clipFrame: true };
  if (motionBlur > 1) {
    const acc = makeCanvas(width, height), actx = acc.getContext('2d');
    for (let i = 0; i < motionBlur; i++) { const t = frame + (i / motionBlur - 0.5) * shutter; const tmp = makeCanvas(width, height); renderScene({ ctx: tmp.getContext('2d'), w: width, h: height }, scene, Math.max(0, t), opts); actx.globalAlpha = 1 / (i + 1); actx.drawImage(tmp, 0, 0); }
    ctx.drawImage(acc, 0, 0);
  } else renderScene({ ctx, w: width, h: height }, scene, frame, opts);
  return c;
}
