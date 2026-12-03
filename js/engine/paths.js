/**
 * KOPE STUDIO - paths.js : geometri path Bezier (shape vektor).
 * Node: {x,y,ix,iy,ox,oy}  -> ix,iy = handle masuk (relatif), ox,oy = handle keluar (relatif).
 */
import { newShape, newNode, newFill, newStroke } from '../core/model.js';
import { bboxOf } from '../core/util.js';

const K = 0.5522847498;

export function segmentsOf(shape) {
  const n = shape.nodes || [], out = [];
  const cnt = shape.closed ? n.length : n.length - 1;
  for (let i = 0; i < cnt; i++) {
    const a = n[i], b = n[(i + 1) % n.length];
    out.push([[a.x, a.y], [a.x + a.ox, a.y + a.oy], [b.x + b.ix, b.y + b.iy], [b.x, b.y]]);
  }
  return out;
}
export function buildPath2D(shape) {
  const p = new Path2D(); const n = shape.nodes; if (!n.length) return p;
  p.moveTo(n[0].x, n[0].y);
  for (const [, c1, c2, p1] of segmentsOf(shape)) p.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p1[0], p1[1]);
  if (shape.closed) p.closePath();
  return p;
}
export function bez(s, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * s[0][0] + b * s[1][0] + c * s[2][0] + d * s[3][0], a * s[0][1] + b * s[1][1] + c * s[2][1] + d * s[3][1]];
}
export function flattenShape(shape, steps = 14) {
  const pts = [];
  const segs = segmentsOf(shape);
  if (!segs.length && shape.nodes.length) return [[shape.nodes[0].x, shape.nodes[0].y]];
  for (const s of segs) for (let i = 0; i < steps; i++) pts.push(bez(s, i / steps));
  if (segs.length && !shape.closed) pts.push(segs[segs.length - 1][3].slice());
  return pts;
}
export function shapeBounds(shape, pad = 0) {
  const pts = flattenShape(shape, 10); if (!pts.length) return null;
  const b = bboxOf(pts); const sw = shape.stroke && shape.stroke.width > 0 ? shape.stroke.width / 2 + pad : pad;
  return { x: b.x - sw, y: b.y - sw, w: b.w + sw * 2, h: b.h + sw * 2 };
}
export function distToShape(shape, x, y) {
  const pts = flattenShape(shape, 16); let best = Infinity;
  for (let i = 0; i < pts.length - 1 + (shape.closed ? 1 : 0); i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]; const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)));
  }
  return best;
}
export function pointInShape(shape, x, y) {
  const pts = flattenShape(shape, 14); let wn = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (a[1] <= y) { if (b[1] > y && (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]) > 0) wn++; }
    else if (b[1] <= y && (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]) < 0) wn--;
  }
  return wn !== 0;
}

// ---------- pembuat shape ----------
const S = (nodes, closed, fill, stroke) => newShape(nodes, closed, fill ?? newFill('#3b82f6'), stroke ?? newStroke('#111827', 0));
export function rectShape(x, y, w, h, r = 0, fill, stroke) {
  const x2 = x + w, y2 = y + h; r = Math.min(Math.abs(r), Math.abs(w) / 2, Math.abs(h) / 2);
  if (r <= 0.01) return S([newNode(x, y), newNode(x2, y), newNode(x2, y2), newNode(x, y2)], true, fill, stroke);
  const k = r * K;
  return S([
    newNode(x + r, y, -k, 0, 0, 0), newNode(x2 - r, y, 0, 0, k, 0), newNode(x2, y + r, 0, -k, 0, 0), newNode(x2, y2 - r, 0, 0, 0, k),
    newNode(x2 - r, y2, k, 0, 0, 0), newNode(x + r, y2, 0, 0, -k, 0), newNode(x, y2 - r, 0, k, 0, 0), newNode(x, y + r, 0, 0, 0, -k),
  ], true, fill, stroke);
}
export function ellipseShape(cx, cy, rx, ry, fill, stroke) {
  return S([newNode(cx, cy - ry, -rx * K, 0, rx * K, 0), newNode(cx + rx, cy, 0, -ry * K, 0, ry * K), newNode(cx, cy + ry, rx * K, 0, -rx * K, 0), newNode(cx - rx, cy, 0, ry * K, 0, -ry * K)], true, fill, stroke);
}
export function polygonShape(cx, cy, r, sides = 5, star = false, inner = 0.45, rot = -Math.PI / 2, fill, stroke) {
  const nodes = []; const n = star ? sides * 2 : sides;
  for (let i = 0; i < n; i++) { const rr = star && i % 2 ? r * inner : r; const a = rot + (i / n) * Math.PI * 2; nodes.push(newNode(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)); }
  return S(nodes, true, fill, stroke);
}
export function lineShape(x1, y1, x2, y2, stroke) { const s = S([newNode(x1, y1), newNode(x2, y2)], false, { ...newFill('#000'), type: 'none' }, stroke ?? newStroke('#111827', 4)); return s; }

// ---------- fitting freehand -> bezier ----------
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, idx = 0; const a = pts[0], b = pts[pts.length - 1]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / l; if (d > dmax) { dmax = d; idx = i; } }
  if (dmax > eps) { const l1 = rdp(pts.slice(0, idx + 1), eps), r1 = rdp(pts.slice(idx), eps); return l1.slice(0, -1).concat(r1); }
  return [a, b];
}
export function fitPolyline(points, eps = 2.5, smooth = 0.5) {
  const p = rdp(points, eps); const n = p.length; const nodes = [];
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
    const tx = ((b[0] - a[0]) / 6) * smooth * 2, ty = ((b[1] - a[1]) / 6) * smooth * 2;
    const end = i === 0 || i === n - 1;
    nodes.push(newNode(p[i][0], p[i][1], end ? 0 : -tx, end ? 0 : -ty, end ? 0 : tx, end ? 0 : ty));
  }
  return nodes;
}
/** sisipkan node pada segmen seg di parameter t (de Casteljau) */
export function insertNode(shape, seg, t) {
  const s = segmentsOf(shape)[seg]; if (!s) return -1;
  const L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const p01 = L(s[0], s[1]), p12 = L(s[1], s[2]), p23 = L(s[2], s[3]), a = L(p01, p12), b = L(p12, p23), m = L(a, b);
  const n0 = shape.nodes[seg], n1 = shape.nodes[(seg + 1) % shape.nodes.length];
  n0.ox = p01[0] - n0.x; n0.oy = p01[1] - n0.y; n1.ix = p23[0] - n1.x; n1.iy = p23[1] - n1.y;
  const nn = newNode(m[0], m[1], a[0] - m[0], a[1] - m[1], b[0] - m[0], b[1] - m[1]);
  shape.nodes.splice(seg + 1, 0, nn); return seg + 1;
}
/** cari segmen & t terdekat dari titik */
export function nearestOnShape(shape, x, y) {
  let best = { d: Infinity, seg: 0, t: 0 };
  segmentsOf(shape).forEach((s, i) => { for (let k = 0; k <= 24; k++) { const t = k / 24, p = bez(s, t), d = Math.hypot(p[0] - x, p[1] - y); if (d < best.d) best = { d, seg: i, t }; } });
  return best;
}
export function translateShape(shape, dx, dy) { for (const n of shape.nodes) { n.x += dx; n.y += dy; } }
