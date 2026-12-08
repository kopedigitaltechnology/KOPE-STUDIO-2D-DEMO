/**
 * KOPE STUDIO - dock.js : manajer layout (dock kiri/kanan/bawah, tab bisa dipindah, splitter, workspace, mode kompak).
 * Panel didaftarkan lewat registerPanel({id,title,icon,events,build}). build(root) -> {refresh?, show?}
 */
import { h, rafThrottle } from '../core/util.js';
import { bus } from '../core/bus.js';
import { icon } from './icons.js';
import { contextMenu } from './widgets.js';

export const PANELS = {};
const inst = {};
let subscribeNew = null; // diisi initDocks: panel yang didaftarkan setelah dock jadi tetap berlangganan eventnya
export const registerPanel = (p) => { PANELS[p.id] = p; subscribeNew?.(p); };

export const WORKSPACES = {
  draw: { label: 'Gambar', icon: 'brush', docks: { left: ['layers', 'parts', 'assets'], right: ['props', 'fx'], bottom: ['timeline', 'actions'] }, tool: 'brush' },
  rig: { label: 'Rig', icon: 'bone', docks: { left: ['layers', 'parts', 'rig'], right: ['props', 'mesh', 'fx'], bottom: ['timeline', 'graph'] }, tool: 'bone', mode: 'setup' },
  animate: { label: 'Animasi', icon: 'timeline', docks: { left: ['layers', 'rig'], right: ['props', 'actions', 'fx'], bottom: ['timeline', 'graph'] }, tool: 'pose', mode: 'pose' },
  compose: { label: 'Komposisi', icon: 'scene', docks: { left: ['layers', 'assets'], right: ['props', 'fx', 'scene'], bottom: ['timeline', 'audio'] }, tool: 'select' },
  audio: { label: 'Audio', icon: 'audio', docks: { left: ['layers', 'assets'], right: ['audio', 'props'], bottom: ['timeline'] }, tool: 'select' },
  autorig: { label: 'Auto Rig', icon: 'magic', docks: { left: ['ar_main', 'ar_analysis', 'ar_manual'], right: ['ar_bones', 'ar_mesh', 'ar_ik', 'ar_models'], bottom: ['ar_progress', 'ar_test', 'timeline'] } },
};
const SIZE0 = { left: 250, right: 290, bottom: 270 };
const L = { docks: { left: [], right: [], bottom: [] }, active: { left: null, right: null, bottom: null }, size: { ...SIZE0 }, hidden: { left: false, right: false, bottom: false }, ws: 'animate' };
export const layout = L;
let els = {}, compact = false, drawer = null;
export const isCompact = () => compact;

export function initDocks(root) {
  els.root = root;
  els.mid = h('div', { id: 'mid' });
  for (const d of ['left', 'right', 'bottom']) {
    const tabs = h('div', { class: 'dock-tabs', 'data-dock-tabs': d }), body = h('div', { class: 'dock-body' });
    els[d] = h('div', { id: 'dock-' + d, class: 'dock', 'data-dock': d }, tabs, body); els[d].tabs = tabs; els[d].body = body;
  }
  els.spL = h('div', { class: 'splitter v', 'data-sp': 'left' }); els.spR = h('div', { class: 'splitter v', 'data-sp': 'right' }); els.spB = h('div', { class: 'splitter hz', 'data-sp': 'bottom' });
  els.center = h('div', { id: 'center' });
  els.mid.append(els.left, els.spL, els.center, els.spR, els.right);
  root.append(els.mid, els.spB, els.bottom);
  for (const sp of [els.spL, els.spR, els.spB]) splitter(sp);
  load(); window.addEventListener('resize', onResize); onResize();
  const refreshAll = rafThrottle(() => { for (const id in inst) if (inst[id].visible) safe(inst[id], 'refresh'); });
  // langganan event dibuat per nama event; panel yang didaftarkan BELUM saat initDocks (mis. Auto Rig yang dimuat setelah kata sandi) ikut berlangganan lewat subscribeNew
  const subscribed = new Set();
  const subscribe = (e) => { if (subscribed.has(e)) return; subscribed.add(e); bus.on(e, () => { for (const id in inst) { const p = PANELS[id]; if (inst[id].visible && (p.events || ['change']).includes(e)) { inst[id].dirty = true; } } schedule(); }); };
  for (const id in PANELS) for (const e of PANELS[id].events || ['change']) subscribe(e);
  subscribeNew = (def) => { for (const e of def.events || ['change']) subscribe(e); };
  function schedule() { requestAnimationFrame(() => { for (const id in inst) if (inst[id].visible && inst[id].dirty) { inst[id].dirty = false; safe(inst[id], 'refresh'); } }); }
  bus.on('layout', refreshAll);
  return els;
}
function safe(i, fn) { try { i.api?.[fn]?.(); } catch (e) { console.error('panel', i.id, fn, e); } }
function ensure(id) {
  if (inst[id]) return inst[id]; const p = PANELS[id]; if (!p) return null;
  const root = h('div', { class: 'panel', 'data-panel': id }); const i = (inst[id] = { id, root, visible: false, dirty: true });
  try { i.api = p.build(root) || {}; } catch (e) { console.error('build panel', id, e); root.append(h('div', { class: 'err' }, 'Panel gagal dimuat: ' + e.message)); i.api = {}; }
  return i;
}
export function getPanelApi(id) { return inst[id]?.api; }

function load() {
  let saved = null; try { saved = JSON.parse(localStorage.getItem('kope.layout.v1') || 'null'); } catch { /* abaikan */ }
  if (saved && saved.docks) { Object.assign(L.size, saved.size || {}); Object.assign(L.hidden, saved.hidden || {}); L.ws = saved.ws || 'animate'; setDocks(saved.docks, saved.active); }
  else applyWorkspace('animate', true);
}
const save = () => { try { localStorage.setItem('kope.layout.v1', JSON.stringify({ docks: L.docks, active: L.active, size: L.size, hidden: L.hidden, ws: L.ws })); } catch { /* penuh */ } };

function setDocks(docks, active) {
  const all = new Set(Object.keys(PANELS).filter((id) => !PANELS[id].only || PANELS[id].only === L.ws)); const seen = new Set();
  for (const d of ['left', 'right', 'bottom']) { L.docks[d] = (docks[d] || []).filter((id) => all.has(id) && !seen.has(id) && seen.add(id)); }
  for (const id of all) if (!seen.has(id)) { const def = PANELS[id].dock || 'right'; L.docks[def].push(id); }
  for (const d of ['left', 'right', 'bottom']) L.active[d] = (active && L.docks[d].includes(active[d])) ? active[d] : L.docks[d][0] || null;
  render();
}
export function applyWorkspace(key, silent) {
  const w = WORKSPACES[key]; if (!w) return; L.ws = key;
  setDocks(w.docks, null); L.hidden = { left: false, right: false, bottom: false };
  if (compact) { L.hidden.left = true; L.hidden.right = true; }
  render(); save(); if (!silent) bus.emit('workspace', key);
}
export function resetLayout() { L.size = { ...SIZE0 }; applyWorkspace(L.ws); }

export function render() {
  for (const d of ['left', 'right', 'bottom']) {
    const dock = els[d]; dock.tabs.replaceChildren(); const ids = L.docks[d];
    for (const id of ids) {
      const p = PANELS[id]; const t = h('div', { class: 'dtab' + (L.active[d] === id ? ' on' : ''), 'data-pid': id, tip: p.title }, icon(p.icon || 'more', 14), h('span', {}, p.title));
      tabDrag(t, id); dock.tabs.append(t);
    }
    dock.tabs.append(h('div', { class: 'dtab-fill' }), h('button', { class: 'ibtn sm', tip: 'Sembunyikan dock', onclick: () => toggleDock(d, false) }, icon('close', 13)));
    const act = L.active[d];
    for (const c of [...dock.body.children]) if (c.dataset.panel !== act) c.style.display = 'none';
    for (const id of ids) { const i = ensure(id); if (!i) continue; if (i.root.parentNode !== dock.body) dock.body.append(i.root); const on = id === act; i.root.style.display = on ? '' : 'none'; if (on && !i.visible) { i.visible = true; i.dirty = true; } if (!on) i.visible = false; if (on) { safe(i, 'show'); safe(i, 'refresh'); } }
  }
  layoutSizes();
  bus.emit('resize');
}
export function showPanel(id) {
  for (const d of ['left', 'right', 'bottom']) if (L.docks[d].includes(id)) { L.active[d] = id; L.hidden[d] = false; if (compact && d !== 'bottom') { const o = d === 'left' ? 'right' : 'left'; L.hidden[o] = true; } render(); save(); bus.emit('panel:open', id); return true; }
  return false;
}
export function toggleDock(d, v) { L.hidden[d] = v === undefined ? !L.hidden[d] : !v ? true : false; if (compact && !L.hidden[d] && d !== 'bottom') L.hidden[d === 'left' ? 'right' : 'left'] = true; layoutSizes(); save(); bus.emit('resize'); }
export const dockHidden = (d) => L.hidden[d];

function layoutSizes() {
  const W = els.root.clientWidth || innerWidth, Hh = els.root.clientHeight || innerHeight; compact = W < 900 || Hh < 520; els.root.classList.toggle('compact', compact);
  const sz = { left: Math.min(L.size.left, W * (compact ? 0.82 : 0.4)), right: Math.min(L.size.right, W * (compact ? 0.86 : 0.45)), bottom: Math.min(L.size.bottom, Hh * (compact ? (Hh < 420 ? 0.46 : 0.5) : 0.65)) };
  for (const d of ['left', 'right', 'bottom']) {
    const dock = els[d], hide = L.hidden[d] || !L.docks[d].length; dock.style.display = hide ? 'none' : '';
    if (d === 'bottom') dock.style.height = sz.bottom + 'px'; else { dock.style.width = sz[d] + 'px'; }
    dock.classList.toggle('overlay', compact && d !== 'bottom');
  }
  els.spL.style.display = (L.hidden.left || compact || !L.docks.left.length) ? 'none' : ''; els.spR.style.display = (L.hidden.right || compact || !L.docks.right.length) ? 'none' : ''; els.spB.style.display = L.hidden.bottom || !L.docks.bottom.length ? 'none' : '';
}
function onResize() { const was = compact; layoutSizes(); if (compact && !was) { L.hidden.left = L.hidden.right = true; layoutSizes(); } bus.emit('resize'); }

function splitter(sp) {
  const which = sp.dataset.sp; let st = null;
  sp.addEventListener('pointerdown', (e) => { st = { x: e.clientX, y: e.clientY, s: L.size[which] }; sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); e.preventDefault(); });
  sp.addEventListener('pointermove', (e) => {
    if (!st) return; const dx = e.clientX - st.x, dy = e.clientY - st.y;
    L.size[which] = Math.max(120, Math.round(which === 'left' ? st.s + dx : which === 'right' ? st.s - dx : st.s - dy)); layoutSizes(); bus.emit('resize');
  });
  const end = () => { if (st) { st = null; sp.classList.remove('drag'); save(); } };
  sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
  sp.addEventListener('dblclick', () => { L.size[which] = SIZE0[which]; layoutSizes(); save(); bus.emit('resize'); });
}

/** drag tab antar dock */
function tabDrag(tab, id) {
  let st = null, ghost = null;
  // Layar sentuh: menggeser jari di atas tab = menggulir deretan tab (BUKAN menyeret tab), jadi tidak ada "bayangan biru" berisi nama tab.
  // Pindah dock di layar sentuh lewat tekan-lama (menu konteks di bawah) — seret-lepas tab hanya untuk mouse/pena.
  tab.addEventListener('pointerdown', (e) => { if (e.button) return; st = { x: e.clientX, y: e.clientY, moved: false, touch: e.pointerType === 'touch', slid: false, dock: tab.closest('[data-dock]').dataset.dock }; if (!st.touch) { try { tab.setPointerCapture(e.pointerId); } catch { /* pointer sintetis */ } } });
  tab.addEventListener('pointermove', (e) => {
    if (!st) return;
    if (st.touch) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) st.slid = true; return; } // geser jari: tidak ada bayangan, tidak memilih tab
    if (!st.moved && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) { st.moved = true; ghost = h('div', { class: 'tab-ghost' }, PANELS[id].title); document.body.append(ghost); }
    if (!st.moved) return; ghost.style.left = e.clientX + 8 + 'px'; ghost.style.top = e.clientY + 8 + 'px';
    const t = dockAt(e.clientX, e.clientY); for (const d of ['left', 'right', 'bottom']) els[d].classList.toggle('drop', t === d && t !== st.dock);
  });
  const end = (e) => {
    if (!st) return; ghost?.remove(); ghost = null; for (const d of ['left', 'right', 'bottom']) els[d].classList.remove('drop');
    if (st.touch && st.slid) { st = null; return; } // digeser (menggulir), bukan diketuk
    if (st.moved) { const t = dockAt(e.clientX, e.clientY); if (t && t !== st.dock) moveTab(id, t); }
    else { const d = st.dock; L.active[d] = id; render(); save(); bus.emit('panel:open', id); }
    st = null;
  };
  tab.addEventListener('pointerup', end); tab.addEventListener('pointercancel', () => { ghost?.remove(); ghost = null; for (const d of ['left', 'right', 'bottom']) els[d].classList.remove('drop'); st = null; });
  tab.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY, ['left', 'right', 'bottom'].map((d) => ({ label: 'Pindah ke dock ' + { left: 'kiri', right: 'kanan', bottom: 'bawah' }[d], run: () => moveTab(id, d) }))); });
}
function dockAt(x, y) { for (const d of ['left', 'right', 'bottom']) { const el = els[d]; if (el.style.display === 'none') continue; const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return d; } return null; }
export function moveTab(id, to) {
  for (const d of ['left', 'right', 'bottom']) L.docks[d] = L.docks[d].filter((x) => x !== id);
  L.docks[to].push(id); L.active[to] = id; L.hidden[to] = false;
  for (const d of ['left', 'right', 'bottom']) if (!L.docks[d].includes(L.active[d])) L.active[d] = L.docks[d][0] || null;
  render(); save();
}
export const centerEl = () => els.center;
export const dockEls = () => els;
