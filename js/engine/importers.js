/**
 * KOPE STUDIO - importers.js : impor karakter & aset.
 *  - Gambar (PNG/JPG/WebP) satu atau banyak bagian tubuh
 *  - SVG : deteksi layer berdasarkan struktur <g> (tiap grup/elemen level atas -> layer terpisah)
 *  - PSD : parser sendiri (RGB 8-bit; RAW/RLE/ZIP), hierarki folder, opasitas, blend mode, visibilitas
 *  - Deteksi bagian dari satu gambar utuh: komponen terhubung pada alpha (algoritma konvensional, Web Worker)
 *  - Audio (WAV/MP3)
 */
import { parseSVG } from '../security/sanitize.js';
import { trustedWorkerURL } from '../security/tt.js';
import { App, Assets, sc, commit, touch } from '../core/app.js';
import { newLayer, newAudioClip } from '../core/model.js';
import { addLayer, uniqueName } from './layers.js';
import { makeCanvas, canvasToBlob, readAsArrayBuffer, readAsText, loadImage } from '../core/util.js';
import { findComponents } from './mesh.js';
import { trimBounds, cropCanvas } from './drawing.js';
import { AudioEngine } from './audio.js';
import { parsePSD } from './psd.js';

const baseName = (f) => f.name.replace(/\.[^.]+$/, '');

/** buat layer gambar dari canvas (disimpan sebagai aset PNG). left/top = posisi pojok kiri atas pada kanvas proyek */
export async function canvasToImageLayer(canvas, name, left, top, into = null) {
  const blob = await canvasToBlob(canvas, 'image/png'); const aid = await Assets.addBlob(blob, { name, type: 'image' });
  const scene = sc(); const l = newLayer('image', { name: uniqueName(scene, name), asset: aid, w: canvas.width, h: canvas.height });
  l.pivot = { x: canvas.width / 2, y: canvas.height / 2 }; l.anchor = { x: canvas.width / 2, y: canvas.height / 2 }; l.x = left + canvas.width / 2; l.y = top + canvas.height / 2;
  return l;
}

/** batas sisi terpanjang gambar impor (px) agar memori perangkat aman; di atasnya diperkecil (opsi `limit`) */
export const IMPORT_LIMITS = [0, 2048, 4096, 8192];
/** perkecil gambar bila sisi terpanjangnya melebihi `maxLong` (0 = tanpa batas). Mengembalikan File/Blob baru atau yang asli. */
export async function limitBlob(file, maxLong) {
  if (!maxLong) return file;
  let bmp; try { bmp = await Assets.decodeImage(file); } catch { return file; }
  const w = bmp.naturalWidth || bmp.width, h = bmp.naturalHeight || bmp.height, k = Math.min(1, maxLong / Math.max(w, h)); if (k >= 1) return file;
  const c = makeCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
  const out = await canvasToBlob(c, 'image/png'); try { out.name = file.name; } catch { /* Blob tanpa name */ } return out;
}
/** skala penempatan layer terhadap kanvas proyek. 'auto' = perilaku lama (turun hanya bila >1,5× kanvas). */
export function fitScale(fit, w, h, pw, ph) {
  const k = Math.min(pw / w, ph / h);
  if (fit === 'canvas') return Math.round(Math.min(1, k) * 1000) / 1000;      // muat ke kanvas, tidak diperbesar
  if (fit === 'cover') return Math.round(Math.max(pw / w, ph / h) * 1000) / 1000; // isi kanvas penuh
  if (fit === 'original') return 1;
  return w > pw * 1.5 || h > ph * 1.5 ? Math.round(k * 1000) / 1000 : 1;
}

/** Impor beberapa file gambar. opts: {group:boolean, align:'auto'|'center', fit:'auto'|'canvas'|'cover'|'original', limit:px} */
export async function importImages(files, { group = true, align = 'auto', fit = 'auto', limit = 0 } = {}) {
  const scene = sc(); const pw = App.project.settings.width, ph = App.project.settings.height; const layers = [];
  for (let f of files) {
    const nm = f.name || 'gambar'; f = await limitBlob(f, limit);
    const aid = await Assets.addBlob(f, { name: nm, type: 'image' }); const m = App.project.assets[aid];
    const l = newLayer('image', { name: uniqueName(scene, baseName({ name: nm })), asset: aid, w: m.w, h: m.h });
    l.pivot = { x: m.w / 2, y: m.h / 2 }; l.anchor = { x: m.w / 2, y: m.h / 2 }; layers.push(l);
  }
  const sameSize = layers.every((l) => l.w === layers[0].w && l.h === layers[0].h);
  for (const l of layers) { l.x = pw / 2; l.y = ph / 2; const k = fitScale(fit, l.w, l.h, pw, ph); if (k !== 1) l.sx = l.sy = k; }
  if (align === 'auto' && !sameSize && layers.length > 1) { let x = 0; const tw = layers.reduce((s, l) => s + l.w * l.sx, 0); x = pw / 2 - tw / 2; for (const l of layers) { l.x = x + (l.w * l.sx) / 2; x += l.w * l.sx; } }
  let into = null;
  if (group && layers.length > 1) { const g = newLayer('group', { name: uniqueName(scene, 'Karakter') }); addLayer(scene, g); into = g.id; }
  for (const l of layers) addLayer(scene, l, { into });
  commit('Impor gambar'); touch();
  return { ids: layers.map((l) => l.id), group: into };
}

/** Buat layer gambar BARU dari aset yang sudah ada di proyek (tanpa menyalin berkas). opts sama dengan importImages (kecuali limit). */
export function importAssets(assetIds, { group = true, fit = 'auto' } = {}) {
  const scene = sc(); const pw = App.project.settings.width, ph = App.project.settings.height; const layers = [];
  for (const id of assetIds) {
    const m = App.project.assets[id]; if (!m || m.type !== 'image') continue;
    const l = newLayer('image', { name: uniqueName(scene, baseName({ name: m.name || 'aset' })), asset: id, w: m.w, h: m.h });
    l.pivot = { x: m.w / 2, y: m.h / 2 }; l.anchor = { x: m.w / 2, y: m.h / 2 }; l.x = pw / 2; l.y = ph / 2; const k = fitScale(fit, m.w, m.h, pw, ph); if (k !== 1) l.sx = l.sy = k; layers.push(l);
  }
  if (!layers.length) return { ids: [], group: null };
  let into = null; if (group && layers.length > 1) { const g = newLayer('group', { name: uniqueName(scene, 'Gambar') }); addLayer(scene, g); into = g.id; }
  for (const l of layers) addLayer(scene, l, { into });
  commit('Impor aset'); touch(); return { ids: layers.map((l) => l.id), group: into };
}

// ---------- SVG ----------
const SKIP = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'namedview', 'sodipodi:namedview', 'script', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'pattern', 'filter', 'symbol', 'marker']);
function svgParts(svg) {
  let container = svg; const wrappers = [];
  for (;;) {
    const kids = [...container.children].filter((e) => !SKIP.has(e.localName) && !SKIP.has(e.tagName));
    if (kids.length === 1 && kids[0].localName === 'g') { wrappers.push(kids[0]); container = kids[0]; } else return { parts: kids, wrappers };
  }
}
export async function importSVG(file, { scale = 1, asOne = false } = {}) {
  const text = await readAsText(file); const { doc, svg, removed } = parseSVG(text);
  const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(parseFloat); let W = vb.length === 4 ? vb[2] : parseFloat(svg.getAttribute('width')) || 512, H = vb.length === 4 ? vb[3] : parseFloat(svg.getAttribute('height')) || 512;
  const { parts, wrappers } = asOne ? { parts: [], wrappers: [] } : svgParts(svg);
  const scene = sc(); const pw = App.project.settings.width, ph = App.project.settings.height; const ox = pw / 2 - W / 2, oy = ph / 2 - H / 2; const out = [];
  const render = async (content, name) => {
    const clone = svg.cloneNode(false); clone.setAttribute('width', W * scale); clone.setAttribute('height', H * scale); if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const d of [...svg.children].filter((e) => ['defs', 'style'].includes(e.localName))) clone.append(d.cloneNode(true));
    content(clone);
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }); const url = URL.createObjectURL(blob);
    try { const img = await loadImage(url); const c = makeCanvas(W * scale, H * scale); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c; } finally { URL.revokeObjectURL(url); }
  };
  const items = asOne || !parts.length ? [{ el: null, name: baseName(file) }] : parts.map((el, i) => ({ el, name: el.getAttribute('inkscape:label') || el.getAttribute('id') || `${baseName(file)} ${i + 1}` }));
  for (const it of items) {
    const c = await render((clone) => { if (!it.el) { for (const k of [...svg.children].filter((e) => !['defs', 'style'].includes(e.localName))) clone.append(k.cloneNode(true)); return; } let host = clone; for (const w of wrappers) { const wc = w.cloneNode(false); host.append(wc); host = wc; } host.append(it.el.cloneNode(true)); }, it.name);
    const b = trimBounds(c, 2); if (!b) continue; const cr = cropCanvas(c, b);
    const l = await canvasToImageLayer(cr.canvas, it.name, ox + cr.x / scale, oy + cr.y / scale);
    if (scale !== 1) { l.sx = l.sy = 1 / scale; l.x = ox + (cr.x + cr.canvas.width / 2) / scale; l.y = oy + (cr.y + cr.canvas.height / 2) / scale; }
    out.push(l);
  }
  if (!out.length) throw new Error('Tidak ada elemen yang dapat dirender dari SVG');
  let into = null; if (out.length > 1) { const g = newLayer('group', { name: uniqueName(scene, baseName(file)) }); addLayer(scene, g); into = g.id; }
  for (const l of out) addLayer(scene, l, { into }); commit('Impor SVG'); touch();
  return { ids: out.map((l) => l.id), group: into, detected: out.length, sanitized: removed };
}

// ---------- PSD ----------
// parsePSD ada di psd.js (bebas DOM); diekspor ulang di sini agar API lama tetap sama
export { parsePSD };
export async function importPSD(file, { fitProject = true } = {}) {
  const psd = await parsePSD(await readAsArrayBuffer(file)); const scene = sc();
  if (fitProject && !Object.keys(scene.layers).length) { App.project.settings.width = psd.width; App.project.settings.height = psd.height; scene.camera.x = psd.width / 2; scene.camera.y = psd.height / 2; }
  const pw = App.project.settings.width, ph = App.project.settings.height, ox = pw / 2 - psd.width / 2, oy = ph / 2 - psd.height / 2;
  // bangun pohon: urutan file bawah->atas; stack grup
  const rootKids = []; const stack = [{ kids: rootKids }];
  for (const it of psd.items) {
    if (it.type === 'close') stack.push({ kids: [] });
    else if (it.type === 'open') { const top = stack.length > 1 ? stack.pop() : { kids: [] }; const g = newLayer('group', { name: uniqueName(scene, it.name || 'Grup') }); g.visible = it.visible; g.opacity = it.opacity; g.blend = it.blend; g.open = it.groupOpen; scene.layers[g.id] = g; g.children = top.kids; stack[stack.length - 1].kids.push(g.id); }
    else {
      const c = makeCanvas(it.w, it.h); c.getContext('2d').putImageData(new ImageData(it.rgba, it.w, it.h), 0, 0);
      const l = await canvasToImageLayer(c, it.name || 'Layer', ox + it.x, oy + it.y); l.visible = it.visible; l.opacity = it.opacity; l.blend = it.blend; l.clip = it.clip; scene.layers[l.id] = l; stack[stack.length - 1].kids.push(l.id);
    }
  }
  while (stack.length > 1) { const t = stack.pop(); stack[stack.length - 1].kids.push(...t.kids); }
  let n = 0; for (const id of rootKids) { scene.root.push(id); n++; }
  const g = newLayer('group', { name: uniqueName(scene, baseName(file)) }); scene.layers[g.id] = g; g.children = scene.root.splice(scene.root.length - n, n); scene.root.push(g.id);
  commit('Impor PSD'); touch();
  return { ids: g.children, group: g.id, count: Object.keys(scene.layers).length };
}

// ---------- deteksi bagian (komponen terhubung) di Web Worker ----------
function workerSource() { return `const findComponents=(${findComponents.toString()});onmessage=(e)=>{const {data,w,h,thr,minArea,grow}=e.data;const r=findComponents(data,w,h,thr,minArea,grow);postMessage(r,[r.labels.buffer]);};`; }
export function runComponents(imageData, { thr = 20, minArea = 80, grow = 0 } = {}) {
  const { width: w, height: h } = imageData; const data = new Uint8ClampedArray(imageData.data);
  return new Promise((res) => {
    let done = false; const fallback = () => { if (done) return; done = true; res(findComponents(data, w, h, thr, minArea, grow)); };
    try {
      const url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' })); const wk = new Worker(trustedWorkerURL(url));
      wk.onmessage = (e) => { if (done) return; done = true; res(e.data); wk.terminate(); URL.revokeObjectURL(url); }; wk.onerror = () => { wk.terminate(); fallback(); };
      wk.postMessage({ data, w, h, thr, minArea, grow }, [data.buffer]);
    } catch { fallback(); }
  });
}
/** pisahkan komponen terhubung dari layer bitmap menjadi layer baru. comps dipilih pengguna */
export async function splitComponents(layer, drawable, analysis, pickIds, { removeFromSource = false } = {}) {
  const w = drawable.width, h = drawable.height; const src = makeCanvas(w, h), sg = src.getContext('2d', { willReadFrequently: true }); sg.drawImage(drawable, 0, 0); const sd = sg.getImageData(0, 0, w, h);
  const created = [];
  for (const comp of analysis.comps.filter((c) => pickIds.includes(c.id))) {
    const c = makeCanvas(comp.w, comp.h), cg = c.getContext('2d'), out = cg.createImageData(comp.w, comp.h);
    for (let y = 0; y < comp.h; y++) for (let x = 0; x < comp.w; x++) { const si = (comp.y + y) * w + comp.x + x; if (analysis.labels[si] === comp.id) { const o = (y * comp.w + x) * 4, q = si * 4; out.data[o] = sd.data[q]; out.data[o + 1] = sd.data[q + 1]; out.data[o + 2] = sd.data[q + 2]; out.data[o + 3] = sd.data[q + 3]; if (removeFromSource) sd.data[q + 3] = 0; } }
    cg.putImageData(out, 0, 0);
    const nl = await canvasToImageLayer(c, `${layer.name} bagian`, 0, 0);
    // posisikan sesuai layer asal (anggap tanpa rotasi pada layer asal: gunakan matriks lokal)
    nl.pivot = { x: comp.w / 2, y: comp.h / 2 }; nl.anchor = { ...nl.pivot };
    const cx = comp.x + comp.w / 2 - (layer.pivot.x || 0), cy = comp.y + comp.h / 2 - (layer.pivot.y || 0);
    const r = (layer.rot * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
    nl.x = layer.x + (cx * layer.sx * co - cy * layer.sy * si); nl.y = layer.y + (cx * layer.sx * si + cy * layer.sy * co); nl.rot = layer.rot; nl.sx = layer.sx; nl.sy = layer.sy; created.push(nl);
  }
  return { created, srcData: removeFromSource ? sd : null };
}

// ---------- audio ----------
export async function importAudio(file) {
  const aid = await Assets.addBlob(file, { name: file.name, type: 'audio' }); const buf = await AudioEngine.decode(aid);
  const scene = sc(); const clip = newAudioClip(aid, file.name.replace(/\.[^.]+$/, ''), buf.duration); clip.start = App.frame; scene.audio.push(clip);
  commit('Impor audio'); touch(); return clip;
}
