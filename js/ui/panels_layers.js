/** KOPE STUDIO - panels_layers.js : panel Layer (outliner pohon, drag&drop, multi-select) & panel Aset/Pustaka. */
import { h, M } from '../core/util.js';
import { App, sc, select, commit, touch, Assets } from '../core/app.js';
import { bus } from '../core/bus.js';
import { isContainer, KIND_LABEL, isBitmapKind } from '../core/model.js';
import { moveLayer, containerArray, isAncestor, layerBounds } from '../engine/layers.js';
import { saveToLibrary, listLibrary, deleteLibrary, addFromLibrary } from '../engine/project.js';
import { newLayer } from '../core/model.js';
import { canvasToImageLayer } from '../engine/importers.js';
import { registerPanel } from './dock.js';
import { icon } from './icons.js';
import { contextMenu, promptBox, toast, iconBtn, confirmBox } from './widgets.js';
import { run, layerMenu } from './commands.js';
import { addNew } from './edit.js';

const KIND_ICON = { image: 'image', raster: 'brush', vector: 'vector', text: 'text', group: 'group', armature: 'bone', adjustment: 'adjust', particles: 'particles', null: 'null' };
let anchorId = null;

registerPanel({
  id: 'layers', title: 'Layer', icon: 'layers', dock: 'left', events: ['change', 'selection', 'scene', 'project:replaced'],
  build(root) {
    const tb = h('div', { class: 'ptool' },
      iconBtn('plus', 'Layer baru', (e) => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom + 2, ['raster', 'vector', 'text', 'group', 'armature', 'adjustment', 'particles', 'null'].map((k) => ({ label: { raster: 'Raster', vector: 'Vektor', text: 'Teks', group: 'Grup kosong', armature: 'Armature (rig)', adjustment: 'Adjustment', particles: 'Emitter partikel', null: 'Null' }[k], icon: KIND_ICON[k], run: () => run('layer.' + k) }))); }),
      iconBtn('group', 'Kelompokkan (Ctrl+G)', () => run('edit.group')), iconBtn('ungroup', 'Lepas grup', () => run('edit.ungroup')), iconBtn('copy', 'Duplikat (Ctrl+D)', () => run('edit.duplicate')), iconBtn('trash', 'Hapus', () => run('edit.delete')),
      iconBtn('up', 'Naikkan', () => run('layer.up')), iconBtn('down', 'Turunkan', () => run('layer.down')));
    const list = h('div', { class: 'tree' }); root.append(tb, list);
    list.addEventListener('contextmenu', (e) => { e.preventDefault(); const row = e.target.closest('.lrow'); layerMenu(e.clientX, e.clientY, row?.dataset.id); });
    list.addEventListener('pointerdown', (e) => { if (!e.target.closest('.lrow')) { select([]); } });
    let drag = null, ind = null;
    const rowFromPoint = (x, y) => { const el = document.elementFromPoint(x, y)?.closest?.('.lrow'); return el && list.contains(el) ? el : null; };
    function renderRows() {
      const scene = sc(); list.replaceChildren(); const sel = new Set(App.sel.layers);
      const walk = (ids, depth) => {
        for (let i = ids.length - 1; i >= 0; i--) {
          const l = scene.layers[ids[i]]; if (!l) continue; const cont = isContainer(l);
          const row = h('div', { class: 'lrow' + (sel.has(l.id) ? ' sel' : '') + (l.locked ? ' locked' : '') + (!l.visible ? ' hidden' : ''), 'data-id': l.id, style: { paddingLeft: 6 + depth * 14 + 'px' } });
          const grip = h('span', { class: 'grip', tip: 'Seret untuk memindah / memasukkan ke grup' }, icon('more', 13)); grip.addEventListener('pointerdown', (e) => startDrag(e, l.id, row));
          const arrow = cont ? h('span', { class: 'arrow', onclick: (e) => { e.stopPropagation(); l.open = !l.open; touch(); } }, icon(l.open ? 'downc' : 'right', 12)) : h('span', { class: 'arrow' });
          const badges = h('span', { class: 'badges' }, l.mask ? icon('mask', 11) : null, l.clip ? icon('link', 11) : null, l.matte ? icon('layers', 11) : null, l.fx?.length ? icon('fx', 11) : null, l.mesh?.v ? icon('mesh', 11) : null, l.bone ? icon('bone', 11) : null, l.parent ? icon('link', 11) : null);
          const name = h('span', { class: 'lname', tip: `${KIND_LABEL[l.kind]}${l.parent ? ' • parent: ' + (scene.layers[l.parent]?.name || '?') : ''}` }, l.name);
          const eye = h('button', { class: 'ibtn sm' + (l.visible ? '' : ' off'), tip: 'Tampil/sembunyi', onclick: (e) => { e.stopPropagation(); l.visible = !l.visible; commit('Visibilitas'); } }, icon(l.visible ? 'eye' : 'eyeoff', 14));
          const lock = h('button', { class: 'ibtn sm' + (l.locked ? ' on' : ''), tip: 'Kunci', onclick: (e) => { e.stopPropagation(); l.locked = !l.locked; commit('Kunci'); } }, icon(l.locked ? 'lock' : 'unlock', 14));
          row.append(grip, arrow, h('span', { class: 'kind' }, icon(KIND_ICON[l.kind] || 'layers', 15)), name, badges, eye, lock);
          row.addEventListener('click', (e) => { e.stopPropagation(); if (e.shiftKey && anchorId && scene.layers[anchorId]) { const order = [...list.querySelectorAll('.lrow')].map((r) => r.dataset.id); const a = order.indexOf(anchorId), b = order.indexOf(l.id); select(order.slice(Math.min(a, b), Math.max(a, b) + 1)); } else if (e.ctrlKey || e.metaKey) select(l.id, true); else { select(l.id); } anchorId = l.id; });
          name.addEventListener('dblclick', async (e) => { e.stopPropagation(); const n = await promptBox('Ganti nama layer', l.name); if (n) { l.name = n; commit('Ganti nama'); } });
          list.append(row); if (cont && l.open) walk(l.children, depth + 1);
        }
      };
      walk(scene.root, 0); if (!scene.root.length) list.append(h('div', { class: 'empty' }, 'Belum ada layer.', h('br'), 'Impor gambar (File → Impor) atau buat layer baru (+).'));
    }
    function startDrag(e, id, row) {
      e.preventDefault(); e.stopPropagation(); grip(e.currentTarget); drag = { id, moved: false, x: e.clientX, y: e.clientY, row };
      const mv = (ev) => {
        if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return; drag.moved = true; row.classList.add('dragging'); ind?.remove(); ind = null;
        const t = rowFromPoint(ev.clientX, ev.clientY); drag.t = null; if (!t || t.dataset.id === id) return; const tid = t.dataset.id, tl = sc().layers[tid]; const r = t.getBoundingClientRect(); const f = (ev.clientY - r.top) / r.height;
        let mode = f < 0.28 ? 'above' : f > 0.72 ? 'below' : (isContainer(tl) ? 'into' : f < 0.5 ? 'above' : 'below'); if (isAncestor(sc(), id, tid)) return;
        drag.t = { tid, mode }; ind = h('div', { class: 'dropind ' + mode }); t.append(ind);
      };
      const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); ind?.remove(); ind = null; row.classList.remove('dragging'); const d = drag; drag = null; if (!d.moved || !d.t) return; doMove(d.id, d.t.tid, d.t.mode); };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    }
    const grip = () => {};
    function doMove(id, tid, mode) {
      const scene = sc(); const ids = App.sel.layers.includes(id) ? App.sel.layers.filter((x) => x !== tid && !isAncestor(scene, x, tid)) : [id];
      for (const mid of ids) {
        if (mode === 'into') { moveLayer(scene, mid, tid, scene.layers[tid].children.length); scene.layers[tid].open = true; continue; }
        const loc = containerArray(scene, tid); if (!loc) continue; const idx = loc.arr.indexOf(tid) + (mode === 'above' ? 1 : 0); moveLayer(scene, mid, loc.cont, idx);
      }
      commit('Pindahkan layer');
    }
    return { refresh: renderRows };
  },
});

// ---------- ASET & PUSTAKA ----------
registerPanel({
  id: 'assets', title: 'Aset', icon: 'image', dock: 'left', events: ['assets', 'library', 'project:replaced', 'change'],
  build(root) {
    const grid = h('div', { class: 'agrid' }), lib = h('div', { class: 'agrid' });
    const tb = h('div', { class: 'ptool' }, iconBtn('import', 'Impor gambar', () => run('file.importImages')), iconBtn('audio', 'Impor audio', () => run('file.importAudio')), iconBtn('open', 'Impor karakter (.kopechar)', () => run('file.importChar')), iconBtn('save', 'Ekspor karakter terpilih', () => run('file.exportChar')));
    root.append(tb, h('div', { class: 'sec-title' }, 'Aset proyek'), grid, h('div', { class: 'sec-title' }, 'Pustaka global (semua proyek)'), lib);
    const thumb = (rec, meta) => { if (meta.type !== 'image' || !rec?.bmp) return h('div', { class: 'athumb audio' }, icon('audio', 22)); const c = h('canvas', { class: 'athumb', width: 64, height: 64 }); const g = c.getContext('2d'); const k = Math.min(64 / rec.bmp.width, 64 / rec.bmp.height); g.drawImage(rec.bmp, (64 - rec.bmp.width * k) / 2, (64 - rec.bmp.height * k) / 2, rec.bmp.width * k, rec.bmp.height * k); return c; };
    async function refresh() {
      grid.replaceChildren(); const used = new Set(); for (const s of App.project.scenes) for (const id in s.layers) { const l = s.layers[id]; if (l.asset) used.add(l.asset); for (const v of l.variants || []) used.add(v.asset); } for (const s of App.project.scenes) for (const c of s.audio) used.add(c.asset);
      const metas = Object.values(App.project.assets); if (!metas.length) grid.append(h('div', { class: 'empty' }, 'Belum ada aset.'));
      for (const m of metas) {
        const rec = Assets.map.get(m.id); const it = h('div', { class: 'aitem' + (used.has(m.id) ? '' : ' unused'), tip: `${m.name} • ${m.w ? m.w + '×' + m.h : m.type}${used.has(m.id) ? '' : ' • tidak dipakai'}` }, thumb(rec, m), h('span', {}, m.name));
        it.addEventListener('click', async () => { if (m.type !== 'image') return; const c = document.createElement('canvas'); c.width = m.w; c.height = m.h; c.getContext('2d').drawImage(rec.bmp, 0, 0); const l = await canvasToImageLayer(c, m.name, (App.project.settings.width - m.w) / 2, (App.project.settings.height - m.h) / 2); l.asset = m.id; addNew(l, 'Layer dari aset'); });
        it.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [{ label: 'Tambahkan ke pustaka global', icon: 'save', run: async () => { await saveToLibrary(m.id); toast('Disimpan ke pustaka'); } }, { label: 'Hapus aset', icon: 'trash', disabled: used.has(m.id), run: () => { Assets.remove?.(m.id); delete App.project.assets[m.id]; commit('Hapus aset'); bus.emit('assets'); } }]); });
        grid.append(it);
      }
      lib.replaceChildren(); const items = await listLibrary().catch(() => []); if (!items.length) lib.append(h('div', { class: 'empty' }, 'Pustaka kosong. Klik-kanan aset → "Tambahkan ke pustaka global".'));
      for (const r of items) { let el; if (r.type === 'image') { el = h('canvas', { class: 'athumb', width: 64, height: 64 }); createImageBitmap(r.blob).then((b) => { const g = el.getContext('2d'); const k = Math.min(64 / b.width, 64 / b.height); g.drawImage(b, (64 - b.width * k) / 2, (64 - b.height * k) / 2, b.width * k, b.height * k); }).catch(() => {}); } else el = h('div', { class: 'athumb audio' }, icon('audio', 22)); const it = h('div', { class: 'aitem', tip: r.name }, el, h('span', {}, r.name)); it.addEventListener('click', async () => { const aid = await addFromLibrary(r.id); if (aid && r.type === 'image') { const m = App.project.assets[aid]; const c = document.createElement('canvas'); c.width = m.w; c.height = m.h; c.getContext('2d').drawImage(Assets.map.get(aid).bmp, 0, 0); const l = await canvasToImageLayer(c, m.name, (App.project.settings.width - m.w) / 2, (App.project.settings.height - m.h) / 2); l.asset = aid; addNew(l, 'Layer dari pustaka'); } else toast('Aset ditambahkan ke proyek'); }); it.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [{ label: 'Hapus dari pustaka', icon: 'trash', run: async () => { if (await confirmBox('Hapus dari pustaka global?')) deleteLibrary(r.id); } }]); }); lib.append(it); }
    }
    return { refresh };
  },
});
