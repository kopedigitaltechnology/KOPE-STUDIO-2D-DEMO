/**
 * KOPE STUDIO - tutorial/index.js : proyek tutorial bawaan "16:9 60 fps".
 * Dibangun dari kode (bukan berkas biner): tujuh adegan beranimasi yang dibuat dengan fitur software itu sendiri —
 * rigging + IK, Action siklus (loop), Blend (mix/add), keyframe, kamera parallax, prop-swap, transisi scene.
 * Tanpa AI, tanpa jaringan, tanpa sprite sheet.
 */
import { newProject } from '../../core/model.js';
import { sceneWalk, sceneBike, sceneTalk, sceneHouse, sceneRoom, sceneRun, sceneLook } from './scenes.js';

export const TUTORIAL_NAME = '16:9 60 fps';
export const TUTORIAL_SCENES = ['1 · Jalan kanan-kiri & lari', '2 · Naik sepeda', '3 · Ngobrol & ambil barang', '4 · Rumah: ketuk & buka pintu', '5 · Kamar: tidur', '6 · Lari ke kanan (kamera mengikuti)', '7 · Tampilan HD-2D: efek & render'];

/** bangun proyek tutorial baru (objek proyek biasa; belum disimpan ke IndexedDB sampai pengguna menyimpan) */
export function buildTutorialProject() {
  const p = newProject({ name: TUTORIAL_NAME, width: 1920, height: 1080, fps: 60, duration: 600 });
  const scenes = [sceneWalk(), sceneBike(), sceneTalk(), sceneHouse(), sceneRoom(), sceneRun(), sceneLook()].map((r) => r.scene);
  scenes.forEach((s, i) => { s.transition = i < scenes.length - 1 ? { type: 'fade', duration: 20 } : { type: 'none', duration: 12 }; });
  p.scenes = scenes; p.activeScene = scenes[0].id; p.meta.author = 'FIHERA STUDIO';
  return p;
}

let thumb = null;
/** cuplikan JPEG (data URL) adegan 1 untuk kartu di Beranda; hanya membangun adegan 1 (murah) dan di-cache */
export async function tutorialThumbnail(w = 640, h = 360) {
  if (thumb) return thumb;
  const { renderToCanvas } = await import('../render.js');
  const r = sceneWalk(); const sc = r.scene; const proj = { settings: { width: 1920, height: 1080, fps: 60 }, assets: {}, scenes: [sc], activeScene: sc.id };
  const c = renderToCanvas(proj, sc, 150, { width: w, height: h });
  thumb = c.toDataURL('image/jpeg', 0.82); return thumb;
}
