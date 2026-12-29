# Panduan memasang Auto DM Instagram

Aplikasi ini mengirim DM ke orang yang berkomentar dengan kata kunci tertentu, meminta follow, lalu mengirim link.

Alurnya:

1. Orang berkomentar "link" di Reels.
2. Aplikasi mengirim satu DM: "Balas MAU ya".
3. Orangnya membalas.
4. Aplikasi mengecek apakah ia sudah follow. Kalau belum, ia diminta follow lalu membalas "sudah".
5. Kalau sudah follow, link dikirim.

Link tidak bisa langsung ada di DM pertama kalau syaratnya follow. Instagram baru memberi tahu status follow sesudah orang itu mengirim pesan.

## Baca dulu: biaya dan yang belum pasti

- **Rils Dev gratis 14 hari, sekali per akun.** Sesudah itu layanan berhenti sampai Juragan membeli paket Dev. Paling murah Rp49.000 per bulan (harga di rils.id/paket, dicek 29 Desember 2026).
- **Versi gratis selamanya belum tentu bisa.** Itu butuh tab **Fungsi**, yang baru dibuka Rils untuk sebagian akun. Cara mengeceknya ada di bagian akhir.
- **Belum pernah diuji dengan Instagram asli.** Semua uji memakai Instagram tiruan. Uji dengan akun kedua (langkah 7) adalah pembuktian yang sebenarnya.
- **Kabar instan (webhook) komentar mungkin tidak masuk.** Satu halaman Meta bilang akun sendiri cukup dengan izin biasa. Halaman lain bilang kabar komentar butuh izin tingkat lanjut dan aplikasi berstatus Live. Kalau kabar itu tidak masuk, aplikasi tetap membaca komentar sendiri tiap 2 menit, jadi DM terkirim sedikit terlambat.

## Yang disiapkan

- Akun Instagram, akun Facebook, akun GitHub, dan akun Rils
- Satu akun Instagram kedua untuk uji
- Aplikasi catatan sandi, untuk menyimpan empat rahasia di bawah

Rahasia hanya diisi di tab **Env** Rils. Jangan ditempel di obrolan AI, di GitHub, atau di kode.

| Nama di Env | Isinya | Didapat dari |
|---|---|---|
| `ADMIN_SANDI` | Sandi panel, minimal 12 huruf | Buat sendiri |
| `WEBHOOK_KODE` | Kata acak, misalnya 20 huruf dan angka | Buat sendiri |
| `IG_APP_SECRET` | Instagram app secret | Meta, langkah 4 |
| `IG_TOKEN` | Token akun Instagram | Meta, langkah 4 |

## Langkah 1: Siapkan akun Instagram

1. Buka Instagram, masuk ke **Pengaturan**, lalu **Jenis akun dan alat**.
2. Kalau masih akun pribadi, pilih **Beralih ke akun profesional**, lalu Kreator atau Bisnis.
3. Pastikan akunnya **publik**, bukan privat.
4. Di **Pengaturan**, cari **Pesan**, lalu **Alat yang terhubung**. Nyalakan **Izinkan akses ke pesan**. Nama menunya bisa sedikit berbeda.

## Langkah 2: Taruh kodenya di GitHub

1. Masuk ke github.com, tekan **+** di kanan atas, lalu **New repository**.
2. Isi nama `auto-dm`. Pilih **Public**. Kodenya tidak berisi rahasia, dan repo publik langsung bisa dibaca Rils. Tekan **Create repository**.
3. Tekan **uploading an existing file**.
4. Buka folder `aplikasi/auto-dm` di komputer. Pilih semua isinya, lalu seret ke halaman GitHub.
5. Pastikan `Dockerfile` dan `package.json` ada di tingkat paling atas, bukan di dalam folder lain.
6. Tekan **Commit changes**.

## Langkah 3: Jalankan di Rils Dev

1. Buka rils.id/dev, lalu tekan **Mulai coba gratis 14 hari**.
2. Tekan **Layanan baru**. Isi nama, alamat repo GitHub tadi, dan cabang `main`.
3. Pilih lokasi **Jakarta**. Ini penting: catatan disimpan di folder `/data` yang hanya ada di Jakarta, dan lokasi tidak bisa diganti sesudahnya.
4. Buka tab **Env**. Isi `ADMIN_SANDI` dan `WEBHOOK_KODE`, lalu simpan. Dua yang lain menyusul.
5. Buka tab **Deploy** dan tekan **Deploy sekarang** kalau layanannya belum memakai Env yang baru. Tunggu status **Aktif**.
6. Buka alamatnya dan masuk dengan `ADMIN_SANDI`. Panel akan menulis rahasia apa yang masih kurang. Itu wajar.

Postgres dan Cron tidak perlu dipasang.

## Langkah 4: Buat aplikasi di Meta

Tampilan Meta sering berubah. Kalau nama tombolnya beda, cari yang artinya sama.

1. Buka developers.facebook.com/apps, masuk dengan Facebook, lalu daftar sebagai pengembang kalau diminta.
2. Tekan **Create App**. Isi nama, misalnya `Auto DM saya`, dan email.
3. Kalau ada pilihan kegunaan khusus Instagram (mengelola pesan dan konten), pilih itu. Kalau tidak ada, pilih **Other**, lalu jenis **Business**, lalu tambahkan produk **Instagram** dengan **Set up**.
4. Di menu kiri buka **Instagram**, lalu **API setup with Instagram login**. Jangan pilih Facebook Login atau Unified Login, karena aplikasi ini tidak memakainya.
5. Salin **Instagram app secret** ke catatan sandi. Yang dibutuhkan rahasia Instagram di halaman ini.
6. Di bagian **Generate access tokens**, tekan **Add account**, lalu masuk dengan akun Instagram Juragan. Izinkan semua yang diminta: data dasar, komentar, dan pesan.
7. Tekan **Generate token** di samping akunnya, lalu salin tokennya ke catatan sandi.

## Langkah 5: Isi dua rahasia terakhir

1. Kembali ke tab **Env** di Rils. Isi `IG_APP_SECRET` dan `IG_TOKEN`, lalu simpan dan deploy ulang.
2. Buka panel, tab **Sambungan**, lalu tekan **Uji token**. Harus muncul nama akun Juragan.

Token berlaku 60 hari. Aplikasi memperpanjangnya sendiri tiap minggu.

## Langkah 6: Pasang webhook

1. Di panel, tab **Sambungan**, salin alamat webhook. Bentuknya `https://alamat-aplikasimu/webhook`.
2. Di halaman Meta yang sama, cari **Configure webhooks**.
3. Tempel alamat tadi di **Callback URL**. Isi **Verify token** dengan `WEBHOOK_KODE`. Tekan **Verify and save**.
4. Pastikan `comments` dan `messages` berlangganan.
5. Kembali ke panel, lalu tekan **Aktifkan kabar untuk akun ini**.

Kalau nanti Meta meminta alamat kebijakan privasi, isi `https://alamat-aplikasimu/privasi`. Untuk petunjuk penghapusan data, isi `https://alamat-aplikasimu/privasi#hapus`.

## Langkah 7: Uji dengan akun kedua

Mulai dari satu post, jangan semua post.

1. Di panel tekan **Buat aturan**. Pilih **satu post lama** yang sepi, isi kata kunci unik seperti `ujicoba`, lalu isi linknya.
2. Nyalakan saklar di kanan atas. Komentar dari sebelum saklar dinyalakan tidak akan dikirimi DM.
3. Dari akun kedua yang **belum follow**, komentar `ujicoba` di post itu.
4. Tunggu sampai 3 menit. DM bisa masuk ke folder **Permintaan** karena akun kedua belum follow.
5. Balas DM itu. Harus datang pesan minta follow.
6. Follow akun Juragan, lalu balas `sudah`. Harus datang linknya.
7. Buka tab **Sambungan** dan lihat baris **Kabar komentar**:
   - Ada tanggalnya: kabar instan jalan.
   - "Belum pernah masuk": yang bekerja cek tiap 2 menit. Tetap bisa dipakai.

Mau mengulang uji? Orang yang sama baru dikirimi lagi untuk aturan yang sama sesudah 1 jam. Untuk mengulang lebih cepat, buat aturan uji yang baru dengan kata kunci lain.

Kalau semua lolos, buat aturan sungguhan dan hapus aturan uji.

### Kalau kabar instan tidak masuk dan Juragan mau DM yang seketika

Aplikasi Meta harus berstatus **Live**. Menurut panduan Meta, sebelum itu aplikasinya harus tersambung ke bisnis yang lolos **Verifikasi Bisnis**, dan mungkin perlu **App Review**. Itu butuh dokumen usaha dan waktu tunggu. Coba dulu dengan cek tiap 2 menit; sering kali sudah cukup.

## Yang perlu diketahui saat dipakai

- Satu komentar hanya mendapat satu DM. Ini batas Instagram.
- Kata kunci harus utuh. `link` cocok dengan "Mau LINK dong!", tetapi tidak dengan "linknya". Tambahkan variasinya, misalnya `link, linknya, mau`.
- Aturan untuk satu post didahulukan dari aturan semua post.
- Balasan di bawah komentar orang lain tidak dihitung. Hanya komentar utama.
- Untuk aturan "semua post", cek tiap 2 menit hanya melihat 10 post terbaru. Untuk post lama, buat aturan khusus post itu.
- Paling banyak 700 DM pertama per jam. Sisanya antre dan terkirim di jam berikutnya.
- Sesudah meminta follow, bot diam kalau orangnya mengobrol biasa. Juragan bisa membalas sendiri.
- Saklar **Mati** menghentikan semua DM. Balasan yang masuk selama mati tidak dijawab bot.

## Kalau ada masalah

| Yang terlihat | Yang dilakukan |
|---|---|
| "Token Instagram ditolak atau habis" | Buat token baru (langkah 4 nomor 7), ganti `IG_TOKEN` di Env, deploy ulang. Antrean lanjut sendiri. |
| "Kabar ditolak" bertanggal baru | `IG_APP_SECRET` salah. Salin ulang dari halaman Instagram di Meta. Kalau tetap ditolak, isi juga `META_APP_SECRET` dengan app secret dari **App settings > Basic**. |
| Verify and save gagal | `WEBHOOK_KODE` di Env tidak sama dengan Verify token, atau layanan belum Aktif. |
| "Tidak pasti terkirim" di Catatan | Sambungan putus saat mengirim. Cek kotak masuk Instagram dulu, baru tekan **Coba kirim lagi**. |
| Catatan kosong padahal ada komentar | Cek saklar, kata kunci, post yang dipilih, dan apakah komentarnya ditulis sesudah saklar menyala. |
| Aturan hilang sesudah deploy | Layanan bukan di Jakarta, jadi folder `/data` tidak tersimpan. Buat layanan baru di Jakarta. |

## Mengecek apakah versi gratis bisa

1. Di Rils, terbitkan satu halaman HTML apa saja sebagai aplikasi biasa.
2. Buka aplikasi itu dan cari tab **Fungsi**.
3. Kalau ada, sambungkan Rils ke Claude Code lewat rils.id/sambungkan, lalu minta Claude memindahkan Auto DM ke Fungsi. Aturan mainnya ada di `src/inti.js` dan bisa dipakai lagi. Yang perlu ditulis ulang bagian penyimpanan dan pintu masuknya.

Cara Rils menulis kode Fungsi belum dijelaskan di halaman bantuannya, jadi versi itu belum dibuat.

## Untuk yang mengurus kodenya

- Uji: `npm test` (Node 24, tanpa paket tambahan, tanpa menyentuh Instagram asli)
- Jalankan di komputer: isi Env, lalu `npm start`, buka `http://localhost:3000`
