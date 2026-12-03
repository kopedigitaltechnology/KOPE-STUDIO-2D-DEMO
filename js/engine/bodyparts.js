/**
 * KOPE STUDIO - bodyparts.js : definisi bagian tubuh karakter (kunci, label, bone, urutan z, grup).
 * Berkas PUBLIK: dipakai panel "Bagian" (rig manual) dan juga mesin Auto Rig (autorig/parts.js mengekspor ulang tabel ini),
 * sehingga manual & otomatis memakai satu sumber kebenaran.
 */
// z naik = digambar paling atas. Lengan di BAWAH badan (ujung bahu tersembunyi di bawah badan) dan tiap bagian meluas ke bawah bagian yang lebih tinggi. bone = bone utama; nb = bone tetangga yang boleh ikut mempengaruhi (untuk blending sendi).
export const PART_DEFS = [
  { key: 'hairBack', label: 'Rambut belakang', bone: 'Head', nb: ['Neck'], z: 1, group: 'hair' },
  { key: 'foot.R', label: 'Kaki (telapak) kanan', bone: 'Foot.R', nb: ['Shin.R'], z: 2, group: 'foot', side: 'R' },
  { key: 'foot.L', label: 'Kaki (telapak) kiri', bone: 'Foot.L', nb: ['Shin.L'], z: 2, group: 'foot', side: 'L' },
  { key: 'shin.R', label: 'Betis kanan', bone: 'Shin.R', nb: ['Thigh.R', 'Foot.R'], z: 3, group: 'leg', side: 'R' },
  { key: 'shin.L', label: 'Betis kiri', bone: 'Shin.L', nb: ['Thigh.L', 'Foot.L'], z: 3, group: 'leg', side: 'L' },
  { key: 'thigh.R', label: 'Paha kanan', bone: 'Thigh.R', nb: ['Pelvis', 'Shin.R'], z: 4, group: 'leg', side: 'R' },
  { key: 'thigh.L', label: 'Paha kiri', bone: 'Thigh.L', nb: ['Pelvis', 'Shin.L'], z: 4, group: 'leg', side: 'L' },
  { key: 'pelvis', label: 'Pinggul', bone: 'Pelvis', nb: ['Spine', 'Thigh.L', 'Thigh.R'], z: 5, group: 'body' },
  { key: 'torso', label: 'Badan', bone: 'Chest', nb: ['Spine', 'Pelvis', 'Neck', 'Shoulder.L', 'Shoulder.R'], z: 6, group: 'body' },
  { key: 'neck', label: 'Leher', bone: 'Neck', nb: ['Head', 'Chest'], z: 5.4, group: 'body' },
  { key: 'upperArm.R', label: 'Lengan atas kanan', bone: 'UpperArm.R', nb: ['Shoulder.R', 'Forearm.R', 'Chest'], z: 5.1, group: 'arm', side: 'R' },
  { key: 'upperArm.L', label: 'Lengan atas kiri', bone: 'UpperArm.L', nb: ['Shoulder.L', 'Forearm.L', 'Chest'], z: 5.1, group: 'arm', side: 'L' },
  { key: 'foreArm.R', label: 'Lengan bawah kanan', bone: 'Forearm.R', nb: ['UpperArm.R', 'Hand.R'], z: 5.2, group: 'arm', side: 'R' },
  { key: 'foreArm.L', label: 'Lengan bawah kiri', bone: 'Forearm.L', nb: ['UpperArm.L', 'Hand.L'], z: 5.2, group: 'arm', side: 'L' },
  { key: 'hand.R', label: 'Tangan kanan', bone: 'Hand.R', nb: ['Forearm.R'], z: 5.3, group: 'hand', side: 'R' },
  { key: 'hand.L', label: 'Tangan kiri', bone: 'Hand.L', nb: ['Forearm.L'], z: 5.3, group: 'hand', side: 'L' },
  { key: 'head', label: 'Kepala / wajah', bone: 'Head', nb: ['Neck'], z: 11, group: 'head' },
  { key: 'hairFront', label: 'Rambut depan (poni)', bone: 'Head', nb: ['Neck'], z: 12, group: 'hair' },
  { key: 'eye.R', label: 'Mata kanan', bone: 'Head', nb: [], z: 13, group: 'face', side: 'R' },
  { key: 'eye.L', label: 'Mata kiri', bone: 'Head', nb: [], z: 13, group: 'face', side: 'L' },
  { key: 'mouth', label: 'Mulut', bone: 'Head', nb: [], z: 13, group: 'face' },
];

export const PART_BY_KEY = Object.fromEntries(PART_DEFS.map((p) => [p.key, p]));
export const partLabel = (k) => PART_BY_KEY[k]?.label || k;
/** grup tampilan untuk UI + penggabungan: kunci grup -> {label, keys[]} */
export const PART_GROUPS = [
  { key: 'head', label: 'Kepala', keys: ['hairBack', 'head', 'hairFront', 'eye.R', 'eye.L', 'mouth'] },
  { key: 'body', label: 'Badan', keys: ['neck', 'torso', 'pelvis'] },
  { key: 'armR', label: 'Lengan kanan', keys: ['upperArm.R', 'foreArm.R', 'hand.R'] },
  { key: 'armL', label: 'Lengan kiri', keys: ['upperArm.L', 'foreArm.L', 'hand.L'] },
  { key: 'legR', label: 'Kaki kanan', keys: ['thigh.R', 'shin.R', 'foot.R'] },
  { key: 'legL', label: 'Kaki kiri', keys: ['thigh.L', 'shin.L', 'foot.L'] },
];
