# Panduan deploy NUTRANTARA

NUTRANTARA dapat dijalankan dengan tiga cara. Pilih sesuai kebutuhan kelas.

| Cara | Multipemain & panel guru | Cocok untuk |
| :-- | :-- | :-- |
| A. Laptop guru di jaringan sekolah | Ya | Satu kelas dalam satu ruangan, tanpa internet |
| B. Server/cloud (Docker) | Ya | Beberapa kelas, akses lewat internet dengan HTTPS |
| C. Hosting statis (GitHub Pages, Netlify, Sites) | Tidak, hanya satu pemain | Latihan mandiri di rumah |

## A. Laptop guru (LAN)

Kebutuhan: Node.js 18+.

```bash
npm install
# PowerShell: $env:NUTRANTARA_ADMIN_PIN="PIN-RAHASIA"; npm start
npm start
```

- Siswa membuka alamat `http://<IP-laptop>:3000/play` yang tampil di jendela server, dari Wi-Fi yang sama.
- Jika siswa tidak bisa tersambung, izinkan Node.js di Windows Firewall (jaringan *Private*).
- Data kelas tersimpan di `data/classroom.json`. Cadangkan atau hapus berkas ini sesuai protokol sekolah.

## B. Server dengan Docker

```bash
docker build -t nutrantara .
docker run -d --name nutrantara -p 3000:3000 \
  -e NUTRANTARA_ADMIN_PIN="ganti-dengan-pin-kuat" \
  -e TRUST_PROXY=1 \
  -v nutrantara-data:/data \
  nutrantara
```

- `NODE_ENV=production` sudah diatur di image. Server **menolak berjalan** tanpa `NUTRANTARA_ADMIN_PIN` (6–64 karakter), dan PIN tidak ditulis ke log.
- Pasang di belakang reverse proxy berkemampuan HTTPS (Caddy, Nginx, atau bawaan platform). WebSocket `/ws` otomatis memakai `wss://` saat halaman dibuka lewat HTTPS. Aktifkan `TRUST_PROXY=1` hanya bila memang berada di belakang proxy.
- Data tersimpan di volume `/data`. Tanpa volume persisten, data hilang setiap kali kontainer diganti.
- Cek kesehatan layanan di `GET /health`.

**Render.com:** berkas `render.yaml` memakai paket **Starter** dengan disk permanen 1 GB di `/data` (sekitar US$7 per bulan ditambah biaya disk). Data kelas tersimpan di disk itu dan tetap ada setelah restart atau deploy, dan Render membuat snapshot disk otomatis setiap 24 jam (disimpan 7 hari). Karena memakai disk, setiap deploy membuat server berhenti beberapa detik, jadi lakukan push ke `main` di luar jam pelajaran. Layanan dengan disk juga tidak bisa di-scale ke beberapa instance. Server ditempatkan di region **Singapura**, yang terdekat dari Indonesia; region tidak bisa diubah setelah layanan dibuat. Untuk demo tanpa biaya, ganti ke `plan: free` dan hapus blok `disk:`; data siswa lalu hilang setiap restart dan server tertidur setelah sekitar 15 menit sepi.

Langkah deploy:
1. Masuk ke [dashboard.render.com](https://dashboard.render.com) dengan akun GitHub. Paket Starter dan disk berbayar, jadi tambahkan metode pembayaran di pengaturan akun terlebih dahulu.
2. Pilih **New → Blueprint**, lalu pilih repo ini. Render membaca `render.yaml`.
3. Saat diminta, isi `NUTRANTARA_ADMIN_PIN` dengan PIN rahasia (6–64 karakter).
4. Tunggu build selesai. Alamat game: `https://<nama-layanan>.onrender.com/play`, panel guru: `/admin`.
5. Buka `https://<nama-layanan>.onrender.com/health`. `"storage": true` berarti data kelas bisa disimpan ke disk.
6. Setiap push ke `main` akan men-deploy ulang secara otomatis. Perubahan `render.yaml` (paket, disk) diterapkan lewat sinkronisasi Blueprint. Bila layanan dulu dibuat manual tanpa Blueprint, atur paket dan disk di menu layanan itu (**Settings → Instance Type** dan **Disks**).

**Railway / Fly.io / VPS:** gunakan Dockerfile yang sama, lalu pasang volume ke `/data`.

### Sebelum dibuka ke internet

- Atur **kode kelas** di panel guru agar hanya siswa kelas itu yang bisa mendaftar akun.
- Wajib HTTPS: kata sandi siswa dikirim saat masuk. Tanpa HTTPS, kata sandi bisa disadap di jaringan.
- Gunakan PIN yang panjang dan unik, dan ganti PIN setiap semester.
- **Akun staf (sejak 2.2):** setelah deploy pertama, buka `/admin`, masuk sekali dengan PIN, lalu buat akun Administrator. Sejak itu panel hanya dibuka dengan akun (Administrator bisa menambah akun Guru dan Pengamat), dan PIN hanya dipakai di "Lupa kata sandi?" untuk memulihkan akun staf. Simpan PIN di tempat aman: tanpa PIN dan tanpa kata sandi Administrator, panel hanya bisa dibuka lagi setelah PIN di env diganti.
- Server menyimpan alias siswa, jawaban, dan obrolan. Pastikan lokasi server dan masa simpan data disetujui sekolah.
- Kunci jawaban masih dikirim ke browser, dan skor divalidasi ulang di server, tetapi siswa yang paham teknis tetap bisa mengakali jumlah percobaan. Untuk penilaian berisiko tinggi, pindahkan pemeriksaan jawaban ke server terlebih dahulu.
- Satu proses server melayani hingga `NUTRANTARA_MAX_PLAYERS` (bawaan 60) alias per kelas. Untuk beberapa kelas sekaligus, jalankan satu instance per kelas.

### Masuk dengan Google (opsional)

Siswa menekan **Masuk dengan Google**, lalu mengetik email dan kata sandi Google di halaman resmi Google. Server tidak pernah melihat kata sandi Google. **Siswa baru langsung masuk**: akunnya dibuat otomatis dengan nama pengguna dari bagian depan email (`budi.santoso@…` menjadi `budi.santoso`, diberi angka bila sudah dipakai). Berikutnya cukup satu klik.

- Jika guru memasang **kode kelas** dan `GOOGLE_ALLOWED_DOMAIN` kosong, siswa baru diminta kode kelas sekali (nama pengguna sudah terisi), karena tanpa itu siapa pun yang punya akun Google bisa masuk. Dengan `GOOGLE_ALLOWED_DOMAIN`, domain sekolahlah yang menyaring, jadi siswa langsung masuk.
- Nama pengguna dari email sering berisi nama asli siswa, padahal desain memakai alias. Ini keputusan pengguna (2.2); sampaikan dalam pemberitahuan privasi. Akun lama bisa ditautkan lewat tombol **Tautkan Google** di lobi. Login nama pengguna dan kata sandi tetap ada.

Login Google hanya berfungsi di alamat **HTTPS publik** (misalnya Render). Server kelas di LAN (`http://192.168.x.x`) tidak diizinkan Google, jadi di sana tetap pakai kata sandi.

1. Buka <https://console.cloud.google.com/>, lalu buat proyek, misalnya `nutrantara`.
2. Buka **APIs & Services → OAuth consent screen**:
   - *User type*: **Internal** jika sekolah memakai Google Workspace (hanya akun sekolah, tanpa batas 100 pengguna). Selain itu pilih **External**.
   - Isi nama aplikasi, email dukungan, dan domain. *Scopes*: cukup `openid` dan `email` (tidak perlu verifikasi Google).
   - Untuk External: selama status *Testing*, hanya *Test users* yang didaftarkan (maks. 100) yang bisa masuk. Tekan **Publish app** agar semua siswa bisa masuk.
3. Buka **Credentials → Create credentials → OAuth client ID**:
   - *Application type*: **Web application**.
   - *Authorized redirect URIs*: `https://ALAMAT-ANDA/api/auth/google/callback` (persis sama, tanpa garis miring di akhir).
4. Salin *Client ID* dan *Client secret* ke variabel lingkungan server (Render → *Environment*), lalu deploy ulang:

| Variabel | Isi |
| :-- | :-- |
| `GOOGLE_CLIENT_ID` | Client ID dari langkah 4 |
| `GOOGLE_CLIENT_SECRET` | Client secret (rahasia, jangan masuk git) |
| `PUBLIC_URL` | Alamat publik, misalnya `https://nutrantara.onrender.com`. Di Render tidak perlu diisi (otomatis dari `RENDER_EXTERNAL_URL`), kecuali memakai domain sendiri |
| `GOOGLE_ALLOWED_DOMAIN` | Opsional. Misalnya `sekolah.sch.id`: hanya akun @sekolah.sch.id yang diterima |

Tombol Google muncul otomatis bila ketiga variabel pertama terisi. Data yang disimpan hanya ID akun Google dan email (tampil di panel guru dan ekspor JSON). Nama dan foto Google tidak diminta. Cantumkan hal ini dalam pemberitahuan privasi untuk sekolah atau orang tua.

### Analitik PostHog (opsional)

Untuk melihat statistik pemakaian (berapa siswa masuk, pos mana yang paling sering disegel, hasil event bos dan duel) di [PostHog](https://posthog.com):

1. Buat akun di **eu.posthog.com** (wilayah EU), lalu buat proyek. Paket gratis cukup: ±1 juta peristiwa per bulan.
2. Salin *Project API key* (diawali `phc_`) ke variabel `POSTHOG_KEY`, lalu deploy ulang. `POSTHOG_HOST` bawaannya `https://eu.i.posthog.com`; ubah hanya untuk wilayah US atau PostHog yang di-host sendiri.
3. Tombol **📈 Matikan/Nyalakan analitik PostHog** di panel guru (Kendali sesi) menghentikan atau melanjutkan pengiriman kapan saja.

Yang dikirim: peristiwa `masuk`, `pos_disegel`, `ekspedisi_tamat`, `bos_selesai`, dan `duel_selesai`, berisi angka permainan (nomor pos, skor, jumlah segel, level, menang/kalah). Identitas siswa diganti ID acak (HMAC dari id pemain dengan rahasia yang disimpan di `data/classroom.json`), GeoIP dimatikan, dan **alias, obrolan, pesan pribadi, jawaban tertulis, serta email Google tidak pernah dikirim**. Pengiriman dilakukan oleh server, bukan browser siswa, jadi CSP tetap ketat. Bila server tidak terhubung ke internet, peristiwa dibuang tanpa mengganggu permainan. Mode tamu/offline tidak mengirim apa pun. Karena siswa umumnya di bawah umur, cantumkan analitik ini dalam pemberitahuan privasi untuk sekolah atau orang tua (UU PDP No. 27/2022).

## C. Hosting statis (satu pemain)

Unggah semua berkas kecuali `server.js`, `node_modules/`, `data/`, dan `test/`. Bisa juga dengan mengaktifkan GitHub Pages dari branch `main`. Landing page ada di `index.html`, game di `play.html`. Tanpa server kelas, game otomatis berjalan dalam mode satu pemain, dan progres hanya tersimpan di browser.

## D. VPS sendiri (Hostinger)

Cocok bila ingin biaya tetap per bulan dan server dekat dengan siswa. Repo sudah berisi `docker-compose.yml` (server game + Caddy untuk HTTPS otomatis), `Caddyfile`, dan `.env.example`.

**Yang dibeli**

- **VPS** (bukan "Web Hosting"/"Cloud Hosting" biasa, karena keduanya tidak bisa menjalankan server Node dengan WebSocket). Paket terkecil (KVM 1) sudah cukup untuk satu kelas ±60 siswa.
  - *Lokasi server*: pilih yang paling dekat dengan Indonesia yang tersedia di Hostinger saat membeli.
  - *Sistem operasi*: **Ubuntu 24.04 with Docker** bila ada di pilihan template; bila tidak, Ubuntu 24.04 biasa.
- **Domain** (bisa dibeli di Hostinger juga, atau memakai subdomain sekolah). HTTPS dan login Google butuh domain, bukan alamat IP.

**Langkah pemasangan**

1. **DNS**: di pengelola domain, buat record **A** untuk nama yang dipakai (mis. `nutrantara`) yang mengarah ke **IP VPS** (terlihat di hPanel → VPS). Tunggu beberapa menit sampai aktif.
2. **Firewall** (hPanel → VPS → Firewall, bila diaktifkan): izinkan port **22** (SSH), **80**, dan **443**.
3. **Masuk ke VPS** dari komputer: `ssh root@IP-VPS` (kata sandi root diatur di hPanel). Bisa juga memakai *Browser terminal* di hPanel.
4. **Pasang Docker** (lewati bila memilih template Docker):
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
5. **Ambil kode game**:
   ```bash
   git clone https://github.com/<akun>/<repo>.git nutrantara && cd nutrantara
   ```
   Repo privat: buat *Personal access token* (read-only) di GitHub dan pakai sebagai kata sandi saat diminta, atau unggah folder proyek dengan `scp`.
6. **Isi pengaturan**:
   ```bash
   cp .env.example .env && nano .env
   ```
   Isi `DOMAIN`, `PUBLIC_URL`, `NUTRANTARA_ADMIN_PIN`, dan (bila dipakai) variabel Google. Simpan dengan Ctrl+O, Enter, Ctrl+X.
7. **Jalankan**:
   ```bash
   docker compose up -d --build
   ```
   Buka `https://DOMAIN/health`: `"ok": true` dan `"storage": true` berarti siap. Siswa membuka `https://DOMAIN/play`, guru `https://DOMAIN/admin`.
8. **Login Google**: di Google Cloud Console, isi *Authorized redirect URI* dengan `https://DOMAIN/api/auth/google/callback`.

**Perawatan**

- **Update versi game**: `cd nutrantara && git pull && docker compose up -d --build` (server berhenti beberapa detik; lakukan di luar jam pelajaran).
- **Log**: `docker compose logs -f nutrantara`.
- **Cadangan**: server menyimpan cadangan otomatis tiap 30 menit di volume data (`/data/backup`). Salin ke luar VPS secara berkala, misalnya:
  ```bash
  docker compose cp nutrantara:/data ./cadangan-$(date +%F)
  ```
  Aktifkan juga fitur *snapshot/backup* VPS di hPanel bila tersedia.
- **Pindah dari Render**: unduh `classroom.json` dari disk Render (Render Shell: `/data/classroom.json`), lalu di VPS:
  ```bash
  docker compose stop nutrantara        # server dihentikan dulu, kalau tidak ia menimpa berkas saat berhenti
docker compose cp classroom.json nutrantara:/data/classroom.json
docker compose start nutrantara
  ```
- Keamanan dasar: pakai kata sandi root yang kuat atau kunci SSH, dan jalankan `apt update && apt upgrade` sebulan sekali.

## Daftar periksa rilis

- [ ] `npm test` lulus (CI GitHub juga menjalankannya)
- [ ] Coba di laptop sekolah: 3D Tinggi, 3D Ringan, dan 2D
- [ ] Coba dengan 2 siswa + 1 guru: bergabung, gerak, obrolan, jeda, buka/tutup pos, ekspor
- [ ] PIN admin diatur lewat variabel lingkungan
- [ ] Cadangan `data/` dijadwalkan
