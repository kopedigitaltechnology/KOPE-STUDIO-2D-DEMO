/**
 * KOPE STUDIO - panels_autorig_rig.js : panel Auto Rigging (bagian 2) — Bone (hierarki + editor), Mesh & Bobot, IK/FK.
 * Mengedit RIG SESI (sebelum diterapkan). Setelah Apply Rig, rig menjadi layer biasa dan diedit dengan panel Rig/Mesh yang sudah ada.
 */
import { h } from '../core/util.js';
import { bus } from '../core/bus.js';
import { registerPanel } from './dock.js';
import { section, button, toast, confirmBox } from './widgets.js';
import { icon } from './icons.js';
import { AR, run, stage } from './autorig_ctx.js';
import { Stage, setTool, resetPose, setMode as setStageMode } from './autorig_stage.js';
import { normalizeWeights } from '../engine/mesh.js';
import { exactWeights } from '../engine/autorig/weights.js';

const EV = ['ar:change', 'ar:loaded', 'ar:select', 'ar:applied'];
const S_ = () => AR.session;
const row = (...k) => h('div', { class: 'ptool' }, ...k);
const dis = (b, off) => { b.disabled = !!off; return b; };
const changed = () => { const S = S_(); if (S) { S.report = null; S.done.test = false; } bus.emit('ar:change'); };
/** input angka lokal (tidak menyentuh undo proyek) */
function nf(label, get, set, { step = 1, min = -1e6, max = 1e6, digits = 2 } = {}) {
  const i = h('input', { type: 'number', step, class: 'mini', value: +(+get()).toFixed(digits) }); i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
  i.addEventListener('change', () => { let v = parseFloat(i.value); if (!Number.isFinite(v)) { i.value = +(+get()).toFixed(digits); return; } v = Math.max(min, Math.min(max, v)); set(v); i.value = +(+get()).toFixed(digits); changed(); });
  return h('label', { class: 'mini ar-nf' }, label, i);
}
const sel = (label, options, get, set) => { const s = h('select', {}, options.map(([v, t]) => h('option', { value: v }, t))); s.value = get(); s.addEventListener('change', () => set(s.value)); return row(h('label', { class: 'f-label' }, label), s); };

// ============ ar_bones ============
registerPanel({
  id: 'ar_bones', only: 'autorig', title: 'Bone', icon: 'bone', dock: 'right', events: [...EV],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); const rd = S?.rigData; if (!rd) return 'none|' + !!S?.done.separate; const r = rd.rig; const b = r.bones[AR.active.bone]; return [r.order.join(','), AR.active.bone, r.order.map((i) => r.bones[i].name + r.bones[i].parent).join(','), b ? [b.x, b.y, b.rot, b.len, b.min, b.max].join(':') : '', r.iks.length].join('|'); };
    function build() {
      body.replaceChildren(); const S = S_(); const rd = S?.rigData;
      if (!rd) { body.append(h('div', { class: 'empty' }, 'Belum ada bone.', h('br'), 'Tekan "Generate Bones" (atau Generate Rig) di panel Auto Rig.')); return; }
      const rig = rd.rig; const bid = AR.active.bone; const b = bid && rig.bones[bid]; const depth = (id) => { let d = 0, p = rig.bones[id]?.parent; while (p) { d++; p = rig.bones[p]?.parent; } return d; };
      body.append(h('div', { class: 'ptool' },
        button('Anak', () => { try { const nb = S.addChildBone(bid || rig.order[0]); AR.active.bone = nb.id; bus.emit('ar:select'); changed(); } catch (e) { toast(e.message, 'err'); } }, { ic: 'plus', tip: 'Tambah bone anak dari bone terpilih' }),
        dis(button('Hapus', async () => { if (!b) return; if (!(await confirmBox(`Hapus bone "${b.name}"? Anak naik ke induk; bobot & layer dipindah ke induk.`, 'Hapus bone', 'Hapus'))) return; try { AR.active.bone = S.deleteBone(bid); bus.emit('ar:select'); changed(); } catch (e) { toast(e.message, 'err'); } }, { ic: 'trash' }), !b),
        dis(button('', () => { if (S.reorderBone(bid, -1)) changed(); }, { ic: 'up', tip: 'Naikkan urutan di antara saudara' }), !b), dis(button('', () => { if (S.reorderBone(bid, 1)) changed(); }, { ic: 'down', tip: 'Turunkan urutan di antara saudara' }), !b),
        button('Cermin L→R', () => { try { const n = S.mirrorSide('L'); toast(`${n} bone kanan disamakan (cermin) dengan kiri`); changed(); } catch (e) { toast(e.message, 'err'); } }, { ic: 'mirror', tip: 'Salin pose bone kiri ke kanan secara cermin' }),
        button('R→L', () => { try { const n = S.mirrorSide('R'); toast(`${n} bone kiri disamakan dengan kanan`); changed(); } catch (e) { toast(e.message, 'err'); } }, { ic: 'mirror' })));
      const tree = h('div', { class: 'btree' });
      for (const id of rig.order) { const bb = rig.bones[id]; const canon = rd.names[id] || ''; const opt = /^(Hair|Skirt|Eye|Mouth|Custom|Brow)/.test(canon); const ik = rig.iks.some((k) => k.bones.includes(id)); tree.append(h('div', { class: 'brow' + (id === bid ? ' sel' : ''), style: { paddingLeft: 6 + depth(id) * 12 + 'px' }, onclick: () => { AR.active.bone = id; bus.emit('ar:select'); } }, icon('bone', 13), h('span', { class: 'bn' }, bb.name), opt ? h('small', { class: 'tagik sp' }, 'opsional') : null, ik ? h('small', { class: 'tagik' }, 'IK') : null, bb.min != null || bb.max != null ? h('small', { class: 'tagik' }, 'batas') : null)); }
      body.append(section(`Hierarki bone (${rig.order.length})`, [tree], { key: 'ar_tree' }));
      if (b) {
        const it = [];
        const nm = h('input', { type: 'text', value: b.name }); nm.addEventListener('keydown', (e) => e.stopPropagation()); nm.addEventListener('change', () => { b.name = nm.value.trim() || b.name; changed(); }); it.push(row(h('label', { class: 'f-label' }, 'Nama'), nm));
        it.push(sel('Induk', [['', '— akar —'], ...rig.order.filter((x) => x !== bid).map((x) => [x, rig.bones[x].name])], () => b.parent || '', (v) => { try { S.reparentBone(bid, v || null); changed(); } catch (e) { toast(e.message, 'err'); build(); } }));
        it.push(row(nf('X', () => b.x, (v) => { b.x = v; }), nf('Y', () => b.y, (v) => { b.y = v; }), nf('Rotasi°', () => b.rot, (v) => { b.rot = v; }), nf('Panjang', () => b.len, (v) => { b.len = Math.max(2, v); })));
        const lim = h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: b.min != null || b.max != null, onchange: (e) => { if (e.target.checked) { b.min = b.min ?? -90; b.max = b.max ?? 90; } else { b.min = b.max = null; } changed(); build(); } }), h('span', {}, 'Batas sudut sendi (rotation limit)'));
        it.push(lim); if (b.min != null || b.max != null) it.push(row(nf('Min°', () => b.min ?? -180, (v) => { b.min = v; }), nf('Maks°', () => b.max ?? 180, (v) => { b.max = v; })));
        it.push(h('p', { class: 'hint' }, 'Pivot = pangkal bone (titik putar). Di kanvas (alat Bone): seret pangkal untuk memindah, seret ujung untuk memutar/memanjangkan. Bobot tetap; ulangi Auto Weight bila perubahan besar.'));
        body.append(section('Editor bone: ' + b.name, it, { key: 'ar_bprop' }));
      }
      body.append(h('div', { class: 'btnrow' }, button('Alat Bone di kanvas', () => setTool('bone'), { ic: 'bone', cls: 'sm' })));
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});

// ============ ar_mesh ============
registerPanel({
  id: 'ar_mesh', only: 'autorig', title: 'Mesh & Bobot', icon: 'mesh', dock: 'right', events: [...EV, 'ar:view'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = '';
    const sk = () => { const S = S_(); if (!S?.items) return 'none|' + !!S?.done.bones; return [S.items.map((i) => i.key + i.mesh.v.length).join(','), AR.active.layer, AR.active.bone, AR.show.mesh, AR.show.weights, AR.brush.mode, AR.brush.strength, AR.brush.r, AR.brush.onlyLayer, S.done.weights, !!AR.busy, AR.tool].join('|'); };
    function build() {
      body.replaceChildren(); const S = S_(); if (!S?.items) { body.append(h('div', { class: 'empty' }, 'Belum ada mesh.', h('br'), 'Tekan "Generate Mesh" setelah bone dibuat.')); return; }
      const busy = !!AR.busy; const act = AR.active.layer && S.items.find((i) => i.key === AR.active.layer); let nv = 0, nt = 0; for (const i of S.items) { nv += i.mesh.v.length / 2; nt += i.mesh.t.length / 3; }
      const layerSel = h('select', {}, [h('option', { value: '' }, '— semua layer —'), ...S.items.map((i) => h('option', { value: i.key }, `${i.spec.label} (${i.mesh.v.length / 2} titik)`))]); layerSel.value = AR.active.layer || ''; layerSel.addEventListener('change', () => { AR.active.layer = layerSel.value || null; bus.emit('ar:select'); bus.emit('ar:change'); });
      const dens = h('select', {}, [['0.02', 'Rapat'], ['0.03', 'Sedang'], ['0.05', 'Jarang'], ['0.08', 'Sangat jarang']].map(([v, t]) => h('option', { value: v }, t))); dens.value = String(AR.prefs.density || '0.03'); if (!dens.value) dens.value = '0.03';
      body.append(section('Mesh editor', [
        h('p', { class: 'hint' }, `${S.items.length} layer • ${nv} titik • ${nt} segitiga`), row(h('label', { class: 'f-label' }, 'Layer'), layerSel), row(h('label', { class: 'f-label' }, 'Kerapatan'), dens),
        row(dis(button('Mesh ulang layer ini', () => { if (!act) return toast('Pilih layer dulu', 'err'); run('Mesh ulang ' + act.spec.label, (s) => s.remeshLayer(act.key, { density: +dens.value })).then((r) => r && toast(`${r.vertices} titik, ${r.triangles} segitiga${r.reweighted ? ' (bobot dihitung ulang)' : ''}`)); }, { ic: 'mesh', cls: 'sm' }), busy || !act), dis(button('Mesh ulang semua', () => { AR.prefs.density = +dens.value; AR.savePrefs(); stage.mesh({ density: +dens.value }); }, { cls: 'sm' }), busy)),
        h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: AR.show.mesh, onchange: (e) => { AR.show.mesh = e.target.checked; bus.emit('ar:view'); } }), h('span', {}, 'Tampilkan wireframe mesh di kanvas')),
        h('p', { class: 'hint' }, 'Mesh dibuat otomatis dari siluet (menutup 99%+ piksel buram). Edit titik satu per satu tersedia setelah Apply Rig lewat tool Mesh (U) di panel Mesh proyek.')], { key: 'ar_mesh' }));
      // bobot
      const rd = S.rigData; const bones = rd ? rd.rig.order.map((id) => [id, rd.rig.bones[id].name]) : []; const bsel = h('select', {}, [h('option', { value: '' }, '— pilih bone —'), ...bones.map(([id, n]) => h('option', { value: id }, n))]); bsel.value = AR.active.bone || ''; bsel.addEventListener('change', () => { AR.active.bone = bsel.value || null; bus.emit('ar:select'); bus.emit('ar:change'); });
      const mode = h('select', {}, [['add', 'Tambah'], ['subtract', 'Kurangi'], ['replace', 'Ganti'], ['smooth', 'Haluskan']].map(([v, t]) => h('option', { value: v }, t))); mode.value = AR.brush.mode; mode.addEventListener('change', () => { AR.brush.mode = mode.value; });
      const rng = (label, get, set, min, max, step) => { const r = h('input', { type: 'range', min, max, step, value: get() }); const v = h('span', { class: 'val' }, get()); r.addEventListener('input', () => { set(+r.value); v.textContent = r.value; bus.emit('ar:view'); }); return h('div', { class: 'field slider' }, h('label', { class: 'f-label' }, label), r, v); };
      body.append(section('Weight painting', [
        row(h('label', { class: 'f-label' }, 'Bone aktif'), bsel), row(h('label', { class: 'f-label' }, 'Mode'), mode), rng('Kekuatan', () => AR.brush.strength, (v) => { AR.brush.strength = v; }, 0.05, 1, 0.05), rng('Radius', () => AR.brush.r, (v) => { AR.brush.r = v; }, 4, 120, 1),
        h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!AR.show.weights, onchange: (e) => { AR.show.weights = e.target.checked; bus.emit('ar:view'); } }), h('span', {}, 'Peta panas pengaruh bone aktif (biru→merah)')),
        h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: !!AR.brush.onlyLayer, onchange: (e) => { AR.brush.onlyLayer = e.target.checked; } }), h('span', {}, 'Lukis hanya di layer terpilih')),
        row(button('Alat Cat Bobot', () => { if (!AR.active.bone) toast('Pilih bone aktif dulu', 'err'); setTool('weight'); AR.show.weights = true; bus.emit('ar:view'); }, { ic: 'weight', cls: 'primary sm' })),
        row(dis(button('Auto weight semua', () => stage.weights(), { cls: 'sm' }), busy || !S.done.mesh), dis(button('Auto weight layer ini', () => { if (!act) return toast('Pilih layer dulu', 'err'); run('Bobot ' + act.spec.label, (s) => s.reweightLayer(act.key)); }, { cls: 'sm' }), busy || !act)),
        row(dis(button('Haluskan', () => { try { const n = S_().smoothLayerWeights(act?.key || null, 2); toast(`Bobot dihaluskan (${n} layer)`); bus.emit('ar:change'); } catch (e) { toast(e.message, 'err'); } }, { cls: 'sm' }), !S.done.weights), dis(button('Normalisasi', () => { for (const i of S.items) { if (act && i.key !== act.key) continue; normalizeWeights(i.mesh); exactWeights(i.mesh); } S.report = null; bus.emit('ar:change'); toast('Bobot dinormalisasi (jumlah = 1, maks 4 pengaruh)'); }, { cls: 'sm' }), !S.done.weights)),
        h('p', { class: 'hint' }, 'Selalu ternormalisasi: jumlah bobot tiap titik = 1, maksimal 4 bone, tanpa titik kosong. Hasil dicek oleh Test Rig (lipatan/tarikan berlebih).')], { key: 'ar_wt' }));
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } } };
  },
});

// ============ ar_ik ============
const FK_BONES = [['UpperArm.L', 'Lengan atas L'], ['Forearm.L', 'Lengan bawah L'], ['UpperArm.R', 'Lengan atas R'], ['Forearm.R', 'Lengan bawah R'], ['Thigh.L', 'Paha L'], ['Shin.L', 'Betis L'], ['Thigh.R', 'Paha R'], ['Shin.R', 'Betis R'], ['Spine', 'Pinggang'], ['Head', 'Kepala']];
registerPanel({
  id: 'ar_ik', only: 'autorig', title: 'IK/FK', icon: 'ik', dock: 'right', events: [...EV, 'ar:pose', 'ar:mode'],
  build(root) {
    const body = h('div', { class: 'pbody' }); root.append(body); let key = ''; const live = [];
    const sk = () => { const S = S_(); const rd = S?.rigData; if (!rd) return 'none'; return [Object.keys(rd.ctl).join(','), rd.rig.iks.map((k) => k.mix + ':' + k.bend + ':' + k.enabled).join(','), Stage.mode].join('|'); };
    function build() {
      body.replaceChildren(); live.length = 0; const S = S_(); const rd = S?.rigData; if (!rd) { body.append(h('div', { class: 'empty' }, 'Belum ada bone/IK.', h('br'), 'Tekan "Generate Bones".')); return; }
      body.append(row(button(Stage.mode === 'pose' ? 'Mode Tes pose: aktif' : 'Masuk mode Tes pose', () => { if (!S.done.weights) return toast('Selesaikan Auto Weight dulu untuk menguji deformasi.', 'err'); setStageMode(Stage.mode === 'pose' ? 'edit' : 'pose'); }, { ic: 'pose', cls: 'primary sm' }), button('Reset pose', () => { resetPose(); }, { cls: 'sm' })), h('p', { class: 'hint' }, 'Di mode Tes pose: seret lingkaran oranye (target IK tangan/kaki) atau ujung bone (FK) di kanvas.'));
      const items = [];
      for (const k of Object.keys(rd.ctl)) {
        const c = rd.ctl[k], ik = rd.rig.iks.find((x) => x.id === c.ik); if (!ik) continue; const cur = h('span', { class: 'val' }, ik.mix.toFixed(2)); const r = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: ik.mix });
        r.addEventListener('input', () => { S.setIK(k, +r.value); cur.textContent = (+r.value).toFixed(2); delete AR.pose.vals[`ik.${ik.id}.mix`]; S.done.test = false; bus.emit('ar:pose'); });
        const bend = h('select', {}, [['1', 'Siku/lutut arah +'], ['-1', 'Siku/lutut arah −']].map(([v, t]) => h('option', { value: v }, t))); bend.value = String(ik.bend); bend.addEventListener('change', () => { ik.bend = +bend.value; changed(); });
        items.push(h('div', { class: 'ikbox' }, h('div', { class: 'fxhead' }, h('input', { type: 'checkbox', checked: ik.enabled !== false, onchange: (e) => { ik.enabled = e.target.checked; changed(); } }), h('b', {}, ik.name || k)), h('small', { class: 'hint' }, 'Rantai: ' + ik.bones.map((i) => rd.rig.bones[i]?.name).join(' → ') + ` • default ${ik.mix >= 0.5 ? 'IK' : 'FK'}`), h('div', { class: 'field slider' }, h('label', { class: 'f-label' }, 'FK ⇄ IK'), r, cur), row(h('label', { class: 'f-label' }, 'Arah tekuk'), bend)));
      }
      body.append(section('IK / FK (tangan & kaki)', items.length ? items : [h('p', { class: 'hint' }, 'Tidak ada IK (dimatikan di Opsi rig atau terhapus).')], { key: 'ar_ikl' }));
      const fk = []; for (const [n, lab] of FK_BONES) { const id = rd.ids[n]; if (!id) continue; const r = h('input', { type: 'range', min: -90, max: 90, step: 1, value: AR.pose.vals[`b.${id}.r`] ?? 0 }); const v = h('span', { class: 'val' }, r.value + '°'); r.addEventListener('input', () => { AR.pose.vals[`b.${id}.r`] = +r.value; v.textContent = r.value + '°'; if (Stage.mode !== 'pose' && S.done.weights) setStageMode('pose'); bus.emit('ar:pose'); }); live.push([id, r, v]); fk.push(h('div', { class: 'field slider' }, h('label', { class: 'f-label' }, lab), r, v)); }
      body.append(section('Uji FK (putar sendi)', [h('p', { class: 'hint' }, 'Menggeser slider memutar bone di pratinjau (tidak mengubah rig). Batas sendi dihormati.'), ...fk], { key: 'ar_fk', open: false }));
    }
    const sync = () => { for (const [id, r, v] of live) { const x = AR.pose.vals[`b.${id}.r`] ?? 0; if (document.activeElement !== r) { r.value = x; v.textContent = Math.round(x) + '°'; } } };
    bus.on('ar:pose', sync);
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } else sync(); } };
  },
});
