/**
 * KOPE STUDIO - autorig/skeleton.js : pembuat tulang otomatis dari landmark (murni matematika, tanpa DOM).
 * Hierarki: Root > Pelvis > Spine > Chest > (Neck > Head) | (Shoulder.X > UpperArm.X > Forearm.X > Hand.X) ; Pelvis > Thigh.X > Shin.X > Foot.X
 * + IK 2-tulang (lengan & kaki) dengan kontrol tangan/kaki, batas sudut sendi, pivot, panjang bone, dan bone opsional (wajah, rambut, rok/jubah).
 * Memakai fungsi rig.js yang sudah ada (addBoneWorld, newIK, newController) sehingga hasilnya identik dengan rig buatan tangan.
 */
import { newRig } from '../../core/model.js';
import { addBoneWorld, newController, newIK, restWorlds, fixOrder, mirrorName } from '../rig.js';
import { M } from '../../core/util.js';

const COL = { C: '#7aa2ff', L: '#ff7a8a', R: '#6fd39a', X: '#ffd166' };
const colorOf = (n) => (n.endsWith('.L') ? COL.L : n.endsWith('.R') ? COL.R : COL.C);

/** rata-ratakan sisi L dengan cermin sisi R terhadap sumbu (mengurangi derau deteksi, memaksa simetri) */
export function symmetrize(lm) {
  if (lm.profile) return JSON.parse(JSON.stringify(lm)); // tampak samping: jangan dicerminkan
  const ax = lm.axisX, out = JSON.parse(JSON.stringify(lm));
  for (const g of ['shoulder', 'elbow', 'wrist', 'handTip', 'hip', 'knee', 'ankle', 'toe']) {
    const L = lm[g].L, R = lm[g].R; const dx = (Math.abs(L.x - ax) + Math.abs(R.x - ax)) / 2, y = (L.y + R.y) / 2;
    // pose/gambar asimetris sungguhan (pasangan tidak simetris terhadap sumbu kepala): pertahankan x terdeteksi, samakan y saja
    const Hb = Math.max(1, (lm.bottom ?? 0) - (lm.head?.top ?? 0)); if (Math.abs((L.x + R.x) / 2 - ax) > 0.015 * Hb && Hb > 1) { out[g].L = { x: L.x, y }; out[g].R = { x: R.x, y }; continue; }
    out[g].L = { x: ax + dx, y }; out[g].R = { x: ax - dx, y };
  }
  return out;
}

/**
 * @param lm landmark (piksel ruang armature = piksel gambar)
 * @param o {facing:'front'|'side', ik:true, face:{eyes,mouth}|null, hair:0..4, skirt:false}
 * @returns {{rig, ids:{name:id}, names:{id:name}, info}}
 */
export function buildRigFromLandmarks(lm, o = {}) {
  const rig = newRig(); const ids = {}; const H = Math.max(40, (lm.bottom ?? 0) - (lm.head?.top ?? 0));
  const ax = lm.axisX; const P = (x, y) => [x, y];
  const add = (name, head, tail, parent) => { const b = addBoneWorld(rig, head, tail, parent ? ids[parent] : null, name); b.color = colorOf(name); ids[name] = b.id; return b; };
  const up = (p, f) => [p.x, p.y - f]; // util
  // --- tulang tengah ---
  const rootTop = [ax, lm.bottom - H * 0.08];
  add('Root', [ax, lm.bottom], rootTop, null);
  const hipC = [ax, lm.pelvis.y], spine = [ax, lm.spine.y], chest = [ax, lm.chest.y], ctop = [ax, lm.chestTop.y], neck = [ax, lm.neck.y], htop = [ax, Math.min(lm.head.top, lm.neck.y - H * 0.05)];
  add('Pelvis', hipC, spine, 'Root'); add('Spine', spine, chest, 'Pelvis'); add('Chest', chest, ctop, 'Spine');
  add('Neck', ctop, neck, 'Chest'); add('Head', neck, htop, 'Neck');
  // --- sisi ---
  for (const s of ['L', 'R']) {
    const sh = lm.shoulder[s], el = lm.elbow[s], wr = lm.wrist[s], ht = lm.handTip[s], hp = lm.hip[s], kn = lm.knee[s], an = lm.ankle[s], toe = lm.toe[s];
    // klavikula: dari pangkal leher ke sendi bahu
    add('Shoulder.' + s, [ax, lm.chestTop.y + H * 0.01], [sh.x, sh.y], 'Chest');
    add('UpperArm.' + s, [sh.x, sh.y], [el.x, el.y], 'Shoulder.' + s); add('Forearm.' + s, [el.x, el.y], [wr.x, wr.y], 'UpperArm.' + s); add('Hand.' + s, [wr.x, wr.y], [ht.x, ht.y], 'Forearm.' + s);
    add('Thigh.' + s, [hp.x, hp.y], [kn.x, kn.y], 'Pelvis'); add('Shin.' + s, [kn.x, kn.y], [an.x, an.y], 'Thigh.' + s);
    const sg = s === 'L' ? 1 : -1; const tx = Math.abs(toe.x - an.x) > H * 0.02 ? toe.x : an.x + sg * H * 0.05; add('Foot.' + s, [an.x, an.y], [tx, Math.max(an.y + H * 0.005, toe.y)], 'Shin.' + s);
  }
  // --- batas sudut sendi (derajat relatif terhadap pose istirahat). Konvensi fleksi: lengan L +, lengan R -, kaki L -, kaki R + ---
  const lim = (n, a, b) => { rig.bones[ids[n]].min = a; rig.bones[ids[n]].max = b; };
  lim('Pelvis', -35, 35); lim('Spine', -30, 30); lim('Chest', -30, 30); lim('Neck', -45, 45); lim('Head', -55, 55);
  for (const s of ['L', 'R']) { lim('Shoulder.' + s, -25, 25); lim('UpperArm.' + s, -170, 170); lim('Hand.' + s, -70, 70); lim('Foot.' + s, -45, 45);
    if (s === 'L') { lim('Forearm.L', -8, 150); lim('Thigh.L', -60, 100); lim('Shin.L', -140, 8); } else { lim('Forearm.R', -150, 8); lim('Thigh.R', -100, 60); lim('Shin.R', -8, 140); } }
  // --- IK + kontrol ---
  const W = restWorlds(rig); const tip = (n) => M.pt(W[ids[n]], rig.bones[ids[n]].len, 0);
  const chainBend = (a, b, def) => { // arah tekuk dari geometri istirahat bila siku/lutut sudah menekuk; kalau lurus pakai default konvensi
    const p0 = M.pt(W[ids[a]], 0, 0), p1 = tip(a), p2 = tip(b); const ux = p1[0] - p0[0], uy = p1[1] - p0[1], vx = p2[0] - p1[0], vy = p2[1] - p1[1]; const cr = ux * vy - uy * vx, mag = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    // arah tekuk mengikuti KONVENSI anatomi (siku/lutut hanya menekuk satu arah, selaras batas sendi). Geometri istirahat dipakai hanya bila tekukan jelas (>~20°);
    // tekukan kecil di arah berlawanan (umum pada pose-A) tidak boleh membalik IK karena akan menabrak batas sendi.
    const sn = cr / mag; return Math.abs(sn) > 0.34 ? (sn > 0 ? 1 : -1) : def;
  };
  const addIK = (label, chain, tipBone, def) => {
    const t = tip(tipBone); const c = newController({ name: label, x: t[0], y: t[1], color: '#ff9f43' }); rig.controllers.push(c); const bend = chainBend(chain[0], chain[1], def); if (bend !== def) { const b2 = rig.bones[ids[chain[1]]]; const mn = b2.min, mx = b2.max; b2.min = -mx; b2.max = -mn; } // rest menekuk berlawanan konvensi: balik batas sendi agar pose istirahat sah
    const ik = newIK({ name: 'IK ' + label, bones: chain.map((n) => ids[n]), target: c.id, mix: 0, bend }); rig.iks.push(ik); return { c, ik };
  };
  const ctl = {};
  if (o.ik !== false) for (const s of ['L', 'R']) {
    const a = addIK('Kontrol Tangan.' + s, ['UpperArm.' + s, 'Forearm.' + s], 'Forearm.' + s, s === 'L' ? 1 : -1); a.ik.mix = 0; // lengan: FK default (IK/FK dapat dialihkan)
    const l = addIK('Kontrol Kaki.' + s, ['Thigh.' + s, 'Shin.' + s], 'Shin.' + s, s === 'L' ? -1 : 1); l.ik.mix = 0; // kaki: FK default juga, supaya pose istirahat PERSIS sama dengan gambar (solver IK 2-tulang tidak stabil pada rantai lurus: bergeser ±3 px). Template jalan/lari/lompat menyalakan IK kaki sendiri.
    ctl['hand.' + s] = a; ctl['foot.' + s] = l;
  }
  // --- tulang opsional ---
  if (o.face) {
    const e = o.face.eyes, m = o.face.mouth; const hr = Math.max(4, H * 0.012);
    if (e) for (const s of ['L', 'R']) if (e[s]) add('Eye.' + s, [e[s].x, e[s].y], [e[s].x, e[s].y + hr], 'Head');
    if (m) add('Mouth', [m.x, m.y], [m.x, m.y + hr], 'Head');
  }
  if (o.hair > 0) { // rantai rambut belakang dari belakang kepala ke bawah, dengan secondary motion (pegas) bawaan rig
    const n = Math.min(4, o.hair), seg = (lm.head.bottom - lm.head.top) * 0.5; let prev = 'Head', cur = [ax, lm.head.y]; for (let i = 0; i < n; i++) { const nm = 'Hair.' + (i + 1); const b = add(nm, i === 0 ? [ax, lm.head.y] : cur, [ax, cur[1] + (i === 0 ? seg * 1.1 : seg * 0.9)], prev); b.spring = { on: i > 0, k: 0.18, d: 0.5, amt: 1 }; b.color = COL.X; prev = nm; cur = [ax, (i === 0 ? lm.head.y + seg * 1.1 : cur[1] + seg * 0.9)]; }
  }
  if (o.skirt) { // rok/jubah: 3 bone menggantung dari pinggul (kiri, tengah, kanan) dengan pegas
    const w = lm.torso?.skirtHalf ?? lm.torso?.Th ?? H * 0.1, y0 = lm.pelvis.y, len = lm.torso?.hemY != null ? Math.max(H * 0.05, lm.torso.hemY - y0) : H * 0.22; [['Skirt.L', ax + w * 0.6], ['Skirt.C', ax], ['Skirt.R', ax - w * 0.6]].forEach(([nm, x]) => { const b = add(nm, [x, y0], [x, y0 + len], 'Pelvis'); b.spring = { on: true, k: 0.16, d: 0.5, amt: 1 }; b.color = COL.X; });
  }
  fixOrder(rig); rig.autorig = { v: 1, facing: o.facing || 'front' };
  const names = Object.fromEntries(Object.entries(ids).map(([n, id]) => [id, n]));
  return { rig, ids, names, ctl: Object.fromEntries(Object.entries(ctl).map(([k, v]) => [k, { ctl: v.c.id, ik: v.ik.id }])) };
}

/** statistik/validasi struktur rig: kembalikan daftar masalah (kosong = valid) */
export function validateRig(rig) {
  const issues = [], B = rig.bones; const seen = new Set();
  for (const id of rig.order) { const b = B[id]; if (!b) { issues.push('order merujuk bone hilang ' + id); continue; } if (b.parent && !seen.has(b.parent)) issues.push(`parent ${b.parent} setelah anak ${b.name}`); if (!(b.len > 0)) issues.push('panjang bone <=0: ' + b.name); if (![b.x, b.y, b.rot].every(Number.isFinite)) issues.push('nilai tidak terhingga: ' + b.name); seen.add(id); }
  for (const ik of rig.iks) { if (!ik.bones.every((x) => B[x])) issues.push('IK merujuk bone hilang: ' + ik.name); if (!rig.controllers.some((c) => c.id === ik.target)) issues.push('IK tanpa target: ' + ik.name); }
  return issues;
}
export { mirrorName };
