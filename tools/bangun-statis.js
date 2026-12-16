#!/usr/bin/env node
/**
 * Bangun folder `dist-statis/` untuk hosting statis (Cloudflare Workers, workers.dev): versi satu pemain
 * untuk PR/latihan di rumah. Hanya berkas game yang disalin, diambil dari daftar STATIC di server.js,
 * ditambah halaman guru `rekap-offline.html`. Yang TIDAK ikut: server.js, boss-data.js, data/, test/,
 * docs/, deploy/, catatan pengembang, dan panel guru online (admin.html butuh server kelas).
 *
 * Dipakai otomatis oleh `npx wrangler deploy` (lihat `build.command` di wrangler.jsonc).
 *   node tools/bangun-statis.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist-statis');

// Ambil objek STATIC langsung dari server.js, supaya berkas baru yang ditambahkan di sana ikut terbawa.
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const m = src.match(/const STATIC = (\{[\s\S]*?\n\});/);
if (!m) throw new Error('Daftar STATIC tidak ditemukan di server.js');
const STATIC = vm.runInNewContext(`(${m[1]})`);

// Panel guru online tidak berguna tanpa server kelas.
const SKIP = new Set(['admin.html', 'admin.js', 'admin-staff.js', 'admin-sheets.js']);
// Rekap offline guru: sengaja tidak ada di STATIC server, tetapi dibutuhkan di hosting statis.
const EXTRA = ['rekap-offline.html', 'rekap-offline.js', 'rekap-core.js'];

const files = new Set(Object.values(STATIC).filter((f) => !SKIP.has(f)));
EXTRA.forEach((f) => files.add(f));

fs.rmSync(OUT, { recursive: true, force: true });
let bytes = 0;
for (const f of [...files].sort()) {
  const from = path.join(ROOT, f);
  if (!fs.existsSync(from)) throw new Error(`Berkas hilang: ${f}`);
  const to = path.join(OUT, f);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  bytes += fs.statSync(from).size;
}

// Di hosting statis, tombol "Panel guru" di halaman depan diarahkan ke Rekap offline.
const indexOut = path.join(OUT, 'index.html');
const html = fs.readFileSync(indexOut, 'utf8');
const linkGuru = '<a class="button button-secondary" href="admin.html">Panel guru</a>';
if (!html.includes(linkGuru)) throw new Error('Tautan "Panel guru" di index.html berubah: sesuaikan bangun-statis.js');
fs.writeFileSync(indexOut, html.replace(linkGuru,
  '<a class="button button-secondary" href="rekap-offline.html">Rekap guru</a>'));

// Header keamanan & cache, sama dengan server kelas (CSP ketat, tanpa CDN).
const CSP = "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
  + "font-src 'self'; img-src 'self' data:; frame-ancestors 'none'";
fs.writeFileSync(path.join(OUT, '_headers'), [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  X-Frame-Options: DENY',
  `  Content-Security-Policy: ${CSP}`,
  '/vendor/*',
  '  Cache-Control: public, max-age=604800',
  '/assets/*',
  '  Cache-Control: public, max-age=86400, stale-while-revalidate=604800',
  ''
].join('\n'));

console.log(`dist-statis/: ${files.size} berkas, ${(bytes / 1048576).toFixed(1)} MB`);
