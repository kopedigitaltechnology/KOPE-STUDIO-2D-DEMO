/** FIHERA STUDIO - login_art.js : gambar SVG layar login, dibangun lewat DOM (bukan innerHTML → aman dari Trusted Types / CSP).
 *  Logo merek (Google/Facebook/Microsoft) digambar sendiri; tidak ada gambar/ikon yang diambil dari internet. */
import { h } from '../core/util.js';
const S = (tag, a, ...k) => h('svg:' + tag, a, ...k);

/** latar studio animasi (ulang dari assets/background/studio.svg pada berkas zip) */
export function studioBackground() {
  return S('svg', { viewBox: '0 0 1600 900', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
    S('defs', {}, S('radialGradient', { id: 'lg-bggrad', cx: '.35', cy: '.4', r: '.8' }, S('stop', { 'stop-color': '#4b149c' }), S('stop', { offset: '.55', 'stop-color': '#1b0740' }), S('stop', { offset: '1', 'stop-color': '#07010f' }))),
    S('rect', { width: 1600, height: 900, fill: 'url(#lg-bggrad)' }),
    S('path', { d: 'M800 600L0 900M800 600L400 900M800 600V900M800 600L1200 900M800 600L1600 900M0 700H1600M0 790H1600', stroke: '#8b3dff', opacity: '.2', fill: 'none' }),
    S('g', { transform: 'translate(70 200) skewY(5)', opacity: '.7' },
      S('rect', { width: 430, height: 290, rx: 14, fill: '#10052a', stroke: '#a45cff', 'stroke-width': 4 }),
      S('path', { d: 'M16 22h398M80 40v180M340 40v180M16 230h398', stroke: '#6d35c9', 'stroke-width': 3 }),
      S('rect', { x: 95, y: 45, width: 230, height: 170, fill: '#321067' }),
      S('circle', { cx: 210, cy: 115, r: 36, fill: 'none', stroke: '#e0b8ff', 'stroke-width': 4 }),
      S('path', { d: 'M160 205q50-90 100 0', fill: 'none', stroke: '#e0b8ff', 'stroke-width': 4 }),
      S('path', { d: 'M25 55h40m-40 25h30m-30 25h42M355 55h45m-45 25h30', stroke: '#b784ff', 'stroke-width': 7 }),
      S('path', { d: 'M30 250h150m20 0h90M70 270h220', stroke: '#a45cff', 'stroke-width': 10 })),
    S('g', { fill: 'none' }, S('path', { d: 'M-50 120Q600 -40 1650 190', stroke: '#5b21b6', 'stroke-width': 64, opacity: '.65' }), S('path', { d: 'M-50 120Q600 -40 1650 190', stroke: '#0b0219', 'stroke-width': 30, 'stroke-dasharray': '24 18' })),
    S('g', { transform: 'translate(650 230)', opacity: '.7' }, S('rect', { width: 130, height: 90, rx: 12, fill: '#6d28d9' }), S('path', { d: 'M52 25l38 20-38 20z', fill: '#f1ddff' })));
}
export function googleG() {
  return S('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' },
    S('path', { fill: '#FFC107', d: 'M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z' }),
    S('path', { fill: '#FF3D00', d: 'M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z' }),
    S('path', { fill: '#4CAF50', d: 'M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z' }),
    S('path', { fill: '#1976D2', d: 'M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z' }));
}
export function facebookF() {
  return S('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, S('circle', { cx: 12, cy: 12, r: 12, fill: '#1877f2' }),
    S('path', { fill: '#fff', d: 'M13.3 21v-7.2h2.4l.4-2.8h-2.8V9.3c0-.8.3-1.3 1.4-1.3h1.5V5.5c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6V11H8.2v2.8h2.4V21z' }));
}
export function microsoftSquares() {
  return S('svg', { viewBox: '0 0 23 23', 'aria-hidden': 'true' }, S('rect', { x: 1, y: 1, width: 10, height: 10, fill: '#f25022' }), S('rect', { x: 12, y: 1, width: 10, height: 10, fill: '#7fba00' }), S('rect', { x: 1, y: 12, width: 10, height: 10, fill: '#00a4ef' }), S('rect', { x: 12, y: 12, width: 10, height: 10, fill: '#ffb900' }));
}
