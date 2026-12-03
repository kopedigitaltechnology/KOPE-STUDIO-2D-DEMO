/**
 * KOPE STUDIO - autorig/motion.js : template gerak (idle, walk, run, jump, attack, blink, talk) untuk rig hasil Auto Rig.
 * Menghasilkan KEYFRAME biasa pada track timeline yang sudah ada (<armId>.b.<boneId>.r, <armId>.c.<ctlId>.x|y, <armId>.ik.<ikId>.mix, <layerId>.sy)
 * sehingga hasilnya bisa diedit di Timeline/Graph Editor, di-onion-skin, di-blend, dan diekspor GIF/WebM/MP4 seperti animasi buatan tangan.
 * Murni data (tanpa DOM). Konvensi: sudut positif = searah jarum jam (sumbu y ke bawah). Karakter menghadap kanan bila facingDir='right'.
 */
import { newAction } from '../../core/model.js';

export const MOTIONS = {
  idle: { label: 'Idle (bernapas)', loop: true, seconds: 2.4 }, walk: { label: 'Jalan', loop: true, seconds: 1.0 }, run: { label: 'Lari', loop: true, seconds: 0.6 },
  jump: { label: 'Lompat', loop: false, seconds: 1.3 }, attack: { label: 'Serang (ayun lengan)', loop: false, seconds: 0.9 },
  blink: { label: 'Kedip mata', loop: true, seconds: 3.0 }, talk: { label: 'Bicara (mulut)', loop: true, seconds: 1.5 },
};
const TAU = Math.PI * 2, sgn = (s) => (s === 'L' ? 1 : -1);
const norm = (p) => ((p % 1) + 1) % 1;

/**
 * @param ctx {armId, ids:{BoneName:id}, ctl:{'hand.L':{ctl,ik},'foot.L':{ctl,ik},...}, rest:{'foot.L':{x,y},...}, H:px tinggi badan, facing:'front'|'side', eyes:{L:layerId,R:layerId}, mouth:layerId}
 * @param o {fps, intensity 0.2..2, facingDir:'right'|'left', arm:'L'|'R', length (detik, opsional)}
 * @returns {name, length, loop, tracks}
 */
export function buildMotion(key, ctx, o = {}) {
  const def = MOTIONS[key]; if (!def) throw new Error('Template gerak tidak dikenal: ' + key);
  const fps = o.fps || 24, I = o.intensity ?? 1, fwd = o.facingDir === 'left' ? -1 : 1, side = ctx.facing === 'side', H = ctx.H || 600;
  const len = Math.max(4, Math.round((o.length ?? def.seconds) * fps)), tracks = {};
  const raw = (path, f, v, i = 'cubic', e = null) => { (tracks[path] = tracks[path] || []).push({ f: Math.round(f), v: +(+v).toFixed(4), i, e }); };
  const bone = (n) => ctx.ids[n]; const bp = (n, ch) => (bone(n) ? `${ctx.armId}.b.${bone(n)}.${ch}` : null);
  const cp = (k, ch) => (ctx.ctl?.[k] ? `${ctx.armId}.c.${ctx.ctl[k].ctl}.${ch}` : null); const mixp = (k) => (ctx.ctl?.[k] ? `${ctx.armId}.ik.${ctx.ctl[k].ik}.mix` : null);
  const cyc = (path, fn, N = 12) => { if (!path) return; for (let k = 0; k <= N; k++) raw(path, (k / N) * len, fn(k === N ? 0 : k / N)); tracks[path][tracks[path].length - 1].v = tracks[path][0].v; };
  const kfs = (path, arr, i = 'bezier') => { if (!path) return; for (const [f, v] of arr) raw(path, f * (len / (arr.__len || 1)), v, i, i === 'bezier' ? [0.42, 0, 0.58, 1] : null); };
  const T = (path, pts, i = 'bezier') => { if (!path) return; for (const [f, v] of pts) raw(path, Math.min(len - 1 + (f >= len ? 1 : 0), Math.round(f * fps)), v, i, i === 'bezier' ? [0.42, 0, 0.58, 1] : null); };
  const setIK = (arms, legs) => { for (const s of ['L', 'R']) { const a = mixp('hand.' + s), l = mixp('foot.' + s); if (a) raw(a, 0, arms, 'step'); if (l) raw(l, 0, legs, 'step'); } };
  const swingRot = (phi) => -fwd * phi; // sudut maju (derajat) -> rotasi bone anggota yang menggantung ke bawah
  const outward = (s, deg) => -sgn(s) * deg; // angkat samping (tampak depan): L negatif, R positif

  if (key === 'idle') {
    setIK(0, 1); const A = 1 * I; const b = (p, d = 0) => Math.sin(TAU * (p - d));
    cyc(bp('Root', 'y'), (p) => b(p) * -0.004 * H * I); cyc(bp('Chest', 'sy'), (p) => 1 + 0.012 * I * b(p, 0.05)); cyc(bp('Spine', 'r'), (p) => 1.2 * A * b(p, 0.08)); cyc(bp('Chest', 'r'), (p) => 0.8 * A * b(p, 0.16));
    cyc(bp('Neck', 'r'), (p) => 0.8 * A * b(p, 0.28)); cyc(bp('Head', 'r'), (p) => 1.6 * A * b(p, 0.38));
    for (const s of ['L', 'R']) { cyc(bp('UpperArm.' + s, 'r'), (p) => sgn(s) * -1.8 * A * b(p, 0.22) + sgn(s) * -0.5); cyc(bp('Forearm.' + s, 'r'), (p) => sgn(s) * 1.2 * A * b(p, 0.34)); cyc(bp('Shoulder.' + s, 'r'), (p) => sgn(s) * 0.8 * A * b(p, 0.1)); cyc(bp('Hand.' + s, 'r'), (p) => sgn(s) * 1.5 * A * b(p, 0.45)); }
  } else if (key === 'walk' || key === 'run') {
    const run = key === 'run'; setIK(0, 1); const S = (run ? 0.13 : 0.085) * H * I, Lf = (run ? 0.095 : 0.045) * H * I, bob = (run ? 0.022 : 0.012) * H * I, armAmp = (run ? 48 : 26) * I, N = 16;
    const d = (p) => { p = norm(p); return p < 0.5 ? 1 - 4 * p : -1 + 2 * (1 - Math.cos(Math.PI * ((p - 0.5) / 0.5))) / 2 * 2; }; // maju(+1) -> mundur(-1) di tumpuan, lalu kembali maju di ayunan
    const lift = (p) => { p = norm(p); return p < 0.5 ? 0 : Math.sin(Math.PI * ((p - 0.5) / 0.5)); };
    for (const s of ['L', 'R']) {
      const ph = (p) => p + (s === 'R' ? 0.5 : 0); const rest = ctx.rest?.['foot.' + s]; if (!rest) continue;
      cyc(cp('foot.' + s, 'x'), (p) => rest.x + (side ? fwd * S * d(ph(p)) : sgn(s) * 0.02 * H * Math.sin(TAU * ph(p)) * I), N); cyc(cp('foot.' + s, 'y'), (p) => rest.y - Lf * lift(ph(p)) * (side ? 1 : 0.8), N);
      const opp = (p) => d(p + (s === 'L' ? 0.5 : 0)); // lengan berayun berlawanan dengan kaki di sisi yang sama
      cyc(bp('UpperArm.' + s, 'r'), (p) => (side ? swingRot(armAmp * opp(p)) : outward(s, 4 + 4 * opp(p) * I)), N);
      cyc(bp('Forearm.' + s, 'r'), (p) => sgn(s) * ((run ? 55 : 12) + (run ? 15 : 14) * Math.max(0, opp(p))) * (side ? 1 : 0.6), N); cyc(bp('Hand.' + s, 'r'), (p) => sgn(s) * 4 * opp(p), N);
      cyc(bp('Foot.' + s, 'r'), (p) => -fwd * (side ? 1 : 0.3) * -14 * lift(ph(p)) * I * (s === 'L' ? 1 : 1), N);
    }
    cyc(bp('Root', 'y'), (p) => -bob * Math.abs(Math.cos(TAU * p * 1)) + bob * 0.5, N); cyc(bp('Root', 'x'), (p) => (side ? 0 : 0.012 * H * Math.sin(TAU * p) * I), N);
    cyc(bp('Pelvis', 'r'), (p) => (side ? 2.5 : 4) * I * Math.sin(TAU * p), N); cyc(bp('Spine', 'r'), (p) => (run ? fwd * 8 * I : 0) + -2.5 * I * Math.sin(TAU * p), N); cyc(bp('Chest', 'r'), (p) => (run ? fwd * 3 : 0) + 2 * I * Math.sin(TAU * p + 0.6), N);
    cyc(bp('Head', 'r'), (p) => (run ? -fwd * 6 * I : 0) + 1.8 * I * Math.sin(TAU * p * 2 + 0.5), N);
  } else if (key === 'jump') {
    setIK(0, 1); const J = 0.24 * H * I, crouch = 0.05 * H * I; const L = len / fps; const t = (x) => x * L;
    const R = [[t(0), 0], [t(0.22), crouch], [t(0.38), -0.015 * H], [t(0.62), -J], [t(0.84), -0.01 * H * 0], [t(0.92), crouch * 0.9], [t(1), 0]];
    T(bp('Root', 'y'), R); for (const s of ['L', 'R']) { const rest = ctx.rest?.['foot.' + s]; if (!rest) continue; const tuck = 0.07 * H * I;
      T(cp('foot.' + s, 'y'), [[t(0), rest.y], [t(0.22), rest.y], [t(0.38), rest.y - 0.01 * H], [t(0.62), rest.y - J - tuck], [t(0.84), rest.y - 0.02 * H], [t(0.92), rest.y], [t(1), rest.y]]);
      T(cp('foot.' + s, 'x'), [[t(0), rest.x], [t(0.62), rest.x - sgn(s) * 0.02 * H], [t(1), rest.x]]);
      T(bp('UpperArm.' + s, 'r'), side ? [[t(0), 0], [t(0.22), swingRot(-30)], [t(0.38), swingRot(70)], [t(0.62), swingRot(120)], [t(0.9), swingRot(10)], [t(1), 0]] : [[t(0), 0], [t(0.22), outward(s, -10)], [t(0.38), outward(s, 60)], [t(0.62), outward(s, 95)], [t(0.9), outward(s, 15)], [t(1), 0]]);
      T(bp('Forearm.' + s, 'r'), [[t(0), 0], [t(0.22), sgn(s) * 20], [t(0.62), sgn(s) * 25], [t(1), 0]]); }
    T(bp('Spine', 'r'), [[t(0), 0], [t(0.22), fwd * 10], [t(0.62), -fwd * 4], [t(0.92), fwd * 8], [t(1), 0]]); T(bp('Head', 'r'), [[t(0), 0], [t(0.22), -fwd * 6], [t(0.62), fwd * 4], [t(1), 0]]);
  } else if (key === 'attack') {
    setIK(o.arm === 'L' ? 0 : 0, 1); const s = o.arm || 'R', L = len / fps, t = (x) => x * L, rr = ctx.rest?.['foot.' + s];
    T(bp('UpperArm.' + s, 'r'), side ? [[t(0), 0], [t(0.28), swingRot(-70 * I)], [t(0.42), swingRot(95 * I)], [t(0.6), swingRot(95 * I)], [t(1), 0]] : [[t(0), 0], [t(0.28), outward(s, 150 * I)], [t(0.42), outward(s, 20 * I)], [t(0.6), outward(s, 10)], [t(1), 0]]);
    T(bp('Forearm.' + s, 'r'), [[t(0), 0], [t(0.28), sgn(s) * 70], [t(0.42), sgn(s) * 5], [t(0.6), sgn(s) * 5], [t(1), 0]]); T(bp('Hand.' + s, 'r'), [[t(0), 0], [t(0.28), sgn(s) * -20], [t(0.42), sgn(s) * 25], [t(1), 0]]);
    T(bp('Spine', 'r'), [[t(0), 0], [t(0.28), -fwd * 9 * I], [t(0.42), fwd * 12 * I], [t(0.7), fwd * 6], [t(1), 0]]); T(bp('Chest', 'r'), [[t(0), 0], [t(0.28), -fwd * 6], [t(0.42), fwd * 8], [t(1), 0]]); T(bp('Head', 'r'), [[t(0), 0], [t(0.28), fwd * 4], [t(0.42), -fwd * 5], [t(1), 0]]);
    T(bp('Root', 'x'), [[t(0), 0], [t(0.28), -fwd * 0.012 * H], [t(0.42), fwd * 0.04 * H * I], [t(0.7), fwd * 0.03 * H * I], [t(1), 0]]); T(bp('Root', 'y'), [[t(0), 0], [t(0.28), 0.012 * H], [t(0.42), 0.02 * H], [t(1), 0]]);
    const o2 = s === 'L' ? 'R' : 'L'; T(bp('UpperArm.' + o2, 'r'), [[t(0), 0], [t(0.42), side ? swingRot(-25) : outward(o2, 15)], [t(1), 0]]);
  } else if (key === 'blink') {
    const eyes = ctx.eyes || {}; const ids = Object.values(eyes).filter(Boolean); if (!ids.length && !(bone('Eye.L') || bone('Eye.R'))) throw new Error('Tidak ada layer/bone mata terdeteksi untuk animasi kedip. Pilih layer mata manual atau jalankan analisis wajah.');
    const L = len / fps, blinks = [0.12, 0.62]; for (const id of ids) { const p = `${id}.sy`; raw(p, 0, 1, 'linear'); for (const b of blinks) { const f = Math.round(b * len); raw(p, f - 1, 1, 'linear'); raw(p, f + 1, 0.08, 'linear'); raw(p, f + 3, 1, 'linear'); } raw(p, len, 1, 'linear'); }
    for (const n of ['Eye.L', 'Eye.R']) if (bone(n)) { const p = bp(n, 'sy'); raw(p, 0, 1, 'linear'); for (const b of blinks) { const f = Math.round(b * len); raw(p, f - 1, 1, 'linear'); raw(p, f + 1, 0.08, 'linear'); raw(p, f + 3, 1, 'linear'); } raw(p, len, 1, 'linear'); } void L;
  } else if (key === 'talk') {
    if (!ctx.mouth && !bone('Mouth')) throw new Error('Tidak ada layer/bone mulut terdeteksi untuk animasi bicara.'); const pat = [1, 2.2, 1.2, 2.8, 1, 2.0, 1.5, 2.5, 1]; const paths = [ctx.mouth && `${ctx.mouth}.sy`, bone('Mouth') && bp('Mouth', 'sy')].filter(Boolean);
    for (const p of paths) { pat.forEach((v, k) => raw(p, (k / (pat.length - 1)) * len, v, 'bezier', [0.42, 0, 0.58, 1])); tracks[p][tracks[p].length - 1].v = tracks[p][0].v; }
    cyc(bp('Head', 'r'), (p) => 1.2 * I * Math.sin(TAU * p * 2));
  }
  // buang track kosong (bone tidak ada) dan pastikan key terurut & unik per frame
  const out = {}; for (const [p, ks] of Object.entries(tracks)) { if (!p || p.includes('null') || !ks.length) continue; const m = new Map(); for (const k of ks) m.set(k.f, k); out[p] = [...m.values()].sort((a, b) => a.f - b.f); }
  return { name: 'Auto: ' + def.label, key, length: len, loop: def.loop, tracks: out, keyCount: Object.values(out).reduce((s, a) => s + a.length, 0) };
}

/** tulis gerak sebagai Action baru ke scene (tidak menimpa aksi yang ada); mengembalikan action */
export function motionToAction(m, name = null) { const a = newAction(name || m.name, m.length); a.loop = m.loop; a.tracks = JSON.parse(JSON.stringify(m.tracks)); return a; }
