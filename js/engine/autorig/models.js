/**
 * KOPE STUDIO - autorig/models.js : daftar model AI lokal yang dapat diunduh (sekali) lalu dipakai offline.
 * JUJUR soal status verifikasi: pada saat kode ini ditulis, lingkungan pengembangan TIDAK punya akses jaringan ke sumber-sumber di bawah, jadi
 *  - URL, ukuran, dan hash SHA-256 di sini BELUM diuji dengan unduhan nyata (verified:false). Aplikasi mencatat hash saat unduhan pertama (TOFU)
 *    dan menampilkannya agar Anda bisa mencocokkan dengan sumber resmi. Anda juga bisa memasukkan URL sendiri atau mengimpor berkas .onnx dari disk.
 *  - Bobot model TIDAK dibundel dalam proyek ini (hanya diunduh langsung dari sumbernya ke peramban Anda; tidak ada server perantara FIHERA).
 */
export const ORT_VERSION = '1.17.3';
export const ORT_CDN = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;

/** kind: 'model' (bobot .onnx) | 'runtime' (berkas ONNX Runtime Web). task: bgremove | segment | inpaint | runtime */
export const MODEL_REGISTRY = [
  {
    id: 'ort-js', kind: 'runtime', task: 'runtime', name: 'ONNX Runtime Web — skrip', sizeMB: 0.6, ramMB: 0, required: true, ext: 'js',
    urls: [ORT_CDN + 'ort.min.js'], sha256: null, verified: false, license: 'MIT', licenseUrl: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE', source: 'https://github.com/microsoft/onnxruntime',
    desc: 'Mesin inferensi (JavaScript). Dibutuhkan semua model AI. Dapat juga diletakkan manual di vendor/ort/.',
  },
  {
    id: 'ort-wasm', kind: 'runtime', task: 'runtime', name: 'ONNX Runtime Web — WASM (non-SIMD)', sizeMB: 9, ramMB: 0, required: true, ext: 'wasm',
    urls: [ORT_CDN + 'ort-wasm.wasm'], sha256: null, verified: false, license: 'MIT', licenseUrl: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE', source: 'https://github.com/microsoft/onnxruntime',
    desc: 'Biner WebAssembly dasar (kompatibel semua perangkat).',
  },
  {
    id: 'ort-wasm-simd', kind: 'runtime', task: 'runtime', name: 'ONNX Runtime Web — WASM SIMD', sizeMB: 9, ramMB: 0, required: false, ext: 'wasm', needs: ['wasm'], needsSimd: true,
    urls: [ORT_CDN + 'ort-wasm-simd.wasm'], sha256: null, verified: false, license: 'MIT', licenseUrl: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE', source: 'https://github.com/microsoft/onnxruntime',
    desc: 'Versi SIMD (lebih cepat). Dipakai otomatis bila peramban mendukung SIMD.',
  },
  {
    id: 'u2netp', kind: 'model', task: 'bgremove', name: 'U²-Net-P — hapus latar otomatis', sizeMB: 4.7, ramMB: 260, required: false, needs: ['wasm'],
    urls: ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'], sha256: null, verified: false,
    license: 'Apache-2.0', licenseUrl: 'https://github.com/xuebinqin/U-2-Net/blob/master/LICENSE', source: 'https://github.com/xuebinqin/U-2-Net',
    io: { input: 'input.1', size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] },
    desc: 'Memisahkan karakter dari latar pada PNG/JPG berlatar. Model kecil; cocok untuk ponsel.',
  },
  {
    id: 'mobilesam-enc', kind: 'model', task: 'segment', name: 'MobileSAM — encoder gambar', sizeMB: 28, ramMB: 900, required: false, needs: ['wasm'], pairs: 'mobilesam-dec',
    urls: ['https://huggingface.co/Acly/MobileSAM/resolve/main/mobile_sam_image_encoder.onnx'], sha256: null, verified: false,
    license: 'Apache-2.0 (proyek MobileSAM); repo ekspor ONNX di Hugging Face menampilkan MIT — periksa di sumber', licenseUrl: 'https://github.com/ChaoningZhang/MobileSAM/blob/master/LICENSE', source: 'https://github.com/ChaoningZhang/MobileSAM',
    desc: 'Segmentasi interaktif (klik titik) untuk koreksi bagian tubuh/rambut/pakaian. Berpasangan dengan decoder-nya. Eksperimental: format I/O ekspor komunitas belum diverifikasi.',
  },
  {
    id: 'mobilesam-dec', kind: 'model', task: 'segment', name: 'MobileSAM — decoder masker', sizeMB: 16.5, ramMB: 200, required: false, needs: ['wasm'], pairs: 'mobilesam-enc',
    urls: ['https://huggingface.co/Acly/MobileSAM/resolve/main/sam_mask_decoder_single.onnx'], sha256: null, verified: false,
    license: 'Apache-2.0 (proyek MobileSAM); repo ekspor ONNX di Hugging Face menampilkan MIT — periksa di sumber', licenseUrl: 'https://github.com/ChaoningZhang/MobileSAM/blob/master/LICENSE', source: 'https://github.com/ChaoningZhang/MobileSAM',
    desc: 'Decoder titik->masker (antarmuka ONNX standar Segment Anything).',
  },
  {
    id: 'migan', kind: 'model', task: 'inpaint', name: 'MI-GAN — inpainting area tersembunyi (opsional)', sizeMB: 30, ramMB: 700, required: false, needs: ['wasm'],
    urls: [], sha256: null, verified: false, custom: true,
    license: 'MIT', licenseUrl: 'https://github.com/Picsart-AI-Research/MI-GAN/blob/main/LICENSE', source: 'https://github.com/Picsart-AI-Research/MI-GAN',
    desc: 'Mengisi bagian yang tertutup dengan AI. URL unduhan tidak disertakan karena belum terverifikasi: masukkan URL ekspor ONNX Anda sendiri atau impor berkas. Tanpa model ini, pengisian memakai algoritma push-pull (tanpa AI) yang selalu tersedia.',
  },
];
export const MODEL_BY_ID = Object.fromEntries(MODEL_REGISTRY.map((m) => [m.id, m]));

/** referensi yang diminta spesifikasi — status integrasi yang jujur */
export const REFERENCE_APPS = [
  { name: 'Live2DIO', status: 'tidak ditemukan', note: 'Tidak ditemukan sumber publik yang dapat diverifikasi (repositori, lisensi, atau rilis) dengan nama ini. Tidak ada kode dari "Live2DIO" yang dipakai atau diklaim terintegrasi.' },
  { name: 'Iki', status: 'konsep saja', note: 'Hanya konsepnya (rigging otomatis dari gambar, pemetaan layer ke bone, bobot otomatis) yang dijadikan acuan desain. Tidak ada kode Iki yang disalin atau dipanggil; seluruh mesin di sini ditulis ulang untuk FIHERA Studio.' },
];
