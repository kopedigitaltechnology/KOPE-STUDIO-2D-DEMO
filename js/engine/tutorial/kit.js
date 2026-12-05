/**
 * KOPE STUDIO - tutorial/kit.js : alat pembangun proyek tutorial bawaan.
 * Bentuk vektor ringkas, karakter ber-rig (tulang + IK kaki/tangan), dan "bake" pose → keyframe.
 * Murni data & matematika (tanpa DOM, tanpa jaringan): bisa dites di Node. Semua gerak memakai rigging, bukan sprite sheet.
 */
import { newLayer, newFill, newStroke, newNode, newShape } from '../../core/model.js';
import { addLayer } from '../layers.js';
import { addBoneWorld, newIK, newController, solvePose } from '../rig.js';
import { rectShape, ellipseShape, lineShape } from '../paths.js';
import { setKey } from '../anim.js';
import { M } from '../../core/util.js';

export const rad = (d) => d * Math.PI / 180;
export const deg = (r) => r * 180 / Math.PI;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
export const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const hex2 = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** gelapkan (k<0) / terangkan (k>0) warna hex */
export const shade = (h, k) => '#' + hex2(h).map((v) => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255).toString(16).padStart(2, '0')).join('');

// ---------- bentuk vektor ----------
const fillOf = (c) => (typeof c === 'string' ? { type: 'solid', color: c, x1: 0, y1: 0, x2: 100, y2: 0 } : c);
const strokeOf = (s) => (s ? newStroke(s[0], s[1]) : newStroke('#000000', 0));
export const R = (x, y, w, h, r, c, st) => rectShape(x, y, w, h, r, fillOf(c), strokeOf(st));
export const E = (cx, cy, rx, ry, c, st) => ellipseShape(cx, cy, rx, ry, fillOf(c), strokeOf(st));
export const POLY = (pts, c, st, closed = true) => newShape(pts.map(([x, y]) => newNode(x, y)), closed, fillOf(c), strokeOf(st));
export const LINE = (x1, y1, x2, y2, color, w = 4) => lineShape(x1, y1, x2, y2, newStroke(color, w));
export const LG = (x1, y1, x2, y2, stops) => ({ type: 'linear', stops: stops.map(([o, c]) => ({ o, c })), x1, y1, x2, y2, color: stops[0][1] });
/** busur / kurva halus dari titik-titik (Catmull-Rom → Bezier) */
export function SMOOTH(pts, c, st, closed = true, tension = 0.5) {
  const n = pts.length; const g = (i) => pts[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  const nodes = pts.map((p, i) => { const a = g(i - 1), b = g(i + 1); const dx = (b[0] - a[0]) * tension / 3 * 1, dy = (b[1] - a[1]) * tension / 3 * 1; return newNode(p[0], p[1], -dx, -dy, dx, dy); });
  return newShape(nodes, closed, fillOf(c), strokeOf(st));
}

/** tambah layer vektor ke scene. o: {x,y,rot,sx,sy,opacity,parallax,into,bone,pivot,visible} */
const q2 = (v) => Math.round(v * 100) / 100;
/** bulatkan koordinat ke 2 desimal (menghemat ukuran JSON → undo/autosave ringan) */
function quant(sh) { for (const n of sh.nodes) { n.x = q2(n.x); n.y = q2(n.y); n.ix = q2(n.ix); n.iy = q2(n.iy); n.ox = q2(n.ox); n.oy = q2(n.oy); } for (const k of ['x1', 'y1', 'x2', 'y2']) if (typeof sh.fill?.[k] === 'number') sh.fill[k] = q2(sh.fill[k]); return sh; }
export function vec(scene, name, shapes, o = {}) {
  const { into, ...rest } = o; const arr = (Array.isArray(shapes) ? shapes : [shapes]).map(quant); const l = newLayer('vector', { name, shapes: arr, ...rest });
  return addLayer(scene, l, { into });
}
export function group(scene, name, o = {}) { const { into, ...rest } = o; return addLayer(scene, newLayer('group', { name, ...rest }), { into }); }
export function textLayer(scene, name, text, o = {}) { const { into, ...rest } = o; return addLayer(scene, newLayer('text', { name, text, ...rest }), { into }); }

// ---------- karakter ----------
const BONES = [
  // [nama, induk, kepala, ekor] — koordinat ruang armature (rest), pinggul = (0,0), y ke bawah, menghadap +x
  ['hip', null, [0, 0], [0, -18]], ['spine', 'hip', [0, -18], [0, -56]], ['chest', 'spine', [0, -56], [0, -96]], ['neck', 'chest', [0, -96], [2, -110]], ['head', 'neck', [2, -110], [2, -176]],
  ['uaF', 'chest', [2, -88], [2, -36]], ['faF', 'uaF', [2, -36], [2, 12]], ['haF', 'faF', [2, 12], [2, 30]],
  ['thF', 'hip', [0, 0], [0, 86]], ['shF', 'thF', [0, 86], [0, 166]], ['ftF', 'shF', [0, 166], [30, 166]],
  ['thN', 'hip', [0, 0], [0, 86]], ['shN', 'thN', [0, 86], [0, 166]], ['ftN', 'shN', [0, 166], [30, 166]],
  ['uaN', 'chest', [2, -88], [2, -36]], ['faN', 'uaN', [2, -36], [2, 12]], ['haN', 'faN', [2, 12], [2, 30]],
];
export const HIP_H = 177; // tinggi pinggul dari tanah saat berdiri (px)
export const ANKLE_Y = 166; // y pergelangan kaki (ruang armature) saat kaki menapak

/** pose standar (berdiri). Kunci: 'bone.prop' | 'ctl.x|y' | 'ikX.mix' | 'mouth.sy' | 'eye.sy'. 'footN.phi' = sudut telapak di DUNIA (derajat) → dihitung jadi rotasi bone telapak. */
export const DEF = {
  'hip.x': 0, 'hip.y': 6, 'hip.r': 0, 'spine.r': 0, 'chest.r': 0, 'neck.r': 0, 'head.r': 0,
  'uaN.r': 0, 'faN.r': -6, 'haN.r': 0, 'uaF.r': 0, 'faF.r': -6, 'haF.r': 0,
  'footN.x': 12, 'footN.y': ANKLE_Y, 'footN.phi': 0, 'footF.x': -12, 'footF.y': ANKLE_Y, 'footF.phi': 0,
  'handN.x': 2, 'handN.y': 12, 'handF.x': 2, 'handF.y': 12, 'ikArmN.mix': 0, 'ikArmF.mix': 0,
  'mouth.sy': 0.3, 'eye.sy': 1,
};

/**
 * Buat karakter ber-rig di scene. spec: {name,x,y(tanah),skin,hair,shirt,pants,shoes,style:'short'|'bun'|'cap'}
 * @returns {object} ch: {arm (layer armature), rig, b:{nama:id}, ctl, ik, L:{layer penting}, key(k)->path penuh}
 */
export function makeCharacter(scene, spec) {
  const { name = 'Karakter', x = 300, y = 800, skin = '#f1c19a', hair = '#3a2a22', shirt = '#3c7cf6', pants = '#2c3a63', shoes = '#f4f4f4', style = 'short', scale = 1 } = spec;
  const arm = addLayer(scene, newLayer('armature', { name: 'Rig · ' + name, x, y: y - HIP_H * scale, sx: scale, sy: scale }));
  const rig = arm.rig; const b = {};
  for (const [n, p, hd, tl] of BONES) b[n] = addBoneWorld(rig, hd, tl, p ? b[p] : null, n).id;
  const ctl = {}, ik = {};
  const mkCtl = (key, nm, cx, cy, color) => { const c = newController({ name: nm, x: cx, y: cy, color }); rig.controllers.push(c); ctl[key] = c.id; };
  mkCtl('footN', 'Kaki dekat', 0, ANKLE_Y, '#ff9f43'); mkCtl('footF', 'Kaki jauh', 0, ANKLE_Y, '#c47a2b'); mkCtl('handN', 'Tangan dekat', 2, 12, '#34d399'); mkCtl('handF', 'Tangan jauh', 2, 12, '#1f9d73');
  const mkIK = (key, nm, bones, target, bend) => { const i = newIK({ name: nm, bones, target: ctl[target], bend, mix: 1 }); rig.iks.push(i); ik[key] = i.id; };
  mkIK('legN', 'IK kaki dekat', [b.thN, b.shN], 'footN', 1); mkIK('legF', 'IK kaki jauh', [b.thF, b.shF], 'footF', 1);
  mkIK('armN', 'IK tangan dekat', [b.uaN, b.faN], 'handN', -1); mkIK('armF', 'IK tangan jauh', [b.uaF, b.faF], 'handF', -1);
  rig.iks.find((i) => i.id === ik.armN).mix = 0; rig.iks.find((i) => i.id === ik.armF).mix = 0; // FK dulu; mix di-keyframe saat tangan perlu menggapai
  // tulang: batas putar agar siku/lutut tidak terbalik
  for (const n of ['shN', 'shF']) { rig.bones[b[n]].min = -2; rig.bones[b[n]].max = 168; }

  const dark = (c) => shade(c, -0.22), L = {}; const sk = skin, skD = dark(skin), shD = dark(shirt), paD = dark(pants), shoD = dark(shoes);
  const part = (nm, bone, shapes, o = {}) => { const l = vec(scene, `${name} · ${nm}`, shapes, { into: arm.id, bone: b[bone], ...o }); L[nm] = l; return l; };
  // urutan belakang → depan
  part('lengan jauh atas', 'uaF', R(-9, -92, 18, 62, 9, shD)); part('lengan jauh bawah', 'faF', R(-8, -40, 16, 58, 8, skD)); part('tangan jauh', 'haF', E(2, 22, 9, 10, skD));
  part('paha jauh', 'thF', R(-13, -4, 26, 96, 13, paD)); part('betis jauh', 'shF', R(-11, 80, 22, 92, 11, paD)); part('sepatu jauh', 'ftF', R(-11, 160, 44, 17, 8, shoD));
  part('pinggul', 'hip', R(-22, -20, 44, 40, 13, pants)); part('perut', 'spine', R(-21, -62, 42, 50, 11, shirt)); part('dada', 'chest', R(-23, -100, 46, 54, 15, shirt));
  part('leher', 'neck', R(-8, -112, 16, 22, 6, skD));
  if (style === 'bun') part('rambut belakang', 'head', [E(-14, -140, 20, 30, hair), E(-26, -168, 13, 13, hair)]);
  else part('rambut belakang', 'head', E(-12, -146, 24, 28, hair));
  part('kepala', 'head', E(2, -143, 31, 34, sk)); part('telinga', 'head', E(-5, -141, 6, 8, skD));
  part('paha dekat', 'thN', R(-13, -4, 26, 96, 13, pants)); part('betis dekat', 'shN', R(-11, 80, 22, 92, 11, pants)); part('sepatu dekat', 'ftN', [R(-11, 160, 44, 17, 8, shoes), R(-11, 172, 44, 5, 2.5, shade(shoes, -0.35))]);
  part('hidung', 'head', E(33, -139, 6, 5, sk));
  part('alis', 'head', LINE(9, -158, 22, -160, hair, 3.5));
  part('mata', 'head', E(0, 0, 3.4, 4.4, '#1b1b26'), { x: 15, y: -148 });
  part('mulut', 'head', E(0, 0, 7, 4, '#7a2e3a'), { x: 20, y: -126, sy: 0.3 });
  if (style === 'cap') part('topi', 'head', [R(-30, -176, 62, 20, 9, shade(shirt, -0.1)), R(20, -162, 30, 7, 3, shade(shirt, -0.3))]);
  else if (style === 'bun') part('poni', 'head', POLY([[-30, -150], [-18, -176], [14, -178], [32, -158], [20, -164], [4, -160], [-14, -156]], hair));
  else part('poni', 'head', POLY([[-32, -146], [-22, -176], [10, -180], [30, -160], [22, -164], [8, -162], [-6, -154], [-18, -150]], hair));
  part('lengan dekat atas', 'uaN', R(-9, -92, 18, 62, 9, shirt)); part('lengan dekat bawah', 'faN', R(-8, -40, 16, 58, 8, sk)); part('tangan dekat', 'haN', E(2, 22, 9, 10, sk));

  // peta kunci pose → jalur keyframe & sufiks untuk solver
  const map = new Map(), sufKey = new Map(); const add = (k, path, sfx) => { map.set(k, path); if (sfx) sufKey.set(sfx, k); };
  for (const n in b) for (const p of ['x', 'y', 'r']) add(`${n}.${p}`, `${arm.id}.b.${b[n]}.${p}`, `b.${b[n]}.${p}`);
  for (const n in ctl) for (const p of ['x', 'y']) add(`${n}.${p}`, `${arm.id}.c.${ctl[n]}.${p}`, `c.${ctl[n]}.${p}`);
  add('ikArmN.mix', `${arm.id}.ik.${ik.armN}.mix`, `ik.${ik.armN}.mix`); add('ikArmF.mix', `${arm.id}.ik.${ik.armF}.mix`, `ik.${ik.armF}.mix`);
  add('mouth.sy', `${L.mulut.id}.sy`); add('eye.sy', `${L.mata.id}.sy`);
  for (const p of ['x', 'y', 'rot', 'sx', 'sy']) add(`root.${p}`, `${arm.id}.${p}`);
  return { name, arm, rig, b, ctl, ik, L, map, sufKey, spec, key: (k) => map.get(k) };
}

/** lengkapi pose: hitung rotasi bone telapak (supaya telapak mengikuti sudut dunia yang diinginkan walau betis berputar karena IK) */
export function finalize(ch, pose) {
  const P = { ...DEF, ...pose };
  const A = (sfx, d) => { const k = ch.sufKey.get(sfx); return k !== undefined && P[k] !== undefined ? P[k] : d; };
  const S = solvePose(ch.rig, A);
  for (const s of ['N', 'F']) { const shin = M.angle(S.world[ch.b['sh' + s]]); P[`ft${s}.r`] = wrap180((P[`foot${s}.phi`] || 0) - shin + 90); }
  return P;
}
const POSE_KEYS = (ch) => [...ch.map.keys()].filter((k) => !k.startsWith('root.'));

/**
 * Bake pose prosedural → keyframe di action. poseFn(f)→pose parsial (digabung DEF).
 * Jalur yang datar sepanjang rentang hanya diberi 2 key (awal & akhir) agar proyek ringan (undo = snapshot JSON penuh).
 * opt: {from,to,step,interp,skip(k)->bool,only(k)->bool,absolute}
 *  - absolute:false (default) → poseFn digabung dengan DEF; true → hanya kunci yang dikembalikan poseFn (untuk aksi aditif)
 */
export function bake(act, ch, poseFn, { from = 0, to = 60, step = 3, interp = 'cubic', skip = null, only = null, absolute = false } = {}) {
  const frames = []; for (let f = from; f < to; f += step) frames.push(f); frames.push(to);
  const samples = frames.map((f) => (absolute ? finalizeAbs(ch, poseFn(f)) : finalize(ch, poseFn(f))));
  for (const k of POSE_KEYS(ch)) {
    if (skip && skip(k)) continue; if (only && !only(k)) continue;
    const path = ch.map.get(k); if (!path) continue; const vals = samples.map((s) => s[k]);
    if (vals.some((v) => v === undefined || Number.isNaN(v))) continue;
    const flat = Math.max(...vals) - Math.min(...vals) < 1e-4;
    if (flat) { setKey(act, path, from, round(vals[0]), { i: 'linear', e: null }); if (to !== from) setKey(act, path, to, round(vals[vals.length - 1]), { i: 'linear', e: null }); }
    else frames.forEach((f, i) => setKey(act, path, f, round(vals[i]), { i: interp, e: null }));
  }
}
/** pose absolut tanpa DEF (untuk aksi aditif): hanya hitung ft.r bila dibutuhkan — di sini tidak ada */
function finalizeAbs(ch, pose) { return { ...pose }; }
const round = (v) => Math.round(v * 1000) / 1000;
/** set satu track dari deret [f, v] */
export function track(act, path, pts, interp = 'cubic') { for (const [f, v] of pts) setKey(act, path, f, round(v), { i: interp, e: null }); }
/** integrasi kecepatan v(f) [px/frame] → deret [f, x] tiap `step` frame */
export function integrate(v, f0, f1, x0 = 0, step = 3) { const out = [[f0, x0]]; let x = x0; for (let f = f0; f < f1; f++) { x += (v(f) + v(f + 1)) / 2; if ((f + 1 - f0) % step === 0 || f + 1 === f1) out.push([f + 1, x]); } return out; }
export const ramp = (f, f0, f1) => smooth((f - f0) / Math.max(1, f1 - f0));

// ---------- aksi, blend & aktor ----------
import { newAction } from '../../core/model.js';
import { evalTrack } from '../anim.js';
import { uid } from '../../core/util.js';

/** aksi baru di scene (tidak mengubah aksi aktif) */
export function addAction(scene, name, length, loop = false) { const a = newAction(name, length); a.loop = loop; scene.actions.push(a); return a; }
/** blend aksi (mode 'mix' = timpa sebagian sesuai bobot; 'add' = tambahkan delta) */
export function addBlend(scene, act, mode = 'mix', weight = 0) { const b = { id: uid('bl'), action: act.id, mode, weight, offset: 0, enabled: true }; scene.blends.push(b); return b; }
export const wPath = (bl) => `blend.${bl.id}.w`;
/** jalur kunci pose dasar (diam) di aksi utama: satu key datar per jalur */
export function baseline(act, ch, pose = {}) { const P = finalize(ch, pose); for (const k of POSE_KEYS(ch)) { const path = ch.map.get(k); if (path && P[k] !== undefined) setKey(act, path, 0, round(P[k]), { i: 'linear', e: null }); } }
/** nilai track pada frame f (untuk integrasi yang konsisten dengan evaluasi runtime) */
export const evalAt = (act, path, f) => { const tr = act.tracks[path]; return tr?.length ? evalTrack(tr, f) : undefined; };

/**
 * Aktor : mengatur gerak akar (x), arah hadap, dan bobot siklus. Posisi dunia diintegrasi dari kecepatan * bobot
 * sehingga langkah kaki sinkron dengan perpindahan akar (kaki tidak meluncur).
 */
export class Actor {
  constructor(scene, main, ch, { x = 300, face = 1 } = {}) { Object.assign(this, { scene, main, ch, x0: x, face0: face, segs: [], faces: [[0, face]], scale: ch.spec.scale || 1 }); this.cycles = {}; }
  /** daftarkan siklus: name→{bl (blend), cyc (makeCycle), act} */
  useCycle(name, cyc, act, bl) { this.cycles[name] = { cyc, act, bl }; return this; }
  /** keyframe bobot sebuah blend: pts [[f,w],...] */
  weight(name, pts, interp = 'cubic') { const { bl } = this.cycles[name]; for (const [f, w] of pts) setKey(this.main, wPath(bl), f, w, { i: interp, e: null }); }
  /** jalan/lari f0→f1 ke arah dir (±1) dengan rampa percepatan ramp frame. mengembalikan jarak tempuh */
  go(name, f0, f1, dir, ramp = 24) {
    const { cyc, bl } = this.cycles[name]; const V = cyc.cfg.v; const wp = wPath(bl);
    setKey(this.main, wp, f0, 0, { i: 'cubic', e: null }); setKey(this.main, wp, f0 + ramp, 1, { i: 'cubic', e: null });
    setKey(this.main, wp, f1 - ramp, 1, { i: 'cubic', e: null }); setKey(this.main, wp, f1, 0, { i: 'cubic', e: null });
    this.segs.push({ f0, f1, vel: (f) => dir * V * this.scale * (evalAt(this.main, wp, f) ?? 0) });
  }
  /** posisi diatur eksternal (mis. mengikuti sepeda): pos(f) → x dunia pada f∈[f0,f1] */
  place(f0, f1, pos) { this.segs.push({ f0, f1, pos }); }
  /** arah hadap berubah di frame f (potong keras; panggil saat karakter berhenti) */
  turn(f, dir) { this.faces.push([f, dir]); }
  /** posisi x pada frame f (setelah finish) */
  xAt(f) { return this._xs ? this._xs(f) : this.x0; }
  /** tulis keyframe root.x / root.sx */
  finish(step = 3) {
    const segs = this.segs.slice().sort((a, b) => a.f0 - b.f0); const pts = [[0, this.x0]]; let x = this.x0, f = 0;
    for (const s of segs) {
      if (s.pos) x = s.pos(s.f0); // lompat ke posisi awal segmen eksternal (harus sama dengan x terakhir)
      if (s.f0 > f) { pts.push([s.f0, s.pos ? x : x]); f = s.f0; }
      if (s.pos) { for (let t = s.f0; t <= s.f1; t += step) pts.push([t, s.pos(t)]); if ((s.f1 - s.f0) % step) pts.push([s.f1, s.pos(s.f1)]); x = s.pos(s.f1); f = s.f1; continue; }
      for (let t = s.f0; t < s.f1; t++) { x += (s.vel(t) + s.vel(t + 1)) / 2; if ((t + 1 - s.f0) % step === 0 || t + 1 === s.f1) pts.push([t + 1, x]); }
      f = s.f1;
    }
    this._xs = (q) => { let a = pts[0]; for (const p of pts) { if (p[0] <= q) a = p; else { const t = (q - a[0]) / (p[0] - a[0]); return a[1] + (p[1] - a[1]) * t; } } return a[1]; };
    track(this.main, this.ch.key('root.x'), pts.map(([ff, xx]) => [ff, xx]), 'cubic');
    for (const [ff, d] of this.faces) setKey(this.main, this.ch.key('root.sx'), ff, d * this.scale, { i: 'step', e: null });
    return pts;
  }
}

// ---------- bentuk tambahan ----------
const none = () => ({ type: 'none', color: '#000000', x1: 0, y1: 0, x2: 100, y2: 0 });
/** cincin (lingkaran tanpa isi) */
export const RING = (cx, cy, r, color, w) => ellipseShape(cx, cy, r, r, none(), newStroke(color, w));
/** garis patah terbuka */
export const PLINE = (pts, color, w = 4) => newShape(pts.map(([x, y]) => newNode(x, y)), false, none(), newStroke(color, w));
/** gradasi radial: pusat (cx,cy), radius r */
export const RG = (cx, cy, r, stops) => ({ type: 'radial', stops: stops.map(([o, c]) => ({ o, c })), x1: cx, y1: cy, x2: cx + r, y2: cy, color: stops[0][1] });
/** pseudo-acak deterministik (mulberry32) */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Interpolator keyframe pose: kf = { 'hip.y': [[t,v],...], ... } → fungsi t→pose parsial (kubik monoton, halus).
 * Kunci yang tidak ada di kf tidak dikembalikan (jatuh ke DEF di bake).
 */
export function kfPose(kf) {
  const tr = {}; for (const k in kf) tr[k] = kf[k].map(([f, v]) => ({ f, v, i: 'cubic', e: null }));
  return (t) => { const o = {}; for (const k in tr) o[k] = evalTrack(tr[k], t); return o; };
}

/** baris persegi berjarak sama dengan 1 bentuk saja: garis tebal bertepi lurus + dash (lebar jendela = jarak antar jendela) */
export const DASH = (x1, y1, x2, y2, color, w, dash) => newShape([newNode(x1, y1), newNode(x2, y2)], false, none(), { color, width: w, cap: 'butt', join: 'miter', dash });
