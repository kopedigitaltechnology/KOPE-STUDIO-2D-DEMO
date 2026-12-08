/**
 * KOPE STUDIO - layers.js : Layer engine.
 * Pohon layer (grup bersarang, armature), transform dunia (xform) + operasi: tambah/hapus/duplikat/grup/ungroup/pindah/parent.
 */
import { uid, M, clone, deg } from '../core/util.js';
import { safeName } from '../security/sanitize.js';
import { isContainer, isBitmapKind, newLayer } from '../core/model.js';
import { solvePose, deformMesh } from './rig.js';
import { shapeBounds, pointInShape, distToShape } from './paths.js';

// ---------- pohon ----------
export function buildTree(scene) {
  const parentOf = new Map(), order = [];
  const visit = (ids, cont) => {
    for (const id of ids) { const l = scene.layers[id]; if (!l) continue; parentOf.set(id, cont); order.push(id); if (isContainer(l)) visit(l.children, id); }
  };
  visit(scene.root, null);
  return { parentOf, order };
}
export function containerArray(scene, id) {
  if (scene.root.includes(id)) return { arr: scene.root, cont: null };
  for (const k in scene.layers) { const l = scene.layers[k]; if (isContainer(l) && l.children.includes(id)) return { arr: l.children, cont: l.id }; }
  return null;
}
export function isAncestor(scene, anc, id) { // apakah anc adalah leluhur (container) dari id
  const t = buildTree(scene); let p = t.parentOf.get(id);
  while (p) { if (p === anc) return true; p = t.parentOf.get(p); }
  return false;
}
/** daftar datar untuk outliner (atas -> bawah) */
export function flatList(scene, openMap = null) {
  const out = [];
  const visit = (ids, depth, parentId) => {
    for (let i = ids.length - 1; i >= 0; i--) {
      const l = scene.layers[ids[i]]; if (!l) continue;
      out.push({ id: l.id, layer: l, depth, parentId, index: i });
      if (isContainer(l) && (openMap ? openMap[l.id] !== false : l.open !== false)) visit(l.children, depth + 1, l.id);
    }
  };
  visit(scene.root, 0, null);
  return out;
}
export function uniqueName(scene, base) {
  base = safeName(base) || 'Layer'; // nama dari berkas luar (PSD/SVG/nama berkas) dibersihkan dari karakter kontrol/pengecoh arah
  const names = new Set(Object.values(scene.layers).map((l) => l.name));
  if (!names.has(base)) return base;
  let i = 2; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`;
}

// ---------- transform ----------
export function layerLocal(l, val) {
  const m = M.trs(val('x'), val('y'), val('rot'), val('sx'), val('sy'), val('skew'));
  return (l.pivot.x || l.pivot.y) ? M.mul(m, M.translate(-l.pivot.x, -l.pivot.y)) : m;
}
/** kamera: {F, Fp(p)} : F = matriks world->frame; Fp = untuk parallax p */
export function makeXform(scene, anim = null, cam = null) {
  const tree = buildTree(scene), L = scene.layers;
  const val = (l, p) => { if (anim) { const v = anim[l.id + '.' + p]; if (v !== undefined) return v; } return l[p]; };
  const locC = new Map(), worldC = new Map(), poseC = new Map(), spaceC = new Map();
  const xf = {
    tree, val,
    local(id) { let m = locC.get(id); if (!m) { const l = L[id]; m = layerLocal(l, (p) => val(l, p)); locC.set(id, m); } return m; },
    pose(armId) {
      let p = poseC.get(armId);
      if (!p) { const a = L[armId]; p = solvePose(a.rig, (s, d) => (anim ? (anim[armId + '.' + s] ?? d) : d)); poseC.set(armId, p); }
      return p;
    },
    isRigged(l) { const c = tree.parentOf.get(l.id); return !!(c && L[c]?.kind === 'armature' && !l.parent && (l.bone || l.mesh)); },
    /** matriks ruang tempat layer berada (induk transform) */
    space(id) {
      let m = spaceC.get(id); if (m) return m;
      const l = L[id]; const pid = l.parent && L[l.parent] ? l.parent : tree.parentOf.get(id);
      if (pid) m = xf.childBase(pid);
      else if (cam && l.parallax !== 1 && l.parallax != null) m = M.mul(M.inv(cam.F), cam.Fp(l.parallax));
      else m = M.ident();
      spaceC.set(id, m); return m;
    },
    childBase(pid) { const p = L[pid]; const w = xf.world(pid); return (p.anchor.x || p.anchor.y) ? M.mul(w, M.translate(p.anchor.x, p.anchor.y)) : w; },
    world(id) {
      let m = worldC.get(id); if (m) return m;
      const l = L[id]; const sp = xf.space(id);
      if (xf.isRigged(l) && l.bone && !l.mesh) { const P = xf.pose(tree.parentOf.get(id)); const S = P.skin[l.bone]; m = M.mul(sp, S ? M.mul(S, xf.local(id)) : xf.local(id)); }
      else m = M.mul(sp, xf.local(id));
      worldC.set(id, m); return m;
    },
    /** posisi vertex mesh ter-deformasi dalam ruang `space(id)` */
    meshVerts(id, meshOverride) {
      const l = L[id], m = meshOverride || l.mesh; const arm = tree.parentOf.get(id);
      const P = (L[arm]?.kind === 'armature' && !l.parent) ? xf.pose(arm) : null;
      const pins = (m.pins || []).map((p) => ({ x: p.x, y: p.y, dx: anim ? (anim[`${id}.pin.${p.id}.x`] ?? 0) : 0, dy: anim ? (anim[`${id}.pin.${p.id}.y`] ?? 0) : 0 }));
      return deformMesh(m, xf.local(id), P && P.skin, pins, m.pinRadius || Math.max(60, Math.hypot(l.w || 200, l.h || 200) * 0.35));
    },
  };
  return xf;
}

// ---------- bounds & hit-test ----------
let _mctx = null;
export function textBlock(l) {
  _mctx = _mctx || document.createElement('canvas').getContext('2d');
  _mctx.font = `${l.italic ? 'italic ' : ''}${l.weight} ${l.size}px ${l.font}`;
  const lines = String(l.text).split('\n'); let w = 1; for (const s of lines) w = Math.max(w, _mctx.measureText(s).width);
  const lh = l.size * l.lineHeight; return { lines, w, h: lines.length * lh, lh };
}
export function layerBounds(l) {
  switch (l.kind) {
    case 'image': case 'raster': return { x: 0, y: 0, w: l.w || 1, h: l.h || 1 };
    case 'vector': {
      let r = null;
      for (const s of l.shapes) { const b = shapeBounds(s); if (!b) continue; if (!r) r = { ...b }; else { const x1 = Math.max(r.x + r.w, b.x + b.w), y1 = Math.max(r.y + r.h, b.y + b.h); r.x = Math.min(r.x, b.x); r.y = Math.min(r.y, b.y); r.w = x1 - r.x; r.h = y1 - r.y; } }
      return r || { x: -20, y: -20, w: 40, h: 40 };
    }
    case 'text': { const t = textBlock(l); const x = l.align === 'left' ? 0 : l.align === 'right' ? -t.w : -t.w / 2; return { x, y: -t.h / 2, w: t.w, h: t.h }; }
    case 'particles': return { x: -60, y: -60, w: 120, h: 120 };
    case 'null': return { x: -15, y: -15, w: 30, h: 30 };
    default: return null;
  }
}
const _pc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
let _pctx = null;
export function alphaAt(src, x, y) {
  if (!_pc) return 255; if (!_pctx) { _pc.width = _pc.height = 1; _pctx = _pc.getContext('2d', { willReadFrequently: true }); }
  _pctx.clearRect(0, 0, 1, 1);
  try { _pctx.drawImage(src, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1); return _pctx.getImageData(0, 0, 1, 1).data[3]; } catch { return 255; }
}
/** world quad (4 titik) dari rect lokal */
export function worldQuad(m, r) { return [M.pt(m, r.x, r.y), M.pt(m, r.x + r.w, r.y), M.pt(m, r.x + r.w, r.y + r.h), M.pt(m, r.x, r.y + r.h)]; }
const inTri = (px, py, a, b, c) => {
  const d1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]), d2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]), d3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
export function hitLayer(scene, xf, drawableOf, l, wx, wy) {
  if (l.mesh && l.mesh.v && isBitmapKind(l)) {
    const sp = xf.space(l.id), inv = M.inv(sp), [px, py] = M.pt(inv, wx, wy); const v = xf.meshVerts(l.id), t = l.mesh.t;
    for (let i = 0; i < t.length; i += 3) { const a = [v[2 * t[i]], v[2 * t[i] + 1]], b = [v[2 * t[i + 1]], v[2 * t[i + 1] + 1]], c = [v[2 * t[i + 2]], v[2 * t[i + 2] + 1]]; if (inTri(px, py, a, b, c)) return true; }
    return false;
  }
  const inv = M.inv(xf.world(l.id)); const [lx, ly] = M.pt(inv, wx, wy);
  const b = layerBounds(l); if (!b) return false;
  if (lx < b.x || ly < b.y || lx > b.x + b.w || ly > b.y + b.h) return false;
  if (isBitmapKind(l)) { const d = drawableOf(l); return d ? alphaAt(d, lx, ly) > 12 : true; }
  if (l.kind === 'vector') return l.shapes.some((s) => (s.fill && s.fill.type !== 'none' && s.closed && pointInShape(s, lx, ly)) || distToShape(s, lx, ly) <= Math.max(6, (s.stroke?.width || 0) / 2 + 3));
  return true;
}
export function hitTest(scene, xf, drawableOf, wx, wy) {
  const o = xf.tree.order;
  for (let i = o.length - 1; i >= 0; i--) {
    const l = scene.layers[o[i]];
    if (!l.visible || l.locked || isContainer(l) || l.kind === 'adjustment') continue;
    if (hiddenByAncestor(scene, xf.tree, l.id)) continue;
    if (hitLayer(scene, xf, drawableOf, l, wx, wy)) return l.id;
  }
  return null;
}
export function hiddenByAncestor(scene, tree, id) {
  let p = tree.parentOf.get(id);
  while (p) { const c = scene.layers[p]; if (!c.visible || c.locked) return true; p = tree.parentOf.get(p); }
  return false;
}
/** bbox dunia (axis-aligned) dari layer atau subtree-nya */
export function worldBBox(scene, xf, id) {
  const l = scene.layers[id]; let pts = [];
  const add = (lay) => {
    if (isContainer(lay)) { for (const c of lay.children) if (scene.layers[c]) add(scene.layers[c]); return; }
    const b = layerBounds(lay); if (!b) return;
    if (lay.mesh && lay.mesh.v) { const v = xf.meshVerts(lay.id), sp = xf.space(lay.id); for (let i = 0; i < v.length; i += 2) pts.push(M.pt(sp, v[i], v[i + 1])); }
    else pts.push(...worldQuad(xf.world(lay.id), b));
  };
  add(l);
  if (!pts.length) { const w = xf.world(id); return { x: w[4] - 10, y: w[5] - 10, w: 20, h: 20, empty: true }; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------- operasi ----------
export function addLayer(scene, layer, { into = null, index = null } = {}) {
  scene.layers[layer.id] = layer;
  const arr = into && scene.layers[into] && isContainer(scene.layers[into]) ? scene.layers[into].children : scene.root;
  if (index == null || index > arr.length) arr.push(layer.id); else arr.splice(Math.max(0, index), 0, layer.id);
  return layer;
}
export function subtreeIds(scene, id) {
  const out = [id]; const l = scene.layers[id];
  if (l && isContainer(l)) for (const c of l.children) out.push(...subtreeIds(scene, c));
  return out;
}
export function setLocalFromMatrix(l, Lm) {
  const trs = (l.pivot.x || l.pivot.y) ? M.mul(Lm, M.translate(l.pivot.x, l.pivot.y)) : Lm;
  const d = M.decompose(trs); l.x = d.x; l.y = d.y; l.rot = d.rot; l.sx = d.sx; l.sy = d.sy; l.skew = 0;
}
/** ubah parent transform (id parent atau null) dengan mempertahankan posisi dunia */
export function setParentLink(scene, id, parentId) {
  const l = scene.layers[id]; if (!l) return false;
  if (parentId) { let p = scene.layers[parentId]; while (p) { if (p.id === id) return false; p = p.parent ? scene.layers[p.parent] : null; } if (isAncestor(scene, id, parentId)) return false; }
  const xf = makeXform(scene); const W = xf.world(id);
  l.parent = parentId || null;
  const xf2 = makeXform(scene);
  setLocalFromMatrix(l, M.mul(M.inv(xf2.space(id)), W));
  return true;
}
export function removeLayer(scene, id) {
  const ids = subtreeIds(scene, id); const set = new Set(ids);
  // lepas parent link anak lain (pertahankan posisi)
  for (const k in scene.layers) { const o = scene.layers[k]; if (!set.has(k) && o.parent && set.has(o.parent)) setParentLink(scene, k, null); }
  const loc = containerArray(scene, id); if (loc) loc.arr.splice(loc.arr.indexOf(id), 1);
  for (const rid of ids) delete scene.layers[rid];
  for (const k in scene.layers) { const o = scene.layers[k]; if (o.matte && set.has(o.matte.layer)) { o.matte = null; } if (o.mask?.layer && set.has(o.mask.layer)) o.mask = null; }
  if (scene.camera.follow && set.has(scene.camera.follow)) scene.camera.follow = null;
  for (const a of scene.actions) for (const p of Object.keys(a.tracks)) if (set.has(p.split('.')[0])) delete a.tracks[p];
  return ids;
}
function remapTrackPath(path, idMap, fxMap) {
  const parts = path.split('.'); const nid = idMap[parts[0]]; if (!nid) return null;
  parts[0] = nid; if (parts[1] === 'fx' && fxMap[parts[2]]) parts[2] = fxMap[parts[2]];
  return parts.join('.');
}
export function duplicateLayer(scene, id, { into, index } = {}) {
  const idMap = {}, fxMap = {};
  const cp = (oid) => {
    const o = scene.layers[oid]; const n = clone(o); n.id = uid('l'); idMap[oid] = n.id;
    n.name = uniqueName(scene, o.name.replace(/ \d+$/, '') + ' copy');
    for (const f of n.fx || []) { const nf = uid('fx'); fxMap[f.id] = nf; f.id = nf; }
    for (const s of n.shapes || []) s.id = uid('sh');
    if (isContainer(n)) n.children = o.children.map(cp);
    scene.layers[n.id] = n; return n.id;
  };
  const nid = cp(id);
  for (const k of Object.values(idMap)) { const n = scene.layers[k]; if (n.parent && idMap[n.parent]) n.parent = idMap[n.parent]; if (n.matte && idMap[n.matte.layer]) n.matte.layer = idMap[n.matte.layer]; }
  for (const a of scene.actions) for (const p of Object.keys(a.tracks)) { const np = remapTrackPath(p, idMap, fxMap); if (np) a.tracks[np] = clone(a.tracks[p]); }
  const loc = containerArray(scene, id);
  const arr = into !== undefined ? (into ? scene.layers[into].children : scene.root) : loc.arr;
  const at = index != null ? index : (into !== undefined ? arr.length : loc.arr.indexOf(id) + 1);
  arr.splice(at, 0, nid);
  return nid;
}
export function groupLayers(scene, ids, name = 'Grup') {
  ids = ids.filter((i) => scene.layers[i]); if (!ids.length) return null;
  const tree = buildTree(scene);
  ids.sort((a, b) => tree.order.indexOf(a) - tree.order.indexOf(b));
  const first = containerArray(scene, ids[0]);
  const g = newLayer('group', { name: uniqueName(scene, name) });
  const at = Math.max(...ids.filter((i) => containerArray(scene, i)?.arr === first.arr).map((i) => first.arr.indexOf(i)));
  // posisi dunia dipertahankan: grup identitas, jadi cukup kompensasi bila layer berasal dari container lain
  const xf = makeXform(scene); const worlds = ids.map((i) => xf.world(i));
  scene.layers[g.id] = g;
  const gi = Math.min(first.arr.length, at + 1);
  first.arr.splice(gi, 0, g.id);
  ids.forEach((i, k) => {
    const loc = containerArray(scene, i); loc.arr.splice(loc.arr.indexOf(i), 1); g.children.push(i);
  });
  const xf2 = makeXform(scene);
  ids.forEach((i, k) => { const l = scene.layers[i]; if (!l.parent) setLocalFromMatrix(l, M.mul(M.inv(xf2.space(i)), worlds[k])); });
  return g.id;
}
export function ungroupLayer(scene, id) {
  const g = scene.layers[id]; if (!g || g.kind !== 'group') return [];
  const loc = containerArray(scene, id); const xf = makeXform(scene);
  const kids = g.children.slice(); const worlds = kids.map((k) => xf.world(k));
  const at = loc.arr.indexOf(id);
  loc.arr.splice(at, 1, ...kids);
  for (const k of Object.keys(scene.layers)) { const o = scene.layers[k]; if (o.parent === id) o.parent = null; }
  g.children = [];
  const gworld = xf.world(id); delete scene.layers[id];
  for (const a of scene.actions) for (const p of Object.keys(a.tracks)) if (p.startsWith(id + '.')) delete a.tracks[p];
  const xf2 = makeXform(scene);
  kids.forEach((k, i) => { const l = scene.layers[k]; setLocalFromMatrix(l, M.mul(M.inv(xf2.space(k)), worlds[i])); });
  return kids;
}
/** pindahkan layer ke container (null=root) pada indeks; posisi dunia dipertahankan */
export function moveLayer(scene, id, intoId, index) {
  const l = scene.layers[id]; if (!l) return false;
  if (intoId) { const c = scene.layers[intoId]; if (!c || !isContainer(c) || intoId === id || isAncestor(scene, id, intoId)) return false; }
  const xf = makeXform(scene); const W = xf.world(id);
  const loc = containerArray(scene, id); const from = loc.arr; const fi = from.indexOf(id); from.splice(fi, 1);
  const arr = intoId ? scene.layers[intoId].children : scene.root;
  let idx = index == null ? arr.length : index; if (arr === from && fi < idx) idx--; // koreksi setelah pencabutan
  arr.splice(Math.max(0, Math.min(arr.length, idx)), 0, id);
  if (loc.cont !== intoId && !l.parent) { const xf2 = makeXform(scene); setLocalFromMatrix(l, M.mul(M.inv(xf2.space(id)), W)); }
  if (l.bone && scene.layers[intoId]?.kind !== 'armature') { l.bone = null; l.mesh = null; }
  return true;
}
/** geser urutan dalam container; dir=+1 naik (ke depan), -1 turun */
export function nudgeLayer(scene, id, dir) {
  const loc = containerArray(scene, id); if (!loc) return;
  const i = loc.arr.indexOf(id), j = i + dir; if (j < 0 || j >= loc.arr.length) return;
  loc.arr.splice(i, 1); loc.arr.splice(j, 0, id);
}
export const armatureOf = (scene, id) => { const t = buildTree(scene); let p = t.parentOf.get(id); while (p) { if (scene.layers[p].kind === 'armature') return scene.layers[p]; p = t.parentOf.get(p); } return null; };
