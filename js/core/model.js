/**
 * KOPE STUDIO - model.js
 * Struktur data proyek (JSON murni, bisa di-serialize & di-undo dengan snapshot).
 *
 * project  { format, version, id, meta, settings{width,height,fps}, assets{id:meta}, scenes[], activeScene }
 * scene    { id,name,duration,range[2],auto?,autoRange?,background,root[ids],layers{id:layer},actions[],activeAction,blends[],camera,audio[],transition }
 * layer    { id,name,kind,visible,locked,opacity,blend,x,y,rot,sx,sy,skew,pivot,anchor,parent,fx[],mask,clip,matte,isMatte,parallax,role, ...khusus kind }
 *   kind: image | raster | vector | text | group | armature | adjustment | particles | null
 * action   { id,name,length,loop,tracks{path:[{f,v,i,e}]},markers[] }
 */
import { uid, clone } from './util.js';

export const FORMAT_VERSION = 1;
export const BLEND_MODES = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter'];
export const BLEND_LABELS = { 'source-over': 'Normal', lighter: 'Tambah (Add)' };

export function newProject({ name = 'Proyek Baru', width = 1280, height = 720, fps = 24, duration = 120, auto = false } = {}) {
  const sc = newScene({ name: 'Scene 1', width, height, duration, auto });
  return {
    format: 'kopeproject', version: FORMAT_VERSION, id: uid('prj'),
    meta: { name, created: Date.now(), modified: Date.now(), author: '' },
    settings: { width, height, fps, render: { quality: 'hd', engine: 'auto', res: 'project' } },
    assets: {}, scenes: [sc], activeScene: sc.id,
  };
}

export function newAction(name = 'Aksi', length = 120) {
  return { id: uid('act'), name, length, loop: false, tracks: {}, markers: [] };
}

export function newScene({ name = 'Scene', width = 1280, height = 720, duration = 120, auto = false } = {}) {
  const act = newAction('Aksi 1', duration);
  return {
    id: uid('sc'), name, duration, range: [0, duration - 1], ...(auto ? { auto: true, autoRange: true } : {}),
    background: { mode: 'color', color: '#ffffff', color2: '#8aa4ff', angle: 90 },
    root: [], layers: {},
    actions: [act], activeAction: act.id, blends: [],
    camera: { enabled: true, x: width / 2, y: height / 2, zoom: 1, rot: 0, shake: 0, shakeFreq: 6, shakeSeed: 1, follow: null, followLag: 0, followOffX: 0, followOffY: 0 },
    audio: [], transition: { type: 'none', duration: 12 },
  };
}

const COMMON = () => ({
  visible: true, locked: false, opacity: 1, blend: 'source-over',
  x: 0, y: 0, rot: 0, sx: 1, sy: 1, skew: 0,
  pivot: { x: 0, y: 0 }, anchor: { x: 0, y: 0 },
  parent: null, fx: [], mask: null, clip: false, matte: null, isMatte: false,
  parallax: 1, role: 'normal', bone: null, mesh: null, color: null,
});

export function newLayer(kind, o = {}) {
  const base = { id: uid('l'), name: o.name || KIND_LABEL[kind] || kind, kind, ...COMMON() };
  const extra = {
    image: { asset: null, w: 0, h: 0, variants: [], variant: 0 },
    raster: { w: 0, h: 0 },
    vector: { shapes: [] },
    text: { text: 'Teks', font: 'Inter, Arial, sans-serif', size: 72, weight: '700', italic: false, fill: '#ffffff', align: 'center', lineHeight: 1.2, strokeColor: '#000000', strokeWidth: 0 },
    group: { children: [], open: true },
    armature: { children: [], open: true, rig: newRig() },
    adjustment: {},
    particles: { emitter: newEmitter() },
    null: {},
  }[kind] || {};
  const l = Object.assign(base, clone(extra), o);
  return l;
}
export const KIND_LABEL = { image: 'Gambar', raster: 'Raster', vector: 'Vektor', text: 'Teks', group: 'Grup', armature: 'Armature', adjustment: 'Adjustment', particles: 'Partikel', null: 'Null' };
export const isContainer = (l) => l && (l.kind === 'group' || l.kind === 'armature');
export const isBitmapKind = (l) => l && (l.kind === 'image' || l.kind === 'raster');

export function newRig() { return { bones: {}, order: [], iks: [], controllers: [], showBones: true, secondary: true }; }

export function newEmitter() {
  return { rate: 30, life: 1.2, lifeVar: 0.4, speed: 160, speedVar: 80, angle: -90, spread: 40, gravity: 120, size: 10, sizeEnd: 2, color: '#ffd166', colorEnd: '#ff4d6d', alpha: 1, alphaEnd: 0, shape: 'circle', seed: 7, max: 300, glow: true, w: 0, h: 0 };
}

export function newFill(color = '#ffffff') { return { type: 'solid', color, stops: [{ o: 0, c: color }, { o: 1, c: '#000000' }], x1: 0, y1: 0, x2: 100, y2: 0 }; }
export function newStroke(color = '#000000', width = 0) { return { color, width, cap: 'round', join: 'round', dash: 0 }; }
export function newNode(x, y, ix = 0, iy = 0, ox = 0, oy = 0) { return { x, y, ix, iy, ox, oy }; }
export function newShape(nodes, closed = true, fill = newFill(), stroke = newStroke()) {
  return { id: uid('sh'), closed, nodes, fill, stroke };
}

export function newFx(type, params) { return { id: uid('fx'), type, enabled: true, params: params || {} }; }

export function newMarker(f, name = 'Marker', color = '#ffb020') { return { id: uid('mk'), f, name, color }; }

export function newAudioClip(assetId, name, dur) {
  return { id: uid('au'), asset: assetId, name, start: 0, trimIn: 0, trimOut: dur || 0, volume: 1, fadeIn: 0, fadeOut: 0, muted: false, solo: false, dur: dur || 0 };
}

export const RESOLUTIONS = [
  { n: '1920×1080 (Full HD)', w: 1920, h: 1080 }, { n: '1280×720 (HD)', w: 1280, h: 720 }, { n: '854×480 (SD)', w: 854, h: 480 },
  { n: '1080×1920 (Vertikal 9:16)', w: 1080, h: 1920 }, { n: '1080×1080 (Persegi)', w: 1080, h: 1080 }, { n: '3840×2160 (4K)', w: 3840, h: 2160 }, { n: '2560×1440 (QHD)', w: 2560, h: 1440 }, { n: '4096×2160 (4K DCI)', w: 4096, h: 2160 }, { n: '640×360', w: 640, h: 360 },
];
