/**
 * KOPE STUDIO - devinfo.js : info perangkat (jenis, OS, CPU, chip, GPU, RAM) untuk dialog Ekspor.
 * Semua bacaan lewat objek `env` (bawaan globalThis) sehingga bisa diuji Node dengan perangkat tiruan. Tidak ada jaringan,
 * tidak ada penyimpanan: hasilnya hanya ditampilkan di layar dan tidak dikirim ke mana pun.
 *
 * KEJUJURAN: peramban TIDAK membuka nama chip/CPU persis (mis. "Snapdragon 8 Gen 2", "Core i5-1135G7") demi privasi.
 * Yang tersedia: jumlah inti logis, memori kasar (hanya Chromium, maks 8 GB), arsitektur & model (Chromium via client hints),
 * dan nama GPU (WebGL). Nama chip di sini adalah TEBAKAN dari GPU/arsitektur dan selalu diberi label "tebakan".
 * Peramban yang menyamarkan data (Firefox/Brave/mode privasi, Safari) menghasilkan "tidak diketahui" pada sebagian baris.
 */

/** rapikan string renderer WebGL mentah (pembungkus ANGLE, Direct3D, kode heks, ekor teknis dibuang) */
export function cleanGpu(raw) {
  let s = String(raw || '').trim(); if (!s) return '';
  const m = /^ANGLE \(([^,]*),\s*([\s\S]*)\)$/i.exec(s);                    // ANGLE (vendor, renderer, backend)
  if (m) s = m[2].replace(/,\s*[^,]*$/, '');                                   // buang ", D3D11" / ", Unspecified Version" / ", OpenGL …"
  s = s.replace(/ANGLE Metal Renderer:\s*/i, '').replace(/\s*Direct3D\w*(?: vs_\d_\d)?(?: ps_\d_\d)?/gi, '').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/\((?:R|TM)\)/gi, '');
  if (!/^Apple GPU$/i.test(s)) s = s.replace(/\s+GPU$/i, '');
  return s.replace(/^Mesa\s+/i, '').replace(/^Qualcomm\s+/i, '').replace(/\s{2,}/g, ' ').replace(/[\s,]+$/, '').trim();
}

/**
 * Kenali keluarga GPU dari string renderer → { raw, name, vendor, kind, soc }
 *  kind: 'ponsel-soc' | 'apple' | 'terpadu' | 'diskrit' | 'perangkat-lunak' | 'tidak-diketahui'
 *  soc : tebakan chip (teks) atau null
 */
export function parseGpu(raw) {
  const name = cleanGpu(raw); const s = name.toLowerCase(); const r = { raw: String(raw || ''), name, vendor: null, kind: 'tidak-diketahui', soc: null };
  if (!name) return r;
  if (/swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(r.raw)) return { ...r, vendor: 'Perangkat lunak', kind: 'perangkat-lunak', soc: 'tanpa GPU perangkat keras (render dihitung CPU)' };
  if (/adreno/.test(s)) return { ...r, vendor: 'Qualcomm', kind: 'ponsel-soc', soc: `Qualcomm Snapdragon (GPU ${name})` };
  if (/immortalis|mali/.test(s)) return { ...r, vendor: 'Arm', kind: 'ponsel-soc', soc: `chip dengan GPU Arm ${name} — umumnya MediaTek, Samsung Exynos, Google Tensor, atau HiSilicon Kirin` };
  if (/powervr/.test(s)) return { ...r, vendor: 'Imagination', kind: 'ponsel-soc', soc: `chip dengan GPU ${name} — umumnya MediaTek atau Rockchip/Unisoc` };
  if (/tegra/.test(s)) return { ...r, vendor: 'NVIDIA', kind: 'ponsel-soc', soc: `NVIDIA Tegra (${name})` };
  if (/\bapple\b/.test(s)) { const m = /\bM\d+(?:\s?(?:Pro|Max|Ultra))?\b/i.exec(name); return { ...r, vendor: 'Apple', kind: 'apple', soc: m ? `Apple Silicon ${m[0]} (CPU + GPU dalam satu chip)` : 'chip Apple seri A/M (CPU + GPU dalam satu chip; model persis disembunyikan peramban)' }; }
  if (/nvidia|geforce|quadro|\brtx\b|\bgtx\b/.test(s)) return { ...r, vendor: 'NVIDIA', kind: 'diskrit', soc: null };
  if (/intel|\biris\b|\buhd\b|hd graphics|\barc\b/.test(s)) return { ...r, vendor: 'Intel', kind: /\barc\b/.test(s) && /\b[ab]\d{3}\b/.test(s) ? 'diskrit' : 'terpadu', soc: /\barc\b/.test(s) && /\b[ab]\d{3}\b/.test(s) ? null : 'kemungkinan CPU Intel (grafis terpadu di dalam prosesor)' };
  if (/amd|radeon|\bati\b|vega/.test(s)) { const integ = /radeon graphics|vega \d+ graphics|radeon\s*\d{3}m/.test(s); return { ...r, vendor: 'AMD', kind: integ ? 'terpadu' : 'diskrit', soc: integ ? 'kemungkinan CPU AMD Ryzen (grafis terpadu di dalam prosesor)' : null }; }
  return r;
}

/** nama sistem operasi ringkas dari client hints / user agent */
export function osLabel({ platform = '', platformVersion = '', ua = '' } = {}) {
  const U = String(ua), p = String(platform), major = parseInt(String(platformVersion).split('.')[0], 10);
  if (/android/i.test(p) || /Android/i.test(U)) { const v = Number.isFinite(major) && major > 0 ? major : (/Android\s+(\d+)/i.exec(U)?.[1] ?? ''); return v ? `Android ${v}` : 'Android'; }
  if (/iPhone|iPad|iPod/i.test(U) || /^i(OS|Pad)/i.test(p)) { const v = /OS (\d+)[_.]/i.exec(U)?.[1]; return /iPad/i.test(U) ? `iPadOS${v ? ' ' + v : ''}` : `iOS${v ? ' ' + v : ''}`; }
  if (/windows/i.test(p) || /Windows/i.test(U)) return Number.isFinite(major) && major >= 13 ? 'Windows 11' : Number.isFinite(major) && major > 0 ? 'Windows 10' : 'Windows';
  if (/mac/i.test(p) || /Mac OS X|Macintosh/i.test(U)) return 'macOS';
  if (/cros|chrome os/i.test(p) || /CrOS/.test(U)) return 'ChromeOS';
  if (/linux/i.test(p) || /Linux|X11/i.test(U)) return 'Linux';
  return p || 'tidak diketahui';
}

/** jenis perangkat (perkiraan): 'ponsel' | 'tablet' | 'laptop-pc' | 'chromebook' */
export function deviceKind({ ua = '', mobile = null, touch = 0, screenMin = 0, platform = '' } = {}) {
  const U = String(ua);
  if (/iPhone|iPod/i.test(U)) return 'ponsel';
  if (/iPad/i.test(U) || (/Macintosh/i.test(U) && touch > 1)) return 'tablet';
  if (/android/i.test(U) || /android/i.test(platform)) { if (mobile === true || /\bMobile\b/i.test(U)) return 'ponsel'; return 'tablet'; }
  if (/CrOS/.test(U) || /chrome os/i.test(platform)) return 'chromebook';
  if (mobile === true) return screenMin >= 600 ? 'tablet' : 'ponsel';
  return 'laptop-pc';
}
export const KIND_LABEL = { ponsel: 'HP (ponsel)', tablet: 'Tablet', 'laptop-pc': 'Laptop / PC', chromebook: 'Chromebook' };

/** arsitektur CPU → teks, atau null bila tidak diketahui */
export function archLabel({ architecture = '', bitness = '', ua = '', gpuKind = '', gpuName = '' } = {}) {
  const a = String(architecture).toLowerCase(), b = String(bitness) === '64' ? ' 64-bit' : String(bitness) === '32' ? ' 32-bit' : '';
  if (a === 'arm') return 'ARM' + (b || ''); if (a === 'x86') return 'x86' + (b || '');
  if (/aarch64|arm64|armv\d/i.test(ua)) return 'ARM' + (b || ' (perkiraan)');
  if (/Win64|x64|x86_64|WOW64|amd64/i.test(ua)) return 'x86 64-bit (perkiraan)';
  if (gpuKind === 'apple' && /\bM\d/i.test(gpuName)) return 'ARM 64-bit (Apple Silicon, perkiraan)';
  if (gpuKind === 'ponsel-soc') return 'ARM (perkiraan; chip ponsel)';
  return null;
}

const ramLabel = (gb) => (gb == null ? null : gb >= 8 ? '8 GB atau lebih' : `±${gb} GB`);

/** gabungkan bacaan mentah → ringkasan siap tampil (murni; tidak membaca peramban) */
export function describeDevice(raw = {}) {
  const gpu = parseGpu(raw.gpuRenderer || ''); const kind = deviceKind({ ua: raw.ua, mobile: raw.mobile, touch: raw.touch, screenMin: raw.screenMin, platform: raw.platform });
  const os = osLabel({ platform: raw.platform, platformVersion: raw.platformVersion, ua: raw.ua });
  const arch = archLabel({ architecture: raw.architecture, bitness: raw.bitness, ua: raw.ua, gpuKind: gpu.kind, gpuName: gpu.name });
  const cores = Number.isFinite(raw.cores) && raw.cores > 0 ? raw.cores : null;
  const model = raw.model && !/^(k|)$/i.test(String(raw.model)) ? String(raw.model) : null;
  const ram = ramLabel(raw.ram ?? null);
  const cpu = [cores ? `${cores} inti/thread` : null, arch].filter(Boolean).join(' · ') || null;
  const chip = gpu.soc ? `${gpu.soc} — tebakan` : gpu.name ? `tidak terbaca (GPU: ${gpu.name})` : null;
  const notes = [];
  if (!cores) notes.push('Jumlah inti tidak diberikan peramban ini.');
  if (!gpu.name) notes.push('Nama GPU disembunyikan/tidak tersedia, jadi chip tidak bisa ditebak.');
  if (gpu.kind === 'perangkat-lunak') notes.push('Peramban memakai render perangkat lunak (tanpa GPU); ekspor akan lebih lambat.');
  notes.push('Peramban tidak membuka nama chip/CPU persis demi privasi; baris Chip adalah tebakan dari GPU, arsitektur, dan model perangkat. Info ini hanya tampil di layar dan tidak dikirim ke mana pun.');
  const head = [KIND_LABEL[kind], os !== 'tidak diketahui' ? os : null, model].filter(Boolean).join(' · ');
  const brief = [cores ? `${cores} inti` : null, ram && ram !== null ? ram : null, gpu.vendor && gpu.kind !== 'perangkat-lunak' ? `GPU ${gpu.vendor}` : gpu.kind === 'perangkat-lunak' ? 'tanpa GPU' : null].filter(Boolean).join(' · ');
  return { kind, kindLabel: KIND_LABEL[kind], os, model, head, brief, cores, arch, cpu, ram, gpu, chip, notes,
    rows: [['Perangkat', head], ['CPU', cpu], ['Chip (tebakan)', chip], ['GPU', gpu.name || null], ['RAM', ram]].filter((r) => r[1]) };
}

let cache = null;
function readGl(env) {
  try {
    const c = env.document?.createElement?.('canvas'); if (!c) return { renderer: '', vendor: '' };
    const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'); if (!gl) return { renderer: '', vendor: '' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const out = { renderer: String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || ''), vendor: String((ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || '') };
    try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* abaikan */ }
    return out;
  } catch { return { renderer: '', vendor: '' }; }
}
/** baca peramban (async). Hasil di-cache per sesi bila env = globalThis. */
export async function readDevice(env = globalThis) {
  if (env === globalThis && cache) return cache;
  const run = (async () => {
    const nav = env.navigator || {}, ud = nav.userAgentData; let hi = {};
    try { if (ud?.getHighEntropyValues) hi = await Promise.race([ud.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion']), new Promise((r) => setTimeout(() => r({}), 800))]) || {}; } catch { hi = {}; }
    const gl = readGl(env), scr = env.screen || {};
    return { ua: String(nav.userAgent || ''), platform: String(ud?.platform || hi.platform || nav.platform || ''), mobile: typeof ud?.mobile === 'boolean' ? ud.mobile : null, touch: nav.maxTouchPoints || 0,
      screenMin: Math.min(scr.width || 0, scr.height || 0) || 0, cores: nav.hardwareConcurrency ?? null, ram: nav.deviceMemory ?? null, architecture: hi.architecture || '', bitness: hi.bitness || '',
      model: hi.model || '', platformVersion: hi.platformVersion || '', gpuRenderer: gl.renderer, gpuVendor: gl.vendor };
  })();
  if (env === globalThis) cache = run; return run;
}
/** untuk uji: kosongkan cache */
export const _resetDeviceCache = () => { cache = null; };
