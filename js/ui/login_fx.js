/** FIHERA STUDIO - login_fx.js : efek layar login — karakter duo (WebGL: goyang, kedip, bicara), balon dialog mengetik, partikel.
 *  Semua efek bisa dihentikan total lewat destroy() (rAF dibatalkan, pendengar dilepas, konteks WebGL dilepas) supaya tidak membebani editor.
 *  Bila WebGL tidak ada / gagal, karakter tampil sebagai gambar diam. Mengikuti prefers-reduced-motion. */
const calmQ = () => { try { return matchMedia('(prefers-reduced-motion: reduce)'); } catch { return { matches: false, addEventListener() {}, removeEventListener() {} }; } };

const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D T;uniform float t,m,talk,lean;uniform vec2 lid,off,al;varying vec2 v;
const vec2 O=vec2(395.,5.),S=vec2(755.,1015.);
vec4 tx(vec2 q){return texture2D(T,(q-O)/S);}
vec2 spin(vec2 p,vec2 c,float a){float s=sin(a),k=cos(a);return mat2(k,s,-s,k)*(p-c)+c;}
float soft(vec2 p,vec2 c,vec2 r){return 1.-smoothstep(.75,1.4,length((p-c)/r));}
vec4 eye(vec4 col,vec2 q,vec2 c,vec2 r,float a,float b){
 if(b<.02)return col;
 vec2 l=spin(q,c,-a)-c;float u=l.x/r.x,d=length(l/r);
 float y=mix(-r.y,r.y*.55,b)-2.5*u*u;
 col=mix(col,tx(c+vec2(0.,r.y*1.9)),(1.-smoothstep(.95,1.2,d))*(1.-smoothstep(y-.8,y+.8,l.y)));
 return mix(col,vec4(.11,.07,.09,1.),(1.-smoothstep(.7,1.8,abs(l.y-y)))*(1.-smoothstep(.85,1.1,abs(u))));
}
void main(){
 vec2 p=v,r,q,b;vec4 c;float a;
 if(p.x<815.){
  r=vec2(p.x-off.x,p.y);
  if(r.x>815.){gl_FragColor=vec4(0.);return;}
  q=r;
  q.y+=m*sin(t*1.9)*2.5*(1.-smoothstep(260.,470.,r.y));
  a=soft(r,vec2(598.,90.),vec2(62.,70.))*lean*.04;
  q=spin(q,vec2(603.,150.),a);
  c=tx(q);
  c=eye(c,q,vec2(576.,97.),vec2(12.,8.),.08,lid.x);
  c=eye(c,q,vec2(620.,91.),vec2(12.,8.),-.08,lid.x);
  c*=al.x;
 }else{
  r=vec2(p.x-off.y,p.y);
  if(r.x<815.){gl_FragColor=vec4(0.);return;}
  q=r;
  q.y+=m*sin(t*1.9+1.)*2.*(1.-smoothstep(260.,440.,r.y));
  q.x+=m*sin(t*1.5-r.y*.025)*4.*smoothstep(75.,125.,abs(r.x-975.))*smoothstep(110.,260.,r.y)*(1.-smoothstep(370.,420.,r.y));
  a=soft(r,vec2(970.,140.),vec2(66.,76.))*(m*.022*sin(t*.9)+talk*.012+lean*.04);
  q=spin(q,vec2(985.,200.),a);
  c=tx(q);
  c=eye(c,q,vec2(941.,157.),vec2(13.,10.),-.27,lid.y);
  c=eye(c,q,vec2(988.,144.),vec2(13.,10.),-.27,lid.y);
  if(talk>.02){vec2 l=spin(q,vec2(972.,180.),.27)-vec2(972.,180.);
   c=mix(c,vec4(.55,.16,.23,1.),1.-smoothstep(.75,1.1,length(l/vec2(7.,1.+4.*talk))));}
  c*=al.y;
 }
 gl_FragColor=c;
}`;
const VS = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(-147.,5.)+vec2(a.x+1.,1.-a.y)*.5*vec2(1381.,1015.);gl_Position=vec4(a,0,1);}';

/**
 * Karakter duo. canvas = <canvas> tujuan; src = URL gambar; onFallback(img) dipanggil bila WebGL tak tersedia (pemanggil menampilkan gambar diam).
 * Mengembalikan { destroy, react(dir), startTalking(), stopTalking(), state }.
 */
export function startDuo(canvas, src, { onFallback } = {}) {
  const calm = calmQ(); const st = { lean: 0, talking: false, pause: false, rafs: 0, timers: [], gl: null, dead: false, webgl: false };
  const blinkStart = [-1e9, -1e9], blinkNext = [1800, 2900];
  const blink = (i) => { const now = performance.now(); for (const k of i === undefined ? [0, 1] : [i]) if (now - blinkStart[k] > 260) { blinkStart[k] = now; blinkNext[k] = now + 2500 + Math.random() * 3000; } };
  const lid = (k, now) => { if (!calm.matches && now > blinkNext[k]) blink(k); const x = (now - blinkStart[k]) / 220; return x > 0 && x < 1 ? Math.sin(x * Math.PI) : 0; };
  const react = (d) => { st.lean = d === 'left' ? -1 : d === 'right' ? 1 : 0; st.timers.push(setTimeout(() => { st.lean = 0; }, 500)); };
  let raf = 0, leanV = 0;
  const api = { state: st, blink, react, startTalking() { st.talking = true; }, stopTalking() { st.talking = false; }, setPause(v) { st.pause = v; }, destroy() {
    st.dead = true; cancelAnimationFrame(raf); st.timers.forEach(clearTimeout);
    try { st.gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* sudah lepas */ }
  } };
  const img = new Image();
  img.onload = () => {
    if (st.dead) return;
    let gl = null; try { gl = canvas.getContext('webgl', { premultipliedAlpha: true }); } catch { gl = null; }
    if (!gl) { onFallback?.(img); return; }
    const P = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const sh = gl.createShader(type); gl.shaderSource(sh, code); gl.compileShader(sh); gl.attachShader(P, sh); }
    gl.linkProgram(P);
    if (!gl.getProgramParameter(P, gl.LINK_STATUS)) { onFallback?.(img); return; }
    st.gl = gl; st.webgl = true;
    gl.useProgram(P); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const u = {}; for (const n of ['t', 'm', 'talk', 'lean', 'lid', 'off', 'al']) u[n] = gl.getUniformLocation(P, n);
    const t0 = performance.now(); let last = 0;
    const rise = (a, d, s) => Math.min(1, Math.max(0, (s - a) / d)), ez = (x) => 1 - (1 - x) * (1 - x) * (1 - x);
    const frame = (now) => {
      if (st.dead) return; raf = requestAnimationFrame(frame);
      if (now - last < 30) return; last = now; st.rafs++;
      const m = calm.matches ? 0 : 1, s = Math.max(0, now - t0) / 1000;
      leanV += (st.lean - leanV) * 0.15;
      gl.uniform1f(u.t, s); gl.uniform1f(u.m, m);
      const pb = m ? rise(0, 0.9, s) : 1, pg = m ? rise(0.15, 0.9, s) : 1;
      gl.uniform2f(u.off, -(1 - ez(pb)) * 60, (1 - ez(pg)) * 60);
      gl.uniform2f(u.al, m ? rise(0, 0.6, s) : 1, m ? rise(0.15, 0.6, s) : 1);
      gl.uniform1f(u.talk, st.talking && m ? (st.pause ? 0.08 : 0.25 + 0.75 * Math.abs(Math.sin(now / 95) * Math.sin(now / 230 + 1))) : 0);
      gl.uniform1f(u.lean, leanV * m);
      gl.uniform2f(u.lid, lid(0, now), lid(1, now));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    raf = requestAnimationFrame(frame);
  };
  img.onerror = () => { if (!st.dead) onFallback?.(img); };
  img.src = src;
  return api;
}

/** balon dialog: mengetik berbasis waktu (tetap sinkron di HP lambat); kotak sudah berukuran penuh sejak awal agar baris tidak melompat */
export function startBubble(box, text, duo) {
  const calm = calmQ(); const ty = box.querySelector('.ty'), rest = box.querySelector('.rest');
  let id = 0, t1 = 0, dead = false;
  const show = (n) => { ty.textContent = text.slice(0, n); rest.textContent = text.slice(n); };
  show(0); box.setAttribute('aria-label', text);
  t1 = setTimeout(() => {
    if (dead) return; box.classList.add('show');
    if (calm.matches) { show(text.length); return; }
    const t0 = performance.now(); duo?.startTalking();
    id = setInterval(() => {
      const n = Math.min(text.length, Math.floor((performance.now() - t0) / 55));
      show(n); duo?.setPause(/[\s.,]/.test(text[n - 1] || ' '));
      if (n >= text.length) { clearInterval(id); duo?.stopTalking(); duo?.blink(1); }
    }, 40);
  }, calm.matches ? 300 : 900);
  return { done: () => ty.textContent.length >= text.length, destroy() { dead = true; clearTimeout(t1); clearInterval(id); duo?.stopTalking(); } };
}

/** partikel bintang kecil melayang di latar */
export function startParticles(c) {
  const x = c.getContext('2d'); if (!x) return { destroy() {} };
  const calm = calmQ(); let w = 0, hh = 0, id = 0, dead = false;
  const P = Array.from({ length: 30 }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2, s: 0.0002 + Math.random() * 0.0006 }));
  const size = () => { w = c.width = c.clientWidth || innerWidth; hh = c.height = c.clientHeight || innerHeight; };
  const draw = () => { if (dead) return; x.clearRect(0, 0, w, hh); x.fillStyle = 'rgba(205,150,255,.65)'; for (const p of P) { p.y = (p.y - p.s + 1) % 1; x.beginPath(); x.arc(p.x * w, p.y * hh, p.r, 0, 7); x.fill(); } id = requestAnimationFrame(draw); };
  const sync = () => { cancelAnimationFrame(id); x.clearRect(0, 0, w, hh); if (!document.hidden && !calm.matches && !dead) draw(); };
  addEventListener('resize', size); document.addEventListener('visibilitychange', sync); try { calm.addEventListener('change', sync); } catch { /* peramban lama */ }
  size(); sync();
  return { destroy() { dead = true; cancelAnimationFrame(id); removeEventListener('resize', size); document.removeEventListener('visibilitychange', sync); try { calm.removeEventListener('change', sync); } catch { /* */ } } };
}
