/** KOPE STUDIO - security/sanitize.js : anti-XSS & pembersihan data masuk (nama, JSON, SVG). Tanpa dependensi. */
import { inertHTML } from './tt.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** nama tampilan: buang karakter kontrol, penanda arah teks (bidi spoofing) & lebar-nol; batasi panjang */
export function safeName(s, max = 120) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '').normalize('NFC').trim().slice(0, max);
}

/** MIME aset dari berkas proyek: hanya gambar/audio umum (cegah blob bertipe text/html dsb.) */
export const safeMime = (m) => (/^(image\/(png|jpeg|webp|gif|bmp)|audio\/[a-z0-9.+-]{1,40})$/i.test(String(m || '')) ? String(m).toLowerCase() : '');
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** JSON.parse untuk data dari luar: membuang kunci pencemar-prototipe */
export function safeJSON(text) { return JSON.parse(text, (k, v) => (BAD_KEYS.has(k) ? undefined : v)); }

// ---------- SVG ----------
const DROP_TAGS = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas', 'animate', 'set', 'animatemotion', 'animatetransform', 'handler', 'listener']);
const OK_DATA = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const cssSafe = (css) => String(css).replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, q, u) => (u.startsWith('#') || OK_DATA.test(u) ? m : 'none')).replace(/expression\s*\(|behavior\s*:|-moz-binding/gi, '');
/** bersihkan pohon SVG di tempat; kembalikan jumlah hal berbahaya yang dibuang (skrip, handler on*, tautan luar, CSS berisi URL luar) */
export function sanitizeSVG(root) {
  let removed = 0;
  const attrs = (c) => {
    for (const a of [...c.attributes]) {
      const n = a.name.toLowerCase(); const v = a.value;
      if (n.startsWith('on')) { c.removeAttribute(a.name); removed++; }
      else if (n === 'href' || n === 'xlink:href' || n === 'src') { if (!(v.startsWith('#') || OK_DATA.test(v))) { c.removeAttribute(a.name); removed++; } }
      else if (n === 'style') { const s = cssSafe(v); if (s !== v) { c.setAttribute('style', s); removed++; } }
      else if (/javascript:|vbscript:/i.test(v)) { c.removeAttribute(a.name); removed++; }
    }
  };
  const walk = (el) => {
    for (const c of [...el.children]) {
      const tag = (c.localName || '').toLowerCase();
      if (DROP_TAGS.has(tag)) { c.remove(); removed++; continue; }
      attrs(c);
      if (tag === 'style') { const s = cssSafe(c.textContent); if (s !== c.textContent) { c.textContent = s; removed++; } }
      walk(c);
    }
  };
  attrs(root); walk(root); return removed;
}
/** urai teks SVG → {doc, svg, removed}; menolak DTD/ENTITY (serangan entity-expansion) dan teks terlalu besar */
export function parseSVG(text, maxBytes = 16 << 20) {
  if (text.length > maxBytes) throw new Error('SVG terlalu besar');
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text)) throw new Error('SVG berisi DTD/ENTITY dan ditolak demi keamanan');
  const doc = new DOMParser().parseFromString(inertHTML(text), 'image/svg+xml'); const svg = doc.documentElement;
  if (!svg || svg.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('SVG tidak valid');
  return { doc, svg, removed: sanitizeSVG(svg) };
}
