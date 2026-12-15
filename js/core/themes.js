/**
 * KOPE STUDIO - themes.js : DATA tema tampilan (murni, tanpa DOM; dites di Node).
 * Tiap tema = variabel CSS (:root) + palet kanvas untuk panel yang digambar dengan <canvas> (timeline, graph) + warna bilah peramban.
 * Tema 'gelap' HARUS identik dengan nilai bawaan di css/app.css (dijaga tests/t_themes.mjs). Tema lain hanya menimpa variabel
 * lewat CSSOM (el.style.setProperty — diizinkan CSP) dan atribut data-theme untuk hiasan tambahan di CSS.
 */
export const DEFAULT_THEME = 'gelap';
export const THEME_IDS = ['gelap', 'digital', 'realistis'];

const CANVAS_KEYS = ['bg', 'gridLine', 'gridZero', 'muted', 'rowHead', 'rowHeadSel', 'rowDark', 'rowA', 'rowB', 'hold', 'ruler', 'rulerLine', 'tick', 'accent', 'boxFill', 'rangeFill', 'nameCol', 'rowSep'];
export const VAR_KEYS = ['bg0', 'bg1', 'bg2', 'bg3', 'bg4', 'line', 'line2', 'text', 'dim', 'dim2', 'accent', 'accent2', 'accent-bg', 'on-accent', 'danger', 'ok', 'warn'];

export const THEMES = {
  gelap: {
    id: 'gelap', label: 'Midnight (bawaan)', note: 'Biru tua profesional — tampilan asli FIHERA STUDIO.', meta: '#0b111d', swatch: ['#0a0f1a', '#151f33', '#5b8cff', '#86a8ff'],
    vars: { bg0: '#0a0f1a', bg1: '#101828', bg2: '#151f33', bg3: '#1c2a45', bg4: '#243456', line: '#263556', line2: '#33466f', text: '#e6ecf8', dim: '#8fa0c4', dim2: '#6b7c9f', accent: '#5b8cff', accent2: '#86a8ff', 'accent-bg': 'rgba(91, 140, 255, .22)', 'on-accent': '#ffffff', danger: '#ff5470', ok: '#34d399', warn: '#ffb020' },
    canvas: { bg: '#0e1420', gridLine: '#162036', gridZero: '#2d3b5c', muted: '#7d8aa8', rowHead: '#18213a', rowHeadSel: '#1f2c46', rowDark: '#101828', rowA: '#0f1626', rowB: '#0d1320', hold: '#3a4a6a', ruler: '#141c30', rulerLine: '#2a3652', tick: '#8fa0c4', accent: '#5b8cff', boxFill: 'rgba(80,140,255,.18)', rangeFill: 'rgba(80,160,255,.22)', nameCol: '#121a2c', rowSep: '#1a2338' },
  },
  digital: {
    id: 'digital', label: 'Digital (neon)', note: 'Hitam-biru pekat dengan aksen cyan menyala dan cahaya tipis — nuansa antarmuka futuristik.', meta: '#04060f', swatch: ['#04060f', '#141a44', '#22d3ee', '#7de9fb'],
    vars: { bg0: '#04060f', bg1: '#080b1c', bg2: '#0d1230', bg3: '#141a44', bg4: '#1c2560', line: '#1d2660', line2: '#3041a6', text: '#e8eeff', dim: '#9aa8ec', dim2: '#7c8acb', accent: '#22d3ee', accent2: '#7de9fb', 'accent-bg': 'rgba(34, 211, 238, .18)', 'on-accent': '#031418', danger: '#ff4d8d', ok: '#3ef2b0', warn: '#ffd23f' },
    canvas: { bg: '#070a1a', gridLine: '#121a40', gridZero: '#2a3a8a', muted: '#7c8acb', rowHead: '#121a40', rowHeadSel: '#1c2a66', rowDark: '#0a0e24', rowA: '#080b1c', rowB: '#060916', hold: '#3446b0', ruler: '#0b1030', rulerLine: '#233080', tick: '#9aa8ec', accent: '#22d3ee', boxFill: 'rgba(34,211,238,.16)', rangeFill: 'rgba(34,211,238,.22)', nameCol: '#0a0e26', rowSep: '#141c48' },
  },
  realistis: {
    id: 'realistis', label: 'Realistis (studio grafit)', note: 'Abu grafit hangat dengan aksen oranye dan kedalaman bayangan — nuansa software studio profesional.', meta: '#141415', swatch: ['#141415', '#313136', '#f0892a', '#ffb35c'],
    vars: { bg0: '#141415', bg1: '#1d1d20', bg2: '#26262a', bg3: '#313136', bg4: '#3d3d43', line: '#38383e', line2: '#4f4f58', text: '#ececee', dim: '#aaaab3', dim2: '#85858f', accent: '#f0892a', accent2: '#ffb35c', 'accent-bg': 'rgba(240, 137, 42, .2)', 'on-accent': '#1a0f00', danger: '#ee6262', ok: '#74c98a', warn: '#e8c14a' },
    canvas: { bg: '#18181a', gridLine: '#2a2a2f', gridZero: '#4a4a52', muted: '#8a8a94', rowHead: '#2e2e33', rowHeadSel: '#44444b', rowDark: '#222226', rowA: '#1f1f22', rowB: '#1b1b1e', hold: '#5a5a64', ruler: '#242427', rulerLine: '#3f3f46', tick: '#aaaab3', accent: '#f0892a', boxFill: 'rgba(240,137,42,.18)', rangeFill: 'rgba(240,137,42,.24)', nameCol: '#1b1b1e', rowSep: '#2a2a2f' },
  },
};
export const CANVAS_KEY_LIST = CANVAS_KEYS;
export const themeOf = (id) => THEMES[id] || null;
export const normalizeTheme = (id) => (THEMES[id] ? id : DEFAULT_THEME);

/** kontras WCAG antara dua warna hex #rrggbb (1..21) */
export function contrast(a, b) {
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
