/**
 * KOPE STUDIO - rig.js  (Rigging engine, murni matematika - tidak menyentuh DOM)
 *
 * Model tulang (mirip Spine): tiap bone punya transform lokal (x,y,rot,sx,sy) relatif ke ORIGIN parent,
 * panjang `len` sepanjang sumbu +X lokal. Pose animasi = offset terhadap setup pose:
 *   b.<id>.r (derajat) | b.<id>.x | b.<id>.y | b.<id>.sx | b.<id>.sy (pengali)
 * FK: world = parentWorld * T(x,y) R(rot) S(sx,sy).  IK: 1 bone (aim), 2 bone (analitik), N bone (FABRIK).
 * IK/FK switching = campuran sudut lewat parameter `ik.<id>.mix` (0 = FK murni, 1 = IK murni, bisa di-keyframe).
 */
import { uid, M, rad, deg, clamp, lerp, angDiff } from '../core/util.js';

export function newBone(o = {}) {
  return Object.assign({ id: uid('b'), name: 'bone', parent: null, x: 0, y: 0, rot: 0, len: 60, sx: 1, sy: 1, color: '#7aa2ff', min: null, max: null, aim: null, copy: null, spring: { on: false, k: 0.22, d: 0.55, amt: 1 } }, o);
}
export function newIK(o = {}) { return Object.assign({ id: uid('ik'), name: 'IK', bones: [], target: null, mix: 1, bend: 1, enabled: true }, o); }
export function newController(o = {}) { return Object.assign({ id: uid('c'), name: 'Kontrol', type: 'point', x: 0, y: 0, v: 0, color: '#ff9f43', maps: [] }, o); }

const I = () => [1, 0, 0, 1, 0, 0];
const boneLocal = (l) => M.trs(l.x, l.y, l.rot, l.sx, l.sy);

/** urutkan ulang rig.order agar parent selalu sebelum child */
export function fixOrder(rig) {
  const B = rig.bones, seen = new Set(), out = [];
  const visit = (id) => { if (seen.has(id) || !B[id]) return; const p = B[id].parent; if (p && B[p]) visit(p); seen.add(id); out.push(id); };
  for (const id of rig.order) visit(id);
  for (const id in B) visit(id);
  rig.order = out;
}
export const boneChildren = (rig, id) => rig.order.filter((b) => rig.bones[b].parent === id);
export function boneDescendants(rig, id) {
  const out = []; const st = [id];
  while (st.length) { const c = st.pop(); for (const k of boneChildren(rig, c)) { out.push(k); st.push(k); } }
  return out;
}
export const isDescendant = (rig, id, anc) => { let p = rig.bones[id]?.parent; while (p) { if (p === anc) return true; p = rig.bones[p]?.parent; } return false; };

export function computeWorlds(rig, loc) {
  const W = {}, B = rig.bones;
  for (const id of rig.order) {
    const b = B[id]; if (!b) continue;
    const lm = boneLocal(loc[id]);
    W[id] = b.parent && W[b.parent] ? M.mul(W[b.parent], lm) : lm;
  }
  return W;
}
export function restLocals(rig) {
  const loc = {};
  for (const id of rig.order) { const b = rig.bones[id]; loc[id] = { x: b.x, y: b.y, rot: b.rot, sx: b.sx, sy: b.sy }; }
  return loc;
}
export const restWorlds = (rig) => computeWorlds(rig, restLocals(rig));

const parentWorldOf = (rig, W, id) => { const p = rig.bones[id].parent; return p && W[p] ? W[p] : I(); };

function setWorldAngle(rig, loc, W, id, wAng, mix) {
  const pw = parentWorldOf(rig, W, id);
  const s = M.det(pw) < 0 ? -1 : 1;
  const target = angDiff(M.angle(pw), deg(wAng)) * s;
  const fk = loc[id].rot;
  const des = fk + angDiff(fk, target);
  loc[id].rot = lerp(fk, des, mix);
  W[id] = M.mul(pw, boneLocal(loc[id]));
}

function clampLimits(rig, loc) {
  for (const id of rig.order) {
    const b = rig.bones[id]; const l = loc[id];
    if (b.min != null || b.max != null) {
      const rel = l.rot - b.rot; // relatif ke setup
      l.rot = b.rot + clamp(rel, b.min ?? -1e9, b.max ?? 1e9);
    }
  }
}

/** Solve rantai IK. Memodifikasi loc (rotasi) sesuai mix */
function solveIK(rig, loc, W, ik, T, mix) {
  const B = rig.bones;
  const chain = ik.bones.filter((id) => B[id]);
  const n = chain.length; if (!n) return;
  const P = [];
  for (const id of chain) P.push([W[id][4], W[id][5]]);
  const last = chain[n - 1];
  const sc = M.scaleOf(W[last])[0];
  const ax = Math.atan2(W[last][1], W[last][0]);
  P.push([P[n - 1][0] + Math.cos(ax) * B[last].len * sc, P[n - 1][1] + Math.sin(ax) * B[last].len * sc]);
  // offset (phi) antara sumbu bone dan arah segmen ke joint berikutnya (konstan terhadap rotasi)
  const phi = [];
  for (let i = 0; i < n; i++) {
    const seg = Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]);
    phi.push(i === n - 1 ? 0 : seg - Math.atan2(W[chain[i]][1], W[chain[i]][0]));
  }
  const root = P[0].slice();
  let theta = []; // sudut segmen dunia
  if (n === 1) {
    theta = [Math.atan2(T[1] - root[1], T[0] - root[0])];
  } else if (n === 2) {
    const l1 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
    const l2 = Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]);
    const dx = T[0] - root[0], dy = T[1] - root[1];
    const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const base = Math.atan2(dy, dx);
    const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const c = Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    const bend = ik.bend >= 0 ? 1 : -1;
    const t1 = base - bend * a;
    theta = [t1, t1 + bend * (Math.PI - c)];
  } else {
    const L = []; let total = 0;
    for (let i = 0; i < n; i++) { L.push(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])); total += L[i]; }
    const dist = Math.hypot(T[0] - root[0], T[1] - root[1]);
    if (dist >= total) {
      const u = [(T[0] - root[0]) / (dist || 1), (T[1] - root[1]) / (dist || 1)];
      for (let i = 0; i < n; i++) P[i + 1] = [P[i][0] + u[0] * L[i], P[i][1] + u[1] * L[i]];
    } else {
      for (let it = 0; it < 24; it++) {
        P[n] = T.slice();
        for (let i = n - 1; i >= 0; i--) { const dx = P[i][0] - P[i + 1][0], dy = P[i][1] - P[i + 1][1], d = Math.hypot(dx, dy) || 1; P[i] = [P[i + 1][0] + (dx / d) * L[i], P[i + 1][1] + (dy / d) * L[i]]; }
        P[0] = root.slice();
        for (let i = 0; i < n; i++) { const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], d = Math.hypot(dx, dy) || 1; P[i + 1] = [P[i][0] + (dx / d) * L[i], P[i][1] + (dy / d) * L[i]]; }
        if (Math.hypot(P[n][0] - T[0], P[n][1] - T[1]) < 0.01) break;
      }
    }
    for (let i = 0; i < n; i++) theta.push(Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]));
  }
  for (let i = 0; i < n; i++) setWorldAngle(rig, loc, W, chain[i], theta[i] - phi[i], mix);
}

/**
 * Hitung pose penuh.
 * @param A fungsi (suffix, default) => nilai teranimasi untuk armature ini (mis. A('b.xyz.r',0))
 * @returns {{world, rest, skin, loc, ctl}} semua matriks di ruang armature
 */
export function solvePose(rig, A = (k, d) => d) {
  const B = rig.bones;
  const loc = {};
  for (const id of rig.order) {
    const b = B[id];
    loc[id] = { x: b.x + A(`b.${id}.x`, 0), y: b.y + A(`b.${id}.y`, 0), rot: b.rot + A(`b.${id}.r`, 0), sx: b.sx * A(`b.${id}.sx`, 1), sy: b.sy * A(`b.${id}.sy`, 1) };
  }
  const ctl = {};
  for (const c of rig.controllers) {
    ctl[c.id] = { x: A(`c.${c.id}.x`, c.x), y: A(`c.${c.id}.y`, c.y), v: A(`c.${c.id}.v`, c.v || 0) };
    if (c.type === 'slider') {
      for (const m of c.maps || []) {
        const l = loc[m.bone]; if (!l) continue; const val = lerp(m.a, m.b, ctl[c.id].v);
        if (m.prop === 'sx' || m.prop === 'sy') l[m.prop] *= val; else if (m.prop === 'r') l.rot += val; else l[m.prop] += val;
      }
    }
  }
  clampLimits(rig, loc);
  let W = computeWorlds(rig, loc);
  for (const ik of rig.iks) {
    if (!ik.enabled) continue;
    const mix = clamp(A(`ik.${ik.id}.mix`, ik.mix), 0, 1);
    const tc = ctl[ik.target]; if (!tc || mix < 0.001) continue;
    solveIK(rig, loc, W, ik, [tc.x, tc.y], mix);
    clampLimits(rig, loc);
    W = computeWorlds(rig, loc);
  }
  // constraint per-bone: aim & copy rotation
  for (const id of rig.order) {
    const b = B[id];
    if (b.aim && ctl[b.aim.ctl]) {
      const t = ctl[b.aim.ctl]; setWorldAngle(rig, loc, W, id, Math.atan2(t.y - W[id][5], t.x - W[id][4]) + rad(b.aim.offset || 0), b.aim.mix ?? 1);
      W = computeWorlds(rig, loc);
    }
    if (b.copy && W[b.copy.bone]) {
      setWorldAngle(rig, loc, W, id, rad(M.angle(W[b.copy.bone]) + (b.copy.offset || 0)), b.copy.mix ?? 1);
      W = computeWorlds(rig, loc);
    }
  }
  const rest = restWorlds(rig);
  const skin = {};
  for (const id of rig.order) skin[id] = M.mul(W[id], M.inv(rest[id]));
  return { world: W, rest, skin, loc, ctl };
}

// ---------- operasi struktur ----------
export function addBone(rig, o = {}) {
  const b = newBone(o);
  rig.bones[b.id] = b; rig.order.push(b.id); fixOrder(rig);
  return b;
}
/** buat bone dari titik kepala->ekor dalam ruang armature (rest). parent opsional (anak ditempatkan relatif ke origin parent) */
export function addBoneWorld(rig, head, tail, parentId = null, name = 'bone') {
  const rest = restWorlds(rig);
  const pw = parentId && rest[parentId] ? rest[parentId] : I();
  const inv = M.inv(pw);
  const [lx, ly] = M.pt(inv, head[0], head[1]);
  const tl = M.pt(inv, tail[0], tail[1]);
  const rot = deg(Math.atan2(tl[1] - ly, tl[0] - lx));
  const len = Math.max(4, Math.hypot(tl[0] - lx, tl[1] - ly));
  return addBone(rig, { name, parent: parentId, x: lx, y: ly, rot, len });
}
/** jadikan setup lokal dari matriks world rest (dipakai reparent/mirror) */
export function setBoneFromWorld(rig, boneId, worldM) {
  const rest = restWorlds(rig); const b = rig.bones[boneId];
  const pw = b.parent && rest[b.parent] ? rest[b.parent] : I();
  const lm = M.mul(M.inv(pw), worldM); const d = M.decompose(lm);
  b.x = d.x; b.y = d.y; b.rot = d.rot; b.sx = d.sx; b.sy = d.sy;
}
export function reparent(rig, boneId, newParent) {
  if (newParent === boneId || (newParent && isDescendant(rig, newParent, boneId))) return false;
  const rest = restWorlds(rig); const wm = rest[boneId];
  const kids = boneChildren(rig, boneId).map((k) => [k, rest[k]]);
  rig.bones[boneId].parent = newParent || null; fixOrder(rig);
  setBoneFromWorld(rig, boneId, wm);
  for (const [k, kw] of kids) setBoneFromWorld(rig, k, kw);
  return true;
}
/** hapus bone; anak naik ke parent (rest dipertahankan). Mengembalikan id parent pengganti */
export function removeBone(rig, id) {
  const b = rig.bones[id]; if (!b) return null;
  const rest = restWorlds(rig);
  const kids = boneChildren(rig, id);
  for (const k of kids) rig.bones[k].parent = b.parent;
  delete rig.bones[id]; rig.order = rig.order.filter((x) => x !== id); fixOrder(rig);
  for (const k of kids) setBoneFromWorld(rig, k, rest[k]);
  for (const ik of rig.iks) ik.bones = ik.bones.filter((x) => x !== id);
  rig.iks = rig.iks.filter((ik) => ik.bones.length);
  for (const k in rig.bones) { const bb = rig.bones[k]; if (bb.copy?.bone === id) bb.copy = null; }
  for (const c of rig.controllers) c.maps = (c.maps || []).filter((m) => m.bone !== id);
  return b.parent;
}
const NAME_SWAPS = [[/\.L$/, '.R'], [/\.R$/, '.L'], [/_L$/, '_R'], [/_R$/, '_L'], [/Left/, 'Right'], [/Right/, 'Left'], [/left/, 'right'], [/right/, 'left'], [/Kiri/, 'Kanan'], [/Kanan/, 'Kiri']];
export function mirrorName(n) {
  for (const [re, rep] of NAME_SWAPS) if (re.test(n)) return n.replace(re, rep);
  return n + '.mirror';
}
/**
 * Mirror bone (subtree) terhadap sumbu vertikal x=axisX (ruang armature). Mengembalikan map id lama->baru.
 */
export function mirrorBones(rig, ids, axisX = null, withIK = true) {
  const rest = restWorlds(rig);
  const set = new Set(ids); for (const id of ids) for (const d of boneDescendants(rig, id)) set.add(d);
  const list = rig.order.filter((id) => set.has(id));
  if (axisX == null) { const r = list[0]; let root = r; while (rig.bones[root].parent && rig.bones[rig.bones[root].parent]) root = rig.bones[root].parent; axisX = rest[root][4]; }
  const map = {};
  for (const id of list) {
    const b = rig.bones[id]; const w = rest[id];
    // refleksi horizontal: x' = 2a - x ; sumbu x lokal berbalik, sumbu y tetap
    const mir = [-w[0], w[1], -w[2], w[3], 2 * axisX - w[4], w[5]];
    const nb = newBone({ ...JSON.parse(JSON.stringify(b)), id: uid('b'), name: mirrorName(b.name) });
    nb.parent = set.has(b.parent) ? map[b.parent] : b.parent;
    map[id] = nb.id; rig.bones[nb.id] = nb; rig.order.push(nb.id); fixOrder(rig);
    nb.min = b.max != null ? -b.max : null; nb.max = b.min != null ? -b.min : null;
    // matriks mirror berdeterminan negatif -> koreksi dengan sy=-1 agar dekomposisi valid
    const fixed = M.mul(mir, M.scale(1, -1));
    setBoneFromWorld(rig, nb.id, fixed);
    const l = rig.bones[nb.id]; l.sy = -l.sy; // kembalikan flip agar gambar ikut tercermin
  }
  if (withIK) for (const ik of [...rig.iks]) {
    if (ik.bones.every((b) => map[b])) {
      const tc = rig.controllers.find((c) => c.id === ik.target);
      let nt = null;
      if (tc) { const c2 = newController({ ...JSON.parse(JSON.stringify(tc)), id: uid('c'), name: mirrorName(tc.name), x: 2 * axisX - tc.x }); rig.controllers.push(c2); nt = c2.id; }
      rig.iks.push(newIK({ name: mirrorName(ik.name), bones: ik.bones.map((b) => map[b]), target: nt, mix: ik.mix, bend: -ik.bend }));
    }
  }
  return map;
}
export function duplicateBones(rig, ids) {
  const set = new Set(ids); for (const id of ids) for (const d of boneDescendants(rig, id)) set.add(d);
  const list = rig.order.filter((id) => set.has(id)); const map = {};
  for (const id of list) {
    const b = rig.bones[id]; const nb = { ...JSON.parse(JSON.stringify(b)), id: uid('b'), name: b.name + '.copy' };
    nb.parent = set.has(b.parent) ? map[b.parent] : b.parent;
    nb.x += set.has(b.parent) ? 0 : 20; nb.y += set.has(b.parent) ? 0 : 20;
    map[id] = nb.id; rig.bones[nb.id] = nb; rig.order.push(nb.id);
  }
  fixOrder(rig);
  return map;
}
/** Titik ujung bone (world rest/pose) */
export const boneTip = (W, b) => M.pt(W, b.len, 0);

// ---------- Preset ----------
export const RIG_PRESET_LIST = [
  { key: 'humanoid', name: 'Humanoid (IK tangan & kaki)' },
  { key: 'quadruped', name: 'Berkaki empat' },
  { key: 'arm', name: 'Lengan 3 tulang + IK' },
  { key: 'tail', name: 'Ekor 6 tulang (secondary motion)' },
];

/** Bangun humanoid dengan posisi anak = ujung parent (lebih akurat dari spec statis) */
export function buildHumanoid(rig, s = 1, ox = 0, oy = 0) {
  const ids = {};
  const mk = (name, parent, ang, len, head) => {
    const pw = parent ? restWorlds(rig)[ids[parent]] : null;
    const h = head || (pw ? M.pt(pw, rig.bones[ids[parent]].len, 0) : [0, 0]);
    const t = [h[0] + Math.cos(rad(ang)) * len * s, h[1] + Math.sin(rad(ang)) * len * s];
    ids[name] = addBoneWorld(rig, h, t, parent ? ids[parent] : null, name).id;
  };
  mk('hip', null, -90, 28, [ox, oy]); mk('spine', 'hip', -90, 60); mk('chest', 'spine', -90, 55); mk('neck', 'chest', -90, 22); mk('head', 'neck', -90, 58);
  const sh = (side, sg) => {
    const cw = restWorlds(rig)[ids.chest]; const top = M.pt(cw, rig.bones[ids.chest].len * 0.92, 0);
    mk('upperArm.' + side, 'chest', 90 - sg * 14, 68, [top[0] + sg * 18 * s, top[1]]);
    mk('foreArm.' + side, 'upperArm.' + side, 90 - sg * 10, 62); mk('hand.' + side, 'foreArm.' + side, 90 - sg * 8, 28);
  };
  sh('L', 1); sh('R', -1);
  const lg = (side, sg) => {
    const hw = restWorlds(rig)[ids.hip]; const o = M.pt(hw, 0, 0);
    mk('thigh.' + side, 'hip', 90 + sg * 2, 88, [o[0] + sg * 14 * s, o[1]]);
    mk('shin.' + side, 'thigh.' + side, 90 - sg * 2, 84); mk('foot.' + side, 'shin.' + side, sg > 0 ? 0 : 180, 36);
  };
  lg('L', 1); lg('R', -1);
  return ids;
}
function addIKFor(rig, names, ids, ctlName, bend = 1) {
  const W = restWorlds(rig); const last = ids[names[names.length - 1]];
  const tip = M.pt(W[last], rig.bones[last].len, 0);
  const c = newController({ name: ctlName, x: tip[0], y: tip[1] }); rig.controllers.push(c);
  const ik = newIK({ name: 'IK ' + ctlName, bones: names.map((n) => ids[n]), target: c.id, mix: 1, bend }); rig.iks.push(ik);
  return ik;
}
export function applyPreset(rig, key, s = 1) {
  const R = rig; let ids = {};
  if (key === 'humanoid') {
    ids = buildHumanoid(R, s);
    addIKFor(R, ['upperArm.L', 'foreArm.L'], ids, 'Kontrol Tangan.L', 1); addIKFor(R, ['upperArm.R', 'foreArm.R'], ids, 'Kontrol Tangan.R', -1);
    addIKFor(R, ['thigh.L', 'shin.L'], ids, 'Kontrol Kaki.L', -1); addIKFor(R, ['thigh.R', 'shin.R'], ids, 'Kontrol Kaki.R', 1);
    for (const n of ['foreArm.L', 'foreArm.R']) { R.bones[ids[n]].min = -5; R.bones[ids[n]].max = 150; }
  } else if (key === 'tail') {
    let prev = null; for (let i = 0; i < 6; i++) { const b = prev ? addBone(R, { name: 'tail.' + (i + 1), parent: prev.id, x: prev.len, y: 0, rot: 0, len: 40 * s }) : addBone(R, { name: 'tail.1', x: 0, y: 0, rot: 180, len: 40 * s }); if (i > 0) { b.spring.on = true; b.spring.k = 0.18; b.spring.d = 0.5; } ids['tail.' + (i + 1)] = b.id; prev = b; }
  } else if (key === 'arm') {
    const a = addBone(R, { name: 'upper', x: 0, y: 0, rot: 20, len: 90 * s }); const b = addBone(R, { name: 'lower', parent: a.id, x: a.len, y: 0, rot: 10, len: 80 * s }); const c = addBone(R, { name: 'hand', parent: b.id, x: b.len, y: 0, rot: 0, len: 30 * s });
    ids = { upper: a.id, lower: b.id, hand: c.id }; addIKFor(R, ['upper', 'lower'], ids, 'Kontrol IK', 1);
  } else if (key === 'quadruped') {
    const sp = addBoneWorld(R, [-70 * s, 0], [70 * s, 0], null, 'spine'); ids.spine = sp.id;
    const neck = addBoneWorld(R, [70 * s, 0], [110 * s, -35 * s], sp.id, 'neck'); const head = addBoneWorld(R, [110 * s, -35 * s], [160 * s, -35 * s], neck.id, 'head');
    for (const [nm, x] of [['front', 60], ['back', -60]]) for (const sd of ['L', 'R']) {
      const off = sd === 'L' ? 8 : -8; const t = addBoneWorld(R, [x * s + off, 0], [x * s + off, 60 * s], sp.id, `${nm}Thigh.${sd}`); const sh = addBoneWorld(R, [x * s + off, 60 * s], [x * s + off, 115 * s], t.id, `${nm}Shin.${sd}`); addBoneWorld(R, [x * s + off, 115 * s], [x * s + off + 20 * s, 115 * s], sh.id, `${nm}Paw.${sd}`);
    }
    const tl = addBoneWorld(R, [-70 * s, 0], [-120 * s, -25 * s], sp.id, 'tail.1'); addBoneWorld(R, [-120 * s, -25 * s], [-170 * s, -10 * s], tl.id, 'tail.2'); ids.head = head.id;
  }
  fixOrder(R);
  return ids;
}
export function cloneRig(rig) { return JSON.parse(JSON.stringify(rig)); }

// ---------- Deformasi mesh ----------
/**
 * Hitung posisi vertex ter-deformasi (ruang armature) = pins -> transform lokal layer -> skinning LBS.
 * @param Lm matriks lokal layer (pada saat ini)
 * @param pins [{x,y,dx,dy}] pin dengan displacement saat ini (ruang lokal layer)
 */
export function deformMesh(mesh, Lm, skin, pins, pinRadius = 120) {
  const v = mesh.v, n = v.length >> 1, out = new Float32Array(v.length), W = mesh.w;
  const kz = 1 / (pinRadius * pinRadius);
  for (let i = 0; i < n; i++) {
    let x = v[2 * i], y = v[2 * i + 1];
    if (pins && pins.length) {
      let sw = 0, sx = 0, sy = 0;
      for (const p of pins) { const dx = x - p.x, dy = y - p.y, k = 1 / (dx * dx + dy * dy + 1); sw += k; sx += k * p.dx; sy += k * p.dy; }
      const den = sw + kz; x += sx / den; y += sy / den;
    }
    const px = Lm[0] * x + Lm[2] * y + Lm[4], py = Lm[1] * x + Lm[3] * y + Lm[5];
    const w = W && W[i];
    if (!w || !w.length || !skin) { out[2 * i] = px; out[2 * i + 1] = py; continue; }
    let ax = 0, ay = 0, tot = 0;
    for (let k = 0; k < w.length; k += 2) {
      const S = skin[w[k]]; if (!S) continue; const wt = w[k + 1];
      ax += wt * (S[0] * px + S[2] * py + S[4]); ay += wt * (S[1] * px + S[3] * py + S[5]); tot += wt;
    }
    if (tot < 1) { ax += (1 - tot) * px; ay += (1 - tot) * py; }
    out[2 * i] = ax; out[2 * i + 1] = ay;
  }
  return out;
}
