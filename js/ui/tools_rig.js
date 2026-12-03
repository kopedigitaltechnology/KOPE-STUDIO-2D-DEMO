/** KOPE STUDIO - tools_rig.js : bone, pose, IK, kontroler, weight paint, mesh, pin, kamera + overlay rig/mesh. */
import { M, deg, rad, angDiff, clamp, uid } from '../core/util.js';
import { App, sc, select, selectBone, selectCamera, commit, touch, layerDrawable, selLayers, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newLayer, isContainer } from '../core/model.js';
import { addBoneWorld, newIK, newController, removeBone, restWorlds, boneChildren } from '../engine/rig.js';
import { paintWeights, addVertex, removeVertex, retriangulate, makeAlphaSampler, heat, weightOf } from '../engine/mesh.js';
import { armatureOf, makeXform, addLayer, uniqueName, layerLocal } from '../engine/layers.js';
import { registerTool, Live, worldToScreen, screenToWorld } from './viewport.js';
import { getAnim, setP, pv, addNew, invalidate } from './edit.js';
import { layerWorld } from './tools_basic.js';
import { toast } from './widgets.js';

const fresh = () => makeXform(sc(), getAnim());
/** armature aktif: terpilih, induk dari layer terpilih, atau satu-satunya di scene */
export function curArm(create = false) {
  const scene = sc(); let l = scene.layers[App.sel.layers[0]];
  if (l && l.kind !== 'armature') l = armatureOf(scene, l.id) || null;
  if (!l) { const all = Object.values(scene.layers).filter((x) => x.kind === 'armature'); if (all.length === 1) l = all[0]; }
  if (!l && create) { l = newLayer('armature', { name: uniqueName(scene, 'Armature') }); addNew(l, 'Armature baru'); }
  return l || null;
}
export function setMode(m, quiet) { if (App.rigMode !== m) { App.rigMode = m; invalidate(); bus.emit('mode', m); touch(); if (!quiet) toast(m === 'setup' ? 'Mode Setup: edit bentuk dasar (rest)' : 'Mode Animasi: pose & keyframe'); } }
export function boneGeom(arm, id, xf = Live.xf) {
  const P = xf.pose(arm.id), CB = xf.childBase(arm.id), b = arm.rig.bones[id]; const W = M.mul(CB, P.world[id]);
  return { W, head: M.pt(W, 0, 0), tip: M.pt(W, b.len, 0), P, CB, b };
}
function segDist(px, py, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0; t = clamp(t, 0, 1); return Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t)); }
export function hitBone(arm, ev, r = 10) {
  let best = null; for (const id of arm.rig.order) { const g = boneGeom(arm, id); const a = worldToScreen(...g.head), b = worldToScreen(...g.tip); const d = segDist(ev.sx, ev.sy, a, b); if (d <= r && (!best || d < best.d - (App.sel.bones.includes(id) ? 3 : 0))) best = { id, d, g }; }
  return best;
}
function hitCtl(arm, ev, r = 12) {
  const P = Live.xf.pose(arm.id), CB = Live.xf.childBase(arm.id); let best = null;
  for (const c of arm.rig.controllers) { const q = P.ctl[c.id]; if (!q || c.type === 'slider') continue; const [sx, sy] = worldToScreen(...M.pt(CB, q.x, q.y)); const d = Math.hypot(sx - ev.sx, sy - ev.sy); if (d <= r && (!best || d < best.d)) best = { c, d, CB }; }
  return best;
}
const isTouch = () => matchMedia('(pointer: coarse)').matches;
const HR = () => (isTouch() ? 16 : 11);

// ---------- BONE (setup) ----------
let bs = null;
function setBoneRest(rig, id, head, tip) {
  const b = rig.bones[id]; const pw = b.parent ? restWorlds(rig)[b.parent] : [1, 0, 0, 1, 0, 0]; const inv = M.inv(pw);
  const [lx, ly] = M.pt(inv, head[0], head[1]), [tx, ty] = M.pt(inv, tip[0], tip[1]);
  b.x = lx; b.y = ly; b.rot = deg(Math.atan2(ty - ly, tx - lx)); b.len = Math.max(4, Math.hypot(tx - lx, ty - ly));
}
registerTool({
  id: 'bone', label: 'Bone — seret untuk membuat; seret dari ujung bone terpilih = bone anak; Alt+seret ujung = ubah panjang/arah (J)', icon: 'bone', key: 'j', group: 'rig', cursor: 'crosshair',
  options: [{ t: 'check', l: 'Mirror (X)', o: 'bone', k: 'mirror' }, { t: 'check', l: 'Ubah ujung (bukan rantai)', o: 'bone', k: 'reshape' }],
  onEnter() { setMode('setup', true); },
  down(ev) {
    setMode('setup', true); const arm = curArm(); const toArm = (e) => { const CB = fresh().childBase(arm.id); return M.pt(M.inv(CB), e.x, e.y); };
    if (arm) {
      const sel = App.sel.bone && arm.rig.bones[App.sel.bone];
      let onTip = false;
      if (sel) {
        const g = boneGeom(arm, App.sel.bone); const ts = worldToScreen(...g.tip); onTip = Math.hypot(ts[0] - ev.sx, ts[1] - ev.sy) <= HR();
        // seret dari ujung bone terpilih: default = membuat bone anak (rantai); Alt/Ctrl atau opsi "Ubah ujung" = ubah panjang/arah bone itu
        if (onTip && !!App.opts.bone.reshape !== !!(ev.alt || ev.ctrl)) { bs = { mode: 'tip', arm, id: App.sel.bone, head: M.pt(M.inv(g.CB), ...g.head) }; return; }
      }
      const hit = onTip ? null : hitBone(arm, ev, HR());
      if (hit) { selectBone(arm.id, hit.id, ev.shift); bs = { mode: 'move', arm, id: hit.id, x0: ev.x, y0: ev.y, h0: M.pt(M.inv(hit.g.CB), ...hit.g.head), t0: M.pt(M.inv(hit.g.CB), ...hit.g.tip), CB: hit.g.CB, moved: false }; return; }
    }
    bs = { mode: 'new', arm, a: arm ? toArm(ev) : [ev.x, ev.y], b: arm ? toArm(ev) : [ev.x, ev.y], sx: ev.sx, sy: ev.sy, toArm };
  },
  move(ev) {
    if (!bs) return; const arm = bs.arm;
    if (bs.mode === 'new') { bs.b = bs.arm ? bs.toArm(ev) : [ev.x, ev.y]; return; }
    const CB = bs.mode === 'tip' ? fresh().childBase(arm.id) : bs.CB;
    if (bs.mode === 'tip') { const p = M.pt(M.inv(CB), ev.x, ev.y); setBoneRest(arm.rig, bs.id, bs.head, p); touch(); return; }
    if (Math.hypot(ev.x - bs.x0, ev.y - bs.y0) * ev.scale < 4 && !bs.moved) return; bs.moved = true;
    const [dx, dy] = M.vec(M.inv(CB), ev.x - bs.x0, ev.y - bs.y0); setBoneRest(arm.rig, bs.id, [bs.h0[0] + dx, bs.h0[1] + dy], [bs.t0[0] + dx, bs.t0[1] + dy]); touch();
  },
  up(ev) {
    if (!bs) return; const s = bs; bs = null;
    if (s.mode === 'new') {
      const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) * ev.scale; if (len < 8) return;
      const arm = s.arm || curArm(true); let a = s.a, b = s.b; if (!s.arm) { const CB = fresh().childBase(arm.id); a = M.pt(M.inv(CB), a[0], a[1]); b = M.pt(M.inv(CB), b[0], b[1]); }
      let parent = null; const near = (id) => { const g = boneGeom(arm, id, fresh()); const t = M.pt(M.inv(g.CB), ...g.tip); return Math.hypot(t[0] - a[0], t[1] - a[1]) * ev.scale <= 16 ? true : false; };
      if (App.sel.bone && arm.rig.bones[App.sel.bone] && near(App.sel.bone)) parent = App.sel.bone; else for (const id of arm.rig.order) if (near(id)) { parent = id; break; }
      const nb = addBoneWorld(arm.rig, a, b, parent, `bone${arm.rig.order.length + 1}`); selectBone(arm.id, nb.id); commit('Tambah bone'); return;
    }
    if (s.mode === 'tip' || s.moved) commit('Edit bone');
  },
  cancel() { bs = null; },
  overlay(g) { if (bs?.mode === 'new') { const CB = bs.arm ? Live.xf.childBase(bs.arm.id) : [1, 0, 0, 1, 0, 0]; const a = worldToScreen(...M.pt(CB, bs.a[0], bs.a[1])), b = worldToScreen(...M.pt(CB, bs.b[0], bs.b[1])); drawKite(g, a, b, '#ffd166', true); } },
});
App.opts.bone = { mirror: false, reshape: false };

// ---------- POSE ----------
let ps = null;
registerTool({
  id: 'pose', label: 'Pose — seret bone untuk memutar, Alt = geser; seret target IK / kontrol (W)', icon: 'pose', key: 'w', group: 'rig', cursor: 'default',
  options: [{ t: 'check', l: 'Auto key', o: 'App', k: 'autokey' }],
  onEnter() { setMode('pose', true); },
  down(ev) {
    setMode('pose', true); const arm = curArm(); if (!arm) { toast('Belum ada armature. Buat bone dengan tool Bone (J) atau pakai preset di panel Rig.'); return; }
    const ch = hitCtl(arm, ev, HR()); if (ch) { App.sel.layers = [arm.id]; App.sel.ctl = ch.c.id; bus.emit('selection'); ps = { mode: 'ctl', arm, c: ch.c, inv: M.inv(ch.CB), x0: pv0(arm, ch.c, 'x'), y0: pv0(arm, ch.c, 'y'), e0: [ev.x, ev.y] }; return; }
    const hit = hitBone(arm, ev, HR()); if (!hit) { selectBone(arm.id, null); return; }
    selectBone(arm.id, hit.id, ev.shift); const id = hit.id, g = hit.g, b = g.b;
    // ujung rantai IK -> seret target
    const ik = arm.rig.iks.find((k) => k.enabled && k.bones[k.bones.length - 1] === id && (getAnim()[`${arm.id}.ik.${k.id}.mix`] ?? k.mix) > 0.01);
    if (ik && !ev.alt) { const c = arm.rig.controllers.find((x) => x.id === ik.target); if (c) { App.sel.ctl = c.id; ps = { mode: 'ctl', arm, c, inv: M.inv(g.CB), x0: pv0(arm, c, 'x'), y0: pv0(arm, c, 'y'), e0: [ev.x, ev.y] }; return; } }
    const A = getAnim(); const rr = (A[`${arm.id}.b.${id}.r`] ?? 0);
    const pr = b.parent ? g.P.world[b.parent] : [1, 0, 0, 1, 0, 0]; const [hx, hy] = M.pt(M.inv(g.CB), ev.x, ev.y), [h0x, h0y] = M.pt(M.inv(g.CB), ...g.head);
    ps = { mode: ev.alt ? 'trans' : 'rot', arm, id, r0: rr, a0: Math.atan2(hy - h0y, hx - h0x), head: [h0x, h0y], CB: g.CB, pm: M.mul(g.CB, pr), ox: A[`${arm.id}.b.${id}.x`] ?? 0, oy: A[`${arm.id}.b.${id}.y`] ?? 0, e0: [ev.x, ev.y], flip: M.det(M.mul(g.CB, pr)) < 0 ? -1 : 1 };
  },
  move(ev) {
    if (!ps) return; const arm = ps.arm;
    if (ps.mode === 'ctl') { const [x0, y0] = M.pt(ps.inv, ps.e0[0], ps.e0[1]), [x1, y1] = M.pt(ps.inv, ev.x, ev.y); setP(`${arm.id}.c.${ps.c.id}.x`, ps.x0 + x1 - x0); setP(`${arm.id}.c.${ps.c.id}.y`, ps.y0 + y1 - y0); touch(); return; }
    if (ps.mode === 'rot') { const [px, py] = M.pt(M.inv(ps.CB), ev.x, ev.y); const a = Math.atan2(py - ps.head[1], px - ps.head[0]); let r = ps.r0 + angDiff(0, deg(a - ps.a0)) * ps.flip; if (ev.shift) r = Math.round(r / 15) * 15; setP(`${arm.id}.b.${ps.id}.r`, r); touch(); return; }
    const [dx, dy] = M.vec(M.inv(ps.pm), ev.x - ps.e0[0], ev.y - ps.e0[1]);
    setP(`${arm.id}.b.${ps.id}.x`, ps.ox + dx); setP(`${arm.id}.b.${ps.id}.y`, ps.oy + dy); touch();
  },
  up() { if (ps) { ps = null; commit('Pose'); } }, cancel() { ps = null; },
});
const pv0 = (arm, c, k) => getAnim()[`${arm.id}.c.${c.id}.${k}`] ?? c[k];

// ---------- IK ----------
registerTool({
  id: 'ik', label: 'IK — klik bone ujung rantai (Shift+I)', icon: 'ik', key: 'I', group: 'rig', cursor: 'crosshair',
  options: [{ t: 'num', l: 'Panjang rantai', o: 'ik', k: 'len', min: 1, max: 6, step: 1 }],
  down(ev) {
    const arm = curArm(); if (!arm) return toast('Buat armature dulu'); const hit = hitBone(arm, ev, HR()); if (!hit) return toast('Klik sebuah bone sebagai ujung rantai IK');
    const chain = []; let id = hit.id; for (let i = 0; i < App.opts.ik.len && id; i++) { chain.unshift(id); id = arm.rig.bones[id].parent; }
    if (arm.rig.iks.some((k) => k.bones.join() === chain.join())) return toast('Rantai IK ini sudah ada');
    const tip = M.pt(restWorlds(arm.rig)[hit.id], arm.rig.bones[hit.id].len, 0); const c = newController({ name: `Target IK ${arm.rig.iks.length + 1}`, x: tip[0], y: tip[1] }); arm.rig.controllers.push(c);
    const ik = newIK({ name: `IK ${arm.rig.bones[hit.id].name}`, bones: chain, target: c.id, mix: 1, bend: 1 }); arm.rig.iks.push(ik); App.sel.ik = ik.id; App.sel.ctl = c.id; commit('Tambah IK'); toast(`IK dibuat (${chain.length} bone). Geser target dengan tool Pose (W).`);
  },
});
App.opts.ik = { len: 2 };

// ---------- CONTROLLER ----------
let cs = null;
registerTool({
  id: 'controller', label: 'Controller — klik ruang kosong membuat titik kontrol (Shift+C)', icon: 'controller', key: 'C', group: 'rig', cursor: 'crosshair',
  down(ev) {
    const arm = curArm(true); const ch = hitCtl(arm, ev, HR());
    if (ch) { App.sel.ctl = ch.c.id; bus.emit('selection'); cs = { arm, c: ch.c, inv: M.inv(ch.CB), x0: ch.c.x, y0: ch.c.y, e0: [ev.x, ev.y] }; return; }
    const CB = fresh().childBase(arm.id); const [x, y] = M.pt(M.inv(CB), ev.x, ev.y); const c = newController({ name: `Kontrol ${arm.rig.controllers.length + 1}`, x, y }); arm.rig.controllers.push(c); App.sel.ctl = c.id; commit('Tambah kontrol');
  },
  move(ev) { if (!cs) return; const [a, b] = M.pt(cs.inv, cs.e0[0], cs.e0[1]), [c, d] = M.pt(cs.inv, ev.x, ev.y); cs.c.x = cs.x0 + c - a; cs.c.y = cs.y0 + d - b; touch(); }, up() { if (cs) { cs = null; commit('Geser kontrol'); } },
});

// ---------- MESH ----------
let ms = null;
const meshLayer = () => { const l = selLayers()[0]; return l && l.mesh && l.mesh.v ? l : null; };
export function meshToWorld(l, xf = Live.xf) { const v = xf.meshVerts(l.id), sp = xf.space(l.id); const out = new Float32Array(v.length); for (let i = 0; i < v.length; i += 2) { const p = M.pt(sp, v[i], v[i + 1]); out[i] = p[0]; out[i + 1] = p[1]; } return out; }
registerTool({
  id: 'mesh', label: 'Mesh — klik tambah titik, Alt+klik hapus, seret pindah (U)', icon: 'mesh', key: 'u', group: 'rig', cursor: 'crosshair',
  onEnter() { setMode('setup', true); if (!meshLayer() && selLayers()[0]) toast('Layer belum bermesh: buat lewat panel Mesh'); },
  down(ev) {
    const l = meshLayer(); if (!l) return toast('Pilih layer bermesh (panel Mesh → Buat mesh)'); const W = layerWorld(l), inv = M.inv(W); const m = l.mesh; const [lx, ly] = M.pt(inv, ev.x, ev.y);
    let bi = -1, bd = Infinity; for (let i = 0; i < m.v.length / 2; i++) { const [sx, sy] = worldToScreen(...M.pt(W, m.v[2 * i], m.v[2 * i + 1])); const d = Math.hypot(sx - ev.sx, sy - ev.sy); if (d < bd) { bd = d; bi = i; } }
    const alpha = () => (layerDrawable(l) ? makeAlphaSampler(layerDrawable(l), l.w, l.h, 512) : null);
    if (bd <= HR()) { if (ev.alt) { if (removeVertex(m, bi)) { commit('Hapus titik mesh'); } return; } ms = { l, i: bi, inv, x0: m.v[2 * bi], y0: m.v[2 * bi + 1], e0: [lx, ly] }; return; }
    const vi = addVertex(m, lx, ly); retriangulate(m, alpha(), App.opts.mesh.threshold); ms = { l, i: vi, inv, x0: lx, y0: ly, e0: [lx, ly], added: true }; touch();
  },
  move(ev) { if (!ms) return; const [lx, ly] = M.pt(ms.inv, ev.x, ev.y); ms.l.mesh.v[2 * ms.i] = ms.x0 + lx - ms.e0[0]; ms.l.mesh.v[2 * ms.i + 1] = ms.y0 + ly - ms.e0[1]; ms.moved = true; touch(); },
  up() { if (!ms) return; const s = ms; ms = null; if (s.moved) { const l = s.l; retriangulate(l.mesh, layerDrawable(l) ? makeAlphaSampler(layerDrawable(l), l.w, l.h, 512) : null, App.opts.mesh.threshold); } commit(s.added ? 'Tambah titik mesh' : 'Edit mesh'); },
});

// ---------- PIN ----------
let pn = null;
registerTool({
  id: 'pin', label: 'Pin mesh — klik tambah pin, seret = deformasi (keyframe), Alt+klik hapus (Shift+P)', icon: 'pin', key: 'P', group: 'rig', cursor: 'crosshair',
  down(ev) {
    const l = meshLayer(); if (!l) return toast('Pilih layer bermesh dulu'); const xf = fresh(); const W = xf.world(l.id), inv = M.inv(W); const [lx, ly] = M.pt(inv, ev.x, ev.y); const m = l.mesh; m.pins = m.pins || [];
    const A = getAnim(); let hit = null; for (const p of m.pins) { const dx = A[`${l.id}.pin.${p.id}.x`] ?? 0, dy = A[`${l.id}.pin.${p.id}.y`] ?? 0; const [sx, sy] = worldToScreen(...M.pt(W, p.x + dx, p.y + dy)); if (Math.hypot(sx - ev.sx, sy - ev.sy) <= HR()) hit = p; }
    if (hit) { if (ev.alt) { m.pins = m.pins.filter((q) => q !== hit); commit('Hapus pin'); return; } App.sel.pin = hit.id; pn = { l, p: hit, inv, e0: [lx, ly], dx0: A[`${l.id}.pin.${hit.id}.x`] ?? 0, dy0: A[`${l.id}.pin.${hit.id}.y`] ?? 0 }; return; }
    const p = { id: uid('pn'), x: lx, y: ly }; m.pins.push(p); App.sel.pin = p.id; commit('Tambah pin');
  },
  move(ev) { if (!pn) return; const [lx, ly] = M.pt(pn.inv, ev.x, ev.y); const dx = pn.dx0 + lx - pn.e0[0], dy = pn.dy0 + ly - pn.e0[1];
    if (App.rigMode === 'setup') { pn.p.x += lx - pn.e0[0]; pn.p.y += ly - pn.e0[1]; pn.e0 = [lx, ly]; } else { setP(`${pn.l.id}.pin.${pn.p.id}.x`, dx); setP(`${pn.l.id}.pin.${pn.p.id}.y`, dy); } touch(); },
  up() { if (pn) { pn = null; commit('Gerak pin'); } },
});

// ---------- WEIGHT PAINT ----------
let ws = null;
function paintAt(ev) {
  const l = ws.l, arm = ws.arm; const bone = App.sel.bone; if (!bone) return toast('Pilih bone aktif dulu (Ctrl+klik bone, atau di panel Rig)');
  const xf = fresh(); const sp = xf.space(l.id); const v = xf.meshVerts(l.id); const o = App.opts.weight;
  paintWeights(l.mesh, bone, ev.x, ev.y, o.radius / App.view.zoom, o.strength, ev.alt && o.mode === 'add' ? 'subtract' : o.mode, (i) => M.pt(sp, v[2 * i], v[2 * i + 1])); touch();
}
registerTool({
  id: 'weight', label: 'Cat bobot — pilih bone, lalu oles pada mesh (Y). Bobot selalu dinormalkan: Kurangi memindahkan bobot ke bone lain', icon: 'weight', key: 'y', group: 'rig', cursor: 'crosshair', coalesce: true,
  options: [{ t: 'sel', l: 'Mode', o: 'weight', k: 'mode', opts: [['add', 'Tambah'], ['subtract', 'Kurangi'], ['replace', 'Ganti'], ['smooth', 'Haluskan']] }, { t: 'num', l: 'Radius', o: 'weight', k: 'radius', min: 4, max: 300, step: 2 }, { t: 'num', l: 'Kekuatan', o: 'weight', k: 'strength', min: 0.02, max: 1, step: 0.02 }],
  onEnter() { setMode('setup', true); App.view.weights = true; bus.emit('view'); }, onLeave() { App.view.weights = false; bus.emit('view'); },
  down(ev) {
    const l = meshLayer(); if (!l) return toast('Pilih layer bermesh (panel Mesh → Buat mesh)'); const arm = armatureOf(sc(), l.id); if (!arm) return toast('Layer harus berada di dalam armature');
    if (ev.ctrl) { const hit = hitBone(arm, ev, 14); if (hit) { selectBone(arm.id, hit.id); App.sel.layers = [l.id]; bus.emit('selection'); } return; }
    ws = { l, arm }; paintAt(ev);
  },
  move(ev) { if (ws) paintAt(ev); }, up() { if (ws) { ws = null; commit('Cat bobot'); } },
  overlay(g) { const p = Live.cursor; if (!p) return; const r = App.opts.weight.radius; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.arc(p.sx, p.sy, r, 0, 7); g.stroke(); },
  hover() {},
});

// ---------- KAMERA ----------
let cm = null;
function camGeom() {
  const pw = App.project.settings.width, ph = App.project.settings.height; const c = Live.camera; if (!c) return null; const A = getAnim();
  const x = A['cam.x'] ?? c.x, y = A['cam.y'] ?? c.y, z = A['cam.zoom'] ?? c.zoom, r = A['cam.rot'] ?? c.rot;
  const hw = pw / z / 2, hh = ph / z / 2, R = M.rotate(r); const pt = (u, v) => { const [a, b] = M.vec(R, u, v); return [x + a, y + b]; };
  return { x, y, z, r, hw, hh, corners: [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)], rot: pt(0, -hh - 40 / App.view.zoom) };
}
registerTool({
  id: 'camera', label: 'Kamera — seret pusat = geser, sudut = zoom, bulatan atas = putar (Shift+K)', icon: 'camera', key: 'K', group: 'rig', cursor: 'default', cameraOk: false,
  onEnter() { selectCamera(); },
  down(ev) {
    const gm = camGeom(); if (!gm) return; if (!App.sel.cam) selectCamera(); const r = HR(); const S = (p) => worldToScreen(p[0], p[1]); const near = (p) => Math.hypot(S(p)[0] - ev.sx, S(p)[1] - ev.sy) <= r;
    if (near(gm.rot)) cm = { mode: 'rot', a0: Math.atan2(ev.y - gm.y, ev.x - gm.x), r0: gm.r, g: gm };
    else if (gm.corners.some(near)) cm = { mode: 'zoom', d0: Math.hypot(ev.x - gm.x, ev.y - gm.y) || 1, z0: gm.z, g: gm };
    else cm = { mode: 'move', e0: [ev.x, ev.y], x0: gm.x, y0: gm.y };
  },
  move(ev) {
    if (!cm) return; const gm = cm.g;
    if (cm.mode === 'move') { setP('cam.x', cm.x0 + ev.x - cm.e0[0]); setP('cam.y', cm.y0 + ev.y - cm.e0[1]); }
    else if (cm.mode === 'zoom') setP('cam.zoom', clamp(cm.z0 * cm.d0 / (Math.hypot(ev.x - gm.x, ev.y - gm.y) || 1), 0.05, 20));
    else setP('cam.rot', cm.r0 + deg(Math.atan2(ev.y - gm.y, ev.x - gm.x) - cm.a0));
    touch();
  },
  up() { if (cm) { cm = null; commit('Gerak kamera'); } },
  overlay() { /* digambar di overlay global */ },
});

// ---------- OVERLAY GLOBAL: bone, kontrol, mesh, bobot, kamera ----------
function drawKite(g, a, b, col, ghost) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; const ux = dx / L, uy = dy / L; const w = clamp(L * 0.16, 3, 9);
  const m = [a[0] + ux * L * 0.2, a[1] + uy * L * 0.2]; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(m[0] - uy * w, m[1] + ux * w); g.lineTo(b[0], b[1]); g.lineTo(m[0] + uy * w, m[1] - ux * w); g.closePath();
  g.fillStyle = col + (ghost ? '88' : 'cc'); g.fill(); g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 1; g.stroke();
}
function drawRig(g) {
  const scene = sc(), xf = Live.xf; if (!xf) return; const tool = App.tool; const rigTool = ['bone', 'pose', 'ik', 'controller', 'weight', 'mesh', 'pin'].includes(tool);
  if (App.view.bones || rigTool) for (const id in scene.layers) {
    const arm = scene.layers[id]; if (arm.kind !== 'armature' || !arm.visible || arm.rig.showBones === false) continue; const cur = curArm() === arm;
    if (!rigTool && !cur && !App.view.bones) continue;
    for (const bid of arm.rig.order) {
      const gm = boneGeom(arm, bid, xf); const sel = App.sel.bones.includes(bid) && cur; const a = worldToScreen(...gm.head), b = worldToScreen(...gm.tip);
      drawKite(g, a, b, sel ? '#ffd166' : cur ? gm.b.color : '#8892a6', !cur); if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
      if (cur && App.view.zoom > 0.45) { g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '10px sans-serif'; g.fillText(gm.b.name, (a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 - 6); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(a[0], a[1], 2.6, 0, 7); g.fill();
    }
    if (cur) {
      const P = xf.pose(arm.id), CB = xf.childBase(arm.id);
      for (const ik of arm.rig.iks) { const c = P.ctl[ik.target]; if (!c) continue; const last = ik.bones[ik.bones.length - 1]; if (arm.rig.bones[last]) { const tp = worldToScreen(...boneGeom(arm, last, xf).tip), cp = worldToScreen(...M.pt(CB, c.x, c.y)); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(77,224,192,.7)'; g.beginPath(); g.moveTo(...tp); g.lineTo(...cp); g.stroke(); g.setLineDash([]); } }
      for (const c of arm.rig.controllers) { const q = P.ctl[c.id]; if (!q || c.type === 'slider') continue; const [sx, sy] = worldToScreen(...M.pt(CB, q.x, q.y)); const isIk = arm.rig.iks.some((k) => k.target === c.id); const on = App.sel.ctl === c.id; g.lineWidth = on ? 3 : 2; g.strokeStyle = isIk ? '#4de0c0' : c.color; g.fillStyle = on ? '#ffffff55' : '#00000055'; g.beginPath(); if (isIk) g.arc(sx, sy, 8, 0, 7); else { g.moveTo(sx, sy - 9); g.lineTo(sx + 9, sy); g.lineTo(sx, sy + 9); g.lineTo(sx - 9, sy); g.closePath(); } g.fill(); g.stroke(); if (App.view.zoom > 0.4) { g.fillStyle = '#fff'; g.font = '10px sans-serif'; g.fillText(c.name, sx + 11, sy - 8); } }
    }
  }
  // mesh
  const l = selLayers()[0]; if (l && l.mesh?.v && (App.view.mesh || ['mesh', 'weight', 'pin'].includes(tool))) {
    const v = meshToWorld(l, xf), t = l.mesh.t; const wm = tool === 'weight' || App.view.weights; const bone = App.sel.bone;
    const S = (i) => worldToScreen(v[2 * i], v[2 * i + 1]);
    if (wm && bone) for (let i = 0; i < t.length; i += 3) { const ws = [t[i], t[i + 1], t[i + 2]].map((k) => weightOf(l.mesh, k, bone)); const w = (ws[0] + ws[1] + ws[2]) / 3; const [r, gg, b] = heat(w); g.fillStyle = `rgba(${r},${gg},${b},.55)`; g.beginPath(); const p0 = S(t[i]), p1 = S(t[i + 1]), p2 = S(t[i + 2]); g.moveTo(...p0); g.lineTo(...p1); g.lineTo(...p2); g.closePath(); g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < t.length; i += 3) { const p0 = S(t[i]), p1 = S(t[i + 1]), p2 = S(t[i + 2]); g.moveTo(...p0); g.lineTo(...p1); g.lineTo(...p2); g.lineTo(...p0); } g.stroke();
    if (tool === 'mesh') { g.fillStyle = '#ffd166'; for (let i = 0; i < v.length / 2; i++) { const [x, y] = S(i); g.fillRect(x - 2.5, y - 2.5, 5, 5); } }
    if (tool === 'pin' || (l.mesh.pins || []).length) { const W = xf.world(l.id), A = getAnim(); for (const p of l.mesh.pins || []) { const [x, y] = worldToScreen(...M.pt(W, p.x + (A[`${l.id}.pin.${p.id}.x`] ?? 0), p.y + (A[`${l.id}.pin.${p.id}.y`] ?? 0))); g.fillStyle = App.sel.pin === p.id ? '#ff5d8f' : '#ff9db8'; g.strokeStyle = '#000'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.stroke(); } }
  }
  // kamera
  if (tool === 'camera' || App.sel.cam) { const gm = camGeom(); if (gm) { g.strokeStyle = '#ffb020'; g.lineWidth = 2; g.beginPath(); gm.corners.forEach((p, i) => { const [x, y] = worldToScreen(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.stroke(); g.fillStyle = '#ffb020'; for (const p of gm.corners) { const [x, y] = worldToScreen(p[0], p[1]); g.fillRect(x - 5, y - 5, 10, 10); } const c0 = worldToScreen(gm.x, gm.y), r0 = worldToScreen(gm.rot[0], gm.rot[1]); g.beginPath(); g.arc(c0[0], c0[1], 6, 0, 7); g.fill(); g.beginPath(); g.moveTo(...c0); g.lineTo(...r0); g.stroke(); g.beginPath(); g.arc(r0[0], r0[1], 6, 0, 7); g.fill(); } }
}
bus.on('overlay', drawRig);

/** hapus bone terpilih (dipakai perintah Delete) */
export function deleteSelectedBones() {
  const arm = curArm(); if (!arm || !App.sel.bones.length) return false; for (const id of App.sel.bones.slice()) removeBone(arm.rig, id);
  for (const l of Object.values(sc().layers)) if (l.bone && !arm.rig.bones[l.bone]) l.bone = null;
  App.sel.bones = []; App.sel.bone = null; bus.emit('selection'); commit('Hapus bone'); return true;
}
