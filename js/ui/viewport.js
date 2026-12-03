/**
 * KOPE STUDIO - viewport.js : kanvas utama (render, pan/zoom/pinch, grid, safe area, onion skin, overlay) + dispatcher tool.
 */
import { h, M, clamp, rafThrottle, rgbToHex } from '../core/util.js';
import { App, sc, layerDrawable, setFrame, setTool } from '../core/app.js';
import { bus } from '../core/bus.js';
import { renderScene } from '../engine/render.js';
import { evaluateScene, allKeyFrames } from '../engine/anim.js';
import { hitTest, layerBounds, worldQuad, worldBBox } from '../engine/layers.js';
import { isContainer } from '../core/model.js';
import { icon } from './icons.js';
import { getAnim, fitView, viewBase } from './edit.js';
import { toast, iconBtn } from './widgets.js';

export const Tools = {};
export const registerTool = (t) => { Tools[t.id] = t; };
export const Live = { xf: null, anim: {}, camera: null, F: null, useCam: false, W: 0, H: 0, dpr: 1, cssW: 0, cssH: 0 };
let view, ov, ctx, g, hud, root, need = true, ghost = null;
const pointers = new Map(); let gesture = null, panDrag = null, active = null, spaceDown = false, tipShown = false;
export const requestRender = () => { need = true; };
/** warna piksel hasil render di titik layar (css px) */
export function sampleColor(sx, sy) { try { const d = ctx.getImageData(Math.round(sx * Live.dpr), Math.round(sy * Live.dpr), 1, 1).data; return rgbToHex(d[0], d[1], d[2]); } catch { return '#000000'; } }
export const drawableOf = (l) => layerDrawable(l, Live.anim?.[l.id + '.variant']);
export const pickLayer = (wx, wy) => { if (!Live.xf) return null; return hitTest(sc(), Live.xf, drawableOf, wx, wy); };
export const setSpace = (v) => { spaceDown = v; ov && (ov.style.cursor = v ? 'grab' : cursorOf()); };

/** pemetaan koordinat */
export const worldToScreen = (x, y) => [x * App.view.zoom + App.view.panX, y * App.view.zoom + App.view.panY];
export const screenToWorld = (sx, sy) => [(sx - App.view.panX) / App.view.zoom, (sy - App.view.panY) / App.view.zoom];
export function gridStep() { const z = App.view.zoom; for (const s of [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]) if (s * z >= 14) return s; return 5000; }
export const snapV = (v) => (App.view.snap ? Math.round(v / gridStep()) * gridStep() : v);

export function initViewport(center) {
  root = center;
  view = h('canvas', { id: 'view' }); ov = h('canvas', { id: 'overlay', tabindex: 0 });
  ctx = view.getContext('2d', { alpha: false }); g = ov.getContext('2d');
  hud = h('div', { class: 'vp-hud' },
    iconBtn('minus', 'Perkecil', () => zoomBy(1 / 1.25)), h('button', { class: 'btn sm zoomlbl', tip: 'Zoom 100%', onclick: () => zoomTo(1) }, '100%'), iconBtn('plus', 'Perbesar', () => zoomBy(1.25)),
    iconBtn('fullscreen', 'Pas ke layar (Home)', () => fit()),
    h('span', { class: 'hud-sep' }),
    toggleBtn('camera', 'Tampilan kamera (hasil akhir)', 'cameraView'), toggleBtn('grid', 'Grid', 'grid'), toggleBtn('safe', 'Safe area', 'safe'), toggleBtn('onion', 'Onion skin', 'onion'), toggleBtn('bone', 'Tampilkan bone', 'bones'), toggleBtn('mesh', 'Tampilkan mesh', 'mesh'));
  center.append(view, ov, hud);
  const ro = new ResizeObserver(() => resize()); ro.observe(center);
  for (const e of ['view', 'frame', 'change', 'selection', 'tool', 'scene', 'project:replaced', 'project:restored', 'resize']) bus.on(e, () => { need = true; if (e === 'project:replaced' || e === 'scene') setTimeout(fit, 30); });
  ov.addEventListener('pointerdown', onDown); ov.addEventListener('pointermove', onMove); ov.addEventListener('pointerup', onUp); ov.addEventListener('pointercancel', onUp);
  ov.addEventListener('wheel', (e) => { e.preventDefault(); const r = ov.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))); }, { passive: false });
  ov.addEventListener('contextmenu', (e) => { e.preventDefault(); const r = ov.getBoundingClientRect(); const ev = mk(e, e.clientX - r.left, e.clientY - r.top); Tools[App.tool]?.context?.(ev, e) ?? bus.emit('viewport:menu', { x: e.clientX, y: e.clientY, ev }); });
  ov.addEventListener('dblclick', (e) => { const r = ov.getBoundingClientRect(); Tools[App.tool]?.dbl?.(mk(e, e.clientX - r.left, e.clientY - r.top)); });
  bus.on('tool', onToolChange); resize(); loop();
  setTimeout(fit, 50);
}
function toggleBtn(ic, tip, key) {
  const b = h('button', { class: 'ibtn sm', tip, onclick: () => { App.view[key] = !App.view[key]; if (key === 'cameraView' && App.view[key]) toast('Mode kamera: hanya pratinjau (tool edit nonaktif)'); bus.emit('view'); sync(); } }, icon(ic, 15));
  const sync = () => b.classList.toggle('on', !!App.view[key]); bus.on('view', sync); sync(); return b;
}
function cursorOf() { return spaceDown || App.tool === 'hand' ? 'grab' : Tools[App.tool]?.cursor || 'crosshair'; }
let lastTool = null;
function onToolChange() { const t = Tools[App.tool]; if (lastTool && lastTool !== App.tool) Tools[lastTool]?.onLeave?.(); lastTool = App.tool; ov.style.cursor = cursorOf(); active = null; need = true; t?.onEnter?.(); }
function resize() {
  const r = root.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
  Live.cssW = Math.max(1, Math.round(r.width)); Live.cssH = Math.max(1, Math.round(r.height)); Live.dpr = dpr;
  for (const c of [view, ov]) { c.width = Math.round(Live.cssW * dpr); c.height = Math.round(Live.cssH * dpr); c.style.width = Live.cssW + 'px'; c.style.height = Live.cssH + 'px'; }
  Live.W = view.width; Live.H = view.height; need = true;
}
export const fit = () => { fitView(Live.cssW, Live.cssH); need = true; };
export function zoomAt(sx, sy, k) {
  const v = App.view, nz = clamp(v.zoom * k, 0.02, 64); k = nz / v.zoom; v.panX = sx - (sx - v.panX) * k; v.panY = sy - (sy - v.panY) * k; v.zoom = nz; need = true; bus.emit('view');
}
export const zoomBy = (k) => zoomAt(Live.cssW / 2, Live.cssH / 2, k);
export const zoomTo = (z) => zoomAt(Live.cssW / 2, Live.cssH / 2, z / App.view.zoom);

// ---------- input ----------
function mk(e, sx, sy) {
  const [x, y] = screenToWorld(sx, sy);
  return { sx, sy, x, y, pressure: e.pressure || 0.5, type: e.pointerType || 'mouse', shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, buttons: e.buttons, id: e.pointerId, scale: App.view.zoom, scene: sc(), xf: Live.xf, anim: Live.anim, raw: e };
}
function pos(e) { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function onDown(e) {
  ov.focus({ preventScroll: true }); ov.setPointerCapture(e.pointerId); const [sx, sy] = pos(e); pointers.set(e.pointerId, { sx, sy });
  if (pointers.size >= 2) { cancelActive(); const [a, b] = [...pointers.values()]; gesture = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2 }; return; }
  if (e.button === 1 || spaceDown || App.tool === 'hand') { panDrag = { sx, sy, px: App.view.panX, py: App.view.panY }; ov.style.cursor = 'grabbing'; return; }
  if (e.button === 2) return;
  const t = Tools[App.tool]; if (!t) return;
  if (Live.useCam && !t.cameraOk) { if (!tipShown) { toast('Matikan "Tampilan kamera" untuk mengedit'); tipShown = true; } return; }
  const ev = mk(e, sx, sy); active = { tool: t, id: e.pointerId }; try { t.down?.(ev); } catch (err) { console.error(err); active = null; }
  need = true;
}
function onMove(e) {
  const [sx, sy] = pos(e); const p = pointers.get(e.pointerId); if (p) { p.sx = sx; p.sy = sy; }
  if (gesture && pointers.size >= 2) {
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.sx - b.sx, a.sy - b.sy), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2;
    App.view.panX += cx - gesture.cx; App.view.panY += cy - gesture.cy; if (gesture.d > 0 && d > 0) zoomAt(cx, cy, d / gesture.d); gesture.d = d; gesture.cx = cx; gesture.cy = cy; need = true; bus.emit('view'); return;
  }
  if (panDrag) { App.view.panX = panDrag.px + sx - panDrag.sx; App.view.panY = panDrag.py + sy - panDrag.sy; need = true; bus.emit('view'); return; }
  const ev = mk(e, sx, sy); Live.cursor = ev;
  if (active && active.id === e.pointerId) {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; try { if (evs.length > 1 && active.tool.coalesce) for (const c of evs) { const [cx, cy] = pos(c); active.tool.move?.(mk(c, cx, cy)); } else active.tool.move?.(ev); } catch (err) { console.error(err); }
  } else if (!e.buttons) { Tools[App.tool]?.hover?.(ev); }
  need = true;
}
function onUp(e) {
  pointers.delete(e.pointerId); if (pointers.size < 2) gesture = null;
  if (panDrag && !pointers.size) { panDrag = null; ov.style.cursor = cursorOf(); }
  if (active && active.id === e.pointerId) { const [sx, sy] = pos(e); try { active.tool.up?.(mk(e, sx, sy)); } catch (err) { console.error(err); } active = null; }
  need = true;
}
function cancelActive() { if (active) { try { active.tool.cancel?.(); } catch { /* abaikan */ } active = null; } }
export const cancelTool = cancelActive;

// ---------- render ----------
function loop() {
  requestAnimationFrame(loop); if (!need && !App.playing) return; need = false;
  try { draw(); } catch (e) { console.error('render', e); }
  hud.querySelector('.zoomlbl').textContent = Math.round(App.view.zoom * 100) + '%';
}
const tmp = document.createElement('canvas');
function frameOpts(base, anim) { const p = App.project.settings; return { base, cameraView: App.view.cameraView, anim, pw: p.width, ph: p.height, fps: p.fps }; }
function draw() {
  const scene = sc(), dpr = Live.dpr, W = Live.W, H = Live.H, v = App.view, p = App.project.settings;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#10131a'; ctx.fillRect(0, 0, W, H);
  const base = [v.zoom * dpr, 0, 0, v.zoom * dpr, v.panX * dpr, v.panY * dpr];
  const anim = getAnim(); const transparentBg = scene.background.mode === 'transparent';
  // kotak catur untuk latar transparan
  if (transparentBg || v.checker) checker(ctx, base, p.width, p.height);
  const opts = { ...frameOpts(base, anim), transparent: transparentBg, clipFrame: v.cameraView };
  const res = renderScene({ ctx, w: W, h: H }, scene, App.frame, opts);
  if (v.onion) drawOnion(scene, base, opts); // hantu frame lain digambar DI ATAS render (latar scene opak menutupi bila digambar sebelumnya)
  Live.xf = res.xf; Live.anim = res.anim; Live.camera = res.camera; Live.F = res.F; Live.useCam = v.cameraView && res.camera.enabled;
  if (!v.cameraView) dimOutside(ctx, base, p.width, p.height);
  // overlay
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Live.cssW, Live.cssH);
  frameBorder(g, p); if (v.grid) drawGrid(g); if (v.safe) drawSafe(g, p);
  if (!Live.useCam) { const t = Tools[App.tool]; drawSelection(g); t?.overlay?.(g, Live); bus.emit('overlay', g); }
  else { g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '12px sans-serif'; g.fillText('Tampilan kamera — hasil akhir', 10, Live.cssH - 12); }
}
function checker(c, base, w, h) {
  c.save(); c.setTransform(...base); c.beginPath(); c.rect(0, 0, w, h); c.clip(); const s = Math.max(8, 16 / App.view.zoom);
  c.fillStyle = '#c9ccd3'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8eaee'; for (let y = 0; y * s < h; y++) for (let x = (y & 1); x * s < w; x += 2) c.fillRect(x * s, y * s, s, s); c.restore();
}
function dimOutside(c, base, w, h) {
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = 'rgba(8,10,14,.55)'; c.beginPath(); c.rect(0, 0, c.canvas.width, c.canvas.height);
  const p = [M.pt(base, 0, 0), M.pt(base, w, 0), M.pt(base, w, h), M.pt(base, 0, h)]; c.moveTo(...p[0]); c.lineTo(...p[3]); c.lineTo(...p[2]); c.lineTo(...p[1]); c.closePath(); c.fill('evenodd'); c.restore();
}
function frameBorder(c, p) { const [x0, y0] = worldToScreen(0, 0), [x1, y1] = worldToScreen(p.width, p.height); c.strokeStyle = 'rgba(122,162,255,.65)'; c.lineWidth = 1; c.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0); }
function drawGrid(c) {
  const s = gridStep(), z = App.view.zoom; const [wx0, wy0] = screenToWorld(0, 0), [wx1, wy1] = screenToWorld(Live.cssW, Live.cssH);
  c.lineWidth = 1; for (let x = Math.floor(wx0 / s) * s; x <= wx1; x += s) { const sx = Math.round(x * z + App.view.panX) + 0.5; c.strokeStyle = x % (s * 5) === 0 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.09)'; c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx, Live.cssH); c.stroke(); }
  for (let y = Math.floor(wy0 / s) * s; y <= wy1; y += s) { const sy = Math.round(y * z + App.view.panY) + 0.5; c.strokeStyle = y % (s * 5) === 0 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.09)'; c.beginPath(); c.moveTo(0, sy); c.lineTo(Live.cssW, sy); c.stroke(); }
}
function drawSafe(c, p) {
  c.save(); c.setLineDash([5, 4]); c.lineWidth = 1;
  for (const [k, col] of [[0.9, 'rgba(255,214,102,.8)'], [0.8, 'rgba(255,120,120,.8)']]) { const [x0, y0] = worldToScreen(p.width * (1 - k) / 2, p.height * (1 - k) / 2), [x1, y1] = worldToScreen(p.width * (1 + k) / 2, p.height * (1 + k) / 2); c.strokeStyle = col; c.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0); }
  const [cx, cy] = worldToScreen(p.width / 2, p.height / 2); c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(cx - 8, cy); c.lineTo(cx + 8, cy); c.moveTo(cx, cy - 8); c.lineTo(cx, cy + 8); c.stroke(); c.restore();
}
/** onion skin: frame sebelum (merah) & sesudah (hijau) */
function drawOnion(scene, base, opts) {
  const v = App.view; let frames = [];
  if (v.onionKeys) { const ks = allKeyFrames(scene.actions.find((a) => a.id === scene.activeAction) || scene.actions[0]); const prev = ks.filter((k) => k < App.frame).slice(-v.onionBefore).reverse(), next = ks.filter((k) => k > App.frame).slice(0, v.onionAfter); frames = [...prev.map((f, i) => [f, -1, i]), ...next.map((f, i) => [f, 1, i])]; }
  else { for (let i = 1; i <= v.onionBefore; i++) if (App.frame - i >= 0) frames.push([App.frame - i, -1, i - 1]); for (let i = 1; i <= v.onionAfter; i++) if (App.frame + i < scene.duration) frames.push([App.frame + i, 1, i - 1]); }
  if (!frames.length) return;
  if (tmp.width !== Live.W || tmp.height !== Live.H) { tmp.width = Live.W; tmp.height = Live.H; } const t = tmp.getContext('2d');
  for (const [f, dir, i] of frames) {
    t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, tmp.width, tmp.height);
    renderScene({ ctx: t, w: tmp.width, h: tmp.height }, scene, f, { ...opts, anim: App.rigMode === 'setup' ? {} : evaluateScene(scene, f), transparent: true, cameraView: false, clipFrame: false });
    t.globalCompositeOperation = 'source-atop'; t.fillStyle = dir < 0 ? 'rgba(255,70,70,.55)' : 'rgba(60,220,110,.55)'; t.fillRect(0, 0, tmp.width, tmp.height);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.5 * Math.pow(0.65, i); ctx.drawImage(tmp, 0, 0); ctx.restore();
  }
}
/** kotak seleksi layer terpilih */
function drawSelection(c) {
  const xf = Live.xf, scene = sc(); if (!xf) return;
  for (const id of App.sel.layers) {
    const l = scene.layers[id]; if (!l || !xf.world) continue; const b = selBounds(l); if (!b) continue;
    c.strokeStyle = 'rgba(90,170,255,.9)'; c.lineWidth = 1; c.beginPath(); b.forEach((q, i) => { const [sx, sy] = worldToScreen(q[0], q[1]); i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); }); c.closePath(); c.stroke();
  }
}
export function selBounds(l) {
  const xf = Live.xf, scene = sc();
  if (isContainer(l)) { const b = worldBBox(scene, xf, l.id); return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]; }
  const lb = layerBounds(l); if (!lb) return null;
  if (l.mesh?.v) { const b = worldBBox(scene, xf, l.id); return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]; }
  return worldQuad(xf.world(l.id), lb);
}
export { setFrame, setTool };
