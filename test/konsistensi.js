'use strict';
/*
 * Pemeriksa konsistensi angka kunci antara kode dan dokumen (ide #10 DOKUMENTASI.md).
 * Sumber kebenaran adalah kode: skor maks. dihitung dari missions.js (tantangan × 30 + segel × 6),
 * MIN_REASON/MIN_CONTRIBUTION/SEAL_POINTS dari game.js & server.js, batas gizi dari pjbl-data.js (`limits`).
 * Lalu setiap dokumen Markdown proyek (kecuali log keputusan lama) diperiksa: angka yang menyebut hal yang sama
 * harus sama dengan kode. Baris catatan perubahan "lama → baru" boleh menyebut angka lama asal angka baru ikut ada.
 *
 * Jalankan: node test/konsistensi.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let failures = 0;
const ok = (cond, label, extra = []) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) { failures += 1; extra.slice(0, 20).forEach((x) => console.log(`    ↳ ${x}`)); }
};
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const loadBrowser = (...files) => {
  const sb = { window: {} };
  vm.createContext(sb);
  files.forEach((f) => vm.runInContext(read(f), sb));
  return sb.window;
};
const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const idn = (n) => String(n).replace('.', ','); // 19.5 → "19,5"
const constOf = (src, name) => {
  const m = new RegExp(`const ${name} = (\\d+)`).exec(src);
  return m ? Number(m[1]) : null;
};

// ---------- Angka dari kode ----------
const game = read('game.js');
const server = read('server.js');
const MISSIONS = loadBrowser('missions.js').NUTRANTARA_MISSIONS;
const PJ = loadBrowser('pjbl-data.js').NUTRANTARA_PJBL;
const L = PJ.pos6 ? PJ.pos6.limits : (Object.values(PJ).find((v) => v && v.limits) || {}).limits;

const MIN_REASON = constOf(game, 'MIN_REASON');
const SEAL = constOf(game, 'SEAL_POINTS');
const CORRECT = (() => {
  const m = /function awardForAttempt[^{]*\{\s*return Math\.max\(\d+, (\d+) -/.exec(game);
  return m ? Number(m[1]) : null;
})();
const MAX = MISSIONS.reduce((n, m) => n + (m.type === 'analysis' ? m.challenges.length * CORRECT : 0) + SEAL, 0);

ok(MIN_REASON === constOf(server, 'MIN_REASON'), `MIN_REASON sama di game.js & server.js (${MIN_REASON})`);
ok(SEAL === constOf(server, 'SEAL_POINTS'), `SEAL_POINTS sama di game.js & server.js (${SEAL})`);
ok(
  CORRECT === 30 && /const awardForAttempt = \(attempts\) => Math\.max\(10, 30 -/.test(server),
  'poin jawaban benar 30 di game.js & server.js'
);
const MIN_CONTRIB = constOf(server, 'MIN_CONTRIBUTION');
ok(
  MIN_CONTRIB !== null && new RegExp(`contribution\\.trim\\(\\)\\.length < ${MIN_CONTRIB}\\b`).test(game),
  `kontribusi refleksi Pos 6 minimal ${MIN_CONTRIB} karakter di game.js & server.js`
);
ok(MAX === 420, `skor ekspedisi maks. dari missions.js = ${MAX} (harus 420)`);
ok(
  Boolean(L) && L.energyMin === 630 && L.energyMax === 795,
  `batas energi makan siang di pjbl-data.js = ${L && L.energyMin}–${L && L.energyMax} kkal`
);

// Teks aturan/menu di pjbl-data.js harus memakai angka limits yang sama.
const pjSrc = read('pjbl-data.js');
const pjRanges = [
  ...pjSrc.matchAll(/(\d{3})\s*[–-]\s*(\d{3})\s*kkal/g)
].filter((m) => Number(m[1]) !== L.energyMin || Number(m[2]) !== L.energyMax);
ok(!pjRanges.length, 'teks pjbl-data.js menyebut rentang energi yang sama dengan limits', pjRanges.map((m) => m[0]));
const pjProt = [...pjSrc.matchAll(/(\d{2},\d) g/g)].map((m) => m[1]).filter((v) => /protein/i.test(pjSrc) && ![
  idn(L.proteinSiswi),
  idn(L.proteinSiswa)
].includes(v));
ok(
  !pjProt.length || pjProt.every((v) => !new RegExp(`[Pp]rotein[^'"\\n]{0,40}${v} g`).test(pjSrc)),
  `teks protein pjbl-data.js = ${idn(L.proteinSiswi)} g / ${idn(L.proteinSiswa)} g`
);

// ---------- Dokumen ----------
// MEMORY.md dan docs/arsitektur/kajian adalah log/kajian lama yang sengaja menyimpan angka saat itu.
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'anthropic-skills',
  'blender-skills',
  'ui-ux-pro-max-skill',
  'ponytail',
  'vendor',
  'data',
  'kajian',
  'demo'
]);
const SKIP_FILES = new Set(['MEMORY.md']);
const docs = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(rel);
    } else if (e.name.endsWith('.md') && !SKIP_FILES.has(e.name)) docs.push(rel);
  }
})('');

const bad = { energy: [], protein: [], reason: [], max: [] };
const energyNow = `${L.energyMin}–${L.energyMax}`;
for (const file of docs) {
  read(file).split('\n').forEach((line, i) => {
    const at = `${file.replace(/\\/g, '/')}:${i + 1}`;
    const changelog = /→/.test(line);
    // Rentang energi makan siang (kkal).
    for (const m of line.matchAll(/(\d{3})\s*[–-]\s*(\d{3})\s*kkal/g)) {
      if ((Number(m[1]) !== L.energyMin || Number(m[2]) !== L.energyMax)
          && !(changelog && line.includes(energyNow))) bad.energy.push(`${at}: "${m[0]}"`);
    }
    // Ambang energi tunggal ("ambang 615", "minimal 615 kkal").
    for (const m of line.matchAll(/(?:ambang|batas bawah|minimal)\s*(?:energi\s*)?(\d{3})\b/gi)) {
      if (Number(m[1]) !== L.energyMin
          && /kkal|energi|menu|ambang/i.test(line)
          && !(changelog && line.includes(energyNow))) bad.energy.push(`${at}: "${m[0]}"`);
    }
    // Protein makan siang: hanya ambang/target ("≥ 19,5 g", "minimal 22,5 g"), bukan isi menu contoh di soal.
    for (const m of line.matchAll(/protein[^.\n|]{0,40}?(?:minimal|min\.|≥|>=)\s*\*{0,2}(\d{2}(?:,\d)?)\s*g\b/gi)) {
      const v = num(m[1]);
      if (v >= 15 && v <= 30 && ![
        L.proteinSiswi,
        L.proteinSiswa
      ].includes(v) && !changelog && /makan siang|siswi|siswa|menu/i.test(line)) bad.protein.push(`${at}: "${m[0]}"`);
    }
    // Panjang alasan segel.
    for (const m of line.matchAll(/alasan[^.\n|]{0,60}?(?:minimal|min\.|≥|>=)\s*(\d+)\s*karakter/gi)) {
      if (Number(m[1]) !== MIN_REASON && !changelog) bad.reason.push(`${at}: "${m[0]}"`);
    }
    // Skor ekspedisi maksimum.
    for (const m of line.matchAll(
      /(?:skor ekspedisi|ekspedisi)[^.\n|]{0,30}?(?:maks(?:imum|\.)?|dari)\s*(\d{3})\b|(?:maks(?:imum|\.)?)\s*(\d{3})\s*(?:poin)?\s*(?:\)|,)?\s*(?:ekspedisi)/gi
    )) {
      const v = Number(m[1] || m[2]);
      if (v !== MAX && !changelog) bad.max.push(`${at}: "${m[0]}"`);
    }
  });
}
ok(!bad.max.length, `dokumen: skor ekspedisi maks. = ${MAX}`, bad.max);
ok(!bad.energy.length, `dokumen: energi makan siang = ${energyNow} kkal`, bad.energy);
ok(
  !bad.protein.length,
  `dokumen: protein makan siang = ${idn(L.proteinSiswi)} g (siswi) / ${idn(L.proteinSiswa)} g (siswa)`,
  bad.protein
);
ok(!bad.reason.length, `dokumen: alasan segel minimal ${MIN_REASON} karakter`, bad.reason);

console.log(`\n${docs.length} dokumen diperiksa`);
console.log(failures ? `${failures} pemeriksaan konsistensi gagal` : 'Semua angka kunci konsisten');
process.exit(failures ? 1 : 0);
