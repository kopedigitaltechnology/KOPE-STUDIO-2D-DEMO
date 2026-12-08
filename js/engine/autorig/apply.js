/**
 * KOPE STUDIO - autorig/apply.js : menerapkan hasil Auto Rigging (rencana dari AutoRigSession.plan()) ke PROYEK yang sedang terbuka.
 * Bukan sistem terpisah: hasilnya adalah layer armature + layer gambar bermesh/berbobot biasa di scene aktif, sehingga
 * Timeline, keyframe, Graph Editor, IK/FK, onion skin, preview, dan ekspor GIF/WebM/MP4 bekerja seperti pada rig buatan tangan.
 * Seluruh penerapan = SATU entri undo ("Auto Rigging: terapkan rig").
 *
 * Konvensi koordinat: ruang armature == piksel gambar kerja (bone, kontrol, mesh memakai piksel yang sama). Layer anak berposisi di
 * pojok kiri-atas gambar-nya. Armature diskalakan (sx=sy=k) & dipindah agar karakter muat di kanvas; pivot armature = pinggul.
 */
import { App, sc, commit, select, touch } from '../../core/app.js';
import { newLayer, newFx } from '../../core/model.js';
import { addLayer, uniqueName, removeLayer } from '../layers.js';
import { canvasToImageLayer } from '../importers.js';
import { makeCanvas, M } from '../../core/util.js';
import { restWorlds, cloneRig } from '../rig.js';
import { buildMotion, motionToAction, MOTIONS } from './motion.js';
import { STYLES, renderPresetFor } from './styles.js';
import { defaultFxParams, FX } from '../effects.js';

export { MOTIONS };
const round = (v, n) => { const p = 10 ** n; return Math.round(v * p) / p; };

/** mesh engine -> JSON murni (array biasa), titik 2 desimal, bobot 4 desimal dengan jumlah tetap 1 */
export function meshToJSON(m) {
  const v = Array.from(m.v, (n) => round(n, 2)), t = Array.from(m.t);
  const w = m.w.map((a) => {
    if (!a || !a.length) return [];
    const out = []; let sum = 0; for (let i = 2; i < a.length; i += 2) { const x = round(a[i + 1], 4); out.push(a[i], x); sum += x; }
    const first = round(Math.max(0, 1 - sum), 4); return [a[0], first, ...out];
  });
  return { v, t, w, pins: [], pinRadius: 0 };
}

const toCanvas = (img) => { const c = makeCanvas(img.w, img.h); c.getContext('2d').putImageData(new ImageData(img.data instanceof Uint8ClampedArray ? img.data : new Uint8ClampedArray(img.data), img.w, img.h), 0, 0); return c; };
const tick = () => new Promise((r) => setTimeout(r, 0));

/** hitung penempatan (skala k, posisi armature) agar karakter muat di kanvas proyek */
export function computePlacement(plan, o = {}) {
  const pw = App.project.settings.width, ph = App.project.settings.height; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const L of plan.layers) { x0 = Math.min(x0, L.x); y0 = Math.min(y0, L.y); x1 = Math.max(x1, L.x + L.w); y1 = Math.max(y1, L.y + L.h); }
  const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0); const fit = o.fit ?? 0.88; const k = o.scale > 0 ? o.scale : Math.min(1, (pw * fit) / bw, (ph * fit) / bh);
  const W = restWorlds(plan.rig); const pb = plan.ids.Pelvis || plan.ids.Root || plan.rig.order[0]; const pv = pb && W[pb] ? M.pt(W[pb], 0, 0) : [(x0 + x1) / 2, (y0 + y1) / 2];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; return { k, pivot: { x: pv[0], y: pv[1] }, x: pw / 2 - k * (cx - pv[0]), y: ph / 2 - k * (cy - pv[1]), bbox: { x0, y0, x1, y1 } };
}

/**
 * Terapkan rencana. opts {scale, fit, withIgnored:true, onProgress(frac,text), styleRender:true, styleLook:false}
 * Bila rencana membawa gaya seni (plan.style): styleRender (default aktif) mengatur project.settings.render sesuai gaya;
 * styleLook (default mati) menambah adjustment layer berisi efek 'look' gaya. Keduanya ikut SATU entri undo.
 * @returns {armId, layerIds:{key:layerId}, ignoredIds:[], placement}
 */
export async function applyPlan(plan, opts = {}) {
  if (!plan?.layers?.length) throw new Error('Rencana kosong: belum ada layer berbobot.');
  const scene = sc(); const pl = computePlacement(plan, opts); const prog = opts.onProgress || (() => {}); const layerIds = {}, ignoredIds = [];
  const created = []; // untuk pembatalan bersih bila gagal di tengah jalan
  try {
    const rootIdx = scene.root.length;
    // 1) layer PSD yang diabaikan (latar/panduan): layer biasa DI BAWAH karakter, ditempatkan dengan transformasi yang sama
    if (opts.withIgnored !== false && plan.ignored?.length) {
      let i = 0; for (const g of plan.ignored) {
        const c = toCanvas(g.img); const l = await canvasToImageLayer(c, g.name || 'Latar', 0, 0); created.push(l.id);
        l.x = pl.x + pl.k * (g.x + g.w / 2 - pl.pivot.x); l.y = pl.y + pl.k * (g.y + g.h / 2 - pl.pivot.y); l.sx = l.sy = round(pl.k, 5); l.visible = g.visible !== false; l.opacity = g.opacity ?? 1; l.blend = g.blend || 'source-over';
        addLayer(scene, l, { index: rootIdx + i }); ignoredIds.push(l.id); i++; prog(0.05 * (i / plan.ignored.length), 'Layer latar'); await tick();
      }
    }
    // 2) armature
    const base = plan.name || 'Karakter'; const arm = newLayer('armature', { name: uniqueName(scene, base + ' (rig)'), x: round(pl.x, 3), y: round(pl.y, 3), sx: round(pl.k, 5), sy: round(pl.k, 5) });
    arm.pivot = { x: round(pl.pivot.x, 3), y: round(pl.pivot.y, 3) }; arm.rig = cloneRig(plan.rig); addLayer(scene, arm); created.push(arm.id);
    // 3) layer bagian (urut dari belakang ke depan)
    let n = 0; for (const L of plan.layers) {
      prog(0.05 + 0.9 * (n / plan.layers.length), 'Layer: ' + L.label); const c = toCanvas(L.img); const l = await canvasToImageLayer(c, L.label, L.x, L.y);
      l.bone = L.boneId || null; l.mesh = meshToJSON(L.mesh); l.visible = L.visible !== false; l.opacity = L.opacity ?? 1; l.blend = L.blend || 'source-over';
      addLayer(scene, l, { into: arm.id }); created.push(l.id); layerIds[L.key] = l.id; n++; if (n % 3 === 0) await tick();
    }
    // 4) metadata agar template gerak & koreksi dapat dibuat lagi dari proyek (tanpa sesi)
    arm.autorig = { v: 1, ids: { ...plan.ids }, ctl: JSON.parse(JSON.stringify(plan.ctl)), H: round(plan.H, 2), facing: plan.facing || 'front', layerIds: { ...layerIds }, ignoredIds: [...ignoredIds], mode: plan.mode, createdAt: Date.now() };
    let styleInfo = null;
    if (plan.style && STYLES[plan.style]) {
      const st = STYLES[plan.style]; styleInfo = { id: st.id, render: false, look: null };
      if (opts.styleRender !== false) { App.project.settings.render = renderPresetFor(st.id); styleInfo.render = true; }
      if (opts.styleLook && st.look.length) {
        const adj = newLayer('adjustment', { name: uniqueName(scene, 'Look: ' + st.short), x: 0, y: 0 });
        adj.fx = st.look.filter((f) => FX[f.type]).map((f) => newFx(f.type, { ...defaultFxParams(f.type), ...f.params }));
        addLayer(scene, adj); created.push(adj.id); styleInfo.look = adj.id;
      }
      arm.autorig.style = st.id;
    }
    prog(1, 'Selesai');
    select([arm.id]); App.rigMode = 'pose'; commit('Auto Rigging: terapkan rig');
    return { armId: arm.id, layerIds, ignoredIds, placement: pl, style: styleInfo };
  } catch (e) { for (const id of created.reverse()) { try { removeLayer(scene, id); } catch { /* sudah terhapus */ } } touch(); throw e; }
}

/** armature hasil Auto Rig di scene aktif (punya metadata autorig) */
export const autorigArmatures = () => Object.values(sc().layers).filter((l) => l.kind === 'armature' && l.autorig);

/** hapus rig terpasang (armature + layer bagian + layer latar yang dibawa) — satu langkah undo */
export function removeApplied(armId) {
  const scene = sc(); const arm = scene.layers[armId]; if (!arm || arm.kind !== 'armature') return false; const ign = arm.autorig?.ignoredIds || [];
  removeLayer(scene, armId); for (const id of ign) if (scene.layers[id]) removeLayer(scene, id); App.sel.layers = []; select([]); commit('Auto Rigging: hapus rig terpasang'); return true;
}

/** template gerak langsung dari armature di proyek (tidak butuh sesi). Mengembalikan Action (belum ditambahkan). */
export function motionForArmature(arm, key, o = {}) {
  const m = arm?.autorig; if (!m) throw new Error('Armature ini bukan hasil Auto Rigging.'); const rig = arm.rig; const rest = {};
  for (const k of Object.keys(m.ctl)) { const c = rig.controllers.find((x) => x.id === m.ctl[k].ctl); if (c) rest[k] = { x: c.x, y: c.y }; }
  const byKey = (k) => { const hit = Object.entries(m.layerIds || {}).find(([sk]) => sk.split('#')[0] === k); const id = hit ? hit[1] : null; return id && sc().layers[id] ? id : null; };
  const ctx = { armId: arm.id, ids: m.ids, ctl: m.ctl, rest, H: m.H, facing: m.facing, eyes: { L: byKey('eye.L'), R: byKey('eye.R') }, mouth: byKey('mouth') };
  return motionToAction(buildMotion(key, ctx, { fps: App.project.settings.fps, ...o }), o.name);
}

/** tambahkan gerak sebagai Action baru (tidak menimpa aksi yang ada) dan aktifkan. */
export function addMotion(arm, key, o = {}) {
  const scene = sc(); const act = motionForArmature(arm, key, o); let name = act.name, i = 2; const names = new Set(scene.actions.map((a) => a.name)); while (names.has(name)) name = `${act.name} ${i++}`; act.name = name;
  scene.actions.push(act); scene.activeAction = act.id; if (act.length > scene.duration) { scene.duration = act.length; scene.range = [0, act.length - 1]; } App.frame = 0; App.rigMode = 'pose';
  commit('Auto Rigging: gerak ' + (MOTIONS[key]?.label || key)); return act;
}
