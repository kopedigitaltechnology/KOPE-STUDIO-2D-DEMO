/**
 * KOPE STUDIO - timeline.js : Panel Timeline / Dope Sheet.
 * Kanvas tunggal: ruler (scrub), lajur marker, lajur audio (waveform), baris kamera/layer/kanal dengan keyframe.
 * Interaksi: scrub, pilih (klik / shift / kotak), geser key (multi), salin/tempel/duplikat/hapus, skala waktu, interpolasi,
 * zoom (ctrl+roda / cubit), pan, marker, geser klip audio, rentang ekspor. Mouse + sentuh.
 */
import { h, clamp, clone, rafThrottle, fmtTC } from '../core/util.js';
import { App, sc, activeAction, commit, touch, setFrame, fps, select, selectCamera, selLayers } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newMarker } from '../core/model.js';
import { growTo, fmtLen } from '../core/duration.js';
import { moveKeys, deleteKeys, copyKeys, pasteKeys, duplicateKeys, setInterp, scaleKeys, setKey, channelLabel, valueAt, INTERP_LABELS, EASES, EASE_NAMES, allKeyFrames } from '../engine/anim.js';
import { flatList } from '../engine/layers.js';
import { drawWaveform } from '../engine/audio.js';
import { registerPanel, isCompact } from './dock.js';
import { contextMenu, promptBox, toast } from './widgets.js';
import { icon } from './icons.js';
import { toggle, seek, scrubTo, stop, range } from './playback.js';
import { keySelection, unkeySelection, addMarkerHere, invalidate, jumpKey } from './edit.js';
import { PAL } from './theme.js';

export const TL = { ppf: 12, x0: -2, y0: 0, showAll: false, closed: new Set() };
App.graphPaths = App.graphPaths || [];
const RULER_H = 26, ROW_H = 22, AUDIO_H = 44, MARK_H = 20;
const PROP_RANK = { x: 0, y: 1, rot: 2, sx: 3, sy: 4, skew: 5, opacity: 6, variant: 7 };
const key = (p, f) => p + '|' + f;

// ---------- operasi pada key terpilih (dipakai toolbar, menu, keyboard) ----------
export const tlOps = {
  sel: () => { const act = activeAction(); return (App.selKeys || []).filter((s) => act.tracks[s.path]?.some((k) => k.f === s.f)); },
  copy() { const s = tlOps.sel(); if (!s.length) return toast('Pilih keyframe dulu'); App.clipboard.keys = copyKeys(activeAction(), s); toast(`${s.length} key disalin`); },
  paste() { const c = App.clipboard.keys; if (!c) return toast('Papan klip key kosong'); App.selKeys = pasteKeys(activeAction(), c, App.frame); invalidate(); commit('Tempel key'); },
  dup() { const s = tlOps.sel(); if (!s.length) return toast('Pilih keyframe dulu'); const fs = s.map((x) => x.f); const df = Math.max(...fs) - Math.min(...fs) + 1; App.selKeys = duplicateKeys(activeAction(), s, df); invalidate(); commit('Duplikat key'); },
  del() { const s = tlOps.sel(); if (!s.length) return; deleteKeys(activeAction(), s); App.selKeys = []; invalidate(); commit('Hapus key'); },
  interp(i, ease = null) { const s = tlOps.sel(); if (!s.length) return toast('Pilih keyframe dulu'); setInterp(activeAction(), s, i, i === 'bezier' ? (ease || EASES.easeInOut) : null); invalidate(); commit('Interpolasi key'); },
  async scale() { const s = tlOps.sel(); if (s.length < 2) return toast('Pilih ≥2 keyframe'); const v = await promptBox('Skala waktu', '2', 'Faktor (2 = dua kali lebih lambat, 0.5 = dua kali lebih cepat), pivot = playhead:'); const k = parseFloat(v); if (!(k > 0)) return; App.selKeys = scaleKeys(activeAction(), s, App.frame, k); invalidate(); commit('Skala waktu key'); },
  selectAllVisible() { const act = activeAction(); const out = []; for (const p in act.tracks) for (const k of act.tracks[p]) out.push({ path: p, f: k.f }); App.selKeys = out; bus.emit('selection'); },
};

registerPanel({
  id: 'timeline', title: 'Timeline', icon: 'timeline', dock: 'bottom', events: ['change', 'frame', 'selection', 'scene', 'play', 'autokey', 'view', 'history', 'theme'],
  build(root) {
    const cv = h('canvas', { class: 'tl-cv', tabindex: 0 }); const wrap = h('div', { class: 'tl-wrap' }, cv); const bar = h('div', { class: 'tl-bar' });
    root.append(bar, wrap); root.classList.add('tl-root');
    let rows = [], contentH = 0, W = 0, H = 0, dpr = 1;
    const nameW = () => (isCompact() || W < 520 ? 104 : 176);
    const fx = (f) => nameW() + (f - TL.x0) * TL.ppf, xf = (x) => (x - nameW()) / TL.ppf + TL.x0;
    TL.fx = fx; TL.xf = xf; // dipakai pengujian & modul lain (pemetaan frame <-> piksel kanvas timeline)

    // ---------- toolbar ----------
    const B = (ic, tip, fn, cls = '') => { const b = h('button', { class: 'ibtn ' + cls, tip, type: 'button', onclick: fn }, icon(ic, 16)); return b; };
    const playB = B('play', 'Putar / jeda (Spasi)', () => toggle());
    const frameIn = h('input', { type: 'number', class: 'mini tl-frame', step: 1, min: 0 }); frameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') frameIn.blur(); }); frameIn.addEventListener('change', () => seek(parseInt(frameIn.value) || 0)); // seek→setFrame: pada durasi otomatis, timeline memanjang sendiri
    const tc = h('span', { class: 'tl-tc' });
    const fpsSel = h('select', { class: 'mini', tip: 'Frame per detik' }, [12, 24, 30, 60].map((v) => h('option', { value: v }, v + ' fps')).concat([h('option', { value: 'c' }, 'kustom')]));
    fpsSel.addEventListener('change', async () => { let v = fpsSel.value; if (v === 'c') { const r = await promptBox('FPS kustom', String(fps()), 'Frame per detik (1–120):'); v = clamp(parseInt(r) || fps(), 1, 120); } App.project.settings.fps = +v; commit('Ubah FPS'); });
    const loopB = B('loop', 'Ulangi pemutaran', () => { App.loopPlay = !App.loopPlay; bus.emit('play', App.playing); }), akB = B('autokey', 'Auto-key: setiap perubahan jadi keyframe', () => { App.autokey = !App.autokey; bus.emit('autokey'); toast('Auto-key ' + (App.autokey ? 'aktif' : 'mati')); }), onionB = B('layers', 'Onion skin (bayangan frame sebelum/sesudah)', () => { App.view.onion = !App.view.onion; bus.emit('view'); });
    const showAllB = B('eye', 'Tampilkan semua layer (bukan hanya yang dianimasi)', () => { TL.showAll = !TL.showAll; refresh(); });
    const ipSel = h('select', { class: 'mini', tip: 'Interpolasi key terpilih' }, [h('option', { value: '' }, 'Interpolasi…'), ...Object.entries(INTERP_LABELS).map(([k, v]) => h('option', { value: k }, v))]);
    ipSel.addEventListener('change', () => { if (ipSel.value) tlOps.interp(ipSel.value); ipSel.value = ''; });
    bar.append(B('prev', 'Ke awal (Shift+Home)', () => { stop(); setFrame(range()[0]); }), B('key', 'Key sebelumnya (,)', () => jumpKey(-1), 'flip'), B('left', 'Frame sebelumnya (←)', () => seek(App.frame - 1)), playB, B('right', 'Frame berikutnya (→)', () => seek(App.frame + 1)), B('key', 'Key berikutnya (.)', () => jumpKey(1)), B('next', 'Ke akhir (Shift+End)', () => { stop(); setFrame(range()[1]); }),
      frameIn, tc, fpsSel, loopB, akB,
      h('span', { class: 'sep' }), B('keyo', 'Pasang keyframe pada seleksi (I)', () => { if (!keySelection()) toast('Pilih layer / bone / kamera dulu'); }), B('close', 'Hapus keyframe di frame ini (Alt+I)', () => unkeySelection()), B('flag', 'Tambah marker (M)', () => { addMarkerHere(); }),
      h('span', { class: 'sep' }), B('copy', 'Salin key (Ctrl+C)', () => tlOps.copy()), B('paste', 'Tempel key di playhead (Ctrl+V)', () => tlOps.paste()), B('dup', 'Duplikat key (Ctrl+D)', () => tlOps.dup()), B('trash', 'Hapus key terpilih (Del)', () => tlOps.del()), ipSel,
      h('span', { class: 'sep' }), B('minus', 'Perkecil', () => zoomT(1 / 1.3)), B('plus', 'Perbesar', () => zoomT(1.3)), B('fit', 'Pas ke durasi', () => fitT()), onionB, showAllB);

    function zoomT(k, cx = nameW() + (W - nameW()) / 2) { const f = xf(cx); TL.ppf = clamp(TL.ppf * k, 1.2, 80); TL.x0 = f - (cx - nameW()) / TL.ppf; draw(); }
    function fitT() { const d = sc().duration; TL.ppf = clamp((W - nameW() - 30) / Math.max(10, d), 1.2, 80); TL.x0 = -1; draw(); }

    // ---------- baris ----------
    function buildRows() {
      const scene = sc(), act = activeAction(); const out = []; let y = RULER_H - TL.y0;
      const push = (r) => { r.y = y; y += r.h; out.push(r); return r; };
      push({ t: 'mark', h: MARK_H, name: 'Marker' });
      for (const clip of scene.audio) push({ t: 'audio', h: AUDIO_H, clip, name: clip.name });
      const byOwner = {}; for (const p of Object.keys(act.tracks)) (byOwner[p.split('.')[0]] ||= []).push(p);
      const sortPaths = (ps) => ps.sort((a, b) => { const A = a.split('.'), Bq = b.split('.'); const ra = A.length === 2 ? (PROP_RANK[A[1]] ?? 20) : 30, rb = Bq.length === 2 ? (PROP_RANK[Bq[1]] ?? 20) : 30; return ra - rb || channelLabel(scene, a).localeCompare(channelLabel(scene, b)); });
      const group = (id, name, paths, o = {}) => { const closed = TL.closed.has(id); const hd = push({ t: 'head', h: ROW_H, id, name, paths, depth: o.depth || 0, layer: o.layer, cam: o.cam, closed, sel: o.sel }); if (!closed) for (const p of paths) push({ t: 'chan', h: ROW_H, path: p, name: channelLabel(scene, p), depth: (o.depth || 0) + 1, owner: id }); return hd; };
      if (byOwner.cam || App.sel.cam) group('cam', 'Kamera', sortPaths(byOwner.cam || []), { cam: true, sel: App.sel.cam });
      for (const e of flatList(scene)) { const l = e.layer; const ps = byOwner[l.id]; const sel = App.sel.layers.includes(l.id); if (ps || sel || TL.showAll) group(l.id, l.name, sortPaths(ps || []), { layer: l, depth: 0, sel }); }
      if (byOwner.blend) group('blend', 'Blend aksi', sortPaths(byOwner.blend));
      contentH = y + TL.y0 - RULER_H; return out;
    }

    // ---------- gambar ----------
    function diamond(g, x, y, k, sel) {
      const r = sel ? 6 : 5; g.beginPath();
      const i = k?.i || 'bezier';
      if (i === 'step') g.rect(x - r + 1, y - r + 1, 2 * r - 2, 2 * r - 2);
      else if (i === 'cubic' || i === 'bounce' || i === 'elastic') g.arc(x, y, r - 0.5, 0, 6.2832);
      else { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
      g.fillStyle = sel ? '#ffd166' : i === 'linear' ? '#9db4d6' : '#e8ecf3'; g.fill(); g.lineWidth = 1; g.strokeStyle = sel ? '#7a5200' : '#1b2436'; g.stroke();
    }
    function draw() {
      if (!W || !H) return; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); const scene = sc(), act = activeAction(), NW = nameW();
      // batas scroll
      TL.y0 = clamp(TL.y0, 0, Math.max(0, contentH - (H - RULER_H) + 8));
      rows = buildRows();
      if (App.playing) { const px = fx(App.frame); if (px > W - 24 || px < NW) TL.x0 = App.frame - 2; }
      g.fillStyle = PAL.bg; g.fillRect(0, 0, W, H);
      const sel = new Set((App.selKeys || []).map((s) => key(s.path, s.f)));
      // area baris
      g.save(); g.beginPath(); g.rect(0, RULER_H, W, H - RULER_H); g.clip();
      rows.forEach((r, i) => {
        if (r.y + r.h < RULER_H || r.y > H) return;
        g.fillStyle = r.t === 'head' ? (r.sel ? PAL.rowHeadSel : PAL.rowHead) : r.t === 'audio' || r.t === 'mark' ? PAL.rowDark : i % 2 ? PAL.rowA : PAL.rowB; g.fillRect(0, r.y, W, r.h);
        g.fillStyle = PAL.rowSep; g.fillRect(0, r.y + r.h - 1, W, 1);
      });
      // garis frame (di area keys)
      g.save(); g.beginPath(); g.rect(NW, RULER_H, W - NW, H - RULER_H); g.clip();
      const f0 = Math.floor(xf(NW)), f1 = Math.ceil(xf(W)); const step = TL.ppf >= 8 ? 1 : TL.ppf >= 3 ? 5 : 10;
      g.strokeStyle = PAL.gridLine; g.lineWidth = 1; g.beginPath(); for (let f = Math.max(0, f0 - (f0 % step)); f <= f1; f += step) { const x = Math.round(fx(f)) + 0.5; g.moveTo(x, RULER_H); g.lineTo(x, H); } g.stroke();
      // di luar durasi aksi
      const ax = fx(act.length); if (ax < W) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(Math.max(NW, ax), RULER_H, W, H); g.fillStyle = act.loop ? '#34d399' : '#6b7280'; g.fillRect(Math.round(ax), RULER_H, 1, H); }
      for (const r of rows) {
        if (r.y + r.h < RULER_H || r.y > H) continue; const cy = r.y + r.h / 2;
        if (r.t === 'mark') { for (const m of act.markers) { const x = fx(m.f); if (x < NW - 20 || x > W + 20) continue; g.fillStyle = m.color || '#ffb020'; g.beginPath(); g.moveTo(x, r.y + 3); g.lineTo(x + 7, r.y + 7); g.lineTo(x, r.y + 11); g.closePath(); g.fill(); g.fillRect(x - 1, r.y + 3, 2, r.h - 5); g.fillStyle = '#d7dfef'; g.font = '10px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillText(m.name, x + 9, cy); } }
        else if (r.t === 'audio') { const c = r.clip; const dur = Math.max(0.02, (c.trimOut > 0 ? c.trimOut : c.dur) - (c.trimIn || 0)); const x0 = fx(c.start), w = dur * fps() * TL.ppf; g.fillStyle = App.sel.audio === c.id ? '#14423a' : '#10312c'; g.fillRect(x0, r.y + 2, w, r.h - 4); g.strokeStyle = '#2fbf9b'; g.strokeRect(x0 + 0.5, r.y + 2.5, w - 1, r.h - 5);
          if (x0 + w > NW && x0 < W && w > 2) { g.save(); g.beginPath(); g.rect(Math.max(NW, x0), r.y + 2, Math.min(W, x0 + w) - Math.max(NW, x0), r.h - 4); g.clip(); try { drawWaveform(g, c.asset, x0, r.y + 3, Math.ceil(w), r.h - 6, { trimIn: c.trimIn || 0, trimOut: c.trimOut || 0, pxPerSec: TL.ppf * fps() }); } catch { /* belum siap */ } g.restore(); }
          if (c.muted) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x0, r.y + 2, w, r.h - 4); } }
        else if (r.t === 'head') { const fs = new Set(); for (const p of r.paths) for (const k of act.tracks[p] || []) fs.add(k.f); for (const f of fs) { const x = fx(f); if (x < NW - 8 || x > W + 8) continue; const all = r.paths.filter((p) => act.tracks[p]?.some((k) => k.f === f)); const sl = all.length && all.every((p) => sel.has(key(p, f))); diamond(g, x, cy, null, sl); } }
        else { const tr = act.tracks[r.path] || []; g.strokeStyle = PAL.hold; g.lineWidth = 2; for (let i = 0; i < tr.length - 1; i++) if (Math.abs(tr[i].v - tr[i + 1].v) < 1e-6) { const a = fx(tr[i].f), b = fx(tr[i + 1].f); if (b > NW && a < W) { g.beginPath(); g.moveTo(a, cy); g.lineTo(b, cy); g.stroke(); } }
          for (const k of tr) { const x = fx(k.f); if (x < NW - 8 || x > W + 8) continue; diamond(g, x, cy, k, sel.has(key(r.path, k.f))); } }
      }
      // rentang ekspor
      const [ra, rb] = range(); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(NW, RULER_H, Math.max(0, fx(ra) - NW), H); g.fillRect(fx(rb + 1), RULER_H, W, H);
      if (drag?.type === 'box') { g.fillStyle = PAL.boxFill; g.strokeStyle = PAL.accent; const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1); g.fillRect(x, y, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)); g.strokeRect(x + 0.5, y + 0.5, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)); }
      g.restore(); // clip area keys
      // kolom nama
      g.fillStyle = PAL.nameCol; g.fillRect(0, RULER_H, NW, H - RULER_H); g.font = '11px system-ui,sans-serif'; g.textBaseline = 'middle';
      for (const r of rows) {
        if (r.y + r.h < RULER_H || r.y > H) continue; const cy = r.y + r.h / 2; const ind = 6 + (r.depth || 0) * 12;
        if (r.t === 'head') { g.fillStyle = r.sel ? PAL.rowHeadSel : PAL.rowHead; g.fillRect(0, r.y, NW, r.h - 1); g.fillStyle = '#9fb3d9'; g.fillText(r.closed ? '▸' : '▾', ind, cy); g.fillStyle = r.sel ? '#ffe08a' : '#e6ecf8'; g.font = 'bold 11px system-ui,sans-serif'; g.fillText(clip(g, r.name, NW - ind - 18), ind + 12, cy); g.font = '11px system-ui,sans-serif'; }
        else if (r.t === 'chan') { const on = App.graphPaths.includes(r.path); g.fillStyle = on ? '#6ea8ff' : '#aab6cf'; g.fillText(clip(g, r.name, NW - ind - 6), ind, cy); }
        else if (r.t === 'audio') { g.fillStyle = '#5ad1a4'; g.fillText(clip(g, '♪ ' + r.name, NW - 10), 6, cy); }
        else { g.fillStyle = '#ffb020'; g.fillText('⚑ Marker', 6, cy); }
      }
      g.fillStyle = PAL.rulerLine; g.fillRect(NW - 1, RULER_H, 1, H - RULER_H);
      g.restore();
      // ruler
      g.fillStyle = PAL.ruler; g.fillRect(0, 0, W, RULER_H); g.fillStyle = PAL.rulerLine; g.fillRect(0, RULER_H - 1, W, 1);
      g.save(); g.beginPath(); g.rect(NW, 0, W - NW, RULER_H); g.clip();
      const lab = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((s) => s * TL.ppf >= 46) || 1000;
      g.font = '10px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillStyle = PAL.tick; g.strokeStyle = PAL.hold; g.beginPath();
      for (let f = Math.max(0, f0); f <= f1; f++) { const x = Math.round(fx(f)) + 0.5; const major = f % lab === 0; if (!major && TL.ppf < 6) continue; g.moveTo(x, RULER_H - (major ? 11 : 5)); g.lineTo(x, RULER_H - 1); if (major) g.fillText(String(f), x + 3, 9); }
      g.stroke();
      g.fillStyle = PAL.rangeFill; g.fillRect(fx(ra), 0, Math.max(2, (rb + 1 - ra) * TL.ppf), 5); g.fillStyle = PAL.accent; g.fillRect(fx(ra) - 1, 0, 3, 11); g.fillRect(fx(rb + 1) - 2, 0, 3, 11);
      g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(fx(0), 0, 1, RULER_H); const dx = fx(scene.duration); g.fillRect(dx, 0, 1, RULER_H);
      g.restore(); g.fillStyle = PAL.ruler; g.fillRect(0, 0, NW - 1, RULER_H - 1); g.fillStyle = PAL.tick; g.font = '10px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillText(clip(g, activeAction().name, NW - 12), 6, RULER_H / 2);
      // playhead
      const px = fx(App.frame); if (px >= NW - 1 && px <= W) { g.fillStyle = 'rgba(255,84,112,.18)'; g.fillRect(px, RULER_H, Math.max(1, TL.ppf), H); g.fillStyle = '#ff5470'; g.fillRect(Math.round(px), 0, 1.5, H); g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 7, 0); g.lineTo(px + 0.5, 11); g.closePath(); g.fill(); }
    }
    function clip(g, s, w) { if (g.measureText(s).width <= w) return s; while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
    const redraw = rafThrottle(draw);

    // ---------- hit test ----------
    const rowAt = (y) => rows.find((r) => y >= r.y && y < r.y + r.h);
    function keyHit(x, y) {
      const r = rowAt(y); if (!r || x < nameW()) return null; const act = activeAction(); const tol = 8;
      if (r.t === 'chan') { for (const k of act.tracks[r.path] || []) if (Math.abs(fx(k.f) - x) <= tol) return { row: r, f: k.f, paths: [r.path] }; }
      else if (r.t === 'head') { let best = null; for (const p of r.paths) for (const k of act.tracks[p] || []) if (Math.abs(fx(k.f) - x) <= tol && (!best || Math.abs(fx(k.f) - x) < Math.abs(fx(best.f) - x))) best = { row: r, f: k.f }; if (best) { best.paths = r.paths.filter((p) => act.tracks[p]?.some((k) => k.f === best.f)); return best; } }
      return null;
    }
    const markerHit = (x, y) => { const r = rowAt(y); if (r?.t !== 'mark') return null; return activeAction().markers.find((m) => x >= fx(m.f) - 4 && x <= fx(m.f) + 40) || null; };
    const audioHit = (x, y) => { const r = rowAt(y); if (r?.t !== 'audio') return null; const c = r.clip; const dur = Math.max(0.02, (c.trimOut > 0 ? c.trimOut : c.dur) - (c.trimIn || 0)); return x >= fx(c.start) && x <= fx(c.start + dur * fps()) ? c : null; };

    // ---------- pointer ----------
    let drag = null, lastTap = { t: 0, x: 0, y: 0 }, lp = null; const ptrs = new Map(); let pinch = null;
    const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const clampF = (f) => { f = Math.round(f); const s = sc(); if (s.auto && f > s.duration - 1 && growTo(s, f, fps())) App.dirty = true; return clamp(f, 0, sc().duration - 1); }; // durasi otomatis: menggeser playhead ke kanan memperpanjang timeline
    cv.addEventListener('pointerdown', (e) => {
      cv.focus({ preventScroll: true }); const [x, y] = local(e); ptrs.set(e.pointerId, { x, y }); cv.setPointerCapture(e.pointerId); clearTimeout(lp);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ppf: TL.ppf, mx: (a.x + b.x) / 2, f: xf((a.x + b.x) / 2) }; drag = null; return; }
      const NW = nameW(); const isMouse = e.pointerType === 'mouse'; const add = e.shiftKey || e.ctrlKey || e.metaKey;
      if (e.button === 2) return; // menu konteks lewat event contextmenu
      if (e.button === 1) { drag = { type: 'pan', x, y, x0: TL.x0, y0: TL.y0 }; return; }
      const now = performance.now(); const dbl = now - lastTap.t < 350 && Math.hypot(x - lastTap.x, y - lastTap.y) < 8; lastTap = { t: now, x, y };
      if (!isMouse) lp = setTimeout(() => { if (drag && !drag.moved) { const ev = { clientX: e.clientX, clientY: e.clientY, preventDefault() {} }; drag = null; ctxMenu(ev, x, y); } }, 560);
      // --- ruler
      if (y < RULER_H) {
        if (x >= NW) { const [ra, rb] = range(); if (y > RULER_H - 14 || y < 12) { if (Math.abs(x - fx(ra)) < 7) { drag = { type: 'rin' }; return; } if (Math.abs(x - fx(rb + 1)) < 7) { drag = { type: 'rout' }; return; } } stop(); drag = { type: 'scrub' }; scrubTo(clampF(xf(x))); }
        return;
      }
      // --- kolom nama
      if (x < NW) {
        const r = rowAt(y); if (!r) return;
        if (r.t === 'head') { if (x < 18 + (r.depth || 0) * 12) { TL.closed.has(r.id) ? TL.closed.delete(r.id) : TL.closed.add(r.id); draw(); } else if (r.cam) selectCamera(); else if (r.layer) select(r.id, add); }
        else if (r.t === 'chan') { App.graphPaths = add ? (App.graphPaths.includes(r.path) ? App.graphPaths.filter((p) => p !== r.path) : [...App.graphPaths, r.path]) : [r.path]; App.selKeys = (activeAction().tracks[r.path] || []).map((k) => ({ path: r.path, f: k.f })); bus.emit('selection'); bus.emit('graph'); draw(); }
        else if (r.t === 'audio') { App.sel.audio = r.clip.id; bus.emit('selection'); draw(); }
        return;
      }
      // --- area key
      const kh = keyHit(x, y);
      if (kh) {
        const already = kh.paths.every((p) => App.selKeys.some((s) => s.path === p && s.f === kh.f));
        if (!already) { const nk = kh.paths.map((p) => ({ path: p, f: kh.f })); App.selKeys = add ? [...App.selKeys, ...nk.filter((n) => !App.selKeys.some((s) => s.path === n.path && s.f === n.f))] : nk; }
        const act = activeAction(); const own = kh.row.t === 'chan' ? kh.row.owner : null; if (kh.row.t === 'chan') { App.graphPaths = [kh.row.path]; } else App.graphPaths = kh.paths.slice(0, 8);
        drag = { type: 'keys', x, snap: clone(act.tracks), orig: App.selKeys.map((s) => ({ ...s })), df: 0, moved: false, toggleOff: already && add, kh, minF: Math.min(...App.selKeys.map((s) => s.f)) };
        bus.emit('selection'); bus.emit('graph'); draw(); return;
      }
      const mh = markerHit(x, y); if (mh) { drag = { type: 'marker', m: mh, f0: mh.f, x, moved: false }; setFrame(mh.f); return; }
      const ah = audioHit(x, y); if (ah) { drag = { type: 'audio', c: ah, s0: ah.start, x, moved: false }; App.sel.audio = ah.id; bus.emit('selection'); return; }
      const r = rowAt(y);
      if (dbl && r?.t === 'chan') { const act = activeAction(); const f = clampF(xf(x)); setKey(act, r.path, f, valueAt(sc(), act, r.path, f)); App.selKeys = [{ path: r.path, f }]; invalidate(); commit('Tambah key'); return; }
      if (dbl && r?.t === 'mark') { const m = newMarker(clampF(xf(x)), `M${activeAction().markers.length + 1}`); activeAction().markers.push(m); commit('Marker'); return; }
      if (!add && isMouse) { App.selKeys = []; bus.emit('selection'); }
      if (isMouse) drag = { type: 'box', x0: x, y0: y, x1: x, y1: y, add };
      else { drag = { type: 'pan', x, y, x0: TL.x0, y0: TL.y0, tap: true }; }
    });
    cv.addEventListener('pointermove', (e) => {
      const [x, y] = local(e); if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x, y });
      if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; TL.ppf = clamp(pinch.ppf * (d / pinch.d), 1.2, 80); const mx = (a.x + b.x) / 2; TL.x0 = pinch.f - (mx - nameW()) / TL.ppf; draw(); return; }
      if (!drag) return; if (drag.moved === false || drag.moved === undefined) { if (Math.hypot(x - (drag.x ?? drag.x0 ?? x), y - (drag.y ?? drag.y0 ?? y)) > 4) { drag.moved = true; clearTimeout(lp); } }
      switch (drag.type) {
        case 'scrub': scrubTo(clampF(xf(x))); break;
        case 'rin': { const s = sc(); if (s.auto) s.autoRange = false; s.range = [clamp(Math.round(xf(x)), 0, (s.range?.[1] ?? s.duration - 1)), s.range?.[1] ?? s.duration - 1]; draw(); break; }
        case 'rout': { const s = sc(); if (s.auto) s.autoRange = false; s.range = [s.range?.[0] ?? 0, clamp(Math.round(xf(x)) - 1, (s.range?.[0] ?? 0), s.duration - 1)]; draw(); break; }
        case 'pan': TL.x0 = drag.x0 - (x - drag.x) / TL.ppf; TL.y0 = drag.y0 - (y - drag.y); draw(); break;
        case 'box': drag.x1 = x; drag.y1 = y; draw(); break;
        case 'keys': { if (!drag.moved) break; let df = Math.round((x - drag.x) / TL.ppf); df = Math.max(df, -drag.minF); if (df !== drag.df) { drag.df = df; const act = activeAction(); act.tracks = clone(drag.snap); App.selKeys = moveKeys(act, drag.orig, df); invalidate(); touch(); draw(); } break; }
        case 'marker': if (drag.moved) { drag.m.f = clampF(drag.f0 + (x - drag.x) / TL.ppf); touch(); draw(); } break;
        case 'audio': if (drag.moved) { drag.c.start = Math.round(drag.s0 + (x - drag.x) / TL.ppf); touch(); draw(); } break;
      }
    });
    const end = (e) => {
      clearTimeout(lp); ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; const d = drag; drag = null; if (!d) return;
      if (d.type === 'keys') { if (d.moved && d.df) commit('Pindah key'); else if (d.toggleOff) { const ks = d.kh.paths; App.selKeys = App.selKeys.filter((s) => !(ks.includes(s.path) && s.f === d.kh.f)); bus.emit('selection'); draw(); } else if (!d.moved) setFrame(d.kh.f); }
      else if (d.type === 'box') { if (d.moved !== false || Math.abs(d.x1 - d.x0) > 3) boxSelect(d); else { const [x] = [d.x0]; setFrame(clampF(xf(x))); } draw(); }
      else if (d.type === 'rin' || d.type === 'rout') commit('Rentang');
      else if (d.type === 'marker') { if (d.moved) commit('Pindah marker'); }
      else if (d.type === 'audio') { if (d.moved) commit('Pindah audio'); else draw(); }
      else if (d.type === 'pan' && d.tap && !d.moved) { setFrame(clampF(xf(d.x))); }
      else if (d.type === 'scrub') draw();
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    function boxSelect(d) {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1); const act = activeAction(); const out = d.add ? [...App.selKeys] : [];
      for (const r of rows) { if (r.y + r.h < y0 || r.y > y1) continue; const paths = r.t === 'chan' ? [r.path] : r.t === 'head' && r.closed ? r.paths : []; for (const p of paths) for (const k of act.tracks[p] || []) { const x = fx(k.f); if (x >= x0 && x <= x1 && !out.some((s) => s.path === p && s.f === k.f)) out.push({ path: p, f: k.f }); } }
      App.selKeys = out; bus.emit('selection');
    }
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); const [x] = local(e);
      if (e.ctrlKey || e.metaKey) zoomT(Math.exp(-e.deltaY * 0.0022), x);
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { TL.x0 += (e.deltaX || e.deltaY) / TL.ppf; draw(); }
      else { TL.y0 += e.deltaY; draw(); }
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => e.preventDefault());

    // ---------- menu konteks ----------
    function ctxMenu(e, x, y) {
      e.preventDefault?.(); const act = activeAction(); const kh = keyHit(x, y); const mh = markerHit(x, y); const ah = audioHit(x, y); const r = rowAt(y);
      if (mh) { return contextMenu(e.clientX, e.clientY, [{ label: 'Ganti nama marker…', run: async () => { const n = await promptBox('Nama marker', mh.name, 'Nama:'); if (n != null) { mh.name = n || mh.name; commit('Nama marker'); } } }, { label: 'Ganti warna', run: () => { const cs = ['#ffb020', '#ff5470', '#34d399', PAL.accent, '#c084fc']; mh.color = cs[(cs.indexOf(mh.color) + 1) % cs.length]; commit('Warna marker'); } }, { label: 'Hapus marker', run: () => { act.markers = act.markers.filter((m) => m !== mh); commit('Hapus marker'); } }]); }
      if (ah) { return contextMenu(e.clientX, e.clientY, [{ label: ah.muted ? 'Aktifkan suara' : 'Bisukan', run: () => { ah.muted = !ah.muted; commit('Mute'); } }, { label: 'Hapus klip audio', run: () => { sc().audio = sc().audio.filter((c) => c !== ah); commit('Hapus audio'); } }]); }
      if (kh && !App.selKeys.some((s) => kh.paths.includes(s.path) && s.f === kh.f)) { App.selKeys = kh.paths.map((p) => ({ path: p, f: kh.f })); bus.emit('selection'); draw(); }
      const items = [];
      if (App.selKeys.length || kh) {
        items.push({ label: 'Interpolasi', sub: Object.entries(INTERP_LABELS).map(([k, v]) => ({ label: v, run: () => tlOps.interp(k) })) });
        items.push({ label: 'Ease Bézier', sub: EASE_NAMES.filter((n) => EASES[n]).map((n) => ({ label: n, run: () => tlOps.interp('bezier', EASES[n]) })) });
        items.push({ sep: true }, { label: 'Salin', run: () => tlOps.copy() }, { label: 'Duplikat', run: () => tlOps.dup() }, { label: 'Skala waktu…', run: () => tlOps.scale() }, { label: 'Hapus', run: () => tlOps.del() }, { sep: true });
      }
      items.push({ label: 'Tempel di playhead', disabled: !App.clipboard.keys, run: () => tlOps.paste() }, { label: 'Pilih semua key', run: () => tlOps.selectAllVisible() }, { label: 'Tambah marker di playhead', run: () => addMarkerHere() });
      if (r?.t === 'chan') items.push({ label: 'Tambah key di sini', run: () => { const f = clampF(xf(x)); setKey(act, r.path, f, valueAt(sc(), act, r.path, f)); invalidate(); commit('Tambah key'); } });
      contextMenu(e.clientX, e.clientY, items);
    }
    cv.addEventListener('contextmenu', (e) => { const [x, y] = local(e); ctxMenu(e, x, y); });

    // ---------- keyboard (aktif bila mouse di atas timeline / fokus di dalamnya) ----------
    window.addEventListener('keydown', (e) => {
      const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return; if (document.querySelector('.modal-back')) return;
      if (!(root.matches(':hover') || root.contains(document.activeElement))) return; if (!root.offsetParent) return;
      const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); let used = true;
      if ((e.key === 'Delete' || e.key === 'Backspace') && tlOps.sel().length) tlOps.del();
      else if (c && k === 'c' && tlOps.sel().length) tlOps.copy();
      else if (c && k === 'v' && App.clipboard.keys) tlOps.paste();
      else if (c && k === 'd' && tlOps.sel().length) tlOps.dup();
      else if (c && k === 'a') tlOps.selectAllVisible();
      else used = false;
      if (used) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
    }, true);

    // ---------- ukuran & refresh ----------
    const ro = new ResizeObserver(() => { dpr = Math.min(2, window.devicePixelRatio || 1); W = wrap.clientWidth; H = wrap.clientHeight; cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr)); cv.style.width = W + 'px'; cv.style.height = H + 'px'; draw(); });
    ro.observe(wrap);
    function refresh() {
      const s = sc();
      playB.replaceChildren(icon(App.playing ? 'pause' : 'play', 16)); loopB.classList.toggle('on', !!App.loopPlay); akB.classList.toggle('on', !!App.autokey); onionB.classList.toggle('on', !!App.view.onion); showAllB.classList.toggle('on', TL.showAll);
      if (document.activeElement !== frameIn) frameIn.value = App.frame; if (s.auto) frameIn.removeAttribute('max'); else frameIn.max = s.duration - 1; tc.textContent = fmtTC(App.frame, fps()) + (s.auto ? ' · panjang ' + fmtLen((s.range?.[1] ?? 0) + 1, fps()) + ' (otomatis)' : ' / ' + s.duration + 'f');
      const fp = String(fps()); fpsSel.value = [...fpsSel.options].some((o) => o.value === fp) ? fp : 'c';
      redraw();
    }
    return { refresh, show() { setTimeout(() => { fitIfNeeded(); refresh(); }, 0); } };
    function fitIfNeeded() { if (!fitIfNeeded.done && W > 200) { fitIfNeeded.done = true; fitT(); } }
  },
});
