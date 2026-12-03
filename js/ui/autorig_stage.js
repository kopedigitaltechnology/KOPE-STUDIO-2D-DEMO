/**
 * KOPE STUDIO - autorig_stage.js : kanvas kerja Auto Rigging (Character Preview + Rigging Test Preview).
 * Menggambar gambar sumber, peta bagian, landmark, bone, mesh, peta panas bobot, dan PRATINJAU DEFORMASI rig yang belum diterapkan
 * (layer di-skinning dengan solvePose + deformMesh yang sama dengan render proyek). Alat: geser/zoom, landmark, kuas bagian, klik-AI (SAM),
 * bone, cat bobot, uji IK/FK. Mendukung mouse, sentuhan (pinch/geser), dan pena.
 */
import { h, M } from '../core/util.js';
import { bus } from '../core/bus.js';
import { icon } from './icons.js';
import { toast, contextMenu } from './widgets.js';
import { showPanel, isCompact } from './dock.js';
import { AR, initAR } from './autorig_ctx.js';
import { restWorlds, solvePose, deformMesh } from '../engine/rig.js';
import { paintWeights } from '../engine/mesh.js';
import { exactWeights } from '../engine/autorig/weights.js';
import { evalTrack } from '../engine/anim.js';

const V = { z: 1, x: 0, y: 0 }; // zoom & pan (px CSS)
let root, canvas, g, bar, info, dpr = 1, W = 0, Hh = 0, queued = false, shown = false;
const cache = new WeakMap(); // img -> canvas
export const Stage = { get el() { return root; }, view: V, mode: 'edit', preview: { key: null, playing: false, t0: 0, action: null } };
AR.pose = AR.pose || { vals: {} };
AR.ownerVer = 0; AR.samMask = null; AR.samCanvas = null;

const imgCanvas = (img) => { let c = cache.get(img); if (c) return c; c = document.createElement('canvas'); c.width = img.w; c.height = img.h; c.getContext('2d').putImageData(new ImageData(img.data instanceof Uint8ClampedArray ? img.data : new Uint8ClampedArray(img.data), img.w, img.h), 0, 0); cache.set(img, c); return c; };
const hslToRgb = (hh, s, l) => { s /= 100; l /= 100; const k = (n) => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0) * 255, f(8) * 255, f(4) * 255].map(Math.round); };
const partRGB = (i) => hslToRgb((i * 47) % 360, 70, 55);

// ---------- tampilan ----------
export function fitView() { const S = AR.session; if (!S?.src || !W) return; const s = Math.min((W - 24) / S.src.w, (Hh - 64) / S.src.h); V.z = Math.max(0.05, s); V.x = (W - S.src.w * V.z) / 2; V.y = 44 + (Hh - 44 - S.src.h * V.z) / 2; redraw(); }
const toImg = (sx, sy) => [(sx - V.x) / V.z, (sy - V.y) / V.z];
export function redraw() { if (queued || !shown) return; queued = true; requestAnimationFrame(() => { queued = false; try { draw(); } catch (e) { console.error('stage', e); } }); }

// ---------- peta bagian (overlay) ----------
let ovCanvas = null, ovFor = null, ovVer = -1;
function ownerOverlay() {
  const S = AR.session; const seg = S?.seg; if (!seg) return null; if (ovCanvas && ovFor === seg && ovVer === AR.ownerVer) return ovCanvas;
  const { w, h: hh } = S.src; const c = (ovFor === seg && ovCanvas) || document.createElement('canvas'); c.width = w; c.height = hh; const d = new ImageData(w, hh); const o = seg.owner;
  const pal = seg.parts.map((_, i) => partRGB(i)); for (let i = 0; i < o.length; i++) { const k = o[i]; if (k > 0) { const col = pal[k - 1]; if (col) { d.data[i * 4] = col[0]; d.data[i * 4 + 1] = col[1]; d.data[i * 4 + 2] = col[2]; d.data[i * 4 + 3] = 255; } } }
  c.getContext('2d').putImageData(d, 0, 0); ovCanvas = c; ovFor = seg; ovVer = AR.ownerVer; return c;
}
export function partColor(key) { const seg = AR.session?.seg; const i = seg ? seg.parts.findIndex((p) => p.key === key) : -1; const c = partRGB(i >= 0 ? i : 0); return `rgb(${c[0]},${c[1]},${c[2]})`; }

// ---------- pose ----------
const poseA = () => { const v = AR.pose.vals; return (k, d) => (v[k] !== undefined ? v[k] : d); };
function solved() { const S = AR.session; if (!S?.rigData) return null; return solvePose(S.rigData.rig, poseA()); }
function boneWorlds() { const S = AR.session; if (!S?.rigData) return null; return Stage.mode === 'pose' ? solved().world : restWorlds(S.rigData.rig); }
const ctlPos = (c) => { const v = AR.pose.vals; return [v[`c.${c.id}.x`] ?? c.x, v[`c.${c.id}.y`] ?? c.y]; };

// ---------- gambar ----------
function drawTris(P, v, t, src, B) {
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const s0x = v[2 * a], s0y = v[2 * a + 1], s1x = v[2 * b], s1y = v[2 * b + 1], s2x = v[2 * c], s2y = v[2 * c + 1];
    const d0x = P[2 * a], d0y = P[2 * a + 1], d1x = P[2 * b], d1y = P[2 * b + 1], d2x = P[2 * c], d2y = P[2 * c + 1];
    const den = s0x * (s1y - s2y) + s1x * (s2y - s0y) + s2x * (s0y - s1y); if (Math.abs(den) < 1e-9) continue;
    const A = (d0x * (s1y - s2y) + d1x * (s2y - s0y) + d2x * (s0y - s1y)) / den, Bc = (d0y * (s1y - s2y) + d1y * (s2y - s0y) + d2y * (s0y - s1y)) / den;
    const C = (d0x * (s2x - s1x) + d1x * (s0x - s2x) + d2x * (s1x - s0x)) / den, D = (d0y * (s2x - s1x) + d1y * (s0x - s2x) + d2y * (s1x - s0x)) / den;
    const E = (d0x * (s1x * s2y - s2x * s1y) + d1x * (s2x * s0y - s0x * s2y) + d2x * (s0x * s1y - s1x * s0y)) / den, F = (d0y * (s1x * s2y - s2x * s1y) + d1y * (s2x * s0y - s0x * s2y) + d2y * (s0x * s1y - s1x * s0y)) / den;
    const p0 = M.pt(B, d0x, d0y), p1 = M.pt(B, d1x, d1y), p2 = M.pt(B, d2x, d2y), cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3;
    const ex = (p) => { const dx = p[0] - cx, dy = p[1] - cy, d = Math.hypot(dx, dy) || 1; return [p[0] + (dx / d) * 0.8, p[1] + (dy / d) * 0.8]; };
    const q0 = ex(p0), q1 = ex(p1), q2 = ex(p2); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.moveTo(q0[0], q0[1]); g.lineTo(q1[0], q1[1]); g.lineTo(q2[0], q2[1]); g.closePath(); g.clip();
    g.setTransform(...M.mul(B, [A, Bc, C, D, E, F])); g.drawImage(src, 0, 0); g.restore();
  }
}
function drawPoseLayers(B) {
  const S = AR.session; const sk = solved(); const vals = AR.pose.vals; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  for (const it of S.items.slice().sort((a, b) => a.spec.z - b.spec.z)) {
    if (it.spec.visible === false) continue; const P = deformMesh(it.mesh, it.Lm, sk.skin, null, 120); const sy = vals[`${it.spec.key}.sy`];
    if (sy !== undefined && sy !== 1) { let cy = 0; const n = P.length / 2; for (let i = 0; i < n; i++) cy += P[2 * i + 1]; cy /= n; for (let i = 0; i < n; i++) P[2 * i + 1] = cy + (P[2 * i + 1] - cy) * sy; }
    g.globalAlpha = it.spec.opacity ?? 1; drawTris(P, it.mesh.v, it.mesh.t, imgCanvas(it.spec.img), B);
  }
  g.globalAlpha = 1;
}
const wOf = (m, i, id) => { const a = m.w[i]; if (!a) return 0; for (let k = 0; k < a.length; k += 2) if (a[k] === id) return a[k + 1]; return 0; };

function draw() {
  const S = AR.session; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh); g.fillStyle = '#0a0e17'; g.fillRect(0, 0, W, Hh);
  if (!S?.mode || !S.src) { g.fillStyle = '#6d7a99'; g.font = '14px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('Impor karakter (PNG/JPG/WebP atau PSD) di panel "Auto Rig"', W / 2, Hh / 2); info.textContent = ''; return; }
  const { w, h: hh } = S.src; const B = [dpr * V.z, 0, 0, dpr * V.z, dpr * V.x, dpr * V.y]; g.setTransform(...B);
  // alas kotak-kotak di bawah karakter
  g.fillStyle = '#121a2b'; g.fillRect(0, 0, w, hh); const cs = Math.max(8, 16 / V.z); g.fillStyle = '#17213a'; for (let y = 0; y < hh; y += cs) for (let x = ((y / cs) & 1) * cs; x < w; x += cs * 2) g.fillRect(x, y, Math.min(cs, w - x), Math.min(cs, hh - y));
  const pose = Stage.mode === 'pose' && S.items && S.rigData;
  if (pose) { g.setTransform(1, 0, 0, 1, 0, 0); drawPoseLayers(B); g.setTransform(...B); }
  else if (AR.show.image) { g.globalAlpha = AR.show.parts && S.seg ? 0.55 : 1; g.drawImage(imgCanvas(S.src), 0, 0); g.globalAlpha = 1; }
  if (!pose && AR.show.parts && S.seg) { const c = ownerOverlay(); if (c) { g.globalAlpha = 0.5; g.drawImage(c, 0, 0); g.globalAlpha = 1; } }
  if (!pose && S.mode === 'psd' && AR.show.parts && S.layers) { g.lineWidth = 1 / V.z; for (const L of S.layers) { g.strokeStyle = L.key === AR.active.layer ? '#ffd166' : 'rgba(120,200,255,.35)'; g.strokeRect(L.x, L.y, L.w, L.h); } }
  if (AR.samCanvas && !pose) { g.globalAlpha = 0.55; g.drawImage(AR.samCanvas, 0, 0); g.globalAlpha = 1; }
  // mesh / bobot
  if (!pose && S.items && (AR.show.mesh || AR.show.weights)) {
    const boneId = AR.active.bone; g.lineWidth = 0.8 / V.z;
    for (const it of S.items) {
      const m = it.mesh, L = it.spec, only = AR.active.layer; if (only && AR.show.weights && L.key !== only && AR.show.onlyActive) continue;
      if (AR.show.weights && boneId) { for (let i = 0; i < m.t.length; i += 3) { const a = m.t[i], b = m.t[i + 1], c = m.t[i + 2]; const wv = (wOf(m, a, boneId) + wOf(m, b, boneId) + wOf(m, c, boneId)) / 3; if (wv < 0.01) continue; g.fillStyle = `hsla(${(1 - wv) * 240},95%,55%,${0.25 + 0.5 * wv})`; g.beginPath(); g.moveTo(m.v[2 * a] + L.x, m.v[2 * a + 1] + L.y); g.lineTo(m.v[2 * b] + L.x, m.v[2 * b + 1] + L.y); g.lineTo(m.v[2 * c] + L.x, m.v[2 * c + 1] + L.y); g.closePath(); g.fill(); } }
      if (AR.show.mesh) { g.strokeStyle = L.key === only ? 'rgba(255,209,102,.8)' : 'rgba(255,255,255,.28)'; g.beginPath(); for (let i = 0; i < m.t.length; i += 3) { const a = m.t[i], b = m.t[i + 1], c = m.t[i + 2]; g.moveTo(m.v[2 * a] + L.x, m.v[2 * a + 1] + L.y); g.lineTo(m.v[2 * b] + L.x, m.v[2 * b + 1] + L.y); g.lineTo(m.v[2 * c] + L.x, m.v[2 * c + 1] + L.y); g.closePath(); } g.stroke(); }
    }
  }
  // bone & kontrol
  if (S.rigData && AR.show.bones) {
    const rig = S.rigData.rig, Wd = boneWorlds(); const u = 1 / V.z;
    for (const id of rig.order) {
      const b = rig.bones[id], m = Wd[id]; if (!m) continue; const a = M.pt(m, 0, 0), t = M.pt(m, b.len, 0); const dx = t[0] - a[0], dy = t[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, wd = Math.min(l * 0.16, 7 * u), mid = [a[0] + (dx * 0.18), a[1] + (dy * 0.18)];
      const sel = id === AR.active.bone; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(mid[0] + nx * wd, mid[1] + ny * wd); g.lineTo(t[0], t[1]); g.lineTo(mid[0] - nx * wd, mid[1] - ny * wd); g.closePath();
      g.fillStyle = sel ? 'rgba(255,209,102,.85)' : (b.color ? b.color + 'cc' : 'rgba(90,169,255,.7)'); g.fill(); g.lineWidth = (sel ? 2 : 1) * u; g.strokeStyle = sel ? '#fff' : 'rgba(255,255,255,.7)'; g.stroke();
      g.beginPath(); g.arc(a[0], a[1], 2.6 * u, 0, 6.3); g.fillStyle = '#fff'; g.fill();
      if (AR.show.names) { g.fillStyle = '#cfe3ff'; g.font = `${10 * u}px system-ui,sans-serif`; g.textAlign = 'left'; g.fillText(b.name, mid[0] + 4 * u, mid[1] - 4 * u); }
    }
    for (const c of rig.controllers) { const [cx, cy] = ctlPos(c); const mix = rig.iks.find((k) => k.target === c.id); g.beginPath(); g.arc(cx, cy, 6 * u, 0, 6.3); g.lineWidth = 2 * u; g.strokeStyle = '#ff9f43'; g.stroke(); g.beginPath(); g.moveTo(cx - 9 * u, cy); g.lineTo(cx + 9 * u, cy); g.moveTo(cx, cy - 9 * u); g.lineTo(cx, cy + 9 * u); g.lineWidth = u; g.stroke(); if (AR.show.names && mix) { g.fillStyle = '#ffd9a8'; g.font = `${10 * u}px system-ui,sans-serif`; g.textAlign = 'left'; g.fillText(c.name, cx + 8 * u, cy - 8 * u); } }
  }
  // landmark
  if (!pose && S.lm && AR.show.landmarks && !S.rigData) { const u = 1 / V.z; for (const p of S.landmarkList()) { g.beginPath(); g.arc(p.x, p.y, 5 * u, 0, 6.3); g.fillStyle = AR.dragKey === p.key ? '#ffd166' : 'rgba(60,220,160,.9)'; g.fill(); g.lineWidth = 1.5 * u; g.strokeStyle = '#04110c'; g.stroke(); if (AR.show.names || AR.tool === 'landmark') { g.fillStyle = '#d6fff0'; g.font = `${10 * u}px system-ui,sans-serif`; g.textAlign = 'left'; g.fillText(p.label, p.x + 7 * u, p.y - 5 * u); } } }
  if (!pose && S.lm && AR.show.landmarks && S.rigData && AR.tool === 'landmark') { const u = 1 / V.z; for (const p of S.landmarkList()) { g.beginPath(); g.arc(p.x, p.y, 3.5 * u, 0, 6.3); g.fillStyle = 'rgba(60,220,160,.5)'; g.fill(); } }
  for (const p of AR.samPoints) { const u = 1 / V.z; g.beginPath(); g.arc(p.x, p.y, 5 * u, 0, 6.3); g.fillStyle = p.label ? '#3ddc84' : '#ff5d5d'; g.fill(); g.lineWidth = 1.5 * u; g.strokeStyle = '#fff'; g.stroke(); }
  if (AR.cursor && (AR.tool === 'paint' || AR.tool === 'weight')) { g.beginPath(); g.arc(AR.cursor.x, AR.cursor.y, AR.brush.r, 0, 6.3); g.lineWidth = 1.5 / V.z; g.strokeStyle = '#fff'; g.stroke(); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  info.textContent = `${Stage.mode === 'pose' ? 'POSE TES' : 'EDIT'} • ${w}×${hh} • zoom ${(V.z * 100).toFixed(0)}%${AR.busy ? ' • ' + AR.busy.label + '…' : ''}`;
}

// ---------- interaksi ----------
const pts = new Map(); let drag = null;
function hitLandmark(ix, iy) { const S = AR.session; if (!S?.lm) return null; let best = null; for (const p of S.landmarkList()) { const d = Math.hypot(p.x - ix, p.y - iy) * V.z; if (d < 16 && (!best || d < best.d)) best = { key: p.key, d }; } return best?.key || null; }
function hitBone(ix, iy) {
  const S = AR.session; if (!S?.rigData) return null; const rig = S.rigData.rig, Wd = boneWorlds(); let best = null;
  for (const id of rig.order) { const b = rig.bones[id], m = Wd[id]; const a = M.pt(m, 0, 0), t = M.pt(m, b.len, 0); const dx = t[0] - a[0], dy = t[1] - a[1], l2 = dx * dx + dy * dy || 1; const k = Math.max(0, Math.min(1, ((ix - a[0]) * dx + (iy - a[1]) * dy) / l2)); const d = Math.hypot(ix - a[0] - dx * k, iy - a[1] - dy * k) * V.z; if (d < 14 && (!best || d < best.d)) best = { id, d, k }; }
  return best;
}
function hitCtl(ix, iy) { const S = AR.session; if (!S?.rigData) return null; for (const c of S.rigData.rig.controllers) { const [cx, cy] = ctlPos(c); if (Math.hypot(cx - ix, cy - iy) * V.z < 16) return c; } return null; }
const ctlKey = (c) => Object.keys(AR.session.rigData.ctl).find((k) => AR.session.rigData.ctl[k].ctl === c.id);

function paintAt(ix, iy) {
  const S = AR.session; const r = AR.brush.r;
  if (AR.tool === 'paint') {
    if (!S.seg) return toast('Jalankan "Pisah Layer" dulu agar ada peta bagian (PNG).', 'err'); if (!AR.active.part) return toast('Pilih bagian di panel "Koreksi Manual" dulu.', 'err');
    S.paintOwner(ix, iy, r, AR.active.part); AR.ownerVer++; patchOverlay(ix, iy, r); AR.touchedOwner = true;
  } else if (AR.tool === 'weight') {
    if (!S.items) return toast('Buat mesh dulu.', 'err'); const bid = AR.active.bone; if (!bid) return toast('Pilih bone aktif dulu (klik bone atau pilih di panel).', 'err');
    const mode = AR.brush.mode; drag.touched = drag.touched || new Set();
    for (const it of S.items) { const L = it.spec; if (AR.active.layer && AR.active.layer !== it.spec.key && AR.brush.onlyLayer) continue; if (ix < L.x - r || iy < L.y - r || ix > L.x + L.w + r || iy > L.y + L.h + r) continue; paintWeights(it.mesh, bid, ix, iy, r, AR.brush.strength, mode, (i) => [it.mesh.v[2 * i] + L.x, it.mesh.v[2 * i + 1] + L.y]); drag.touched.add(it); }
  }
  redraw();
}
function patchOverlay(ix, iy, r) { // perbarui hanya kotak kecil agar kuas tetap lancar di gambar besar
  const S = AR.session, seg = S.seg; if (!ovCanvas || ovFor !== seg) return; const x0 = Math.max(0, Math.floor(ix - r - 1)), y0 = Math.max(0, Math.floor(iy - r - 1)), x1 = Math.min(S.src.w, Math.ceil(ix + r + 1)), y1 = Math.min(S.src.h, Math.ceil(iy + r + 1)); if (x1 <= x0 || y1 <= y0) return;
  const d = new ImageData(x1 - x0, y1 - y0), o = seg.owner, pal = seg.parts.map((_, i) => partRGB(i)); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = o[y * S.src.w + x]; if (k > 0 && pal[k - 1]) { const q = ((y - y0) * (x1 - x0) + (x - x0)) * 4; d.data[q] = pal[k - 1][0]; d.data[q + 1] = pal[k - 1][1]; d.data[q + 2] = pal[k - 1][2]; d.data[q + 3] = 255; } }
  const cg = ovCanvas.getContext('2d'); cg.clearRect(x0, y0, x1 - x0, y1 - y0); cg.putImageData(d, x0, y0); ovVer = AR.ownerVer;
}
function finishStroke() {
  const S = AR.session; if (!drag) return;
  if (drag.kind === 'weight' && drag.touched) { for (const it of drag.touched) exactWeights(it.mesh); S.report = null; S.done.test = false; AR.note('Bobot dilukis manual'); bus.emit('ar:change'); }
  if (drag.kind === 'paint' && AR.touchedOwner) { AR.touchedOwner = false; AR.note('Kepemilikan bagian dikoreksi (jalankan Pisah Layer untuk menerapkan)'); bus.emit('ar:change'); toast('Koreksi dicatat. Tekan "Pisah Layer" lagi untuk membangun ulang layer.', 'info', 3500); }
  if (drag.kind === 'landmark') { AR.dragKey = null; bus.emit('ar:change'); toast('Landmark dipindah. Tahap setelahnya perlu diulang (Pisah Layer → …).', 'info', 3000); }
  if (drag.kind === 'bone') { S.report = null; S.done.test = false; AR.note('Bone dikoreksi manual'); bus.emit('ar:change'); }
}
function onDown(e) {
  initAR(); try { canvas.setPointerCapture?.(e.pointerId); } catch { /* pointer sudah hilang (mis. pointercancel): abaikan */ } const r = canvas.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; pts.set(e.pointerId, { x: sx, y: sy });
  if (pts.size === 2) { const [a, b] = [...pts.values()]; drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: V.z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, x0: V.x, y0: V.y }; return; }
  const S = AR.session; if (!S?.src) return; const [ix, iy] = toImg(sx, sy); const tool = e.button === 1 || e.button === 2 || e.spaceKey ? 'view' : AR.tool;
  if (Stage.mode === 'pose' && S.rigData) { // uji IK/FK: seret kontrol atau ujung bone
    const c = hitCtl(ix, iy); if (c) { const k = ctlKey(c); const ik = S.rigData.rig.iks.find((q) => q.target === c.id); AR.pose.vals[`ik.${ik.id}.mix`] = 1; drag = { kind: 'ik', c, ik, k }; AR.pose.vals[`c.${c.id}.x`] = ix; AR.pose.vals[`c.${c.id}.y`] = iy; bus.emit('ar:pose'); redraw(); return; }
    const hb = hitBone(ix, iy); if (hb) { AR.active.bone = hb.id; drag = { kind: 'fk', id: hb.id }; bus.emit('ar:select'); redraw(); return; }
    drag = { kind: 'pan', sx, sy, x0: V.x, y0: V.y }; return;
  }
  if (tool === 'landmark' && S.lm) { const k = hitLandmark(ix, iy); if (k) { drag = { kind: 'landmark', key: k }; AR.dragKey = k; return; } }
  if (tool === 'sam') { AR.samPoints.push({ x: ix, y: iy, label: e.shiftKey || e.altKey || AR.samNeg ? 0 : 1 }); bus.emit('ar:sam'); redraw(); drag = { kind: 'none' }; return; }
  if (tool === 'paint' || tool === 'weight') { drag = { kind: tool, last: [ix, iy] }; paintAt(ix, iy); return; }
  if (tool === 'bone' && S.rigData) { const hb = hitBone(ix, iy); if (hb) { AR.active.bone = hb.id; bus.emit('ar:select'); const rig = S.rigData.rig; drag = { kind: 'bone', id: hb.id, tip: hb.k > 0.6 }; redraw(); return; } AR.active.bone = null; bus.emit('ar:select'); redraw(); }
  drag = { kind: 'pan', sx, sy, x0: V.x, y0: V.y };
}
function onMove(e) {
  const r = canvas.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: sx, y: sy }); const S = AR.session; const [ix, iy] = toImg(sx, sy);
  if (S?.src && (AR.tool === 'paint' || AR.tool === 'weight')) { AR.cursor = { x: ix, y: iy }; if (!drag) redraw(); }
  if (!drag) return;
  if (drag.kind === 'pinch' && pts.size >= 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, z = Math.max(0.05, Math.min(16, drag.z0 * d / drag.d0)); const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; V.x = cx - ((drag.cx - drag.x0) / drag.z0) * z; V.y = cy - ((drag.cy - drag.y0) / drag.z0) * z; V.z = z; redraw(); return; }
  if (drag.kind === 'pan') { V.x = drag.x0 + sx - drag.sx; V.y = drag.y0 + sy - drag.sy; redraw(); return; }
  if (drag.kind === 'landmark') { S.setLandmark(drag.key, { x: ix, y: iy }, { mirror: !!AR.mirrorLM }); redraw(); return; }
  if (drag.kind === 'paint' || drag.kind === 'weight') { const [lx, ly] = drag.last; const n = Math.max(1, Math.ceil(Math.hypot(ix - lx, iy - ly) / Math.max(2, AR.brush.r * 0.4))); for (let i = 1; i <= n; i++) paintAt(lx + ((ix - lx) * i) / n, ly + ((iy - ly) * i) / n); drag.last = [ix, iy]; return; }
  if (drag.kind === 'ik') { AR.pose.vals[`c.${drag.c.id}.x`] = ix; AR.pose.vals[`c.${drag.c.id}.y`] = iy; bus.emit('ar:pose'); redraw(); return; }
  if (drag.kind === 'fk' || drag.kind === 'bone') editBone(drag, ix, iy);
}
function editBone(d, ix, iy) {
  const S = AR.session, rig = S.rigData.rig, b = rig.bones[d.id]; const Wd = boneWorlds(); const pm = b.parent ? Wd[b.parent] : [1, 0, 0, 1, 0, 0]; const head = M.pt(Wd[d.id], 0, 0); const pAng = Math.atan2(pm[1], pm[0]);
  if (d.kind === 'fk') { // uji: putar bone (pose), tidak mengubah rig
    const ang = Math.atan2(iy - head[1], ix - head[0]); const rot = ((ang - pAng) * 180) / Math.PI; let dr = rot - b.rot; dr = ((dr + 540) % 360) - 180; AR.pose.vals[`b.${d.id}.r`] = dr; bus.emit('ar:pose'); redraw(); return;
  }
  const inv = M.inv(pm);
  if (d.tip) { const l = M.pt(inv, ix, iy); const ang = Math.atan2(iy - head[1], ix - head[0]); b.rot = Math.round(((ang - pAng) * 180 / Math.PI) * 100) / 100; b.len = Math.max(2, Math.round(Math.hypot(ix - head[0], iy - head[1]) * 100) / 100); }
  else { const l = M.pt(inv, ix, iy); b.x = Math.round(l[0] * 100) / 100; b.y = Math.round(l[1] * 100) / 100; }
  S.report = null; redraw();
}
function onUp(e) { pts.delete(e.pointerId); if (drag && pts.size === 0) { finishStroke(); drag = null; } else if (drag?.kind === 'pinch' && pts.size < 2) drag = null; if (!pts.size) { AR.dragKey = null; redraw(); } }
function onWheel(e) { e.preventDefault(); const r = canvas.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; const k = Math.exp(-e.deltaY * 0.0015); const z = Math.max(0.05, Math.min(16, V.z * k)); V.x = sx - ((sx - V.x) / V.z) * z; V.y = sy - ((sy - V.y) / V.z) * z; V.z = z; redraw(); }

// ---------- pratinjau gerak ----------
export function playMotion(key, o = {}) {
  const S = AR.session; if (!S?.rigData) throw new Error('Buat bone dulu.'); const ids = {}; for (const L of S.layers || []) ids[L.key] = L.key;
  const act = S.motion(key, { armId: 'stage', layerIds: ids }, { fps: 24, ...o }); Stage.preview = { key, playing: true, t0: performance.now(), action: act }; AR.pose.vals = {}; Stage.mode = 'pose'; syncBar(); tickMotion(); return act;
}
export function stopMotion() { Stage.preview.playing = false; AR.pose.vals = {}; redraw(); syncBar(); }
function tickMotion() {
  const P = Stage.preview; if (!P.playing || !P.action || !shown) return; const act = P.action; const f = (((performance.now() - P.t0) / 1000) * 24) % Math.max(1, act.length); const vals = {};
  for (const [path, keys] of Object.entries(act.tracks)) { const k = path.startsWith('stage.') ? path.slice(6) : path; vals[k] = evalTrack(keys, f); } AR.pose.vals = vals; redraw(); requestAnimationFrame(tickMotion);
}
export function resetPose() { AR.pose.vals = {}; Stage.preview.playing = false; bus.emit('ar:pose'); redraw(); syncBar(); }
export function setMode(m) { Stage.mode = m; if (m === 'edit') { Stage.preview.playing = false; } syncBar(); redraw(); bus.emit('ar:mode'); }

// ---------- bar alat ----------
const TOOLS = [['view', 'hand', 'Geser/zoom'], ['landmark', 'pivot', 'Landmark: seret titik sendi'], ['paint', 'brush', 'Kuas bagian (PNG): lukis kepemilikan'], ['sam', 'select', 'Klik-AI (SAM): klik titik; Shift = hapus area'], ['bone', 'bone', 'Bone: klik pilih, seret pangkal = pindah, seret ujung = putar/panjang'], ['weight', 'weight', 'Cat bobot untuk bone aktif']];
const TOGGLES = [['parts', 'Bagian'], ['bones', 'Bone'], ['mesh', 'Mesh'], ['weights', 'Bobot'], ['landmarks', 'Titik'], ['names', 'Nama']];
function syncBar() {
  for (const b of bar.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === AR.tool && Stage.mode === 'edit'); for (const b of bar.querySelectorAll('[data-tg]')) b.classList.toggle('on', !!AR.show[b.dataset.tg]);
  for (const b of bar.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === Stage.mode);
}
export function setTool(t) { AR.tool = t; if (Stage.mode === 'pose' && t !== 'view') Stage.mode = 'edit'; syncBar(); redraw(); bus.emit('ar:tool'); }

export function buildStage(host) {
  if (root) return root; dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas = h('canvas', { class: 'ar-canvas', tabindex: 0 }); g = canvas.getContext('2d');
  const PANEL_MENU = [['ar_main', 'Auto Rig (Import & alur)'], ['ar_analysis', 'Analisis & Layer'], ['ar_manual', 'Koreksi manual'], ['ar_bones', 'Bone'], ['ar_mesh', 'Mesh & Bobot'], ['ar_ik', 'IK/FK'], ['ar_models', 'Model AI'], ['ar_progress', 'Progres'], ['ar_test', 'Tes Rig']];
  // di layar sempit dock tertutup: tombol ini membuka panel mana pun (tanpa harus mencari menu tersembunyi)
  const panelBtn = h('button', { class: 'btn sm ar-panelbtn', type: 'button', tip: 'Buka panel Auto Rig (Import Character, Analyze, Bone, Mesh, Model AI, …)', onclick: () => { const r = panelBtn.getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, PANEL_MENU.map(([id, label]) => ({ label, run: () => showPanel(id) }))); } }, icon('layers', 15), h('span', {}, 'Panel'));
  bar = h('div', { class: 'ar-bar' }, panelBtn,
    h('div', { class: 'seg' }, h('button', { class: 'btn sm', 'data-mode': 'edit', type: 'button', tip: 'Mode edit: koreksi landmark, bagian, bone, bobot', onclick: () => setMode('edit') }, 'Edit'), h('button', { class: 'btn sm', 'data-mode': 'pose', type: 'button', tip: 'Pratinjau deformasi rig (uji IK/FK: seret kontrol oranye atau ujung bone)', onclick: () => { if (!AR.session?.items || !AR.session?.done.weights) return toast('Selesaikan sampai "Bobot otomatis" dulu untuk menguji pose.', 'err'); setMode('pose'); } }, 'Tes pose')),
    h('div', { class: 'ar-sep' }), ...TOOLS.map(([k, ic, tip]) => h('button', { class: 'ibtn', 'data-tool': k, type: 'button', tip, onclick: () => { setTool(k); } }, icon(ic, 17))), h('div', { class: 'ar-sep' }),
    ...TOGGLES.map(([k, t]) => h('button', { class: 'btn sm tg', 'data-tg': k, type: 'button', onclick: () => { AR.show[k] = !AR.show[k]; syncBar(); redraw(); bus.emit('ar:view'); } }, t)),
    h('button', { class: 'btn sm', type: 'button', tip: 'Pas ke layar', onclick: fitView }, 'Pas'));
  info = h('div', { class: 'ar-info' });
  root = h('div', { id: 'ar-stage', style: { display: 'none' } }, canvas, bar, info); host.append(root);
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp); canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault()); canvas.addEventListener('pointerleave', () => { AR.cursor = null; redraw(); });
  const resize = () => { if (!shown) return; const r = root.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); W = Math.max(50, r.width); Hh = Math.max(50, r.height); canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); canvas.style.width = W + 'px'; canvas.style.height = Hh + 'px'; redraw(); };
  new ResizeObserver(resize).observe(root); bus.on('resize', () => requestAnimationFrame(resize));
  for (const e of ['ar:change', 'ar:view', 'ar:select', 'ar:pose', 'ar:progress', 'ar:analyzed']) bus.on(e, redraw);
  bus.on('ar:loaded', () => { ovCanvas = null; AR.samCanvas = null; AR.samMask = null; Stage.mode = 'edit'; AR.pose.vals = {}; syncBar(); requestAnimationFrame(() => { resize(); fitView(); }); });
  syncBar(); return root;
}
export function showStage(on) {
  if (!root) return; shown = !!on; root.style.display = on ? '' : 'none'; const v = document.getElementById('viewport') || root.parentElement?.querySelector('#viewport'); // viewport adegan disembunyikan saat stage tampil
  for (const c of root.parentElement.children) if (c !== root) c.style.visibility = on ? 'hidden' : '';
  if (on) { initAR().then(() => { const r = root.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); W = Math.max(50, r.width); Hh = Math.max(50, r.height); canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); canvas.style.width = W + 'px'; canvas.style.height = Hh + 'px'; if (AR.session?.src) fitView(); redraw(); }); }
}
/** hasil klik-AI -> overlay */
export function setSamMask(mask) {
  const S = AR.session; AR.samMask = mask; if (!mask) { AR.samCanvas = null; redraw(); return; } const { w, h: hh } = S.src; const c = document.createElement('canvas'); c.width = w; c.height = hh; const d = new ImageData(w, hh); for (let i = 0; i < mask.length; i++) if (mask[i]) { d.data[i * 4] = 40; d.data[i * 4 + 1] = 220; d.data[i * 4 + 2] = 255; d.data[i * 4 + 3] = 255; } c.getContext('2d').putImageData(d, 0, 0); AR.samCanvas = c; redraw();
}
export const stageToImage = toImg;
