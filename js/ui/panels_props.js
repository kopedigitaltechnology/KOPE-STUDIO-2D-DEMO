/** KOPE STUDIO - panels_props.js : panel Properti (transform, tampilan, mask/matte, parent, per-jenis layer) & panel Efek. */
import { h, M, clone } from '../core/util.js';
import { App, sc, select, commit, touch, selLayers, activeAction, Assets, selectCamera, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { BLEND_MODES, BLEND_LABELS, KIND_LABEL, isContainer, newFill, newStroke } from '../core/model.js';
import { setParentLink, layerBounds, flatList, isAncestor } from '../engine/layers.js';
import { rectShape, ellipseShape } from '../engine/paths.js';
import { FX, FX_TYPES, makeFx } from '../engine/effects.js';
import { canvasToBlob } from '../core/util.js';
import { registerPanel } from './dock.js';
import { numField, slider, check, select as selField, colorField, textField, section, button, form, toast } from './widgets.js';
import { getAnim, pv, setP, hasTrack, keySelection, unkeySelection } from './edit.js';
import { icon } from './icons.js';
import { run } from './commands.js';
import { pickFiles } from '../core/util.js';

const L = () => selLayers();
const first = () => selLayers()[0];
const FONTS = [['Inter, Arial, sans-serif', 'Sans-serif'], ['Georgia, serif', 'Serif'], ['"Courier New", monospace', 'Monospace'], ['Impact, "Arial Black", sans-serif', 'Impact'], ['"Comic Sans MS", "Comic Neue", cursive', 'Komik'], ['"Trebuchet MS", sans-serif', 'Trebuchet'], ['Verdana, sans-serif', 'Verdana']];
/** field angka teranimasi (path layer.key) */
function P(f, key, label, o = {}) {
  const fld = numField({ label, get: () => pv(first(), key), set: (v) => L().forEach((l) => setP(`${l.id}.${key}`, v)), ...o });
  const sync = fld.sync; fld.sync = () => { sync(); fld.el.classList.toggle('anim', !!first() && hasTrack(`${first().id}.${key}`)); }; f.add(fld); return fld.el;
}
const S = (f, label, get, set, o = {}) => f.add(numField({ label, get, set, ...o }));

registerPanel({
  id: 'props', title: 'Properti', icon: 'settings', dock: 'right', events: ['change', 'selection', 'frame', 'scene', 'mode'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    function structKey() { const l = first(); return l ? [App.sel.layers.join(','), l.kind, l.shapes?.length ?? '', l.fx?.length ?? '', !!l.mask, !!l.matte, l.variants?.length ?? '', App.rigMode, App.sel.cam].join('|') : 'none|' + App.sel.cam; }
    function build() {
      f = form(); body.replaceChildren(); const l = first();
      if (App.sel.cam) { body.append(h('div', { class: 'empty' }, 'Kamera dipilih. Atur kamera pada panel "Scene" (kolom Kamera) atau dengan tool Kamera (Shift+K).')); return; }
      if (!l) { body.append(h('div', { class: 'empty' }, 'Pilih layer untuk melihat properti.', h('br'), 'Klik objek di kanvas atau di panel Layer.')); return; }
      const multi = L().length > 1;
      const nameF = textField({ label: 'Nama', get: () => first().name, set: (v) => { first().name = v; } }); body.append(h('div', { class: 'phead' }, icon('layers', 16), h('b', {}, multi ? `${L().length} layer dipilih` : KIND_LABEL[l.kind]), h('span', { class: 'mode-badge' + (App.rigMode === 'setup' ? ' setup' : '') }, App.rigMode === 'setup' ? 'Setup' : 'Animasi')), f.add(nameF));
      if (App.rigMode !== 'setup') body.append(h('div', { class: 'ptool' }, button('Key transform', () => { if (!keySelection()) toast('Tidak ada yang bisa dikey'); }, { ic: 'key', tip: 'Pasang keyframe untuk posisi/rotasi/skala/opasitas di frame ini (I)' }), button('Hapus key', () => unkeySelection(), { ic: 'keyo' })));
      // transform
      body.append(section('Transform', [P(f, 'x', 'X', { step: 1, unit: 'px' }), P(f, 'y', 'Y', { step: 1, unit: 'px' }), P(f, 'rot', 'Rotasi', { step: 1, unit: '°' }), P(f, 'sx', 'Skala X', { step: 0.02, digits: 3 }), P(f, 'sy', 'Skala Y', { step: 0.02, digits: 3 }), P(f, 'skew', 'Skew', { step: 1, unit: '°' }),
        h('div', { class: 'btnrow' }, button('Skala seragam', () => { for (const q of L()) { const v = pv(q, 'sx'); setP(`${q.id}.sy`, v); } commit('Skala seragam'); }), button('Reset', () => { for (const q of L()) { for (const [k, v] of [['x', 0], ['y', 0], ['rot', 0], ['sx', 1], ['sy', 1], ['skew', 0]]) if (k !== 'x' && k !== 'y') setP(`${q.id}.${k}`, v); } commit('Reset transform'); }, { tip: 'Reset rotasi/skala/skew' })),
        S(f, 'Pivot X', () => first().pivot.x, (v) => { first().pivot.x = v; }, { step: 1 }), S(f, 'Pivot Y', () => first().pivot.y, (v) => { first().pivot.y = v; }, { step: 1 }),
        ...(isContainer(l) ? [S(f, 'Anchor X', () => first().anchor.x, (v) => { first().anchor.x = v; }, { step: 1 }), S(f, 'Anchor Y', () => first().anchor.y, (v) => { first().anchor.y = v; }, { step: 1 })] : []),
        h('p', { class: 'hint' }, 'Pivot/anchor lebih aman diubah dengan tool Pivot (X) agar posisi visual tetap.')], { key: 'transform' }));
      // tampilan
      const op = slider({ label: 'Opasitas', get: () => pv(first(), 'opacity'), set: (v) => L().forEach((q) => setP(`${q.id}.opacity`, v)), min: 0, max: 1, step: 0.01 });
      body.append(section('Tampilan', [f.add(op), f.add(selField({ label: 'Blend', get: () => first().blend, set: (v) => L().forEach((q) => { q.blend = v; }), options: BLEND_MODES.map((m) => [m, BLEND_LABELS[m] || m[0].toUpperCase() + m.slice(1).replace('-', ' ')]) })), f.add(check({ label: 'Terlihat', get: () => first().visible, set: (v) => L().forEach((q) => { q.visible = v; }) })), f.add(check({ label: 'Terkunci', get: () => first().locked, set: (v) => L().forEach((q) => { q.locked = v; }) }))], { key: 'look' }));
      // hirarki
      if (!multi) {
        const scene = sc(); const cands = flatList(scene).filter((q) => q.id !== l.id && !isAncestor(scene, l.id, q.id));
        const par = selField({ label: 'Parent (ikut transform)', get: () => l.parent || '', set: (v) => { setParentLink(scene, l.id, v || null); }, options: [['', '— tidak ada —'], ...cands.map((q) => [q.id, q.name])] });
        body.append(section('Hirarki & Parallax', [f.add(par), S(f, 'Parallax', () => first().parallax, (v) => { first().parallax = v; }, { step: 0.05, min: -5, max: 10, digits: 2 }), h('p', { class: 'hint' }, 'Parallax: 1 = normal, <1 = latar jauh (bergerak lebih lambat saat kamera bergerak), >1 = latar dekat. Berlaku untuk layer level-atas.')], { key: 'hier', open: false }));
        // mask & matte
        const mm = [f.add(check({ label: 'Clipping mask (ke layer di bawah)', get: () => l.clip, set: (v) => { l.clip = v; } }))];
        const mattes = cands.filter((q) => q.id !== l.id);
        mm.push(f.add(selField({ label: 'Track matte', get: () => l.matte?.layer || '', set: (v) => { l.matte = v ? { layer: v, mode: l.matte?.mode || 'alpha' } : null; const m = scene.layers[v]; if (m) m.isMatte = true; }, options: [['', '— tidak ada —'], ...mattes.map((q) => [q.id, q.name])] })));
        if (l.matte) mm.push(f.add(selField({ label: 'Mode matte', get: () => l.matte.mode, set: (v) => { l.matte.mode = v; }, options: [['alpha', 'Alpha'], ['invAlpha', 'Alpha terbalik'], ['luma', 'Luma'], ['invLuma', 'Luma terbalik']] })));
        mm.push(f.add(check({ label: 'Layer ini adalah matte (sembunyikan)', get: () => l.isMatte, set: (v) => { l.isMatte = v; } })));
        if (l.mask?.shape) { mm.push(h('div', { class: 'hint' }, 'Mask path aktif (koordinat ruang layer).'), S(f, 'Feather', () => l.mask.feather || 0, (v) => { l.mask.feather = v; }, { min: 0, max: 200, step: 1 }), f.add(check({ label: 'Balik mask', get: () => l.mask.invert, set: (v) => { l.mask.invert = v; } })), h('div', { class: 'btnrow' }, button('Edit node mask', () => { App.opts.node.mask = true; setTool('node'); toast('Tool node sekarang mengedit mask. Ketik Esc/ganti tool untuk selesai.'); }), button('Hapus mask', () => { l.mask = null; commit('Hapus mask'); }))); }
        else { const b = layerBounds(l); mm.push(h('div', { class: 'btnrow' }, button('Mask persegi', () => { const bb = b || { x: 0, y: 0, w: 200, h: 200 }; l.mask = { shape: rectShape(bb.x + bb.w * 0.1, bb.y + bb.h * 0.1, bb.w * 0.8, bb.h * 0.8, 0, newFill('#ffffff'), newStroke('#000', 0)), feather: 0, invert: false }; commit('Mask persegi'); }), button('Mask elips', () => { const bb = b || { x: 0, y: 0, w: 200, h: 200 }; l.mask = { shape: ellipseShape(bb.x + bb.w / 2, bb.y + bb.h / 2, bb.w * 0.4, bb.h * 0.4, newFill('#ffffff'), newStroke('#000', 0)), feather: 0, invert: false }; commit('Mask elips'); }))); }
        body.append(section('Mask, Clipping & Matte', mm, { key: 'mask', open: false }));
        kindSection(l);
      }
      f.sync();
    }
    function kindSection(l) {
      if (l.kind === 'text') body.append(section('Teks', [f.add(textField({ label: 'Isi', multiline: true, get: () => l.text, set: (v) => { l.text = v; } })), f.add(selField({ label: 'Font', get: () => l.font, set: (v) => { l.font = v; }, options: FONTS })), S(f, 'Ukuran', () => l.size, (v) => { l.size = v; }, { min: 4, max: 800, step: 2 }), f.add(selField({ label: 'Tebal', get: () => l.weight, set: (v) => { l.weight = v; }, options: [['400', 'Normal'], ['600', 'Semi'], ['700', 'Tebal'], ['900', 'Hitam']] })), f.add(check({ label: 'Miring', get: () => l.italic, set: (v) => { l.italic = v; } })), f.add(colorField({ label: 'Warna', get: () => l.fill, set: (v) => { l.fill = v; } })), f.add(selField({ label: 'Rata', get: () => l.align, set: (v) => { l.align = v; }, options: [['left', 'Kiri'], ['center', 'Tengah'], ['right', 'Kanan']] })), S(f, 'Jarak baris', () => l.lineHeight, (v) => { l.lineHeight = v; }, { step: 0.05, min: 0.5, max: 4 }), f.add(colorField({ label: 'Warna garis', get: () => l.strokeColor, set: (v) => { l.strokeColor = v; } })), S(f, 'Tebal garis', () => l.strokeWidth, (v) => { l.strokeWidth = v; }, { min: 0, max: 60, step: 0.5 })], { key: 'text' }));
      if (l.kind === 'image') {
        const vs = l.variants?.length || 0;
        body.append(section('Varian gambar (ekspresi / bentuk mulut)', [h('p', { class: 'hint' }, vs ? `${vs} varian. Ganti varian lewat nilai di bawah (bisa di-keyframe, bersifat langkah).` : 'Belum ada varian. Tambahkan gambar alternatif untuk berganti ekspresi/mulut.'), ...(vs ? [P(f, 'variant', 'Indeks varian', { step: 1, min: 0, max: Math.max(0, vs - 1), digits: 0 })] : []),
          button('Tambah varian dari berkas…', async () => { const fs = await pickFiles('image/*'); if (!fs.length) return; if (!l.variants?.length) l.variants = [{ asset: l.asset, name: 'Dasar' }]; for (const fl of fs) { const aid = await Assets.addBlob(fl, { name: fl.name.replace(/\.[^.]+$/, ''), type: 'image' }); l.variants.push({ asset: aid, name: fl.name.replace(/\.[^.]+$/, '') }); } commit('Tambah varian'); }, { ic: 'plus' }),
          ...(vs ? [h('div', { class: 'vlist' }, l.variants.map((v, i) => h('span', { class: 'chip' }, `${i}: ${v.name || v.asset}`)))] : [])], { key: 'variants' }));
      }
      if (l.kind === 'vector') vectorSection(l);
      if (l.kind === 'particles') body.append(section('Emitter partikel', emitterFields(l), { key: 'emit' }));
      if (l.kind === 'armature') body.append(section('Armature', [f.add(check({ label: 'Tampilkan bone', get: () => l.rig.showBones !== false, set: (v) => { l.rig.showBones = v; } })), f.add(check({ label: 'Secondary motion aktif', get: () => l.rig.secondary !== false, set: (v) => { l.rig.secondary = v; } })), h('p', { class: 'hint' }, `${l.rig.order.length} bone, ${l.rig.iks.length} IK, ${l.rig.controllers.length} kontrol. Detail di panel Rig.`)], { key: 'arm' }));
      if (l.kind === 'adjustment') body.append(h('p', { class: 'hint' }, 'Adjustment layer: efek pada panel Efek diterapkan ke semua layer di bawahnya dalam grup yang sama.'));
      if (l.kind === 'raster') body.append(h('p', { class: 'hint' }, `Raster ${l.w}×${l.h}px. Gambar dengan tool Kuas/Pensil; Penghapus untuk menghapus.`));
    }
    function vectorSection(l) {
      const idx = Math.min(App.opts.vecSel ?? 0, l.shapes.length - 1); const sh = l.shapes[idx]; const items = [];
      items.push(h('div', { class: 'vlist' }, l.shapes.map((s, i) => h('button', { class: 'chip' + (i === idx ? ' on' : ''), onclick: () => { App.opts.vecSel = i; build(); } }, `Bentuk ${i + 1}`))));
      if (!sh) items.push(h('p', { class: 'hint' }, 'Belum ada bentuk. Gambar dengan tool bentuk / Pen.'));
      else {
        const fl = sh.fill; items.push(f.add(selField({ label: 'Isi', get: () => fl.type, set: (v) => { fl.type = v; if (v === 'linear' || v === 'radial') { fl.stops = fl.stops?.length ? fl.stops : [{ o: 0, c: fl.color }, { o: 1, c: '#000000' }]; const b = layerBounds(l) || { x: 0, y: 0, w: 100, h: 100 }; if (fl.x1 === 0 && fl.x2 === 100) { fl.x1 = b.x; fl.y1 = b.y; fl.x2 = b.x + b.w; fl.y2 = b.y; } } }, options: [['none', 'Tanpa isi'], ['solid', 'Warna'], ['linear', 'Gradient linear'], ['radial', 'Gradient radial']] })));
        if (fl.type !== 'none') items.push(f.add(colorField({ label: fl.type === 'solid' ? 'Warna isi' : 'Warna 1', get: () => (fl.type === 'solid' ? fl.color : fl.stops[0].c), set: (v) => { fl.color = v; if (fl.stops?.[0]) fl.stops[0].c = v; } })));
        if (fl.type === 'linear' || fl.type === 'radial') items.push(f.add(colorField({ label: 'Warna 2', get: () => fl.stops[fl.stops.length - 1].c, set: (v) => { fl.stops[fl.stops.length - 1].c = v; } })));
        const st = sh.stroke; items.push(f.add(colorField({ label: 'Warna garis', get: () => st.color, set: (v) => { st.color = v; } })), S(f, 'Tebal garis', () => st.width, (v) => { st.width = v; }, { min: 0, max: 200, step: 0.5 }), f.add(selField({ label: 'Ujung', get: () => st.cap, set: (v) => { st.cap = v; }, options: [['round', 'Bulat'], ['butt', 'Rata'], ['square', 'Kotak']] })), f.add(selField({ label: 'Sambungan', get: () => st.join, set: (v) => { st.join = v; }, options: [['round', 'Bulat'], ['miter', 'Runcing'], ['bevel', 'Miring']] })), S(f, 'Garis putus', () => st.dash || 0, (v) => { st.dash = v; }, { min: 0, max: 100, step: 1 }), f.add(check({ label: 'Path tertutup', get: () => sh.closed, set: (v) => { sh.closed = v; } })));
        items.push(h('div', { class: 'btnrow' }, button('Hapus bentuk', () => { l.shapes.splice(idx, 1); commit('Hapus bentuk'); }), button('Naikkan', () => { if (idx < l.shapes.length - 1) { [l.shapes[idx], l.shapes[idx + 1]] = [l.shapes[idx + 1], l.shapes[idx]]; App.opts.vecSel = idx + 1; commit('Urutan bentuk'); } }), button('Turunkan', () => { if (idx > 0) { [l.shapes[idx], l.shapes[idx - 1]] = [l.shapes[idx - 1], l.shapes[idx]]; App.opts.vecSel = idx - 1; commit('Urutan bentuk'); } })));
      }
      body.append(section('Bentuk vektor', items, { key: 'vec' }));
    }
    function emitterFields(l) {
      const e = l.emitter; const n = (label, k, o) => S(f, label, () => e[k], (v) => { e[k] = v; }, o); const c = (label, k) => f.add(colorField({ label, get: () => e[k], set: (v) => { e[k] = v; } }));
      return [n('Laju (partikel/dtk)', 'rate', { min: 0, max: 500, step: 1 }), n('Umur (dtk)', 'life', { min: 0.1, max: 20, step: 0.1 }), n('Variasi umur', 'lifeVar', { min: 0, max: 10, step: 0.1 }), n('Kecepatan', 'speed', { min: 0, max: 1500, step: 5 }), n('Variasi kecepatan', 'speedVar', { min: 0, max: 1000, step: 5 }), n('Arah (°)', 'angle', { min: -360, max: 360, step: 1 }), n('Sebaran (°)', 'spread', { min: 0, max: 360, step: 1 }), n('Gravitasi', 'gravity', { min: -1000, max: 1000, step: 5 }), n('Ukuran awal', 'size', { min: 1, max: 300, step: 1 }), n('Ukuran akhir', 'sizeEnd', { min: 0, max: 300, step: 1 }), c('Warna awal', 'color'), c('Warna akhir', 'colorEnd'), n('Alpha awal', 'alpha', { min: 0, max: 1, step: 0.05 }), n('Alpha akhir', 'alphaEnd', { min: 0, max: 1, step: 0.05 }), f.add(selField({ label: 'Bentuk', get: () => e.shape, set: (v) => { e.shape = v; }, options: [['circle', 'Lingkaran'], ['square', 'Kotak'], ['star', 'Bintang'], ['line', 'Garis']] })), f.add(check({ label: 'Glow (additive)', get: () => e.glow, set: (v) => { e.glow = v; } })), n('Seed', 'seed', { step: 1 }), n('Maks partikel', 'max', { min: 10, max: 2000, step: 10 }), n('Lebar sumber', 'w', { min: 0, max: 4000, step: 5 }), n('Tinggi sumber', 'h', { min: 0, max: 4000, step: 5 })];
    }
    function refresh() { const k = structKey(); if (k !== key) { key = k; build(); } else f.sync(); }
    return { refresh };
  },
});

// ---------- EFEK ----------
registerPanel({
  id: 'fx', title: 'Efek', icon: 'fx', dock: 'right', events: ['change', 'selection', 'frame', 'mode'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    function build() {
      f = form(); body.replaceChildren(); const l = first(); if (!l) { body.append(h('div', { class: 'empty' }, 'Pilih layer untuk menambah efek.')); return; }
      const sel = h('select', {}, FX_TYPES.map((t) => h('option', { value: t }, FX[t].label)));
      body.append(h('div', { class: 'ptool' }, sel, button('Tambah efek', () => { l.fx.push(makeFx(sel.value)); commit('Tambah efek ' + FX[sel.value].label); }, { ic: 'plus' })));
      if (!l.fx.length) body.append(h('div', { class: 'empty' }, `Belum ada efek pada "${l.name}". Efek bisa dianimasikan (parameter di-keyframe pada mode Animasi).`));
      l.fx.forEach((fx, i) => {
        const spec = FX[fx.type]; if (!spec) return; const rows = [];
        for (const p of spec.params) {
          const path = `${l.id}.fx.${fx.id}.${p.k}`;
          if (p.type === 'number') { const nf = numField({ label: p.label, get: () => getAnim()[path] ?? fx.params[p.k] ?? p.def, set: (v) => setP(path, v), min: p.min, max: p.max, step: p.step, digits: p.step < 1 ? 2 : 0 }); const s = nf.sync; nf.sync = () => { s(); nf.el.classList.toggle('anim', hasTrack(path)); }; f.add(nf); rows.push(nf.el); }
          else if (p.type === 'color') rows.push(f.add(colorField({ label: p.label, get: () => fx.params[p.k] ?? p.def, set: (v) => { fx.params[p.k] = v; } })));
          else if (p.type === 'select') rows.push(f.add(selField({ label: p.label, get: () => fx.params[p.k] ?? p.def, set: (v) => { fx.params[p.k] = v; }, options: p.opts })));
        }
        const head = h('div', { class: 'fxhead' }, h('input', { type: 'checkbox', checked: fx.enabled !== false, onchange: (e) => { fx.enabled = e.target.checked; commit('Efek aktif/nonaktif'); } }), h('b', {}, spec.label),
          h('span', { class: 'spacer' }), h('button', { class: 'ibtn sm', tip: 'Naik', onclick: () => { if (i < l.fx.length - 1) { [l.fx[i], l.fx[i + 1]] = [l.fx[i + 1], l.fx[i]]; commit('Urutan efek'); } } }, icon('up', 13)), h('button', { class: 'ibtn sm', tip: 'Turun', onclick: () => { if (i > 0) { [l.fx[i], l.fx[i - 1]] = [l.fx[i - 1], l.fx[i]]; commit('Urutan efek'); } } }, icon('down', 13)), h('button', { class: 'ibtn sm', tip: 'Hapus', onclick: () => { l.fx.splice(i, 1); commit('Hapus efek'); } }, icon('trash', 13)));
        body.append(h('div', { class: 'fxbox' }, head, ...rows));
      });
      f.sync();
    }
    function refresh() { const l = first(); const k = l ? [l.id, l.fx.map((x) => x.id + x.enabled).join(',')].join('|') : 'none'; if (k !== key) { key = k; build(); } else f.sync(); }
    return { refresh };
  },
});
