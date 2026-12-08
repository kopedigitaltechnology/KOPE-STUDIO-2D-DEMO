/**
 * KOPE STUDIO - autorig/session.js : pipeline bertahap Auto Rigging (bebas DOM, bisa diuji di Node).
 *  Import -> Analisis -> Pisah Layer -> Bone -> Mesh -> Bobot -> (Rig) -> Tes -> Terapkan
 * Tiap tahap dapat dijalankan ulang; mengubah hulu (landmark, kepemilikan piksel, pemetaan PSD) otomatis membatalkan hilir.
 * Koreksi manual tersedia sebelum diterapkan: geser landmark, kuas kepemilikan bagian, pemetaan PSD, kuas bobot (paintWeights proyek), IK/FK.
 */
import { analyzeCharacter } from './analyze.js';
import { detectHair, removeBodyHair } from './hair.js';
import { analyzeProfile } from './profile.js';
import { symmetrize, buildRigFromLandmarks, validateRig } from './skeleton.js';
import { assignParts, buildLayers, compositeLayers, imageDiff } from './segment.js';
import { buildPartMesh, computePartWeights, autoWeightsSmooth, checkWeights, testDeformation, partWeightParams, DEFAULT_TEST_POSES, exactWeights, meshUncovered, smoothWeights } from './weights.js';
import { analyzePSD, buildPSDSpecs, layerStats, setEntryPart, exportMapping, applyMapping, PSD_PART_BY_KEY } from './psdmap.js';
import { analyzeBackground, removeBackgroundByColor, resizeImg } from './imgops.js';
import { buildMotion, motionToAction } from './motion.js';
import { restWorlds, solvePose, deformMesh, cloneRig, addBone, removeBone, reparent, setBoneFromWorld } from '../rig.js';
import { replaceBoneWeights } from '../mesh.js';
import { M } from '../../core/util.js';
import { STYLES, sessionOptsFor, detectStyle as detectArtStyle } from './styles.js';

export const STAGES = ['import', 'analyze', 'separate', 'bones', 'mesh', 'weights', 'test', 'apply'];
export const STAGE_LABEL = { import: 'Impor', analyze: 'Analisis', separate: 'Pisah layer', bones: 'Bone', mesh: 'Mesh', weights: 'Bobot', test: 'Tes rig', apply: 'Terapkan' };
export class StageError extends Error { constructor(stage, msg) { super(msg); this.name = 'StageError'; this.stage = stage; } }
export class NeedBackgroundError extends StageError { constructor(msg, bg) { super('analyze', msg); this.name = 'NeedBackgroundError'; this.bg = bg; } }
export class CancelError extends Error { constructor() { super('Dibatalkan'); this.name = 'CancelError'; } }
const tick = () => new Promise((r) => setTimeout(r, 0));
const DEFAULT_REC = { mode: 'full', maxDim: 2048, analysisWork: 512, density: 0.03, aiAllowed: true, poses: 11, yieldEvery: 6 };

export class AutoRigSession {
  /** o {rec: hasil recommendMode, engine: AIEngine|null, onProgress({stage,frac,text})} */
  constructor(o = {}) { this.rec = o.rec || DEFAULT_REC; this.engine = o.engine || null; this.onProgress = o.onProgress || null; this.resetAll(); }

  // ---------- dasar ----------
  resetAll() { this.mode = null; this.name = ''; this.src = null; this.srcBeforeBG = null; this.srcInfo = null; this.bg = null; this.P = null; this.analysis = null; this.hair = null; this.lm = null; this.seg = null; this.layers = null; this.ignored = []; this.rigData = null; this.items = null; this.report = null; this.warnings = []; this.opts = { facing: 'front' }; this.done = Object.fromEntries(STAGES.map((s) => [s, false])); this._cancel = false; this.log = []; }
  H() { return this.lm ? Math.max(40, this.lm.bottom - this.lm.head.top) : 0; }
  cancel() { this._cancel = true; }
  _p(stage, frac, text) { if (this._cancel) throw new CancelError(); this.onProgress?.({ stage, frac, text }); }
  _note(m) { this.log.push(m); }
  _warn(m) { if (!this.warnings.includes(m)) this.warnings.push(m); }
  _invalidate(from) { const i = STAGES.indexOf(from); STAGES.forEach((s, k) => { if (k >= i) this.done[s] = false; }); if (i <= STAGES.indexOf('analyze') && this.mode === 'png') this.seg = null;
    if (i <= STAGES.indexOf('separate')) { this.layers = null; this.ignored = []; } if (i <= STAGES.indexOf('bones')) { this.rigData = null; } if (i <= STAGES.indexOf('mesh')) { this.items = null; } this.report = null; }
  async _run(stage, fn) { this._cancel = false; try { return await fn(); } catch (e) { if (e instanceof CancelError || e instanceof StageError) throw e; if (e && (e.name === 'NeedModelError' || e.name === 'AIUnavailableError')) throw e; /* UI menangani khusus: buka Model Manager / pakai jalur geometri */ throw new StageError(stage, e.message || String(e)); } }
  _need(stage, what) { if (!this.done[stage]) throw new StageError(stage, `Jalankan "${STAGE_LABEL[stage]}" dulu (${what}).`); }
  status() { return { mode: this.mode, done: { ...this.done }, warnings: [...this.warnings], layers: this.layers?.length || 0, bones: this.rigData?.rig.order.length || 0 }; }

  // ---------- 1. impor ----------
  /** PNG/JPG/WebP yang sudah didekode menjadi {w,h,data}. Mengembalikan info latar & saran. */
  loadPNG(img, name = 'Karakter') {
    this.resetAll(); this.mode = 'png'; this.name = name; if (!img?.w || !img?.h) throw new StageError('import', 'Gambar kosong.');
    let src = img; const mx = Math.max(img.w, img.h), info = { origW: img.w, origH: img.h, scale: 1 };
    if (mx > this.rec.maxDim) { const k = this.rec.maxDim / mx; src = resizeImg(img, img.w * k, img.h * k); info.scale = k; this._warn(`Resolusi kerja diturunkan dari ${img.w}×${img.h} ke ${src.w}×${src.h} (batas mode ${this.rec.mode}: ${this.rec.maxDim}px).`); }
    this.src = src; this.srcInfo = info; this.bg = analyzeBackground(src); this.done.import = true;
    const needsBG = !this.bg.transparent; return { bg: this.bg, needsBackgroundRemoval: needsBG, uniform: this.bg.uniform, scale: info.scale, size: [src.w, src.h] };
  }
  /** method: 'color' (tanpa AI, latar seragam) | 'ai' (U²-Net lokal) */
  async removeBackground(method = 'color', o = {}) {
    return this._run('import', async () => {
      if (this.mode !== 'png' || !this.src) throw new StageError('import', 'Impor PNG dulu.'); this.srcBeforeBG = this.srcBeforeBG || this.src;
      let r;
      if (method === 'ai') { if (!this.engine) throw new StageError('import', 'Mesin AI tidak tersedia.'); r = await this.engine.removeBackground(this.srcBeforeBG, { progress: (f, t) => this._p('import', f, t) }); if (!r.ok) this._warn(`Hasil AI meragukan (cakupan karakter ${(r.coverage * 100).toFixed(0)}%). Periksa pratinjau atau coba metode warna.`); this.src = r.img; }
      else { const bg = analyzeBackground(this.srcBeforeBG); if (bg.transparent) { this.src = this.srcBeforeBG; return { ok: true, note: 'Sudah transparan.' }; } if (!bg.uniform && !o.force) throw new NeedBackgroundError(`Latar tidak seragam (hanya ${(bg.coverage * 100).toFixed(0)}% tepi bermodus warna sama). Pakai penghapus latar AI (unduh U²-Net-P di Model Manager) atau PNG transparan.`, bg); r = removeBackgroundByColor(this.srcBeforeBG, bg, o.tol ?? 34); if (!r.ok) throw new StageError('import', `Penghapusan latar warna menghasilkan area karakter tidak masuk akal (${(r.fgFrac * 100).toFixed(1)}% gambar). Gunakan penghapus AI atau PNG transparan.`); this.src = r.img; }
      this.bg = { transparent: true, color: null, uniform: true, coverage: 1 }; this._invalidate('analyze'); this.done.import = true; return { ok: true, method, fgFrac: r.fgFrac ?? r.coverage };
    });
  }
  restoreBackground() { if (this.srcBeforeBG) { this.src = this.srcBeforeBG; this.srcBeforeBG = null; this.bg = analyzeBackground(this.src); this._invalidate('analyze'); } }
  /** PSD hasil parsePSD */
  async loadPSD(psd, name = 'Karakter', o = {}) {
    this.resetAll(); this.mode = 'psd'; this.name = name;
    return this._run('import', async () => {
      const P = await analyzePSD(psd, { maxDim: o.maxDim || this.rec.maxDim }, (f, t) => this._p('import', f, t)); this.P = P; this.lm = P.lm; this.analysis = P.analysis; this.src = P.comp; this.srcInfo = { origW: psd.width, origH: psd.height, scale: P.flat.scale };
      this.warnings.push(...P.warnings.filter((w) => !this.warnings.includes(w))); this.done.import = true; this.done.analyze = true; return { entries: P.entries, layers: P.flat.layers.length, scale: P.flat.scale, warnings: P.warnings };
    });
  }

  // ---------- 2. analisis (PNG) ----------
  async analyze(o = {}) {
    return this._run('analyze', async () => {
      if (this.mode === 'psd') { this.done.analyze = true; return { lm: this.lm, warnings: this.P.warnings }; }
      this._need('import', 'impor gambar'); if (!this.bg.transparent) { if (this.bg.uniform) { this._warn('Latar seragam dihapus otomatis dengan metode warna (tanpa AI).'); await this.removeBackground('color'); } else throw new NeedBackgroundError('Gambar berlatar rumit. Hapus latar dulu (AI lokal atau PNG transparan).', this.bg); }
      this._p('analyze', 0.1, 'Menganalisis siluet'); await tick();
      this.hair = null; let a; let facing = o.facing || this.opts.facing || 'front';
      const hairOn = (o.hairAware ?? this.opts.hairAware) !== false; let hr = null;
      if (hairOn || facing !== 'front') { try { hr = detectHair(this.src, null); } catch (e) { this._warn('Deteksi rambut dilewati: ' + e.message); } }
      if (facing === 'auto') { const sc = hr && Number.isFinite(hr.faceX) ? Math.abs(hr.faceX - (hr.headX0 + hr.headX1) / 2) / Math.max(1, (hr.headX1 - hr.headX0) / 2) : 0; facing = sc > 0.28 ? 'side' : 'front'; this._warn(`Arah karakter terdeteksi otomatis: ${facing === 'side' ? 'samping' : 'depan'} (pergeseran wajah ${sc.toFixed(2)}).`); }
      const hairUsable = hr && hr.mask && hr.belowNeck >= 0.02 && hr.confidence >= 0.5; const srcA = hairUsable ? removeBodyHair(this.src, hr, hr.neckY) : this.src; const sh = Math.max(this.src.h, 1) * 0.012;
      if (facing === 'side') {
        const hints = hr ? { neckY: hr.neckY + sh, waistY: hr.waistY, faceX: hr.faceX, torsoX0: hr.torsoX0, torsoX1: hr.torsoX1, hairLab: hr.color, hairTol: hr.tol } : {};
        a = analyzeProfile(srcA, { maxWork: this.rec.analysisWork, hints }); if (hairUsable) { this.hair = hr; a.warnings.unshift(`Rambut panjang dipisahkan lebih dulu (${(hr.belowNeck * 100).toFixed(0)}% siluet di bawah dagu).`); } this.opts.facingDir = a.lm.facingDir;
      } else if (hairUsable) {
        a = analyzeCharacter(srcA, { maxWork: this.rec.analysisWork, hints: { neckY: hr.neckY + sh, waistY: hr.waistY } }); this.hair = hr;
        a.warnings.unshift(`Rambut panjang dipisahkan lebih dulu (${(hr.belowNeck * 100).toFixed(0)}% siluet di bawah dagu) agar bahu, lengan, dan pinggul terbaca benar.`); if (hr.warning) a.warnings.push(hr.warning);
      } else { a = analyzeCharacter(this.src, { maxWork: this.rec.analysisWork }); if (hr && hr.warning) a.warnings.push(hr.warning); }
      this.analysis = a; this.lm = symmetrize(a.lm); this.opts.facing = facing; this._invalidate('separate'); this.done.analyze = true;
      for (const w of a.warnings) this._warn(w); this._p('analyze', 1, 'Analisis selesai'); return { lm: this.lm, conf: a.conf, warnings: a.warnings, pose: a.pose, face: a.face ? { found: a.face.found, eyes: !!a.face.eyes, mouth: !!a.face.mouth } : null };
    });
  }
  /** daftar titik landmark yang dapat digeser di UI */
  landmarkList() {
    const l = this.lm; if (!l) return []; const out = [{ key: 'head', label: 'Kepala', ...l.head }, { key: 'neck', label: 'Leher', ...l.neck }, { key: 'chestTop', label: 'Pangkal leher', ...l.chestTop }, { key: 'chest', label: 'Dada', ...l.chest }, { key: 'spine', label: 'Pinggang', ...l.spine }, { key: 'pelvis', label: 'Pinggul', ...l.pelvis }];
    const L = { shoulder: 'Bahu', elbow: 'Siku', wrist: 'Pergelangan', handTip: 'Ujung tangan', hip: 'Pinggul', knee: 'Lutut', ankle: 'Mata kaki', toe: 'Ujung kaki' }; for (const g of Object.keys(L)) for (const s of ['L', 'R']) out.push({ key: `${g}.${s}`, label: `${L[g]} ${s}`, x: l[g][s].x, y: l[g][s].y }); return out.map((p) => ({ key: p.key, label: p.label, x: p.x, y: p.y }));
  }
  setLandmark(key, p, { mirror = false } = {}) {
    if (!this.lm) throw new StageError('analyze', 'Belum ada landmark.'); const l = this.lm, ax = l.axisX; const ok = Number.isFinite(p.x) && Number.isFinite(p.y); if (!ok) throw new StageError('analyze', 'Posisi tidak valid.');
    const [g, s] = key.split('.');
    if (s) { l[g][s] = { x: p.x, y: p.y }; if (mirror) l[g][s === 'L' ? 'R' : 'L'] = { x: 2 * ax - p.x, y: p.y }; }
    else if (key === 'head') { const dy = p.y - l.head.y; l.head = { ...l.head, x: p.x, y: p.y, top: l.head.top + dy, bottom: l.head.bottom + dy }; }
    else if (['neck', 'chestTop', 'chest', 'spine', 'pelvis'].includes(key)) l[key] = { x: p.x, y: p.y }; else if (key === 'axisX') l.axisX = p.x; else throw new StageError('analyze', 'Landmark tidak dikenal: ' + key);
    this.seg = null; this._invalidate('separate');
  }

  // ---------- 3. pisah layer ----------
  async separate(o = {}) {
    return this._run('separate', async () => {
      this._need('analyze', 'analisis'); const t0 = performance.now();
      if (this.mode === 'psd') { const r = buildPSDSpecs(this.P.flat, this.P.entries); this.layers = r.specs; this.ignored = r.ignored.map((e) => this.P.flat.layers[e.idx]); }
      else {
        const prog = (f, t) => this._p('separate', 0.05 + f * 0.9, t); if (!this.seg || o.fresh) { this.seg = await assignParts(this.src, this.lm, { skirt: this.analysis?.skirt, hairMask: this.hair?.mask }, (f, t) => this._p('separate', f * 0.3, t)); }
        const fillFn = o.aiFill && this.engine ? this.engine.makeFillFn() : null; this.layers = await buildLayers(this.src, this.seg, this.lm, { fillFn }, prog); for (const L of this.layers) L.mode = L.mode || 'rigid';
      }
      this._invalidate('bones'); this.done.separate = true; const ext = this.layers.reduce((s, L) => s + (L.extended || 0), 0); this._p('separate', 1, `${this.layers.length} layer`);
      return { layers: this.layers.length, filledPixels: ext, ms: Math.round(performance.now() - t0) };
    });
  }
  /** kuas kepemilikan bagian (PNG): hanya piksel siluet. erase=true mengembalikan ke penentuan otomatis lewat assignParts ulang. */
  paintOwner(cx, cy, r, partKey) {
    if (this.mode !== 'png' || !this.seg) throw new StageError('separate', 'Peta bagian belum ada (jalankan Pisah Layer).'); const idx = this.seg.parts.findIndex((p) => p.key === partKey); if (idx < 0) throw new StageError('separate', 'Bagian tidak dikenal: ' + partKey);
    const { w, h } = this.src; let n = 0; for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) { if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue; const i = y * w + x; if (this.seg.sil[i]) { this.seg.owner[i] = idx + 1; n++; } }
    this.done.separate = false; this._invalidate('bones'); this.dirtyOwner = true; return n;
  }
  /** tetapkan masker biner (mis. dari SAM) ke sebuah bagian; hanya piksel siluet */
  assignMask(mask, partKey) {
    if (!this.seg) throw new StageError('separate', 'Peta bagian belum ada.'); const idx = this.seg.parts.findIndex((p) => p.key === partKey); if (idx < 0) throw new StageError('separate', 'Bagian tidak dikenal: ' + partKey); let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i] && this.seg.sil[i]) { this.seg.owner[i] = idx + 1; n++; } this.done.separate = false; this._invalidate('bones'); return n;
  }
  /** PSD: ubah pemetaan satu layer */
  setMapping(idx, part, opts) { if (this.mode !== 'psd') throw new StageError('separate', 'Hanya untuk mode PSD.'); const e = this.P.entries.find((x) => x.idx === idx); if (!e) throw new StageError('separate', 'Layer tidak ditemukan.'); if (!PSD_PART_BY_KEY[part]) throw new StageError('separate', 'Bagian tidak dikenal: ' + part); setEntryPart(e, part, opts); this._invalidate('separate'); this.done.analyze = true; return e; }
  mappingTable() { return this.mode === 'psd' ? this.P.entries : []; }
  exportMapping() { return this.mode === 'psd' ? exportMapping(this.P.entries) : null; }
  importMapping(j) { if (this.mode !== 'psd') return 0; const n = applyMapping(this.P.entries, j); if (n) this._invalidate('separate'); this.done.analyze = true; return n; }

  // ---------- 4. bone ----------
  _faceInfo() {
    const eyes = {}, byKey = (k) => this.layers?.find((L) => (L.part || L.key) === k);
    for (const s of ['L', 'R']) { const L = byKey('eye.' + s); if (L) { const st = layerStats(L); eyes[s] = { x: st.cx, y: st.cy }; } } const mL = byKey('mouth'); let mouth = null; if (mL) { const st = layerStats(mL); mouth = { x: st.cx, y: st.cy }; }
    const a = this.analysis?.face; if (!eyes.L && !eyes.R && a?.eyes) { Object.assign(eyes, a.eyes); } if (!mouth && a?.mouth) mouth = a.mouth;
    if (!(eyes.L || eyes.R) && !mouth) return null; return { eyes: eyes.L && eyes.R ? eyes : null, mouth };
  }
  _resolveFreeBones() {
    const { rig, ids } = this.rigData; const W = restWorlds(rig); const cand = ['Head', 'Neck', 'Chest', 'Spine', 'Pelvis', 'UpperArm.L', 'UpperArm.R', 'Forearm.L', 'Forearm.R', 'Hand.L', 'Hand.R', 'Thigh.L', 'Thigh.R', 'Shin.L', 'Shin.R', 'Foot.L', 'Foot.R'].filter((n) => ids[n]);
    const seg = (n) => { const b = rig.bones[ids[n]], m = W[ids[n]]; return [M.pt(m, 0, 0), M.pt(m, b.len, 0)]; };
    const dist = (p, [a, c]) => { const dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a[0] - dx * t, p.y - a[1] - dy * t); };
    for (const L of this.layers) { if (L.bone) continue; const st = layerStats(L); let best = 'Chest', bd = 1e18; for (const n of cand) { const d = dist({ x: st.cx, y: st.cy }, seg(n)); if (d < bd) { bd = d; best = n; } } L.bone = best; L.nb = []; L.autoBone = true; }
  }
  async generateBones(o = {}) {
    return this._run('bones', async () => {
      this._need('separate', 'pisah layer'); this._p('bones', 0.2, 'Membuat hierarki bone'); await tick();
      const hair = o.hair ?? this.opts.hair ?? 0, skirt = o.skirt ?? this.opts.skirt ?? (this.mode === 'png' ? !!(this.analysis?.skirt || this.analysis?.lm?.torso?.hemY != null) : this.layers.some((L) => (L.part || L.key) === 'skirt')); const facing = (o.facing && o.facing !== 'auto' ? o.facing : this.opts.facing) || 'front'; const ik = (o.ik ?? this.opts.ik) !== false, face = (o.face ?? this.opts.face) !== false; Object.assign(this.opts, { hair, skirt, facing: facing === 'auto' ? 'front' : facing, ik, face });
      const rd = buildRigFromLandmarks(this.lm, { facing, ik, face: face ? this._faceInfo() : null, hair, skirt }); this.rigData = rd; this._resolveFreeBones();
      const issues = validateRig(rd.rig); for (const i of issues) this._warn('Rig: ' + i); this.items = null; this.done.bones = true; this.done.mesh = false; this.done.weights = false; this.done.test = false; this.report = null; this._p('bones', 1, `${rd.rig.order.length} bone`);
      return { bones: rd.rig.order.length, iks: rd.rig.iks.length, controllers: rd.rig.controllers.length, issues };
    });
  }
  /** bone yang boleh mempengaruhi layer (khusus: rambut belakang <-> Hair.*, rok <-> Skirt.*) */
  _boneSet(L) {
    const ids = this.rigData.ids; const key = L.part || L.key; let set = [L.bone, ...(L.nb || [])];
    if ((key === 'hairBack') && ids['Hair.1']) return { mode: 'smooth', names: ['Head', 'Neck', ...Object.keys(ids).filter((n) => n.startsWith('Hair.'))] };
    if ((key === 'skirt' || (key === 'pelvis' && this.opts.skirt && this.mode === 'png')) && ids['Skirt.C']) return { mode: 'smooth', names: ['Pelvis', 'Spine', 'Skirt.L', 'Skirt.C', 'Skirt.R', ...(this.mode === 'png' && this.analysis?.lm?.torso?.hemY == null ? ['Thigh.L', 'Thigh.R'] : [])] }; // rok mengembang: kaki bergerak di bawah rok, rok ikut pinggul + bone Skirt (tanpa tarikan paha -> tidak melipat)
    return { mode: L.mode || 'rigid', names: set };
  }

  // ---------- 5. mesh ----------
  async generateMesh(o = {}) {
    return this._run('mesh', async () => {
      this._need('bones', 'buat bone'); const { rig, ids } = this.rigData; const W = restWorlds(rig), H = this.H(); const dens = o.density ?? this.opts.density ?? this.rec.density; this.items = []; let nv = 0, nt = 0; const t0 = performance.now(); let i = 0;
      for (const L of this.layers) {
        this._p('mesh', i / this.layers.length, 'Mesh: ' + (L.label || L.key)); const mesh = this._meshItem(L, W, H, dens);
        this.items.push({ spec: L, key: L.key, mesh, Lm: M.translate(L.x, L.y) }); nv += mesh.v.length / 2; nt += mesh.t.length / 3; if (++i % this.rec.yieldEvery === 0) await tick();
      }
      this.done.mesh = true; this.done.weights = false; this.done.test = false; this.report = null; this._p('mesh', 1, `${nv} vertex`); return { layers: this.items.length, vertices: nv, triangles: nt, ms: Math.round(performance.now() - t0) };
    });
  }

  // ---------- 6. bobot ----------
  /** bobot satu item mesh (dipakai autoWeight & koreksi per layer). @returns 1 bila memakai cadangan kaku */
  _weightItem(it, W, H, o = {}) {
    const { rig, ids } = this.rigData; const L = it.spec; const bs = this._boneSet(L); const primary = ids[bs.names[0]] || ids[L.bone]; const names = bs.names.filter((n) => ids[n]); let fb = 0;
    try {
      if (bs.mode === 'smooth') autoWeightsSmooth(it.mesh, it.Lm, rig, W, { boneIds: names.map((n) => ids[n]), delta: Math.max(8, H * 0.04), smooth: o.smooth ?? this.opts.smooth ?? 3 });
      else computePartWeights(it.mesh, it.Lm, rig, W, primary, names.slice(1).map((n) => ids[n]), partWeightParams({ thick: L.thick, group: L.group }, H));
    } catch (e) { fb = 1; this._warn(`Bobot "${L.label || L.key}" gagal (${e.message}); dipakai bobot kaku ke bone utama.`); it.mesh.w = it.mesh.w.map(() => [primary, 1]); }
    // jaring pengaman: vertex tanpa bobot -> bone utama
    for (let v = 0; v < it.mesh.w.length; v++) if (!it.mesh.w[v] || !it.mesh.w[v].length) it.mesh.w[v] = [primary, 1]; exactWeights(it.mesh); return fb;
  }
  _meshItem(L, W, H, dens) {
    const { ids } = this.rigData; const { names } = this._boneSet(L); const joints = names.filter((n) => ids[n]).map((n) => { const m = W[ids[n]]; return { x: m[4] - L.x, y: m[5] - L.y }; });
    let mesh; try { mesh = buildPartMesh(L.img, { density: Math.max(6, H * dens), joints, jointR: H * 0.05 }); } catch (e) { this._warn(`Mesh "${L.label || L.key}" gagal (${e.message}); memakai kisi sederhana.`); mesh = buildPartMesh({ w: L.w, h: L.h, data: new Uint8ClampedArray(L.w * L.h * 4).fill(255) }, { density: Math.max(8, H * 0.05) }); }
    return mesh;
  }
  async autoWeight(o = {}) {
    return this._run('weights', async () => {
      this._need('mesh', 'buat mesh'); const { rig } = this.rigData; const W = restWorlds(rig), H = this.H(); let i = 0, fallback = 0; const t0 = performance.now();
      for (const it of this.items) { this._p('weights', i / this.items.length, 'Bobot: ' + (it.spec.label || it.key)); fallback += this._weightItem(it, W, H, o); if (++i % this.rec.yieldEvery === 0) await tick(); }
      const bad = []; for (const it of this.items) { const c = checkWeights(it.mesh, rig); if (c.issues.length) bad.push(`${it.spec.label || it.key}: ${c.issues.join(', ')}`); }
      this.done.weights = true; this.done.test = false; this.report = null; this._p('weights', 1, 'Bobot selesai'); return { layers: this.items.length, fallback, issues: bad, ms: Math.round(performance.now() - t0) };
    });
  }
  /** ulangi mesh satu layer dengan kerapatan lain (koreksi per layer); bobotnya dihitung ulang bila tahap bobot sudah selesai */
  async remeshLayer(key, o = {}) {
    return this._run('mesh', async () => {
      this._need('mesh', 'buat mesh'); const it = this.items.find((x) => x.key === key); if (!it) throw new StageError('mesh', 'Layer tidak ditemukan: ' + key); const { rig } = this.rigData; const W = restWorlds(rig), H = this.H();
      it.mesh = this._meshItem(it.spec, W, H, o.density ?? this.opts.density ?? this.rec.density); let rew = false; if (this.done.weights) { this._weightItem(it, W, H, o); rew = true; }
      this.done.test = false; this.report = null; return { vertices: it.mesh.v.length / 2, triangles: it.mesh.t.length / 3, reweighted: rew };
    });
  }
  /** bobot otomatis ulang untuk satu layer (setelah koreksi bone/lukisan) */
  async reweightLayer(key, o = {}) {
    return this._run('weights', async () => { this._need('mesh', 'buat mesh'); const it = this.items.find((x) => x.key === key); if (!it) throw new StageError('weights', 'Layer tidak ditemukan: ' + key); this._weightItem(it, restWorlds(this.rigData.rig), this.H(), o); this.done.weights = true; this.done.test = false; this.report = null; return true; });
  }
  /** haluskan bobot (Laplacian) pada satu layer atau semua */
  smoothLayerWeights(key = null, iters = 2) {
    this._need('weights', 'bobot'); let n = 0; for (const it of this.items) { if (key && it.key !== key) continue; smoothWeights(it.mesh, iters, 0.5, 4); exactWeights(it.mesh); n++; } this.done.test = false; this.report = null; return n;
  }
  /** semua tahap yang belum selesai, berurutan (tombol "Buat Rig") */
  async generateRig(o = {}) {
    const out = {}; if (!this.done.separate) out.separate = await this.separate(o); if (!this.done.bones) out.bones = await this.generateBones(o); if (!this.done.mesh) out.mesh = await this.generateMesh(o); if (!this.done.weights) out.weights = await this.autoWeight(o); return out;
  }
  /** bone/pengaruh: set IK/FK mix (0 = FK, 1 = IK) untuk 'hand.L' dsb. */
  setIK(k, mix) { const c = this.rigData?.ctl[k]; if (!c) throw new StageError('bones', 'Kontrol tidak ada: ' + k); const ik = this.rigData.rig.iks.find((x) => x.id === c.ik); ik.mix = Math.max(0, Math.min(1, mix)); this.report = null; return ik.mix; }
  getIK(k) { const c = this.rigData?.ctl[k]; return c ? this.rigData.rig.iks.find((x) => x.id === c.ik).mix : null; }

  // ---------- koreksi bone manual (sebelum diterapkan) ----------
  _afterBoneEdit() { this.report = null; this.done.test = false; }
  /** tambah bone anak (nama kanonik 'Custom.N'); belum berbobot sampai dilukis / Auto Weight ulang */
  addChildBone(parentId, o = {}) {
    if (!this.rigData) throw new StageError('bones', 'Buat bone dulu.'); const { rig, ids, names } = this.rigData; const p = parentId ? rig.bones[parentId] : null; if (parentId && !p) throw new StageError('bones', 'Bone induk tidak ada.');
    let k = 1; while (ids['Custom.' + k]) k++; const canon = 'Custom.' + k; const b = addBone(rig, { name: o.name || canon, parent: parentId || null, x: o.x ?? (p ? p.len : 0), y: o.y ?? 0, rot: o.rot ?? 0, len: o.len ?? (p ? Math.max(8, p.len * 0.7) : this.H() * 0.1) });
    ids[canon] = b.id; names[b.id] = canon; this._afterBoneEdit(); return b;
  }
  /** hapus bone: anak naik ke induk, bobot & layer dipindah ke induk. Akar tidak boleh dihapus. */
  deleteBone(id) {
    if (!this.rigData) throw new StageError('bones', 'Buat bone dulu.'); const { rig, ids, names, ctl } = this.rigData; const b = rig.bones[id]; if (!b) throw new StageError('bones', 'Bone tidak ada.'); if (!b.parent) throw new StageError('bones', 'Bone akar tidak dapat dihapus.');
    const parent = b.parent, name = names[id], pName = names[parent]; removeBone(rig, id);
    for (const L of this.layers || []) { if (L.bone === name) L.bone = pName; if (L.nb) L.nb = L.nb.filter((n) => n !== name); }
    for (const it of this.items || []) { replaceBoneWeights(it.mesh, id, parent); for (let v = 0; v < it.mesh.w.length; v++) if (!it.mesh.w[v]?.length) it.mesh.w[v] = [parent, 1]; exactWeights(it.mesh); }
    rig.iks = rig.iks.filter((k) => k.bones.length >= 2); delete ids[name]; delete names[id]; for (const k of Object.keys(ctl)) if (!rig.iks.some((x) => x.id === ctl[k].ik)) { rig.controllers = rig.controllers.filter((c) => c.id !== ctl[k].ctl); delete ctl[k]; } this._afterBoneEdit(); return parent;
  }
  /** ganti induk bone (rest dipertahankan) */
  reparentBone(id, newParent) { if (!this.rigData) throw new StageError('bones', 'Buat bone dulu.'); const ok = reparent(this.rigData.rig, id, newParent || null); if (!ok) throw new StageError('bones', 'Induk tidak valid (akan membuat lingkaran).'); this._afterBoneEdit(); return true; }
  /** geser urutan bone di antara saudaranya (-1 naik / +1 turun); urutan induk-sebelum-anak dijaga */
  reorderBone(id, dir) {
    const { rig } = this.rigData; const b = rig.bones[id]; if (!b) return false; const sib = rig.order.filter((x) => rig.bones[x].parent === b.parent); const i = sib.indexOf(id), j = i + (dir < 0 ? -1 : 1); if (j < 0 || j >= sib.length) return false;
    const o = rig.order.slice(), a = o.indexOf(id), c = o.indexOf(sib[j]); [o[a], o[c]] = [o[c], o[a]]; const seen = new Set(), out = []; const visit = (x) => { if (seen.has(x)) return; const p = rig.bones[x].parent; if (p && rig.bones[p]) visit(p); seen.add(x); out.push(x); }; o.forEach(visit); rig.order = out; this._afterBoneEdit(); return true;
  }
  /** salin pose rest sisi `from` ('L'|'R') ke sisi lain secara cermin terhadap sumbu tubuh (bone, batas sendi, arah tekuk IK). Mengembalikan jumlah bone. */
  mirrorSide(from = 'L') {
    if (!this.rigData) throw new StageError('bones', 'Buat bone dulu.'); const { rig, ids, names, ctl } = this.rigData; const ax = this.lm?.axisX ?? 0, to = from === 'L' ? 'R' : 'L'; let n = 0;
    for (const id of rig.order.slice()) {
      const name = names[id]; if (!name || !name.endsWith('.' + from)) continue; const cid = ids[name.slice(0, -1) + to]; if (!cid || !rig.bones[cid]) continue;
      const W = restWorlds(rig), m = W[id], hd = M.pt(m, 0, 0), ang = Math.atan2(m[1], m[0]); const nm = M.trs(2 * ax - hd[0], hd[1], ((Math.PI - ang) * 180) / Math.PI, 1, 1, 0);
      const b = rig.bones[id], cb = rig.bones[cid]; setBoneFromWorld(rig, cid, nm); cb.len = b.len; cb.sx = b.sx; cb.sy = b.sy; cb.min = b.max != null ? -b.max : null; cb.max = b.min != null ? -b.min : null; n++;
    }
    for (const k of Object.keys(ctl)) { if (!k.endsWith('.' + from)) continue; const o = ctl[k.slice(0, -1) + to]; if (!o) continue; const a = rig.iks.find((x) => x.id === ctl[k].ik), c = rig.iks.find((x) => x.id === o.ik); const ca = rig.controllers.find((x) => x.id === ctl[k].ctl), cc = rig.controllers.find((x) => x.id === o.ctl); if (a && c) c.bend = -a.bend; if (ca && cc) { cc.x = 2 * ax - ca.x; cc.y = ca.y; } }
    this._afterBoneEdit(); return n;
  }

  // ---------- 7. tes ----------
  async testRig() {
    return this._run('test', async () => {
      this._need('weights', 'bobot'); const { rig, ids, ctl } = this.rigData; const W = restWorlds(rig), H = this.H(), checks = []; const add = (name, status, detail) => checks.push({ name, status, detail });
      this._p('test', 0.05, 'Struktur rig'); const vi = validateRig(rig); add('Struktur rig (hierarki, panjang bone, IK)', vi.length ? 'fail' : 'pass', vi.length ? vi.join('; ') : `${rig.order.length} bone, ${rig.iks.length} IK, ${rig.controllers.length} kontrol`);
      const wi = []; let maxInf = 0; for (const it of this.items) { const c = checkWeights(it.mesh, rig); maxInf = Math.max(maxInf, c.maxInf); if (c.issues.length) wi.push(`${it.spec.label || it.key}: ${c.issues.join(', ')}`); } add('Bobot ternormalisasi (jumlah=1, tanpa vertex kosong, maks 4 pengaruh)', wi.length ? 'fail' : 'pass', wi.length ? wi.join('; ') : `maks ${maxInf} pengaruh/vertex`);
      this._p('test', 0.2, 'Pose istirahat'); const ident = solvePose(rig); let maxRest = 0; for (const it of this.items) { const P = deformMesh(it.mesh, it.Lm, ident.skin, null, 120); for (let k = 0; k < P.length; k += 2) { const q = M.pt(it.Lm, it.mesh.v[k], it.mesh.v[k + 1]); const d = Math.hypot(P[k] - q[0], P[k + 1] - q[1]); if (d > maxRest) maxRest = d; } } add('Pose istirahat = gambar asli (tanpa distorsi)', maxRest < 0.05 ? 'pass' : 'fail', `penyimpangan maks ${maxRest.toFixed(4)} px`);
      let worstCov = 0, worstName = ''; for (const it of this.items) { const u = meshUncovered(it.mesh, it.spec.img); if (u > worstCov) { worstCov = u; worstName = it.spec.label || it.key; } } add('Mesh menutupi seluruh piksel buram (tanpa lubang/tepi bergerigi)', worstCov <= 0.03 ? 'pass' : 'warn', `bagian tak tercakup terburuk ${(worstCov * 100).toFixed(1)}%${worstCov > 0.03 ? ' (' + worstName + ')' : ''}`);
      this._p('test', 0.4, 'Deformasi'); await tick(); const n = this.rec.poses || 11; const poses = n >= DEFAULT_TEST_POSES.length ? DEFAULT_TEST_POSES : Array.from({ length: n }, (_, k) => DEFAULT_TEST_POSES[Math.floor((k * DEFAULT_TEST_POSES.length) / n)]);
      const items = this.items.map((it) => ({ mesh: it.mesh, Lm: it.Lm, key: it.spec.label || it.key })); const dr = testDeformation(rig, ids, items, poses); this.deform = dr;
      add(`Deformasi ${poses.length} pose (tanpa lipatan/kink & tarikan berlebih)`, dr.worst.flipped ? 'fail' : dr.pass ? 'pass' : 'warn', dr.pass ? `luas segitiga min ${(dr.worst.minAreaRatio * 100).toFixed(0)}%, maks ${dr.worst.maxAreaRatio.toFixed(1)}×, sisi maks ${dr.worst.maxEdgeRatio.toFixed(1)}×, terbalik 0` : dr.warnings.slice(0, 4).join(' | '));
      this._p('test', 0.7, 'IK / FK'); const ikRes = []; for (const k of Object.keys(ctl)) { const c = rig.controllers.find((x) => x.id === ctl[k].ctl), ik = rig.iks.find((x) => x.id === ctl[k].ik); const [b1, b2] = ik.bones; const w0 = ident.world; const s = M.pt(w0[b1], 0, 0), t0 = M.pt(w0[b2], rig.bones[b2].len, 0); const L1 = rig.bones[b1].len, L2 = rig.bones[b2].len; const side = k.endsWith('.L') ? 1 : -1; let tx = t0[0] + (k.startsWith('hand') ? side * 0.02 : 0) * H, ty = t0[1] + (k.startsWith('hand') ? -0.07 : -0.06) * H; const d = Math.hypot(tx - s[0], ty - s[1]), reach = (L1 + L2) * 0.92; if (d > reach) { tx = s[0] + ((tx - s[0]) * reach) / d; ty = s[1] + ((ty - s[1]) * reach) / d; }
        const A = (key, df) => (key === `c.${c.id}.x` ? tx : key === `c.${c.id}.y` ? ty : key === `ik.${ik.id}.mix` ? 1 : df); const P = solvePose(rig, A); const tip = M.pt(P.world[b2], rig.bones[b2].len, 0); const err = Math.hypot(tip[0] - tx, tip[1] - ty);
        const A0 = (key, df) => (key === `c.${c.id}.x` ? tx : key === `c.${c.id}.y` ? ty : key === `ik.${ik.id}.mix` ? 0 : df); const P0 = solvePose(rig, A0); const tip0 = M.pt(P0.world[b2], rig.bones[b2].len, 0); const fk = Math.hypot(tip0[0] - t0[0], tip0[1] - t0[1]);
        ikRes.push({ k, err, fk }); }
      const ikBad = ikRes.filter((r) => r.err > Math.max(1.5, H * 0.004)), fkBad = ikRes.filter((r) => r.fk > 0.5); add('IK menjangkau target (tangan & kaki)', ikBad.length ? 'warn' : 'pass', ikRes.map((r) => `${r.k}: galat ${r.err.toFixed(2)}px`).join(', ') + (ikBad.length ? ' — sebagian dibatasi batas sendi' : '')); add('FK tidak terpengaruh kontrol IK saat mix=0', fkBad.length ? 'fail' : 'pass', ikRes.map((r) => `${r.k}: ${r.fk.toFixed(2)}px`).join(', '));
      const have = new Set(this.layers.map((L) => L.part || L.key)); const miss = []; if (!have.has('head')) miss.push('kepala'); if (!(have.has('torso') || have.has('body'))) miss.push('badan'); if (!(have.has('upperArm.L') || have.has('arm.L'))) miss.push('lengan kiri'); if (!(have.has('upperArm.R') || have.has('arm.R'))) miss.push('lengan kanan'); if (!(have.has('thigh.L') || have.has('leg.L') || have.has('legs'))) miss.push('kaki kiri'); if (!(have.has('thigh.R') || have.has('leg.R') || have.has('legs'))) miss.push('kaki kanan');
      add('Kelengkapan bagian tubuh', miss.length ? 'warn' : 'pass', miss.length ? 'tidak ada layer untuk: ' + miss.join(', ') : `${this.layers.length} layer`);
      if (this.mode === 'png' && this.src) { this._p('test', 0.9, 'Rekonstruksi'); await tick(); const comp = compositeLayers(this.layers, this.src.w, this.src.h); const d = imageDiff(this.src, comp); add('Gabungan layer = gambar asli pada pose istirahat', d.psnr > 40 && d.alphaMeanDiff < 0.002 ? 'pass' : 'warn', `PSNR ${d.psnr.toFixed(1)} dB, selisih alpha ${d.alphaMeanDiff.toFixed(5)}`); }
      const fails = checks.filter((c) => c.status === 'fail').length, warns = checks.filter((c) => c.status === 'warn').length; this.report = { when: Date.now(), checks, pass: fails === 0, fails, warns, deform: dr, notes: ['Deteksi bone berbasis geometri/heuristik: paling akurat untuk karakter menghadap depan dengan anggota badan terpisah; rok panjang, lengan menutupi badan, dan pose samping bisa perlu koreksi manual.', 'Bagian yang tersembunyi hanya diisi dengan perluasan warna (push-pull); AI inpainting bersifat opsional dan tidak selalu sempurna.'] };
      this.done.test = true; this._p('test', 1, fails ? 'Ada kegagalan' : 'Lulus'); return this.report;
    });
  }

  // ---------- gerak ----------
  /** ctxExtra {armId, layerIds:{specKey:id}} -> Action siap ditambahkan ke scene */
  motion(key, ctxExtra, o = {}) {
    this._need('bones', 'buat bone'); const { rig, ids, ctl } = this.rigData; const rest = {}; for (const k of Object.keys(ctl)) { const c = rig.controllers.find((x) => x.id === ctl[k].ctl); rest[k] = { x: c.x, y: c.y }; }
    const byKey = (k) => { const m = ctxExtra.layerIds || {}; const hit = Object.entries(m).find(([sk]) => (sk.split('#')[0]) === k); return hit ? hit[1] : null; };
    const ctx = { armId: ctxExtra.armId, ids, ctl, rest, H: this.H(), facing: this.opts.facing, eyes: { L: byKey('eye.L'), R: byKey('eye.R') }, mouth: byKey('mouth') };
    return motionToAction(buildMotion(key, ctx, o), o.name);
  }

  // ---------- simpan / muat preset ----------
  exportPreset() { if (!this.rigData) throw new StageError('bones', 'Belum ada rig.'); return { v: 1, kind: 'kope-autorig-preset', name: this.name, mode: this.mode, H: this.H(), lm: this.lm, rig: cloneRig(this.rigData.rig), ids: this.rigData.ids, ctl: this.rigData.ctl, opts: this.opts, mapping: this.exportMapping(), createdAt: new Date().toISOString(), note: 'Struktur rig (bone, IK, kontrol, batas sendi) + landmark. Bobot dihitung ulang saat dimuat.' }; }
  async importPreset(j) {
    if (!j || j.kind !== 'kope-autorig-preset' || !j.rig || !j.ids) throw new StageError('bones', 'Berkas preset tidak valid.'); const issues = validateRig(j.rig); if (issues.length) throw new StageError('bones', 'Preset rusak: ' + issues[0]);
    this.lm = j.lm; this.opts = { ...this.opts, ...(j.opts || {}) }; this.rigData = { rig: cloneRig(j.rig), ids: { ...j.ids }, names: Object.fromEntries(Object.entries(j.ids).map(([n, id]) => [id, n])), ctl: JSON.parse(JSON.stringify(j.ctl)) }; this.done.analyze = true; this.done.bones = true; this.done.mesh = false; this.done.weights = false; this.items = null; this.report = null;
    if (this.layers) { await this.generateMesh(); await this.autoWeight(); } return { bones: j.rig.order.length, layersRebuilt: !!this.layers };
  }

  // ---------- gaya seni (opsional; tanpa memilih gaya perilaku sesi tidak berubah) ----------
  /** saran gaya dari gambar sumber (heuristik; BUKAN model terlatih). @returns {id, confidence, metrics, reason} */
  detectStyle() { if (!this.src) throw new StageError('import', 'Belum ada gambar.'); const r = detectArtStyle(this.src); this._note(`Saran gaya: ${r.id} (${Math.round(r.confidence * 100)}%)`); return r; }
  /** pilih gaya: mengatur kerapatan mesh, haluskan bobot, dan template rig (IK/rambut/wajah). Tahap hilir yang terdampak dibatalkan. null = kembali ke bawaan. */
  applyStyle(id, { invalidate = true } = {}) {
    if (id == null || id === '' || id === 'none') { for (const k of ['style', 'density', 'smooth']) delete this.opts[k]; if (invalidate) this._invalidate('mesh'); return null; }
    const st = STYLES[id]; if (!st) throw new StageError('import', 'Gaya tidak dikenal: ' + id);
    const so = sessionOptsFor(id), rigChanged = this.opts.ik !== so.ik || this.opts.face !== so.face || (this.opts.hair ?? 0) !== so.hair;
    Object.assign(this.opts, { style: id, density: so.density, smooth: so.smooth, ik: so.ik, hair: so.hair, face: so.face });
    if (invalidate) { if (rigChanged && this.done.bones) this._invalidate('bones'); else this._invalidate('mesh'); }
    this._note(`Gaya: ${st.label}`); return st;
  }

  // ---------- terapkan ----------
  /** rencana penerapan (tanpa DOM) untuk apply.js. */
  plan() {
    if (!this.done.weights) throw new StageError('weights', 'Bobot belum dibuat.'); const { rig, ids, names, ctl } = this.rigData; const dim = this.mode === 'psd' ? [this.P.flat.width, this.P.flat.height] : [this.src.w, this.src.h];
    const layers = this.items.map((it) => ({ key: it.spec.key, part: it.spec.part || it.spec.key, label: it.spec.label || it.spec.key, z: it.spec.z, x: it.spec.x, y: it.spec.y, w: it.spec.w, h: it.spec.h, img: it.spec.img, boneId: ids[it.spec.bone] || null, boneName: it.spec.bone, mesh: it.mesh, visible: it.spec.visible !== false, opacity: it.spec.opacity ?? 1, blend: it.spec.blend || 'source-over' }));
    layers.sort((a, b) => a.z - b.z); return { name: this.name, mode: this.mode, size: dim, H: this.H(), rig: cloneRig(rig), ids, names, ctl, layers, ignored: this.ignored, facing: this.opts.facing, style: this.opts.style || null, report: this.report, warnings: [...this.warnings] };
  }
  dispose() { this.resetAll(); }
}
