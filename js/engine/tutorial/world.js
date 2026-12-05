/**
 * KOPE STUDIO - tutorial/world.js : latar & properti (langit, awan bergerak, kota, pohon, trotoar, rumah, kamar, sepeda, barang).
 * Semua dibuat dari bentuk vektor + layer (tanpa gambar bitmap). Latar parallax memakai layer root ber-`parallax`.
 */
import { R, E, POLY, LINE, LG, RG, RING, PLINE, SMOOTH, DASH, vec, group, textLayer, rng, shade, rad, lerp } from './kit.js';
import { setKey } from '../anim.js';

export const W = 1920, H = 1080;
export const GROUND_Y = 930; // y telapak karakter di trotoar

const PAL = ['#f4a261', '#e76f51', '#8ecae6', '#bde0fe', '#cdb4db', '#ffafcc', '#b5e48c', '#f9c74f', '#a8dadc', '#e5989b'];

/** gerak linear sebuah properti layer antara dua frame (awan, asap, dll.) */
export function drift(act, layer, prop, v0, v1, f0, f1) { setKey(act, `${layer.id}.${prop}`, f0, v0, { i: 'linear', e: null }); setKey(act, `${layer.id}.${prop}`, f1, v1, { i: 'linear', e: null }); }
/** rentetan key berulang (loop semu) : pts [[f,v],...] */
export function keys(act, layer, prop, pts, interp = 'linear') { for (const [f, v] of pts) setKey(act, `${layer.id}.${prop}`, f, v, { i: interp, e: null }); }

// ---------- langit ----------
export function sky(scene, { top = '#62b8ff', bottom = '#ffe7bf', sun = true } = {}) {
  scene.background = { mode: 'gradient', color: top, color2: bottom, angle: 90 };
  const out = {};
  if (sun) {
    const g = group(scene, 'Matahari', { parallax: 0 });
    vec(scene, 'Cahaya matahari', E(1480, 190, 190, 190, RG(1480, 190, 190, [[0, 'rgba(255,236,170,0.75)'], [0.55, 'rgba(255,226,140,0.22)'], [1, 'rgba(255,226,140,0)']])), { into: g.id });
    vec(scene, 'Matahari', E(1480, 190, 62, 62, LG(1480, 128, 1480, 252, [[0, '#fff3b0'], [1, '#ffc94d']])), { into: g.id });
    out.sun = g;
  }
  return out;
}

/** awan: tiap awan layer sendiri agar bisa bergerak berbeda kecepatan. Mengembalikan daftar awan. */
export function clouds(scene, { n = 5, seed = 3, parallax = 0.05, x0 = 80, x1 = 1800, y0 = 90, y1 = 330 } = {}) {
  const r = rng(seed); const out = []; const g = group(scene, 'Awan', { parallax });
  for (let i = 0; i < n; i++) {
    const s = 0.7 + r() * 0.9, cx = lerp(x0, x1, (i + 0.4 * r()) / n), cy = lerp(y0, y1, r());
    const puffs = [E(0, 0, 90 * s, 40 * s, '#ffffff'), E(-62 * s, 10 * s, 56 * s, 30 * s, '#ffffff'), E(66 * s, 12 * s, 62 * s, 30 * s, '#ffffff'), E(-8 * s, -26 * s, 56 * s, 36 * s, '#ffffff')];
    out.push(vec(scene, 'Awan ' + (i + 1), puffs, { into: g.id, x: cx, y: cy, opacity: 0.92 }));
  }
  return out;
}

/** bukit bergelombang (kontur dari jumlah sinus → halus tanpa bezier) */
export function hills(scene, { color = '#9fd8b8', y = 700, amp = 90, seed = 5, parallax = 0.12, x0 = -200, x1 = 2400, name = 'Bukit' } = {}) {
  const r = rng(seed); const p1 = r() * 6, p2 = r() * 6, f1 = 260 + r() * 140, f2 = 110 + r() * 70; const pts = [];
  for (let x = x0; x <= x1; x += 80) pts.push([x, y - amp * (0.55 + 0.3 * Math.sin(x / f1 + p1) + 0.15 * Math.sin(x / f2 + p2))]);
  pts.push([x1, H + 60], [x0, H + 60]);
  return vec(scene, name, POLY(pts, color), { parallax });
}

/** barisan gedung latar (jendela = satu garis putus-putus per baris → ringan) */
export function city(scene, { x0 = -100, x1 = 2400, base = 800, parallax = 0.3, seed = 11, hMin = 200, hMax = 420, tone = 0, name = 'Kota', windows = true } = {}) {
  const r = rng(seed); const g = group(scene, name, { parallax }); let x = x0; let i = 0;
  while (x < x1) {
    const w = 190 + Math.floor(r() * 140), h = hMin + r() * (hMax - hMin), c = shade(PAL[Math.floor(r() * PAL.length)], tone);
    const sh = [R(0, -h, w, h, 0, c), R(-6, -h - 14, w + 12, 16, 0, shade(c, -0.28))];
    const cell = Math.max(14, Math.floor((w - 24) / (2 * Math.max(2, Math.floor(w / 56))))); const n = Math.max(2, Math.floor((w - 24) / (2 * cell)));
    const rows = Math.max(2, Math.floor(h / 78)); const x0w = 12 + (w - 24 - (2 * n - 1) * cell) / 2;
    if (windows) for (let b = 0; b < rows; b++) sh.push(DASH(x0w, -h + 40 + b * 70, x0w + (2 * n - 1) * cell, -h + 40 + b * 70, r() > 0.5 ? '#fff0b8' : shade('#7fa8c9', tone), 34, cell));
    vec(scene, `Gedung ${++i}`, sh, { into: g.id, x, y: base }); x += w + 10 + r() * 40;
  }
  return g;
}

/** pohon dengan tajuk bulat */
function treeShapes(s, c1, c2) { return [R(-10 * s, -150 * s, 20 * s, 150 * s, 0, '#7a5230'), E(-40 * s, -166 * s, 62 * s, 54 * s, c2), E(44 * s, -170 * s, 64 * s, 56 * s, c2), E(2 * s, -204 * s, 76 * s, 66 * s, c1)]; }
export function trees(scene, { x0 = 0, x1 = 2400, base = 880, parallax = 0.6, seed = 21, gap = [400, 760], sMin = 0.7, sMax = 1.1, name = 'Pohon' } = {}) {
  const r = rng(seed); const g = group(scene, name, { parallax }); let x = x0 + r() * 120; let i = 0;
  while (x < x1) { const s = lerp(sMin, sMax, r()); vec(scene, `Pohon ${++i}`, treeShapes(s, shade('#4caf6a', r() * 0.1 - 0.05), '#3e9a5c'), { into: g.id, x, y: base }); x += lerp(gap[0], gap[1], r()); }
  return g;
}

/** trotoar + jalan (p=1) */
export function street(scene, { x0 = -300, x1 = 2300, top = 860 } = {}) {
  const w = x1 - x0; const g = group(scene, 'Trotoar & jalan', { parallax: 1 });
  vec(scene, 'Rumput', R(x0, top - 40, w, 50, 0, '#6cc07a'), { into: g.id });
  vec(scene, 'Trotoar', R(x0, top, w, 170, 0, LG(0, top, 0, top + 170, [[0, '#ddd6c6'], [1, '#c9c2b2']])), { into: g.id });
  vec(scene, 'Paving', DASH(x0, top + 85, x1, top + 85, 'rgba(120,110,95,0.16)', 170, 180), { into: g.id });
  vec(scene, 'Garis paving', LINE(x0, top + 70, x1, top + 70, 'rgba(120,110,95,0.3)', 3), { into: g.id });
  vec(scene, 'Tepi trotoar', R(x0, top + 170, w, 18, 0, '#9d9686'), { into: g.id });
  vec(scene, 'Jalan', R(x0, top + 188, w, H - top - 188 + 40, 0, LG(0, top + 188, 0, H, [[0, '#4b5060'], [1, '#383c49']])), { into: g.id });
  vec(scene, 'Marka jalan', DASH(x0 + 40, top + 236, x1, top + 236, '#f4f1e8', 8, 120), { into: g.id });
  return g;
}

export function lamp(scene, { x, y = 880, into = null, parallax = 1, name = 'Lampu jalan' } = {}) {
  const sh = [R(-8, -330, 16, 330, 4, '#3d4452'), R(-24, 0, 48, 14, 5, '#2f3540'), R(-10, -352, 70, 12, 6, '#3d4452'), R(34, -346, 40, 24, 8, '#ffe9a0'), E(54, -330, 18, 8, '#fff7cf')];
  return vec(scene, name, sh, { x, y, parallax, into });
}
export function bush(scene, { x, y = 880, s = 1, into = null, name = 'Semak' } = {}) { return vec(scene, name, [E(0, -26 * s, 70 * s, 34 * s, '#3f9d5a'), E(-44 * s, -18 * s, 40 * s, 24 * s, '#4cae68'), E(46 * s, -20 * s, 44 * s, 26 * s, '#379153')], { x, y, into }); }
export function bench(scene, { x, y = GROUND_Y, into = null } = {}) {
  return vec(scene, 'Bangku', [R(-120, -62, 240, 16, 5, '#a8692f'), R(-120, -108, 240, 12, 4, '#b8793b'), R(-120, -90, 240, 12, 4, '#a8692f'), R(-104, -46, 14, 46, 3, '#3d4452'), R(90, -46, 14, 46, 3, '#3d4452'), R(-112, -112, 10, 66, 3, '#3d4452'), R(102, -112, 10, 66, 3, '#3d4452')], { x, y, into });
}
export function table(scene, { x, y = GROUND_Y, w = 200, h = 118, into = null } = {}) {
  return vec(scene, 'Meja', [R(-w / 2 - 8, -h, w + 16, 16, 5, '#b8793b'), R(-w / 2 + 12, -h + 16, 14, h - 16, 3, '#8c5a2a'), R(w / 2 - 26, -h + 16, 14, h - 16, 3, '#8c5a2a'), R(-w / 2 + 12, -h + 40, w - 24, 8, 2, '#8c5a2a')], { x, y, into });
}
/** kotak hadiah : pusat alas di (0,0) */
export function giftShapes(s = 1) { const w = 84 * s, h = 70 * s; return [R(-w / 2, -h, w, h, 6, '#ff6b6b', ['#c94a4a', 2]), R(-w / 2 - 4, -h - 14, w + 8, 20, 5, '#ff8787', ['#c94a4a', 2]), R(-8 * s, -h - 14, 16 * s, h + 14, 0, '#ffd166'), E(-16 * s, -h - 26 * s, 20 * s, 14 * s, '#ffd166'), E(16 * s, -h - 26 * s, 20 * s, 14 * s, '#ffd166'), E(0, -h - 20 * s, 8 * s, 8 * s, '#f4b942')]; }
export function gift(scene, { x, y, s = 1, into = null, bone = null, name = 'Kotak hadiah', ...o } = {}) { return vec(scene, name, giftShapes(s), { x, y, into, bone, ...o }); }

/** gelembung ucapan; teks di tengah. tail: 'l' | 'r' */
export function bubble(scene, { text, x, y, w = 330, h = 110, tail = 'l', size = 44, into = null, name = 'Gelembung' }) {
  const g = group(scene, name, { x, y, into, opacity: 0 });
  const tx = tail === 'l' ? -w / 2 + 70 : w / 2 - 70, dir = tail === 'l' ? -1 : 1;
  vec(scene, name + ' · bentuk', [R(-w / 2, -h / 2, w, h, 28, '#ffffff', ['#2b2f3a', 5]), POLY([[tx - 22, h / 2 - 2], [tx + dir * 6, h / 2 + 44], [tx + 26, h / 2 - 2]], '#ffffff', ['#2b2f3a', 5], true), R(tx - 20, h / 2 - 8, 44, 12, 0, '#ffffff')], { into: g.id });
  textLayer(scene, name + ' · teks', text, { into: g.id, size, weight: '700', fill: '#2b2f3a', font: 'Inter, Arial, sans-serif' });
  return g;
}
/** caption tutorial di bagian atas bingkai (opacity di-key oleh scene) */
export function caption(scene, { text, sub = '', y = 70, name = 'Keterangan' }) {
  const g = group(scene, name, { x: W / 2, y, opacity: 0, parallax: 0 });
  vec(scene, name + ' · latar', R(-640, -46, 1280, sub ? 112 : 78, 22, 'rgba(18,22,34,0.78)'), { into: g.id });
  textLayer(scene, name + ' · judul', text, { into: g.id, y: -8, size: 40, weight: '800', fill: '#ffffff' });
  if (sub) textLayer(scene, name + ' · sub', sub, { into: g.id, y: 36, size: 28, weight: '500', fill: '#9fe0ff' });
  return g;
}
/** tampilkan layer antara f0 dan f1 dengan fade 6f */
export function showBetween(act, layer, f0, f1, fade = 8) {
  const p = `${layer.id}.opacity`; const keys = [[Math.max(0, f0 - fade), 0], [f0, 1], [f1, 1], [f1 + fade, 0]];
  for (const [f, v] of keys) setKey(act, p, f, v, { i: 'linear', e: null });
}

// ---------- sepeda ----------
/** sepeda samping menghadap +x. Origin grup = titik tanah di bawah braket kayuh. */
export function makeBike(scene, { x, y = GROUND_Y, color = '#e63946' }) {
  const dark = '#1f2430', metal = '#c9d1dc';
  const grp = group(scene, 'Sepeda', { x, y });
  const rearC = [-98, -64], frontC = [102, -64], BB = [0, -60];
  const wheel = (name, c) => {
    const g = group(scene, name, { x: c[0], y: c[1], into: grp.id });
    const sp = []; for (let a = 0; a < 8; a++) { const t = a * Math.PI / 4; sp.push(LINE(0, 0, Math.cos(t) * 54, Math.sin(t) * 54, '#aeb7c4', 2)); }
    vec(scene, name + ' · ban', [RING(0, 0, 59, dark, 11), RING(0, 0, 53, metal, 3)], { into: g.id });
    vec(scene, name + ' · jari-jari', sp, { into: g.id });
    vec(scene, name + ' · tanda putar', [E(40, 0, 6, 4, '#ff9f1c'), E(-40, 0, 6, 4, '#ff9f1c')], { into: g.id }); // reflektor agar putaran terlihat
    vec(scene, name + ' · as', E(0, 0, 9, 9, '#8d99ae'), { into: g.id });
    return g;
  };
  vec(scene, 'Bayangan sepeda', E(0, 2, 150, 11, 'rgba(20,24,40,0.28)'), { into: grp.id });
  const rear = wheel('Roda belakang', rearC), front = wheel('Roda depan', frontC);
  const seatC = [-34, -150], head = [80, -152];
  vec(scene, 'Rantai & gir', [RING(0, -60, 20, '#8d99ae', 4), LINE(0, -80, -98, -72, '#4a4f5e', 3), LINE(0, -40, -98, -56, '#4a4f5e', 3)], { into: grp.id });
  vec(scene, 'Rangka', [LINE(BB[0], BB[1], seatC[0], seatC[1], color, 9), LINE(seatC[0], seatC[1], head[0], head[1] - 6, color, 9), LINE(BB[0], BB[1], head[0] - 4, head[1] + 4, color, 10), LINE(BB[0], BB[1], rearC[0], rearC[1], color, 7), LINE(seatC[0], seatC[1], rearC[0], rearC[1], color, 6), LINE(head[0] - 2, head[1] - 10, head[0] + 6, head[1] + 12, '#7d8597', 9), LINE(head[0] + 6, head[1] + 12, frontC[0], frontC[1], '#7d8597', 6), LINE(seatC[0], seatC[1], seatC[0] - 2, seatC[1] - 18, '#7d8597', 7)], { into: grp.id });
  vec(scene, 'Sadel', POLY([[-62, -172], [-8, -170], [-2, -162], [-60, -160]], dark), { into: grp.id });
  vec(scene, 'Stang', [LINE(head[0] - 2, head[1] - 10, head[0] - 6, head[1] - 34, '#7d8597', 8), LINE(head[0] - 6, head[1] - 34, head[0] + 22, head[1] - 38, dark, 9), LINE(head[0] + 22, head[1] - 38, head[0] + 28, head[1] - 22, dark, 8), E(head[0] + 4, head[1] - 22, 14, 10, '#ffe66d')], { into: grp.id });
  // engkol (berputar) + pedal (menahan arah horizontal)
  const mkCrank = (name, ang, back) => { const c = group(scene, name, { x: BB[0], y: BB[1], rot: ang, into: grp.id }); vec(scene, name + ' · lengan', LINE(0, 0, 34, 0, back ? '#5b6270' : metal, 8), { into: c.id }); const p = vec(scene, name + ' · pedal', [R(-14, -4, 28, 8, 3, back ? '#2a2f3a' : dark)], { into: c.id, x: 34, y: 0, rot: -ang }); return { crank: c, pedal: p }; };
  const farCr = mkCrank('Engkol jauh', 270, true);
  const nearCr = mkCrank('Engkol dekat', 90, false);
  // di-reorder: engkol jauh berada di belakang rangka? (disisipkan setelah rantai) — cukup urutan pembuatan di atas
  return { grp, rear, front, far: farCr, near: nearCr, BB, rearC, frontC, seatC, head, grip: [head[0] + 24, head[1] - 34], saddleTop: [-34, -172], radius: 64 };
}
export const pedalPos = (bike, angDeg, far = false) => { const a = rad(angDeg + (far ? 180 : 0)); return [bike.BB[0] + Math.cos(a) * 34, bike.BB[1] + Math.sin(a) * 34]; };

// ---------- rumah (luar) ----------
export function houseExterior(scene, { x, y = 880, name = 'Rumah' }) {
  const g = group(scene, name, { x, y });
  const wall = '#f6e7cb', trim = '#c9a77c', roof = '#c8553d';
  vec(scene, 'Atap', [POLY([[-360, -520], [0, -760], [360, -520]], roof, ['#8f3a28', 4]), R(-380, -526, 760, 24, 6, '#a8442f'), R(190, -720, 56, 130, 4, '#a85a3a')], { into: g.id });
  vec(scene, 'Dinding', [R(-340, -520, 680, 520, 0, wall), R(-340, -70, 680, 70, 0, '#e8d3ad'), R(-340, -520, 680, 14, 0, trim)], { into: g.id });
  const win = (wx, wy, nm) => vec(scene, nm, [R(wx - 66, wy - 70, 132, 140, 6, '#fffaf0', ['#a8895b', 6]), R(wx - 56, wy - 60, 112, 120, 3, LG(0, wy - 60, 0, wy + 60, [[0, '#9bd2ff'], [1, '#d6efff']])), R(wx - 3, wy - 60, 6, 120, 0, '#fffaf0'), R(wx - 56, wy - 3, 112, 6, 0, '#fffaf0'), R(wx - 80, wy + 70, 160, 14, 4, '#b98e55')], { into: g.id });
  win(-220, -300, 'Jendela kiri'); win(220, -300, 'Jendela kanan');
  vec(scene, 'Teras', [R(-150, -14, 300, 14, 0, '#bdb4a2'), R(-120, 0, 240, 14, 0, '#a89f8e')], { into: g.id });
  vec(scene, 'Ambang pintu', R(-96, -290, 192, 290, 6, '#a8895b'), { into: g.id });
  const inner = vec(scene, 'Ruang dalam pintu', R(-82, -278, 164, 278, 0, LG(0, -278, 0, 0, [[0, '#3a2a22'], [1, '#6b4a33']])), { into: g.id });
  const glow = vec(scene, 'Cahaya dalam', R(-82, -278, 164, 278, 0, LG(0, -278, 0, 0, [[0, 'rgba(255,214,130,0.0)'], [1, 'rgba(255,214,130,0.85)']])), { into: g.id, opacity: 0 });
  const leaf = vec(scene, 'Daun pintu', [R(0, -278, 164, 278, 0, '#8b5a3c', ['#5e3a24', 4]), R(18, -258, 128, 108, 4, '#7a4c31', ['#5e3a24', 3]), R(18, -128, 128, 108, 4, '#7a4c31', ['#5e3a24', 3]), E(140, -130, 9, 9, '#ffd166')], { into: g.id, x: -82, y: 0 });
  const spill = vec(scene, 'Cahaya di lantai', POLY([[-82, 0], [82, 0], [210, 60], [-210, 60]], 'rgba(255,214,130,0.0)'), { into: g.id, opacity: 0 });
  vec(scene, 'Nomor rumah', [R(104, -230, 56, 40, 6, '#2d6a4f'), ], { into: g.id });
  textLayer(scene, 'Nomor', '12', { into: g.id, x: 132, y: -210, size: 28, weight: '800', fill: '#ffffff' });
  vec(scene, 'Keset', R(-80, 14, 160, 14, 5, '#8d5a3b'), { into: g.id });
  return { g, leaf, glow, inner, spill };
}

// ---------- kamar (dalam) ----------
/** kamar tidur sisi-potong. Mengembalikan layer-layer yang dianimasikan. */
export function roomInterior(scene) {
  scene.background = { mode: 'color', color: '#2a2438', color2: '#2a2438', angle: 90 };
  const o = {};
  vec(scene, 'Dinding', [R(0, 0, W, 810, 0, LG(0, 0, 0, 810, [[0, '#f3dcb8'], [1, '#e8c99c']])), DASH(0, 380, W, 380, 'rgba(160,110,70,0.10)', 760, 110)]);
  vec(scene, 'Lis dinding', [R(0, 640, W, 170, 0, '#dcbc8c'), R(0, 636, W, 10, 0, '#c29d6b'), R(0, 800, W, 16, 0, '#8c6a4a')]);
  vec(scene, 'Lantai', [R(0, 816, W, H - 816, 0, LG(0, 816, 0, H, [[0, '#b8825a'], [1, '#8f5f3d']])), LINE(0, 872, W, 872, 'rgba(60,35,20,0.28)', 3), LINE(0, 936, W, 936, 'rgba(60,35,20,0.28)', 3), LINE(0, 1008, W, 1008, 'rgba(60,35,20,0.28)', 3)]);
  // jendela + langit malam
  const wx = 860, wy = 330;
  vec(scene, 'Langit malam', R(wx - 150, wy - 150, 300, 300, 0, LG(0, wy - 150, 0, wy + 150, [[0, '#0f1738'], [1, '#2a3a74']])));
  const stars = []; const rs = rng(5); for (let i = 0; i < 9; i++) stars.push(E(wx - 130 + rs() * 260, wy - 130 + rs() * 190, 2.6 + rs() * 2, 2.6 + rs() * 2, '#fffbe0'));
  o.stars = vec(scene, 'Bintang', stars);
  o.moonGlow = vec(scene, 'Cahaya bulan', E(wx + 70, wy - 70, 110, 110, RG(wx + 70, wy - 70, 110, [[0, 'rgba(255,248,210,0.55)'], [1, 'rgba(255,248,210,0)']])), { opacity: 0.55 });
  vec(scene, 'Bulan', [E(wx + 70, wy - 70, 36, 36, '#fff6cf'), E(wx + 58, wy - 78, 8, 8, '#f0e3b0'), E(wx + 84, wy - 58, 6, 6, '#f0e3b0')]);
  vec(scene, 'Bingkai jendela', [R(wx - 168, wy - 168, 336, 22, 4, '#a8895b'), R(wx - 168, wy + 146, 336, 22, 4, '#a8895b'), R(wx - 168, wy - 168, 22, 336, 4, '#a8895b'), R(wx + 146, wy - 168, 22, 336, 4, '#a8895b'), R(wx - 5, wy - 150, 10, 300, 0, '#a8895b'), R(wx - 150, wy - 5, 300, 10, 0, '#a8895b'), R(wx - 190, wy + 168, 380, 18, 5, '#b98e55')]);
  vec(scene, 'Tirai', [POLY([[wx - 230, wy - 190], [wx - 140, wy - 190], [wx - 120, wy + 170], [wx - 240, wy + 170]], '#d96c6c'), POLY([[wx + 140, wy - 190], [wx + 230, wy - 190], [wx + 240, wy + 170], [wx + 120, wy + 170]], '#d96c6c'), R(wx - 250, wy - 204, 500, 14, 6, '#8c5a2a')]);
  // pintu (kiri)
  const dx = 270, dy = 806;
  vec(scene, 'Kusen pintu', R(dx - 112, dy - 560, 224, 560, 6, '#9a7a4e'));
  vec(scene, 'Luar pintu', R(dx - 96, dy - 540, 192, 540, 0, LG(0, dy - 540, 0, dy, [[0, '#101a3d'], [1, '#243566']])));
  o.leaf = vec(scene, 'Daun pintu', [R(0, -540, 192, 540, 0, '#8b5a3c', ['#5e3a24', 4]), R(20, -510, 152, 220, 4, '#7a4c31', ['#5e3a24', 3]), R(20, -260, 152, 220, 4, '#7a4c31', ['#5e3a24', 3]), E(158, -270, 10, 10, '#ffd166')], { x: dx - 96, y: dy, sx: 0.1 });
  // tempat tidur (sisi panjang menghadap kamera)
  const by = 905;
  vec(scene, 'Rangka kasur', [R(1210, by - 270, 36, 270, 6, '#7a4a2a'), R(1210, by - 290, 36, 24, 10, '#8c5a2a'), R(1754, by - 160, 30, 160, 6, '#7a4a2a'), R(1230, by - 85, 540, 34, 6, '#8c5a2a'), R(1236, by - 52, 22, 52, 3, '#6b3f22'), R(1742, by - 52, 22, 52, 3, '#6b3f22')]);
  vec(scene, 'Kasur', [R(1246, by - 135, 508, 54, 14, '#f5f1e8', ['#cfc7b4', 3]), R(1246, by - 100, 508, 18, 6, '#6c8ebf')]);
  vec(scene, 'Bantal', E(1318, by - 148, 62, 26, '#ffffff', ['#cfc7b4', 3]));
  o.blanket = vec(scene, 'Selimut', [R(1380, by - 168, 380, 90, 24, '#5b8def', ['#3f6bc4', 3]), DASH(1400, by - 130, 1750, by - 130, 'rgba(255,255,255,0.18)', 14, 26)], { opacity: 0 });
  // meja samping + lampu
  vec(scene, 'Meja samping', [R(1030, by - 150, 110, 12, 4, '#b8793b'), R(1038, by - 138, 94, 138, 4, '#8c5a2a'), R(1046, by - 120, 78, 4, 0, '#6b3f22'), R(1046, by - 70, 78, 4, 0, '#6b3f22')]);
  vec(scene, 'Lampu meja', [R(1076, by - 188, 8, 38, 3, '#4a4f5e'), POLY([[1050, by - 188], [1110, by - 188], [1096, by - 244], [1064, by - 244]], '#ffd98a', ['#c9a24d', 3])]);
  o.lampGlow = vec(scene, 'Cahaya lampu', E(1080, by - 220, 300, 260, RG(1080, by - 220, 300, [[0, 'rgba(255,214,130,0.55)'], [1, 'rgba(255,214,130,0)']])), { opacity: 1 });
  // karpet + bingkai
  vec(scene, 'Karpet', E(820, 960, 330, 46, 'rgba(180,60,60,0.55)'));
  vec(scene, 'Bingkai foto', [R(1420, 250, 190, 140, 6, '#8c5a2a'), R(1432, 262, 166, 116, 2, LG(0, 262, 0, 378, [[0, '#8ecae6'], [1, '#bde0fe']])), POLY([[1432, 378], [1500, 310], [1550, 350], [1598, 300], [1598, 378]], '#6cc07a')]);
  return o;
}
