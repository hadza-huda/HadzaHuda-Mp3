# Darussalam Music — PWA MP3 Player

Aplikasi pemutar musik berbasis web yang dapat dipasang di Android melalui Chrome dan di-host di GitHub Pages.

## Fitur
- Memilih banyak file audio sekaligus.
- Memilih folder musik (browser Android yang mendukung `webkitdirectory`).
- Menyimpan file audio dan playlist di IndexedDB perangkat.
- Play/pause, next/previous, shuffle, repeat, seek, volume, dan kecepatan.
- Sampul lagu dapat ditambahkan manual per lagu.
- Equalizer 5-band menggunakan Web Audio API.
- Media Session untuk kontrol media layar kunci/headset jika didukung browser.
- Service worker untuk cache aplikasi agar antarmuka dapat dibuka offline setelah kunjungan pertama.

## Deploy ke GitHub Pages
1. Buat repository baru, misalnya `darussalam-music`.
2. Upload semua isi folder proyek ini ke root repository (jangan upload folder induk sebagai satu folder).
3. Buka **Settings → Pages**.
4. Pada **Build and deployment**, pilih **Deploy from a branch**.
5. Pilih branch `main`, folder `/ (root)`, lalu Save.
6. Tunggu proses selesai. Alamat biasanya `https://USERNAME.github.io/darussalam-music/`.
7. Buka alamat tersebut melalui Chrome Android. Menu ⋮ → **Tambahkan ke layar utama** atau **Instal aplikasi**.

## Menggunakan
1. Buka aplikasi dan tekan **Pilih file MP3** atau **Pilih folder musik**.
2. Pilih file/folder melalui pemilih berkas Android.
3. Lagu disimpan di penyimpanan lokal browser melalui IndexedDB. Lagu tetap tersedia pada browser/perangkat yang sama setelah halaman ditutup.
4. Pilih lagu dalam daftar untuk memutarnya.
5. Untuk sampul, pilih lagu yang sedang aktif → **Atur sampul lagu** → pilih gambar.
6. Atur equalizer sesuai selera.

## Batasan PWA yang perlu diketahui
- Website tidak dapat memindai seluruh penyimpanan HP secara diam-diam. Pengguna harus memilih file/folder sendiri, dan dukungan pemilihan folder bergantung browser.
- Pemutaran di latar belakang/layar mati menggunakan elemen audio HTML dan Media Session. Android/Chrome umumnya mendukungnya, tetapi sistem penghemat baterai, browser, headset, atau kebijakan OS dapat menghentikannya. PWA tidak dapat menjamin layanan audio latar belakang setara aplikasi Android native.
- Equalizer Web Audio memerlukan dukungan browser dan konteks audio. Audio harus dimulai melalui interaksi pengguna. Kualitas dan dukungan dapat berbeda antar perangkat.
- Data musik disimpan di penyimpanan situs pada browser. Menghapus data situs/browser dapat menghapus playlist dan file tersimpan. Jangan gunakan mode Incognito.
- Service worker menyimpan aset aplikasi, bukan file lagu pengguna.
- Untuk kompatibilitas paling baik gunakan Chrome Android terbaru melalui HTTPS (GitHub Pages menyediakan HTTPS).

## Struktur
```text
darussalam-music/
├── index.html
├── app.js
├── manifest.json
├── sw.js
├── README.md
└── icons/
    ├── icon-192.png
    └── icon-512.png
```
