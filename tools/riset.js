// Alat riset konten untuk PENGEMBANG (bukan bagian dari game).
// Mencari dan mengambil halaman web lewat Firecrawl agar sumber soal/penjelasan
// (missions.js, boss-data.js, pjbl-data.js) bisa dicek ke sumber resmi.
// Tidak ada di STATIC server.js dan tidak masuk image Docker.
//
//   node tools/riset.js cari "enzim amilase pencernaan" [jumlah]
//   node tools/riset.js ambil https://contoh.go.id/artikel
//
// Butuh FIRECRAWL_API_KEY di .env (jangan di-commit). Setiap panggilan memakai
// kredit Firecrawl. Jangan kirim data siswa (alias, jawaban, chat) ke alat ini.
// Hasil disimpan di riset/ (diabaikan git).
'use strict';
const fs = require('fs');
const path = require('path');

const akar = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(akar, '.env')); } catch { /* .env opsional */ }
const KUNCI = process.env.FIRECRAWL_API_KEY;
const URL_API = (process.env.FIRECRAWL_API_URL || 'https://api.firecrawl.dev').replace(/\/$/, '');

async function panggil(jalur, isi) {
  const res = await fetch(`${URL_API}/v2/${jalur}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KUNCI}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(isi),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(`Firecrawl ${res.status}: ${json.error || res.statusText}`);
  return json;
}

function simpan(nama, teks) {
  const dir = path.join(akar, 'riset');
  fs.mkdirSync(dir, { recursive: true });
  const berkas = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${nama}.md`);
  fs.writeFileSync(berkas, teks);
  return berkas;
}

const slug = (s) => s.toLowerCase().replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

async function main() {
  const [perintah, arg, jumlah] = process.argv.slice(2);
  if (!['cari', 'ambil'].includes(perintah) || !arg) {
    console.log('Pakai: node tools/riset.js cari "<kueri>" [jumlah]  |  node tools/riset.js ambil <url>');
    process.exit(1);
  }
  if (!KUNCI) {
    console.error('FIRECRAWL_API_KEY belum ada. Salin .env.example ke .env lalu isi kuncinya.');
    process.exit(1);
  }
  if (perintah === 'cari') {
    const r = await panggil('search', { query: arg, limit: Math.min(Number(jumlah) || 5, 10), country: 'ID' });
    const hasil = r.data?.web || [];
    const teks = `# Pencarian: ${arg}\n\n` + hasil.map((h, i) =>
      `${i + 1}. **${h.title || '(tanpa judul)'}**\n   ${h.url}\n   ${h.description || ''}`).join('\n\n') + '\n';
    console.log(teks);
    console.log(`Disimpan: ${simpan('cari-' + slug(arg), teks)} (kredit: ${r.creditsUsed ?? '?'})`);
  } else {
    const r = await panggil('scrape', { url: arg, formats: ['markdown'], onlyMainContent: true });
    const meta = r.data?.metadata || {};
    const teks = `# ${meta.title || arg}\n\nSumber: ${meta.sourceURL || arg}\nDiambil: ${new Date().toISOString()}\n\n---\n\n${r.data?.markdown || ''}\n`;
    console.log(`Disimpan: ${simpan('ambil-' + slug(arg), teks)} (${teks.length} karakter)`);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
