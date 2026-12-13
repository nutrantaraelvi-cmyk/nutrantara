# NUTRANTARA di VPS sendiri

Panduan memindahkan server kelas NUTRANTARA dari Render ke VPS (mis. Hostinger KVM 2: 2 vCPU, 8 GB RAM, 100 GB NVMe) dan merawatnya. Perintah cukup disalin. Semua skrip ada di folder [`deploy/`](../deploy/).

| Berkas | Fungsi |
| :-- | :-- |
| `docker-compose.yml` + `Caddyfile` | Server game + Caddy (HTTPS otomatis Let's Encrypt, WebSocket diteruskan) |
| `.env.example` → `.env` | Pengaturan & rahasia (tidak pernah masuk git) |
| `deploy/siapkan-vps.sh` | Sekali saja: update sistem, Docker, user, firewall, fail2ban, SSH, cron |
| `deploy/cadangan.sh` | Cadangan harian ke `/var/backups/nutrantara` (+ opsional ke Google Drive dll.) |
| `deploy/pulihkan.sh` | Memasang `classroom.json`: pindah dari Render atau memulihkan cadangan |
| `deploy/perbarui.sh` | Update game ke versi terbaru dari GitHub, dengan cadangan dan cek kesehatan |
| `deploy/cek-sehat.sh` | Tiap 5 menit: restart otomatis bila server macet, peringatan disk/penyimpanan |
| `.github/workflows/deploy-vps.yml` | Tombol "Deploy VPS" di GitHub Actions (opsional) |

## 1. Yang disiapkan

- **VPS** dengan Ubuntu 24.04 (template "Ubuntu 24.04 with Docker" juga boleh). Lokasi server sedekat mungkin dengan Indonesia.
- **Domain** atau subdomain, mis. `nutrantara.sekolah.sch.id`. HTTPS dan login Google butuh domain, bukan IP.
- **Pengelola kata sandi** untuk PIN admin, kata sandi root, dan secret Google.

## 2. DNS

Di pengelola domain, buat record **A**: nama `nutrantara` (atau `@`) → **IP VPS**. Tunggu sampai `ping nutrantara.sekolah.sch.id` menunjukkan IP VPS. Caddy baru bisa membuat sertifikat HTTPS setelah ini aktif.

Bila panel VPS punya firewall sendiri (mis. hPanel → Firewall), izinkan port 22, 80, 443 (TCP) dan 443 (UDP).

## 3. Kunci SSH (di laptop, sekali)

Login dengan kunci jauh lebih aman daripada kata sandi. Di PowerShell laptop:

```powershell
ssh-keygen -t ed25519 -C "nutrantara-vps"          # Enter saja untuk lokasi bawaan, isi passphrase
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh root@IP-VPS "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

Atau tempel isi `id_ed25519.pub` di menu *SSH keys* panel VPS.

## 4. Pasang (sekali)

```bash
ssh root@IP-VPS
git clone https://github.com/<akun>/<repo>.git /opt/nutrantara
cd /opt/nutrantara
bash deploy/siapkan-vps.sh
```

Repo privat: buat *fine-grained token* GitHub dengan izin baca isi repo saja, dan pakai sebagai kata sandi saat `git clone`. Lebih rapi lagi, pakai *deploy key* (Settings → Deploy keys) dari kunci SSH di VPS.

Skrip mencetak **PIN admin acak**. Catat di pengelola kata sandi. Setelah ini masuk sebagai user `nutrantara`, bukan root: `ssh nutrantara@IP-VPS`. Bila skrip memperingatkan bahwa kunci SSH belum ada, login kata sandi masih aktif. Pasang kunci (langkah 3), lalu jalankan skrip lagi.

Isi pengaturan:

```bash
cd /opt/nutrantara && nano .env
```

Wajib: `DOMAIN` dan `PUBLIC_URL` (`https://` + domain). Opsional: Google, PostHog, `NUTRANTARA_MAX_PLAYERS`, dan `CADANGAN_*` (lihat bagian 7). Simpan dengan Ctrl+O, Enter, Ctrl+X.

Jalankan:

```bash
docker compose up -d --build
docker compose logs -f        # Ctrl+C untuk keluar; tunggu Caddy selesai membuat sertifikat
```

Buka `https://DOMAIN/health`. Hasilnya harus `"ok":true` dan `"storage":true`. Lalu buka `https://DOMAIN/admin`, masuk dengan PIN, dan **langsung buat akun Administrator** (setelah itu PIN hanya untuk pemulihan).

## 5. Pindah data dari Render

Lakukan saat **tidak ada kelas yang bermain**. Akun, progres, regu, obrolan, lemari Butik, dan akun staf semua ikut, karena semuanya ada di satu berkas.

1. **Bekukan Render**: di panel guru Render, jeda permainan dan minta siswa keluar.
2. **Unduh berkasnya**. Render: tambahkan kunci SSH di *Account Settings → SSH Public Keys*, lalu salin alamat SSH dari layanan (*Connect → SSH*). Di laptop:
   ```powershell
   scp <alamat-ssh-render>:/data/classroom.json .\classroom.json
   ```
   Cek ukurannya tidak 0 KB.
3. **Kirim ke VPS** lalu pasang:
   ```powershell
   scp .\classroom.json nutrantara@IP-VPS:/opt/nutrantara/
   ```
   ```bash
   cd /opt/nutrantara && bash deploy/pulihkan.sh classroom.json && rm classroom.json
   ```
   Skrip memeriksa berkas, menampilkan jumlah akun, meminta konfirmasi `YA`, menghentikan server, memasang data, lalu menyalakannya lagi. Data yang sedang dipakai dicadangkan dulu.
4. **Login Google** (bila dipakai): di Google Cloud Console → Credentials → OAuth client, **tambahkan** redirect URI `https://DOMAIN/api/auth/google/callback`. Biarkan yang lama sampai Render dimatikan. `https://DOMAIN/health` menampilkan `redirectUri` yang harus persis sama.
5. **Uji**: masuk dengan satu akun siswa lama dan akun staf, cek progres dan Rekap di panel guru.
6. **Umumkan alamat baru** ke siswa: `https://DOMAIN/play`.
7. **Render**: *suspend* layanan (jangan langsung dihapus). Hapus setelah seminggu VPS berjalan lancar, agar tidak ada biaya ganda.

## 6. Perawatan rutin

| Keperluan | Perintah (di `/opt/nutrantara`) |
| :-- | :-- |
| Update game ke versi terbaru | `bash deploy/perbarui.sh` (di luar jam pelajaran; jeda ±5 detik) |
| Lihat log | `docker compose logs --tail=200 -f nutrantara` |
| Cek kesehatan | `docker compose exec nutrantara wget -qO- http://127.0.0.1:3000/health` |
| Restart | `docker compose restart nutrantara` |
| Cadangan sekarang | `sudo bash deploy/cadangan.sh` |
| Pulihkan cadangan | `sudo bash deploy/pulihkan.sh /var/backups/nutrantara/classroom-…json.gz` |
| Kembali ke versi lama | `git log --oneline` → `git checkout <commit> && docker compose up -d --build` |
| Log cadangan & cek sehat | `tail /var/log/nutrantara-cadangan.log /var/log/nutrantara-sehat.log` |

Otomatis tanpa perlu diurus: update keamanan Ubuntu, perpanjangan sertifikat HTTPS, rotasi log, cadangan harian 02.00 WIB, cadangan internal server tiap 30 menit (`/data/backup`, 48 terakhir), dan restart bila server macet.

**Update dari GitHub (opsional).** Tombol *Actions → Deploy VPS → Run workflow* menjalankan `perbarui.sh` dari jarak jauh. Persiapannya:

```bash
# di VPS sebagai nutrantara: kunci khusus deploy
ssh-keygen -t ed25519 -f ~/.ssh/deploy_github -N "" -C github-actions
cat ~/.ssh/deploy_github.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/deploy_github          # → secret VPS_SSH_KEY, lalu hapus: rm ~/.ssh/deploy_github
ssh-keyscan IP-VPS                # (jalankan di laptop) → secret VPS_KNOWN_HOSTS
```

Isi juga secret `VPS_HOST` (IP) dan `VPS_USER` (`nutrantara`) di GitHub → Settings → Secrets and variables → Actions.

## 7. Cadangan ke luar VPS (sangat disarankan)

Backup mingguan dari penyedia VPS dan cadangan harian di `/var/backups` masih berada di VPS yang sama. Bila akun VPS bermasalah, semuanya ikut hilang. Kirim juga salinan ke tempat lain, misalnya Google Drive sekolah, dengan rclone:

```bash
curl https://rclone.org/install.sh | sudo bash
sudo rclone config        # n → nama: gdrive → storage: drive → ikuti petunjuk
```

VPS tidak punya browser. Saat ditanya *Use web browser to automatically authenticate?*, jawab `n`. Di laptop (rclone terpasang), jalankan perintah `rclone authorize "drive" …` yang ditampilkan, lalu tempel hasilnya ke VPS. Setelah itu tambahkan di `.env`:

```
CADANGAN_REMOTE=gdrive:nutrantara-cadangan
```

Uji dengan `sudo bash deploy/cadangan.sh`. Harus muncul "dikirim ke gdrive:…". Drive tujuan berisi data siswa, jadi pakai akun sekolah dan jangan dibagikan.

Aktifkan juga fitur *snapshot/backup* panel VPS. Sekali sebulan, coba pulihkan satu cadangan di laptop (`npm start` dengan berkas itu di `data/`) untuk memastikan cadangan benar-benar bisa dipakai.

## 8. Pantauan dari luar

Daftar di layanan pemantau gratis (mis. UptimeRobot): monitor *Keyword* ke `https://DOMAIN/health` dengan kata kunci `"storage":true`, interval 5 menit, notifikasi ke email guru. Bila server mati atau data tidak bisa disimpan, guru langsung tahu.

## 9. Kapasitas dan rencana tumbuh

- **Batas akun.** `NUTRANTARA_MAX_PLAYERS` (bawaan 60) membatasi **jumlah akun terdaftar**, bukan pemain online. Untuk beberapa kelas, naikkan di `.env` (lalu `docker compose up -d`) atau di panel guru.
- **Yang membatasi** bukan CPU/RAM VPS ini, melainkan desain server saat ini: satu proses, dan semua data dalam satu berkas JSON yang ditulis ulang utuh setiap kali menyimpan. Untuk satu sekolah (ratusan sampai beberapa ribu akun) ini cukup.
- **Tanda harus naik kelas arsitektur**: di `/health`, pantau `saveMs` (lama sekali simpan) dan `dataBytes` (ukuran data). Bila `saveMs` sering di atas ±100 ms atau `dataBytes` mendekati puluhan MB, gerak pemain mulai tersendat saat menyimpan. Saat itulah penyimpanan perlu pindah ke database (mis. PostgreSQL di VPS yang sama). Itu perubahan kode tersendiri dan perlu diputuskan dulu (data siswa, migrasi, biaya).
- **Banyak sekolah**: sambil menunggu database, satu VPS ini bisa menjalankan beberapa instance terpisah (satu per sekolah, masing-masing dengan domain dan volume sendiri).

## 10. Daftar periksa keamanan

- [ ] Login SSH hanya dengan kunci, root tanpa kata sandi (`siapkan-vps.sh` melakukannya bila kunci terpasang)
- [ ] `.env` tidak pernah di-commit; PIN ≥ 10 karakter dan disimpan di pengelola kata sandi
- [ ] Akun Administrator panel guru sudah dibuat; akun guru lain memakai peran Guru/Pengamat
- [ ] Kode kelas atau `GOOGLE_ALLOWED_DOMAIN` diatur agar orang luar tidak bisa mendaftar
- [ ] Cadangan ke luar VPS berjalan dan pernah diuji pulih
- [ ] Lokasi server dan masa simpan data disetujui sekolah (UU PDP No. 27/2022; siswa umumnya di bawah umur)
