/**
 * KOPE STUDIO - tour_content.js : kurikulum tutorial berlangkah ("tur") — DATA MURNI (tanpa DOM) agar dites di Node.
 *
 * Pelajaran = urutan langkah. Tiap langkah menyorot elemen NYATA di aplikasi lalu memberi petunjuk klik + cara.
 *   t   judul langkah            x   apa & mengapa (penjelasan)         do  perintah aksi ("Klik …", "Seret …")
 *   at  elemen yang disorot: selektor CSS, atau 'selektor|teks persis' (mis. '#topbar .mbtn|File'); kosong = kartu di tengah
 *   prep  disiapkan otomatis sebelum langkah tampil: { ws, mode, tool, panel, frame, closeMenus }
 *   wait  kapan lanjut: 'next' (tombol Lanjut) | 'click' (klik elemen sorotan) | 'tool=<id>' | 'ws=<key>' | 'mode=<setup|pose>'
 *         | 'panel=<id>' (tab panel aktif) | 'change' (proyek berubah) | 'layers+N' | 'bones+N' | 'bones>=N' | 'keys+N'
 *         | 'frame>=N' | 'playing' | 'autokey' | 'menu' (menu terbuka) | 'dialog' (dialog terbuka) | 'dialog=closed'
 *   s   (opsional) daftar "cara" ringkas yang bisa dibuka di kartu
 * Pengguna selalu bisa "Lewati langkah" — tur tidak pernah macet.
 */
import { TUT } from './tutorial_content.js';

/** nama projek latihan untuk tutorial berlangkah (projek asli pengguna tidak disentuh oleh tutorial) */
export const PRACTICE = 'Latihan Tutorial';
export const isPractice = (n) => /^Latihan Tutorial( \d+)?$/i.test(String(n || '').trim());
/** nama yang belum dipakai: "Nama", "Nama 2", "Nama 3"… (murni; dites di Node) */
export function uniqueName(base, names) {
  const used = new Set((names || []).map((n) => String(n).trim().toLowerCase()));
  if (!used.has(String(base).trim().toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) { const n = `${base} ${i}`; if (!used.has(n.toLowerCase())) return n; }
  return `${base} ${Date.now()}`;
}

export const WAITS = /^(next|click|tool=[a-z]+|ws=[a-z]+|mode=(setup|pose)|panel=[a-z_]+|change|layers\+\d+|bones\+\d+|bones>=\d+|keys\+\d+|frame>=\d+|playing|autokey|menu|dialog|dialog=closed)$/;
export const PREP_KEYS = ['ws', 'mode', 'tool', 'panel', 'tab', 'frame', 'closeMenus', 'clearCanvas'];

const TB = '#topbar';
const ws = (k) => `${TB} .wtab[data-ws="${k}"]`;
const tool = (id) => `#toolbar [data-tool="${id}"]`;
const tab = (id) => `.dtab[data-pid="${id}"]`;
const panel = (id) => `.panel[data-panel="${id}"]`;
const tl = (tip) => `.panel[data-panel="timeline"] [data-tip^="${tip}"]`;
const menu = (name) => `${TB} .mbtn|${name}`;

const BURGER = `${TB} .burger`;
const WS_LABEL = { animate: 'Animasi', draw: 'Gambar', rig: 'Rig', compose: 'Komposisi', audio: 'Audio', autorig: 'Auto Rig' };
/** di layar sempit tab workspace & menu bar disembunyikan → petunjuk pengganti lewat tombol ≡ (menu) */
function autoAlt(s) {
  if (s.alt || typeof s.at !== 'string') return s;
  let m = s.at.match(/\.wtab\[data-ws="([a-z]+)"\]/);
  if (m) s.alt = { at: BURGER, do: `Ketuk ≡ (menu) di kiri atas → Workspace → ${WS_LABEL[m[1]] || m[1]}.` };
  else if (/\.wstabs$/.test(s.at)) s.alt = { at: BURGER, do: 'Di layar kecil, tab workspace ada di menu ≡ → Workspace.' };
  else if ((m = s.at.match(/\.mbtn\|(.+)$/))) s.alt = { at: BURGER, do: `Ketuk ≡ (menu) di kiri atas → ${m[1]}.` };
  return s;
}

export const LESSONS = [
  {
    id: 'mulai', t: '1. Mengenal tampilan', min: 2, goal: 'Tahu di mana semua bagian utama berada.',
    steps: [
      { t: 'Selamat datang di FIHERA STUDIO', x: 'Di sini Anda membuat animasi 2D dengan rigging: gambar karakter, pasang tulang, lalu gerakkan. Tur ini menyorot bagian aplikasi satu per satu. Tekan Lanjut untuk mulai; Anda bisa keluar kapan saja dan membukanya lagi dari Beranda.', wait: 'next' },
      { t: 'Projek tersimpan otomatis', x: 'Setiap projek langsung masuk ke daftar di Beranda sesuai namanya, dan perubahan Anda disimpan otomatis. Tombol Beranda ini membawa Anda kembali ke daftar projek, projek baru (ikon +), dan tutorial.', at: `${TB} [data-act="home"]`, wait: 'next' },
      { t: 'Tersimpan otomatis', x: 'Perubahan Anda tersimpan otomatis ke projek di Beranda; titik kecil di tombol Simpan menandakan ada yang belum tersimpan. Untuk mengganti nama projek, buka Beranda lalu ketuk ⋯ pada kartu projek → Ganti nama.', at: `${TB} [data-act="save"]`, wait: 'next' },
      { t: 'Workspace = ruang kerja', x: 'Tiap tab menata ulang panel untuk satu tahap pekerjaan: Gambar → Rig → Animasi → Komposisi → Audio. Auto Rig membuat rig otomatis dari gambar.', do: 'Perhatikan urutan tab dari kiri ke kanan.', at: `${TB} .wstabs`, wait: 'next' },
      { t: 'Toolbar alat', x: 'Semua alat gambar, seleksi, dan rigging ada di sini. Arahkan kursor (atau tahan lama di layar sentuh) ke alat untuk melihat nama dan pintasannya.', at: '#toolbar', wait: 'next' },
      { t: 'Kanvas', x: 'Area tengah adalah panggung animasi. Gambar, seret layer, atau seret tulang di sini. Cubit/gulir untuk zoom; alat Tangan (H) untuk menggeser.', at: '#center', wait: 'next' },
      { t: 'Timeline', x: 'Garis waktu di bawah merekam gerakan: titik berlian adalah keyframe. Tekan Spasi untuk memutar animasi.', at: '#dock-bottom', prep: { panel: 'timeline' }, wait: 'next' },
      { t: 'Mode Setup & Animasi', x: 'Setup = mengatur bentuk dasar rig (bukan animasi). Animasi = membuat pose dan keyframe. Tab di keyboard memindahkan keduanya.', at: `${TB} .modeseg`, wait: 'next' },
      { t: 'Undo, Redo, Ekspor', x: 'Urungkan/ulangi ada di bilah atas (Ctrl+Z / Ctrl+Y). Ekspor menghasilkan video, GIF, atau gambar. Simpan manual (Ctrl+S) menambah titik riwayat versi.', at: `${TB} [data-act="undo"]`, wait: 'next' },
      { t: 'Butuh bantuan?', x: 'Tombol ? membuka panduan untuk fitur yang sedang Anda pakai. Pelajaran berikutnya: menggambar bagian karakter.', at: `${TB} [data-act="guide"]`, wait: 'next' },
    ],
  },
  {
    id: 'gambar', t: '2. Menggambar bagian karakter', min: 4, goal: 'Membuat bentuk dasar karakter di layer-layer terpisah.',
    steps: [
      { t: 'Masuk workspace Gambar', x: 'Workspace Gambar menampilkan panel Layer, Bagian, dan Aset di kiri.', do: 'Klik tab Gambar.', at: ws('draw'), wait: 'ws=draw' },
      { t: 'Pilih Kuas', x: 'Kuas melukis bebas di layer raster. Ukuran dan kekerasan diatur di bilah opsi di atas kanvas. Pintasan: B.', do: 'Klik alat Kuas.', at: tool('brush'), prep: { ws: 'draw' }, wait: 'tool=brush' },
      { t: 'Gambar kepala', x: 'Mulai dengan satu bagian tubuh, mis. kepala berupa lingkaran. Bagian yang akan bergerak terpisah (lengan, kaki) sebaiknya digambar di layer sendiri.', do: 'Seret di kanvas untuk menggambar.', at: '#center', wait: 'change' },
      { t: 'Bentuk vektor', x: 'Persegi, elips, poligon, garis, dan pen menghasilkan vektor yang tetap tajam saat di-zoom. Cocok untuk badan, lengan, dan latar.', do: 'Klik alat Elips.', at: tool('ellipse'), wait: 'tool=ellipse' },
      { t: 'Gambar badan', x: 'Seret untuk membuat bentuk. Satu seretan = satu layer vektor baru.', do: 'Seret di kanvas.', at: '#center', wait: 'layers+1' },
      { t: 'Warna', x: 'Kotak warna depan dan latar menentukan isi dan garis. Klik untuk memilih warna sebelum menggambar bentuk berikutnya.', at: '#toolbar .swatches', wait: 'next' },
      { t: 'Panel Layer', x: 'Setiap bagian adalah satu layer. Beri nama jelas (mis. "lengan kiri") dengan klik ganda, atur urutan depan-belakang, sembunyikan, atau kunci.', at: panel('layers'), prep: { panel: 'layers' }, wait: 'next' },
      { t: 'Salah gambar? Urungkan', x: 'Tombol Urungkan menghapus langkah terakhir. Pintasan Ctrl+Z.', do: 'Klik Urungkan.', at: `${TB} [data-act="undo"]`, wait: 'click' },
      { t: 'Panel Bagian', x: 'Jika Anda punya satu gambar utuh, panel Bagian memotongnya menjadi kepala, badan, lengan, dan kaki — otomatis atau manual dengan alat Slice.', at: panel('parts'), prep: { panel: 'parts' }, wait: 'next' },
    ],
  },
  {
    id: 'impor', t: '3. Memasukkan gambar', min: 3, goal: 'Memasukkan PNG/JPG, PSD berlapis, atau SVG ke projek.',
    steps: [
      { t: 'Buka menu File', x: 'Semua impor ada di menu File → Impor.', do: 'Klik menu File.', at: menu('File'), prep: { closeMenus: true }, wait: 'menu' },
      { t: 'Pilih Impor', x: 'Di dalam menu: Impor → "Impor gambar" untuk PNG/JPG/WebP (satu layer per gambar), "Impor PSD" untuk berkas berlapis (setiap layer jadi layer terpisah), dan "Impor SVG" untuk vektor (skrip berbahaya dibersihkan otomatis).', do: 'Arahkan ke Impor lalu pilih jenis berkas. Setelah itu tekan Lanjut.', at: '.cmenu', wait: 'next' },
      { t: 'Atau seret berkas', x: 'Cara tercepat: seret berkas gambar/PSD/SVG/audio dari file manager ke jendela aplikasi.', at: '#center', prep: { closeMenus: true }, wait: 'next' },
      { t: 'Panel Aset', x: 'Gambar yang diimpor tersimpan di sini dan dapat dipakai ulang. Karakter favorit bisa disimpan ke perpustakaan untuk projek lain.', at: panel('assets'), prep: { panel: 'assets' }, wait: 'next' },
      { t: 'Atur posisi & ukuran', x: 'Pilih layer dengan alat Pilih (V) lalu seret untuk memindah. Angka presisi (posisi, skala, rotasi, opasitas) ada di panel Properti.', at: tool('select'), wait: 'next' },
      { t: 'Panel Properti', x: 'Menampilkan nilai layer terpilih. Setiap nilai bisa dianimasikan nanti dengan keyframe.', at: panel('props'), prep: { panel: 'props' }, wait: 'next' },
    ],
  },
  {
    id: 'rigging', t: '4. Rigging: tulang dan IK', min: 6, goal: 'Memasang kerangka agar karakter bisa digerakkan.',
    steps: [
      { t: 'Masuk workspace Rig', x: 'Rig = tulang (bone) tak terlihat yang memutar bagian gambar yang diikat padanya. Di sini mode Setup aktif: Anda mengedit bentuk dasar, belum merekam animasi.', do: 'Klik tab Rig.', at: ws('rig'), wait: 'ws=rig' },
      { t: 'Panel Rig', x: 'Pusat rig: daftar tulang, preset, ikat layer, IK, dan kontroler.', at: panel('rig'), prep: { ws: 'rig', panel: 'rig' }, wait: 'next' },
      { t: 'Terapkan preset Humanoid', x: 'Cara tercepat: preset membuat kerangka manusia lengkap (pinggul, tulang belakang, kepala, lengan, kaki) beserta IK kaki dan tangan.', do: 'Pada "Preset rig" pilih Humanoid, lalu klik Terapkan.', at: panel('rig'), wait: 'bones>=2' },
      { t: 'Alat Bone', x: 'Untuk kerangka sendiri: Bone membuat tulang. Seret di kanvas untuk tulang baru; seret dari ujung tulang terpilih untuk membuat tulang anak (paha → betis → telapak).', do: 'Klik alat Bone.', at: tool('bone'), wait: 'tool=bone' },
      { t: 'Tambah tulang', x: 'Setiap tulang punya induk, jadi memutar paha ikut menggerakkan betis. Alt+seret ujung tulang untuk mengubah panjang dan arah.', do: 'Seret di kanvas untuk menambah satu tulang.', at: '#center', wait: 'bones+1' },
      { t: 'Ikat layer ke tulang', x: 'Gambar baru ikut bergerak setelah diikat: pilih layer bagian tubuh, pilih tulang yang menggerakkannya, lalu klik Ikat. Untuk lengkungan halus (mis. leher) pakai mesh dan bobot.', do: 'Buka bagian "Ikat layer ke bone" di panel Rig (klik judulnya).', at: panel('rig'), wait: 'next' },
      { t: 'Alat IK', x: 'IK (Inverse Kinematics): geser telapak, lutut menekuk sendiri. Klik tulang ujung rantai (mis. betis) untuk membuat titik kontrol.', do: 'Klik alat IK.', at: tool('ik'), wait: 'tool=ik' },
      { t: 'Mesh & bobot', x: 'Untuk bagian lentur, buat mesh lalu cat bobot per tulang. Panel Mesh mengatur kepadatan titik dan pin.', at: panel('mesh'), prep: { panel: 'mesh' }, wait: 'next' },
      { t: 'Rig siap', x: 'Selanjutnya pindah ke mode Animasi (tombol ini atau tekan Tab) untuk membuat pose.', do: 'Klik "Animasi".', at: `${TB} .modeseg [data-m="pose"]`, wait: 'mode=pose' },
    ],
  },
  {
    id: 'autorig', t: '5. Auto Rig dari gambar', min: 4, goal: 'Membuat rig otomatis dari satu gambar atau PSD karakter.',
    steps: [
      { t: 'Masuk Auto Rig', x: 'Auto Rig mendeteksi bagian tubuh dan tulang dari gambar karakter Anda lokal di perangkat (tanpa mengirim gambar ke server mana pun).', do: 'Klik tab Auto Rig.', at: ws('autorig'), wait: 'ws=autorig' },
      { t: 'Impor karakter', x: 'Mulai dari panel utama: impor PNG tunggal atau PSD berlapis (atau seret berkas ke layar). PSD berlapis memberi hasil paling rapi karena bagian sudah terpisah.', at: panel('ar_main'), prep: { ws: 'autorig', panel: 'ar_main' }, wait: 'next' },
      { t: 'Analisis', x: 'Jalankan analisis: program mencari bagian (kepala, badan, lengan, kaki, rambut, rok) dan arah hadap karakter. Pilih arah Otomatis atau tentukan manual.', at: panel('ar_analysis'), prep: { panel: 'ar_analysis' }, wait: 'next' },
      { t: 'Koreksi manual', x: 'Jika ada bagian yang salah, perbaiki di sini: ubah label, pindahkan sendi, gabung/pisah bagian.', at: panel('ar_manual'), prep: { panel: 'ar_manual' }, wait: 'next' },
      { t: 'Tulang, mesh, IK', x: 'Periksa hasil: daftar tulang, mesh dan bobot otomatis, serta rantai IK untuk lengan dan kaki.', at: panel('ar_bones'), prep: { panel: 'ar_bones' }, wait: 'next' },
      { t: 'Tes rig', x: 'Gerakkan rig percobaan (jalan, melambai) untuk memastikan tidak ada bagian yang patah sebelum diterapkan.', at: panel('ar_test'), prep: { panel: 'ar_test' }, wait: 'next' },
      { t: 'Terapkan & animasikan', x: 'Terapkan rig ke projek, lalu buka workspace Animasi untuk membuat gerakan. Rig hasil Auto Rig bisa diedit seperti rig biasa.', do: 'Klik tab Animasi.', at: ws('animate'), wait: 'ws=animate' },
    ],
  },
  {
    id: 'keyframe', t: '6. Animasi: pose dan keyframe', min: 6, goal: 'Menggerakkan karakter dengan pose dan keyframe di timeline.',
    steps: [
      { t: 'Workspace Animasi', x: 'Di sini mode Animasi aktif: tulang dapat diputar tanpa mengubah bentuk dasar rig. Timeline tampil di bawah.', do: 'Klik tab Animasi.', at: ws('animate'), prep: { mode: 'pose' }, wait: 'ws=animate' },
      { t: 'Alat Pose', x: 'Alat Pose (W) memutar tulang dan menggeser titik kontrol IK. Jika karakter belum punya rig, selesaikan Pelajaran 4 atau 5 dulu — atau animasikan layer biasa dengan alat Pilih.', do: 'Klik alat Pose.', at: tool('pose'), wait: 'tool=pose' },
      { t: 'Buat pose pertama', x: 'Putar sebuah tulang (mis. lengan) atau geser kontrol kaki.', do: 'Seret tulang di kanvas.', at: '#center', wait: 'change' },
      { t: 'Pasang keyframe', x: 'Keyframe mengunci nilai pada satu frame. Program mengisi gerakan di antara dua keyframe secara otomatis.', do: 'Klik tombol Keyframe (atau tekan I).', at: tl('Pasang keyframe'), prep: { panel: 'timeline' }, wait: 'keys+1' },
      { t: 'Pindah ke frame lain', x: 'Ketik nomor frame di kotak ini (mis. 24) atau klik penggaris timeline untuk memindahkan playhead.', do: 'Ketik 24 lalu Enter.', at: '.panel[data-panel="timeline"] .tl-frame', wait: 'frame>=10' },
      { t: 'Buat pose kedua', x: 'Ubah pose lagi di frame baru — misalnya lengan di sisi berlawanan.', do: 'Seret tulang di kanvas.', at: '#center', wait: 'change' },
      { t: 'Keyframe kedua', x: 'Pasang keyframe lagi. Sekarang ada dua keyframe, jadi ada gerakan di antaranya.', do: 'Klik tombol Keyframe (atau tekan I).', at: tl('Pasang keyframe'), wait: 'keys+1' },
      { t: 'Putar animasi', x: 'Lihat hasilnya. Spasi juga memutar/menjeda.', do: 'Klik tombol Putar.', at: tl('Putar / jeda'), wait: 'playing' },
      { t: 'Ulangi (loop)', x: 'Aktifkan Loop agar animasi berulang terus. Untuk gerakan berulang seperti jalan, buat sebagai Aksi berloop dengan keyframe awal = akhir.', at: tl('Ulangi pemutaran'), wait: 'next' },
      { t: 'Auto-key', x: 'Dengan Auto-key menyala, setiap perubahan pose langsung menjadi keyframe — tidak perlu menekan I lagi. Matikan lagi jika mulai berantakan.', do: 'Klik tombol Auto-key.', at: tl('Auto-key'), wait: 'autokey' },
      { t: 'Jenis interpolasi', x: 'Pilih key lalu ubah interpolasinya: Linear (konstan), Bezier (halus), Step (patah), Cubic, Bounce, Elastic.', at: '.panel[data-panel="timeline"] select[data-tip^="Interpolasi"]', wait: 'next' },
    ],
  },
  {
    id: 'graph', t: '7. Menghaluskan gerak (Graph & Aksi)', min: 3, goal: 'Membuat gerak tidak kaku dengan kurva dan aksi berloop.',
    steps: [
      { t: 'Buka tab Graph', x: 'Graph Editor menampilkan perubahan nilai sebagai kurva. Kurva landai di ujung = gerak melambat/mulai pelan (ease); kurva curam = cepat.', do: 'Klik tab Graph.', at: tab('graph'), prep: { ws: 'animate' }, wait: 'panel=graph' },
      { t: 'Edit kurva', x: 'Pilih properti, lalu seret titik dan pegangan Bezier untuk mengubah percepatan. Mode kecepatan membantu menemukan gerak yang patah.', at: panel('graph'), wait: 'next' },
      { t: 'Buka panel Aksi', x: 'Aksi adalah klip animasi: Diam, Jalan, Lari, Bicara. Satu projek bisa punya banyak aksi.', do: 'Klik tab Aksi.', at: tab('actions'), wait: 'panel=actions' },
      { t: 'Loop & blending', x: 'Aktifkan Loop untuk gerakan berulang (keyframe terakhir sama dengan pertama agar mulus). Motion blending mencampur aksi lain dengan bobot, mis. jalan + melambai.', at: panel('actions'), wait: 'next' },
    ],
  },
  {
    id: 'komposisi', t: '8. Efek, kamera, dan latar', min: 4, goal: 'Menyusun adegan: efek visual, kamera, dan transisi.',
    steps: [
      { t: 'Workspace Komposisi', x: 'Tempat menyusun adegan akhir.', do: 'Klik tab Komposisi.', at: ws('compose'), wait: 'ws=compose' },
      { t: 'Efek', x: 'Efek (blur, glow, bayangan, warna, grain) menempel pada layer dan parameternya bisa dikeyframe.', do: 'Klik tab Efek.', at: tab('fx'), prep: { ws: 'compose' }, wait: 'panel=fx' },
      { t: 'Panel Efek', x: 'Pilih layer di panel Layer, lalu tambahkan efek di sini dan atur parameternya.', at: panel('fx'), wait: 'next' },
      { t: 'Scene: latar & transisi', x: 'Panel Scene mengatur latar (solid/gradient/transparan), kamera, dan transisi ke scene berikutnya (fade, geser, wipe, zoom, blur).', do: 'Klik tab Scene.', at: tab('scene'), wait: 'panel=scene' },
      { t: 'Alat Kamera', x: 'Kamera menggeser, memperbesar, dan memutar tampilan; semuanya bisa dikeyframe untuk efek pan dan zoom sinematik.', do: 'Klik alat Kamera.', at: tool('camera'), wait: 'tool=camera' },
    ],
  },
  {
    id: 'audio', t: '9. Suara dan sinkronisasi', min: 3, goal: 'Memasukkan musik/dialog dan menyamakan dengan gerakan.',
    steps: [
      { t: 'Workspace Audio', x: 'Tempat mengatur musik, efek suara, dan dialog.', do: 'Klik tab Audio.', at: ws('audio'), wait: 'ws=audio' },
      { t: 'Impor audio', x: 'Menu File → Impor → Impor audio (WAV/MP3/OGG). Klip ditempatkan di playhead.', do: 'Klik menu File.', at: menu('File'), prep: { closeMenus: true }, wait: 'menu' },
      { t: 'Pilih Impor audio', x: 'Di dalam menu: Impor → Impor audio. Setelah memilih berkas, tekan Lanjut.', at: '.cmenu', wait: 'next' },
      { t: 'Panel Audio', x: 'Atur volume, fade in/out, mute, dan solo tiap klip. Geser klip di timeline untuk mengatur waktu mulai.', at: panel('audio'), prep: { closeMenus: true, panel: 'audio' }, wait: 'next' },
      { t: 'Sinkronkan', x: 'Putar dengan Spasi lalu tandai momen penting (kata dialog, ketukan) memakai marker (tombol M) agar gerakan jatuh tepat di suara.', at: tl('Putar / jeda'), prep: { panel: 'timeline' }, wait: 'next' },
    ],
  },
  {
    id: 'ekspor', t: '10. Simpan, Beranda, dan Ekspor', min: 3, goal: 'Menyimpan, kembali ke daftar projek, dan mengekspor hasil.',
    steps: [
      { t: 'Simpan', x: 'Projek disimpan otomatis ke perangkat Anda. Tombol ini menyimpan manual dan membuat titik riwayat versi (File → Riwayat versi untuk kembali ke versi lama).', do: 'Klik Simpan.', at: `${TB} [data-act="save"]`, wait: 'click' },
      { t: 'Ekspor', x: 'Ekspor menghasilkan video (MP4/WebM), GIF, atau urutan PNG dari rentang yang dipilih.', do: 'Klik Ekspor.', at: `${TB} [data-act="export"]`, wait: 'dialog' },
      { t: 'Pengaturan ekspor', x: 'Pilih format, kualitas, dan rentang frame, lalu mulai ekspor. Hasil diunduh ke perangkat Anda. Tutup dialog ini untuk melanjutkan.', do: 'Tutup dialog (tombol ✕).', at: '.modal', wait: 'dialog=closed' },
      { t: 'Kembali ke Beranda', x: 'Projek ini sudah tersimpan dan akan muncul di Beranda sesuai namanya. Dari sana Anda dapat melanjutkan projek, membuat projek baru dengan ikon +, atau membuka tutorial lain.', do: 'Klik tombol Beranda.', at: `${TB} [data-act="home"]`, wait: 'next' },
    ],
  },
];

// ---------- tur referensi (dibuat otomatis dari panduan → tidak ada alat/panel yang tertinggal) ----------
const toolKeys = Object.keys(TUT).filter((k) => k.startsWith('tool:'));
const panelKeys = Object.keys(TUT).filter((k) => k.startsWith('panel:'));
const clip = (s, n = 260) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);
const wsKeys = Object.keys(TUT).filter((k) => k.startsWith('ws:'));
const modeKeys = Object.keys(TUT).filter((k) => k.startsWith('mode:'));
const dlgKeys = Object.keys(TUT).filter((k) => k.startsWith('dlg:'));
const DLG_OPEN = { export: { at: `${TB} [data-act="export"]`, do: 'Klik Ekspor.' } };
const dlgSteps = (k) => {
  const d = DLG_OPEN[k.slice(4)], t = TUT[k].t, x = clip(TUT[k].f, 240);
  return d ? [{ t, x, do: d.do, at: d.at, wait: 'dialog', s: TUT[k].s }, { t: `Tutup dialog ${t.toLowerCase()}`, x: 'Tutup dialog dengan tombol ✕ atau tombol di bawahnya agar tur bisa lanjut.', do: 'Tutup dialognya.', at: '.modal', wait: 'dialog=closed' }]
    : [{ t, x, wait: 'next', s: TUT[k].s }]; // dialog dari menu File: dijelaskan di sini, tombolnya ada di menu File
};
export const REF_LESSONS = [
  {
    id: 'alat', t: 'Tur semua alat', min: 6, ref: true, goal: 'Mengenal setiap alat di toolbar.',
    steps: toolKeys.map((k) => ({ t: TUT[k].t, x: clip(TUT[k].f, 220), do: `Klik alat ${TUT[k].t.replace(/\s*\(.*$/, '')}.`, at: tool(k.slice(5)), wait: `tool=${k.slice(5)}`, s: TUT[k].s })),
  },
  {
    id: 'ruang', t: 'Tur workspace, mode & dialog', min: 5, ref: true, goal: 'Mengenal setiap workspace, mode Setup/Animasi, dan dialog utama.',
    steps: [
      ...wsKeys.map((k) => ({ t: TUT[k].t, x: clip(TUT[k].f, 220), do: `Klik tab ${WS_LABEL[k.slice(3)] || k.slice(3)}.`, at: ws(k.slice(3)), wait: `ws=${k.slice(3)}`, s: TUT[k].s })),
      ...modeKeys.map((k) => ({ t: TUT[k].t, x: clip(TUT[k].f, 220), do: `Klik ${k.slice(5) === 'setup' ? 'Setup' : 'Animasi'}.`, at: `${TB} .modeseg [data-m="${k.slice(5)}"]`, wait: `mode=${k.slice(5)}`, s: TUT[k].s })),
      ...dlgKeys.flatMap(dlgSteps),
    ],
  },
  {
    id: 'panel', t: 'Tur semua panel', min: 8, ref: true, goal: 'Mengenal setiap panel dock.',
    steps: panelKeys.map((k) => ({ t: TUT[k].t, x: clip(TUT[k].f, 220), at: panel(k.slice(6)), prep: { panel: k.slice(6) }, wait: 'next', s: TUT[k].s })),
  },
];

export const ALL_LESSONS = [...LESSONS, ...REF_LESSONS];
for (const l of ALL_LESSONS) for (const st of l.steps) autoAlt(st);
export const lessonById = (id) => ALL_LESSONS.find((l) => l.id === id) || null;
/** urutan jalur pemula (tanpa tur referensi) */
export const PATH = LESSONS.map((l) => l.id);
export const nextLessonId = (id) => { const i = PATH.indexOf(id); return i >= 0 && i < PATH.length - 1 ? PATH[i + 1] : ''; };
export const stepCount = () => ALL_LESSONS.reduce((n, l) => n + l.steps.length, 0);
