/**
 * KOPE STUDIO - panels_parts.js : panel "Bagian" — rig MANUAL berbasis layer terpisah.
 * Pisahkan gambar karakter menjadi layer per bagian (kepala, mulut, mata, badan, lengan, kaki, ...), tetapkan tiap layer ke bagian,
 * lalu gabungkan kembali bila perlu. Layer yang ditetapkan otomatis terikat ke bone bernama sama (bila ada armature).
 * Pemisahan memakai alat yang sudah ada: Seleksi kotak (M) / Lasso (Q) / Slice (K) lalu "Potong ke layer baru", atau Deteksi bagian otomatis.
 */
import { h } from '../core/util.js';
import { App, sc, select, commit } from '../core/app.js';
import { bus } from '../core/bus.js';
import { PART_BY_KEY, PART_GROUPS } from '../engine/bodyparts.js';
import { createPartLayer, assignPart, unassignPart, mergePartGroup, partStatus, partName } from '../engine/partsops.js';
import { Selection } from '../engine/drawing.js';
import { selectionToLayer } from './tools_basic.js';
import { registerPanel } from './dock.js';
import { iconBtn, button, toast, promptBox, alertBox } from './widgets.js';
import { run } from './commands.js';

const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message || String(e), 'err'); } };

export async function cutSelectionToLayer() {
  if (!Selection.kind || !Selection.layerId) { toast('Buat seleksi dulu: Seleksi kotak (M), Lasso (Q) atau Slice (K) pada layer gambar.'); return null; }
  return selectionToLayer({ cut: true });
}

registerPanel({
  id: 'parts', title: 'Bagian', icon: 'layers', dock: 'left', events: ['change', 'selection', 'scene', 'project:replaced'],
  build(root) {
    const body = h('div', { class: 'pbody parts' }); root.append(body);
    const selId = () => App.sel.layers[0] || null;
    const done = (label, layer) => { if (layer) select(layer.id); commit(label); };
    const tools = h('div', { class: 'btnrow wrap' },
      button('Potong seleksi → layer', guard(cutSelectionToLayer), { ic: 'lasso', tip: 'Potong area seleksi (Marquee/Lasso/Slice) menjadi layer baru' }),
      button('Deteksi bagian…', () => run('layer.parts'), { ic: 'magic', tip: 'Pisahkan bagian yang tidak menyambung otomatis' }),
      button('Gabungkan terpilih', guard(() => run('layer.merge')), { ic: 'group', tip: 'Gabungkan layer gambar terpilih menjadi satu (Ctrl+Shift+M)' }),
      button('Layer sendiri…', guard(async () => { const n = await promptBox('Layer bagian sendiri', '', 'Nama bagian (mis. Telinga, Ekor, Topi):'); if (!n || !n.trim()) return; const l = createPartLayer('custom:' + n.trim()); done('Layer bagian: ' + n.trim(), l); }), { ic: 'plus', tip: 'Buat layer kosong untuk bagian buatan sendiri' }));
    function render() {
      const scene = sc(); const st = partStatus(scene); body.replaceChildren(tools,
        h('p', { class: 'hint' }, 'Alur manual: pisahkan gambar jadi layer per bagian → tetapkan ke bagian (↦) → rig/animasikan. Layer yang di dalam armature otomatis terikat ke bone bernama sama (Head, Chest, ...).'));
      for (const g of PART_GROUPS) {
        const have = g.keys.filter((k) => st[k]).length;
        const head = h('div', { class: 'phead' }, h('b', {}, g.label), h('small', {}, `${have}/${g.keys.length}`), h('span', { class: 'sp' }),
          iconBtn('plus', 'Buat layer kosong untuk semua bagian grup ini yang belum ada', guard(() => { let n = 0, last = null; for (const k of g.keys) if (!st[k]) { last = createPartLayer(k); n++; } if (!n) return toast('Semua bagian grup ini sudah punya layer'); done(`Layer bagian: ${g.label}`, last); })),
          iconBtn('group', `Gabungkan layer-layer grup ${g.label} menjadi satu`, guard(async () => { const r = await mergePartGroup(g.key); done('Gabungkan ' + g.label, r.layer); toast(`Digabung: ${r.layer.name}` + (r.warnings.length ? ' • ' + r.warnings[0] : '')); })));
        body.append(head);
        for (const k of g.keys) {
          const lid = st[k]; const l = lid && scene.layers[lid];
          const row = h('div', { class: 'prow' + (l ? ' has' : ''), 'data-part': k },
            h('span', { class: 'pdot' }, l ? '●' : '○'), h('span', { class: 'pname', tip: PART_BY_KEY[k]?.bone ? 'Bone: ' + PART_BY_KEY[k].bone : '' }, partName(k)), h('small', { class: 'pl' }, l ? l.name : '—'), h('span', { class: 'sp' }),
            l ? iconBtn('eye', 'Pilih layer bagian ini', () => select(lid)) : iconBtn('plus', 'Buat layer kosong untuk bagian ini', guard(() => done('Layer bagian: ' + partName(k), createPartLayer(k)))),
            iconBtn('link', 'Tetapkan layer yang sedang dipilih ke bagian ini', guard(() => { const id = selId(); if (!id) return toast('Pilih layer gambar dulu'); const r = assignPart(id, k); done('Tetapkan bagian: ' + partName(k), r.layer); toast(r.bone ? `Terikat ke bone ${r.bone.name}` : 'Ditetapkan (tidak ada armature/bone bernama sesuai)'); })),
            l ? iconBtn('close', 'Lepas penetapan (layer tetap ada)', () => { unassignPart(lid); commit('Lepas bagian'); }) : null);
          body.append(row);
        }
      }
      const customs = Object.values(scene.layers).filter((x) => x.partKey?.startsWith('custom:'));
      if (customs.length) { body.append(h('div', { class: 'phead' }, h('b', {}, 'Layer sendiri'))); for (const l of customs) body.append(h('div', { class: 'prow has' }, h('span', { class: 'pdot' }, '●'), h('span', { class: 'pname' }, partName(l.partKey)), h('small', { class: 'pl' }, l.name), h('span', { class: 'sp' }), iconBtn('eye', 'Pilih', () => select(l.id)), iconBtn('close', 'Lepas', () => { unassignPart(l.id); commit('Lepas bagian'); }))); }
    }
    bus.on('project:restored', render);
    return { refresh: render };
  },
});
