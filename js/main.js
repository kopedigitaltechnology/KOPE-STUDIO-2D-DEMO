/** KOPE STUDIO - main.js : titik masuk. Merakit UI, mendaftarkan modul, autosave/pemulihan, drag & drop berkas. */
import { App, sc, select, setProject, resetHistory, setFrame, setTool } from './core/app.js';
import { bus } from './core/bus.js';
import { Tools, initViewport, fit } from './ui/viewport.js';
// modul yang mendaftarkan tool & panel (efek samping saat diimpor)
import './ui/tools_basic.js';
import './ui/tools_draw.js';
import './ui/tools_rig.js';
import './ui/panels_layers.js';
import './ui/panels_props.js';
import './ui/panels_rig.js';
import './ui/panels_parts.js';
import './ui/panels_anim.js';
import './ui/panels_autorig.js';
import './ui/panels_autorig_rig.js';
import './ui/panels_models.js';
import * as ARCtx from './ui/autorig_ctx.js';
import * as ARStage from './ui/autorig_stage.js';
import * as ARApply from './engine/autorig/apply.js';
import { APP_VERSION, BUILD } from './core/version.js';
import * as Sec from './security/index.js';
import { recordError } from './core/diagnostics.js';
import { download, slug } from './core/util.js';
import { TL } from './ui/timeline.js';
import { GRAPH } from './ui/graph.js';
import { initDocks, centerEl, layout, showPanel, isCompact, dockHidden, toggleDock } from './ui/dock.js';
import { initToolbar } from './ui/toolbar.js';
import { initShortcuts, CMD, run } from './ui/commands.js';
import { initTooltips, toast, confirmBox, alertBox } from './ui/widgets.js';
import { initTopbar, initStatus, goWorkspace } from './ui/topbar.js';
import { startAutosave, autosaveNow, checkRecovery, recoverAutosave, discardAutosave, importProjectFile, importCharacterFile } from './engine/project.js';
import { importImages, importPSD, importSVG, importAudio } from './engine/importers.js';
import * as ProjectMod from './engine/project.js';
import * as Engine from './engine/anim.js';
import * as Render from './engine/render.js';
import * as Exporters from './engine/exporters.js';
import * as Layers from './engine/layers.js';
import * as Rig from './engine/rig.js';
import * as Mesh from './engine/mesh.js';
import * as Edit from './ui/edit.js';
import * as Playback from './ui/playback.js';
import * as Model from './core/model.js';
import * as App_ from './core/app.js';
import { Home, } from './ui/home.js';
import { Tutorial, initTutorial } from './ui/tutorial.js';
import * as Tour from './ui/tour.js';
import { setMode as setRigMode } from './ui/tools_rig.js';
import { prefGet } from './ui/widgets.js';
import { Orient, initOrient } from './ui/orient.js';
import { Theme, initTheme } from './ui/theme.js';
import { showLogin, ensureLogin } from './ui/login.js';
import { Auth } from './ui/session.js';
initTheme(); // tema tampilan tersimpan diterapkan sebelum UI dibangun (tanpa kilatan tema bawaan)

const $ = (id) => document.getElementById(id);

/** impor berkas yang dijatuhkan / dibuka: dikenali dari ekstensi & tipe */
export async function importFiles(files) {
  if (!(await ensureLogin())) return; // tamu menjatuhkan berkas ke Beranda: login dulu (MODE DEMO)
  { const good = []; for (const f of files) { const v = await Sec.validateFile(f); if (v.ok) good.push(f); else toast(v.reason, 'err'); } files = good; if (!files.length) return; } // validasi: ekstensi, MIME, isi (magic bytes), ukuran
  if (layout.ws === 'autorig' && files.length === 1 && /\.(png|jpe?g|webp|psd)$/i.test(files[0].name)) { await ARCtx.importCharacter(files[0]); return; } // di workspace Auto Rig: jadikan sumber rig, bukan layer biasa
  const imgs = [], rest = [];
  for (const f of files) { const n = f.name.toLowerCase(); if (/\.(png|jpe?g|webp|gif|bmp)$/.test(n) || /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) imgs.push(f); else rest.push(f); }
  try {
    if (imgs.length) { const r = await importImages(imgs, { group: imgs.length > 1 }); if (r) { select(r.ids); toast(`${r.ids.length} layer gambar dibuat`); } }
    for (const f of rest) {
      const n = f.name.toLowerCase();
      if (n.endsWith('.kopeproject')) { await importProjectFile(f); toast('Proyek dibuka'); }
      else if (n.endsWith('.kopechar')) { const r = await importCharacterFile(f); select(r); toast('Karakter diimpor'); }
      else if (n.endsWith('.psd')) { const r = await importPSD(f); if (r) { select(r.group); toast(`PSD diimpor (${r.count} layer)`); } }
      else if (n.endsWith('.svg') || f.type === 'image/svg+xml') { const r = await importSVG(f); if (r) { select(r.ids || r.group || []); toast('SVG diimpor' + (r.sanitized ? ` — ${r.sanitized} elemen/atribut berbahaya dibuang (skrip, handler, tautan luar)` : '')); } }
      else if (/\.(wav|mp3|ogg|m4a|aac|flac)$/.test(n) || f.type.startsWith('audio/')) { await importAudio(f); toast('Audio ditambahkan di frame ' + App.frame); }
      else toast('Jenis berkas tidak dikenali: ' + f.name, 'err');
    }
  } catch (e) { console.error(e); alertBox(e.message || String(e), 'Gagal mengimpor'); }
}

let errCount = 0;
function reportError(msg) { recordError(msg); if (++errCount > 6) return; try { toast('Galat: ' + msg, 'err'); } catch { /* UI belum siap */ } }

/** simpan ke IndexedDB (tanpa unduhan) / unduh cadangan .kopeproject — dipakai layar blokir agar kerja pengguna tidak hilang */
const saveQuiet = async () => { await autosaveNow(); };
const backupDownload = async () => { await autosaveNow(); const b = await ProjectMod.exportProjectBlob(); download(b, `${slug(App.project.name || 'proyek')}_cadangan.kopeproject`); };

async function boot() {
  if (await Sec.gate({ onSave: saveQuiet, onBackup: backupDownload })) return; // perangkat terblokir: layar blokir tampil, aplikasi tidak dijalankan
  initTooltips(); initOrient(); // lanskap otomatis + penuh layar (HP tegak → lapisan "putar ke lanskap")
  // FIHERA: Beranda boleh dilihat tanpa login; login (MODE DEMO, akun lokal) diminta saat MASUK ke projek (lihat ensureLogin di home.js/commands.js).
  // Bila Beranda dimatikan di Pengaturan, aplikasi langsung membuka editor — maka login diminta SEBELUM UI/autosave berjalan (tidak ada jalan pintas).
  const showHome = prefGet('home.show', true) !== false;
  if (!showHome) await showLogin();
  initTopbar($('topbar'));
  initToolbar($('toolbar'), $('toolopts'));
  initDocks($('dockroot'));
  initViewport(centerEl());
  ARStage.buildStage(centerEl()); bus.on('workspace', (k) => { ARStage.showStage(k === 'autorig'); if (k === 'autorig' && isCompact()) showPanel('ar_main'); /* ponsel: panel utama langsung terbuka */ });
  initShortcuts();
  initStatus($('statusbar'));
  initTutorial(); Home.configure({ run, goWorkspace });
  Tour.configure({ goWorkspace, showPanel, showDock: (d) => { if (dockHidden(d)) toggleDock(d, true); }, hideOverlays: () => { if (isCompact()) for (const d of ['left', 'right']) if (!dockHidden(d)) toggleDock(d, false); }, setMode: setRigMode }); Tutorial.setBlocker(() => Tour.isActive()); // tur berlangkah menahan kartu panduan otomatis selama berjalan
  bus.on('home:open', () => { Home.show(); }); bus.on('settings:open', () => Home.appSettingsDialog()); bus.on('guide:open', () => Tutorial.openContextGuide()); bus.on('tours:open', () => Home.toursDialog());
  goWorkspace(layout.ws || 'animate');
  resetHistory(); bus.emit('project:replaced'); setTimeout(fit, 50); setTimeout(fit, 400);

  // drag & drop berkas
  const stop = (e) => { e.preventDefault(); };
  window.addEventListener('dragover', stop); window.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) importFiles([...e.dataTransfer.files]); });
  // cegah zoom halaman / menu konteks bawaan pada area kerja
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });
  window.addEventListener('error', (e) => reportError(e.message)); window.addEventListener('unhandledrejection', (e) => reportError(e.reason?.message || String(e.reason)));
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosaveNow().catch(() => {}); }); window.addEventListener('pagehide', () => { autosaveNow().catch(() => {}); });
  document.addEventListener('fullscreenchange', () => bus.emit('resize')); window.addEventListener('orientationchange', () => setTimeout(() => bus.emit('resize'), 250));

  // beranda (bawaan tampil) — pemulihan autosave ditangani beranda; bila beranda dimatikan di Pengaturan, pakai dialog konfirmasi seperti sebelumnya
  if (!showHome) {
    try {
      const rec = await checkRecovery();
      if (rec && await confirmBox(`Ditemukan autosave "${rec.name}" (${new Date(rec.time).toLocaleString('id-ID')}) yang lebih baru dari yang tersimpan. Pulihkan sekarang?`, 'Pulihkan proyek')) { const p = await recoverAutosave(); if (p) { bus.emit('project:replaced'); toast('Proyek dipulihkan dari autosave'); } }
      else if (rec) await discardAutosave();
    } catch (e) { console.warn('pemulihan', e); }
  }
  startAutosave(20000);
  window.__kopeReady = true; $('boot')?.remove(); Sec.start();
  if (showHome) await Home.show(); else { Home.enter(); Tutorial.arm(true); if (!App.project.scenes[0].root.length) toast('Selamat datang! Buka ⌂ Beranda untuk projek baru atau tutorial, atau gambar langsung dengan tool Kuas (B).'); }
}

Object.assign(window.__kope, { Auth, ProjectMod, App, sc, bus, CMD, run, Tools, Engine, Render, Exporters, Layers, Rig, Mesh, Edit, Playback, Model, AppMod: App_, importFiles, setProject, setFrame, setTool, select, goWorkspace, layout, TL, GRAPH, ARCtx, ARStage, ARApply, Version: { APP_VERSION, BUILD }, Security: Sec, Home, Tutorial, Tour, Orient, Theme });
boot().catch((e) => { console.error(e); const b = $('boot'); if (b) { const c = document.createElement('div'); c.className = 'boot-card err'; const t = document.createElement('b'); t.textContent = 'Gagal memulai'; const m = document.createElement('span'); m.textContent = String(e.message || e); c.append(t, m); b.replaceChildren(c); } });
