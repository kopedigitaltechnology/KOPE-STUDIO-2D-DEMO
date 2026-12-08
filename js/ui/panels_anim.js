/** KOPE STUDIO - panels_anim.js : panel Aksi (clip, blend, asisten animasi), Scene (kamera, transisi, latar), Audio (klip, waveform, lip-sync MANUAL). */
import { h, uid, clone, pickFiles, fmtTC, clamp } from '../core/util.js';
import { App, sc, activeAction, commit, setScene, setFrame, setTool, selLayers, Assets, fps } from '../core/app.js';
import { bus } from '../core/bus.js';
import { newAction, newScene } from '../core/model.js';
import { setAuto as setSceneAuto, fmtLen, sceneLen } from '../core/duration.js';
import { EASES, EASE_NAMES, INTERP_LABELS, setInterp, addAnticipation, addFollowThrough, applyOverlap, smoothTrack, simplifyTrack, setKey, channelLabel } from '../engine/anim.js';
import { TRANSITIONS } from '../engine/render.js';
import { AudioEngine, drawWaveform } from '../engine/audio.js';
import { importAudio } from '../engine/importers.js';
import { registerPanel } from './dock.js';
import { numField, slider, check, select as selField, colorField, textField, section, button, form, toast, promptBox, confirmBox } from './widgets.js';
import { getAnim, setP, invalidate } from './edit.js';
import { icon } from './icons.js';

const S = (f, label, get, set, o = {}) => f.add(numField({ label, get, set, ...o }));

/** key yang jadi target asisten animasi: seleksi di timeline, atau semua key di frame sekarang milik seleksi */
export function targetKeys() {
  const act = activeAction();
  let sel = (App.selKeys || []).filter((s) => act.tracks[s.path]?.some((k) => k.f === s.f));
  if (sel.length) return sel;
  const own = (p) => { const o = p.split('.')[0]; return App.sel.layers.includes(o) || (p.startsWith('cam.') && App.sel.cam); };
  sel = []; for (const p in act.tracks) if (own(p)) { const k = act.tracks[p].find((x) => x.f === App.frame); if (k) sel.push({ path: p, f: k.f }); }
  return sel;
}
const pathsOf = (sel) => [...new Set(sel.map((s) => s.path))];

// ---------- AKSI ----------
registerPanel({
  id: 'actions', title: 'Aksi', icon: 'timeline', dock: 'right', events: ['change', 'selection', 'scene', 'frame'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    const o = { antF: 4, antA: 0.25, ftF: 4, ftA: 0.2, ovF: 2, ovD: 0.85, smS: 1.5, simE: 0.5, ease: 'easeInOut', interp: 'bezier' };
    const sk = () => { const s = sc(); return [s.id, s.activeAction, s.actions.map((a) => a.id + a.name).join(','), (s.blends || []).map((b) => b.id + b.action + b.mode).join(','), (App.selKeys || []).length].join('|'); };
    const done = (msg, label) => { invalidate(); commit(label); toast(msg); };
    function build() {
      f = form(); body.replaceChildren(); const scene = sc(), act = activeAction();
      const list = h('div', { class: 'alist' }, scene.actions.map((a) => h('div', { class: 'arow' + (a.id === act.id ? ' sel' : ''), onclick: () => { scene.activeAction = a.id; commit('Pilih aksi'); } }, icon('timeline', 13), h('span', { class: 'bn' }, a.name), h('small', {}, a.length + 'f'))));
      body.append(section('Aksi (clip animasi)', [list,
        h('div', { class: 'btnrow' },
          button('Baru', () => { const a = newAction(`Aksi ${scene.actions.length + 1}`, scene.duration); scene.actions.push(a); scene.activeAction = a.id; commit('Aksi baru'); }, { ic: 'plus' }),
          button('Duplikat', () => { const a = clone(act); a.id = uid('act'); a.name = act.name + ' salinan'; scene.actions.push(a); scene.activeAction = a.id; commit('Duplikat aksi'); }, { ic: 'copy' }),
          button('Hapus', async () => { if (scene.actions.length < 2) return toast('Minimal satu aksi'); if (!(await confirmBox(`Hapus aksi "${act.name}"?`))) return; scene.actions = scene.actions.filter((a) => a !== act); scene.blends = (scene.blends || []).filter((b) => b.action !== act.id); scene.activeAction = scene.actions[0].id; commit('Hapus aksi'); }, { ic: 'trash' })),
        f.add(textField({ label: 'Nama', get: () => act.name, set: (v) => { act.name = v || act.name; } })),
        S(f, 'Panjang (frame)', () => act.length, (v) => { act.length = Math.max(1, Math.round(v)); }, { min: 1, max: 100000, step: 1 }),
        f.add(check({ label: 'Ulang (loop) aksi ini', get: () => !!act.loop, set: (v) => { act.loop = v; } })),
        h('p', { class: 'hint' }, 'Setiap aksi menyimpan keyframe sendiri (mis. Jalan, Lari, Diam). Satu aksi aktif ditampilkan; aksi lain bisa dicampur lewat Blend.')], { key: 'actlist' }));
      // blend
      const others = scene.actions.filter((a) => a.id !== act.id); const bl = (scene.blends || []);
      const bitems = [];
      for (const b of bl) {
        const wp = `blend.${b.id}.w`; const wf = slider({ label: 'Bobot', get: () => getAnim()[wp] ?? b.weight ?? 1, set: (v) => setP(wp, v), min: 0, max: 1, step: 0.01 }); f.add(wf);
        bitems.push(h('div', { class: 'ikbox' }, h('div', { class: 'fxhead' }, h('input', { type: 'checkbox', checked: b.enabled !== false, onchange: (e) => { b.enabled = e.target.checked; commit('Blend aktif'); } }), h('b', {}, scene.actions.find((a) => a.id === b.action)?.name || '?'), h('span', { class: 'spacer' }), h('button', { class: 'ibtn sm', onclick: () => { scene.blends = bl.filter((x) => x !== b); commit('Hapus blend'); } }, icon('trash', 13))),
          wf.el, f.add(selField({ label: 'Mode', get: () => b.mode || 'mix', set: (v) => { b.mode = v; }, options: [['mix', 'Campur (mix)'], ['add', 'Tambah (additive)']] })), S(f, 'Offset waktu (frame)', () => b.offset || 0, (v) => { b.offset = Math.round(v); }, { step: 1 })));
      }
      if (others.length) { const sel = h('select', {}, others.map((a) => h('option', { value: a.id }, a.name))); bitems.push(h('div', { class: 'ptool' }, sel, button('Tambah blend', () => { (scene.blends ||= []).push({ id: uid('bl'), action: sel.value, mode: 'mix', weight: 0.5, offset: 0, enabled: true }); commit('Tambah blend'); }, { ic: 'plus' }))); }
      else bitems.push(h('p', { class: 'hint' }, 'Buat aksi kedua untuk mencampur gerakan (motion blending).'));
      body.append(section('Motion blending', bitems, { key: 'blend', open: bl.length > 0 }));
      // asisten
      const sel = targetKeys(); const n = sel.length;
      const ease = h('select', {}, EASE_NAMES.map((e) => h('option', { value: e }, e))); ease.value = o.ease; ease.onchange = () => { o.ease = ease.value; };
      const ip = h('select', {}, Object.entries(INTERP_LABELS).map(([k, v]) => h('option', { value: k }, v))); ip.value = o.interp; ip.onchange = () => { o.interp = ip.value; };
      const mk = (label, get, set, mi, ma, st) => f.add(numField({ label, get, set, min: mi, max: ma, step: st }));
      body.append(section('Asisten animasi', [
        h('p', { class: 'hint' }, n ? `Target: ${n} keyframe (${pathsOf(sel).length} kanal).` : 'Pilih keyframe di timeline, atau pilih layer lalu letakkan playhead pada frame yang punya key.'),
        h('div', { class: 'ptool' }, h('span', {}, 'Interpolasi'), ip, h('span', {}, 'Ease'), ease), h('div', { class: 'btnrow' }, button('Terapkan ke key', () => { if (!n) return toast('Tidak ada key terpilih'); setInterp(act, sel, o.interp, o.interp === 'bezier' ? (EASES[o.ease] || EASES.easeInOut) : null); done(`${n} key diubah`, 'Interpolasi key'); })),
        mk('Antisipasi: frame', () => o.antF, (v) => { o.antF = v; }, 1, 24, 1), mk('Antisipasi: jumlah', () => o.antA, (v) => { o.antA = v; }, 0.05, 1, 0.05),
        button('Antisipasi', () => { let c = 0; for (const s of sel) if (addAnticipation(act, s.path, s.f, o.antF, o.antA)) c++; c ? done(`${c} antisipasi ditambahkan`, 'Antisipasi') : toast('Butuh key sebelumnya dengan nilai berbeda'); }),
        mk('Follow-through: frame', () => o.ftF, (v) => { o.ftF = v; }, 1, 24, 1), mk('Follow-through: lewat', () => o.ftA, (v) => { o.ftA = v; }, 0.05, 1, 0.05),
        button('Follow-through (overshoot)', () => { let c = 0; for (const s of sel) if (addFollowThrough(act, s.path, s.f, o.ftF, o.ftA)) c++; c ? done(`${c} follow-through ditambahkan`, 'Follow-through') : toast('Butuh key sebelumnya dengan nilai berbeda'); }),
        mk('Overlap: geser/level (f)', () => o.ovF, (v) => { o.ovF = v; }, 1, 12, 1), mk('Overlap: redaman', () => o.ovD, (v) => { o.ovD = v; }, 0.3, 1, 0.05),
        button('Overlap rantai bone dari bone terpilih', () => { const arm = sc().layers[App.sel.layers[0]]; if (arm?.kind !== 'armature' || !App.sel.bone) return toast('Pilih armature & bone akar rantai'); const c = applyOverlap(sc(), arm, App.sel.bone, act, o.ovF, o.ovD); done(`Overlap pada ${c} kanal`, 'Overlap'); }),
        mk('Haluskan: sigma', () => o.smS, (v) => { o.smS = v; }, 0.5, 8, 0.5),
        button('Haluskan gerakan (smoothing)', () => { let c = 0; for (const p of pathsOf(sel)) if (smoothTrack(act, p, o.smS)) c++; c ? done(`${c} kanal dihaluskan`, 'Smoothing') : toast('Butuh kanal dengan ≥3 key'); }),
        mk('Sederhanakan: toleransi', () => o.simE, (v) => { o.simE = v; }, 0.01, 50, 0.1),
        button('Kurangi keyframe (simplify)', () => { let c = 0; for (const p of pathsOf(sel)) c += simplifyTrack(act, p, o.simE); done(`${c} key dibuang`, 'Simplify'); }),
        h('p', { class: 'hint' }, 'Secondary motion otomatis: aktifkan "pegas" pada bone di panel Rig.')], { key: 'assist', open: false }));
      f.sync();
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } else f.sync(); } };
  },
});

// ---------- SCENE / KAMERA ----------
registerPanel({
  id: 'scene', title: 'Scene', icon: 'scene', dock: 'right', events: ['change', 'scene', 'selection', 'frame'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    const sk = () => { const s = sc(); return [s.id, App.project.scenes.map((x) => x.id + x.name).join(','), s.background.mode, s.camera.enabled, s.camera.follow, s.transition.type, Object.keys(s.layers).length].join('|'); };
    function build() {
      f = form(); body.replaceChildren(); const scene = sc(), P = App.project, cam = scene.camera;
      body.append(section('Scene', [h('div', { class: 'alist' }, P.scenes.map((s) => h('div', { class: 'arow' + (s.id === scene.id ? ' sel' : ''), onclick: () => setScene(s.id) }, icon('scene', 13), h('span', { class: 'bn' }, s.name), h('small', {}, sceneLen(s) + 'f' + (s.auto ? ' ⟳' : ''))))),
        h('div', { class: 'btnrow' },
          button('Baru', () => { const s = newScene({ name: `Scene ${P.scenes.length + 1}`, width: P.settings.width, height: P.settings.height, duration: scene.duration, auto: !!scene.auto }); P.scenes.push(s); setScene(s.id); commit('Scene baru'); }, { ic: 'plus' }),
          button('Duplikat', () => { const s = clone(scene); s.id = uid('sc'); s.name = scene.name + ' salinan'; P.scenes.splice(P.scenes.indexOf(scene) + 1, 0, s); setScene(s.id); commit('Duplikat scene'); }, { ic: 'copy' }),
          button('Hapus', async () => { if (P.scenes.length < 2) return toast('Minimal satu scene'); if (!(await confirmBox(`Hapus scene "${scene.name}"?`))) return; const i = P.scenes.indexOf(scene); P.scenes.splice(i, 1); setScene(P.scenes[Math.max(0, i - 1)].id); commit('Hapus scene'); }, { ic: 'trash' })),
        f.add(textField({ label: 'Nama', get: () => scene.name, set: (v) => { scene.name = v || scene.name; } })),
        f.add(check({ label: 'Durasi otomatis (ikuti isi animasi)', get: () => !!scene.auto, set: (v) => { setSceneAuto(scene, !!v, fps(), App.frame); setTimeout(() => build(), 0); } })),
        scene.auto ? h('p', { class: 'hint' }, `Panjang animasi sekarang ${fmtLen((scene.range?.[1] ?? 0) + 1, fps())} — bertambah sendiri saat Anda menambah keyframe/audio atau menggeser playhead ke kanan. Tidak ada batas menit.`) : null,
        scene.auto ? null : S(f, 'Durasi (frame)', () => scene.duration, (v) => { scene.duration = Math.max(1, Math.round(v)); scene.range = [0, scene.duration - 1]; }, { min: 1, max: 1000000, step: 1 }),
        S(f, 'Awal rentang ekspor', () => scene.range?.[0] ?? 0, (v) => { if (scene.auto) scene.autoRange = false; scene.range = [clamp(Math.round(v), 0, scene.duration - 1), scene.range?.[1] ?? scene.duration - 1]; }, { step: 1 }),
        S(f, 'Akhir rentang ekspor', () => scene.range?.[1] ?? scene.duration - 1, (v) => { if (scene.auto) scene.autoRange = false; scene.range = [scene.range?.[0] ?? 0, clamp(Math.round(v), 0, scene.duration - 1)]; }, { step: 1 })], { key: 'sclist' }));
      const bg = scene.background;
      body.append(section('Latar belakang', [f.add(selField({ label: 'Mode', get: () => bg.mode, set: (v) => { bg.mode = v; }, options: [['color', 'Warna'], ['gradient', 'Gradien'], ['transparent', 'Transparan']] })), bg.mode !== 'transparent' ? f.add(colorField({ label: 'Warna', get: () => bg.color, set: (v) => { bg.color = v; } })) : null, bg.mode === 'gradient' ? f.add(colorField({ label: 'Warna 2', get: () => bg.color2, set: (v) => { bg.color2 = v; } })) : null, bg.mode === 'gradient' ? S(f, 'Sudut', () => bg.angle ?? 90, (v) => { bg.angle = v; }, { step: 5, unit: '°' }) : null,
        h('p', { class: 'hint' }, 'Latar depan/belakang: buat grup layer di atas/bawah karakter, lalu atur "Parallax" pada layer (panel Properti).')], { key: 'bg', open: false }));
      const camItems = [f.add(check({ label: 'Kamera aktif', get: () => cam.enabled, set: (v) => { cam.enabled = v; } })), h('div', { class: 'btnrow' }, button('Pilih kamera (tool)', () => setTool('camera'), { ic: 'camera' }), button('Key kamera sekarang', () => { const a = activeAction(), an = getAnim(); for (const k of ['x', 'y', 'zoom', 'rot']) setKey(a, `cam.${k}`, App.frame, an[`cam.${k}`] ?? cam[k]); commit('Key kamera'); }))];
      for (const [k, label, st, mi, ma] of [['x', 'Posisi X', 1, -1e5, 1e5], ['y', 'Posisi Y', 1, -1e5, 1e5], ['zoom', 'Zoom', 0.02, 0.05, 20], ['rot', 'Rotasi', 1, -3600, 3600], ['shake', 'Getaran (px)', 0.5, 0, 200]]) camItems.push(f.add(numField({ label, get: () => getAnim()[`cam.${k}`] ?? cam[k], set: (v) => setP(`cam.${k}`, v), step: st, min: mi, max: ma })));
      camItems.push(S(f, 'Frekuensi getar', () => cam.shakeFreq, (v) => { cam.shakeFreq = v; }, { step: 0.5, min: 0.5, max: 30 }));
      const layers = Object.values(scene.layers).filter((l) => l.kind !== 'adjustment');
      camItems.push(f.add(selField({ label: 'Ikuti layer (tracking)', get: () => cam.follow || '', set: (v) => { cam.follow = v || null; }, options: [['', '— tidak —'], ...layers.map((l) => [l.id, l.name])] })));
      if (cam.follow) camItems.push(S(f, 'Jeda ikut (frame)', () => cam.followLag || 0, (v) => { cam.followLag = v; }, { min: 0, max: 24, step: 1 }), S(f, 'Offset X', () => cam.followOffX || 0, (v) => { cam.followOffX = v; }, { step: 1 }), S(f, 'Offset Y', () => cam.followOffY || 0, (v) => { cam.followOffY = v; }, { step: 1 }));
      body.append(section('Kamera', camItems, { key: 'cam' }));
      body.append(section('Transisi ke scene berikutnya', [f.add(selField({ label: 'Jenis', get: () => scene.transition.type, set: (v) => { scene.transition.type = v; }, options: TRANSITIONS })), S(f, 'Durasi (frame)', () => scene.transition.duration, (v) => { scene.transition.duration = Math.max(1, Math.round(v)); }, { min: 1, max: 240, step: 1 }), h('p', { class: 'hint' }, 'Transisi dipakai saat memutar/mengekspor semua scene berurutan.')], { key: 'trans', open: false }));
      const st = P.settings;
      const fpsSel = h('select', {}, [12, 24, 30, 60].map((v) => h('option', { value: v }, v + ' fps')).concat([h('option', { value: 'c' }, 'Kustom')])); fpsSel.value = [12, 24, 30, 60].includes(st.fps) ? st.fps : 'c';
      fpsSel.onchange = () => { if (fpsSel.value !== 'c') { st.fps = +fpsSel.value; commit('Ubah FPS'); } };
      body.append(section('Proyek', [h('div', { class: 'ptool' }, h('span', {}, 'FPS'), fpsSel),
        S(f, 'FPS kustom', () => st.fps, (v) => { st.fps = clamp(Math.round(v), 1, 120); }, { min: 1, max: 120, step: 1 }),
        S(f, 'Lebar', () => st.width, (v) => { st.width = clamp(Math.round(v), 16, 8192); }, { step: 2 }), S(f, 'Tinggi', () => st.height, (v) => { st.height = clamp(Math.round(v), 16, 8192); }, { step: 2 }),
        f.add(check({ label: 'Tampilkan area aman (safe area)', get: () => App.view.safe, set: (v) => { App.view.safe = v; bus.emit('view'); } }))], { key: 'proj', open: false }));
      f.sync();
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } else f.sync(); } };
  },
});

// ---------- AUDIO ----------
registerPanel({
  id: 'audio', title: 'Audio', icon: 'audio', dock: 'right', events: ['change', 'scene', 'selection', 'assets', 'frame'],
  build(root) {
    let key = '', f = form(); const body = h('div', { class: 'pbody' }); root.append(body);
    const waves = []; const lip = { step: 2, advance: true };
    const sk = () => { const s = sc(); const l = selLayers()[0]; return [s.id, s.audio.map((c) => c.id + c.name + c.asset).join(','), l?.id, l?.variants?.length, Object.keys(App.project.assets).length].join('|'); };
    function paintWaves() { for (const w of waves) { const { cv, clip } = w; const dpr = 1, W = cv.clientWidth || 260, H = 46; cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.fillStyle = '#0b1220'; g.fillRect(0, 0, W, H); const dur = Math.max(0.01, (clip.trimOut > 0 ? clip.trimOut : clip.dur) - (clip.trimIn || 0)); try { drawWaveform(g, clip.asset, 0, 0, W, H, { trimIn: clip.trimIn || 0, trimOut: clip.trimOut || 0, pxPerSec: W / dur }); } catch { /* belum didekode */ } const pf = (App.frame - clip.start) / fps(); if (pf >= 0 && pf <= dur) { g.fillStyle = '#ff5470'; g.fillRect(Math.round((pf / dur) * W), 0, 2, H); } } }
    function build() {
      f = form(); body.replaceChildren(); waves.length = 0; const scene = sc();
      const items = [h('div', { class: 'btnrow' }, button('Impor WAV / MP3…', async () => { const fs = await pickFiles('audio/*,.wav,.mp3,.ogg,.m4a'); for (const fl of fs) { try { await importAudio(fl); } catch (e) { toast('Gagal impor audio: ' + (e.message || e)); } } }, { ic: 'plus' }), button('Dengarkan', async () => { try { await AudioEngine.resume(); await AudioEngine.scrub(scene, App.frame, fps(), 1.5); } catch (e) { toast('Audio tidak bisa diputar: ' + e.message); } }, { ic: 'play' }))];
      if (!scene.audio.length) items.push(h('p', { class: 'hint' }, 'Belum ada audio. Impor berkas lalu atur posisi, trim, volume & fade. Banyak klip = multi-track (dicampur).'));
      for (const clip of scene.audio) {
        const cv = h('canvas', { class: 'wave' }); waves.push({ cv, clip }); cv.addEventListener('pointerdown', (e) => { const r = cv.getBoundingClientRect(); const dur = Math.max(0.01, (clip.trimOut > 0 ? clip.trimOut : clip.dur) - (clip.trimIn || 0)); setFrame(Math.round(clip.start + ((e.clientX - r.left) / r.width) * dur * fps())); });
        const maxT = clip.dur || 600;
        items.push(h('div', { class: 'ikbox' }, h('div', { class: 'fxhead' }, icon('audio', 13), h('b', {}, clip.name), h('span', { class: 'spacer' }),
          h('button', { class: 'btn sm' + (clip.muted ? ' on' : ''), onclick: () => { clip.muted = !clip.muted; commit('Mute'); } }, 'M'), h('button', { class: 'btn sm' + (clip.solo ? ' on' : ''), onclick: () => { clip.solo = !clip.solo; commit('Solo'); } }, 'S'),
          h('button', { class: 'ibtn sm', onclick: () => { scene.audio = scene.audio.filter((c) => c !== clip); commit('Hapus audio'); } }, icon('trash', 13))), cv,
          S(f, 'Mulai (frame)', () => clip.start, (v) => { clip.start = Math.round(v); }, { step: 1 }),
          S(f, 'Trim awal (detik)', () => clip.trimIn || 0, (v) => { clip.trimIn = clamp(v, 0, maxT); }, { step: 0.05, min: 0, max: maxT, digits: 2 }),
          S(f, 'Trim akhir (detik, 0 = penuh)', () => clip.trimOut || 0, (v) => { clip.trimOut = v <= 0 ? 0 : clamp(v, (clip.trimIn || 0) + 0.02, maxT); }, { step: 0.05, min: 0, max: maxT, digits: 2 }),
          f.add(slider({ label: 'Volume', get: () => clip.volume ?? 1, set: (v) => { clip.volume = v; }, min: 0, max: 2, step: 0.01 })),
          S(f, 'Fade in (detik)', () => clip.fadeIn || 0, (v) => { clip.fadeIn = Math.max(0, v); }, { step: 0.05, min: 0, max: 30, digits: 2 }),
          S(f, 'Fade out (detik)', () => clip.fadeOut || 0, (v) => { clip.fadeOut = Math.max(0, v); }, { step: 0.05, min: 0, max: 30, digits: 2 }),
          h('small', { class: 'hint' }, `Durasi sumber ${clip.dur ? clip.dur.toFixed(2) : '?'} dtk • ${fmtTC(clip.start, fps())} → ${fmtTC(clip.start + Math.round(((clip.trimOut > 0 ? clip.trimOut : clip.dur) - (clip.trimIn || 0)) * fps()), fps())}`)));
      }
      body.append(section('Klip audio', items, { key: 'aclips' }));
      // lip-sync manual
      const l = selLayers()[0]; const li = [];
      li.push(h('p', { class: 'hint' }, 'Lip-sync MANUAL: dengarkan audio, geser playhead per frame, lalu pilih bentuk mulut pada frame itu. Tidak ada deteksi otomatis.'));
      if (!l || l.kind !== 'image' || !(l.variants?.length > 1)) li.push(h('p', { class: 'hint' }, 'Pilih layer gambar yang punya ≥2 varian (mis. mulut A, E, O, tutup) lewat panel Properti → "Tambah varian dari berkas".'));
      else {
        li.push(S(f, 'Maju otomatis (frame)', () => lip.advance ? lip.step : 0, (v) => { lip.step = Math.max(0, Math.round(v)); lip.advance = lip.step > 0; }, { step: 1, min: 0, max: 24 }));
        const grid = h('div', { class: 'vgrid' });
        l.variants.forEach((v, i) => { const as = Assets.drawable(v.asset); const th = h('canvas', { width: 48, height: 48 }); if (as) { const g = th.getContext('2d'); const sc2 = Math.min(48 / (as.width || 48), 48 / (as.height || 48)); g.drawImage(as, (48 - as.width * sc2) / 2, (48 - as.height * sc2) / 2, as.width * sc2, as.height * sc2); }
          grid.append(h('button', { class: 'vbtn', tip: `Pasang bentuk "${v.name || i}" di frame sekarang`, onclick: () => { setKey(activeAction(), `${l.id}.variant`, App.frame, i, { i: 'step', e: null }); commit('Lip-sync: ' + (v.name || i)); if (lip.advance && lip.step) setFrame(Math.min(sc().duration - 1, App.frame + lip.step)); } }, th, h('small', {}, v.name || String(i)))); });
        li.push(grid, button('Hapus key bentuk di frame ini', () => { const a = activeAction(); const tr = a.tracks[`${l.id}.variant`]; if (tr) { const i = tr.findIndex((k) => k.f === App.frame); if (i >= 0) { tr.splice(i, 1); if (!tr.length) delete a.tracks[`${l.id}.variant`]; commit('Hapus key lip-sync'); } } }));
      }
      body.append(section('Lip-sync manual', li, { key: 'lip' }));
      f.sync(); requestAnimationFrame(paintWaves);
    }
    return { refresh() { const k = sk(); if (k !== key) { key = k; build(); } else { f.sync(); paintWaves(); } }, show() { requestAnimationFrame(paintWaves); } };
  },
});
