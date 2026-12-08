/**
 * KOPE STUDIO - graph.js : Graph Editor (kurva nilai vs frame).
 * Tampilkan kanal terpilih, geser key (frame & nilai), handle Bézier per segmen, ganti interpolasi/ease, tambah key di kurva, zoom/pan.
 */
import { h, clamp, clone, rafThrottle } from '../core/util.js';
import { App, sc, activeAction, commit, touch, setFrame, selLayers } from '../core/app.js';
import { bus } from '../core/bus.js';
import { evalTrack, moveKeys, setKey, channelLabel, valueAt, INTERP_LABELS, EASES, EASE_NAMES } from '../engine/anim.js';
import { registerPanel } from './dock.js';
import { contextMenu, toast } from './widgets.js';
import { icon } from './icons.js';
import { scrubTo, stop } from './playback.js';
import { invalidate } from './edit.js';
import { tlOps } from './timeline.js';
import { run } from './commands.js';
import { PAL } from './theme.js';

const COLORS = ['#ff6b81', '#4cc9f0', '#ffd166', '#7ee081', '#c792ea', '#ff9f43', '#5eead4', '#f472b6'];
const PAD_L = 52, RUL = 20;
const niceStep = (raw) => { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const n = raw / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; };

/** kanal yang ditampilkan: pilihan eksplisit -> kanal key terpilih -> semua kanal layer terpilih */
/** status graph aktif (peta frame/nilai ↔ piksel) — dipakai pengujian */
export const GRAPH = { cur: null };
export function shownPaths() {
  const act = activeAction(); const has = (p) => act.tracks[p]?.length;
  let ps = (App.graphPaths || []).filter(has);
  if (!ps.length) ps = [...new Set((App.selKeys || []).map((s) => s.path))].filter(has);
  if (!ps.length) {
    ps = ownPaths();
    // bone terpilih (geser rig) → hanya kanal bone itu: Alight Motion-style "kurva milik yang sedang dipegang"
    const bs = App.sel.bones || []; if (bs.length) { const bp = ps.filter((p) => { const q = p.split('.'); return q[1] === 'b' && bs.includes(q[2]); }); if (bp.length) ps = bp; }
  }
  return ps.slice(0, 8);
}
/** semua kanal ber-keyframe milik seleksi (tanpa batas 8) — dipakai pemilih kanal */
export function ownPaths() {
  const act = activeAction(); const own = (p) => { const o = p.split('.')[0]; return App.sel.layers.includes(o) || (o === 'cam' && App.sel.cam); };
  return Object.keys(act.tracks).filter((p) => act.tracks[p]?.length && own(p));
}
/** kecepatan (satuan nilai per frame) kurva pada frame f — dipakai mode grafik "Kecepatan" */
export const speedAt = (tr, f) => evalTrack(tr, f + 0.5) - evalTrack(tr, f - 0.5);

registerPanel({
  id: 'graph', title: 'Graph', icon: 'dope', dock: 'bottom', events: ['change', 'frame', 'selection', 'scene', 'graph', 'history', 'autokey', 'mode', 'theme'],
  build(root) {
    const cv = h('canvas', { class: 'tl-cv', tabindex: 0 }); const wrap = h('div', { class: 'tl-wrap' }, cv); const bar = h('div', { class: 'tl-bar' }); const chips = h('div', { class: 'gchips' });
    root.append(bar, chips, wrap); root.classList.add('tl-root');
    const G = { x0: -2, ppf: 10, vc: 0, ppv: 1, sig: '' }; let W = 0, H = 0, dpr = 1, paths = [], drag = null; const ptrs = new Map(); let pinch = null;
    const fx = (f) => PAD_L + (f - G.x0) * G.ppf, xf = (x) => (x - PAD_L) / G.ppf + G.x0;
    const fy = (v) => RUL + (H - RUL) / 2 - (v - G.vc) * G.ppv, yv = (y) => G.vc - (y - RUL - (H - RUL) / 2) / G.ppv;
    G.fx = fx; G.fy = fy; G.xf = xf; G.yv = yv; GRAPH.cur = G;
    const colorOf = (p) => COLORS[paths.indexOf(p) % COLORS.length];
    const keysOf = (p) => activeAction().tracks[p] || [];

    // ---------- toolbar ----------
    const fIn = h('input', { type: 'number', class: 'mini', step: 1, tip: 'Frame key terpilih' }), vIn = h('input', { type: 'number', class: 'mini', step: 'any', tip: 'Nilai key terpilih' });
    for (const i of [fIn, vIn]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
    fIn.addEventListener('change', () => { const s = tlOps.sel(); if (s.length !== 1) return; const nf = Math.max(0, Math.round(+fIn.value)); if (!Number.isFinite(nf)) return; App.selKeys = moveKeys(activeAction(), s, nf - s[0].f); invalidate(); commit('Frame key'); });
    vIn.addEventListener('change', () => { const s = tlOps.sel(); if (s.length !== 1) return; const k = keysOf(s[0].path).find((x) => x.f === s[0].f); const v = parseFloat(vIn.value); if (k && Number.isFinite(v)) { k.v = v; invalidate(); commit('Nilai key'); } });
    const easeSel = h('select', { class: 'mini', tip: 'Preset ease Bézier untuk key terpilih' }, [h('option', { value: '' }, 'Ease…'), ...EASE_NAMES.filter((n) => EASES[n]).map((n) => h('option', { value: n }, n))]);
    easeSel.addEventListener('change', () => { if (easeSel.value) tlOps.interp('bezier', EASES[easeSel.value]); easeSel.value = ''; });
    const IPB = Object.entries(INTERP_LABELS).map(([k, v]) => h('button', { class: 'btn sm', type: 'button', tip: 'Interpolasi key terpilih: ' + v, onclick: () => tlOps.interp(k) }, v.split(' ')[0]));
    bar.append(h('button', { class: 'ibtn', tip: 'Pas ke kurva (H)', onclick: () => fit(), type: 'button' }, icon('fit', 16)), h('span', { class: 'lbl' }, 'F'), fIn, h('span', { class: 'lbl' }, 'V'), vIn, h('span', { class: 'sep' }), ...IPB, easeSel,
      h('span', { class: 'sep' }), h('button', { class: 'ibtn', tip: 'Hapus key terpilih', onclick: () => tlOps.del(), type: 'button' }, icon('trash', 16)));
    // ---- gaya Alight Motion: rekam gerak rig, key cepat, mode kecepatan, pemilih kanal ----
    const recB = h('button', { class: 'ibtn', tip: 'Auto-key: setiap geseran bone/layer jadi keyframe (K)', type: 'button', 'data-g': 'rec', onclick: () => run('anim.autokey') }, icon('autokey', 16));
    const keyB = h('button', { class: 'ibtn', tip: 'Tambah keyframe untuk seleksi di frame ini (I)', type: 'button', 'data-g': 'key', onclick: () => run('anim.key') }, icon('key', 16));
    const modeB = h('button', { class: 'btn sm', tip: 'Ganti tampilan: Nilai (edit kurva) ↔ Kecepatan (turunan kurva, hanya lihat)', type: 'button', 'data-g': 'mode', onclick: () => { App.graphMode = App.graphMode === 'speed' ? 'value' : 'speed'; G.sig = ''; bus.emit('graph'); } }, 'Nilai');
    const chB = h('button', { class: 'btn sm', tip: 'Pilih kanal yang ditampilkan', type: 'button', 'data-g': 'channels', onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect(); const all = ownPaths().slice(0, 60); const on = new Set(shownPaths());
      const toggle = (p) => { const cur = on.has(p) ? [...on].filter((q) => q !== p) : [...on, p]; App.graphPaths = cur.slice(0, 8); G.sig = ''; bus.emit('graph'); };
      contextMenu(r.left, r.bottom + 2, all.length ? [{ label: 'Otomatis (ikut seleksi)', run: () => { App.graphPaths = []; G.sig = ''; bus.emit('graph'); } }, { sep: true }, ...all.map((p) => ({ label: (on.has(p) ? '✓ ' : '   ') + channelLabel(sc(), p), run: () => toggle(p) }))] : [{ label: 'Seleksi belum punya keyframe', disabled: true }]);
    } }, 'Kanal…');
    bar.prepend(recB, keyB, h('span', { class: 'sep' }), modeB, chB, h('span', { class: 'sep' }));

    // ---------- tampilan ----------
    function fit() {
      paths = shownPaths(); if (!paths.length || !W) return; let a = Infinity, b = -Infinity, f0 = Infinity, f1 = -Infinity;
      const speed = App.graphMode === 'speed';
      for (const p of paths) { const tr = keysOf(p); for (const k of tr) { if (!speed) { a = Math.min(a, k.v); b = Math.max(b, k.v); } f0 = Math.min(f0, k.f); f1 = Math.max(f1, k.f); } if (tr.length > 1) for (let f = tr[0].f; f <= tr[tr.length - 1].f; f += Math.max(1, (tr[tr.length - 1].f - tr[0].f) / 80)) { const v = speed ? speedAt(tr, f) : evalTrack(tr, f); a = Math.min(a, v); b = Math.max(b, v); } }
      if (speed) { a = Math.min(a, 0); b = Math.max(b, 0); }
      if (!(b > a)) { a -= 1; b += 1; } if (f1 <= f0) f1 = f0 + 10;
      G.ppf = clamp((W - PAD_L - 30) / (f1 - f0 + 4), 0.5, 200); G.x0 = f0 - 2 - 0 / G.ppf; G.vc = (a + b) / 2; G.ppv = (H - RUL - 40) / (b - a); draw();
    }
    G.fit = fit;
    function draw() {
      if (!W || !H) return; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); paths = shownPaths(); const act = activeAction(), sig = paths.join(',') + '|' + act.id;
      if (sig !== G.sig) { G.sig = sig; if (paths.length) { fit(); return; } }
      g.fillStyle = PAL.bg; g.fillRect(0, 0, W, H);
      if (!paths.length) { g.fillStyle = PAL.muted; g.font = '12px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('Pilih layer/kanal yang punya keyframe untuk melihat kurvanya.', W / 2, H / 2); g.textAlign = 'left'; return; }
      // grid
      g.font = '10px system-ui,sans-serif'; g.textBaseline = 'middle';
      const vs = niceStep(((H - RUL) / G.ppv) / 6), vmin = yv(H), vmax = yv(RUL);
      g.lineWidth = 1; for (let v = Math.ceil(vmin / vs) * vs; v <= vmax; v += vs) { const y = Math.round(fy(v)) + 0.5; g.strokeStyle = Math.abs(v) < 1e-9 ? PAL.gridZero : PAL.gridLine; g.beginPath(); g.moveTo(PAD_L, y); g.lineTo(W, y); g.stroke(); g.fillStyle = PAL.muted; g.fillText(+v.toFixed(3) + '', 4, y); }
      const fs = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => s * G.ppf >= 50) || 500; g.textBaseline = 'middle';
      for (let f = Math.max(0, Math.ceil(xf(PAD_L) / fs) * fs); f <= xf(W); f += fs) { const x = Math.round(fx(f)) + 0.5; g.strokeStyle = PAL.gridLine; g.beginPath(); g.moveTo(x, RUL); g.lineTo(x, H); g.stroke(); g.fillStyle = PAL.muted; g.fillText(String(f), x + 3, 9); }
      g.fillStyle = PAL.ruler; g.fillRect(0, 0, W, RUL - 1); g.fillStyle = PAL.rulerLine; g.fillRect(0, RUL - 1, W, 1);
      g.fillStyle = PAL.muted; for (let f = Math.max(0, Math.ceil(xf(PAD_L) / fs) * fs); f <= xf(W); f += fs) g.fillText(String(f), fx(f) + 3, 9);
      g.save(); g.beginPath(); g.rect(PAD_L, RUL, W - PAD_L, H - RUL); g.clip();
      const sel = new Set((App.selKeys || []).map((s) => s.path + '|' + s.f));
      const speedMode = App.graphMode === 'speed';
      if (speedMode) {
        for (const p of paths) { const tr = keysOf(p), col = colorOf(p); if (!tr.length) continue; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); let first = true; for (let x = PAD_L; x <= W; x += 2) { const f = xf(x); const y = fy(f < tr[0].f || f > tr[tr.length - 1].f ? 0 : speedAt(tr, f)); first ? g.moveTo(x, y) : g.lineTo(x, y); first = false; } g.stroke();
          g.fillStyle = col; for (const k of tr) { const x = fx(k.f); if (x >= PAD_L && x <= W) { g.beginPath(); g.arc(x, fy(0), 3, 0, 6.2832); g.fill(); } } }
        g.fillStyle = PAL.muted; g.font = '11px system-ui,sans-serif'; g.textAlign = 'right'; g.fillText('Kecepatan (nilai/frame) — mode lihat; kembali ke "Nilai" untuk mengedit', W - 8, RUL + 12); g.textAlign = 'left';
      }
      for (const p of speedMode ? [] : paths) {
        const tr = keysOf(p), col = colorOf(p); if (!tr.length) continue; g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
        g.moveTo(Math.min(W, Math.max(PAD_L - 2, fx(tr[0].f) - 4000)), fy(tr[0].v)); g.lineTo(fx(tr[0].f), fy(tr[0].v));
        for (let i = 0; i < tr.length - 1; i++) { const a = tr[i], b = tr[i + 1]; if (a.i === 'step') { g.lineTo(fx(b.f), fy(a.v)); g.lineTo(fx(b.f), fy(b.v)); continue; } if (a.i === 'linear') { g.lineTo(fx(b.f), fy(b.v)); continue; } const n = clamp(Math.ceil((b.f - a.f) * G.ppf / 3), 2, 240); for (let j = 1; j <= n; j++) { const f = a.f + ((b.f - a.f) * j) / n; g.lineTo(fx(f), fy(evalTrack(tr, j === n ? b.f : f))); } }
        g.lineTo(W + 10, fy(tr[tr.length - 1].v)); g.stroke();
      }
      // handle bezier (segmen yang salah satu ujungnya terpilih)
      for (const p of speedMode ? [] : paths) {
        const tr = keysOf(p), col = colorOf(p);
        for (let i = 0; i < tr.length - 1; i++) { const a = tr[i], b = tr[i + 1]; if (a.i !== 'bezier') continue; if (!sel.has(p + '|' + a.f) && !sel.has(p + '|' + b.f)) continue; const hs = handlePts(a, b); g.strokeStyle = col; g.globalAlpha = 0.7; g.lineWidth = 1; g.beginPath(); g.moveTo(fx(a.f), fy(a.v)); g.lineTo(hs[0], hs[1]); g.moveTo(fx(b.f), fy(b.v)); g.lineTo(hs[2], hs[3]); g.stroke(); g.globalAlpha = 1; for (const [hx, hy] of [[hs[0], hs[1]], [hs[2], hs[3]]]) { g.beginPath(); g.arc(hx, hy, 5, 0, 6.2832); g.fillStyle = PAL.bg; g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); } }
      }
      if (!speedMode) for (const p of paths) for (const k of keysOf(p)) { const x = fx(k.f), y = fy(k.v); if (x < PAD_L - 8 || x > W + 8) continue; const s = sel.has(p + '|' + k.f); g.beginPath(); g.rect(x - 4.5, y - 4.5, 9, 9); g.fillStyle = s ? '#ffd166' : colorOf(p); g.fill(); g.lineWidth = 1.2; g.strokeStyle = s ? '#fff' : PAL.bg; g.stroke(); }
      if (drag?.type === 'box') { g.fillStyle = PAL.boxFill; g.strokeStyle = PAL.accent; const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1), w = Math.abs(drag.x1 - drag.x0), hh = Math.abs(drag.y1 - drag.y0); g.fillRect(x, y, w, hh); g.strokeRect(x + 0.5, y + 0.5, w, hh); }
      g.restore();
      const px = fx(App.frame); if (px >= PAD_L) { g.fillStyle = '#ff5470'; g.fillRect(Math.round(px), 0, 1.5, H); g.beginPath(); g.moveTo(px - 5, 0); g.lineTo(px + 6, 0); g.lineTo(px + 0.5, 9); g.closePath(); g.fill(); }
    }
    const redraw = rafThrottle(draw);
    const handlePts = (a, b) => { const e = a.e || [1 / 3, 1 / 3, 2 / 3, 2 / 3]; const dv = b.v - a.v || 1; return [fx(a.f + e[0] * (b.f - a.f)), fy(a.v + e[1] * dv), fx(a.f + e[2] * (b.f - a.f)), fy(a.v + e[3] * dv)]; };

    // ---------- hit test ----------
    function hit(x, y) {
      const sel = new Set((App.selKeys || []).map((s) => s.path + '|' + s.f));
      for (const p of paths) { const tr = keysOf(p); for (let i = 0; i < tr.length - 1; i++) { const a = tr[i], b = tr[i + 1]; if (a.i !== 'bezier' || (!sel.has(p + '|' + a.f) && !sel.has(p + '|' + b.f))) continue; const hs = handlePts(a, b); if (Math.hypot(x - hs[0], y - hs[1]) < 10) return { type: 'h', path: p, a, b, which: 0 }; if (Math.hypot(x - hs[2], y - hs[3]) < 10) return { type: 'h', path: p, a, b, which: 1 }; } }
      let best = null; for (const p of paths) for (const k of keysOf(p)) { const d = Math.hypot(x - fx(k.f), y - fy(k.v)); if (d < 11 && (!best || d < best.d)) best = { type: 'k', path: p, f: k.f, d }; }
      return best;
    }
    function curveAt(x, y) { let best = null; const f = xf(x); for (const p of paths) { const tr = keysOf(p); if (!tr.length) continue; const d = Math.abs(fy(evalTrack(tr, f)) - y); if (d < 9 && (!best || d < best.d)) best = { path: p, d, f: Math.round(f) }; } return best; }
    const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    cv.addEventListener('pointerdown', (e) => {
      cv.focus({ preventScroll: true }); const [x, y] = local(e); ptrs.set(e.pointerId, { x, y }); cv.setPointerCapture(e.pointerId);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ppf: G.ppf, ppv: G.ppv, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, f: xf((a.x + b.x) / 2), v: yv((a.y + b.y) / 2) }; drag = null; return; }
      if (e.button === 2) return; if (e.button === 1) { drag = { type: 'pan', x, y, x0: G.x0, vc: G.vc }; return; }
      if (y < RUL && x >= PAD_L) { stop(); drag = { type: 'scrub' }; scrubTo(Math.max(0, Math.round(xf(x)))); return; }
      if (App.graphMode === 'speed') { drag = { type: 'pan', x, y, x0: G.x0, vc: G.vc, tap: true }; return; }
      const add = e.shiftKey || e.ctrlKey || e.metaKey; const ht = hit(x, y);
      if (ht?.type === 'h') { drag = { ...ht, type: 'handle', x, y, snap: clone(activeAction().tracks) }; return; }
      if (ht?.type === 'k') {
        const has = App.selKeys.some((s) => s.path === ht.path && s.f === ht.f);
        if (!has) App.selKeys = add ? [...App.selKeys, { path: ht.path, f: ht.f }] : [{ path: ht.path, f: ht.f }];
        const act = activeAction(); const orig = App.selKeys.map((s) => ({ ...s })); const vals = orig.map((s) => act.tracks[s.path]?.find((k) => k.f === s.f)?.v ?? 0);
        drag = { type: 'keys', x, y, snap: clone(act.tracks), orig, vals, df: 0, dv: 0, moved: false, toggleOff: has && add, ht, minF: Math.min(...orig.map((s) => s.f)) }; bus.emit('selection'); draw(); return;
      }
      if (add && e.pointerType === 'mouse') drag = { type: 'box', x0: x, y0: y, x1: x, y1: y, add: true };
      else { if (!add) { App.selKeys = []; bus.emit('selection'); } drag = { type: 'pan', x, y, x0: G.x0, vc: G.vc, tap: true }; }
    });
    cv.addEventListener('pointermove', (e) => {
      const [x, y] = local(e); if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x, y });
      if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; const k = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.d; G.ppf = clamp(pinch.ppf * k, 0.3, 300); G.ppv = clamp(pinch.ppv * k, 1e-4, 1e5); const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; G.x0 = pinch.f - (mx - PAD_L) / G.ppf; G.vc = pinch.v + (my - RUL - (H - RUL) / 2) / G.ppv; draw(); return; }
      if (!drag) return; const d = drag; if (!d.moved && Math.hypot(x - (d.x ?? d.x0 ?? x), y - (d.y ?? d.y0 ?? y)) > 3) d.moved = true;
      if (d.type === 'scrub') scrubTo(Math.max(0, Math.round(xf(x))));
      else if (d.type === 'pan') { G.x0 = d.x0 - (x - d.x) / G.ppf; G.vc = d.vc + (y - d.y) / G.ppv; draw(); }
      else if (d.type === 'box') { d.x1 = x; d.y1 = y; draw(); }
      else if (d.type === 'handle') { if (!d.moved) return; const act = activeAction(); act.tracks = clone(d.snap); const a = act.tracks[d.path].find((k) => k.f === d.a.f), b = act.tracks[d.path].find((k) => k.f === d.b.f); const e0 = (a.e || [1 / 3, 1 / 3, 2 / 3, 2 / 3]).slice(); const dv = b.v - a.v || 1; const tx = clamp((xf(x) - a.f) / (b.f - a.f), 0, 1), ty = clamp((yv(y) - a.v) / dv, -3, 4); if (d.which === 0) { e0[0] = tx; e0[1] = ty; } else { e0[2] = tx; e0[3] = ty; } a.e = e0; invalidate(); touch(); draw(); }
      else if (d.type === 'keys') {
        if (!d.moved) return; let df = Math.round((x - d.x) / G.ppf), dv = -(y - d.y) / G.ppv;
        if (e.shiftKey) { if (Math.abs(x - d.x) > Math.abs(y - d.y)) dv = 0; else df = 0; } df = Math.max(df, -d.minF);
        const act = activeAction(); act.tracks = clone(d.snap); const ns = moveKeys(act, d.orig, df);
        ns.forEach((s, i) => { const k = act.tracks[s.path]?.find((q) => q.f === s.f); if (k) { let v = d.vals[i] + dv; if (s.path.endsWith('.variant')) v = Math.max(0, Math.round(v)); k.v = v; } }); App.selKeys = ns; d.df = df; d.dv = dv; invalidate(); touch(); draw();
      }
    });
    const end = (e) => {
      ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; const d = drag; drag = null; if (!d) return;
      if (d.type === 'keys') { if (d.moved && (d.df || Math.abs(d.dv) > 1e-9)) commit('Edit key (graph)'); else if (d.toggleOff) { App.selKeys = App.selKeys.filter((s) => !(s.path === d.ht.path && s.f === d.ht.f)); bus.emit('selection'); } else if (!d.moved) { /* hanya memilih */ } draw(); }
      else if (d.type === 'handle') { if (d.moved) commit('Handle Bézier'); }
      else if (d.type === 'box') { const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1); const out = [...App.selKeys]; for (const p of paths) for (const k of keysOf(p)) { const kx = fx(k.f), ky = fy(k.v); if (kx >= x0 && kx <= x1 && ky >= y0 && ky <= y1 && !out.some((s) => s.path === p && s.f === k.f)) out.push({ path: p, f: k.f }); } App.selKeys = out; bus.emit('selection'); draw(); }
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); const [x, y] = local(e); const k = Math.exp(-e.deltaY * 0.0022); const f = xf(x), v = yv(y);
      if (e.shiftKey) { G.ppv = clamp(G.ppv * k, 1e-4, 1e5); G.vc = v + (y - RUL - (H - RUL) / 2) / G.ppv; }
      else if (e.ctrlKey || e.metaKey) { G.ppf = clamp(G.ppf * k, 0.3, 300); G.ppv = clamp(G.ppv * k, 1e-4, 1e5); G.x0 = f - (x - PAD_L) / G.ppf; G.vc = v + (y - RUL - (H - RUL) / 2) / G.ppv; }
      else { G.ppf = clamp(G.ppf * k, 0.3, 300); G.x0 = f - (x - PAD_L) / G.ppf; }
      draw();
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => { if (App.graphMode === 'speed') return; const [x, y] = local(e); if (hit(x, y)) return; const c = curveAt(x, y); if (c) { const act = activeAction(); setKey(act, c.path, Math.max(0, c.f), valueAt(sc(), act, c.path, Math.max(0, c.f))); App.selKeys = [{ path: c.path, f: Math.max(0, c.f) }]; invalidate(); commit('Tambah key di kurva'); } });
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault(); const [x, y] = local(e); const ht = hit(x, y); if (ht?.type === 'k' && !App.selKeys.some((s) => s.path === ht.path && s.f === ht.f)) { App.selKeys = [{ path: ht.path, f: ht.f }]; bus.emit('selection'); draw(); }
      contextMenu(e.clientX, e.clientY, [{ label: 'Interpolasi', sub: Object.entries(INTERP_LABELS).map(([k, v]) => ({ label: v, run: () => tlOps.interp(k) })) }, { label: 'Ease Bézier', sub: EASE_NAMES.filter((n) => EASES[n]).map((n) => ({ label: n, run: () => tlOps.interp('bezier', EASES[n]) })) }, { sep: true }, { label: 'Salin', run: () => tlOps.copy() }, { label: 'Tempel di playhead', disabled: !App.clipboard.keys, run: () => tlOps.paste() }, { label: 'Hapus', run: () => tlOps.del() }, { sep: true }, { label: 'Pas ke kurva', run: () => fit() }]);
    });
    window.addEventListener('keydown', (e) => {
      const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return; if (document.querySelector('.modal-back')) return; if (!root.offsetParent) return;
      if (!(root.matches(':hover') || root.contains(document.activeElement))) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); let used = true;
      if ((e.key === 'Delete' || e.key === 'Backspace') && tlOps.sel().length) tlOps.del(); else if (c && k === 'c' && tlOps.sel().length) tlOps.copy(); else if (c && k === 'v' && App.clipboard.keys) tlOps.paste(); else if (c && k === 'd' && tlOps.sel().length) tlOps.dup(); else if (!c && k === 'h') fit(); else used = false;
      if (used) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
    }, true);

    // ---------- ukuran / refresh ----------
    const ro = new ResizeObserver(() => { dpr = Math.min(2, window.devicePixelRatio || 1); W = wrap.clientWidth; H = wrap.clientHeight; cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr)); cv.style.width = W + 'px'; cv.style.height = H + 'px'; G.sig = ''; draw(); });
    ro.observe(wrap);
    function refresh() {
      paths = shownPaths(); const act = activeAction();
      chips.replaceChildren(...paths.map((p) => h('span', { class: 'gchip', style: { borderColor: colorOf(p) }, tip: 'Klik untuk menyembunyikan' , onclick: () => { App.graphPaths = paths.filter((q) => q !== p); bus.emit('graph'); } }, h('i', { style: { background: colorOf(p) } }), channelLabel(sc(), p), h('b', {}, (() => { const v = valueAt(sc(), act, p, App.frame); return Number.isFinite(v) ? ' ' + (+v.toFixed(2)) : ''; })()))));
      recB.classList.toggle('on', !!App.autokey); modeB.textContent = App.graphMode === 'speed' ? 'Kecepatan' : 'Nilai'; modeB.classList.toggle('on', App.graphMode === 'speed');
      const s = tlOps.sel(); const one = s.length === 1; fIn.disabled = vIn.disabled = !one; if (one) { const k = keysOf(s[0].path).find((x) => x.f === s[0].f); if (document.activeElement !== fIn) fIn.value = s[0].f; if (document.activeElement !== vIn) vIn.value = k ? +k.v.toFixed(4) : ''; } else { if (document.activeElement !== fIn) fIn.value = ''; if (document.activeElement !== vIn) vIn.value = ''; }
      redraw();
    }
    return { refresh, show() { setTimeout(() => { G.sig = ''; refresh(); }, 0); } };
  },
});
