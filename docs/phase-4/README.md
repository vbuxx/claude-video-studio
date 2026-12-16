# Phase 4 · Review dan ekspor

Jalankan `node studio/server.js`, buka [Studio](http://127.0.0.1:7800/) dan pilih proyek Drift. Untuk chat, cukup satu CLI siap. Impor audio, pemeriksaan, render, retry dan ringkasan lokal dapat berjalan tanpa penyedia AI.

![Pemeriksaan sebelum ekspor MP4](preflight.png)

## T30 · Voice-over

Buka **Audio** dan pilih satu WAV atau MP3 hingga 25 MB. Studio memeriksa durasi hasil decode. Konfirmasi diperlukan sebelum memotong salinan yang terlalu panjang. Untuk sumber pendek, Studio mengisi sisa waktu dengan keheningan. File sumber tetap utuh. Hasil impor berupa WAV stereo PCM 48 kHz di `.studio/voice`. Revisi menyimpan hash dan jumlah sampel. **Lepas audio** dan **Urungkan** juga membuat revisi. Gunakan impor untuk mengganti audio lama yang terdeteksi otomatis.

Waveform memakai 100 nilai per detik. Audio menjadi acuan waktu selama pemutaran. Seek, kecepatan, loop dan rentang mengikuti player yang sama. Episode hasil duplikasi mulai tanpa voice-over.

## T31–T32 · Periksa dan render

1. Simpan draf caption lalu klik **Render**. Periksa ID revisi, rentang, suara dan peringatan per adegan. Klik ID adegan untuk memperbaikinya. Pilih **Mulai render** untuk mengantrekan.
2. Teks penting memakai area aman 8% kiri/kanan, 10% atas dan 18% bawah. Caption menyesuaikan ukuran dari 66 hingga 42 piksel, maksimal dua baris. Studio memeriksa lebar dengan perkiraan di server dan pengukuran font di canvas preview serta worker. Pemeriksaan kontras memakai warna teks dan garis luarnya. Judul lebar, simbol dan audio pendek diberi peringatan. Caption yang tidak muat, durasi adegan di bawah satu detik, audio rusak atau aset hilang memblokir ekspor.
3. Snapshot Drift di `.studio/exports` memuat data revisi, manifest, byte karakter dan salinan audio. Pekerjaan yang sudah diantrekan tidak mengikuti perubahan proyek berikutnya. Simpan folder tersembunyi ini saat memindahkan proyek. Snapshot disimpan untuk retry dan menggunakan ruang disk tambahan. Runtime Three.js tetap berasal dari instalasi Studio yang aktif.
4. Buka **Renders** untuk progres, pembatalan, **Coba lagi** atau folder keluaran. Percobaan ulang memakai snapshot yang sama. Pekerjaan Drift yang terputus saat restart ditandai gagal dan bisa diulang. File sementara dipublikasikan sebagai MP4 setelah ffprobe memeriksa H.264, dimensi, fps, jumlah frame, durasi dan AAC bila ada. Uji ENOSPC menyimulasikan kegagalan saat rename akhir. Tidak ada berkas parsial dalam folder hasil uji.

## T33 · Bukti media

Chrome 159.0.8154.107, FFmpeg 9.1. Setiap video memakai 480 frame, 1080×1920, 30 fps dan durasi 16 detik. Sumber audio sintetis sepanjang 14 detik berisi marker pada detik 1, 5, 9, 13. Setelah masuk antrean, pengujian mengganti caption dan melepas audio dari proyek. File hasil tetap memakai revisi yang dipilih.

| Paket dan laporan | Sumber | SSIM minimum | Selisih maksimum dalam frame | Waktu render |
| --- | --- | ---: | ---: | ---: |
| [Illustrated History](illustrated-history.json) | WAV | 1,000 | 0,001875 | 102,242 dtk |
| [Low Poly Diorama](low-poly-diorama.json) | MP3 | 1,000 | 0,001875 | 55,938 dtk |
| [Technical Blueprint](technical-blueprint.json) | WAV | 1,000 | 0,001875 | 62,962 dtk |

Frame 0, 42, 119, 120, 239, 240, 301, 359, 360 dan 479 dibandingkan pada resolusi asli antara preview yang di-seek acak dan PNG yang masuk encoder. SSIM ini mengukur kesesuaian sebelum kompresi. File akhir diperiksa dengan ffprobe dan decode marker AAC. Pin kereta mengenai train-01, pin langit tidak menebak objek. Uji awal Blueprint menemukan font monospace berbeda pada profil Chrome. Setelah menetapkan urutan font eksplisit, seluruh frame lulus. Waktu di atas berasal dari satu render per gaya dan dapat berubah sesuai beban mesin.

## T34 · Navigasi dan satu agen

**Tab** memindahkan fokus, **Space** memutar atau menjeda, **←/→** melangkah satu frame, **Shift + ←/→** melangkah satu detik, **N** membuka catatan, **Enter** menyimpan, **I/O** memilih rentang dan **Esc** membersihkannya. Status draf, adegan aktif, revisi lama dan konflik muncul dalam teks. Draf lokal tetap tersedia saat penyimpanan ditolak karena konflik.

Uji browser dijalankan terpisah dengan satu CLI di PATH. Bukti tampilan [1280×720](1280.png), [1440×900](1440.png) dan [960×720](960.png). Kedua konfigurasi lulus penolakan dan persetujuan trim, seek, input catatan via keyboard, penanganan konflik, blokir ekspor, pembatalan aktif dan antre, retry, ekspor metrik serta pemulihan riwayat. Regresi proyek lama mencakup 240 frame dan overlay 10 frame dengan SSIM pasca-encoding minimum 0,9982.

Dalam tes CLI asli, [Codex saja](codex-to-codex.json) dan [Claude Code saja](claude-to-claude.json) masing-masing menghasilkan storyboard, menerima audio uji, mengubah skala lokomotif melalui pin dan mengurungkan revisi. Tes kemudian mengekspor satu detik dari revisi bersuara sebelum undo melalui API. Output keduanya 30 frame H.264 dan AAC. Matriks 12 alur, tes performa 30 detik dan pilot termasuk fase 5.

## T35 · Metrik lokal

**Settings → Metrik lokal → Lihat ringkasan → Ekspor ringkasan JSON**. Log acara lokal di `.studio/metrics/events.jsonl` memakai ID acak, waktu, durasi, status, penyedia dan versi gaya. Ekspor hanya memuat agregat dari proyek Drift di folder aktif. Tidak ada prompt, isi proyek, screenshot, token, nama berkas atau teks error. Riwayat chat dan snapshot produksi tersimpan terpisah. Durasi run dihitung sampai usulan siap atau run gagal/dibatalkan. Hitungan apply dan reject terpisah dari durasi model. Waktu preview dihitung sejak editor mulai membuka proyek.

## Reproduksi

Jalankan dari root repo. Pengujian browser memerlukan Chrome dan Playwright Core yang dapat di-resolve oleh Node atau variabel PLAYWRIGHT_CORE. Gunakan folder bukti khusus berisi data uji saja.

```sh
node --test studio/test/*.test.js
node studio/test/media.mjs /tmp/drift-media
node studio/test/permissions.mjs
node studio/test/notes.mjs
node studio/test/chat.mjs /tmp/drift-chat
node studio/test/production.mjs /tmp/drift-production
node studio/test/baseline.mjs /tmp/drift-baseline
node studio/test/collection.mjs /tmp/drift-gallery
```

Untuk pengujian satu agen, gunakan PATH yang hanya berisi CLI terkait bersama Node, FFmpeg, ffprobe dan utilitas sistem. Pilih baris yang sesuai. Dua perintah dengan --live memakai kuota.

```sh
SOLO=codex node studio/test/export.mjs /tmp/drift-codex
SOLO=claude node studio/test/export.mjs /tmp/drift-claude
node studio/test/handoff.mjs /tmp/drift-live /tmp --live --solo --forward-only --voice
node studio/test/handoff.mjs /tmp/drift-live /tmp --live --solo --reverse-only --voice
```
