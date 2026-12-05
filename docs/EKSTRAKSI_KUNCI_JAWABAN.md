# Persiapan Ekstraksi Kunci Jawaban (utang #1)

> Disusun Agent 2, Sesi 1 (3 Des 2026). Inventaris semua tempat klien **membaca kunci jawaban**, sebagai bahan Sesi 2
> ("Kunci jawaban pindah ke server"). Nomor baris mengikuti file di `D:\nutrantara` saat dokumen ini ditulis.
> Belum ada kode yang diubah.

## 1. Ringkasan

- Kunci sampai ke peramban lewat tiga file yang ada di `STATIC` (`server.js` ±1518–1521): **`missions.js`**, **`pjbl-data.js`**, dan (secara tidak langsung) **`pjbl-core.js`** yang membaca `q.key`.
- Kunci yang **dinilai untuk skor** hanya dua kelompok:
  1. **Papan Laporan Pos 1–5** (`challenges[].correct`, 10 soal, skor 420). Server sudah menghitung ulang (`isCorrect` + `challengesFor` + `validateProgress`), tetapi klien tetap menilai sendiri dulu untuk umpan balik langsung.
  2. **Soal PjBL POS 1–5** (`questions[].key`, 50 soal, skor 500). Di mode kelas server sudah berwenang (`apply` di `pjbl-core.js` dijalankan server), tetapi `key` tetap ikut terkirim karena `pjbl-data.js` dimuat klien.
- Kunci **mini-game** (★/XP, formatif, tidak masuk 420) tersebar di `m.activity.*` dalam `missions.js`. Bintangnya memengaruhi XP RPG, jadi tetap perlu diputuskan apakah ikut dipindah (lihat bagian 5).

## 2. Papan Laporan Pos 1–5 (dinilai, skor 420)

**Sumber kunci:** `missions.js` → `m.challenges[i].correct` (single = string, multi = array, order = array berurutan, sort = objek item→kategori). Pos 1 (100 varian) dan Pos 2 (4 varian): `m.variants[v].mission.challenges[i].correct`, dipasang ke objek misi oleh `applyVariants`.

| File | Baris | Fungsi | Membaca kunci untuk |
| :-- | :-- | :-- | :-- |
| `game.js` | 52 | `applyVariants` | Menyalin `variants[v].mission` (termasuk `correct`) ke objek misi aktif |
| `game.js` | 65–79 | `gradeChallenge` | Menilai jawaban (`isCorrect`) dan mengembalikan `correctText` |
| `game.js` | 81–86 | `markClass` | Menandai opsi benar/salah di layar misi DOM setelah dijawab |
| `game.js` | ±513 | `renderChallenge` | Teks "Jawaban yang tepat: …" (`responseText(def, def.correct)`) |
| `game.js` | 544–550 | `isCorrect` | Logika penilaian (salinan `isCorrect` server) |
| `game.js` | 1192–1209 | `submitAnswer` | Jalur papan di dunia 3D; jawaban lama mengembalikan `correctText` |
| `game.js` | 1270–1296 | `evaluatePost` | Rapor: `correctText` tiap butir |
| `quest.js` | 953–957 | `mark` | Menandai opsi di Papan Laporan 3D setelah dijawab |
| `quest.js` | ±1008, 1046–1091 | papan laporan | Memanggil `game.submitAnswer`; tampilkan hasil (`c.correct`, `def.success`) |

**Catatan:**
- `def.success` (penjelasan) menyebut jawaban benar secara tersirat, jadi ikut dianggap bagian kunci.
- Mode regu: jawaban dikunci lewat `handleTeamVote` di server (±1212), yang sudah menilai sendiri. Klien hanya membaca `c.correct` hasil server. Jalur ini paling mudah dipindah.
- `isRight(c)` (`game.js` 80), `rpg-data.js` 90, dan `world3d.js` 1457 hanya membaca **hasil** (`c.correct`, `c.complete`), bukan kunci. Tidak perlu diubah.

**Usulan Sesi 2 (untuk Agent 1 + 2):**
1. Server: pesan WS `answer {pos, index, response}` → balasan `{correct, points, correctText, explanation}`; kunci dipindah ke modul server-only (mis. `missions-keys.js`, tidak di `STATIC`).
2. `missions.js` klien: buang `correct` dan `success` dari `challenges` dan dari `variants`. Simpan teks opsi tetap.
3. `gradeChallenge`: saat daring, kirim ke server dan tunggu hasil; `markClass`/`mark` memakai `correctText`/nilai benar dari balasan, disimpan di `c`.
4. Mode tamu (tanpa server): tetap butuh kunci lokal. Pilihan: berkas kunci terpisah yang hanya dimuat bila `net` tidak tersambung, atau menerima bahwa mode tamu memang tidak rahasia.
5. Rapor (`evaluatePost`) harus membaca `correctText` dari state, bukan dari `def.correct`.

## 3. Soal PjBL POS 1–5 (dinilai, skor 500)

**Sumber kunci:** `pjbl-data.js` → `pos[n].questions[i].key` (`'a'`–`'d'`), plus `right`/`wrong` (umpan balik yang menyebut huruf kunci).

| File | Baris | Fungsi | Membaca kunci untuk |
| :-- | :-- | :-- | :-- |
| `pjbl-core.js` | ±102 | `grade` | Menilai percobaan (`t.r === q.key`) |
| `pjbl-core.js` | ±289 | `apply` (aksi `lock`) | Memanggil `grade`; dijalankan server di mode kelas, di peramban di mode tamu |
| `pjbl.js` | 155–156 | tanda opsi | "★ kunci jawaban" setelah soal selesai |
| `pjbl.js` | 162–164 | umpan balik | `feedbackText(q.right/q.wrong)` dan "Kunci: X" |

**Usulan:** server sudah berwenang, jadi cukup (1) kirim `pjbl-data.js` versi klien tanpa `key`/`right`/`wrong`, (2) server menyertakan `key` dan teks umpan balik di balasan `pjbl` untuk soal yang sudah `done`. `pjbl.js` lalu membaca dari balasan itu. Mode tamu perlu data lengkap seperti Papan Laporan.

## 4. Data terkait yang bukan kunci rahasia

- Pos 6 (`pjbl-data.js` `pos6.limits`, `rules`, `cards`): aturan validasi menu yang memang ditampilkan ke siswa. Tidak perlu disembunyikan.
- `rubric`, `reflection`: penilaian guru/umpan balik terbuka, bukan kunci.

## 5. Kunci mini-game (formatif, ★ → XP)

Semua di `missions.js` → `m.activity`. Dinilai di klien, tidak divalidasi server. Hanya bintang (`activity.<kunci>.stars`) yang dibaca `rpg-data.js` untuk XP.

| Pos | Mini-game | Kunci di data | Dibaca di |
| :-- | :-- | :-- | :-- |
| 1 | Terminal Arsip | `activity.distractor` (terminal pengalih = jawaban "tolak") | `quest.js` 521–531, 721–761 |
| 2 | Stasiun rakit jalur | `activity.stations[].blanks[].answer` | `quest.js` 811–828 (juga Pos 3) |
| 2 | Meja Uji Reagen | `variants[v].activity.caseId` (gangguan yang benar), `lab.cases[].need` | `lab.js` 23–28, 223–241 |
| 3 | Gerbang Pilah | `activity.sorter.cards[].gate` | `absorb.js` 27–32, 118 |
| 3 | Simulator Vili 3D | `villi.molecules[].enzyme`, `.route`, `villi.conclusion.correct` | `absorb.js` 161, 272, 300, 343 |
| 4 | Papan Benang Merah | `threads.links[]` (pasangan sebab→akibat yang benar) | `causal.js` 41, 52–65, 159 |
| 4 | Simulator Usus Besar | `colon.conclusion.correct` | `causal.js` 259, 448 |
| 4 | Menara Siaran | `tower.cards[].lens` | `causal.js` 482–488, 568 |
| 5 | Mesin Pemecah Klaim | `geode.claims[].pieces[].kind`, `.options[].ok` | `claims.js` 142, 243, 255–257 |
| 5 | Kemasan Berputar | `pack.products[].facts[].ignored` | `claims.js` 317, 386–387 |
| 5 | Studio Naskah Jujur | `studio.personas[].answer`, `slots[].options[].ok` | `claims.js` 430, 471, 505–509 |
| 6 | Arsip (telaah teman) | tidak ada kunci; rubrik dinilai teman | `archive.js` |

**Keputusan (3 Des 2026, koordinator atas izin pengguna):** kunci mini-game **tetap di klien** dan tidak ikut dipindah pada Sesi 2. Alasannya: Mini-game bersifat latihan dan tidak masuk skor 420/500; memindahkannya butuh protokol WS untuk 11 mini-game. Risiko tersisa hanya XP bintang, yang sudah dijepit `rpg-data.js` (maks. 3 per mini-game). Bila kelak ingin dipindah, mulailah dari Meja Uji Reagen (`caseId` langsung membocorkan diagnosis).

## 6. Hal yang harus dijaga saat ekstraksi

- Jangan mengubah seed/daftar generator varian di akhir `missions.js`; nomor varian tersimpan di progres siswa.
- Jangan mengganti id soal PjBL (`p1q1`…), id kartu, atau id rubrik.
- Skor tetap 30/0, segel 20, maks. 420; PjBL 10/5/0, maks. 500.
- `test/smoke.js` membaca `missions.js` dan `pjbl-data.js` langsung untuk kunci. Bila kunci dipindah, uji harus membaca modul kunci server.
- File baru untuk server saja **tidak** didaftarkan di `STATIC`; file baru untuk klien **harus** didaftarkan (Agent 1).
