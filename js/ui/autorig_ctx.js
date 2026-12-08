/**
 * KOPE STUDIO - autorig_ctx.js : kontroler bersama Auto Rigging (satu sesi aktif, mesin AI, penyimpanan model, cek perangkat, progres/batal, galat).
 * Panel & stage hanya memanggil AR.* ; seluruh logika berat ada di engine/autorig/* (teruji di Node) dan dijalankan bertahap agar UI tidak membeku.
 */
import { bus } from '../core/bus.js';
import { makeCanvas } from '../core/util.js';
import { detectCapabilities, recommendMode, describeCaps } from '../engine/autorig/capability.js';
import { ModelStore } from '../engine/autorig/modelstore.js';
import { AIEngine, NeedModelError, AIUnavailableError } from '../engine/autorig/ai.js';
import { AutoRigSession, CancelError, NeedBackgroundError, StageError, STAGES, STAGE_LABEL } from '../engine/autorig/session.js';
import { parsePSD } from '../engine/psd.js';
import { toast, dialog } from './widgets.js';
import { h } from '../core/util.js';
import { STYLES, sessionOptsFor } from '../engine/autorig/styles.js';
import { showPanel } from './dock.js';

const PREF_KEY = 'kope.autorig.prefs.v1';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch { return {}; } };

export const AR = {
  caps: null, rec: null, session: null, engine: null, store: null, ready: null,
  prefs: Object.assign({ mode: 'auto', facing: 'auto', hair: 0, ik: true, face: true, density: null, aiFill: false, saveDataOk: false, style: null, styleRender: true, styleLook: false }, loadPrefs()),
  /** pekerjaan yang sedang berjalan: {label, frac, text, t0} atau null */
  busy: null, progress: { stage: null, frac: 0, text: '' }, log: [],
  /** tampilan & alat di stage */
  show: { image: true, parts: true, bones: true, mesh: false, weights: false, landmarks: true, names: false },
  tool: 'view', // view | landmark | paint | sam | bone | weight | ik
  active: { part: null, bone: null, layer: null, entry: null },
  brush: { r: 22, strength: 0.4, mode: 'add' },
  stageName: 'autorig',
  testBackend: null, // untuk pengujian: backend AI tiruan
  samPoints: [],
  note(m) { this.log.push(`${new Date().toLocaleTimeString('id-ID')} ${m}`); if (this.log.length > 80) this.log.shift(); bus.emit('ar:log'); },
  savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(this.prefs)); } catch { /* penuh */ } },
};
window.__kope = window.__kope || {}; window.__kope.AR = AR;

const emit = () => bus.emit('ar:change');

/** inisialisasi sekali: cek perangkat, penyimpanan model, mesin AI, sesi */
export function initAR() {
  if (AR.ready) return AR.ready;
  AR.ready = (async () => {
    AR.store = new ModelStore(); AR.store.onChange(() => bus.emit('ar:models'));
    AR.caps = await detectCapabilities(); applyMode(false);
    AR.session = new AutoRigSession({ rec: AR.rec, engine: AR.engine, onProgress: (p) => { AR.progress = p; if (AR.busy) { AR.busy.frac = p.frac; AR.busy.text = p.text; AR.busy.stage = p.stage; } bus.emit('ar:progress'); } });
    AR.note('Perangkat: ' + describeCaps(AR.caps).join(' • ') + ` → mode ${AR.rec.mode}`); emit(); return AR;
  })();
  return AR.ready;
}

/** hitung ulang mode (auto/ringan/geometri) dan bangun mesin AI baru bila perlu */
export function applyMode(notify = true) {
  const ov = AR.prefs.mode; AR.rec = recommendMode(AR.caps, ov === 'full' ? 'full' : ov);
  if (AR.engine) { try { AR.engine.dispose(); } catch { /* abaikan */ } }
  AR.engine = new AIEngine({ store: AR.store, caps: AR.caps, rec: AR.rec, backend: AR.testBackend || undefined });
  if (AR.session) { AR.session.rec = AR.rec; AR.session.engine = AR.engine; }
  if (notify) { AR.note(`Mode kerja: ${AR.rec.mode} (${AR.rec.reasons[0] || 'cukup kuat'})`); emit(); }
}
export function setMode(mode) { AR.prefs.mode = mode; AR.savePrefs(); applyMode(true); }

// ---------- jalankan pekerjaan dengan progres, batal, dan penanganan galat ----------
export async function run(label, fn) {
  await initAR();
  if (AR.busy) { toast('Masih memproses: ' + AR.busy.label, 'err'); return undefined; }
  { const S = AR.session; if (S?.mode && AR.prefs.style && STYLES[AR.prefs.style] && S.opts.style !== AR.prefs.style) S.applyStyle(AR.prefs.style, { invalidate: false }); } // sesi baru mewarisi gaya terpilih (tanpa membuang hasil tahap yang ada)
  AR.busy = { label, frac: 0, text: '', t0: performance.now() }; bus.emit('ar:progress');
  try { const r = await fn(AR.session); AR.note(`${label}: selesai (${Math.round(performance.now() - AR.busy.t0)} ms)`); return r === undefined ? true : r; }
  catch (e) { return handleError(e, label); }
  finally { AR.busy = null; AR.progress = { stage: null, frac: 0, text: '' }; bus.emit('ar:progress'); emit(); }
}
export function cancel() { if (AR.busy) { AR.session?.cancel(); AR.note('Pembatalan diminta'); } }

function handleError(e, label) {
  if (e instanceof CancelError) { toast('Dibatalkan'); AR.note(label + ': dibatalkan'); return undefined; }
  AR.note(`${label}: GALAT — ${e.message}`);
  if (e instanceof NeedModelError) { toast(e.message, 'err', 6000); setTimeout(() => showPanel('ar_models'), 50); return undefined; }
  if (e instanceof AIUnavailableError) { toast(e.message + ' Pakai jalur geometri (tanpa AI).', 'err', 6000); return undefined; }
  if (e instanceof NeedBackgroundError) { backgroundDialog(e); return undefined; }
  console.error(e); toast((e instanceof StageError ? '' : label + ': ') + (e.message || String(e)), 'err', 6000); return undefined;
}

// ---------- impor ----------
const decodeToImg = async (blob, maxDim) => {
  let bmp; try { bmp = await createImageBitmap(blob); } catch { throw new Error('Berkas gambar tidak dapat didekode (rusak atau format tidak didukung).'); }
  let { width: w, height: hh } = bmp; const mx = Math.max(w, hh); let tw = w, th = hh;
  if (mx > maxDim * 1.5) { const k = (maxDim * 1.5) / mx; tw = Math.max(1, Math.round(w * k)); th = Math.max(1, Math.round(hh * k)); } // hemat RAM pada gambar sangat besar
  const c = makeCanvas(tw, th); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, tw, th); bmp.close?.();
  const d = g.getImageData(0, 0, tw, th); return { w: tw, h: th, data: d.data, origW: w, origH: hh };
};

/** impor PNG/JPG/WebP atau PSD (dikenali dari ekstensi) ke sesi baru */
export async function importCharacter(file) {
  await initAR(); if (!file) return false; const name = file.name.replace(/\.[^.]+$/, ''); const isPSD = /\.psd$/i.test(file.name);
  const r = await run('Impor karakter', async (S) => {
    AR.samPoints = []; AR.active = { part: null, bone: null, layer: null, entry: null }; AR.engine.clearEmbedding?.();
    if (isPSD) { const psd = await parsePSD(await file.arrayBuffer()); const info = await S.loadPSD(psd, name); AR.note(`PSD: ${info.layers} layer, ${info.warnings.length} peringatan`); return { mode: 'psd', ...info }; }
    const img = await decodeToImg(file, AR.rec.maxDim); const info = S.loadPNG(img, name); if (img.origW !== img.w) S.warnings.push(`Gambar ${img.origW}×${img.origH} dikecilkan saat dibaca agar hemat memori.`);
    return { mode: 'png', ...info };
  });
  if (r) { AR.show.image = true; bus.emit('ar:loaded'); if (r.mode === 'png' && r.needsBackgroundRemoval) toast(r.uniform ? 'Gambar berlatar seragam: latar akan dihapus otomatis (tanpa AI) saat Analisis.' : 'Gambar berlatar rumit: hapus latar dulu (AI lokal atau PNG transparan).', 'info', 5000); }
  return r;
}

// ---------- latar ----------
function backgroundDialog(err) {
  const S = AR.session; const aiOk = AR.engine?.available().ok;
  const body = h('div', {}, h('p', { class: 'msg' }, err.message), h('p', { class: 'hint' }, aiOk ? 'Penghapus latar AI berjalan 100% di perangkat ini (tidak ada gambar yang dikirim ke server). Butuh model U²-Net-P (±5 MB) yang diunduh sekali.' : 'AI tidak tersedia di mode/perangkat ini. Pakai PNG transparan, atau paksa metode warna (hasil kasar pada latar rumit).'));
  const d = dialog({ title: 'Latar perlu dihapus', body, width: 440, buttons: [
    { label: 'Tutup' },
    { label: 'Paksa metode warna', onClick: async () => { await run('Hapus latar (warna)', (s) => s.removeBackground('color', { force: true })); bus.emit('ar:loaded'); } },
    ...(aiOk ? [{ label: 'Hapus latar AI', primary: true, onClick: async () => { await removeBackgroundAI(); } }] : []),
  ] }); return d;
}
export async function removeBackgroundAI() {
  const r = await run('Hapus latar (AI lokal)', (s) => s.removeBackground('ai')); if (r) { bus.emit('ar:loaded'); toast('Latar dihapus. Lanjut: Analisis.'); } return r;
}
export async function removeBackgroundColor() { const r = await run('Hapus latar (warna)', (s) => s.removeBackground('color')); if (r) { bus.emit('ar:loaded'); toast('Latar dihapus (metode warna).'); } return r; }

// ---------- tahap ----------
export const stage = {
  analyze: (o) => run('Analisis karakter', (s) => s.analyze({ facing: AR.prefs.facing, ...o })).then((r) => { if (r) bus.emit('ar:analyzed'); return r; }),
  separate: (o) => run('Pisah layer', (s) => s.separate({ aiFill: AR.prefs.aiFill, ...o })),
  bones: (o) => run('Buat bone', (s) => s.generateBones({ hair: AR.prefs.hair, facing: AR.prefs.facing, ik: AR.prefs.ik, face: AR.prefs.face, ...o })),
  mesh: (o) => run('Buat mesh', (s) => s.generateMesh({ ...(AR.prefs.density ? { density: AR.prefs.density } : {}), ...o })),
  weights: (o) => run('Bobot otomatis', (s) => s.autoWeight(o)),
  rig: (o) => run('Buat rig (semua tahap)', async (s) => { if (!s.done.analyze) await s.analyze({ facing: AR.prefs.facing }); return s.generateRig({ hair: AR.prefs.hair, facing: AR.prefs.facing, ik: AR.prefs.ik, face: AR.prefs.face, aiFill: AR.prefs.aiFill, ...(AR.prefs.density ? { density: AR.prefs.density } : {}), ...o }); }),
  test: () => run('Tes rig', (s) => s.testRig()),
};
/** pilih gaya seni (null = bawaan): menyetel opsi rig di panel (rambut/IK/wajah/kerapatan) dan sesi yang berjalan */
export function setStyle(id) {
  const P = AR.prefs, S = AR.session, st = id ? STYLES[id] : null; if (id && !st) return null;
  if (!st) { P.style = null; P.hair = 0; P.ik = true; P.face = true; P.density = null; }
  else { const so = sessionOptsFor(id); Object.assign(P, { style: id, hair: so.hair, ik: so.ik, face: so.face, density: so.density }); }
  AR.savePrefs(); if (S?.mode) S.applyStyle(st ? id : null); AR.note(st ? `Gaya seni: ${st.label}` : 'Gaya seni: bawaan'); emit(); return st;
}
/** saran gaya dari gambar (heuristik, bukan model terlatih); tidak mengubah apa pun sampai pengguna memilih */
export const detectStyleNow = () => run('Deteksi gaya', (s) => s.detectStyle());
export function resetRig() {
  const S = AR.session; if (!S || !S.mode) return false; S._invalidate('bones'); S.warnings = S.warnings.filter((w) => !w.startsWith('Rig:')); AR.active.bone = null; AR.pose = { vals: {} }; AR.note('Rig di-reset (bone, mesh, bobot dibuang; layer terpisah dan landmark dipertahankan).'); emit(); return true;
}
export function resetAll() { const S = AR.session; if (!S) return; S.resetAll(); AR.samPoints = []; AR.active = { part: null, bone: null, layer: null, entry: null }; AR.pose = { vals: {} }; AR.engine?.clearEmbedding?.(); bus.emit('ar:loaded'); emit(); }

export { STAGES, STAGE_LABEL, describeCaps };
export const stageState = () => { const S = AR.session; return S ? S.done : {}; };
export const hasSession = () => !!(AR.session && AR.session.mode);

// ---------- ambil karakter dari layer proyek ----------
import { App, sc, selLayers, layerDrawable } from '../core/app.js';
import { applyPlan } from '../engine/autorig/apply.js';
import { confirmBox } from './widgets.js';

/** pakai layer gambar terpilih di proyek sebagai sumber PNG (tanpa berkas) */
export async function importFromLayer() {
  await initAR(); const l = selLayers()[0]; if (!l || l.kind !== 'image') { toast('Pilih satu layer gambar di proyek dulu.', 'err'); return false; }
  const d = layerDrawable(l); if (!d) { toast('Layer tidak punya gambar.', 'err'); return false; }
  const r = await run('Impor dari layer', async (S) => { const c = makeCanvas(d.width, d.height); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(d, 0, 0); const id = g.getImageData(0, 0, c.width, c.height); AR.samPoints = []; const info = S.loadPNG({ w: c.width, h: c.height, data: id.data }, l.name); return { mode: 'png', ...info }; });
  if (r) bus.emit('ar:loaded'); return r;
}

/** terapkan rig ke proyek: tes dulu bila belum, minta konfirmasi bila ada kegagalan, lalu satu langkah undo */
export async function applyRig(o = {}) {
  await initAR(); const S = AR.session; if (!S?.done.weights) { toast('Selesaikan sampai "Auto Weight" dulu (atau tekan Generate Rig).', 'err'); return null; }
  if (!S.report) await stage.test();
  if (S.report && !S.report.pass) { const ok = await confirmBox(`Tes rig GAGAL pada ${S.report.fails} pemeriksaan (lihat panel Tes Rig). Tetap terapkan ke proyek?`, 'Tes rig gagal', 'Tetap terapkan'); if (!ok) return null; }
  const r = await run('Terapkan rig ke proyek', async (s) => applyPlan(s.plan(), { styleRender: AR.prefs.styleRender !== false, styleLook: !!AR.prefs.styleLook, ...o, onProgress: (f, t) => { AR.progress = { stage: 'apply', frac: f, text: t }; if (AR.busy) { AR.busy.frac = f; AR.busy.text = t; } bus.emit('ar:progress'); } }));
  if (r) { S.done.apply = true; AR.applied = r; bus.emit('ar:applied'); toast(`Rig diterapkan: ${Object.keys(r.layerIds).length} layer berbobot. Buka workspace Animasi untuk menganimasikan.`, 'info', 5000); window.__kope.goWorkspace?.('animate'); }
  return r;
}
