/** KOPE STUDIO - widgets.js : komponen UI kecil (field, dialog, toast, context menu, tooltip). */
import { h, clamp, round } from '../core/util.js';
import { icon } from './icons.js';
import { commit, touch } from '../core/app.js';
import { bus } from '../core/bus.js';

// ---------- preferensi tampilan (localStorage; hanya setelan UI, bukan isi proyek) ----------
export const prefGet = (k, def = null) => { try { const v = localStorage.getItem('kope.pref.' + k); return v === null ? def : JSON.parse(v); } catch { return def; } };
export const prefSet = (k, v) => { try { localStorage.setItem('kope.pref.' + k, JSON.stringify(v)); } catch { /* penuh / diblokir */ } };

export const edit = (label, fn, final = true) => { fn(); if (final) commit(label); else touch(); };

// ---------- field ----------
export function numField({ label, get, set, min = -1e9, max = 1e9, step = 1, unit = '', digits = 2, tip }) {
  const input = h('input', { type: 'number', step: 'any', inputMode: 'decimal' });
  const lab = h('label', { class: 'f-label', tip: tip || 'Seret ke kiri/kanan untuk mengubah nilai' }, label);
  const el = h('div', { class: 'field num' }, lab, input, unit ? h('span', { class: 'unit' }, unit) : null);
  const fmt = (v) => (Number.isFinite(v) ? String(round(v, 10 ** digits)) : '0');
  const sync = () => { if (document.activeElement !== input) input.value = fmt(get()); };
  const apply = (v, final) => { v = clamp(v, min, max); edit(label, () => set(v), final); };
  input.addEventListener('change', () => { const v = parseFloat(input.value); if (Number.isFinite(v)) apply(v, true); input.value = fmt(get()); });
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') input.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); apply(get() + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1), true); sync(); } });
  let drag = null;
  lab.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, v: get() }; lab.setPointerCapture(e.pointerId); e.preventDefault(); });
  lab.addEventListener('pointermove', (e) => { if (!drag) return; const sens = e.shiftKey ? 0.1 : e.ctrlKey ? 5 : 1; apply(drag.v + ((e.clientX - drag.x) / 4) * step * sens, false); sync(); });
  const end = () => { if (drag) { drag = null; commit(label); } };
  lab.addEventListener('pointerup', end); lab.addEventListener('pointercancel', end);
  sync(); return { el, sync, input };
}
export function slider({ label, get, set, min = 0, max = 1, step = 0.01, digits = 2 }) {
  const r = h('input', { type: 'range', min, max, step }), n = h('span', { class: 'val' });
  const el = h('div', { class: 'field slider' }, h('label', { class: 'f-label' }, label), r, n);
  const sync = () => { r.value = get(); n.textContent = round(get(), 10 ** digits); };
  r.addEventListener('input', () => { edit(label, () => set(parseFloat(r.value)), false); n.textContent = round(parseFloat(r.value), 10 ** digits); });
  r.addEventListener('change', () => commit(label)); sync(); return { el, sync };
}
export function check({ label, get, set, tip }) {
  const c = h('input', { type: 'checkbox' }); const el = h('label', { class: 'field check', tip }, c, h('span', {}, label));
  const sync = () => { c.checked = !!get(); }; c.addEventListener('change', () => edit(label, () => set(c.checked))); sync(); return { el, sync };
}
export function select({ label, get, set, options, tip }) {
  const s = h('select', {}, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, t); }));
  const el = h('div', { class: 'field sel', tip }, label ? h('label', { class: 'f-label' }, label) : null, s);
  const sync = () => { s.value = get(); }; s.addEventListener('change', () => edit(label || 'Ubah', () => set(s.value))); sync(); return { el, sync };
}
export function colorField({ label, get, set }) {
  const c = h('input', { type: 'color' }); const el = h('div', { class: 'field color' }, h('label', { class: 'f-label' }, label), c);
  const norm = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#000000'); const sync = () => { c.value = norm(get()); };
  c.addEventListener('input', () => edit(label, () => set(c.value), false)); c.addEventListener('change', () => commit(label)); sync(); return { el, sync };
}
export function textField({ label, get, set, multiline = false, placeholder = '' }) {
  const i = multiline ? h('textarea', { rows: 3, placeholder }) : h('input', { type: 'text', placeholder });
  const el = h('div', { class: 'field text' }, label ? h('label', { class: 'f-label' }, label) : null, i);
  const sync = () => { if (document.activeElement !== i) i.value = get() ?? ''; };
  i.addEventListener('input', () => edit(label || 'Teks', () => set(i.value), false)); i.addEventListener('change', () => commit(label || 'Teks')); i.addEventListener('keydown', (e) => e.stopPropagation()); sync(); return { el, sync };
}
export const button = (label, onClick, { ic, tip, cls = '' } = {}) => h('button', { class: 'btn ' + cls, tip, onclick: onClick, type: 'button' }, ic ? icon(ic, 15) : null, label ? h('span', {}, label) : null);
export const iconBtn = (ic, tip, onClick, cls = '') => h('button', { class: 'ibtn ' + cls, tip, onclick: onClick, type: 'button' }, icon(ic, 17));
export function section(title, children, { open = true, key } = {}) {
  const k = key ? 'kope.sec.' + key : null; if (k && localStorage.getItem(k) !== null) open = localStorage.getItem(k) === '1';
  const body = h('div', { class: 'sec-body' }, children), head = h('div', { class: 'sec-head' }, icon(open ? 'downc' : 'right', 13), h('span', {}, title));
  const el = h('div', { class: 'sec' + (open ? ' open' : '') }, head, body);
  head.addEventListener('click', () => { const o = el.classList.toggle('open'); head.replaceChild(icon(o ? 'downc' : 'right', 13), head.firstChild); if (k) localStorage.setItem(k, o ? '1' : '0'); });
  return el;
}
/** kumpulan field dengan sync() massal */
export function form() { const fields = []; return { add(f) { fields.push(f); return f.el; }, sync() { for (const f of fields) f.sync?.(); }, fields }; }

// ---------- dialog ----------
export function dialog({ title, body, buttons = [{ label: 'Tutup' }], width = 420, onClose, cls = '', tut = '' }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); onClose?.(); };
  const box = h('div', { class: 'modal ' + cls, style: { maxWidth: width + 'px' }, role: 'dialog' },
    h('div', { class: 'modal-head' }, h('span', {}, title), h('button', { class: 'ibtn', onclick: close, tip: 'Tutup' }, icon('close', 16))),
    h('div', { class: 'modal-body' }, body),
    buttons.length ? h('div', { class: 'modal-foot' }, buttons.map((b) => h('button', { class: 'btn' + (b.primary ? ' primary' : ''), onclick: async () => { const r = b.onClick ? await b.onClick(close) : undefined; if (r !== false) close(); } }, b.label))) : null);
  back.append(box); back.addEventListener('pointerdown', (e) => { if (e.target === back && !cls.includes('sticky')) close(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); e.stopPropagation(); });
  document.body.append(back); const f = box.querySelector('input,select,textarea,button.primary'); f?.focus?.();
  if (tut) bus.emit('tutorial', tut);
  return { close, el: box };
}
export const alertBox = (msg, title = 'Informasi') => new Promise((res) => dialog({ title, body: h('p', { class: 'msg' }, msg), buttons: [{ label: 'OK', primary: true }], onClose: res }));
export const confirmBox = (msg, title = 'Konfirmasi', yes = 'Ya') => new Promise((res) => { let ok = false; dialog({ title, body: h('p', { class: 'msg' }, msg), buttons: [{ label: 'Batal' }, { label: yes, primary: true, onClick: () => { ok = true; } }], onClose: () => res(ok) }); });
export const promptBox = (title, def = '', label = '') => new Promise((res) => { const i = h('input', { type: 'text', value: def, class: 'wide' }); let v = null; i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { v = i.value; i.closest('.modal-back').remove(); res(v); } }); const d = dialog({ title, body: h('div', {}, label ? h('p', { class: 'msg' }, label) : null, i), buttons: [{ label: 'Batal' }, { label: 'OK', primary: true, onClick: () => { v = i.value; } }], onClose: () => res(v) }); setTimeout(() => { i.focus(); i.select(); }, 30); return d; });

// ---------- toast ----------
let toastBox = null;
export function toast(msg, kind = 'info', ms = 3200) {
  if (!toastBox) { toastBox = h('div', { id: 'toasts' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, msg); toastBox.append(t); setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 400);
}

// ---------- context menu ----------
let cm = null;
export function closeMenu() { cm?.remove(); cm = null; }
/** letakkan submenu di kanan baris induk; bila tak muat → di kiri; bila keduanya tak muat (layar ponsel) → ditumpuk tepat di bawah baris induk dalam layar */
function placeSub(row, sm) {
  const rr = row.getBoundingClientRect(), w = sm.offsetWidth, vw = innerWidth, vh = innerHeight; let top = -4;
  sm.style.right = 'auto';
  if (rr.right + w + 4 <= vw) sm.style.left = '100%';
  else if (rr.left - w - 4 >= 0) { sm.style.left = 'auto'; sm.style.right = '100%'; }
  else { sm.style.left = Math.round(Math.max(4, Math.min(rr.left + 18, vw - w - 4)) - rr.left) + 'px'; top = Math.round(rr.height - 2); }
  sm.style.top = top + 'px';
  const b = sm.getBoundingClientRect(); if (b.bottom > vh - 4) sm.style.top = Math.round(top - (b.bottom - vh + 4)) + 'px';
  const b2 = sm.getBoundingClientRect(); if (b2.top < 4) sm.style.top = Math.round(parseFloat(sm.style.top) + (4 - b2.top)) + 'px';
}
export function contextMenu(x, y, items, onClose) {
  closeMenu();
  const build = (list) => h('div', { class: 'cmenu' }, list.map((it) => {
    if (it.sep) return h('div', { class: 'cm-sep' });
    const row = h('div', { class: 'cm-item' + (it.disabled ? ' disabled' : '') + (it.checked ? ' checked' : ''), onclick: (e) => { e.stopPropagation(); if (it.disabled || it.sub) return; closeMenu(); it.run?.(); } }, it.icon ? icon(it.icon, 15) : h('span', { class: 'ic-sp' }), h('span', { class: 'cm-l' }, it.label), it.key ? h('span', { class: 'cm-k' }, it.key) : null, it.sub ? icon('right', 12) : null);
    if (it.sub) { let sm = null; const open = () => { sm?.remove(); sm = build(it.sub); sm.classList.add('subm'); row.append(sm); placeSub(row, sm); }; row.addEventListener('pointerenter', open); row.addEventListener('click', (e) => { e.stopPropagation(); open(); }); }
    return row;
  }));
  cm = build(items); cm.style.left = '0px'; cm.style.top = '0px'; document.body.append(cm);
  const r = cm.getBoundingClientRect(); cm.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px'; cm.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
  const off = (e) => { if (cm && !cm.contains(e.target)) { closeMenu(); document.removeEventListener('pointerdown', off, true); onClose?.(); } }; setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}

// ---------- tooltip ----------
export function initTooltips() {
  const tip = h('div', { id: 'tooltip' }); document.body.append(tip); let t = null;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return; const el = e.target.closest?.('[data-tip]'); clearTimeout(t); tip.classList.remove('show'); if (!el) return;
    t = setTimeout(() => { tip.textContent = el.getAttribute('data-tip'); tip.classList.add('show'); const r = el.getBoundingClientRect(), tr = tip.getBoundingClientRect(); tip.style.left = Math.max(4, Math.min(innerWidth - tr.width - 4, r.left + r.width / 2 - tr.width / 2)) + 'px'; tip.style.top = (r.bottom + 6 + tr.height > innerHeight ? r.top - tr.height - 6 : r.bottom + 6) + 'px'; }, 450);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(t); tip.classList.remove('show'); }, true);
}
