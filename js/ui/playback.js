/** KOPE STUDIO - playback.js : pemutaran (clock audio bila ada), loop, range. */
import { App, sc, setFrame, fps } from '../core/app.js';
import { bus } from '../core/bus.js';
import { AudioEngine } from '../engine/audio.js';

let raf = 0, t0 = 0, f0 = 0, audioOn = false;
App.loopPlay = true;
export const range = () => { const s = sc(); const a = Math.max(0, s.range?.[0] ?? 0), b = Math.min(s.duration - 1, s.range?.[1] ?? s.duration - 1); return [Math.min(a, b), b]; };
export function play() {
  if (App.playing) return; const s = sc(); const [a, b] = range(); if (App.frame >= b || App.frame < a) setFrame(a, { silent: false });
  App.playing = true; f0 = App.frame; t0 = performance.now(); audioOn = false;
  if (AudioEngine.hasAudio(s)) AudioEngine.play(s, App.frame, fps()).then((c) => { if (c && App.playing) audioOn = true; }).catch((e) => console.warn('audio', e));
  bus.emit('play', true); raf = requestAnimationFrame(tick);
}
function tick(now) {
  if (!App.playing) return; const [a, b] = range(); const rate = fps();
  const af = audioOn ? AudioEngine.frame() : null; const f = af != null ? af : f0 + ((now - t0) / 1000) * rate;
  if (f > b + 0.999) {
    if (App.loopPlay) { setFrame(a); f0 = a; t0 = now; if (audioOn || AudioEngine.hasAudio(sc())) { audioOn = false; AudioEngine.play(sc(), a, rate).then((c) => { if (c && App.playing) audioOn = true; }).catch(() => {}); } raf = requestAnimationFrame(tick); return; }
    stop(); setFrame(b); return;
  }
  setFrame(Math.floor(f)); raf = requestAnimationFrame(tick);
}
export function stop() { if (!App.playing) return; App.playing = false; cancelAnimationFrame(raf); AudioEngine.stop(); bus.emit('play', false); }
export const toggle = () => (App.playing ? stop() : play());
export function seek(f) { if (App.playing) { stop(); } setFrame(f); }
export function scrubTo(f) { setFrame(f); AudioEngine.scrub?.(sc(), App.frame, fps()); }
bus.on('scene', stop); bus.on('project:replaced', stop);
