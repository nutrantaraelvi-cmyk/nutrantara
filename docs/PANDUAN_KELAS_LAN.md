# Panduan Main NUTRANTARA di Jaringan Kelas (LAN)

Laptop guru menjadi server. Siswa membuka game lewat browser di perangkatnya masing-masing.

**Tidak perlu kabel LAN.** Laptop guru dan semua perangkat siswa cukup tersambung ke **Wi-Fi atau jaringan yang sama**.

---

## A. Persiapan (sekali saja, sebelum hari H)

1. Pastikan **Node.js** sudah terpasang di laptop guru. Cek dengan perintah `node -v` di terminal.
2. Buka terminal di folder `d:\nutrantara`, lalu jalankan:
   ```
   npm install
   ```
3. Uji coba di rumah: jalankan `npm start`, lalu buka alamat siswa dari HP yang tersambung ke Wi-Fi yang sama (lihat bagian B).

---

## B. Langkah di kelas

1. Sambungkan laptop guru ke Wi-Fi kelas atau sekolah. Colokkan juga charger-nya.
2. Buka terminal di folder `d:\nutrantara`, lalu jalankan:
   ```
   npm start
   ```
3. Terminal akan menampilkan alamat-alamat seperti ini:
   ```
   Pemain  : http://localhost:3000/play
             http://192.168.1.25:3000/play   (bagikan ke siswa di jaringan yang sama)
   Admin   : http://localhost:3000/admin
   ```
   Catat juga **PIN admin** yang muncul di terminal.
4. **Untuk siswa:** tulis alamat `http://192.168.x.x:3000/play` (angkanya sesuai yang muncul di terminal) di papan tulis. Siswa membukanya di browser, dengan perangkat yang tersambung ke Wi-Fi yang sama.
5. **Untuk guru:** buka `http://localhost:3000/admin` di laptop guru, lalu masuk dengan PIN atau akun staf.
6. Sebelum siswa mulai, **coba buka alamat siswa dari HP sendiri**. Kalau di HP sendiri bisa, di perangkat siswa juga akan bisa.

### Selama pelajaran
- **Jangan tutup jendela terminal.** Kalau terminal tertutup, server ikut mati.
- Matikan mode sleep atau hibernasi laptop. Buka Settings → System → Power, lalu atur Screen and sleep ke "Never".
- Untuk menghentikan server setelah selesai, tekan `Ctrl + C` di terminal.
- Data nilai tersimpan otomatis di `data/classroom.json`.

---

## C. Kalau siswa tidak bisa masuk

| Masalah | Solusi |
|---|---|
| Muncul jendela **Windows Firewall** saat `npm start` | Centang **Private network**, lalu klik **Allow access**. |
| Jendela firewall sempat terlewat atau tertutup | Buka Panel Kontrol, pilih Windows Defender Firewall, lalu Allow an app. Izinkan **Node.js** untuk Private. |
| Wi-Fi sekolah memblokir koneksi antarperangkat (halaman tidak terbuka padahal firewall sudah diizinkan) | Pakai **hotspot HP guru** atau **router sendiri**. Sambungkan laptop guru dan semua siswa ke situ. Internet tidak wajib. |
| Ada beberapa alamat `192.168…` di terminal | Pilih alamat milik Wi-Fi yang sedang dipakai. Kalau ragu, coba satu per satu dari HP. |
| Kemarin bisa, hari ini tidak | Alamat IP berubah saat pindah jaringan. Lihat alamat terbaru di terminal setiap kali menjalankan `npm start`. |
| Terminal menampilkan pesan port 3000 sedang dipakai | Kemungkinan server lama masih berjalan. Tutup terminal lama, atau jalankan di port lain: `$env:PORT=3001; npm start` (PowerShell). |

**Rencana cadangan:** kalau jaringan benar-benar tidak bisa dipakai, siswa tetap bisa main **sendiri-sendiri (offline)**. Nanti mereka mengunduh **berkas hasil**, lalu guru merekapnya lewat `rekap-offline.html`.

---

## D. Daftar cek singkat

- [ ] Node.js terpasang dan `npm install` sudah dijalankan
- [ ] Laptop guru tersambung ke Wi-Fi yang sama dengan siswa
- [ ] `npm start` jalan, alamat siswa dan PIN sudah dicatat
- [ ] Firewall mengizinkan Node.js (Private)
- [ ] Alamat siswa sudah dicoba dari HP sendiri
- [ ] Panel guru terbuka di `localhost:3000/admin`
- [ ] Laptop dicas dan tidak akan sleep
