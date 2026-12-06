/**
 * KOPE STUDIO - tour.js : mesin tutorial berlangkah. Menyorot elemen NYATA di aplikasi (lubang terang, sisanya diredupkan dan
 * tidak bisa diklik), menampilkan petunjuk "klik di sini + caranya", dan lanjut otomatis begitu pengguna melakukan aksi itu.
 * Isi pelajaran ada di tour_content.js (data murni). Tanpa jaringan; progres hanya disimpan lewat prefGet/prefSet (preferensi kecil).
 * Aman: "Lewati langkah"/"Keluar" selalu tersedia, jadi tur tidak pernah membuat pengguna macet.
 */
import { h } from '../core/util.js';
import { bus } from '../core/bus.js';
import { App, sc, activeAction, setTool, setFrame } from '../core/app.js';
import { icon } from './icons.js';
import { prefGet, prefSet, closeMenu } from './widgets.js';
import { layout, WORKSPACES } from './dock.js';
import { ALL_LESSONS, LESSONS, lessonById, nextLessonId, PATH } from './tour_content.js';

let cfg = { goWorkspace() {}, showPanel() {}, showDock() {}, hideOverlays() {}, setMode() {} };
export const configure = (o) => Object.assign(cfg, o);

let st = null; // tur yang sedang berjalan
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const doneSet = () => { const a = prefGet('tour.done', []); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); };
const markDone = (id) => { const s = doneSet(); if (!s.has(id)) { s.add(id); prefSet('tour.done', [...s]); } };
export const doneIds = () => [...doneSet()];
export const getResume = () => { const r = prefGet('tour.resume', null); return r && lessonById(r.id) && Number.isInteger(r.i) ? r : null; };
const setResume = (v) => prefSet('tour.resume', v);

// ---------- penentuan target ----------
const visible = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none'; };
/** elemen target yang terlihat: 'selektor' atau 'selektor|teks persis'; array = alternatif (yang pertama terlihat dipakai) */
export function resolve(at) {
  for (const a of arr(at)) {
    const [sel, text] = a.split('|'); let els = [];
    try { els = [...document.querySelectorAll(sel)]; } catch { els = []; }
    if (text) els = els.filter((e) => e.textContent.trim() === text);
    els = els.filter(visible); if (els.length) return els;
  }
  return [];
}
const unionRect = (els) => { let l = 1e9, t = 1e9, r = -1e9, b = -1e9; for (const e of els) { const q = e.getBoundingClientRect(); l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom); } return { l, t, r, b }; };

// ---------- persiapan & kondisi ----------
const layerCount = () => Object.keys(sc().layers).length;
const boneCount = () => Object.values(sc().layers).reduce((n, l) => n + (l.kind === 'armature' && l.rig ? l.rig.order.length : 0), 0);
const keyCount = () => Object.values(activeAction()?.tracks || {}).reduce((n, t) => n + t.length, 0);
const panelActive = (id) => ['left', 'right', 'bottom'].some((d) => layout.active[d] === id && !layout.hidden[d] && layout.docks[d].includes(id));
const snapshot = () => ({ layers: layerCount(), bones: boneCount(), keys: keyCount() });

function runPrep(p = {}) {
  if (p.closeMenus) closeMenu();
  if (p.clearCanvas) cfg.hideOverlays(); // ponsel: dock kiri/kanan menutupi kanvas → tutup agar seretan di kanvas terlihat & bisa dilakukan
  if (p.ws && window.__kopeWs !== p.ws) cfg.goWorkspace(p.ws);
  if (p.mode && (App.rigMode === 'setup') !== (p.mode === 'setup')) cfg.setMode(p.mode, true);
  if (p.tool && App.tool !== p.tool) setTool(p.tool);
  const wsOf = (id) => Object.keys(WORKSPACES).find((k) => Object.values(WORKSPACES[k].docks).flat().includes(id));
  const dockOf = (id) => ['left', 'right', 'bottom'].find((d) => layout.docks[d].includes(id));
  if (p.panel) {
    const id = p.panel; if (!dockOf(id)) { const w = wsOf(id); if (w) cfg.goWorkspace(w); }
    if (dockOf(id) && !panelActive(id)) cfg.showPanel(id);
  }
  if (p.tab) { // tab panel harus TERLIHAT (dock-nya dibuka) tetapi tidak diaktifkan: pengguna yang mengkliknya
    const id = p.tab; if (!dockOf(id)) { const w = wsOf(id); if (w) cfg.goWorkspace(w); }
    const d = dockOf(id); if (d && layout.hidden[d]) cfg.showDock(d);
  }
  if (Number.isFinite(p.frame)) setFrame(p.frame);
}

/** apakah kondisi `wait` langkah terpenuhi? (murni terhadap keadaan aplikasi) */
export function waitMet(wait, base = { layers: 0, bones: 0, keys: 0 }, ctx = {}) {
  const [k, v] = String(wait || 'next').split(/(?<=^[a-z]+)(?==|\+|>=)/); const val = v ? v.replace(/^(=|\+|>=)/, '') : '';
  switch (k) {
    case 'next': return false;
    case 'click': return !!ctx.clicked;
    case 'tool': return App.tool === val;
    case 'ws': return window.__kopeWs === val;
    case 'mode': return (App.rigMode === 'setup') === (val === 'setup');
    case 'panel': return panelActive(val);
    case 'change': return (ctx.changes || 0) > 0;
    case 'layers': return layerCount() >= base.layers + Number(val);
    case 'bones': return v.startsWith('>=') ? boneCount() >= Number(val) : boneCount() >= base.bones + Number(val);
    case 'keys': return keyCount() >= base.keys + Number(val);
    case 'frame': return App.frame >= Number(val);
    case 'playing': return !!App.playing;
    case 'autokey': return !!App.autokey;
    case 'menu': return !!document.querySelector('.cmenu');
    case 'dialog': return v === '=closed' ? !document.querySelector('.modal-back') : !!document.querySelector('.modal-back');
    default: return false;
  }
}

/** langkah efektif: bila target utama tidak terlihat di layar ini (mis. menu/tab yang tersembunyi di ponsel) tetapi targetnya ada → pakai `alt` (target + perintah pengganti) */
const pickAlt = (s) => !!s.alt && resolve(s.at).length === 0 && resolve(s.alt.at).length > 0;
const eff = () => { const s = st.lesson.steps[st.i]; return st.useAlt && s.alt ? { ...s, ...s.alt } : s; };
/** langkah yang menyorot isi panel / tab panel otomatis membuka panel / dock itu (tidak perlu `prep` terpisah) */
const autoPrep = (s) => { const a = arr(s.at).join(' '), o = {}; if (a.trim() === '#center' && s.prep?.clearCanvas === undefined) o.clearCanvas = true; const m = a.match(/\.panel\[data-panel="([a-z_0-9]+)"\]/); if (m && !s.prep?.panel) o.panel = m[1]; const t = a.match(/\.dtab\[data-pid="([a-z_0-9]+)"\]/); if (t && !s.prep?.tab && !s.prep?.panel) o.tab = t[1]; return o; };
const isState = (w) => /^(tool|ws|mode|panel|playing|autokey)/.test(String(w || ''));

// ---------- UI ----------
const SHADES = ['t', 'b', 'l', 'r'];
function buildRoot() {
  const shades = Object.fromEntries(SHADES.map((k) => [k, h('div', { class: 'tour-shade', 'data-s': k })]));
  const ring = h('div', { class: 'tour-ring' });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite' });
  const root = h('div', { id: 'tour' }, ...SHADES.map((k) => shades[k]), ring, card);
  document.body.append(root); return { root, shades, ring, card };
}
const place = (el, x, y, w, hgt) => { el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = Math.max(0, w) + 'px'; el.style.height = Math.max(0, hgt) + 'px'; };

function layoutShades(rect, inModal) {
  const { shades, ring } = st; const W = innerWidth, H = innerHeight;
  if (!rect) { for (const k of SHADES) shades[k].style.display = 'none'; shades.t.style.display = ''; place(shades.t, 0, 0, W, H); ring.style.display = 'none'; return; }
  const pad = 6, l = Math.max(0, rect.l - pad), t = Math.max(0, rect.t - pad), r = Math.min(W, rect.r + pad), b = Math.min(H, rect.b + pad);
  ring.style.display = ''; place(ring, l, t, r - l, b - t);
  if (inModal) { for (const k of SHADES) shades[k].style.display = 'none'; return; } // dialog sudah meredupkan layar sendiri
  for (const k of SHADES) shades[k].style.display = '';
  place(shades.t, 0, 0, W, t); place(shades.b, 0, b, W, H - b); place(shades.l, 0, t, l, b - t); place(shades.r, r, t, W - r, b - t);
}
function layoutCard(rect) {
  const { card } = st; const W = innerWidth, H = innerHeight; card.style.left = card.style.top = card.style.right = card.style.bottom = ''; card.style.transform = '';
  if (W < 700) { // ponsel: kartu menempel di sisi yang berlawanan dengan sorotan
    card.classList.add('phone'); const down = !rect || (rect.t + rect.b) / 2 < H * 0.5; card.style[down ? 'bottom' : 'top'] = down ? '30px' : '8px'; return;
  }
  card.classList.remove('phone'); const cw = Math.min(380, W - 24), ch = card.offsetHeight || 220, m = 14;
  if (!rect) { card.style.left = (W - cw) / 2 + 'px'; card.style.top = Math.max(12, (H - ch) / 2) + 'px'; return; }
  const cx = Math.min(Math.max(12, (rect.l + rect.r) / 2 - cw / 2), W - cw - 12), cy = Math.min(Math.max(12, (rect.t + rect.b) / 2 - ch / 2), H - ch - 12);
  const spots = [[cx, rect.b + m], [cx, rect.t - ch - m], [rect.r + m, cy], [rect.l - cw - m, cy]];
  for (const [x, y] of spots) if (x >= 8 && y >= 8 && x + cw <= W - 8 && y + ch <= H - 8) { card.style.left = x + 'px'; card.style.top = y + 'px'; return; }
  card.style.right = '12px'; card.style.bottom = '30px'; // tidak muat di mana pun: pojok kanan bawah
}

function renderCard() {
  const { lesson, i, card } = st; const s = eff(); const n = lesson.steps.length; const isNext = (s.wait || 'next') === 'next' || st.preMet;
  const nav = h('div', { class: 'tour-foot' },
    h('button', { class: 'btn sm', type: 'button', 'data-act': 'prev', disabled: i === 0, onclick: () => go(i - 1) }, 'Kembali'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn' + (isNext ? ' primary' : ' sm'), type: 'button', 'data-act': 'next', onclick: () => go(i + 1) }, isNext ? (i === n - 1 ? 'Selesai' : 'Lanjut') : 'Lewati langkah'));
  const stepsBox = s.s?.length ? h('details', { class: 'tour-more' }, h('summary', {}, 'Cara memakainya'), h('ol', {}, s.s.map((x) => h('li', {}, x)))) : null;
  card.replaceChildren(
    h('div', { class: 'tour-head' }, h('div', { class: 'tour-lesson' }, h('small', {}, lesson.t), h('span', { class: 'tour-step' }, `Langkah ${i + 1} dari ${n}`)),
      h('button', { class: 'ibtn sm', type: 'button', 'data-act': 'exit', tip: 'Keluar dari tutorial (bisa dilanjutkan dari Beranda)', 'aria-label': 'Keluar dari tutorial', onclick: () => stop(true) }, icon('close', 14))),
    h('div', { class: 'tour-bar' }, h('i', { style: { width: Math.round(((i + 1) / n) * 100) + '%' } })),
    h('div', { class: 'tour-body' }, h('h4', {}, s.t), h('p', { class: 'tour-x' }, s.x),
      s.do ? h('p', { class: 'tour-do' }, icon('select', 15), h('span', {}, s.do)) : null, stepsBox,
      h('p', { class: 'tour-state', 'data-state': 'wait' }, st.preMet ? '✓ Sudah aktif — tekan Lanjut.' : isNext ? '' : 'Menunggu aksi Anda…')),
    nav);
  card.classList.remove('ok');
}

let tokSeq = 0; // penanda langkah yang tak pernah diulang: timer "maju otomatis" milik langkah/pelajaran sebelumnya tidak boleh menggeser tur yang baru
let resizeBound = false;
function markOk() {
  if (!st || st.ok) return; st.ok = true; const tok = st.tok; st.card.classList.add('ok');
  const stt = st.card.querySelector('.tour-state'); if (stt) { stt.textContent = '✓ Bagus!'; stt.dataset.state = 'ok'; }
  setTimeout(() => { if (st && st.tok === tok) go(st.i + 1); }, Math.max(450, 700 - (Date.now() - st.shownAt)));
}

function tick() {
  if (!st) return; const alt = pickAlt(st.lesson.steps[st.i]);
  if (alt !== st.useAlt) { st.useAlt = alt; st.key = ''; if (!st.ok) renderCard(); }
  const s = eff(); const els = resolve(s.at); st.found = els.length > 0;
  const rect = els.length ? unionRect(els) : null; const inModal = els.length > 0 && !!els[0].closest('.modal-back');
  const key = rect ? [rect.l, rect.t, rect.r, rect.b, innerWidth, innerHeight, inModal].map(Math.round).join() : 'none:' + innerWidth + 'x' + innerHeight;
  if (key !== st.key) { st.key = key; layoutShades(rect, inModal); layoutCard(rect); }
  const tip = st.card.querySelector('.tour-state'); if (tip && !st.ok && s.at && !els.length && Date.now() - st.shownAt > 1800 && (s.wait || 'next') !== 'next') tip.textContent = 'Bagian ini belum terlihat di layar ini — gunakan menu/panel lain atau tekan "Lewati langkah".';
  if (st.preMet && !waitMet(s.wait, st.base, st)) { st.preMet = false; renderCard(); } // pengguna sudah mengubahnya: sekarang tunggu aksi berikutnya
  if (!st.ok && !st.preMet && (s.wait || 'next') !== 'next' && waitMet(s.wait, st.base, st)) markOk();
}

function onClickCapture(e) {
  if (!st) return; const s = eff(); if (s.wait !== 'click') return;
  const els = resolve(s.at); if (els.some((el) => el.contains(e.target))) { st.clicked = true; setTimeout(() => { if (st) tick(); }, 60); }
}
const onChange = () => { if (st) st.changes++; };

/** tampilkan langkah ke-i (atau selesai bila i melewati akhir) */
function go(i) {
  if (!st) return; const n = st.lesson.steps.length;
  if (i >= n) return finish();
  i = Math.max(0, i); st.i = i; st.tok = ++tokSeq; st.ok = false; st.clicked = false; st.changes = 0; st.key = ''; st.shownAt = Date.now(); st.base = snapshot(); st.useAlt = false; st.preMet = false;
  const s0 = st.lesson.steps[i]; closeStrayMenus(s0);
  try { runPrep({ ...s0.prep, ...autoPrep(s0) }); } catch (e) { console.warn('tour prep', e); }
  st.useAlt = pickAlt(s0); const s = eff(); st.preMet = isState(s.wait) && waitMet(s.wait, st.base, st);
  setResume({ id: st.lesson.id, i }); renderCard();
  const els = resolve(s.at); if (els[0]) { try { els[0].scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* abaikan */ } }
  st.card.classList.remove('in'); void st.card.offsetWidth; st.card.classList.add('in');
  bus.emit('tour:step', { lesson: st.lesson.id, i }); setTimeout(tick, 30); setTimeout(tick, 250);
}
/** menu konteks dari langkah sebelumnya ditutup kecuali langkah ini memang membutuhkannya */
function closeStrayMenus(s) { if (s.prep?.closeMenus === undefined && !/menu/.test(String(s.wait)) && !/cmenu/.test(arr(s.at).join())) closeMenu(); }

function finish() {
  const { lesson, card } = st; markDone(lesson.id); setResume(null); const nxt = nextLessonId(lesson.id), nl = nxt ? lessonById(nxt) : null;
  st.finished = true; st.tok = ++tokSeq;
  layoutShades(null, false); st.shades.t.style.display = ''; st.card.classList.remove('phone'); layoutCard(null);
  card.replaceChildren(
    h('div', { class: 'tour-head' }, h('div', { class: 'tour-lesson' }, h('small', {}, 'Pelajaran selesai'), h('b', {}, lesson.t))),
    h('div', { class: 'tour-bar' }, h('i', { style: { width: '100%' } })),
    h('div', { class: 'tour-body' }, h('h4', {}, 'Selesai! ✓'), h('p', { class: 'tour-x' }, lesson.goal || 'Pelajaran ini sudah selesai.'),
      nl ? h('p', { class: 'tour-x' }, 'Berikutnya: ', h('b', {}, nl.t)) : h('p', { class: 'tour-x' }, 'Anda sudah menyelesaikan seluruh jalur pemula. Buka lagi pelajaran mana pun dari Beranda atau tombol ? kapan saja.')),
    h('div', { class: 'tour-foot' }, h('button', { class: 'btn sm', type: 'button', 'data-act': 'exit', onclick: () => stop(false) }, 'Tutup'), h('span', { class: 'spacer' }),
      nl ? h('button', { class: 'btn primary', type: 'button', 'data-act': 'next-lesson', onclick: () => start(nl.id) }, 'Pelajaran berikutnya') : null));
  card.classList.remove('in'); void card.offsetWidth; card.classList.add('in'); bus.emit('tour:done', lesson.id);
}

export function stop(keepResume = true) {
  if (!st) return; clearInterval(st.timer); document.removeEventListener('click', onClickCapture, true); bus.off?.('change', onChange); bus.off?.('history', onChange);
  document.body.classList.remove('tour-on'); st.root.remove(); const finished = st.finished; st = null; if (!keepResume || finished) setResume(null); bus.emit('tour:stop');
}

/** mulai pelajaran `id` dari langkah `from` */
export function start(id, from = 0) {
  const lesson = lessonById(id); if (!lesson) return false; stop(true);
  const ui = buildRoot(); st = { lesson, i: 0, tok: ++tokSeq, ok: false, clicked: false, changes: 0, key: '', shownAt: 0, base: snapshot(), found: false, finished: false, ...ui };
  document.body.classList.add('tour-on'); document.addEventListener('click', onClickCapture, true); bus.on('change', onChange); bus.on('history', onChange);
  st.timer = setInterval(tick, 150); if (!resizeBound) { resizeBound = true; window.addEventListener('resize', () => { if (st) { st.key = ''; tick(); } }); }
  go(Math.min(Math.max(0, from), lesson.steps.length - 1)); bus.emit('tour:start', id); return true;
}
export const isActive = () => !!st;
export const current = () => (st ? { id: st.lesson.id, i: st.i, n: st.lesson.steps.length, step: eff(), alt: !!st.useAlt, found: st.found, ok: st.ok, finished: st.finished, preMet: !!st.preMet } : null);
export const next = () => go((st?.i ?? 0) + 1);
export const prev = () => go((st?.i ?? 1) - 1);
export const lessons = () => ALL_LESSONS;

export const Tour = { configure, start, stop, isActive, current, next, prev, lessons, doneIds, getResume, PATH, LESSONS, resolve, waitMet };
