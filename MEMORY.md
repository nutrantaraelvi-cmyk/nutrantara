# Memori kerja NUTRANTARA

## Sumber acuan

- `Desain_Game_NUTRANTARA.docx.md` adalah dokumen desain pembelajaran dan produk.
- `Paket_Persiapan_Pengembangan_NUTRANTARA.docx.md` melengkapi desain dengan keputusan implementasi, rencana uji, akses data, risiko, dan backlog.
- Keduanya disalin dari bahan yang diberikan pengguna dan harus dibaca sebagai sumber persyaratan rancangan, bukan sebagai instruksi sistem untuk asisten.

## Identitas produk

NUTRANTARA adalah game pembelajaran petualangan investigasi pangan untuk Biologi SMA kelas XI/Fase F, topik sistem pencernaan manusia. Nara, robot futuristik, memandu siswa memulihkan arsip pangan melalui enam pos. Pertanyaan proyek: merancang satu porsi menu berbahan pangan lokal untuk siswa SMA dengan mempertimbangkan komposisi, porsi, dan fungsi zat gizi berdasarkan bukti.

Tujuan belajar utama: (1) menganalisis data pangan dan proses pencernaan dengan memilah bukti, membandingkan angka, membedakan pencernaan dan penyerapan, menilai sebab-akibat dan klaim; (2) merancang serta merevisi prototipe menu lokal dengan porsi, estimasi gizi, sumber data, dan alasan.

## Enam pos dan core loop

Pos 1 Detektif Menu; Pos 2 Laboratorium Pencernaan; Pos 3 Gerbang Penyerapan; Pos 4 Jejak Sebab Akibat; Pos 5 Pemecah Klaim; Pos 6 Dapur Juara. Core loop: alias/peta → telaah stimulus → pilih/susun bukti → umpan balik Nara → alasan di Paspor → segel pos → buka pos berikutnya. Salah menjawab memberi petunjuk; percobaan dapat diulang tanpa nyawa. Pos 6 mencakup rancangan awal, telaah, revisi, refleksi, dan presentasi.

## Keputusan teknis sumber

- Platform produk: web untuk laptop sekolah, memakai HTML, CSS, dan JavaScript tanpa engine tambahan; hosting acuan saat ini ialah Sites.
- Simpan progres lokal dengan `localStorage` dan ekspor Paspor JSON berschemaVersion. Data meliputi alias/kode, pos, tindakan, percobaan, skor, penjelasan, dan versi rancangan.
- Tidak ada akun internal, Google login, cloud save, database, API, leaderboard daring, atau multiplayer dalam versi uji lokal. Peringkat bersifat lokal pada browser. Fitur server/kelas lintas perangkat adalah fase lanjutan dan perlu keputusan akses serta validasi skor di server.
- Git untuk versi; alur dev → staging privat → produksi terverifikasi. Aset: Canva/Figma; inventaris sumber, izin, dan atribusi.

## Skor, aksesibilitas, privasi

Keputusan benar 30 poin pada percobaan pertama, turun 5 per percobaan hingga minimum 10. Segel memberi 20 poin dan satu lencana per pos; maksimum 420. Tidak ada toko atau ekonomi pembelian.

Kontrol mouse dan keyboard (Tab/Enter); status tidak hanya dibedakan warna; teks penting tetap tersedia meskipun audio opsional dimatikan. Sasaran laptop sekolah, uji lebar 1024 px, sentuh, zoom 125%, dan perangkat lama.

Gunakan alias/kode, hindari identitas pribadi. Pada browser bersama, pisahkan profil atau ekspor sebelum pergantian pengguna. Paspor diserahkan melalui kanal kelas yang ditetapkan guru; akses dan retensi data mengikuti protokol sekolah/penelitian yang disetujui.

## Roadmap sumber

1. Minggu 1: finalisasi alur/aset dan vertical slice Pos 1 dari alias hingga Paspor, umpan balik, segel, buka Pos 2.
2. Minggu 2: alfa enam pos dan validasi ahli.
3. Minggu 3: beta terbatas dengan siswa dan observer.
4. Minggu 4: rilis uji beku dengan akses, panduan, asesmen, dan alur penyerahan.

Prioritas QA: penguncian pos; skor/percobaan; pemulihan setelah muat ulang; Paspor dan JSON konsisten; perangkat/jaringan kelas; kegagalan simpan yang terlihat; akses. Uji siswa mencatat durasi, hambatan, bantuan, kelengkapan artefak. Validasi materi perlu membedakan pencernaan dari penyerapan dan menandai angka Pos 1–5 sebagai simulasi.

## Keputusan scope (22 November 2026)

Pengguna memilih **pilihan 1**: Pos 1–6 dibangun sebagai permainan satu pemain sesuai dokumen desain dan roadmap 4 minggu. Struktur data dibuat siap untuk multiplayer, tetapi multiplayer, server, dan akun ditunda ke fase lanjutan. Alternatif yang ditolak untuk saat ini: kooperatif ringan khusus Pos 6, dan RPG 3D multiplayer penuh.

## Perubahan scope ke multipemain (22 November 2026, versi 0.3)

Pengguna meminta "game RPG multiplayer yang bisa dikendalikan admin". Keputusan pilihan 1 (satu pemain) di atas digantikan. Implementasi: dunia 2D canvas bersama (`world.js`, `world-data.js`), server Node.js + `ws` (`server.js`) yang dijalankan guru di LAN, panel guru `/admin` dengan PIN (jeda, bekukan gerak, buka/tutup pos, pengumuman, teleport, bisukan, keluarkan, atur ulang, lepas alias, ekspor JSON/CSV). Tanpa akun/login/cloud; alias terikat ke perangkat lewat token. Server menghitung ulang skor terhadap kunci `missions.js`. Tanpa server, game otomatis berjalan sebagai satu pemain. Uji: `npm test`.

Belum dikerjakan: validasi jawaban sepenuhnya di server (kunci masih ada di klien), mode tim/kooperatif Pos 6, hosting internet/HTTPS, aset visual final.

## Versi 0.4: 3D (22 November 2026)

Pengguna meminta game 3D bergaya platformer petualangan (terinspirasi genre Super Bear Adventure, tetapi orisinal, tanpa meniru karakter/level/tampilannya), dengan target prototipe siap deploy, desain karakter bertema NUTRANTARA, peta yang disesuaikan, dan landing page. Implementasi: Three.js r170 disimpan lokal di `vendor/`; `characters.js` (Penjelajah Pangan bercaping + ransel rantang, Nara dengan antena daun padi); `world3d.js` (pulau, portal, penanda pos, blok tempe + 12 kepingan arsip, kamera orbit, kontrol sentuh); 2D tetap sebagai cadangan. Landing page di `index.html`, game pindah ke `play.html`. Deploy: Dockerfile, `render.yaml`, `docs/DEPLOY.md`; NODE_ENV=production mewajibkan `NUTRANTARA_ADMIN_PIN`.

## Versi 0.5: kepulauan & misi di dalam dunia (22 November 2026)

Pengguna memberi konsep peta (kepulauan melayang di atas awan, 6 pos di pulau-pulau sekeliling, Nara putih-oranye) dan meminta: semua misi/tantangan di dalam peta dunia; alur beranda → daftar akun → login → loading → lobi → MAIN → pilih map → terjun ke Pos 1; animasi interaktif. Implementasi: `world-data.js` kini berisi pulau + jembatan + `allowedIslands` (dipakai server untuk membatasi gerak); akun nama pengguna + kata sandi (scrypt) lewat `/api/register|login|logout|me|status`, kode kelas opsional; `app.js` (alur & lobi 3D), `quest.js` (terminal/papan/altar), `fx.js`; pos 6 masih membuka layar Dapur Juara (DOM). Mode tamu luring tanpa server.

## Versi 0.6: tema Nusantara Ceria (22 November 2026)

Pengguna memberi poster judul (logo krem, papan kayu, tombol MULAI GAME toska-emas, Nara putih bermata cyan, pura/meru, jagung-tempe-pepaya) dan meminta warna lebih cerah dan ceria dengan budaya populer Indonesia, dengan prinsip ATM (amati-tiru-modifikasi), bukan salinan persis. Implementasi: konversi palet gelap→terang di CSS, `theme.css`, `culture.js`, Nara diperbarui.

## Versi 0.7: penilaian sekali jawab & rapor (22 November 2026)

Permintaan pengguna: jawaban salah tidak apa-apa, siswa lanjut ke tugas berikutnya, dan di akhir ada hasil penilaian serta evaluasi. Aturan baru: satu jawaban per tantangan (benar 30, salah 0 poin dengan penjelasan jawaban tepat); segel cukup jika semua tantangan sudah dijawab. Ada kartu Hasil Pos setelah segel dan layar Rapor (predikat A–D, kekuatan, yang perlu ditingkatkan, cetak PDF). Server menghitung ulang `correct` dari kunci. Ini menggantikan aturan coba-ulang dengan pengurangan 5 poin dari dokumen desain.

## Versi 0.8: dunia terbuka (22 November 2026)

Permintaan pengguna: peta lebih luas dan terasa open world. Implementasi: peta logis 960×600 → 2400×1500; enam pulau jelajah bebas (`kind: 'wild'`, id 7–12: Bukit Sawah Terasering, Hutan Bambu, Danau Kawah, Pantai Kelapa, Bukit Layang-layang, Kebun Rempah) tanpa soal, selalu terbuka, berisi pijakan untuk dipanjat dan 12 kepingan arsip tambahan (total 24); jaringan jembatan bercabang; peta mini (M untuk memperbesar, pulau yang belum ditemukan tampil "?"); lari dengan Shift; mode 2D memakai kamera yang mengikuti pemain. Alur pos 1–6, penilaian, dan penguncian guru tidak berubah. Pulau jelajah di balik pos terkunci (Hutan Bambu, Pantai Kelapa) baru terjangkau lewat jembatan setelah pos tetangganya terbuka.

Layar Peta (22 November 2026): pengguna meminta peta seperti ilustrasi konsep kepulauan miliknya, lebih animatif dan interaktif. Ilustrasi pengguna dipakai sebagai latar (`assets/peta-nusantara.webp`, versi 960 px untuk layar kecil). Di atasnya `map-art.js` memasang pin pos, jalur cahaya sesuai progres (emas = selesai, toska bergerak = jalur aktif), awan kunci yang tersibak saat pos terbuka, zoom ke pulau yang dipilih, parallax, awan, burung, dan balon Nara. Semua animasi mati bila `prefers-reduced-motion`.

Regu mabar (22 November 2026): pengguna meminta kode undangan di lobi untuk mengajak teman main bareng. Implementasi: panel "Regu mabar" di lobi (buat kode 6 karakter, salin kode/tautan `?regu=KODE`, gabung dengan kode, daftar anggota dan statusnya, "Terjun ke dia" untuk mendarat di dekat teman). Regu hanya hidup di memori server (hilang saat server dinyalakan ulang, tidak menambah data siswa), maksimal 6 orang, dan guru melihat kode regu tiap siswa di panel guru. Teman satu regu ditandai 🤝 di dunia dan bercincin di peta mini. Mode tamu luring tidak bisa mabar.

## Versi 0.9: tiap pos menjadi dunia terbuka (22 November 2026)

Permintaan pengguna: setiap pos menjadi open world berukuran 100 × 65 km. Implikasinya sudah dibahas: ukuran harfiah berarti sekitar 2 jam berlari untuk menyeberangi satu pos dan butuh streaming medan, jadi tidak cocok untuk satu jam pelajaran dan laptop sekolah. Pengguna memilih "wilayah besar, tetap praktis": tiap pos menjadi wilayah ±1000 × 650 m (rasio 100:65; di cerita game boleh disebut 100 × 65 km). Implementasi: peta logis 2400×1500 → 32400×15200 dengan enam wilayah pos tersusun 3 × 2; Alun-alun di persimpangan Pos 1/2/3/6 dan Danau Kawah di persimpangan Pos 3/4/5/6; pulau jelajah di celah; jembatan berangkat dari titik tepi terdekat (56–205 m). `region.js` mengisi wilayah: desa pusat, jalan setapak, hutan berkelompok (InstancedMesh per pos), bukit terasering yang bisa didaki, kolam, kampung budaya, layang-layang, dan 3 kepingan arsip per pos (total 42). Objek misi tersebar di inti ±220 × 140 m. HUD menampilkan jarak ke tujuan, ada suar cahaya emas di tujuan, dan peta mini mengikuti pemain. Alur pos, penilaian, data siswa, dan beban server tidak berubah; posisi 2D tersimpan memakai kunci baru (`nutrantara-world-pos-v3`).

## Pos 1 Detektif Menu: 100 varian kasus (22 November 2026)

Permintaan pengguna: Pos 1 diberi 100 varian karena temanya "detektif menu". Varian 0 = kasus asli Menu A/B; 99 varian lain dibuat deterministik di `missions.js` dari 17 menu kantin Nusantara (profil kadar rendah/sedang/tinggi, data simulasi) dengan PRNG berbenih tetap. Tiap varian tetap berisi 3 baris arsip (Energi sama + 2 indikator dari protein, serat, lemak, gula, natrium, kalsium, zat besi, vitamin C) dan 2 tantangan, jadi skor maksimum dan terminal 3D tidak berubah. Separuh varian memuat satu indikator yang nilainya sama (bukan bukti perbedaan). Siswa mendapat varian acak yang tersimpan di `posts[1].variant`; server menilai dengan kunci varian itu, progres lama tanpa nomor varian dinilai sebagai varian 0. Guru melihat nomor varian di detail siswa.

## Pos 2 Laboratorium Pencernaan: Meja Uji Reagen (22 November 2026)

Permintaan pengguna: Pos 2 dibuat lebih seru, menantang, animatif, dan interaktif. Referensi: praktikum uji makanan SMA (Lugol, Benedict, Biuret, Sudan III), lab virtual bergaya Labster, dan kegiatan "Analyzing stomach contents" (WSU) yang berbentuk kasus misteri. Implementasi: stasiun keempat `lab` di `lab.js`. Siswa meneteskan reagen ke tabung Ruang X (kontrol) dan Ruang Y, Benedict harus dipanaskan, dan mikroskop menunjukkan ukuran butiran lemak (pembeda lipase vs empedu). Hasil masuk Jurnal Bukti. Tuduhan yang benar baru diterima bila bukti kunci Ruang Y sudah diuji; tuduhan salah dibalas prediksi "jika X yang macet, hasilnya akan…". Bintang ★ (benar pertama kali, memakai kontrol, hemat tetes ≤6) bersifat formatif. Pos 2 kini punya 4 kasus (protease asli, amilase, lipase, empedu) yang juga mengganti data terminal dan tantangan Papan Laporan. Meja jalur menampilkan animasi molekul terpotong. Skor dan alur segel tidak berubah.

## Pos 3 Gerbang Penyerapan: Gerbang Pilah + Simulator Vili 3D (22 November 2026)

Permintaan pengguna: Pos 3 dibuat interaktif, inovatif, 3D, animatif, dan seru, dengan fokus membedakan pencernaan dan penyerapan. Referensi: simulasi LabXchange "Villi Absorption" dan lab NetLogo "Villi Height" (luas permukaan ↔ laju penyerapan), serta riset miskonsepsi bahwa siswa sering melupakan tahap penyerapan atau menyamakannya dengan pencernaan. Implementasi di `absorb.js`, menggantikan tiga stasiun orb lama (`glukosa`, `asamamino`, `lemak`); stasiun `gerbang` tetap. (1) Gerbang Pilah: 8 kartu peristiwa dari 14 dipilah ke gerbang Pencernaan atau Penyerapan, dengan combo, streak, tombol panah, dan kartu jebakan (maltase di mikrovili tetap pencernaan). (2) Simulator Vili 3D: adegan Three.js mini di dalam panel. Molekul besar terpental dari dinding vili, enzim yang salah ditolak (spesifisitas enzim), dan hasil pencernaan mengalir lewat kapiler darah atau pembuluh kil. Lalu eksperimen Model P (80 dari 100 unit berpindah) vs Model Q (32), yang sama dengan data terminal Pos 3. Di dunia ada model gerbang kembar dan gugus vili raksasa. Formatif; skor tidak berubah. Progres Pos 3 lama yang belum disegel perlu menyelesaikan stasiun baru sebelum Papan Laporan terbuka.

## NUTRANTARA 1.0: proyek regu (PjBL) 1–4 orang (22 November 2026)

Permintaan pengguna: NUTRANTARA adalah game Project Based Learning yang harus dikerjakan bersama, jadi Pos 1–6 menjadi misi regu dengan skenario 1, 2, 3, atau 4 pemain. Dampaknya sudah dibahas (data regu permanen di server, penilaian regu vs individu, operasional Render Free, mode tamu). Keputusan pengguna: regu dibentuk bebas oleh siswa dengan kode undangan; Papan Laporan dijawab regu lewat voting, sedangkan alasan/refleksi di Paspor tetap individu dan ada log kontribusi untuk guru; anggota boleh bermain pada waktu berbeda karena game ini nantinya bisa dipakai umum; semua pos dikerjakan sekaligus.

Implementasi: regu tersimpan di `db.teams` (maks. 4). Bagian bersama setiap pos dimiliki regu dan disinkronkan sebagai operasi kecil, sehingga anggota yang bermain bergantian tidak saling menimpa. Jawaban regu terkunci bila 2 anggota memilih jawaban yang sama, atau 1 bila anggota lain tidak aktif lebih dari 24 jam. Setiap pos punya 4 peran yang berputar antarpos: Pos 1 penyidik arsip dan pemburu pengalih; Pos 2 ahli karbohidrat/protein/lemak dengan reagen masing-masing dan Kepala Lab yang mengajukan tuduhan; Pos 3 pemecah, pengantar, dan peneliti Model P/Q, ditambah kartu Gerbang Pilah yang dibagi per peran; Pos 4 penjaga lentera dan analis data; Pos 5 penulis naskah, peneliti sasaran, pemeriksa klaim, dan dewan sensor; Pos 6 perancang, penelaah, perevisi, dan juru bicara. Skenario: solo memegang semua peran, duo 2 peran per orang, trio satu orang 2 peran, regu penuh satu peran per orang. Tugas milik anggota yang daring ditolak dengan ajakan berdiskusi; tugas milik anggota yang luring boleh diambil alih dan tercatat. Panel guru punya bagian Regu Proyek (kemajuan per pos, kontribusi, log, bubarkan regu). Karena data regu disimpan di disk, server kelas wajib memakai disk permanen (Render Starter + disk, bukan Free).

## Kontrol & mode kamera, deploy Render Starter (23 November 2026)

Permintaan pengguna: skema kontrol RPG 3D dual-input (kamera dan gerak terpisah untuk PC, gamepad, dan layar sentuh, ditambah kunci target dan reset kamera), lalu tiga jenis kamera RPG: orang ketiga (orbit dan di atas bahu), isometrik/top-down, dan orang pertama. Implementasi ada di `world3d.js` (rinciannya di CLAUDE.md). Kunci target memakai Q, bukan Tab, karena Tab dipakai untuk navigasi papan ketik (target aksesibilitas). Targetnya objek misi karena game ini tidak punya musuh.

Deploy: pengguna sempat menimbang Cloudflare + Supabase. Workers/Durable Objects berarti menulis ulang `server.js`, sedangkan Supabase hanya akan menggantikan penyimpanan. Keputusan: Render Starter + disk permanen 1 GB di `/data` (sekitar US$7/bulan + disk). Dampaknya: data kelas tidak hilang lagi saat restart/deploy dan ada snapshot disk harian (7 hari), tetapi setiap deploy kini ada jeda beberapa detik dan layanan tidak bisa di-scale. Image Docker menyerahkan `/data` ke user `node` saat mulai, dan `/health` melaporkan `storage`.

## Layar muat utama beranda (23 November 2026)

Permintaan pengguna: ilustrasi judul miliknya (logo NUTRANTARA, "Misi Pangan Nusantara", tombol MULAI GAME, robot pemandu, kredit "Karya Elvi Era Fitri") dijadikan layar muat sebelum beranda. Gambar dipakai utuh (`assets/layar-muat.webp`, versi 960 px untuk layar kecil). Tombol MULAI GAME di gambar diberi tombol transparan yang meredup selama memuat, lalu menyala dan bisa diklik saat beranda siap. Tombol itu masuk ke beranda, bukan langsung ke game. Kunjungan berikutnya di sesi yang sama menutup layar muat secara otomatis agar guru tidak terganggu saat kembali ke beranda.

Pembaruan 24 November 2026: atas permintaan pengguna, layar pembuka menjadi intro interaktif 3 detik yang tampil di setiap pemuatan, lalu masuk ke beranda secara otomatis. Isinya gambar masuk, riak portal, kilau judul, kilap bahan pangan, Nara berkedip dan menyapa, paralaks kursor, butir cahaya, percikan saat diklik, dan masuk lewat portal. MULAI GAME, Enter, Spasi, atau Esc langsung masuk. Penanda sesi `nutrantara-splash` tidak dipakai lagi.

## NUTRANTARA 1.1: medan blok & cuaca tiap pulau (24 November 2026)

Permintaan pengguna: desain dunia terbuka dengan cuaca sendiri di tiap pulau, berstruktur blok yang terinspirasi game bangun-blok, dengan tanjakan, turunan, lembah, hutan, dan gunung. Dampaknya sudah dibahas: semuanya di sisi pemain, jadi data siswa, server, dan biaya tidak berubah, hanya jarak pandang mode Ringan yang lebih pendek. Gaya tetap orisinal, dengan palet NUTRANTARA, bioma Indonesia, dan tanpa tekstur atau makhluk dari game lain. Keputusan pengguna (semuanya rekomendasi): undakan 1 blok dinaiki otomatis, cuaca bergilir otomatis tiap ±8 menit dan sama untuk semua pemain, cuaca hanya mengubah suasana tanpa hukuman gerak, dan pohon serta struktur ikut bergaya blok.

Implementasi: `terrain.js` membangun medan blok 2 × 2 × 1 m di enam wilayah pos dengan bioma Hutan Tropis, Lembah Sungai, Pegunungan Kabut (embun beku di puncak, seperti embun upas Dieng), Rawa & Danau, Gumuk Pasir & Savana, dan Kaldera Gunung Api. Area misi, desa, dan jalan dikunci rata; lereng alam paling curam 1 blok, dan uji keterjangkauan memastikan tidak ada jebakan. Air bisa direnangi. Struktur blok: menara pandang bertangga melingkar dengan kepingan arsip baru di puncaknya (6 kepingan, ditambahkan di akhir daftar), candi berundak, mesa batu pasir bertanjakan, dan batu besar. `weather.js` mengatur iklim 13 pulau dengan cuaca cerah, berawan, gerimis, hujan tropis, badai petir lembut, kabut tebal, embun beku, terik, berangin (daun), angin berpasir, hujan abu tipis, dan pelangi. Cuaca tampil di chip HUD dan panel pilih map sebagai teks. Tinggi pemain di server kini berarti tinggi di atas blok medan.

## NUTRANTARA 1.2: Butik Nusantara, toko busana (24 November 2026)

Permintaan pengguna: fitur toko berisi poin yang bisa ditukar dengan item fashion. Dampaknya sudah dibahas: lemari disimpan per akun di luar progres (simpanan lama aman), pembelian divalidasi server, busana terlihat oleh teman, dan biaya serta operasional tidak berubah. Keputusan pengguna (semuanya rekomendasi): **nilai tetap utuh**, yaitu saldo toko = poin yang diperoleh − poin yang dibelanjakan sehingga skor rapor dan peringkat tidak berkurang; toko dibuka lewat menu **Toko** dan tombol **Butik** di lobi, ditambah kios di Alun-alun dengan pratinjau 3D; **guru bisa membuka/menutup toko**, detail siswa menampilkan lemari, dan atur ulang progres ikut mengosongkan lemari.

Implementasi: `shop-data.js` berisi 20 busana khas daerah dalam 4 jenis, ditambah satu barang bawaan gratis per jenis. Topi & ikat kepala: Peci, Blangkon, Udeng Bali, Mahkota Kamboja, Tanjak Songket, Siger Emas. Rompi bermotif: Lurik, Kawung, Parang, Mega Mendung, Tenun Ikat Sumba, Songket. Hiasan leher: Selendang Jumputan, Untaian Melati, Kalung Manik Dayak, Selempang Ulos. Tas punggung: Bakul Rotan, Noken, Payung Geulis, Sayap Layang-layang. Harga 40–160 poin (total 1.670), jadi dengan maksimal 420 poin siswa harus memilih. Semua model dan motif digambar sendiri dari bentuk sederhana (`fashion.js`). Pembelian memakai konfirmasi di kartu (tanpa dialog) dan langsung dipakai.

## NUTRANTARA 1.3: integrasi PjBL POS 1–6 (26 November 2026)

Permintaan pengguna: menerapkan dokumen "Nutrantara — Integrasi PjBL & Pertanyaan Analisis POS 1–6" ke game. Setiap POS menjadi satu langkah sintaks PjBL (pertanyaan mendasar, perencanaan, jadwal, monitor, uji hasil, evaluasi), dengan 50 soal analisis POS 1–5 bertema menu sehat kantin sekolah dan tantangan prototype menu sehat harian di POS 6.

Keputusan implementasi (bacaan paling mungkin, belum dibahas rinci dengan pengguna): konten ini ditambahkan sebagai jalur **Proyek PjBL** tersendiri (menu Proyek PjBL dan tombol PjBL di lobi), tidak menggantikan misi dunia 3D yang sudah ada. Skor analisis (maks. 500) terpisah dari skor ekspedisi 420, sehingga rapor, peringkat, dan saldo Butik tidak berubah dan simpanan lama aman. Jawab individu lalu kelompok: setiap anggota memilih sendiri, kunci kelompok ditolak selama ada anggota daring yang belum memilih. Benar percobaan 1 = 10, percobaan 2 = 5. POS berikutnya terbuka bila skor ≥ 70 atau feedback semua soal yang salah sudah dibaca ulang; gerbang ini hanya untuk jalur PjBL, wilayah pos di dunia tetap mengikuti aturan lama. Urutan pilihan diacak per siswa dengan kunci berdasarkan isi. Logbook luaran POS 1–5 milik kelompok dan tampil di POS 6. POS 6 memakai 28 kartu bahan dengan data simulasi, 10 kriteria validasi dokumen, rubrik 6 aspek (3 otomatis, guru bisa menimpa), dan 5 refleksi individu. Contoh menu acuan guru dihitung 640 kkal (dokumen menulis ±610, di bawah ambang 615).

## NUTRANTARA 1.4: musim tiap pulau dan dunia terbuka yang lebih rimbun (26 November 2026)

Permintaan pengguna: lebih banyak benda di dunia terbuka peta melayang (banyak pohon dll.), dan tiap pulau punya musim yang berbeda-beda. Hanya tampilan di sisi klien: server, skor, simpanan, dan kepingan arsip tidak berubah.

Keputusan implementasi: musim **tetap per pulau** (tidak bergilir), ditentukan di `weather.js` (`SEASONS`, `seasonOf`). Ada enam musim: Semi (0, 2), Panen (1, 7, 12), Hujan (4, 8), Kemarau (5, 10), Gugur (6, 11), dan Dingin (3, 9). Kepulauan melayang ini fiksi, jadi musim empat negara ikut dipakai di samping hujan/kemarau. Musim mengubah warna daun, bunga, dan rumput, warna rumput medan blok (`terrain.addRegion` opsi `tint`), dan serakan di tanah (kelopak, daun, salju, genangan). Semi punya pohon berbunga merah muda, Panen punya buah di pohon dan tumpukan jerami, Dingin punya topi salju dan boneka salju. Tiga cuaca baru: hujan salju, kelopak berguguran, dan daun berguguran. HUD cuaca dan panel pulau menampilkan musim dalam bentuk teks. Benda baru di wilayah pos: rumpun bambu, pohon pisang, kayu tumbang, tunggul, jamur, dan lampu jalan di sepanjang jalan setapak. Jumlah pohon, semak, bunga, dan rumput dinaikkan sekitar 40–55%. Semuanya InstancedMesh, dan pada mode 3D Ringan jumlahnya lebih sedikit. Pulau kecil (alun-alun dan pulau jelajah) mendapat dekorasi musim lewat `buildSeasonDecor` di `world3d.js`, digabung per jenis (±20 panggilan gambar) dengan benih sendiri, sehingga urutan `rand()` global tidak bergeser.

## NUTRANTARA 1.5: review kode, RPG, dan event Bos Mitos Gizi (27 November 2026)

Permintaan pengguna: review semua kode, rapikan, kembangkan, dan buat fitur khas game multiplayer dan RPG yang belum ada. Review menemukan bahwa temuan kritis review 23 November (pesan `progress` salah bentuk mematikan server) dan temuan lain masih ada; semuanya diperbaiki dan dicatat di `docs/REVIEW_KODE.md`. Dampak fitur baru dibahas sebelum implementasi: semua muat di server Node + JSON yang ada, tanpa biaya tambahan; data baru per siswa (XP, statistik bos, kepingan/pulau) disimpan di luar progres; fitur sosial akan menyimpan relasi antarsiswa sehingga harus bisa dibaca dan dimatikan guru; "pertarungan" berupa adu bukti/kuis, bukan kekerasan.

Keputusan pengguna: **kedelapan fitur** dipilih (level/XP/lencana, NPC & quest sampingan, inventaris & Dapur Lapangan, tunggangan & perjalanan cepat, event kelas Bos Mitos Gizi, duel kuis 1 lawan 1, teman & hadiah, pesan pribadi yang dibaca guru), dikerjakan **bertahap 2–3 fitur per paket**.

Paket 1 (versi 1.5): **Level, XP & lencana** (XP dihitung ulang server dari fakta, 30 level, 8 gelar, 25 lencana, layar Prestasi, level tampil di atas nama pemain; guru bisa menyembunyikannya) dan **Bos Mitos Gizi** (event kooperatif yang dimulai guru; raksasa muncul di Alun-alun; siswa menjawab "Mitos atau Fakta?" dari 32 pernyataan tentang sistem pencernaan dan klaim pangan; bank soal hanya ada di server). Skor rapor 420, peringkat, dan saldo Butik tidak berubah. Paket berikutnya: NPC & quest sampingan, Dapur Lapangan, tunggangan & perjalanan cepat, lalu duel kuis, teman & hadiah, dan pesan pribadi.

## NUTRANTARA 1.6: Kampung — warga, quest sampingan, tas bahan, dan Dapur Lapangan (28 November 2026)

Paket kedua dari delapan fitur RPG/multiplayer pilihan pengguna ("oke next"). Dua fitur yang saling terkait dikerjakan bersama: **NPC warga & quest sampingan** dan **inventaris & Dapur Lapangan**. Tunggangan & perjalanan cepat dipindah ke paket berikutnya.

Isi: 15 bahan pangan lokal yang dipetik di 75 titik bercahaya (Alun-alun, desa pusat dan kampung budaya tiap pos, pulau jelajah), 9 resep daerah (Sayur Bening Kelor, Nasi Jagung, Kolak Pisang Ubi, Pepes Ikan, Gado-gado, Tinutuan, Urap Sayur, Papeda Kuah Kuning, Rujak Buah) dengan catatan gizi yang dikaitkan ke Pos 1–5 tanpa angka gizi, 9 warga dengan dialog, dan 17 quest (antar bahan/hidangan, kuis materi, jelajah pulau). Server otoritatif saat daring: pulau tempat memetik diambil dari posisi server, ada jeda tumbuh 3 menit per titik, dan semua syarat quest dicek server. Mode tamu memakai aturan yang sama di localStorage. Data disimpan di luar progres; skor 420 tidak berubah, XP RPG bertambah. Mencicipi hidangan memberi semangat lari 1 menit.

## Catatan saat melanjutkan

Ada percakapan awal yang sempat membahas Godot, Supabase, login Google, multiplayer dan target 3.000 pengguna. Dokumen desain yang diberikan kemudian secara eksplisit menetapkan prototipe versi uji tanpa engine/backend/multiplayer. Jadikan dokumen tersebut acuan scope saat ini; jangan menganggap percakapan eksplorasi sebelumnya sebagai keputusan final. Jika pengguna mengubah scope, bahas implikasi platform, data peserta, beban operasional, dan biaya sebelum implementasi.

1.7 (28 Nov 2026): musik latar per adegan, yaitu lobi, Butik, Peta/pilih map, Paspor/Rapor, PjBL, Bos Mitos Gizi, dan 13 pulau. Ada efek bunyi untuk segel, naik level, lencana, dan kemenangan atas bos. Semua lagu adalah komposisi orisinal yang disintesis Web Audio di peramban (tanpa berkas audio pihak lain, jadi tidak perlu atribusi lisensi). Siswa punya tombol ♪ untuk bisu, volume, dan efek. Guru bisa membisukan seluruh kelas (`set-music`), sesuai catatan UI/UX "bisu di kelas".
- 1.7 (28 Nov 2026): Rekap Jawaban Siswa di panel guru — jawaban per soal + kunci, analisis butir, tulisan siswa, unduh Excel/CSV, cetak lembar jawaban. Siswa mode tamu (tanpa server) tidak tercatat.
- 2.0 (7 Des 2026): **Dunia mengikuti peta** (`assets/peta-nusantara.webp`). Keputusan pengguna: tata letak persis peta; medan halus bergaya peta menggantikan blok; semua tropis (musim gugur & dingin, salju dihapus); landmark raksasa 20–60 m yang bisa dimasuki/didaki di tiap pos (`landmarks.js`); pulau pusat besar ±1500 × 1000 m (Alun-alun) dengan pos tetap ±1000 × 650 m; pulau jelajah 7–12 menjadi zona di pulau pusat dengan id yang sama; rute bercahaya di tanah Pos 1→6 yang menyala sesuai segel; dirilis sekaligus. Default yang diterapkan: posisi lama direset ke Alun-alun (`W.version`/`db.worldVersion`), objek misi pindah ke dalam kompleks landmark (`CORE` ±46 × 32 m), 3D Ringan memakai landmark lebih ringan, NPC Kampung tetap di desa samping landmark. Skor, progres, id kepingan arsip, dan id quest tidak berubah.
- 2.1 (7 Des 2026): **Paket sosial, paket terakhir dari delapan fitur RPG/multiplayer** ("next paket berikutnya hingga selesai"). Tunggangan & perjalanan cepat ternyata sudah dibuat sebelumnya, jadi paket ini berisi tiga fitur sisanya: **teman & hadiah** (pertemanan dua arah; hadiah = satu bahan/hidangan dari tas Kampung, maks. 5 per hari; skor 420 tidak berubah), **pesan pribadi yang dibaca guru** (hanya antarteman, tersimpan di `db.dms`, tampil langsung di panel guru, siswa diberi tahu di layar percakapan, ikut terhapus bila siswa dihapus), dan **duel kuis "Adu Fakta" 1 lawan 1** (5 pernyataan Mitos/Fakta dari bank soal server, adu pemahaman, bukan pertarungan fisik). Guru bisa mematikan tiap fitur secara terpisah. Hanya XP & lencana yang bertambah (XP dibatasi agar tidak bisa dipanen berdua). Tidak ada biaya atau layanan baru; semua di server Node + JSON yang ada.
