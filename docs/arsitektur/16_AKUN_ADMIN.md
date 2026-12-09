# 16. Rancangan Sistem Akun Administrator Panel Guru

*NUTRANTARA 2.2 · 8 Desember 2026 · status: **diterapkan** (`server.js` bagian "Akun staf panel guru", `admin.js`, `admin-staff.js`, uji `Staf:` di `test/smoke.js`)*

Dokumen ini merancang pengganti login panel guru yang sekarang memakai satu PIN (`NUTRANTARA_ADMIN_PIN`). Penggantinya adalah **akun staf bernama** (nama pengguna + kata sandi) dengan peran. Peran tertinggi, **Administrator**, bisa mengendalikan semua hal di panel, termasuk mengelola akun staf lain. Dasar pembacaan: `server.js` (`handleAdminAuth`, `handleAdmin`, `audit`, `hashPassword`, `createSession`), `admin.js`, `admin.html`, dan [11_RBAC.md](11_RBAC.md).

---

## 16.1 Masalah yang diselesaikan

| Sekarang (PIN) | Akibat |
| :-- | :-- |
| Satu PIN dipakai bersama | Log audit hanya mencatat IP, jadi tidak diketahui **siapa** yang menghapus siswa atau mengekspor data |
| PIN tidak bisa diganti dari panel | Mengganti PIN berarti mengubah variabel lingkungan di Render lalu memulai ulang server |
| Semua pemegang PIN punya kuasa penuh | Guru tamu atau pengamat tidak bisa diberi akses baca saja |
| PIN tersimpan di `sessionStorage` | Siapa pun yang memegang tab terbuka punya kuasa penuh sampai tab ditutup |
| Tidak ada konfirmasi untuk aksi merusak | Salah klik pada `reset` atau `delete` langsung terjadi (celah 11.5 nomor 1) |

## 16.2 Peran

| Peran | Untuk siapa | Inti hak |
| :-- | :-- | :-- |
| **Administrator** | Pemilik server atau guru pengelola | **Semua aksi.** Ditambah mengelola akun staf, membaca log audit, mencabut sesi, dan mengatur kode kelas |
| **Guru** | Guru pengajar di kelas | Kendali kelas sehari-hari: jeda, buka/tutup pos, pengumuman, teleport, moderasi, bos, rubrik PjBL, melihat detail dan rekap |
| **Pengamat** | Guru tamu, pengawas, peneliti | Hanya membaca peta langsung, daftar siswa, dan rekap nilai. Tanpa pesan pribadi, tanpa ekspor, tanpa tombol aksi |

Aturan peran:

1. Minimal harus selalu ada **satu Administrator aktif**. Server menolak menurunkan, menonaktifkan, atau menghapus Administrator terakhir.
2. Administrator tidak bisa menghapus akunnya sendiri. Ia harus diminta Administrator lain.
3. Mengubah peran atau menonaktifkan akun langsung **mencabut semua sesi** akun itu, dan soket panelnya ditutup.
4. Akun staf terpisah total dari akun siswa (`db.staff`, bukan `db.players`). Akun staf tidak muncul di daftar pemain, papan peringkat, atau rekap, dan tidak bisa masuk ke `play.html`.

## 16.3 Matriks hak per aksi

✅ boleh · ❌ tidak · 🔐 boleh, tetapi harus **mengonfirmasi ulang kata sandi** (lihat 16.6)

| Kelompok | Aksi WS `admin` | Administrator | Guru | Pengamat |
| :-- | :-- | :-: | :-: | :-: |
| Lihat | snapshot, `admin-refresh`, peta langsung, obrolan publik | ✅ | ✅ | ✅ |
| Lihat | `detail`, `rekap` | ✅ | ✅ | ✅ |
| Lihat | `dms` (pesan pribadi & hadiah) | ✅ | ✅ | ❌ |
| Kelas | `set-paused`, `set-movement`, `set-chat`, `set-music`, `set-rpg`, `set-shop` | ✅ | ✅ | ❌ |
| Kelas | `set-social`, `set-dm`, `set-duel` | ✅ | ✅ | ❌ |
| Kelas | `set-post`, `set-posts`, `announce`, `message` | ✅ | ✅ | ❌ |
| Kelas | `boss-start`, `boss-stop` | ✅ | ✅ | ❌ |
| Kelas | `pjbl-rubric` | ✅ | ✅ | ❌ |
| Moderasi | `teleport`, `mute`, `kick`, `unblock` | ✅ | ✅ | ❌ |
| Moderasi | `delete-chat`, `delete-dm` | ✅ | ✅ | ❌ |
| Moderasi | `clear-chat`, `team-dissolve` | ✅ | 🔐 | ❌ |
| Akun siswa | `reset-password` | 🔐 | 🔐 | ❌ |
| Akun siswa | `reset` (hapus progres), `delete` (hapus siswa) | 🔐 | ❌ | ❌ |
| Data | `export` (cadangan JSON lengkap) | 🔐 | ❌ | ❌ |
| Server | `set-class-code` | ✅ | ❌ | ❌ |
| **Baru** | `staff-list` | ✅ | ❌ | ❌ |
| **Baru** | `staff-create`, `staff-update` (peran, nama, aktif/nonaktif), `staff-delete` | 🔐 | ❌ | ❌ |
| **Baru** | `staff-reset-password`, `staff-revoke` (cabut sesi) | 🔐 | ❌ | ❌ |
| **Baru** | `audit-list` (baca log audit, saring per staf/aksi) | ✅ | ❌ | ❌ |
| **Baru** | `set-max-players` (kuota akun, sekarang hanya env) | ✅ | ❌ | ❌ |
| Diri sendiri | `me-password` (ganti kata sandi sendiri), `me-logout-all` | ✅ | ✅ | ✅ |

Jumlah sesi aktif tiap akun tampil di tabel Staf; "Cabut sesi" mengeluarkan semuanya.

Di kode, matriks ini menjadi **satu tabel** di `server.js`:

```js
// Hak per aksi admin. 'A' = Administrator, 'G' = Guru, 'P' = Pengamat; '!' = wajib konfirmasi ulang kata sandi.
// a = administrator, g = guru, p = pengamat. Huruf BESAR = wajib konfirmasi ulang kata sandi.
const ADMIN_PERMS = {
  'set-paused': 'ag', kick: 'ag', 'clear-chat': 'aG', 'reset-password': 'AG',
  reset: 'A', delete: 'A', export: 'A', 'staff-create': 'A', /* … */
};
```

`adminGate` memeriksanya di awal `handleAdmin`, sebelum `switch`. Aksi yang tidak tercantum ditolak (default menolak). Tombol yang tidak diizinkan disembunyikan di panel, tetapi penegaknya tetap server, sesuai aturan emas di 11.3.

## 16.4 Model data

Kunci baru di `data/classroom.json`:

```js
db.staff = {
  "<id acak 12 heksa>": {
    id, username,            // 3–24 karakter [a-z0-9._-], unik, bukan nama asli lengkap
    usernameKey,             // huruf kecil, untuk pencarian unik
    name,                    // nama tampilan, mis. "Bu Elvi" (opsional, maks 40)
    role,                    // 'administrator' | 'guru' | 'pengamat'
    passHash,                // scrypt$salt$hash, memakai hashPassword() yang sudah ada
    sessions: [{ hash, exp, at, ip, last }], // SHA-256 token, maks 5
    disabled: false,
    mustChange: false,       // true setelah dibuat/di-reset Administrator: wajib ganti saat masuk
    createdAt, createdBy, lastLogin, passChangedAt
  }
};
db.audit[n] = { at, ip, action, target?, by: '<username>', role: '<peran>' }; // 'by' dan 'role' baru
```

- `db.staff` **tidak ikut** `export` kecuali `id, username, name, role, disabled, createdAt, lastLogin` (tanpa hash dan sesi), sama seperti akun siswa sekarang.
- Skema progres siswa dan `SCHEMA_VERSION` tidak berubah.
- Ukuran: ±400 byte per akun staf, jadi tidak berarti dibanding ±11 KB per siswa.

## 16.5 Alur masuk

### Pertama kali (penyiapan)

```
 Server baru / db.staff kosong   (GET /api/status → staffSetup: true)
   └─ /admin menampilkan formulir PIN
        ├─ WS admin-auth { pin } → "mode PIN": kuasa penuh seperti sebelum 2.2, spanduk "Buat akun Administrator"
        └─ admin { action: 'staff-create', username, name, password } → akun pertama SELALU Administrator
             └─ semua soket mode PIN menerima admin-relogin dan kehilangan kuasa; guru masuk dengan akunnya
```

Server yang sudah berjalan tidak perlu diubah: sampai akun pertama dibuat, PIN tetap membuka panel seperti biasa.

### Masuk harian (semuanya lewat WebSocket yang sudah ada, tanpa rute HTTP baru)

```
 admin.html ── admin-auth { username, password } ──▶ server
               batas per IP (5 salah / 30 s) + kunci global (30 salah / 10 menit → 5 menit), sama dengan PIN
            ◀── admin-token { token }   (sessionStorage 'nutrantara-staff-token'; server menyimpan SHA-256-nya)
            ◀── admin-welcome { me, perms, sudo, setupNeeded, chat, dms }
 muat ulang ── admin-auth { token } ──▶ lanjut tanpa mengetik ulang
 keluar     ── admin-logout ──▶ token dicabut
```

- Sesi staf berlaku **12 jam** dan habis setelah **2 jam** tanpa perintah. Maksimal 5 sesi per akun.
- Akun baru dari Administrator memakai kata sandi sementara (tampil sekali). Selama `mustChange`, server hanya menerima `me-password`; panel membuka dialog "Akun saya" yang tidak bisa ditutup.
- Setiap perintah memeriksa ulang sesinya. Sesi yang dicabut, akun yang dinonaktifkan, atau peran yang diubah langsung membuat soket itu menerima `admin-logout`.

### PIN setelah akun ada: kunci pemulihan

`admin-auth { pin }` dibalas `use-account`. PIN hanya berlaku di `admin-auth { pin, recover: '<nama pengguna>', password: '<baru>' }` (tautan "Lupa kata sandi?" di layar masuk). Pemulihan juga mengaktifkan lagi akun itu, mengeluarkan semua sesinya, dan dicatat di audit sebagai `staff-recover` oleh `PIN`. Jadi pemilik server yang memegang env tidak pernah terkunci di luar.

## 16.6 Konfirmasi ulang (aksi 🔐)

Aksi bertanda 🔐 membuka dialog "Ketik ulang kata sandi Anda" (bukan `prompt()`, agar tidak terbaca saat layar diproyeksikan). Panel mengirim `admin { action, …, confirm: '<kata sandi>' }`. Tanpa konfirmasi, server membalas `admin-error { code: 'sudo' }` dan panel meminta kata sandi lalu mengirim ulang. Server memverifikasi dengan `checkPassword` lalu membuka **jendela 5 menit** pada sesi itu (`session.sudoUntil`), sehingga beberapa aksi berturut-turut tidak meminta ulang. Salah konfirmasi dihitung ke batas salah masuk. Mode PIN (belum ada akun) tidak meminta konfirmasi, sama seperti sebelum 2.2.

## 16.7 Antarmuka panel (`admin.html`)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ NUTRANTARA · Panel Guru      ● TERSAMBUNG   Bu Elvi [🛡 Administrator] ⚙ ⏻  │
├──────────────────────────────────────────────────────────────────────────────┤
│ DARING 12/30 · SELESAI 6 POS · RATA-RATA SKOR · STATUS · PERLU DICEK         │
├──────────────────────────────────────────────────────────────────────────────┤
│ [🎛 Kelas] [🧭 Siswa & Regu ⚠2] [📊 Rekap Nilai] [💬 Obrolan & Pesan 5]  [🛡 Administrator] │
├──────────────────────────────────────────────────────────────────────────────┤
│ Kelas          : Kendali sesi · Bos Mitos Gizi · Akses pos · Pengumuman · Peta langsung │
│ Siswa & Regu   : Segel dibatalkan · Tabel penjelajah · Regu proyek                      │
│ Rekap Nilai    : Rekap Jawaban Siswa (Excel/CSV/Cetak/PDF)                              │
│ Obrolan & Pesan: Obrolan kelas · Pesan pribadi & hadiah                                  │
│ Administrator  : Akun staf · Server & data (kode kelas, kuota, cadangan JSON, status /health) · Log audit │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Tab** (`role="tablist"`, panah kiri/kanan, Home/End): bagian diberi `data-tab`, tab lain disembunyikan dengan kelas `tab-off`. Tab terakhir diingat di `sessionStorage` `nutrantara-admin-tab` dan di hash URL (`/admin#rekap`). Lencana: ⚠ jumlah segel batal yang baru (Siswa) dan jumlah obrolan/pesan baru selama tab lain terbuka (Pesan). Tab aktif ditandai warna **dan** garis bawah emas.
- Tab **Administrator** hanya tampil untuk peran Administrator (`data-perm="staff-list"`).
- **Layar masuk:** nama pengguna + kata sandi, serta tautan kecil "Lupa kata sandi Administrator? Gunakan PIN pemulihan". Bila belum ada staf, yang tampil adalah layar penyiapan (16.5).
- **Chip peran** di bilah atas memakai teks **dan** ikon (🛡 Administrator, 📘 Guru, 👁 Pengamat), jadi peran tidak dibedakan dengan warna saja (target aksesibilitas).
- **Akun staf:** tabel akun (nama, peran, status, masuk terakhir, jumlah sesi). Tombolnya Tambah, Ubah peran, Nonaktifkan, Atur ulang kata sandi (menghasilkan kata sandi sementara yang tampil **sekali**), dan Cabut sesi.
- **Log audit:** 1000 entri terakhir, satu kotak saring (pelaku, perintah, atau siswa), dengan unduhan CSV.
- **Menu ⚙ Akun:** ganti kata sandi sendiri dan keluar dari semua perangkat.
- Tombol yang tidak diizinkan tidak ditampilkan (bukan hanya dinonaktifkan), berdasarkan `perms` dari `admin-welcome`.
- Gaya baru ditaruh di `theme.css` dengan komponen yang sudah ada (tombol teal-emas, judul Baloo 2). Satu skrip baru, `admin-staff.js`, masuk daftar `STATIC`; tanpa pustaka luar, jadi CSP tidak berubah.

## 16.8 Keamanan

| Ancaman | Penangkal |
| :-- | :-- |
| Tebak kata sandi | scrypt, rate limit per IP + kunci global (`adminGuard` dipakai ulang), kata sandi ≥ 10 karakter dan bukan sama dengan nama pengguna |
| Token dicuri dari tab | Disimpan sebagai hash SHA-256, umur 12 jam / 2 jam diam, bisa dicabut Administrator |
| Guru menyalahgunakan aksi merusak | Matriks peran + 🔐 + audit `by` |
| Administrator terakhir hilang | Aturan "minimal satu Administrator" + PIN pemulihan |
| Akun staf dipakai masuk game | Tabel terpisah. `/api/login` hanya membaca `db.players` |
| Layar guru diproyeksikan | Kata sandi tidak pernah ditampilkan ulang. Kata sandi sementara tampil sekali di dialog yang bisa ditutup |

## 16.9 Perubahan kode

| Berkas | Perubahan |
| :-- | :-- |
| `server.js` | `db.staff`, `ADMIN_PERMS`/`permOf`, `staffSession`, `adminGate` (sesi + peran + konfirmasi), `handleAdminAuth` (akun, token, PIN penyiapan, PIN pemulihan), `handleStaffAdmin` (`staff-*`, `audit-list`, `set-max-players`, `me-*`), `admin-logout`, `by`/`role` di `audit()`, `staffSetup` di `/api/status`, `maxPlayers` di snapshot, staf (tanpa hash/sesi) di ekspor, `dm` tidak dikirim ke Pengamat |
| `admin.html` | Layar masuk akun + PIN penyiapan + pemulihan, identitas & chip peran di bilah atas, spanduk penyiapan, bagian Akun Staf dan Log Audit, dialog konfirmasi & Akun saya, `data-perm` pada tombol/bagian |
| `admin.js` | Token sesi, `command()` dengan konfirmasi ulang, `applyPerms` (MutationObserver menjaga tabel yang digambar ulang) |
| `admin-staff.js` (baru, di `STATIC`) | Penyiapan Administrator, tabel staf, log audit + CSV, kuota akun siswa, dialog Akun saya |
| `theme.css` | Gaya chip peran, formulir staf, dialog kecil |
| `test/smoke.js` / `test/browser.js` | 33 uji `Staf:`; alur PIN → buat Administrator → masuk dengan akun di peramban |

Tanpa dependensi baru. Tanpa perubahan pada game siswa.

## 16.10 Dampak (sesuai aturan CLAUDE.md untuk perubahan cakupan)

- **Platform:** tetap satu `server.js` + JSON. Tidak ada layanan login luar, jadi tetap bisa berjalan di LAN tanpa internet.
- **Data siswa:** tidak berubah. Data baru hanya data staf (nama pengguna + nama tampilan guru). Sarannya, nama tampilan cukup sapaan ("Bu Elvi"), bukan nama lengkap.
- **Operasional:** server yang sudah berjalan tidak perlu diubah saat diperbarui. Guru membuat akun Administrator sekali dengan PIN lama. Runbook baru: "lupa kata sandi" → PIN pemulihan. `NUTRANTARA_ADMIN_PIN` tetap wajib di produksi sebagai kunci pemulihan.
- **Biaya:** nol. Tidak ada layanan atau penyimpanan tambahan yang berarti.
- **Risiko:** bila PIN dan semua kata sandi Administrator hilang sekaligus, jalan keluarnya hanya operator yang mengubah env PIN lalu memakai pemulihan. Ini sama dengan keadaan sekarang.

## 16.11 Keputusan yang dipakai

Pemilik proyek melanjutkan dengan usulan bawaan (8 Desember 2026): PIN hanya untuk penyiapan dan pemulihan setelah akun ada, tiga peran sekaligus, sesi 12 jam / 2 jam diam. Ketiganya mudah diubah: konstanta `STAFF_SESSION_MS`, `STAFF_IDLE_MS`, `SUDO_MS`, dan tabel `ADMIN_PERMS` di `server.js`.
