/** KOPE STUDIO - topbar.js : bilah menu atas (menu, workspace, mode, undo/redo, dock, layar penuh) dan status bar. */
import { h } from '../core/util.js';
import { App, sc, fps, canUndo, canRedo, historyLabels, commit, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { icon } from './icons.js';
import { contextMenu, promptBox } from './widgets.js';
import { menuDefs, run, toggleFullscreen } from './commands.js';
import { WORKSPACES, applyWorkspace, toggleDock, dockHidden, isCompact } from './dock.js';
import { setMode } from './tools_rig.js';
import { Tools } from './viewport.js';
import { fmtTC } from '../core/util.js';

export function goWorkspace(key) {
  applyWorkspace(key, true); const w = WORKSPACES[key]; if (!w) return;
  if (w.mode) setMode(w.mode, true); if (w.tool && Tools[w.tool]) setTool(w.tool); bus.emit('workspace', key);
}

export function initTopbar(el) {
  el.replaceChildren();
  const logo = h('div', { class: 'logo', tip: 'FIHERA STUDIO 2D' }, h('img', { class: 'logo-img', src: 'css/img/fihera-logo-48.png', alt: '', width: 22, height: 22, draggable: false }), h('b', {}, 'FIHERA'), h('span', {}, 'STUDIO'));
  const menus = h('nav', { class: 'menus' });
  const defs = menuDefs(); let openName = null;
  const openMenu = (name, btn) => { const r = btn.getBoundingClientRect(); openName = name; for (const b of menus.children) b.classList.toggle('on', b === btn); contextMenu(r.left, r.bottom + 2, defs[name](), () => { openName = null; for (const b of menus.children) b.classList.remove('on'); }); };
  for (const name of Object.keys(defs)) { const b = h('button', { class: 'mbtn', type: 'button', onclick: () => openMenu(name, b), onpointerenter: () => { if (openName && openName !== name) openMenu(name, b); } }, name); menus.append(b); }
  const burger = h('button', { class: 'ibtn burger', tip: 'Menu', type: 'button', onclick: () => { const r = burger.getBoundingClientRect(); contextMenu(r.left, r.bottom + 2, [...Object.keys(defs).map((n) => ({ label: n, sub: defs[n]() })), { sep: true }, { label: 'Workspace', sub: Object.entries(WORKSPACES).map(([k, w]) => ({ label: w.label, run: () => goWorkspace(k) })) }, { label: 'Panel (dock)', sub: [['left', 'Kiri (layer, rig)'], ['right', 'Kanan (properti)'], ['bottom', 'Bawah (timeline)']].map(([d, l]) => ({ label: l, checked: !dockHidden(d), run: () => toggleDock(d) })) }]); } }, icon('menu', 18));
  const pname = h('button', { class: 'pname', tip: 'Ganti nama proyek', type: 'button', onclick: async () => { const n = await promptBox('Nama proyek', App.project.meta.name, 'Nama:'); if (n) { App.project.meta.name = n; commit('Nama proyek'); } } });
  const ws = h('div', { class: 'wstabs seg' }, Object.entries(WORKSPACES).map(([k, w]) => h('button', { class: 'wtab', 'data-ws': k, type: 'button', tip: 'Workspace ' + w.label, onclick: () => goWorkspace(k) }, icon(w.icon, 15), h('span', {}, w.label))));
  const modeSeg = h('div', { class: 'seg modeseg', tip: 'Setup = edit bentuk dasar (rest). Animasi = pose & keyframe (Tab)' }, h('button', { class: 'btn sm', 'data-m': 'setup', type: 'button', onclick: () => setMode('setup') }, 'Setup'), h('button', { class: 'btn sm', 'data-m': 'pose', type: 'button', onclick: () => setMode('pose') }, 'Animasi'));
  const undoB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'undo', onclick: () => run('edit.undo') }, icon('undo', 17)), redoB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'redo', onclick: () => run('edit.redo') }, icon('redo', 17));
  const dockB = (d, t) => h('button', { class: 'ibtn dockb', type: 'button', 'data-d': d, tip: t, onclick: () => toggleDock(d) }, icon(d === 'bottom' ? 'dockb' : d === 'left' ? 'dockl' : 'dockr', 16));
  const dots = h('span', { class: 'dirty', tip: 'Ada perubahan yang belum disimpan' });
  const saveB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'save', tip: 'Simpan (Ctrl+S)', onclick: () => run('file.save') }, icon('save', 17), dots);
  const expB = h('button', { class: 'btn sm primary', type: 'button', 'data-act': 'export', onclick: () => run('file.export') }, 'Ekspor');
  const fsB = h('button', { class: 'ibtn', type: 'button', tip: 'Layar penuh (F)', onclick: () => toggleFullscreen() }, icon('fullscreen', 17));
  const homeB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'home', tip: 'Beranda (projek baru, tutorial, privasi)', 'aria-label': 'Beranda', onclick: () => bus.emit('home:open') }, icon('home', 17));
  const helpB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'guide', tip: 'Panduan fitur yang sedang dipakai', 'aria-label': 'Panduan', onclick: () => bus.emit('guide:open') }, icon('help', 17));
  const gearB = h('button', { class: 'ibtn', type: 'button', 'data-act': 'settings', tip: 'Pengaturan', 'aria-label': 'Pengaturan', onclick: () => bus.emit('settings:open') }, icon('gear', 17));
  el.append(homeB, logo, burger, menus, pname, h('div', { class: 'spacer' }), ws, h('div', { class: 'spacer' }), modeSeg, undoB, redoB, dockB('left', 'Dock kiri'), dockB('bottom', 'Dock bawah (timeline)'), dockB('right', 'Dock kanan'), saveB, expB, helpB, gearB, fsB);
  const sync = () => {
    pname.textContent = App.project.meta.name; document.title = `${App.dirty ? '• ' : ''}${App.project.meta.name} — FIHERA STUDIO`;
    for (const b of ws.children) b.classList.toggle('on', b.dataset.ws === (window.__kopeWs || ''));
    for (const b of modeSeg.querySelectorAll('button')) b.classList.toggle('on', (b.dataset.m === 'setup') === (App.rigMode === 'setup'));
    undoB.disabled = !canUndo(); redoB.disabled = !canRedo(); undoB.title = canUndo() ? 'Urungkan: ' + (historyLabels().undo || '') : 'Urungkan'; redoB.title = canRedo() ? 'Ulangi: ' + (historyLabels().redo || '') : 'Ulangi';
    dots.classList.toggle('on', !!App.dirty);
    for (const b of el.querySelectorAll('.dockb')) b.classList.toggle('on', !dockHidden(b.dataset.d));
  };
  bus.on('workspace', (k) => { window.__kopeWs = k; sync(); });
  for (const e of ['history', 'change', 'mode', 'project:replaced', 'project:restored', 'layout', 'resize']) bus.on(e, sync);
  window.__kopeWs = window.__kopeWs || 'animate'; sync();
}

export function initStatus(el) {
  const tool = h('span', { class: 'st-tool' }), pos = h('span', { class: 'st-pos' }), sceneL = h('span', { class: 'st-scene' }), msg = h('span', { class: 'st-msg' });
  el.replaceChildren(tool, h('span', { class: 'spacer' }), msg, pos, sceneL);
  const upd = () => { const t = Tools[App.tool]; tool.textContent = t ? t.label : ''; const s = sc(); pos.textContent = `Frame ${App.frame}${s.auto ? '' : '/' + (s.duration - 1)} • ${fmtTC(App.frame, fps())} • ${fps()} fps • ${App.project.settings.width}×${App.project.settings.height}`; sceneL.textContent = s.name + (App.rigMode === 'setup' ? ' • SETUP' : '') + (App.autokey ? ' • AUTO-KEY' : ''); };
  for (const e of ['tool', 'frame', 'scene', 'mode', 'autokey', 'change', 'project:replaced']) bus.on(e, upd); upd();
  bus.on('status', (m) => { msg.textContent = m || ''; });
}
