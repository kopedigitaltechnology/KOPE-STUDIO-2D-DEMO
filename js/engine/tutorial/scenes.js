/**
 * KOPE STUDIO - tutorial/scenes.js : adegan-adegan proyek tutorial "16:9 60 fps".
 * Semua gerak dibuat dengan fitur software sendiri: rigging + IK, Action siklus (loop), Blend (mix/add), keyframe & kamera.
 */
import { newScene, newLayer, newFx } from '../../core/model.js';
import { addLayer } from '../layers.js';
import { defaultFxParams } from '../effects.js';
import { setKey } from '../anim.js';
import { vec, group, E, R, makeCharacter, bake, baseline, addAction, addBlend, Actor, track, smooth, clamp, lerp, rad, deg, kfPose } from './kit.js';
import { makeCycle, WALK, RUN, breathePose, GROUND } from './gait.js';
import { rng } from './kit.js';
import * as WD from './world.js';
import * as WD2 from './kit.js';

export const FPS = 60;
export const HERO = { name: 'Raka', skin: '#f0c09a', hair: '#2d2118', shirt: '#3c7cf6', pants: '#2c3a63', shoes: '#f7f7f7', style: 'short', scale: 1.3 };
export const NPC = { name: 'Ayu', skin: '#c98f6b', hair: '#1d1a2f', shirt: '#ffb703', pants: '#6a4c93', shoes: '#e5533d', style: 'bun', scale: 1.28 };

const cyc = { walk: makeCycle(WALK), run: makeCycle(RUN) };
const SKIP_FACE = (k) => k === 'mouth.sy' || k === 'eye.sy';

/** bayangan kontak di bawah karakter (anak armature tanpa bone → mengikuti x & arah, tidak ikut bob pinggul) */
function addShadow(scene, ch) {
  const l = vec(scene, ch.name + ' · bayangan', E(0, 0, 70, 12, 'rgba(20,24,40,0.28)'), { into: ch.arm.id, x: 10, y: GROUND, opacity: 1 });
  const arr = ch.arm.children; arr.splice(arr.indexOf(l.id), 1); arr.unshift(l.id); // paling belakang
  ch.shadow = l; return l;
}

/** pasang siklus jalan/lari + napas + kedip untuk satu karakter di scene. main = aksi utama */
export function rigLife(scene, main, ch, { x, face = 1, walk = true, run = false } = {}) {
  const actor = new Actor(scene, main, ch, { x, face });
  baseline(main, ch); setKey(main, ch.key('root.x'), 0, x, { i: 'linear', e: null });
  // siklus (loop) : kunci tiap 2 frame, kecuali wajah
  const mk = (name, cy) => { const act = addAction(scene, `${name} · ${ch.name}`, cy.P, true); bake(act, ch, cy.pose, { from: 0, to: cy.P, step: 2, skip: (k) => SKIP_FACE(k) || k.startsWith('hand') || k.startsWith('ikArm') }); const bl = addBlend(scene, act, 'mix', 0); actor.useCycle(name, cy, act, bl); return act; };
  if (walk) mk('Jalan', cyc.walk);
  if (run) mk('Lari', cyc.run);
  // napas (aditif, delta thd nilai statis) — blend selalu aktif
  const br = addAction(scene, `Napas · ${ch.name}`, 120, true); bake(br, ch, breathePose, { from: 0, to: 120, step: 6, absolute: true });
  actor.breath = addBlend(scene, br, 'add', 1);
  // kedip (mix) — mata menutup sebentar; bobot dimatikan saat tidur lewat key bobot
  const bk = addAction(scene, `Kedip · ${ch.name}`, 150, true); const eyeP = ch.key('eye.sy');
  for (const [f, v] of [[0, 1], [100, 1], [103, 0.12], [107, 1], [150, 1]]) setKey(bk, eyeP, f, v, { i: 'linear', e: null });
  actor.blink = addBlend(scene, bk, 'mix', 1);
  return actor;
}

/** latar jalan kota (dipakai adegan luar). mode 'statis' → kamera tetap; 'luas' → rentang lebar untuk kamera mengikuti */
export function outdoorBackdrop(scene, main, { wide = 0, seed = 7, dur = 600 } = {}) {
  WD.sky(scene);
  const cl = WD.clouds(scene, { n: 4, seed: seed + 1, parallax: wide ? 0.05 : 0.04, x1: 1800 });
  cl.forEach((c, i) => WD.drift(main, c, 'x', c.x, c.x + 70 + 40 * (i % 3), 0, dur));
  const ext = wide;
  WD.hills(scene, { color: '#a8dcc0', y: 640, amp: 120, seed: seed + 2, parallax: 0.12, x0: -300, x1: 2400 + ext * 0.12, name: 'Bukit jauh' });
  WD.hills(scene, { color: '#86c9a4', y: 720, amp: 110, seed: seed + 3, parallax: 0.2, x0: -300, x1: 2400 + ext * 0.2, name: 'Bukit dekat' });
  WD.city(scene, { x0: -200, x1: 2300 + ext * 0.3, base: 830, parallax: 0.3, seed: seed + 4, tone: 0.28, hMin: 220, hMax: 430, name: 'Kota jauh', windows: false });
  WD.city(scene, { x0: -250, x1: 2300 + ext * 0.5, base: 860, parallax: 0.5, seed: seed + 5, tone: 0, hMin: 180, hMax: 330, name: 'Kota dekat' });
  WD.trees(scene, { x0: -100, x1: 2200 + ext * 0.7, base: 872, parallax: 0.7, seed: seed + 6, name: 'Pohon' });
  WD.street(scene, { x0: -400, x1: 2400 + ext });
}

// ============================================================ ADEGAN 1 : jalan & lari
export function sceneWalk() {
  const D = 760; const sc = newScene({ name: '1 · Jalan kanan-kiri & lari', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  outdoorBackdrop(sc, main, { dur: D, seed: 7 });
  WD.lamp(sc, { x: 330, y: 880, name: 'Lampu kiri' }); WD.lamp(sc, { x: 1660, y: 880, name: 'Lampu kanan' });
  WD.bush(sc, { x: 760, y: 880, s: 1.1 }); WD.bush(sc, { x: 1210, y: 884, s: 0.9, name: 'Semak 2' });
  const hero = makeCharacter(sc, { ...HERO, x: 260, y: WD.GROUND_Y }); addShadow(sc, hero);
  const A = rigLife(sc, main, hero, { x: 260, face: 1, walk: true, run: true });
  // naskah waktu (frame @60fps) — x awal dihitung agar seluruh gerak tetap di dalam bingkai
  A.go('Jalan', 40, 250, +1, 26);           // jalan ke kanan
  A.turn(290, -1);                           // berbalik saat berhenti
  A.go('Jalan', 330, 480, -1, 26);           // jalan ke kiri
  A.turn(512, +1);
  A.go('Lari', 556, 650, +1, 24);            // lari ke kanan
  A.finish(3);
  const caps = [
    [WD.caption(sc, { text: 'Jalan ke kanan', sub: 'Action "Jalan" (loop) + Blend · akar bergerak sinkron dengan langkah', name: 'Cap 1' }), 12, 272],
    [WD.caption(sc, { text: 'Berbalik lalu jalan ke kiri', sub: 'Arah hadap = skala X akar ±1 · kaki IK menapak tanpa meluncur', name: 'Cap 2' }), 296, 500],
    [WD.caption(sc, { text: 'Lari', sub: 'Action "Lari" (siklus lebih cepat, ada fase melayang) di-blend di atas "Jalan"', name: 'Cap 3' }), 536, 700],
  ];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.transition = { type: 'fade', duration: 20 };
  sc.activeAction = main.id;
  return { scene: sc, hero, A };
}

// ============================================================ ADEGAN 2 : sepeda
const BIKE_S = 1.3, HXL = -34, GEAR = 1.8, RW = 64 * 1.3, W_MAX = 5.36; // skala sepeda, x pinggul (lokal sepeda), rasio gir, jari-jari roda dunia, deg/frame engkol
const toAx = (xl) => xl - HXL, toAy = (yl) => yl + 177; // koordinat lokal sepeda → koordinat armature (tanah = 177)
const smooth1 = (u) => smooth(u);

/** posisi bike(θ) : θ engkol dekat (derajat); fungsi murni, dipakai tes */
export function bikeKinematics(bx0 = 1000, { fA = 265, Ta = 90, fDmin = 460 } = {}) {
  const cruiseStart = fA + Ta; const thetaCruise = (f) => 90 + W_MAX * Ta * 0.5 + W_MAX * (f - cruiseStart);
  let fD = fDmin, Delta = 0;
  for (; fD < fDmin + 120; fD++) { Delta = (((90 - thetaCruise(fD)) % 360) + 360) % 360; if (Delta >= 190 && Delta <= 345) break; }
  const T = 2 * Delta / W_MAX, fE = fD + T;
  const theta = (f) => {
    if (f <= fA) return 90;
    if (f < cruiseStart) { const u = (f - fA) / Ta; return 90 + W_MAX * Ta * (u * u * u - u * u * u * u / 2); }
    if (f <= fD) return thetaCruise(f);
    if (f < fE) { const u = (f - fD) / T; return thetaCruise(fD) + W_MAX * T * (u - u * u * u + u * u * u * u / 2); }
    return thetaCruise(fD) + Delta;
  };
  const bx = (f) => bx0 + GEAR * RW * rad(theta(f) - 90);
  return { theta, bx, fA, fD, fE, T, Delta, bxEnd: bx(fE + 1), endAngle: theta(fE + 1) };
}

export function sceneBike() {
  const D = 900; const sc = newScene({ name: '2 · Naik sepeda', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  const BX0 = 1000, K = bikeKinematics(BX0); const { theta, bx } = K;
  outdoorBackdrop(sc, main, { wide: Math.ceil(K.bxEnd - BX0) + 200, dur: D, seed: 13 });
  for (let x = 380; x < K.bxEnd + 1500; x += 1100) { WD.lamp(sc, { x, y: 880, name: 'Lampu' }); WD.bush(sc, { x: x + 520, y: 884, s: 1 }); }
  const bike = WD.makeBike(sc, { x: BX0, y: WD.GROUND_Y }); bike.grp.sx = bike.grp.sy = BIKE_S;
  const hero = makeCharacter(sc, { ...HERO, x: 0, y: WD.GROUND_Y }); addShadow(sc, hero);
  const hip0 = BX0 + BIKE_S * HXL; // x dunia pinggul saat duduk (= berdiri di samping sadel)
  const A = rigLife(sc, main, hero, { x: hip0 - 725, face: 1, walk: true, run: false });
  const T = { walkIn: [0, 150], mount: [175, 265], mountLen: 90 };
  A.go('Jalan', T.walkIn[0], T.walkIn[1], +1, 26);
  const dismount0 = Math.ceil(K.fE) + 14, dismount1 = dismount0 + T.mountLen;
  A.place(T.mount[0], dismount1, (f) => bx(f) + BIKE_S * HXL);
  A.go('Jalan', dismount1 + 12, dismount1 + 120, +1, 26);
  // semua gerak didaftarkan dulu (bobot kunci memengaruhi integrasi), baru x awal dihitung agar berhenti tepat di samping sadel
  A.finish(3); A.x0 = hip0 - (A.xAt(T.walkIn[1]) - A.x0); A.finish(3);

  // ---- pose duduk (θ = sudut engkol dekat)
  const gripW = [bike.grip[0] - 9, bike.grip[1] + 4];
  const seat = (th, extra = {}) => {
    const pN = WD.pedalPos(bike, th, false), pF = WD.pedalPos(bike, th, true);
    return {
      'hip.y': -9, 'hip.r': 8, 'spine.r': 12, 'chest.r': 10, 'neck.r': -6, 'head.r': -24,
      'footN.x': toAx(pN[0] - 20), 'footN.y': toAy(pN[1] - 15), 'footN.phi': 7 * Math.sin(rad(th)),
      'footF.x': toAx(pF[0] - 20), 'footF.y': toAy(pF[1] - 15), 'footF.phi': 7 * Math.sin(rad(th + 180)),
      'handN.x': toAx(gripW[0]), 'handN.y': toAy(gripW[1]), 'handF.x': toAx(gripW[0] - 4), 'handF.y': toAy(gripW[1] + 2), 'ikArmN.mix': 1, 'ikArmF.mix': 1, ...extra,
    };
  };
  const S90 = seat(90);
  const mountKF = kfPose({
    'hip.y': [[0, 6], [16, 20], [32, -18], [56, -19], [78, S90['hip.y']], [90, S90['hip.y']]],
    'hip.r': [[0, 0], [16, 10], [32, 8], [90, S90['hip.r']]],
    'spine.r': [[0, 0], [16, 16], [90, S90['spine.r']]], 'chest.r': [[0, 0], [16, 12], [90, S90['chest.r']]],
    'neck.r': [[0, 0], [16, -8], [90, S90['neck.r']]], 'head.r': [[0, 0], [16, -26], [90, S90['head.r']]],
    'ikArmN.mix': [[0, 0], [8, 0], [22, 1], [90, 1]], 'ikArmF.mix': [[0, 0], [8, 0], [22, 1], [90, 1]],
    'handN.x': [[0, 2], [8, 2], [22, S90['handN.x']], [90, S90['handN.x']]], 'handN.y': [[0, 12], [8, 12], [22, S90['handN.y']], [90, S90['handN.y']]],
    'handF.x': [[0, 2], [8, 2], [22, S90['handF.x']], [90, S90['handF.x']]], 'handF.y': [[0, 12], [8, 12], [22, S90['handF.y']], [90, S90['handF.y']]],
    'footN.x': [[0, 12], [14, 10], [22, 7], [34, S90['footN.x']], [90, S90['footN.x']]], 'footN.y': [[0, 166], [14, 160], [22, 128], [34, S90['footN.y']], [90, S90['footN.y']]],
    'footN.phi': [[0, 0], [22, -14], [34, S90['footN.phi']], [90, S90['footN.phi']]],
    'footF.x': [[0, -12], [38, -12], [48, -6], [60, 6], [72, S90['footF.x']], [90, S90['footF.x']]],
    'footF.y': [[0, 166], [38, 150], [48, 112], [60, 80], [72, S90['footF.y']], [90, S90['footF.y']]],
    'footF.phi': [[0, 0], [48, -20], [72, S90['footF.phi']], [90, S90['footF.phi']]],
  });
  const rideKF = (f) => { const th = theta(f); const ph = rad(th); return seat(th, { 'hip.y': -9 + 0.9 * Math.cos(2 * ph), 'chest.r': 10 + 1.2 * Math.sin(ph), 'head.r': -24 - 0.8 * Math.sin(ph) }); };
  const m0 = T.mount[0], rideEnd = Math.ceil(K.fE) + 2;
  bake(main, hero, (f) => mountKF(f - m0), { from: m0, to: m0 + T.mountLen, step: 5 });
  bake(main, hero, rideKF, { from: m0 + T.mountLen, to: rideEnd, step: 3 });
  // hold sampai turun, lalu mundur (rewind) untuk turun
  bake(main, hero, () => ({ ...seat(90) }), { from: rideEnd, to: dismount0, step: dismount1 - dismount0, collapse: 'two' });
  bake(main, hero, (f) => mountKF(T.mountLen - (f - dismount0)), { from: dismount0, to: dismount1, step: 5 });

  // ---- sepeda: posisi, roda, engkol, pedal
  const fA = K.fA;
  const keysBike = []; for (let f = fA; f < rideEnd; f += 3) keysBike.push(f); keysBike.push(rideEnd);
  track(main, `${bike.grp.id}.x`, [[0, BX0], ...keysBike.map((f) => [f, bx(f)])], 'cubic');
  const wr = keysBike.map((f) => [f, GEAR * (theta(f) - 90)]);
  track(main, `${bike.rear.id}.rot`, [[0, 0], ...wr], 'linear'); track(main, `${bike.front.id}.rot`, [[0, 0], ...wr], 'linear');
  track(main, `${bike.near.crank.id}.rot`, [[0, 90], ...keysBike.map((f) => [f, theta(f)])], 'linear');
  track(main, `${bike.far.crank.id}.rot`, [[0, 270], ...keysBike.map((f) => [f, theta(f) + 180])], 'linear');
  track(main, `${bike.near.pedal.id}.rot`, [[0, -90], ...keysBike.map((f) => [f, -theta(f)])], 'linear');
  track(main, `${bike.far.pedal.id}.rot`, [[0, -270], ...keysBike.map((f) => [f, -(theta(f) + 180)])], 'linear');
  // ---- kamera mengikuti sepeda (dihaluskan → ada sedikit "lag" alami)
  const camPts = []; const raw = (f) => 960 + (bx(f) - BX0); const sg = 12;
  for (let f = fA - 20; f <= rideEnd + 60; f += 6) { let a = 0, w = 0; for (let j = -3 * sg; j <= 3 * sg; j += 3) { const k = Math.exp(-j * j / (2 * sg * sg)); a += raw(f + j) * k; w += k; } camPts.push([f, a / w]); }
  track(main, 'cam.x', [[0, 960], ...camPts], 'cubic');
  // ---- keterangan
  const caps = [
    [WD.caption(sc, { text: 'Jalan mendekati sepeda', sub: 'Blend "Jalan" · berhenti tepat di samping sadel', name: 'Cap A' }), 10, 165],
    [WD.caption(sc, { text: 'Naik sepeda', sub: 'Keyframe pose + IK · tangan memegang stang, kaki menginjak pedal', name: 'Cap B' }), 175, 275],
    [WD.caption(sc, { text: 'Mengayuh', sub: 'IK kaki mengikuti engkol · roda berputar sesuai jarak · kamera mengikuti', name: 'Cap C' }), 290, Math.ceil(K.fE) - 34],
    [WD.caption(sc, { text: 'Turun dari sepeda', sub: 'Gerakan naik diputar balik (reverse) lalu lanjut berjalan', name: 'Cap D' }), dismount0 + 2, dismount1 + 20],
  ];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.activeAction = main.id;
  return { scene: sc, hero, A, bike, K, dismount0, dismount1, rideEnd };
}

// ============================================================ pembantu percakapan
const KEY_I = { i: 'linear', e: null };
/** mulut berbicara (skala Y berkedip) + kepala mengangguk kecil antara f0..f1 */
export function talkKeys(main, ch, f0, f1, seed = 1) {
  const r = rng(seed * 977 + 13); const mp = ch.key('mouth.sy'), hp = ch.key('head.r'), cp = ch.key('chest.r');
  setKey(main, mp, f0 - 1, 0.3, KEY_I);
  for (let f = f0; f < f1 - 4; f += 5) setKey(main, mp, f, r() > 0.28 ? 0.55 + r() * 0.75 : 0.3, KEY_I);
  setKey(main, mp, f1 - 2, 0.3, KEY_I);
  setKey(main, hp, f0 - 8, 0, { i: 'cubic', e: null });
  for (let f = f0 + 6; f < f1 - 10; f += 14) setKey(main, hp, f, (r() - 0.35) * 5, { i: 'cubic', e: null });
  setKey(main, hp, f1 + 8, 0, { i: 'cubic', e: null });
  setKey(main, cp, f0 - 8, 0, { i: 'cubic', e: null }); setKey(main, cp, (f0 + f1) / 2, 2.2, { i: 'cubic', e: null }); setKey(main, cp, f1 + 8, 0, { i: 'cubic', e: null });
}
/** anggukan kepala pendengar */
export function nod(main, ch, f, amp = 6) { const hp = ch.key('head.r'); for (const [d, v] of [[-8, 0], [0, amp], [8, -1], [16, amp * 0.6], [26, 0]]) setKey(main, hp, f + d, v, { i: 'cubic', e: null }); }
/** angkat tangan (FK) : menunjuk ke depan */
export function pointArm(main, ch, f0, f1, ang = -82) { const u = ch.key('uaN.r'), fa = ch.key('faN.r'); for (const [f, a, b] of [[f0 - 14, 0, -6], [f0 + 8, ang, -6], [f1, ang, -6], [f1 + 14, 0, -6]]) { setKey(main, u, f, a, { i: 'cubic', e: null }); setKey(main, fa, f, b, { i: 'cubic', e: null }); } }
/** melambai : lengan terangkat + lengan bawah berayun */
export function waveArm(main, ch, f0, f1) {
  const u = ch.key('uaN.r'), fa = ch.key('faN.r');
  setKey(main, u, f0 - 16, 0, { i: 'cubic', e: null }); setKey(main, u, f0 + 6, -158, { i: 'cubic', e: null }); setKey(main, u, f1, -158, { i: 'cubic', e: null }); setKey(main, u, f1 + 16, 0, { i: 'cubic', e: null });
  setKey(main, fa, f0 - 16, -6, { i: 'cubic', e: null }); let k = 0; for (let f = f0 + 6; f <= f1; f += 7) setKey(main, fa, f, k++ % 2 ? -14 : -48, { i: 'cubic', e: null }); setKey(main, fa, f1 + 16, -6, { i: 'cubic', e: null });
}
const sayLine = (sc, main, ch, text, f0, f1, side, x, y, seed) => {
  const w = Math.max(250, text.length * 25 + 90);
  const b = WD.bubble(sc, { text, x, y, w, h: 104, tail: side, name: `Ucapan ${ch.name} · ${text.slice(0, 12)}` });
  WD.showBetween(main, b, f0, f1, 7); talkKeys(main, ch, f0, f1, seed); return b;
};

// ============================================================ ADEGAN 3 : ngobrol + ambil barang
export function sceneTalk() {
  const D = 900; const sc = newScene({ name: '3 · Ngobrol & ambil barang', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  outdoorBackdrop(sc, main, { dur: D, seed: 17 });
  WD.lamp(sc, { x: 230, y: 880, name: 'Lampu kiri' }); WD.bush(sc, { x: 1650, y: 884, s: 1.1 });
  const TX = 1260, TOP = 150; // meja & tinggi permukaan (px)
  WD.table(sc, { x: TX, y: WD.GROUND_Y, w: 210, h: TOP });
  const boxTable = WD.gift(sc, { x: TX - 46, y: WD.GROUND_Y - TOP, s: 0.9, name: 'Kotak di meja' });
  const hero = makeCharacter(sc, { ...HERO, x: 0, y: WD.GROUND_Y }); addShadow(sc, hero);
  const npc = makeCharacter(sc, { ...NPC, x: 0, y: WD.GROUND_Y }); addShadow(sc, npc);
  // kotak yang dipegang (anak armature, terikat ke dada → ikut badan); disisipkan di bawah lengan dekat agar tangan tampak memegang
  const held = WD.gift(sc, { x: 56, y: -4, s: 0.7, into: hero.arm.id, bone: hero.b.chest, name: 'Kotak dipegang', opacity: 0 });
  { const arr = hero.arm.children; arr.splice(arr.indexOf(held.id), 1); arr.splice(arr.indexOf(hero.L['lengan dekat atas'].id), 0, held.id); }
  const HX1 = 1050, NX = 1470;
  const A = rigLife(sc, main, hero, { x: HX1 - 540, face: 1, walk: true });
  const B = rigLife(sc, main, npc, { x: NX + 720, face: -1, walk: true });
  A.go('Jalan', 0, 130, +1, 26); B.go('Jalan', 0, 150, -1, 26);
  A.turn(790, -1); A.go('Jalan', 800, 900, -1, 22); // hero berjalan keluar membawa kotak (didaftarkan sekarang agar integrasi konsisten)
  A.finish(3); A.x0 = HX1 - (A.xAt(130) - A.x0); A.finish(3);
  B.finish(3); B.x0 = NX - (B.xAt(150) - B.x0); B.finish(3);
  const HEAD_H = 470; // y bawah gelembung
  sayLine(sc, main, npc, 'Hai, Raka!', 175, 255, 'r', NX - 150, 330, 1);
  sayLine(sc, main, hero, 'Hai, Ayu! Apa kabar?', 275, 385, 'l', HX1 + 170, 330, 2);
  sayLine(sc, main, npc, 'Ini titipan untukmu!', 405, 515, 'r', NX - 170, 330, 3);
  pointArm(main, npc, 420, 505, -88); nod(main, hero, 410, 5);
  sayLine(sc, main, hero, 'Wah, terima kasih!', 535, 635, 'l', HX1 + 170, 330, 4);
  // ---- mengambil kotak (baked, keyframe pose + IK tangan)
  const P0 = 620, PL = 90, pick = P0 + 36; // frame mulai, lama, saat tangan menyentuh kotak
  const boxHand = [(TX - 46 - 40 - HX1) / 1.3, (WD.GROUND_Y - TOP - 30 - (WD.GROUND_Y - 177 * 1.3)) / 1.3]; // koordinat armature sisi dekat kotak
  const hold = [60, -14];
  const pk = kfPose({
    'hip.y': [[0, 6], [26, 36], [50, 38], [PL, 6]], 'hip.x': [[0, 0], [26, 22], [50, 22], [PL, 0]],
    'hip.r': [[0, 0], [26, 6], [PL, 0]], 'spine.r': [[0, 0], [26, 22], [50, 18], [PL, 0]], 'chest.r': [[0, 0], [26, 12], [PL, 0]], 'head.r': [[0, 0], [26, -16], [PL, 0]], 'neck.r': [[0, 0], [26, -6], [PL, 0]],
    'ikArmN.mix': [[0, 0], [8, 0], [28, 1], [PL, 1]], 'ikArmF.mix': [[0, 0], [8, 0], [28, 1], [PL, 1]],
    'handN.x': [[0, 2], [8, 2], [30, boxHand[0]], [38, boxHand[0]], [66, hold[0]], [PL, hold[0]]], 'handN.y': [[0, 12], [8, 12], [30, boxHand[1]], [38, boxHand[1]], [66, hold[1]], [PL, hold[1]]],
    'handF.x': [[0, 2], [8, 2], [30, boxHand[0] + 6], [38, boxHand[0] + 6], [66, hold[0] + 6], [PL, hold[0] + 6]], 'handF.y': [[0, 12], [8, 12], [30, boxHand[1] + 2], [38, boxHand[1] + 2], [66, hold[1] + 2], [PL, hold[1] + 2]],
  });
  bake(main, hero, (f) => pk(f - P0), { from: P0, to: P0 + PL, step: 5 });
  // setelah itu: pose pegang (konstan sampai akhir adegan), dengan kaki berdiri
  const holdPose = () => ({ 'ikArmN.mix': 1, 'ikArmF.mix': 1, 'handN.x': hold[0], 'handN.y': hold[1], 'handF.x': hold[0] + 6, 'handF.y': hold[1] + 2 });
  bake(main, hero, holdPose, { from: P0 + PL, to: D, step: D - P0 - PL, interp: 'linear' });
  setKey(main, held.id + '.opacity', pick - 1, 0, { i: 'step', e: null }); setKey(main, held.id + '.opacity', pick, 1, { i: 'step', e: null });
  setKey(main, boxTable.id + '.opacity', pick - 1, 1, { i: 'step', e: null }); setKey(main, boxTable.id + '.opacity', pick, 0, { i: 'step', e: null });
  // ---- perpisahan lalu hero berjalan keluar sambil membawa kotak
  sayLine(sc, main, npc, 'Dadah, sampai nanti!', 725, 820, 'r', NX - 170, 330, 5); waveArm(main, npc, 735, 820);
  // ---- keterangan
  const caps = [[WD.caption(sc, { text: 'Bertemu & berbicara dengan NPC', sub: 'Mulut = keyframe skala Y · kepala mengangguk · gelembung = layer teks (fade)', name: 'Cap A' }), 160, 600],
    [WD.caption(sc, { text: 'Mengambil barang & memegangnya', sub: 'IK tangan menggapai kotak · prop-swap: kotak meja → kotak di tangan (terikat ke tulang dada)', name: 'Cap B' }), 610, 730]];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.activeAction = main.id;
  return { scene: sc, hero, npc, A, B, held, boxTable, pick };
}

// ============================================================ ADEGAN 4 : rumah (mengetuk & membuka pintu)
const KC = { i: 'cubic', e: null };
const k = (act, path, f, v, i = KC) => setKey(act, path, f, Math.round(v * 1000) / 1000, i);
const S_HOUSE = 1.9;
export function sceneHouse() {
  const D = 460; const sc = newScene({ name: '4 · Rumah: ketuk & buka pintu', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  outdoorBackdrop(sc, main, { dur: D, seed: 23 });
  const HX = 1100, HY = 905; const hs = WD.houseExterior(sc, { x: HX, y: HY }); hs.g.sx = hs.g.sy = S_HOUSE;
  WD.bush(sc, { x: HX - 700, y: 900, s: 1.3 }); WD.bush(sc, { x: HX + 700, y: 902, s: 1.2, name: 'Semak 2' });
  const hero = makeCharacter(sc, { ...HERO, x: 0, y: WD.GROUND_Y }); addShadow(sc, hero);
  const hx = HX + 25; // hero berdiri tepat di depan gagang pintu
  const A = rigLife(sc, main, hero, { x: hx - 600, face: 1, walk: true });
  A.go('Jalan', 0, 120, +1, 26); A.finish(3); A.x0 = hx - (A.xAt(120) - A.x0); A.finish(3);
  const knobWorld = (sx) => HX + S_HOUSE * (-82 + 140 * sx), knobY = HY + S_HOUSE * -130;
  const toArm = (wx, wy) => [(wx - hx) / 1.3, (wy - (WD.GROUND_Y - 177 * 1.3)) / 1.3];
  // ---- mengetuk (FK) : lengan terangkat + lengan bawah mengayun
  const u = hero.key('uaN.r'), fa = hero.key('faN.r');
  for (const [f, a, b] of [[122, 0, -6], [136, -64, -40], [141, -64, -96], [147, -64, -44], [153, -64, -96], [159, -64, -44], [165, -64, -96], [171, -64, -44], [192, 0, -6]]) { k(main, u, f, a); k(main, fa, f, b); }
  const tok = WD.bubble(sc, { text: 'Tok tok tok!', x: hx + 120, y: 360, w: 300, h: 92, tail: 'l', name: 'Suara ketukan' }); WD.showBetween(main, tok, 138, 176, 6);
  // ---- gagang pintu (IK tangan) & pintu terbuka
  const kn = toArm(knobWorld(1), knobY);
  const mixN = hero.key('ikArmN.mix'), mixF = hero.key('ikArmF.mix'), hnx = hero.key('handN.x'), hny = hero.key('handN.y'), hfx = hero.key('handF.x'), hfy = hero.key('handF.y');
  const open0 = 214, open1 = 262; const sxAt = (f) => 1 - 0.88 * smooth((f - open0) / (open1 - open0));
  // tangan mendorong pintu hanya selama gagang masih di depan badan; lalu dilepas (pintu lanjut terbuka sendiri)
  let fRel = open1 + 4; for (let f = 206; f <= open1 + 4; f += 2) { if (toArm(knobWorld(sxAt(f)), knobY)[0] < 26) { fRel = f; break; } }
  for (const [f, v] of [[190, 0], [206, 1], [fRel, 1], [fRel + 14, 0]]) { k(main, mixN, f, v); k(main, mixF, f, v); }
  for (let f = 206; f <= fRel; f += 2) { const t = toArm(knobWorld(sxAt(f)), knobY); k(main, hnx, f, t[0]); k(main, hny, f, t[1]); k(main, hfx, f, t[0] - 4); k(main, hfy, f, t[1] + 3); }
  k(main, hnx, 190, 2); k(main, hny, 190, 12); k(main, hfx, 190, 2); k(main, hfy, 190, 12);
  k(main, hnx, fRel + 14, 2); k(main, hny, fRel + 14, 12); k(main, hfx, fRel + 14, 2); k(main, hfy, fRel + 14, 12);
  k(main, hero.key('spine.r'), 190, 0); k(main, hero.key('spine.r'), 208, 7); k(main, hero.key('spine.r'), fRel + 14, 0);
  for (let f = open0 - 4; f <= open1 + 4; f += 4) k(main, `${hs.leaf.id}.sx`, f, sxAt(f));
  k(main, `${hs.leaf.id}.sx`, 0, 1, { i: 'linear', e: null });
  for (const [f, v] of [[open0, 0], [open1, 1]]) { k(main, `${hs.glow.id}.opacity`, f, v, { i: 'linear', e: null }); k(main, `${hs.spill.id}.opacity`, f, v * 0.9, { i: 'linear', e: null }); }
  // ---- masuk ke rumah (berjalan ke dalam = kedalaman : mengecil, naik sedikit, memudar)
  const e0 = 282, e1 = 372;
  A.weight('Jalan', [[e0 - 2, 0], [e0 + 18, 1], [e1 - 14, 1], [e1 + 2, 0]]);
  const sc0 = 1.3, sc1 = 0.98, gy0 = WD.GROUND_Y, gy1 = WD.GROUND_Y - 34;
  for (let f = e0; f <= e1; f += 6) { const t = smooth((f - e0) / (e1 - e0)); const s = lerp(sc0, sc1, t), gy = lerp(gy0, gy1, t); k(main, hero.key('root.sx'), f, s); k(main, hero.key('root.sy'), f, s); k(main, hero.key('root.y'), f, gy - 177 * s); k(main, hero.key('root.x'), f, lerp(hx, HX - 6, t)); }
  k(main, hero.key('root.sy'), 0, 1.3, { i: 'linear', e: null }); k(main, hero.key('root.y'), 0, WD.GROUND_Y - 177 * 1.3, { i: 'linear', e: null });
  k(main, hero.key('root.x'), e0 - 1, hx);
  const opP = `${hero.arm.id}.opacity`; k(main, opP, 0, 1, { i: 'linear', e: null }); k(main, opP, e1 - 26, 1, { i: 'linear', e: null }); k(main, opP, e1, 0, { i: 'linear', e: null });
  const caps = [[WD.caption(sc, { text: 'Mengetuk lalu membuka pintu', sub: 'Pintu = layer ber-skala X (engsel di tepi kiri) · tangan IK mengikuti gagang', name: 'Cap A' }), 124, 268],
    [WD.caption(sc, { text: 'Masuk ke dalam rumah', sub: 'Skala + posisi akar berubah (kedalaman) · fade out · cahaya = layer opacity', name: 'Cap B' }), 286, 440]];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.transition = { type: 'fade', duration: 20 };
  sc.activeAction = main.id;
  return { scene: sc, hero, A, hs, e0, e1 };
}

// ============================================================ ADEGAN 5 : kamar (masuk, duduk, berbaring, tidur)
export function sceneRoom() {
  const D = 900; const sc = newScene({ name: '5 · Kamar: tidur', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  const room = WD.roomInterior(sc);
  const hero = makeCharacter(sc, { ...HERO, x: 0, y: WD.GROUND_Y }); addShadow(sc, hero);
  // selimut menutupi badan : harus di depan hero → dipindah ke atas urutan (selimut dibuat sebelum hero)
  { const arr = sc.root; arr.splice(arr.indexOf(room.blanket.id), 1); arr.push(room.blanket.id); }
  // lapisan malam & Z (di atas semuanya)
  const night = vec(sc, 'Lapisan malam', R(0, 0, WD.W, WD.H, 0, '#070b24'), { opacity: 0, parallax: 0 });
  const DX = 270, enter0 = 8, enter1 = 56, bedX = 1425;
  const A = rigLife(sc, main, hero, { x: DX, face: 1, walk: true });
  // pintu: terbuka lalu menutup di belakang hero
  k(main, `${room.leaf.id}.sx`, 0, 0.1, { i: 'linear', e: null }); k(main, `${room.leaf.id}.sx`, 70, 0.1); k(main, `${room.leaf.id}.sx`, 104, 1);
  // hero muncul dari ambang pintu (kebalikan adegan 4) lalu berjalan ke tempat tidur
  const sc0 = 0.98, sc1 = 1.3, gy0 = WD.GROUND_Y - 34, gy1 = WD.GROUND_Y; const walk0 = 56, walk1 = 260;
  A.weight('Jalan', [[enter0 - 2, 0], [enter0 + 14, 1], [walk1 - 4, 1], [walk1 + 24, 0]]);
  for (let f = enter0; f <= enter1; f += 6) { const t = smooth((f - enter0) / (enter1 - enter0)); const s = lerp(sc0, sc1, t), gy = lerp(gy0, gy1, t); k(main, hero.key('root.sx'), f, s); k(main, hero.key('root.sy'), f, s); k(main, hero.key('root.y'), f, gy - 177 * s); }
  k(main, hero.key('root.sx'), 0, sc0, { i: 'step', e: null }); k(main, hero.key('root.sy'), 0, sc0, { i: 'linear', e: null }); k(main, hero.key('root.y'), 0, gy0 - 177 * sc0, { i: 'linear', e: null });
  const opP = `${hero.arm.id}.opacity`; k(main, opP, 0, 0, { i: 'linear', e: null }); k(main, opP, enter0, 0, { i: 'linear', e: null }); k(main, opP, enter0 + 22, 1, { i: 'linear', e: null });
  const V = 4.5 * 1.3; A.segs.push({ f0: walk0, f1: walk1, vel: (f) => V * smooth((f - walk0) / 22) * smooth((walk1 - f) / 28) });
  A.finish(3);
  // atur ulang jarak: berhenti tepat di bedX
  A.x0 = DX; { const d = A.xAt(walk1) - DX; A.segs.forEach((sg) => { if (sg.vel) { const sc_ = (bedX - DX) / d; const old = sg.vel; sg.vel = (f) => old(f) * sc_; } }); } A.finish(3);
  // ---- duduk di tepi kasur (baked)
  const sit0 = 292, sitL = 60; const L0 = 372, LL = 90; // duduk 60f, berbaring 90f
  const sit = kfPose({ 'hip.y': [[0, 6], [30, 30], [sitL, 50]], 'hip.x': [[0, 0], [sitL, -6]], 'spine.r': [[0, 0], [sitL, -4]], 'footN.x': [[0, 12], [sitL, 64]], 'footF.x': [[0, -12], [sitL, 46]], 'footN.y': [[0, 166], [sitL, 166]], 'footF.y': [[0, 166], [sitL, 166]], 'head.r': [[0, 0], [sitL, 6]], 'uaN.r': [[0, 0], [sitL, 28]], 'faN.r': [[0, -6], [sitL, -56]], 'uaF.r': [[0, 0], [sitL, 26]], 'faF.r': [[0, -6], [sitL, -52]] });
  const S1 = sit(sitL);
  bake(main, hero, (f) => sit(f - sit0), { from: sit0, to: sit0 + sitL, step: 5 });
  // berbaring: rotasi akar −90° (kepala ke kiri / bantal), kaki lurus, tangan di sisi badan
  const lie = kfPose({
    'hip.y': [[0, S1['hip.y']], [LL, 0]], 'hip.x': [[0, S1['hip.x']], [LL, 0]], 'spine.r': [[0, -4], [LL, 0]], 'chest.r': [[0, 0], [LL, 0]], 'head.r': [[0, 6], [LL, -4]],
    'footN.x': [[0, S1['footN.x']], [LL, 6]], 'footF.x': [[0, S1['footF.x']], [LL, -4]], 'footN.y': [[0, 166], [LL, 163]], 'footF.y': [[0, 166], [LL, 163]], 'footN.phi': [[0, 0], [LL, 0]],
    'uaN.r': [[0, 28], [LL, 8]], 'faN.r': [[0, -56], [LL, -4]], 'uaF.r': [[0, 26], [LL, 5]], 'faF.r': [[0, -52], [LL, -3]],
  });
  bake(main, hero, (f) => lie(f - L0), { from: L0, to: L0 + LL, step: 5 });
  bake(main, hero, () => lie(LL), { from: L0 + LL, to: D, step: D - L0 - LL, interp: 'linear' });
  // akar: ke posisi kasur, lalu terguling −90°; pinggul di tengah kasur, kepala di bantal
  const lieX = 1520, lieY = 905 - 125 - 31; // y pinggul saat telentang di atas kasur
  const rX = hero.key('root.x'), rY = hero.key('root.y'), rR = hero.key('root.rot');
  for (let f = L0; f <= L0 + LL; f += 6) { const t = smooth((f - L0) / LL); k(main, rX, f, lerp(bedX, lieX, t)); k(main, rY, f, lerp(WD.GROUND_Y - 177 * 1.3, lieY, t)); k(main, rR, f, -90 * t); }
  k(main, rR, 0, 0, { i: 'linear', e: null });
  // bayangan hilang saat berbaring
  k(main, `${hero.shadow.id}.opacity`, L0, 1, { i: 'linear', e: null }); k(main, `${hero.shadow.id}.opacity`, L0 + 24, 0, { i: 'linear', e: null });
  // ---- tidur : selimut, lampu padam, mata menutup, Z melayang
  const T = L0 + LL; const blP = `${room.blanket.id}.opacity`;
  k(main, blP, T + 8, 0, { i: 'linear', e: null }); k(main, blP, T + 34, 1, { i: 'linear', e: null });
  const lampOff = T + 70;
  k(main, `${room.lampGlow.id}.opacity`, lampOff, 1, { i: 'linear', e: null }); k(main, `${room.lampGlow.id}.opacity`, lampOff + 40, 0, { i: 'linear', e: null });
  k(main, `${night.id}.opacity`, lampOff, 0, { i: 'linear', e: null }); k(main, `${night.id}.opacity`, lampOff + 50, 0.5, { i: 'linear', e: null });
  k(main, `${room.moonGlow.id}.opacity`, lampOff, 0.55, { i: 'linear', e: null }); k(main, `${room.moonGlow.id}.opacity`, lampOff + 60, 1, { i: 'linear', e: null });
  A.weight('Jalan', []); // (tidak ada)
  const blinkP = wpath(A.blink); k(main, blinkP, T + 20, 1, { i: 'linear', e: null }); k(main, blinkP, T + 30, 0, { i: 'linear', e: null });
  const eye = hero.key('eye.sy'), mouth = hero.key('mouth.sy'); k(main, eye, T + 20, 1, { i: 'linear', e: null }); k(main, eye, T + 40, 0.1, { i: 'linear', e: null }); k(main, mouth, T + 30, 0.3, { i: 'linear', e: null }); k(main, mouth, T + 60, 0.2, { i: 'linear', e: null });
  const zs = []; for (let i = 0; i < 3; i++) zs.push(textLayer2(sc, 'Z', 1300 + i * 8, 690, 44 + i * 14, `Z ${i + 1}`));
  zs.forEach((z, i) => { for (let s0 = T + 80 + i * 36; s0 < D; s0 += 108) { const x0 = 1300 + i * 8; k(main, `${z.id}.x`, s0, x0, { i: 'linear', e: null }); k(main, `${z.id}.x`, s0 + 107, x0 + 70, { i: 'linear', e: null }); k(main, `${z.id}.y`, s0, 690, { i: 'linear', e: null }); k(main, `${z.id}.y`, s0 + 107, 520, { i: 'linear', e: null }); k(main, `${z.id}.opacity`, s0, 0, { i: 'linear', e: null }); k(main, `${z.id}.opacity`, s0 + 24, 1, { i: 'linear', e: null }); k(main, `${z.id}.opacity`, s0 + 84, 1, { i: 'linear', e: null }); k(main, `${z.id}.opacity`, s0 + 107, 0, { i: 'linear', e: null }); } });
  const caps = [[WD.caption(sc, { text: 'Masuk kamar', sub: 'Pintu menutup di belakang hero · hero muncul dari ambang pintu (skala + fade)', name: 'Cap A' }), 6, 270],
    [WD.caption(sc, { text: 'Duduk lalu berbaring', sub: 'Pose keyframe + rotasi akar −90° · kaki IK · napas = Blend Add', name: 'Cap B' }), 292, T + 30],
    [WD.caption(sc, { text: 'Tidur nyenyak', sub: 'Lampu padam (opacity) · mata menutup · "Z" melayang dengan keyframe berulang', name: 'Cap C' }), T + 50, D - 10]];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.activeAction = main.id;
  return { scene: sc, hero, A, room, night, T };
}
const wpath = (bl) => `blend.${bl.id}.w`;
function textLayer2(sc, text, x, y, size, name) { return WD2.textLayer(sc, name, text, { x, y, size, weight: '800', fill: '#cfe3ff', opacity: 0, strokeColor: '#1c2a5c', strokeWidth: 3 }); }

// ============================================================ ADEGAN 6 : lari ke kanan, kamera mengikuti
/** gerak tokoh sepanjang adegan 6: jalan pelan → berlari → melambat; fungsi murni untuk jadwal (dipakai tes) */
export const RUN_PLAN = { x0: 300, walk: [20, 150], run: [150, 460], slow: [460, 560], wide: 3800 };
export function sceneRun() {
  const D = 620; const sc = newScene({ name: '6 · Lari ke kanan (kamera mengikuti)', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  const P = RUN_PLAN;
  outdoorBackdrop(sc, main, { dur: D, seed: 41, wide: P.wide });
  // rambu gerak: lampu & semak tiap ±700 px agar kecepatan kamera terbaca jelas
  for (let i = 0, x = 700; x < 4900; i++, x += 700) { if (i % 2 === 0) WD.lamp(sc, { x, y: 880, name: `Lampu ${i + 1}` }); else WD.bush(sc, { x: x + 60, y: 884, s: 1 + 0.15 * (i % 3), name: `Semak ${i + 1}` }); }
  const hero = makeCharacter(sc, { ...HERO, x: P.x0, y: WD.GROUND_Y }); addShadow(sc, hero);
  const A = rigLife(sc, main, hero, { x: P.x0, face: 1, walk: true, run: true });
  A.go('Jalan', P.walk[0], P.walk[1], +1, 26); A.go('Lari', P.run[0], P.run[1], +1, 30); A.go('Jalan', P.slow[0], P.slow[1], +1, 40);
  A.finish(3);
  // kamera: mengintai sedikit di depan tokoh, dihaluskan (gauss) → "lag" alami; awal & akhir dikunci ke tepi dunia
  const raw = (f) => Math.max(960, A.xAt(Math.min(D, Math.max(0, f))) + 210); const sg = 14, camPts = [];
  for (let f = 0; f <= D; f += 6) { let a = 0, w = 0; for (let j = -3 * sg; j <= 3 * sg; j += 3) { const k = Math.exp(-j * j / (2 * sg * sg)); a += raw(f + j) * k; w += k; } camPts.push([f, a / w]); }
  track(main, 'cam.x', camPts, 'cubic');
  const caps = [
    [WD.caption(sc, { text: 'Mulai berjalan', sub: 'Blend "Jalan" naik bertahap · kamera masih diam di awal', name: 'Cap A' }), 8, 142],
    [WD.caption(sc, { text: 'Lari ke kanan', sub: 'Blend "Lari" · kaki IK + fase melayang · kamera mengikuti (keyframe cam.x dihaluskan)', name: 'Cap B' }), 160, 440],
    [WD.caption(sc, { text: 'Melambat lalu berhenti', sub: 'Bobot "Lari" turun, "Jalan" mengambil alih, lalu napas (Blend additive)', name: 'Cap C' }), 470, 604],
  ];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.activeAction = main.id;
  return { scene: sc, hero, A, camPts };
}

// ============================================================ ADEGAN 7 : tampilan HD-2D (efek) + render
export const LOOK_PLAN = { x0: 200, walk: [40, 300], showFrom: 120, showTo: 180 };
export function sceneLook() {
  const D = 720; const sc = newScene({ name: '7 · Tampilan HD-2D: efek & render', width: WD.W, height: WD.H, duration: D });
  const main = sc.actions[0]; main.name = 'Utama'; main.length = D;
  const P = LOOK_PLAN;
  outdoorBackdrop(sc, main, { dur: D, seed: 53 });
  WD.lamp(sc, { x: 360, y: 880, name: 'Lampu kiri' }); WD.lamp(sc, { x: 1700, y: 880, name: 'Lampu kanan' }); WD.bush(sc, { x: 900, y: 884, s: 1.2 }); WD.bench(sc, { x: 1250, y: 884 });
  const hero = makeCharacter(sc, { ...HERO, x: P.x0, y: WD.GROUND_Y }); addShadow(sc, hero);
  const A = rigLife(sc, main, hero, { x: P.x0, face: 1, walk: true });
  A.go('Jalan', P.walk[0], P.walk[1], +1, 26); A.finish(3);
  // Adjustment layer "Look HD-2D" di atas semua layer gambar (keterangan dibuat sesudahnya → tetap bersih): efek sama seperti panel Efek
  const adj = newLayer('adjustment', { name: 'Look HD-2D', x: 0, y: 0, opacity: 0 });
  const mkFx = (type, params) => newFx(type, { ...defaultFxParams(type), ...params });
  const tilt = mkFx('tiltShift', { focus: 0.62, band: 0.9, blur: 9, angle: 0 });
  adj.fx = [tilt, mkFx('glow', { radius: 26, intensity: 0.13, passes: 1, color: '#fff2d6' }), mkFx('colorCorrection', { brightness: -0.02, contrast: 0.12, saturation: 0.2 }), mkFx('vignette', { amount: 0.5, size: 0.62 }), mkFx('grain', { amount: 0.08, size: 1, speed: 12 })];
  addLayer(sc, adj);
  track(main, `${adj.id}.opacity`, [[0, 0], [P.showFrom, 0], [P.showTo, 1]], 'cubic');
  track(main, `${adj.id}.fx.${tilt.id}.band`, [[P.showTo, 0.9], [P.showTo + 140, 0.2]], 'cubic'); // zona fokus menyempit → efek miniatur terasa
  const caps = [
    [WD.caption(sc, { text: 'Tanpa efek: vektor bersih', sub: 'Layer vektor + rig · belum ada Adjustment layer', name: 'Cap A' }), 8, 112],
    [WD.caption(sc, { text: 'Adjustment layer "Look HD-2D"', sub: 'Tilt-Shift + Glow + Color Correction + Vignette + Grain · parameter bisa di-keyframe', name: 'Cap B' }), 126, 340],
    [WD.caption(sc, { text: 'Render: mutu HD / HDR hingga 4K', sub: 'Pengaturan proyek → Render & mesin · ekspor memakai pengaturan yang sama', name: 'Cap C' }), 354, 530],
    [WD.caption(sc, { text: 'Gambar sendiri? Impor lalu Auto Rig', sub: 'File → Impor gambar → panel Auto Rig → pilih Gaya seni (HD 2D, Vector, Live2D, …)', name: 'Cap D' }), 544, 706],
  ];
  caps.forEach(([c, a, b]) => WD.showBetween(main, c, a, b));
  sc.activeAction = main.id;
  return { scene: sc, hero, A, adj, tilt };
}
