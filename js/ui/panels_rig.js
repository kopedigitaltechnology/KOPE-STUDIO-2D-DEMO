/** KOPE STUDIO - panels_rig.js : panel Rig (bone, IK/FK, constraint, kontrol, preset) & panel Mesh (mesh, auto weight, pin). */
import { h, M, clamp } from '../core/util.js';
import { App, sc, select, selectBone, commit, touch, selLayers, layerDrawable, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newLayer, isContainer, isBitmapKind } from '../core/model.js';
import { addBone, removeBone, reparent, mirrorBones, duplicateBones, newController, newIK, restWorlds, RIG_PRESET_LIST, applyPreset, cloneRig, boneChildren } from '../engine/rig.js';
import { generateMesh, gridMesh, autoWeights, normalizeWeights, clearWeights, replaceBoneWeights, paintWeights } from '../engine/mesh.js';
import { armatureOf, moveLayer, layerLocal, uniqueName, makeXform } from '../engine/layers.js';
import { saveRigPreset, listRigPresets, deleteRigPreset } from '../engine/project.js';
import { registerPanel } from './dock.js';
import { numField, slider, check, select as selField, colorField, textField, section, button, form, toast, promptBox, confirmBox, iconBtn } from './widgets.js';
import { getAnim, setP, hasTrack, addNew } from './edit.js';
import { icon } from './icons.js';
import { curArm, setMode } from './tools_rig.js';
import { layerWorld } from './tools_basic.js';

const arms = () => Object.values(sc().layers).filter((l) => l.kind === 'armature');
const selBone = (arm) => arm && App.sel.bone && arm.rig.bones[App.sel.bone];
const S = (f, label, get, set, o = {}) => f.add(numField({ label, get, set, ...o }));

function newArmature() { const scene = sc(); const l = newLayer('armature', { name: uniqueName(scene, 'Armature'), x: App.project.settings.width / 2, y: App.project.settings.height * 0.55 }); addNew(l, 'Armature baru'); return l; }

/** ikat layer ke bone (rigid) — memindahkan layer ke dalam armature bila belum */
export function bindToBone(arm, layer, boneId) {
  if (layer.id === arm.id || isContainer(layer)) return false; const scene = sc();
  if (armatureOf(scene, layer.id) !== arm) moveLayer(scene, layer.id, arm.id, arm.children.length);
  layer.bone = boneId; layer.mesh = null; return true;
}
export function nearestBone(arm, wx, wy) {
  const xf = makeXform(scene0(), {}); const CB = xf.childBase(arm.id); const [px, py] = M.pt(M.inv(CB), wx, wy); const rest = restWorlds(arm.rig); let best = null;
  for (const id of arm.rig.order) { const W = rest[id], b = arm.rig.bones[id]; const a = M.pt(W, 0, 0), c = M.pt(W, b.len, 0); const dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy || 1; const t = clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l2, 0, 1); const d = Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t); if (!best || d < best.d) best = { id, d }; }
  return best;
}
const scene0 = () => sc();

registerPanel({
  id: 'rig', title: 'Rig', icon: 'rig', dock: 'left', events: ['change', 'selection', 'frame', 'mode', 'scene'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    const sk = () => { const a = curArm(); return a ? [a.id, a.rig.order.join(','), App.sel.bones.join(','), App.sel.bone, a.rig.iks.map((i) => i.id).join(','), a.rig.controllers.map((c) => c.id).join(','), App.rigMode, arms().length].join('|') : 'none|' + arms().length; };
    function build() {
      f = form(); body.replaceChildren(); const arm = curArm(); const as = arms();
      body.append(h('div', { class: 'ptool' }, button('Armature baru', () => { newArmature(); }, { ic: 'rig' }), as.length > 1 ? (() => { const s = h('select', {}, as.map((a) => h('option', { value: a.id }, a.name))); s.value = arm?.id; s.addEventListener('change', () => select(s.value)); return s; })() : null,
        h('div', { class: 'seg' }, h('button', { class: 'btn sm' + (App.rigMode === 'setup' ? ' on' : ''), onclick: () => setMode('setup') }, 'Setup'), h('button', { class: 'btn sm' + (App.rigMode !== 'setup' ? ' on' : ''), onclick: () => setMode('pose') }, 'Pose'))));
      if (!arm) { body.append(h('div', { class: 'empty' }, 'Belum ada armature.', h('br'), 'Buat dengan tombol di atas, tool Bone (J), atau terapkan preset di bawah.')); body.append(presetSection(null)); return; }
      body.append(presetSection(arm));
      // pohon bone
      const tree = h('div', { class: 'btree' }); const depth = (id) => { let d = 0, p = arm.rig.bones[id]?.parent; while (p) { d++; p = arm.rig.bones[p]?.parent; } return d; };
      for (const id of arm.rig.order) { const b = arm.rig.bones[id]; const ik = arm.rig.iks.some((k) => k.bones.includes(id)); const row = h('div', { class: 'brow' + (App.sel.bones.includes(id) ? ' sel' : ''), style: { paddingLeft: 6 + depth(id) * 12 + 'px' } }, icon('bone', 13), h('span', { class: 'bn' }, b.name), ik ? h('small', { class: 'tagik' }, 'IK') : null, b.spring?.on ? h('small', { class: 'tagik sp' }, 'spring') : null); row.addEventListener('click', (e) => selectBone(arm.id, id, e.ctrlKey || e.shiftKey)); tree.append(row); }
      if (!arm.rig.order.length) tree.append(h('div', { class: 'empty' }, 'Belum ada bone. Gunakan tool Bone (J) lalu seret di kanvas.'));
      body.append(section('Bone', [h('div', { class: 'ptool' }, button('Anak', () => addChild(arm), { ic: 'plus', tip: 'Tambah bone anak dari bone terpilih' }), button('Hapus', () => { const ids = App.sel.bones.slice(); for (const id of ids) removeBone(arm.rig, id); for (const l of Object.values(sc().layers)) if (l.bone && !arm.rig.bones[l.bone]) l.bone = null; App.sel.bones = []; App.sel.bone = null; commit('Hapus bone'); }, { ic: 'trash' }), button('Duplikat', () => { const m = duplicateBones(arm.rig, App.sel.bones.slice()); App.sel.bones = Object.values(m); App.sel.bone = App.sel.bones[0]; commit('Duplikat bone'); }, { ic: 'copy' }), button('Mirror', () => { const m = mirrorBones(arm.rig, App.sel.bones.slice(), 0, true); if (m) { App.sel.bones = Object.values(m); App.sel.bone = App.sel.bones[0]; } commit('Mirror bone'); }, { ic: 'mirror', tip: 'Cerminkan bone terpilih (beserta anak & IK) terhadap sumbu X=0 armature' })), tree], { key: 'bones' }));
      const b = selBone(arm); if (b) body.append(boneProps(arm, b));
      body.append(bindSection(arm)); body.append(ikSection(arm)); body.append(ctlSection(arm));
      f.sync();
    }
    function presetSection(arm) {
      const sel = h('select', {}, RIG_PRESET_LIST.map((p) => h('option', { value: p.key }, p.name))); const cust = h('div', { class: 'plist small' }); (async () => { const ps = await listRigPresets().catch(() => []); for (const p of ps) cust.append(h('div', { class: 'pitem' }, h('div', { class: 'pinfo' }, h('b', {}, p.name), h('small', {}, `${Object.keys(p.rig.bones).length} bone`)), h('button', { class: 'btn sm', onclick: async () => { const a = arm || newArmature(); if (a.rig.order.length && !(await confirmBox('Ganti rig yang ada dengan preset ini? Ikatan layer ke bone lama mungkin lepas.'))) return; a.rig = cloneRig(p.rig); commit('Muat preset rig'); } }, 'Muat'), h('button', { class: 'ibtn sm', onclick: async () => { await deleteRigPreset(p.id); build(); } }, icon('trash', 13)))); })();
      return section('Preset rig', [h('div', { class: 'ptool' }, sel, button('Terapkan', () => { const a = arm || newArmature(); const s = App.project.settings.height / 720; applyPreset(a.rig, sel.value, s); App.sel.layers = [a.id]; bus.emit('selection'); commit('Preset rig: ' + sel.value); toast('Preset diterapkan. Ikat layer ke bone di bagian "Ikat layer".'); }, { ic: 'plus' })), arm ? button('Simpan rig ini sebagai preset…', async () => { const n = await promptBox('Simpan preset rig', arm.name, 'Nama preset:'); if (n) { await saveRigPreset(n, arm.rig); toast('Preset rig disimpan'); build(); } }, { ic: 'save' }) : null, cust], { key: 'rigpre', open: !arm || !arm.rig.order.length });
    }
    function addChild(arm) { const p = selBone(arm); const rest = restWorlds(arm.rig); const par = p || null; const x = par ? par.len : 0; const nb = addBone(arm.rig, { name: `bone${arm.rig.order.length + 1}`, parent: par?.id || null, x, y: 0, rot: 0, len: par ? par.len * 0.8 : 60 }); selectBone(arm.id, nb.id); commit('Tambah bone'); }
    function boneProps(arm, b) {
      const items = [f.add(textField({ label: 'Nama', get: () => b.name, set: (v) => { b.name = v; } }))];
      const parents = [['', '— akar —'], ...arm.rig.order.filter((id) => id !== b.id).map((id) => [id, arm.rig.bones[id].name])];
      items.push(f.add(selField({ label: 'Parent', get: () => b.parent || '', set: (v) => { reparent(arm.rig, b.id, v || null); }, options: parents })));
      items.push(S(f, 'X', () => b.x, (v) => { b.x = v; }, { step: 1 }), S(f, 'Y', () => b.y, (v) => { b.y = v; }, { step: 1 }), S(f, 'Rotasi', () => b.rot, (v) => { b.rot = v; }, { step: 1, unit: '°' }), S(f, 'Panjang', () => b.len, (v) => { b.len = Math.max(2, v); }, { step: 1 }), S(f, 'Skala X', () => b.sx, (v) => { b.sx = v; }, { step: 0.02 }), S(f, 'Skala Y', () => b.sy, (v) => { b.sy = v; }, { step: 0.02 }), f.add(colorField({ label: 'Warna', get: () => b.color, set: (v) => { b.color = v; } })));
      items.push(h('p', { class: 'hint' }, 'Nilai di atas adalah pose istirahat (rest). Untuk menganimasi, pakai tool Pose (W) di mode Animasi.'));
      // batas sendi
      items.push(f.add(check({ label: 'Batas sudut sendi', get: () => b.min != null || b.max != null, set: (v) => { if (v) { b.min = b.min ?? -90; b.max = b.max ?? 90; } else { b.min = b.max = null; } } })));
      if (b.min != null || b.max != null) items.push(S(f, 'Sudut min', () => b.min ?? -180, (v) => { b.min = v; }, { step: 1, unit: '°' }), S(f, 'Sudut maks', () => b.max ?? 180, (v) => { b.max = v; }, { step: 1, unit: '°' }));
      // constraint aim
      const ctls = arm.rig.controllers.filter((c) => c.type !== 'slider'); items.push(f.add(check({ label: 'Constraint: Aim ke kontrol', get: () => !!b.aim, set: (v) => { b.aim = v ? { ctl: ctls[0]?.id || null, offset: 0, mix: 1 } : null; } })));
      if (b.aim) items.push(f.add(selField({ label: 'Kontrol target', get: () => b.aim.ctl || '', set: (v) => { b.aim.ctl = v || null; }, options: [['', '—'], ...ctls.map((c) => [c.id, c.name])] })), S(f, 'Offset sudut', () => b.aim.offset || 0, (v) => { b.aim.offset = v; }, { step: 1 }), S(f, 'Mix', () => b.aim.mix ?? 1, (v) => { b.aim.mix = v; }, { step: 0.05, min: 0, max: 1 }));
      // copy rotation
      items.push(f.add(check({ label: 'Constraint: Salin rotasi bone lain', get: () => !!b.copy, set: (v) => { b.copy = v ? { bone: arm.rig.order.find((i) => i !== b.id && !boneChildren(arm.rig, b.id).includes(i)) || null, mix: 1, offset: 0 } : null; } })));
      if (b.copy) items.push(f.add(selField({ label: 'Bone sumber', get: () => b.copy.bone || '', set: (v) => { b.copy.bone = v || null; }, options: [['', '—'], ...arm.rig.order.filter((i) => i !== b.id).map((i) => [i, arm.rig.bones[i].name])] })), S(f, 'Offset', () => b.copy.offset || 0, (v) => { b.copy.offset = v; }, { step: 1 }), S(f, 'Mix', () => b.copy.mix ?? 1, (v) => { b.copy.mix = v; }, { step: 0.05, min: 0, max: 1 }));
      // secondary motion
      b.spring = b.spring || { on: false, k: 0.22, d: 0.55, amt: 1 };
      items.push(f.add(check({ label: 'Secondary motion (pegas / overlap otomatis)', get: () => b.spring.on, set: (v) => { b.spring.on = v; } })));
      if (b.spring.on) items.push(S(f, 'Kekakuan', () => b.spring.k, (v) => { b.spring.k = v; }, { step: 0.01, min: 0.01, max: 1, digits: 2 }), S(f, 'Redaman', () => b.spring.d, (v) => { b.spring.d = v; }, { step: 0.01, min: 0, max: 1, digits: 2 }), S(f, 'Jumlah', () => b.spring.amt, (v) => { b.spring.amt = v; }, { step: 0.05, min: 0, max: 3, digits: 2 }));
      return section('Properti bone: ' + b.name, items, { key: 'boneprops' });
    }
    function bindSection(arm) {
      const it = [h('p', { class: 'hint' }, 'Ikat layer ke bone agar mengikuti gerakannya (rigid). Untuk deformasi halus, pakai panel Mesh (bobot).'),
        h('div', { class: 'btnrow' }, button('Ikat ke bone terpilih', () => { const b = selBone(arm); if (!b) return toast('Pilih bone dulu'); let n = 0; for (const l of selLayers()) if (bindToBone(arm, l, b.id)) n++; commit('Ikat ke bone'); toast(`${n} layer diikat ke ${b.name}`); }), button('Ikat otomatis (terdekat)', () => { let n = 0; const xf = makeXform(sc(), {}); for (const l of selLayers()) { if (isContainer(l)) continue; const W = xf.world(l.id); const b0 = l.pivot; const c = M.pt(W, b0.x, b0.y); const nb = nearestBone(arm, c[0], c[1]); if (nb && bindToBone(arm, l, nb.id)) n++; } commit('Ikat otomatis'); toast(`${n} layer diikat ke bone terdekat`); }), button('Lepas ikatan', () => { for (const l of selLayers()) { l.bone = null; } commit('Lepas ikatan'); }))];
      return section('Ikat layer ke bone', it, { key: 'bind', open: false });
    }
    function ikSection(arm) {
      const items = [];
      if (!arm.rig.iks.length) items.push(h('p', { class: 'hint' }, 'Belum ada IK. Pakai tool IK (Shift+I): klik bone ujung rantai.'));
      for (const ik of arm.rig.iks) {
        const mixPath = `${arm.id}.ik.${ik.id}.mix`; const mixF = slider({ label: 'IK ⇄ FK', get: () => getAnim()[mixPath] ?? ik.mix, set: (v) => setP(mixPath, v), min: 0, max: 1, step: 0.01 }); f.add(mixF);
        items.push(h('div', { class: 'ikbox' }, h('div', { class: 'fxhead' }, h('input', { type: 'checkbox', checked: ik.enabled !== false, onchange: (e) => { ik.enabled = e.target.checked; commit('IK aktif'); } }), h('b', {}, ik.name), h('span', { class: 'spacer' }), h('button', { class: 'btn sm', tip: 'Ganti IK/FK (kunci di frame ini bila mode Animasi)', onclick: () => { const cur = getAnim()[mixPath] ?? ik.mix; setP(mixPath, cur > 0.5 ? 0 : 1); commit('Ganti IK/FK'); } }, 'IK/FK'), h('button', { class: 'ibtn sm', onclick: () => { arm.rig.iks = arm.rig.iks.filter((x) => x !== ik); commit('Hapus IK'); } }, icon('trash', 13))),
          h('small', { class: 'hint' }, 'Rantai: ' + ik.bones.map((i) => arm.rig.bones[i]?.name).join(' → ')), mixF.el,
          f.add(selField({ label: 'Arah tekuk', get: () => String(ik.bend), set: (v) => { ik.bend = parseInt(v); }, options: [['1', 'Siku ke satu sisi'], ['-1', 'Siku ke sisi lain']] })),
          f.add(selField({ label: 'Target', get: () => ik.target || '', set: (v) => { ik.target = v || null; }, options: [['', '—'], ...arm.rig.controllers.filter((c) => c.type !== 'slider').map((c) => [c.id, c.name])] }))));
      }
      const b = selBone(arm); items.push(button('IK dari bone terpilih (2 tulang)', () => { if (!b) return toast('Pilih bone ujung rantai'); const chain = [b.id]; if (b.parent) chain.unshift(b.parent); const tip = M.pt(restWorlds(arm.rig)[b.id], b.len, 0); const c = newController({ name: `Target IK ${arm.rig.iks.length + 1}`, x: tip[0], y: tip[1] }); arm.rig.controllers.push(c); arm.rig.iks.push(newIK({ name: 'IK ' + b.name, bones: chain, target: c.id, mix: 1 })); commit('Tambah IK'); }, { ic: 'ik' }));
      return section('IK / FK', items, { key: 'ik', open: !!arm.rig.iks.length });
    }
    function ctlSection(arm) {
      const items = [];
      for (const c of arm.rig.controllers) {
        const row = [h('div', { class: 'fxhead' }, h('b', {}, c.name + (c.type === 'slider' ? ' (slider)' : '')), h('span', { class: 'spacer' }), h('button', { class: 'ibtn sm', onclick: () => { arm.rig.controllers = arm.rig.controllers.filter((x) => x !== c); for (const k of arm.rig.iks) if (k.target === c.id) k.target = null; for (const bb of Object.values(arm.rig.bones)) if (bb.aim?.ctl === c.id) bb.aim.ctl = null; commit('Hapus kontrol'); } }, icon('trash', 13)))];
        row.push(f.add(textField({ label: 'Nama', get: () => c.name, set: (v) => { c.name = v; } })));
        if (c.type === 'slider') {
          const p = `${arm.id}.c.${c.id}.v`; const sv = slider({ label: 'Nilai', get: () => getAnim()[p] ?? c.v ?? 0, set: (v) => setP(p, v), min: 0, max: 1, step: 0.01 }); f.add(sv); row.push(sv.el);
          (c.maps || []).forEach((m, i) => row.push(h('div', { class: 'maprow' }, h('span', {}, `${arm.rig.bones[m.bone]?.name || '?'}.${m.prop}`), numFld(() => m.a, (v) => { m.a = v; }, 'dari'), numFld(() => m.b, (v) => { m.b = v; }, 'ke'), h('button', { class: 'ibtn sm', onclick: () => { c.maps.splice(i, 1); commit('Hapus map'); } }, icon('close', 12)))));
          const bsel = selBone(arm); row.push(h('div', { class: 'btnrow' }, ...['r', 'x', 'y', 'sx', 'sy'].map((pr) => button('+ ' + (pr === 'r' ? 'rotasi' : pr), () => { if (!bsel) return toast('Pilih bone dulu'); c.maps = c.maps || []; c.maps.push({ bone: bsel.id, prop: pr, a: 0, b: pr === 'r' ? 45 : pr.startsWith('s') ? 1.3 : 20 }); commit('Tambah map slider'); }))));
        }
        items.push(h('div', { class: 'ikbox' }, ...row));
      }
      items.push(h('div', { class: 'btnrow' }, button('Kontrol titik', () => { arm.rig.controllers.push(newController({ name: `Kontrol ${arm.rig.controllers.length + 1}`, x: 0, y: 0 })); commit('Tambah kontrol'); }, { ic: 'controller' }), button('Slider', () => { arm.rig.controllers.push(newController({ name: `Slider ${arm.rig.controllers.length + 1}`, type: 'slider', v: 0 })); commit('Tambah slider'); }, { ic: 'plus' })));
      return section('Kontroler kustom', items, { key: 'ctl', open: false });
    }
    function numFld(get, set, label) { const i = h('input', { type: 'number', step: 'any', class: 'mini' }); i.value = get(); i.addEventListener('keydown', (e) => e.stopPropagation()); i.addEventListener('change', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) { set(v); commit('Edit map'); } }); return h('label', { class: 'mini' }, label, i); }
    function refresh() { const k = sk(); if (k !== key) { key = k; build(); } else f.sync(); }
    return { refresh };
  },
});

// ---------- MESH ----------
registerPanel({
  id: 'mesh', title: 'Mesh', icon: 'mesh', dock: 'right', events: ['change', 'selection', 'mode'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    const sk = () => { const l = selLayers()[0]; return l ? [l.id, l.kind, !!l.mesh, l.mesh?.v.length, l.mesh?.pins?.length, App.sel.bone, App.view.weights, curArm()?.id, curArm()?.rig.order.length].join('|') : 'none'; };
    function build() {
      f = form(); body.replaceChildren(); const l = selLayers()[0];
      if (!l || !isBitmapKind(l)) { body.append(h('div', { class: 'empty' }, 'Pilih layer gambar/raster untuk membuat mesh deformasi.')); return; }
      const arm = armatureOf(sc(), l.id); const o = App.opts.mesh;
      body.append(section('Buat mesh', [S(f, 'Kerapatan (px)', () => o.density, (v) => { o.density = v; }, { min: 8, max: 200, step: 2 }), S(f, 'Ambang alpha', () => o.threshold, (v) => { o.threshold = v; }, { min: 1, max: 250, step: 1 }),
        h('div', { class: 'btnrow' }, button('Dari siluet', () => { const d = layerDrawable(l); if (!d) return; l.mesh = generateMesh(d, l.w, l.h, { density: o.density, threshold: o.threshold }); commit('Buat mesh'); toast(`Mesh: ${l.mesh.v.length / 2} titik, ${l.mesh.t.length / 3} segitiga`); }, { ic: 'mesh' }), button('Grid', () => { l.mesh = gridMesh(l.w, l.h, o.density); commit('Mesh grid'); }), button('Hapus mesh', () => { l.mesh = null; commit('Hapus mesh'); })),
        l.mesh ? h('p', { class: 'hint' }, `${l.mesh.v.length / 2} titik • ${l.mesh.t.length / 3} segitiga • ${(l.mesh.pins || []).length} pin`) : h('p', { class: 'hint' }, 'Mesh dibuat dari alpha gambar (Delaunay). Edit titik dengan tool Mesh (U).')], { key: 'meshgen' }));
      if (!l.mesh) return;
      const items = [];
      if (!arm) items.push(h('p', { class: 'hint' }, 'Layer belum di dalam armature. Pindahkan ke armature (tombol di bawah) untuk skinning.'), button('Masukkan ke armature', () => { const a = curArm(true); if (a) { moveLayer(sc(), l.id, a.id, a.children.length); l.bone = null; commit('Masukkan ke armature'); } }));
      else {
        const bones = arm.rig.order.map((id) => [id, arm.rig.bones[id].name]); items.push(f.add(selField({ label: 'Bone aktif (cat)', get: () => App.sel.bone || '', set: (v) => { selectBone(arm.id, v || null); App.sel.layers = [l.id]; bus.emit('selection'); }, options: [['', '—'], ...bones] })));
        items.push(h('div', { class: 'btnrow' }, button('Auto weight', () => { const Lm = layerLocal(l, (k) => l[k]); const ids = App.sel.bones.length > 1 ? App.sel.bones : null; autoWeights(l.mesh, Lm, arm.rig, restWorlds(arm.rig), { boneIds: ids }); commit('Auto weight'); toast('Bobot dihitung dari jarak ke bone. Rapikan dengan tool Cat bobot (Y).'); }, { ic: 'weight', tip: 'Hitung bobot dari jarak titik mesh ke segmen bone (semua bone, atau bone yang dipilih bila >1)' }), button('Cat bobot', () => setTool('weight'), { ic: 'weight' }), button('Bersihkan', () => { clearWeights(l.mesh); commit('Bersihkan bobot'); }), button('Normalisasi', () => { normalizeWeights(l.mesh); commit('Normalisasi bobot'); })));
        items.push(f.add(check({ label: 'Tampilkan peta panas bobot', get: () => App.view.weights, set: (v) => { App.view.weights = v; bus.emit('view'); } })));
        const to = h('select', {}, bones.map(([id, n]) => h('option', { value: id }, n))); items.push(h('div', { class: 'ptool' }, h('span', {}, 'Pindahkan bobot bone aktif →'), to, button('Pindah', () => { if (!App.sel.bone) return toast('Pilih bone aktif'); replaceBoneWeights(l.mesh, App.sel.bone, to.value); commit('Pindah bobot'); })));
      }
      body.append(section('Skinning & bobot', items, { key: 'skin' }));
      const pins = l.mesh.pins || []; const pi = [S(f, 'Radius pengaruh pin', () => l.mesh.pinRadius || Math.max(60, Math.hypot(l.w, l.h) * 0.35), (v) => { l.mesh.pinRadius = v; }, { min: 5, max: 4000, step: 5 }), h('p', { class: 'hint' }, pins.length ? `${pins.length} pin. Seret pin dengan tool Pin (Shift+P) di mode Animasi untuk deformasi yang dikeyframe.` : 'Belum ada pin. Tool Pin (Shift+P): klik di mesh untuk menambah.'), button('Hapus semua pin', () => { l.mesh.pins = []; commit('Hapus pin'); }), button('Tool Pin', () => setTool('pin'), { ic: 'pin' })];
      body.append(section('Pin deformasi', pi, { key: 'pins', open: false }));
      f.sync();
    }
    function refresh() { const k = sk(); if (k !== key) { key = k; build(); } else f.sync(); }
    return { refresh };
  },
});
