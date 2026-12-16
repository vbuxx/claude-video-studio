# Phase 3 · Galeri dan produksi serial

Jalankan `node studio/server.js`, lalu buka [Gaya](http://127.0.0.1:7800/#/styles). Chrome dengan WebGL2, Node 22+ serta FFmpeg dan ffprobe di PATH diperlukan untuk seluruh alur. Port bisa diubah di konfigurasi Studio.

![Tiga contoh yang bisa dibandingkan secara lokal](gallery.png)

## T23–T25 · Dua cerita, tiga gaya

Tiga demo H.264 lokal memuat teks narasi yang sama, tanpa sulih suara. Demo vertikal 360×640 pada 15 fps menampilkan setiap frame kedua dari timeline 480 frame pada 30 fps. Versi produksi memakai 1080×1920 pada 30 fps. Batas adegan di detik 0, 4, 8 dan 12. Setiap baris di bawah berisi empat frame dari runtime produksi, diambil 1,7 detik setelah tiap adegan dimulai.

### [Illustrated History](../../studio/ui/styles/illustrated-history/preview.mp4)

Dolly perspektif dan kontur tinta membuat ketel terbaca dari dekat. Masinis berupa potongan SVG yang menghadap kamera. Lanskap berlapis tetap terlihat saat amplop menuju kotak pos dan rumah.

![Kereta dalam ilustrasi](train-illustrated-history.jpg)
![Surat dalam ilustrasi](mail-illustrated-history.jpg)

### [Low Poly Diorama](../../studio/ui/styles/low-poly-diorama/preview.mp4)

Orbit memperlihatkan kedalaman rel dan rumah. Figur serta medan dibangun dari geometri berbidang dalam cahaya hangat. Alas ketel diturunkan untuk menjaga nyala api terlihat. Komponen mekanis lebih kecil dibanding tampilan ilustrasi.

![Kereta dalam diorama](train-low-poly-diorama.jpg)
![Surat dalam diorama](mail-low-poly-diorama.jpg)

### [Technical Blueprint](../../studio/ui/styles/technical-blueprint/preview.mp4)

Proyeksi ortografis, grid dan garis tepi memisahkan bagian mesin. Ujung panah mengikuti kepala piston atau amplop saat bergerak. Diagram ini menyederhanakan mekanika. Teks beralas biru tua agar tetap terbaca di atas garis.

![Kereta dalam diagram](train-technical-blueprint.jpg)
![Surat dalam diagram](mail-technical-blueprint.jpg)

Semua paket v1.0.0 menggunakan lisensi MIT proyek. Geometri, gambar karakter dan klip dibuat untuk Drift. Font memakai keluarga sistem. Three.js mengikuti lisensi vendor. Galeri dapat diputar dan dijeda secara lokal. Buka **Detail gaya**, lalu **Pakai gaya** untuk memilih cerita kereta atau pengiriman surat dan judul proyek.

## T26–T28 · Mengelola episode

- **Ganti gaya** membuka dua tampilan pada frame yang sama. Geser slider untuk membandingkan. Ketiga paket memiliki peran semantik yang sama. Tokoh bawaan berubah sesuai gaya, gambar impor tetap berupa potongan 2D. ID, posisi waktu, teks, skala dan audio proyek dipertahankan. Batal membuang draft. Terapkan membuat revisi baru.
- **Aset** menerima PNG dan JPG sampai 10 MB dan 16 megapiksel. Studio memeriksa ekstensi, signature dan hasil decode FFmpeg, lalu menyimpan byte asli dengan SHA-256 di `.studio/characters` per proyek. Cadangkan folder tersembunyi ini bersama proyek. Gambar mengisi peran tokoh pada adegan stasiun dan perjalanan. Konfirmasikan lingkup satu adegan atau semua adegan bertokoh.
- Jika gambar hilang, preview memakai figur sementara dan tombol **Aset · hilang** muncul. Render diblokir. Tautkan ulang file identik atau konfirmasikan tokoh pengganti. Saat ganti gaya, persetujuan pengganti harus cocok dengan daftar hash yang hilang. **Urungkan** mengembalikan referensi aset dan versi paket. Bila versi paket hilang, pulihkan folder yang sesuai dari versi Studio semula di `studio/ui/styles/<id>` lalu mulai ulang. Versi lain tidak diterapkan otomatis.
- **Episode baru** memakai versi gaya, palet dan font paket sumber. Kolom judul wajib diisi. Centang karakter yang ingin disalin. File disalin terpisah, tanpa tautan ke file sumber. Episode mulai dari nol adegan, tanpa audio, brief, notes, chat, hasil render atau revisi lama. Tulis brief melalui chat atau pilih contoh manual. Bila ada beberapa karakter, karakter pertama menurut urutan hash dipakai saat membuat storyboard awal. Pilih karakter lain melalui Aset.

## T29 · Batas cakupan dan bukti uji

Kedua brief punya visual spesifik. Proses sortir diwakili konteks stasiun dan teks. Pengiriman surat memakai transportasi kereta. Untuk subjek lain, kontrak agen meminta aksi simbolis berupa tiga simpul bergerak. Kartu diberi label **Simbol abstrak** dan server mewajibkan persetujuan saat aplikasi. Pilihan aksi berasal dari agen sehingga kreator tetap perlu memeriksa kecocokan dengan brief.

Galeri, proyek, aset, perbandingan, duplikasi, contoh manual, catatan dan render berjalan lokal. Chat mencari satu CLI siap dan mengabaikan preferensi lama yang tidak tersedia. CLI kedua opsional. Uji live membatasi PATH satu per satu. Dua permintaan per konfigurasi menghasilkan storyboard dan revisi skala lokomotif dari pin 1,00 → 1,10. Masing-masing menghasilkan sampel 30 frame H.264, 1080×1920, 1 detik.

| CLI yang tersedia | Proyek | Bukti |
| --- | --- | --- |
| Codex 0.172.0 | Kereta · Low Poly | [Log uji](codex-to-codex.json) |
| Claude Code 2.1.332 | Surat · Blueprint | [Log uji](claude-to-claude.json) |

Uji enam kombinasi visual memakai contoh deterministik. Uji live mencakup dua kombinasi di atas. Matriks rilis 12 alur dengan CLI asli dan pilot tetap pekerjaan fase berikutnya.

### Reproduksi dari root repo

Gunakan Playwright Core lokal melalui `PLAYWRIGHT_CORE` atau instalasi yang dapat di-resolve oleh Node. Chrome diperlukan. Uji UI memblokir koneksi halaman di luar origin Studio.

```sh
node --test studio/test/*.test.js
node studio/test/collection.mjs /tmp/drift-review
node studio/test/permissions.mjs
node studio/test/notes.mjs
node studio/test/chat.mjs /tmp/drift-chat
node studio/test/production.mjs /tmp/drift-production
node studio/test/baseline.mjs /tmp/drift-baseline
```

Untuk memeriksa satu agen, batasi PATH pada CLI itu beserta Node, FFmpeg, ffprobe dan utilitas sistem. Set `SOLO=codex` atau `SOLO=claude` saat menjalankan collection.mjs. Uji live berikut memakai kuota. Gunakan hanya baris yang sesuai dengan PATH aktif.

```sh
node studio/test/handoff.mjs /tmp/drift-live /tmp --live --solo --forward-only
node studio/test/handoff.mjs /tmp/drift-live /tmp --live --solo --reverse-only
```

Untuk memperbarui klip dan poster bawaan setelah mengubah runtime, gunakan `node studio/test/clips.mjs` dengan port 18808 bebas.
