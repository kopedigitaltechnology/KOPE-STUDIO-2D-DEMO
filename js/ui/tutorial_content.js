/**
 * KOPE STUDIO - tutorial_content.js : teks panduan per fitur (Bahasa Indonesia).
 * Setiap entri: { t: judul, f: fungsi fitur, s: [langkah membuat animasi], k: tips (opsional) }.
 * Kunci: quick:* (alur dasar) | ws:* (workspace) | mode:* | tool:* | panel:* | dlg:*  — dipakai tutorial.js.
 * Murni data (tanpa DOM, tanpa jaringan) agar mudah diuji di Node.
 */
export const GROUPS = [
  ['quick', 'Mulai di sini'], ['ws', 'Workspace (ruang kerja)'], ['mode', 'Mode'], ['tool', 'Alat (toolbar kiri)'], ['panel', 'Panel'], ['dlg', 'Dialog & menu'],
];

export const TUT = {
  // ---------- alur dasar ----------
  'quick:alur': {
    t: 'Alur membuat animasi 2D dengan rigging',
    f: 'FIHERA STUDIO menganimasikan karakter lewat rigging (tulang/bone), bukan sprite sheet: gambar karakter dipecah jadi bagian, diikat ke tulang, lalu tulang digerakkan dan direkam sebagai keyframe.',
    s: [
      'GAMBAR — workspace Gambar: buat atau impor (File → Impor gambar/PSD/SVG) bagian tubuh sebagai layer terpisah: kepala, badan, lengan, kaki.',
      'RIG — workspace Rig: buat layer Armature, gambar tulang dengan alat Bone (J), lalu ikat tiap layer ke tulangnya (panel Rig → Ikat layer ke bone). Tambahkan IK agar kaki/tangan mudah diarahkan.',
      'POSE — workspace Animasi, mode Animasi: pilih alat Pose (W), seret tulang untuk membuat pose.',
      'KEYFRAME — pindahkan playhead ke frame lain, ubah pose, tekan I (atau nyalakan Auto-key). Program mengisi gerakan di antara dua keyframe.',
      'HALUSKAN — buka panel Graph untuk mengatur kurva (ease in/out) supaya gerak tidak kaku. Aksi yang berulang (jalan, lari) dibuat sebagai Aksi berloop.',
      'KOMPOSISI & EKSPOR — atur kamera, latar, audio di workspace Komposisi, lalu Ekspor (Ctrl+E) ke video/GIF/PNG.',
    ],
    k: 'Buka proyek "16:9 60 fps" di Beranda: isinya contoh animasi jalan, lari, sepeda, bicara, ambil barang, dan rumah yang bisa Anda bongkar sendiri.',
  },

  // ---------- workspace ----------
  'ws:draw': {
    t: 'Workspace Gambar',
    f: 'Tempat membuat gambar karakter, latar, dan properti: kuas, bentuk vektor, pen, teks, serta impor gambar/PSD/SVG.',
    s: ['Buat layer baru (menu Layer) atau impor gambar.', 'Pilih alat di toolbar kiri (kuas, persegi, elips, pen…) lalu gambar di kanvas.', 'Pisahkan tiap bagian tubuh ke layer sendiri agar bisa digerakkan terpisah.', 'Beri nama layer yang jelas (misal "lengan kiri") di panel Layer.', 'Lanjut ke workspace Rig bila bagian sudah siap.'],
    k: 'Karakter bergerak bagus bila tiap sendi (bahu, siku, lutut) punya bagian sendiri dan sedikit tumpang-tindih di sambungannya.',
  },
  'ws:rig': {
    t: 'Workspace Rig',
    f: 'Tempat membuat kerangka (armature) karakter: tulang, IK, kontroler, mesh, dan bobot.',
    s: ['Menu Layer → Armature (rig) untuk membuat wadah tulang.', 'Alat Bone (J): seret di kanvas untuk membuat tulang; mulai dari ujung tulang terpilih untuk membuat tulang anak.', 'Panel Rig → Ikat layer ke bone: pilih layer bagian tubuh, pilih tulang, ikat.', 'Alat IK (Shift+I): klik tulang ujung (tangan/kaki) untuk membuat rantai IK.', 'Mode Setup aktif di sini: Anda sedang mengedit bentuk dasar (rest pose), belum merekam animasi.'],
    k: 'Pakai Preset rig → Humanoid untuk kerangka manusia lengkap dengan IK tangan & kaki sebagai titik awal.',
  },
  'ws:animate': {
    t: 'Workspace Animasi',
    f: 'Tempat membuat gerakan: atur pose, rekam keyframe di Timeline, haluskan kurva di Graph.',
    s: ['Pastikan mode Animasi aktif (tombol di bilah atas, atau tekan Tab).', 'Pilih alat Pose (W) lalu seret tulang untuk mengubah pose.', 'Geser playhead di Timeline ke frame lain, ubah pose, tekan I untuk keyframe.', 'Tekan Spasi untuk memutar dan melihat hasilnya.', 'Buka tab Graph untuk menghaluskan kurva; buka panel Aksi untuk membuat aksi baru (jalan, lari, diam).'],
    k: 'Mulai dari pose kunci besar (awal, puncak, akhir), baru tambahkan detail kecil.',
  },
  'ws:compose': {
    t: 'Workspace Komposisi',
    f: 'Tempat menyusun adegan: latar, kamera, efek, transisi antar scene, dan audio.',
    s: ['Susun urutan layer (depan/belakang) di panel Layer.', 'Atur Latar belakang dan Kamera di panel Scene.', 'Beri efek (blur, glow, warna) di panel Efek.', 'Atur Transisi ke scene berikutnya bila proyek punya beberapa scene.', 'Tambahkan audio di panel Audio atau timeline.'],
    k: 'Layer dengan Parallax di bawah 1 bergerak lebih lambat dari kamera sehingga memberi kesan kedalaman (latar jauh).',
  },
  'ws:audio': {
    t: 'Workspace Audio',
    f: 'Tempat mengimpor dan mengatur suara: musik, efek suara, dan dialog.',
    s: ['File → Impor audio (WAV/MP3).', 'Audio muncul sebagai klip di timeline; geser untuk mengatur waktu mulai.', 'Atur volume, fade in/out, mute/solo di panel Audio.', 'Pakai marker (tombol M) untuk menandai momen penting (misal kata dialog).', 'Putar dengan Spasi untuk mencocokkan gerakan dengan suara.'],
  },
  'ws:autorig': {
    t: 'Workspace Auto Rig',
    f: 'Membuat rig otomatis dari gambar/PSD karakter: program mendeteksi bagian dan tulang, Anda bisa mengoreksinya manual.',
    s: ['Impor gambar atau PSD karakter (tombol di panel Auto Rig, atau seret berkas ke layar).', 'Jalankan analisis, lalu periksa bagian dan tulang yang terdeteksi.', 'Koreksi manual bila ada yang salah (panel Koreksi Manual).', 'Tes rig di panel Tes Rig, lalu terapkan ke proyek.', 'Lanjut ke workspace Animasi untuk membuat gerakan.'],
    k: 'Hasil terbaik: karakter menghadap depan dengan lengan dan kaki terpisah dari badan. Model AI di sini opsional dan berjalan lokal di perangkat.',
  },

  // ---------- mode ----------
  'mode:setup': {
    t: 'Mode Setup',
    f: 'Mengedit bentuk dasar (rest pose) karakter: posisi tulang dan bentuk. Perubahan di sini BUKAN animasi.',
    s: ['Gunakan mode Setup saat membuat/menggeser tulang, mengikat layer, atau mengatur mesh.', 'Jangan membuat pose animasi di mode ini.', 'Tekan Tab untuk pindah ke mode Animasi bila rig sudah siap.'],
  },
  'mode:pose': {
    t: 'Mode Animasi',
    f: 'Membuat pose dan merekam keyframe. Bentuk dasar tidak berubah; pose hanya menjadi offset di atas rest pose.',
    s: ['Pilih alat Pose (W) dan seret tulang.', 'Tekan I untuk menambah keyframe pada frame saat ini, atau aktifkan Auto-key.', 'Pindah frame, ubah pose, ulangi.', 'Tekan Tab untuk kembali ke mode Setup bila perlu mengubah rig.'],
  },

  // ---------- alat ----------
  'tool:select': { t: 'Pilih / Transformasi (V)', f: 'Memilih layer dan mengubah posisi, skala, serta rotasinya.', s: ['Klik layer di kanvas untuk memilih (Shift = tambah pilihan).', 'Seret isi layer untuk memindah; seret handle sudut untuk skala; handle bulat untuk memutar.', 'Pada frame berbeda, ubah posisi lalu tekan I untuk menganimasikan gerak layer (mis. awan melintas).'], k: 'Angka tepat bisa diketik di panel Properti → Transform.' },
  'tool:pivot': { t: 'Pivot & Anchor (X)', f: 'Menentukan titik putar (pivot) dan titik tempel (anchor) sebuah layer.', s: ['Pilih layer, lalu klik/seret titik pivot ke tempat sendi (mis. engsel pintu, bahu).', 'Putar layer: ia berputar mengelilingi pivot, bukan pusatnya.', 'Anchor menentukan titik tempat layer anak menempel pada layer induk.'], k: 'Pintu berayun dari engsel: letakkan pivot di engsel, lalu animasikan rotasi/skala.' },
  'tool:hand': { t: 'Geser tampilan (H)', f: 'Menggeser kanvas tanpa mengubah isi proyek.', s: ['Seret di kanvas untuk menggeser tampilan.', 'Spasi + seret atau tombol tengah mouse melakukan hal yang sama di alat apa pun.'] },
  'tool:zoom': { t: 'Zoom (Z)', f: 'Memperbesar/memperkecil tampilan kanvas.', s: ['Klik untuk memperbesar, Alt+klik untuk memperkecil.', 'Home = pas ke layar, 1 = 100%. Di layar sentuh: cubit dua jari.'] },
  'tool:marquee': { t: 'Seleksi kotak (M)', f: 'Memilih area persegi pada layer raster/gambar untuk disalin, dipotong, atau dipindah.', s: ['Seret kotak di atas bagian gambar.', 'Ctrl+C / Ctrl+X untuk menyalin atau memotong menjadi layer baru.', 'Berguna untuk memisahkan bagian tubuh dari satu gambar utuh.'] },
  'tool:lasso': { t: 'Seleksi bebas / Lasso (Q)', f: 'Memilih area dengan menggambar garis bebas mengelilingi bagian gambar.', s: ['Seret mengelilingi bagian yang ingin dipisah.', 'Salin/potong menjadi layer baru.', 'Cocok untuk bentuk lengan atau rambut yang tidak persegi.'] },
  'tool:slice': { t: 'Slice (K)', f: 'Memotong bagian dari gambar secara manual lewat titik-titik, untuk dijadikan layer bagian tubuh.', s: ['Klik titik demi titik mengelilingi bagian.', 'Dobel-klik atau Enter untuk menyelesaikan.', 'Bagian menjadi layer baru, siap diikat ke tulang.'] },
  'tool:crop': { t: 'Crop layer (C)', f: 'Memangkas tepi layer gambar/raster.', s: ['Pilih layer gambar, lalu seret tepi pemotong.', 'Konfirmasi untuk menerapkan.'] },
  'tool:brush': { t: 'Kuas (B)', f: 'Menggambar bebas pada layer raster dengan ukuran, kekerasan, dan warna yang bisa diatur.', s: ['Atur ukuran dan warna di bilah opsi atas serta kotak warna toolbar.', 'Seret di kanvas untuk menggambar.', 'Gunakan [ dan ] untuk mengubah ukuran kuas dengan cepat.'], k: 'Gambar tiap bagian karakter di layer terpisah.' },
  'tool:eraser': { t: 'Penghapus (E)', f: 'Menghapus piksel pada layer raster.', s: ['Atur ukuran di bilah opsi.', 'Seret pada bagian yang ingin dihapus.'] },
  'tool:pencil': { t: 'Pensil (N)', f: 'Menggambar garis tipis tegas (tanpa anti-alias berlebih), cocok untuk sketsa dan garis tepi.', s: ['Pilih warna dan ketebalan.', 'Seret untuk menggambar garis.'] },
  'tool:fill': { t: 'Isi warna / Fill (G)', f: 'Mengisi area tertutup dengan warna depan.', s: ['Pilih warna depan.', 'Klik area yang ingin diisi.', 'Jika warna bocor, tutup celah pada garis dulu.'] },
  'tool:gradient': { t: 'Gradient (D)', f: 'Mengisi dengan transisi dua warna (langit, bayangan).', s: ['Pilih warna depan dan latar.', 'Seret dari titik awal ke titik akhir gradient.'] },
  'tool:picker': { t: 'Pipet warna (I)', f: 'Mengambil warna dari kanvas untuk dipakai menggambar.', s: ['Klik warna di kanvas: menjadi warna depan.', 'Alt+klik mengambil sebagai warna latar.'] },
  'tool:rect': { t: 'Persegi (R)', f: 'Membuat bentuk vektor persegi/persegi bulat (tajam di segala ukuran).', s: ['Seret di kanvas.', 'Atur warna isi dan garis di panel Properti → Bentuk vektor.', 'Bentuk vektor ideal untuk karakter bergaya kartun karena bisa diubah ukuran tanpa pecah.'] },
  'tool:ellipse': { t: 'Elips (O)', f: 'Membuat bentuk lingkaran/elips vektor (kepala, roda, matahari).', s: ['Seret di kanvas; tahan Shift untuk lingkaran sempurna.', 'Atur warna di panel Properti.'] },
  'tool:polygon': { t: 'Poligon / bintang (S)', f: 'Membuat segi-n atau bintang vektor.', s: ['Seret di kanvas.', 'Atur jumlah sisi di bilah opsi.'] },
  'tool:line': { t: 'Garis (L)', f: 'Membuat garis lurus vektor.', s: ['Seret dari titik awal ke akhir.', 'Atur ketebalan dan warna garis di panel Properti.'] },
  'tool:pen': { t: 'Pen Bezier (P)', f: 'Membuat bentuk vektor bebas dengan titik dan lengkung Bezier.', s: ['Klik untuk titik lurus, seret untuk lengkung.', 'Klik titik pertama untuk menutup bentuk, atau Enter untuk menyelesaikan.', 'Sempurnakan dengan alat Edit node (A).'] },
  'tool:node': { t: 'Edit node (A)', f: 'Mengubah titik dan lengkung pada bentuk vektor.', s: ['Klik bentuk lalu seret node atau pegangan lengkungnya.', 'Dobel-klik segmen untuk menambah node; Alt+klik node untuk menghapus.'] },
  'tool:text': { t: 'Teks (T)', f: 'Membuat layer teks (judul, caption, dialog).', s: ['Klik di kanvas lalu ketik.', 'Atur font, ukuran, dan warna di panel Properti → Teks.', 'Teks bisa dianimasikan seperti layer lain (muncul/hilang lewat Opasitas).'] },
  'tool:bone': { t: 'Bone (J)', f: 'Membuat tulang untuk rig. Tulang adalah "sendi" yang memutar bagian gambar yang terikat padanya.', s: ['Pilih layer Armature (menu Layer → Armature), lalu seret di kanvas untuk membuat tulang.', 'Seret dari ujung tulang terpilih untuk membuat tulang anak (rantai: paha → betis → kaki).', 'Alt+seret ujung tulang untuk mengubah panjang/arah.', 'Ikat layer ke tulang lewat panel Rig → Ikat layer ke bone.'], k: 'Anak tulang selalu mengikuti induknya; letakkan tulang akar (pinggul) paling atas dalam hirarki.' },
  'tool:pose': { t: 'Pose (W)', f: 'Menggerakkan tulang untuk membuat pose animasi.', s: ['Pastikan mode Animasi aktif (Tab).', 'Seret tulang untuk memutar; Alt+seret untuk menggeser.', 'Seret titik kontrol IK (kaki/tangan) agar seluruh rantai mengikuti.', 'Tekan I untuk merekam keyframe di frame saat ini.'] },
  'tool:ik': { t: 'IK / Inverse Kinematics (Shift+I)', f: 'Membuat rantai IK: Anda cukup menggeser tangan/kaki, siku/lutut mengikuti otomatis.', s: ['Klik tulang di ujung rantai (mis. betis).', 'Program membuat titik kontrol; seret titik itu dengan alat Pose.', 'Atur arah tekuk (bend) di panel Rig → IK / FK.', 'Rekam posisi titik kontrol di keyframe agar kaki menapak tanah dengan stabil.'], k: 'IK ideal untuk kaki berjalan: telapak tidak "meluncur" karena posisinya Anda kendalikan langsung.' },
  'tool:controller': { t: 'Controller (Shift+C)', f: 'Membuat titik kontrol bebas yang bisa menggerakkan IK, membidik tulang, atau mengendalikan slider.', s: ['Klik ruang kosong untuk membuat titik kontrol.', 'Hubungkan ke IK atau constraint di panel Rig.', 'Seret dan rekam posisinya sebagai keyframe.'] },
  'tool:mesh': { t: 'Mesh (U)', f: 'Membagi gambar menjadi jaring segitiga agar bisa melengkung halus (lengan lentur, rambut, kain).', s: ['Pilih layer gambar, lalu klik untuk menambah titik pada tepi dan dalam gambar.', 'Alt+klik menghapus titik; seret memindahkan.', 'Buat mesh dari panel Rig, lalu atur bobot dengan alat Cat bobot (Y).'] },
  'tool:pin': { t: 'Pin mesh (Shift+P)', f: 'Menarik bagian mesh dengan pin untuk deformasi bebas tanpa tulang.', s: ['Klik mesh untuk menambah pin.', 'Seret pin untuk mendeformasi dan rekam sebagai keyframe.', 'Alt+klik menghapus pin.'] },
  'tool:weight': { t: 'Cat bobot (Y)', f: 'Mengatur seberapa kuat tiap tulang memengaruhi bagian mesh, supaya lengkungan sendi halus.', s: ['Pilih tulang di panel Rig.', 'Oles pada mesh; mode Kurangi memindahkan bobot ke tulang lain.', 'Putar tulang dengan alat Pose untuk memeriksa hasilnya, lalu perbaiki.'] },
  'tool:camera': { t: 'Kamera (Shift+K)', f: 'Mengatur kamera: geser, zoom, dan putar, lalu merekamnya agar adegan punya sudut pandang bergerak.', s: ['Seret pusat kamera untuk menggeser; seret sudut untuk zoom; bulatan atas untuk memutar.', 'Tekan I untuk keyframe kamera pada frame saat ini.', 'Pindah frame, ubah kamera, ulangi: kamera mengikuti karakter yang berjalan.', 'Layer berparallax memberi kedalaman saat kamera bergerak.'] },

  // ---------- panel ----------
  'panel:layers': { t: 'Panel Layer', f: 'Daftar semua objek di scene: urutan depan-belakang, tampil/sembunyi, kunci, grup, dan hirarki.', s: ['Klik layer untuk memilih; seret untuk mengubah urutan atau memasukkannya ke grup/armature.', 'Ikon mata menyembunyikan, ikon gembok mengunci.', 'Layer di atas daftar tampil di depan.', 'Beri nama jelas agar mudah dicari saat animasi sudah ramai.'] },
  'panel:assets': { t: 'Panel Aset', f: 'Gudang gambar, audio, dan karakter yang sudah diimpor atau disimpan ke perpustakaan.', s: ['Klik aset untuk memakainya lagi di scene.', 'Simpan karakter ke perpustakaan agar bisa dipakai di proyek lain.'] },
  'panel:props': { t: 'Panel Properti', f: 'Mengatur detail layer terpilih: transform (posisi, skala, rotasi), opasitas, blend, warna, teks, parallax, mask.', s: ['Pilih layer, lalu ubah nilainya.', 'Ikon kunci/diamond di samping nilai merekam keyframe untuk properti itu.', 'Hirarki & Parallax: tempelkan layer ke induk, atur kedalaman latar.', 'Mask/Clipping/Matte: potong layer dengan bentuk lain.'] },
  'panel:fx': { t: 'Panel Efek', f: 'Menambahkan efek visual ke layer: blur, glow, bayangan, warna, grain, dan lainnya.', s: ['Pilih layer, tambahkan efek.', 'Atur parameter; parameter bisa dikeyframe (mis. glow berkedip).', 'Matikan sementara dengan tombol aktif di efek.'] },
  'panel:rig': { t: 'Panel Rig', f: 'Pusat pengaturan rig: daftar tulang, preset, IK/FK, kontroler, pin, mesh, dan cara mengikat layer ke tulang.', s: ['Preset rig → Humanoid membuat kerangka manusia lengkap.', 'Ikat layer ke bone: pilih layer lalu tulang yang akan menggerakkannya.', 'IK / FK: atur arah tekuk dan campuran IK (bisa dikeyframe).', 'Properti bone: atur batas putaran (min/max) agar siku tidak menekuk terbalik.', 'Skinning & bobot: untuk mesh lentur.'] },
  'panel:mesh': { t: 'Panel Mesh', f: 'Mengatur mesh layer terpilih: kepadatan titik, pin deformasi, dan bobot.', s: ['Buat mesh dari layer gambar.', 'Tambah pin atau cat bobot.', 'Putar tulang untuk menguji deformasi.'] },
  'panel:parts': { t: 'Panel Bagian', f: 'Memisahkan satu gambar karakter menjadi bagian-bagian (kepala, badan, lengan, kaki) otomatis maupun manual, dan menggabungkannya kembali.', s: ['Jalankan Deteksi bagian otomatis atau pakai alat Slice.', 'Periksa nama dan bentuk tiap bagian.', 'Lanjut ke Rig untuk mengikat bagian ke tulang.'] },
  'panel:actions': { t: 'Panel Aksi', f: 'Mengelola aksi (klip animasi): satu proyek bisa punya banyak aksi seperti Diam, Jalan, Lari, dan menggabungkannya lewat Motion blending.', s: ['Buat aksi baru untuk tiap gerakan (Jalan, Lari, Bicara).', 'Aktifkan Loop untuk gerakan berulang; pastikan keyframe terakhir sama dengan keyframe awal agar mulus.', 'Motion blending: campur aksi lain di atas aksi aktif dengan bobot (mis. jalan + gerakan tangan).', 'Asisten animasi membantu menambah antisipasi, follow-through, dan overlap.'], k: 'Contoh: aksi "Jalan" 60 frame berloop, lalu geser posisi karakter di aksi utama agar terlihat berjalan jauh.' },
  'panel:scene': { t: 'Panel Scene', f: 'Mengatur proyek dan scene: nama, durasi, latar belakang, kamera, transisi, serta klip audio.', s: ['Tambah scene baru untuk adegan lain; urutannya menentukan alur video.', 'Latar belakang: warna solid, gradient, atau transparan.', 'Kamera: aktifkan, atur zoom, getaran (shake), atau ikuti layer.', 'Transisi ke scene berikutnya: fade, geser, wipe, zoom, blur.'] },
  'panel:audio': { t: 'Panel Audio', f: 'Mengatur klip suara: volume, fade, mute, solo, dan waktu mulai.', s: ['Impor audio, lalu pilih klipnya.', 'Atur volume dan fade in/out.', 'Putar bersama animasi untuk menyinkronkan.'] },
  'panel:timeline': { t: 'Timeline', f: 'Garis waktu animasi: playhead, keyframe tiap properti, rentang putar, dan marker.', s: ['Klik angka frame untuk memindah playhead; Spasi memutar.', 'Titik (diamond) adalah keyframe; seret untuk memindah, Alt+I menghapus di frame saat ini.', 'Pilih beberapa keyframe untuk menyalin/menempel gerakan.', 'Atur rentang kerja agar pemutaran hanya bagian yang sedang digarap.'], k: 'Tekan , dan . untuk lompat antar keyframe.' },
  'panel:graph': { t: 'Graph Editor', f: 'Menampilkan perubahan nilai sebagai kurva sehingga Anda bisa menghaluskan gerak (ease in/out, overshoot).', s: ['Pilih properti yang ingin dilihat.', 'Seret titik dan pegangan Bezier untuk mengubah percepatan.', 'Kurva landai di ujung = gerak melambat/mulai pelan (ease); kurva curam = cepat.', 'Mode kecepatan membantu memeriksa gerak yang patah.'], k: 'Gerak terasa kaku biasanya karena kurva linear. Coba ease in/out pada keyframe besar.' },
  'panel:ar_main': { t: 'Auto Rig — Utama', f: 'Titik awal Auto Rig: impor karakter dan jalankan pembuatan rig otomatis. Bagian Gaya seni menyesuaikan rig dengan gaya gambar (HD 2D Art, tangan, vektor, lukisan digital).', s: ['Impor gambar/PSD karakter.', 'Di bagian Gaya seni, biarkan Otomatis atau pilih gaya sendiri; tombol Deteksi menunjukkan gaya yang ditebak.', 'Jalankan analisis dan pembuatan rig.', 'Periksa hasil di panel lain, lalu terapkan.'], k: 'Deteksi gaya memakai ukuran sederhana pada gambar (bukan AI); bila tebakannya meleset, pilih gaya secara manual.' },
  'panel:ar_progress': { t: 'Auto Rig — Progres', f: 'Menampilkan proses dan log Auto Rig.', s: ['Pantau tahap yang sedang berjalan.', 'Bila ada galat, baca pesannya lalu coba ulang atau koreksi manual.'] },
  'panel:ar_analysis': { t: 'Auto Rig — Analisis & Layer', f: 'Memeriksa bagian yang terdeteksi dan layer yang dihasilkan.', s: ['Nyalakan/matikan bagian untuk memeriksa.', 'Perbaiki bagian yang salah di panel Koreksi Manual.'] },
  'panel:ar_manual': { t: 'Auto Rig — Koreksi Manual', f: 'Memperbaiki hasil otomatis: memindah tulang, mengganti bagian, menambah titik.', s: ['Pilih bagian atau tulang yang keliru.', 'Seret ke posisi yang benar.', 'Jalankan Tes Rig untuk memeriksa.'] },
  'panel:ar_test': { t: 'Auto Rig — Tes Rig', f: 'Memutar gerakan uji pada rig yang baru dibuat untuk memeriksa lengkungan sendi.', s: ['Pilih gerakan uji (jalan, lambai, dll).', 'Perhatikan sendi yang patah atau bocor, lalu perbaiki bobot/tulang.'] },
  'panel:ar_bones': { t: 'Auto Rig — Bone', f: 'Daftar dan pengaturan tulang hasil Auto Rig.', s: ['Pilih tulang untuk mengubah nama/posisi.', 'Terapkan ke proyek bila sudah baik.'] },
  'panel:ar_mesh': { t: 'Auto Rig — Mesh & Bobot', f: 'Mengatur mesh dan bobot kulit hasil Auto Rig.', s: ['Atur kepadatan mesh.', 'Perbaiki bobot di sendi yang menekuk jelek.'] },
  'panel:ar_ik': { t: 'Auto Rig — IK/FK', f: 'Mengatur IK dan FK untuk rig hasil Auto Rig.', s: ['Aktifkan IK untuk tangan/kaki.', 'Atur arah tekuk agar lutut/siku tidak terbalik.'] },
  'panel:ar_models': { t: 'Auto Rig — Model AI (opsional)', f: 'Mengelola model AI lokal opsional yang membantu pemisahan bagian. Semua fitur lain tidak memakai AI.', s: ['Unduh model hanya bila Anda mau memakainya (sekali, lalu tersimpan di perangkat).', 'Tanpa model, Auto Rig tetap berjalan dengan deteksi geometri.'] },

  // ---------- dialog / menu ----------
  'dlg:export': { t: 'Ekspor media', f: 'Mengubah animasi menjadi berkas video, GIF, gambar, urutan PNG, atau audio untuk dibagikan. Hasilnya mengikuti Pengaturan proyek plus pilihan Mutu dan Mesin render.', s: ['Pilih format (MP4/WebM untuk video, GIF, PNG, JPEG, SVG, urutan gambar).', 'Atur resolusi (sampai 4K bila perangkat kuat), FPS, dan rentang frame.', 'Pilih Mutu render (Sedang, HD, Halus, HDR) dan Mesin; perkiraan memori ikut tampil.', 'Klik Ekspor: bilah progres menghitung 0–100% (plus waktu berlalu dan perkiraan sisa); tekan Batal kapan saja.', 'Berkas diunduh otomatis saat progres mencapai 100%.'], k: 'Format yang tidak didukung peramban Anda otomatis dinonaktifkan. Mutu HD/Halus/HDR lebih lambat karena beberapa lintasan per frame, dan semuanya dihitung di perangkat Anda. Kartu "Perangkat ini" menampilkan CPU, GPU, RAM, dan tebakan chip HP/tablet/laptop/PC Anda (nama chip persis disembunyikan peramban).' },
  'dlg:settings': { t: 'Pengaturan proyek', f: 'Mengatur nama, penulis, ukuran kanvas, FPS, durasi scene, latar belakang, serta Mutu dan Mesin render. Ekspor memakai nilai yang sama.', s: ['Ubah nama/penulis proyek.', 'FPS menentukan kehalusan (24 sinematik, 30 umum, 60 sangat halus, maksimal 120).', 'Durasi dalam frame; frame ÷ FPS = detik.', 'Ubah ukuran kanvas lewat preset resolusi (hingga 4K).', 'Pilih Mutu render dan Mesin; Ekspor mengikuti pilihan ini kecuali Anda ubah di dialog Ekspor.'] },
  'dlg:homeset': { t: 'Pengaturan aplikasi (Beranda)', f: 'Mengatur akun demo (foto profil, nama lengkap, UID, username, nomor HP, verifikasi 2 langkah, keluar), tema tampilan (Midnight, Digital neon, Realistis studio grafit), perilaku layar tegak/lanskap, tampilan panduan, dan data lokal.', s: ['Tiga bagian teratas adalah akun: ganti foto profil, ubah nama lengkap dan username (UID tetap), lalu tautkan nomor HP dan aktifkan verifikasi 2 langkah. Ini MODE DEMO: kode tampil di layar, bukan lewat SMS.', 'Pilih tema di bagian Tema tampilan; berlaku seketika dan diingat di perangkat ini.', 'Bagian Tampilan layar: nyalakan "Minta putar ke lanskap" agar app meminta layar diputar bila Anda memegangnya tegak.', 'Nyalakan "Layar penuh + kunci lanskap otomatis" agar ketukan pertama membuka layar penuh.', 'Tekan Sekarang untuk mencoba layar penuh lanskap saat itu juga.'], k: 'Peramban hanya mengizinkan layar penuh setelah Anda menyentuh layar. iPhone/iPad tidak mengizinkan kunci orientasi; putar perangkat secara manual.' },
  'dlg:importpic': { t: 'Impor gambar', f: 'Memasukkan gambar sendiri ke proyek: unggah dari perangkat, tempel dari clipboard, atau pakai ulang gambar yang sudah ada di proyek.', s: ['Tarik gambar ke kotak, atau ketuk kotak untuk memilih berkas (PNG/JPG/WebP/GIF/BMP/AVIF).', 'Atau tekan Ctrl+V / tombol Tempel untuk gambar di clipboard.', 'Atau ketuk aset proyek yang ingin dipakai lagi.', 'Pilih ukuran di kanvas dan batas ukuran file, lalu klik Impor.'], k: 'Batas ukuran file menjaga memori perangkat; gambar lebih besar dari batas diperkecil otomatis.' },
  'dlg:parts': { t: 'Deteksi bagian otomatis', f: 'Memisahkan gambar karakter menjadi bagian-bagian secara otomatis.', s: ['Pilih layer gambar karakter.', 'Jalankan deteksi dan lihat pratinjau.', 'Terima bagian yang benar, ulangi untuk yang salah.'] },
  'dlg:versions': { t: 'Riwayat versi', f: 'Setiap kali Simpan, satu versi dicatat. Anda bisa kembali ke versi lama.', s: ['Pilih versi dari daftar.', 'Pulihkan; perubahan yang belum disimpan akan hilang.'] },
};

/** judul pendek untuk daftar panduan */
export const titleOf = (k) => TUT[k]?.t || k;
/** urutan tampil di daftar panduan: per grup */
export function guideIndex() {
  return GROUPS.map(([g, label]) => [label, Object.keys(TUT).filter((k) => k.startsWith(g + ':'))]).filter(([, l]) => l.length);
}
