/**
 * KOPE STUDIO - anim.js : Animation engine
 * Track = array keyframe terurut {f, v, i, e}. i = tipe interpolasi: linear | step | bezier | cubic | bounce | elastic.
 * bezier memakai e=[x1,y1,x2,y2] (cubic-bezier seperti CSS, y boleh >1 / <0 untuk overshoot).
 * Path properti: "<layerId>.x|y|rot|sx|sy|skew|opacity|variant", "<layerId>.fx.<fxId>.<param>",
 *   "<armId>.b.<boneId>.r|x|y|sx|sy", "<armId>.ik.<ikId>.mix", "<armId>.c.<ctlId>.x|y|v", "<layerId>.pin.<pinId>.x|y",
 *   "cam.x|y|zoom|rot|shake", "blend.<blendId>.w", "audio.<clipId>.vol"
 */
import { clamp, lerp, mod, uid, clone, M, rad, deg } from '../core/util.js';
import { newMarker } from '../core/model.js';
import { computeWorlds } from './rig.js';

export const EASES = {
  linear: null,
  easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], easeInOut: [0.42, 0, 0.58, 1], ease: [0.25, 0.1, 0.25, 1],
  sineIn: [0.12, 0, 0.39, 0], sineOut: [0.61, 1, 0.88, 1], sineInOut: [0.37, 0, 0.63, 1],
  quadIn: [0.11, 0, 0.5, 0], quadOut: [0.5, 1, 0.89, 1], quadInOut: [0.45, 0, 0.55, 1],
  cubicIn: [0.32, 0, 0.67, 0], cubicOut: [0.33, 1, 0.68, 1], cubicInOut: [0.65, 0, 0.35, 1],
  expoIn: [0.7, 0, 0.84, 0], expoOut: [0.16, 1, 0.3, 1], expoInOut: [0.87, 0, 0.13, 1],
  backIn: [0.36, 0, 0.66, -0.56], backOut: [0.34, 1.56, 0.64, 1], backInOut: [0.68, -0.6, 0.32, 1.6],
};
export const EASE_NAMES = Object.keys(EASES);
export const INTERP_LABELS = { linear: 'Linear', step: 'Step (tahan)', bezier: 'Bézier', cubic: 'Cubic halus', bounce: 'Bounce', elastic: 'Elastic' };

/** solver cubic-bezier(x1,y1,x2,y2) pada t (0..1) -> y */
export function cubicBezierY(e, x) {
  const [x1, y1, x2, y2] = e;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t, dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 6; i++) { const d = sx(t) - x; if (Math.abs(d) < 1e-6) return sy(t); const dd = dx(t); if (Math.abs(dd) < 1e-6) break; t -= d / dd; }
  let lo = 0, hi = 1; t = x;
  for (let i = 0; i < 24; i++) { const v = sx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
  return sy(t);
}
const bounceOut = (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };
const elasticOut = (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin(((t * 10 - 0.75) * (2 * Math.PI)) / 3) + 1);

function monoSlopes(keys) {
  const n = keys.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1].v - keys[i].v) / (keys[i + 1].f - keys[i].f || 1));
  if (n === 2) { m[0] = m[1] = d[0]; return m; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) { if (d[i - 1] * d[i] <= 0) m[i] = 0; else { const w1 = 2 * (keys[i + 1].f - keys[i].f) + (keys[i].f - keys[i - 1].f), w2 = (keys[i + 1].f - keys[i].f) + 2 * (keys[i].f - keys[i - 1].f); m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); } }
  return m;
}
const slopeCache = new WeakMap();

/** evaluasi track pada frame f (boleh pecahan) */
export function evalTrack(keys, f) {
  const n = keys.length; if (!n) return undefined;
  if (f <= keys[0].f) return keys[0].v;
  if (f >= keys[n - 1].f) return keys[n - 1].v;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].f <= f) lo = mid; else hi = mid; }
  const a = keys[lo], b = keys[hi], t = (f - a.f) / (b.f - a.f);
  switch (a.i) {
    case 'step': return a.v;
    case 'linear': return lerp(a.v, b.v, t);
    case 'cubic': {
      let m = slopeCache.get(keys); if (!m || m.n !== n || m.sig !== keys.reduce((s, k) => s + k.v + k.f, 0)) { m = { n, sig: keys.reduce((s, k) => s + k.v + k.f, 0), s: monoSlopes(keys) }; slopeCache.set(keys, m); }
      const h = b.f - a.f, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a.v + (t3 - 2 * t2 + t) * h * m.s[lo] + (-2 * t3 + 3 * t2) * b.v + (t3 - t2) * h * m.s[hi];
    }
    case 'bounce': return lerp(a.v, b.v, bounceOut(t));
    case 'elastic': return lerp(a.v, b.v, elasticOut(t));
    default: { const e = a.e; return lerp(a.v, b.v, e ? cubicBezierY(e, t) : t); }
  }
}

// ---------- nilai statis & penulisan ----------
export function staticValue(scene, path) {
  const p = path.split('.'); const owner = p[0];
  if (owner === 'cam') return scene.camera[p[1]] ?? 0;
  if (owner === 'blend') return scene.blends.find((b) => b.id === p[1])?.weight ?? 1;
  if (owner === 'audio') return scene.audio.find((a) => a.id === p[1])?.volume ?? 1;
  const l = scene.layers[owner]; if (!l) return undefined;
  const k = p[1];
  if (k === 'fx') return l.fx.find((f) => f.id === p[2])?.params[p[3]];
  if (k === 'b') return p[3] === 'sx' || p[3] === 'sy' ? 1 : 0;
  if (k === 'ik') return l.rig?.iks.find((i) => i.id === p[2])?.mix;
  if (k === 'c') return l.rig?.controllers.find((c) => c.id === p[2])?.[p[3]];
  if (k === 'pin') return 0;
  if (k === 'p') return l.emitter?.[p[2]];
  return l[k];
}
export function writeStatic(scene, path, v) {
  const p = path.split('.'); const owner = p[0];
  if (owner === 'cam') { scene.camera[p[1]] = v; return true; }
  if (owner === 'blend') { const b = scene.blends.find((x) => x.id === p[1]); if (b) b.weight = v; return !!b; }
  if (owner === 'audio') { const a = scene.audio.find((x) => x.id === p[1]); if (a) a.volume = v; return !!a; }
  const l = scene.layers[owner]; if (!l) return false;
  const k = p[1];
  if (k === 'fx') { const f = l.fx.find((q) => q.id === p[2]); if (f) f.params[p[3]] = v; return !!f; }
  if (k === 'b' || k === 'pin') return false; // tidak ada nilai statis (offset pose)
  if (k === 'ik') { const i = l.rig.iks.find((q) => q.id === p[2]); if (i) i.mix = v; return !!i; }
  if (k === 'c') { const c = l.rig.controllers.find((q) => q.id === p[2]); if (c) c[p[3]] = v; return !!c; }
  if (k === 'p') { l.emitter[p[2]] = v; return true; }
  l[k] = v; return true;
}
export const isDiscretePath = (path) => path.endsWith('.variant');
export function defaultKeyInterp(path) { return isDiscretePath(path) ? { i: 'step', e: null } : { i: 'bezier', e: EASES.easeInOut.slice() }; }

export function setKey(action, path, f, v, opt = {}) {
  const tr = (action.tracks[path] = action.tracks[path] || []);
  let k = tr.find((x) => x.f === f);
  if (k) { k.v = v; if (opt.i) { k.i = opt.i; k.e = opt.e ?? null; } return k; }
  const d = defaultKeyInterp(path);
  k = { f, v, i: opt.i || d.i, e: opt.e !== undefined ? opt.e : d.e };
  tr.push(k); tr.sort((a, b) => a.f - b.f);
  return k;
}
export function removeKey(action, path, f) {
  const tr = action.tracks[path]; if (!tr) return;
  const i = tr.findIndex((x) => x.f === f); if (i >= 0) tr.splice(i, 1);
  if (!tr.length) delete action.tracks[path];
}
export const hasKeyAt = (action, path, f) => !!action.tracks[path]?.some((k) => k.f === f);
export const valueAt = (scene, action, path, f) => { const tr = action.tracks[path]; return tr?.length ? evalTrack(tr, f) : staticValue(scene, path); };

/**
 * Terapkan perubahan nilai properti: bila teranimasi (atau autokey) -> keyframe pada frame; bila tidak -> nilai statis.
 * Properti tanpa penyimpanan statis (offset pose bone, pin) selalu di-keyframe.
 */
export function setProp(scene, action, path, v, frame, autokey) {
  const animated = !!action.tracks[path]?.length;
  const noStatic = /\.(b|pin)\./.test(path);
  if (animated || autokey || noStatic) { setKey(action, path, frame, v); return 'key'; }
  writeStatic(scene, path, v); return 'static';
}

/** Evaluasi satu action (loop diperhitungkan) ke objek out */
function evalAction(action, frame, out, w = 1, mode = 'set', scene = null) {
  const t = action.loop && action.length > 0 ? mod(frame, action.length) : frame;
  for (const path in action.tracks) {
    const v = evalTrack(action.tracks[path], t); if (v === undefined) continue;
    if (mode === 'set') out[path] = v;
    else {
      const base = out[path] !== undefined ? out[path] : staticValue(scene, path);
      if (base === undefined) continue;
      out[path] = mode === 'add' ? base + (v - (staticValue(scene, path) ?? 0)) * w : lerp(base, v, w);
    }
  }
}
export function evaluateScene(scene, frame, { secondary = true } = {}) {
  const out = {};
  const act = scene.actions.find((a) => a.id === scene.activeAction) || scene.actions[0];
  if (act) evalAction(act, frame, out);
  for (const bl of scene.blends || []) {
    if (bl.enabled === false) continue; const other = scene.actions.find((a) => a.id === bl.action); if (!other || other === act) continue;
    const w = out[`blend.${bl.id}.w`] ?? bl.weight ?? 1;
    evalAction(other, frame + (bl.offset || 0), out, w, bl.mode === 'add' ? 'add' : 'mix', scene);
  }
  if (secondary) applySecondary(scene, act, frame, out);
  return out;
}

// ---------- secondary motion (simulasi pegas per bone, deterministik + cache) ----------
let animVersion = 0;
export const bumpAnim = () => { animVersion++; };
const secCache = new Map();
function buildLocals(rig, A) {
  const loc = {};
  for (const id of rig.order) { const b = rig.bones[id]; loc[id] = { x: b.x + A(`b.${id}.x`, 0), y: b.y + A(`b.${id}.y`, 0), rot: b.rot + A(`b.${id}.r`, 0), sx: b.sx * A(`b.${id}.sx`, 1), sy: b.sy * A(`b.${id}.sy`, 1) }; }
  return loc;
}
function applySecondary(scene, act, frame, out) {
  for (const id in scene.layers) {
    const l = scene.layers[id]; if (l.kind !== 'armature' || l.rig.secondary === false) continue;
    const springs = l.rig.order.filter((b) => l.rig.bones[b].spring?.on); if (!springs.length) continue;
    const key = `${scene.id}:${id}:${act?.id}`;
    let c = secCache.get(key);
    if (!c || c.ver !== animVersion) { c = { ver: animVersion, upTo: -1, st: {}, arr: {} }; for (const b of springs) c.arr[b] = []; secCache.set(key, c); }
    const target = Math.max(0, Math.ceil(frame));
    const rig = l.rig;
    while (c.upTo < target) {
      const k = c.upTo + 1; const base = {}; if (act) evalAction(act, k, base);
      const A = (s, d) => base[`${id}.${s}`] ?? d;
      const loc = buildLocals(rig, A); const W = {};
      for (const bid of rig.order) {
        const b = rig.bones[bid]; const par = b.parent ? W[b.parent] : null;
        if (b.spring?.on) {
          const pa = par ? M.angle(par) : 0; const sg = par && M.det(par) < 0 ? -1 : 1;
          const drive = pa + sg * loc[bid].rot; let st = c.st[bid];
          if (!st) st = c.st[bid] = { phi: drive, om: 0 };
          // jaga kontinuitas sudut
          st.phi = drive + (((st.phi - drive + 540) % 360) - 180);
          st.om = st.om * (1 - clamp(b.spring.d, 0, 1)) + (drive - st.phi) * b.spring.k;
          st.phi += st.om;
          const extra = (st.phi - drive) * (b.spring.amt ?? 1) * sg;
          c.arr[bid][k] = extra; loc[bid].rot += extra;
        }
        const lm = M.trs(loc[bid].x, loc[bid].y, loc[bid].rot, loc[bid].sx, loc[bid].sy);
        W[bid] = par ? M.mul(par, lm) : lm;
      }
      c.upTo = k;
    }
    for (const b of springs) {
      const a = c.arr[b]; const f0 = Math.floor(frame), f1 = Math.ceil(frame);
      const e = lerp(a[f0] || 0, a[f1] || 0, frame - f0);
      const p = `${id}.b.${b}.r`; out[p] = (out[p] ?? 0) + e;
    }
  }
}

// ---------- operasi keyframe ----------
export function allKeyFrames(action) { const s = new Set(); for (const p in action.tracks) for (const k of action.tracks[p]) s.add(k.f); return [...s].sort((a, b) => a - b); }
export function moveKeys(action, sel, df) {
  // sel: [{path,f}] ; geser df frame (hindari tabrakan dengan key non-terpilih)
  const byPath = {}; for (const s of sel) (byPath[s.path] ||= new Set()).add(s.f);
  const out = [];
  for (const path in byPath) {
    const tr = action.tracks[path]; if (!tr) continue; const set = byPath[path];
    const moving = tr.filter((k) => set.has(k.f)); const rest = tr.filter((k) => !set.has(k.f));
    const newF = new Set(moving.map((k) => Math.max(0, k.f + df)));
    const kept = rest.filter((k) => !newF.has(k.f));
    for (const k of moving) { k.f = Math.max(0, k.f + df); out.push({ path, f: k.f }); }
    action.tracks[path] = kept.concat(moving).sort((a, b) => a.f - b.f);
  }
  return out;
}
export function deleteKeys(action, sel) { for (const s of sel) removeKey(action, s.path, s.f); }
export function copyKeys(action, sel) {
  if (!sel.length) return null; const f0 = Math.min(...sel.map((s) => s.f));
  return { f0, keys: sel.map((s) => { const k = action.tracks[s.path]?.find((x) => x.f === s.f); return k ? { path: s.path, ...clone(k), f: k.f - f0 } : null; }).filter(Boolean) };
}
export function pasteKeys(action, clip, at) {
  const out = [];
  for (const k of clip.keys) { const f = Math.max(0, at + k.f); setKey(action, k.path, f, k.v, { i: k.i, e: k.e }); out.push({ path: k.path, f }); }
  return out;
}
export function duplicateKeys(action, sel, df) { const c = copyKeys(action, sel); return c ? pasteKeys(action, c, c.f0 + df) : []; }
export function setInterp(action, sel, i, e = null) { for (const s of sel) { const k = action.tracks[s.path]?.find((x) => x.f === s.f); if (k) { k.i = i; k.e = e ? e.slice() : (i === 'bezier' ? EASES.easeInOut.slice() : null); } } }
export function scaleKeys(action, sel, pivotF, factor) {
  const byPath = {}; for (const s of sel) (byPath[s.path] ||= new Set()).add(s.f); const out = [];
  for (const path in byPath) { const tr = action.tracks[path]; for (const k of tr) if (byPath[path].has(k.f)) { k.f = Math.max(0, Math.round(pivotF + (k.f - pivotF) * factor)); out.push({ path, f: k.f }); } tr.sort((a, b) => a.f - b.f); }
  return out;
}

// ---------- animation assist ----------
/** Anticipation: tambahkan gerakan berlawanan sebelum key pada frame f */
export function addAnticipation(action, path, f, frames = 4, amount = 0.25) {
  const tr = action.tracks[path]; if (!tr) return false; const i = tr.findIndex((k) => k.f === f); if (i < 1) return false;
  const prev = tr[i - 1], cur = tr[i]; const span = cur.f - prev.f; const fr = Math.min(frames, Math.max(1, Math.floor(span / 2)));
  if (cur.f - fr <= prev.f) return false;
  const delta = cur.v - prev.v; if (Math.abs(delta) < 1e-9) return false;
  setKey(action, path, cur.f - fr, prev.v - delta * amount, { i: 'bezier', e: EASES.easeOut.slice() });
  return true;
}
/** Follow-through: lewati target lalu kembali (overshoot + settle) */
export function addFollowThrough(action, path, f, frames = 4, amount = 0.2) {
  const tr = action.tracks[path]; if (!tr) return false; const i = tr.findIndex((k) => k.f === f); if (i < 1) return false;
  const prev = tr[i - 1], cur = tr[i], next = tr[i + 1]; const delta = cur.v - prev.v; if (Math.abs(delta) < 1e-9) return false;
  let fr = frames; if (next) fr = Math.min(fr, Math.floor((next.f - cur.f) / 2)); if (fr < 1) return false;
  setKey(action, path, cur.f + fr, cur.v + delta * amount, { i: 'bezier', e: EASES.easeOut.slice() });
  setKey(action, path, cur.f + fr * 2, cur.v, { i: 'bezier', e: EASES.easeInOut.slice() });
  return true;
}
/** Overlapping action: geser waktu & redam amplitudo rotasi bone turunan per level kedalaman */
export function applyOverlap(scene, armLayer, rootBone, action, offsetFrames = 2, damp = 0.85) {
  const rig = armLayer.rig; let moved = 0;
  const walk = (id, depth) => {
    for (const k of rig.order.filter((b) => rig.bones[b].parent === id)) {
      if (depth >= 1) for (const s of ['r', 'x', 'y']) { const tr = action.tracks[`${armLayer.id}.b.${k}.${s}`]; if (tr) { for (const key of tr) { key.f += offsetFrames * depth; key.v *= Math.pow(damp, depth); } moved++; } }
      walk(k, depth + 1);
    }
  };
  walk(rootBone, 0); return moved;
}
function rdpKeys(pts, eps) {
  if (pts.length < 3) return pts; let dmax = 0, idx = 0; const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) { const t = (pts[i].f - a.f) / (b.f - a.f || 1); const d = Math.abs(pts[i].v - lerp(a.v, b.v, t)); if (d > dmax) { dmax = d; idx = i; } }
  if (dmax > eps) { const l = rdpKeys(pts.slice(0, idx + 1), eps), r = rdpKeys(pts.slice(idx), eps); return l.slice(0, -1).concat(r); }
  return [a, b];
}
/** Motion smoothing: sampling tiap frame -> filter Gaussian -> sederhanakan -> key cubic */
export function smoothTrack(action, path, sigma = 1.5, eps = null) {
  const tr = action.tracks[path]; if (!tr || tr.length < 3) return false;
  const f0 = tr[0].f, f1 = tr[tr.length - 1].f; const s = []; for (let f = f0; f <= f1; f++) s.push(evalTrack(tr, f));
  const rad_ = Math.ceil(sigma * 3), ker = []; let sum = 0; for (let i = -rad_; i <= rad_; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); ker.push(w); sum += w; }
  const o = s.map((_, i) => { let a = 0, ws = 0; for (let j = -rad_; j <= rad_; j++) { const k = i + j; if (k < 0 || k >= s.length) continue; a += s[k] * ker[j + rad_]; ws += ker[j + rad_]; } return a / ws; });
  o[0] = s[0]; o[o.length - 1] = s[s.length - 1];
  const range = Math.max(...s) - Math.min(...s); const e = eps ?? range * 0.01;
  const pts = rdpKeys(o.map((v, i) => ({ f: f0 + i, v })), e);
  action.tracks[path] = pts.map((p) => ({ f: p.f, v: p.v, i: 'cubic', e: null }));
  return true;
}
export function simplifyTrack(action, path, eps) {
  const tr = action.tracks[path]; if (!tr || tr.length < 3) return 0;
  const before = tr.length; const f0 = tr[0].f, f1 = tr[tr.length - 1].f; const pts = []; for (let f = f0; f <= f1; f++) pts.push({ f, v: evalTrack(tr, f) });
  const r = rdpKeys(pts, eps); action.tracks[path] = r.map((p) => ({ f: p.f, v: p.v, i: 'linear', e: null })); return before - r.length;
}
/** pasang key pada semua properti transform sebuah layer di frame f dengan nilai saat ini */
export const TRANSFORM_PROPS = ['x', 'y', 'rot', 'sx', 'sy', 'skew', 'opacity'];
export function keyLayerTransform(scene, action, layer, f, anim) {
  for (const p of TRANSFORM_PROPS) { const path = `${layer.id}.${p}`; setKey(action, path, f, anim?.[path] ?? layer[p]); }
}

// ---------- daftar kanal untuk UI ----------
export const PROP_LABEL = { x: 'Posisi X', y: 'Posisi Y', rot: 'Rotasi', sx: 'Skala X', sy: 'Skala Y', skew: 'Skew', opacity: 'Opasitas', variant: 'Bentuk (lip-sync)' };
export function channelLabel(scene, path) {
  const p = path.split('.'); const o = p[0];
  if (o === 'cam') return 'Kamera ' + ({ x: 'X', y: 'Y', zoom: 'Zoom', rot: 'Rotasi', shake: 'Getaran' }[p[1]] || p[1]);
  if (o === 'blend') return 'Bobot blend';
  if (o === 'audio') return 'Volume audio';
  const l = scene.layers[o]; if (!l) return path;
  if (p[1] === 'fx') { const f = l.fx.find((x) => x.id === p[2]); return `${f ? f.type : 'fx'}: ${p[3]}`; }
  if (p[1] === 'b') { const b = l.rig?.bones[p[2]]; return `${b ? b.name : '?'} ${{ r: 'rotasi', x: 'X', y: 'Y', sx: 'skala X', sy: 'skala Y' }[p[3]]}`; }
  if (p[1] === 'ik') return `${l.rig?.iks.find((i) => i.id === p[2])?.name || 'IK'} mix`;
  if (p[1] === 'c') return `${l.rig?.controllers.find((i) => i.id === p[2])?.name || 'Kontrol'} ${p[3]}`;
  if (p[1] === 'pin') return `Pin ${p[3]}`;
  return PROP_LABEL[p[1]] || p[1];
}
export function addMarker(action, f, name) { const m = newMarker(f, name || `M${action.markers.length + 1}`); action.markers.push(m); return m; }
