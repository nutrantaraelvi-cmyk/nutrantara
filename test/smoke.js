'use strict';
/* Uji asap server kelas: akun, dua pemain, pulau, dan admin. Jalankan: npm test */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const vm = require('vm');
const WebSocket = require('ws');

const PORT = 3999;
const PIN = '246810';
const ROOT = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrantara-test-'));
// Google tiruan untuk "Masuk dengan Google": endpoint token membalas id_token untuk kode `kode-<sub>`.
const GPORT = 3998;
const fakeGoogle = require('http').createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const q = new URLSearchParams(body);
    const sub = (/^kode-(\w+)$/.exec(String(q.get('code') || '')) || [])[1];
    const ok = req.url === '/token' && sub && q.get('client_id') === 'uji-klien' && q.get('client_secret') === 'uji-rahasia';
    const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const idToken = `${part({ alg: 'none' })}.${part({ iss: 'https://accounts.google.com', aud: 'uji-klien', sub, email: `${sub}@contoh.sch.id`, email_verified: true, exp: Math.floor(Date.now() / 1000) + 600 })}.x`;
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? { id_token: idToken } : { error: 'invalid_grant' }));
  });
}).listen(GPORT);
// PostHog tiruan: mengumpulkan isi setiap /batch/ yang dikirim server.
const HPORT = 3997;
const posthogBodies = [];
const sheetsBodies = [];
const fakePosthog = require('http').createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/batch/') posthogBodies.push(body);
    // Apps Script tiruan untuk "Nilai ke Google Sheets": menjawab seperti kode dari panel guru.
    if (req.url === '/sheets') {
      sheetsBodies.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, n: (JSON.parse(body).rows || []).length }));
    }
    res.writeHead(200); res.end('{}');
  });
}).listen(HPORT);
const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
  env: {
    ...process.env,
    PORT: String(PORT),
    NUTRANTARA_ADMIN_PIN: PIN,
    NUTRANTARA_DATA_DIR: dataDir,
    NUTRANTARA_DUEL_REVEAL_MS: '150',
    GOOGLE_CLIENT_ID: 'uji-klien',
    GOOGLE_CLIENT_SECRET: 'uji-rahasia',
    PUBLIC_URL: `http://localhost:${PORT}`,
    NUTRANTARA_GOOGLE_TOKEN_URL: `http://localhost:${GPORT}/token`,
    POSTHOG_KEY: 'phc_uji',
    POSTHOG_HOST: `http://localhost:${HPORT}`,
    NUTRANTARA_ANALYTICS_FLUSH_MS: '200',
    NUTRANTARA_SHEETS_URL: `http://localhost:${HPORT}/sheets`,
    NUTRANTARA_SHEETS_FLUSH_MS: '200'
  },
  stdio: ['ignore', 'pipe', 'inherit']
});

let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadBrowser = (file) => {
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sb);
  return sb.window;
};
const MISSIONS = loadBrowser('missions.js').NUTRANTARA_MISSIONS;
const TEAMDEF = loadBrowser('missions.js').NUTRANTARA_TEAM;
const W = loadBrowser('world-data.js').NUTRANTARA_WORLD;
const SHOP = loadBrowser('shop-data.js').NUTRANTARA_SHOP;
const PJ = (() => {
  const sb = { window: {} };
  vm.createContext(sb);
  ['pjbl-data.js', 'pjbl-core.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb));
  return sb.window.NUTRANTARA_PJBL_CORE;
})();

// ---------- PjBL POS 1–6: logika bersama (tanpa server) ----------
(() => {
  const P = PJ.data;
  ok(P.pos.length === 5 && P.pos.every((p) => p.questions.length === 10), 'PjBL: 50 soal analisis POS 1–5');
  ok(
    P.pos.map((p) => p.questions.map((q) => q.key.toUpperCase()).join('')).join(' ') === 'CADCADBCAD CADBCADBCA BDACBADCBD CABDACBDAC DBACDBACDB',
    'PjBL: kunci jawaban sama dengan rekap dokumen'
  );
  const g = PJ.freshGroup();
  const m = PJ.freshMine();
  const ctx = { mine: m, group: g, actor: { id: 'x', alias: 'Uji' }, waiting: () => [] };
  ok(!PJ.apply(ctx, { action: 'pick', q: 'p2q1', r: 'c' }).ok, 'PjBL: POS 2 terkunci sebelum POS 1 selesai');
  ok(!PJ.apply(ctx, { action: 'lock', q: 'p1q1', r: 'c' }).ok, 'PjBL: kunci kelompok butuh pilihan individu dulu');
  // 6 soal benar di percobaan 1 (60), 2 soal benar di percobaan 2 (10), 2 soal salah dua kali (0) → 70.
  P.pos[0].questions.forEach((q, i) => {
    const wrong = q.options.find((o) => o.id !== q.key).id;
    const wrong2 = q.options.filter((o) => o.id !== q.key)[1].id;
    const seq = i < 6 ? [q.key] : i < 8 ? [wrong, q.key] : [wrong, wrong2];
    seq.forEach((r) => {
      PJ.apply(ctx, { action: 'pick', q: q.id, r });
      PJ.apply(ctx, { action: 'lock', q: q.id, r });
    });
  });
  const s1 = PJ.posScore(g, 1);
  ok(s1.points === 70 && s1.complete && s1.passed && PJ.unlocked(g, 2), 'PjBL: skor 10/5/0, 70 poin membuka POS 2');
  ok(!PJ.apply(ctx, {
    action: 'lock',
    q: 'p1q1',
    r: 'a'
  }).ok, 'PjBL: soal yang sudah terkunci tidak bisa dijawab ulang');
  const g2 = PJ.normGroup(JSON.parse(JSON.stringify(g)));
  const q10 = P.pos[0].questions[9];
  g2.answers[q10.id] = PJ.grade(q10, [
    { r: q10.options.find((o) => o.id !== q10.key).id },
    { r: q10.options.filter((o) => o.id !== q10.key)[1].id }
  ]);
  const q1 = P.pos[0].questions[0];
  g2.answers[q1.id] = PJ.grade(q1, [
    { r: q1.options.find((o) => o.id !== q1.key).id },
    { r: q1.key }
  ]); // 60 + 5 → 65 poin
  ok(PJ.posScore(g2, 1).points === 65 && !PJ.unlocked(g2, 2), 'PjBL: skor < 70 belum membuka POS 2');
  const ctx2 = { mine: m, group: g2, actor: { id: 'x', alias: 'Uji' }, waiting: () => [] };
  PJ.posScore(g2, 1).missed.forEach((id) => PJ.apply(ctx2, { action: 'reread', q: id }));
  ok(PJ.unlocked(g2, 2), 'PjBL: membaca ulang feedback semua soal yang salah membuka POS 2');
  const hacked = PJ.normGroup({ answers: { p1q1: { tries: [{ r: 'a' }, { r: 'b' }, { r: 'c' }], points: 10 } } });
  ok(
    hacked.answers.p1q1.points === 0 && hacked.answers.p1q1.done,
    'PjBL: percobaan ketiga dan klaim poin dari klien diabaikan'
  );
  const order = PJ.optionOrder('uji', 'p1q1');
  ok(
    order.slice().sort().join('') === 'abcd' && PJ.optionOrder('uji', 'p1q1').join() === order.join(),
    'PjBL: urutan pilihan diacak tetap per siswa'
  );
  ok(
    !/[{}]/.test(PJ.feedbackText(P.pos[0].questions[0].wrong, order)),
    'PjBL: penanda huruf di feedback diganti huruf tampilan'
  );
  const ex = P.pos6.example;
  const menu = PJ.normMenu({
    items: ex.items,
    snack: ex.snack,
    allergens: ['ikan', 'kedelai'],
    licensed: true,
    name: 'Piring Nara Nusantara',
    reason: 'Menu tanpa minuman manis menurunkan gula yang di POS 1 mencapai 50 g, dan ada sayur serta buah.'
  });
  ok(PJ.validateMenu(menu).allOk, 'PjBL: contoh prototype menu acuan guru lolos 10 kriteria');
  const bad = PJ.normMenu({ items: [{ card: 'mi-instan' }, { card: 'ayam-tepung' }, { card: 'minuman-kemasan' }] });
  const vb = PJ.validateMenu(bad);
  ok(!vb.allOk && [
    'lengkap',
    'gula',
    'natrium',
    'harga',
    'lemak'
  ].every((id) => !vb.checks.find((c) => c.id === id).ok), 'PjBL: menu kantin lama gagal kriteria gizi dan harga');
  const fried = PJ.validateMenu(PJ.normMenu({
    ...menu,
    items: menu.items.map((it) => (it.card === 'pepes-ikan' ? { ...it, method: 'goreng' } : it))
  })).totals;
  ok(fried.fat > PJ.validateMenu(menu).totals.fat, 'PjBL: cara olah goreng menambah lemak');
  // Rekap guru: prototype menu PjBL POS 6 masuk lembar Menu PjBL (dan PDF Menu Juara) dengan gizi, kriteria, rubrik, refleksi.
  const RK = (() => {
    const sb = { window: {} };
    vm.createContext(sb);
    ['menu-core.js', 'rekap-core.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb));
    return sb.window.NUTRANTARA_REKAP;
  })();
  const pres = { ...menu, by: 'Penjelajah07', at: '2026-12-08T03:00:00.000Z' };
  const rk = RK.build(
    { at: '2026-12-08T03:00:00.000Z', players: [{ id: 'x1', alias: 'Penjelajah07', team: 'AB12CD', progress: { posts: {} }, pjblGroup: { menu: pres, presented: { by: 'Penjelajah07', at: pres.at, name: pres.name }, rubric: { gizi: 3 } }, pjblMine: { reflect: { 0: { text: 'Gula turun dari 50 g menjadi 6 g.', fb: 'good' } } } }] },
    { missions: MISSIONS, pjbl: PJ, kampung: null, boss: [], defsFor: (m) => m.challenges || [], points: 30, seal: 20 }
  );
  const mp = rk.menuPjbl[0];
  const vt = PJ.validateMenu(menu).totals;
  ok(rk.menuPjbl.length === 1 && mp.menu === 'Piring Nara Nusantara' && mp.status === 'Disajikan' && mp.energi === vt.energy && mp.harga === vt.price && mp.kriteria === '10/10' && mp.isi.length === menu.items.length, 'Rekap: prototype menu PjBL POS 6 lengkap dengan gizi, harga, dan 10 kriteria');
  ok(mp.rubrik.find((r) => r.nama === PJ.data.pos6.rubric.find((x) => x.id === 'gizi').name).sumber === 'guru' && mp.refleksi.length === 1 && mp.refleksi[0].a.includes('50 g'), 'Rekap: rubrik guru diutamakan, refleksi PjBL ikut');
  // Kartu menu siswa (play.html): Dapur Juara + menu PjBL regu dalam satu PDF, tata letak sama dengan rekap guru.
  const sbPdf = { window: {} };
  vm.createContext(sbPdf);
  ['pjbl-data.js', 'pjbl-core.js', 'menu-core.js', 'pdf-mini.js', 'menu-pdf.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sbPdf));
  const MP = sbPdf.window.NutraMenuPdf;
  const proj = MISSIONS.find((m) => m.type === 'project');
  const post6 = { sealed: true, initial: { menuName: 'Nasi Jagung (Pepes)', savedAt: pres.at, ingredients: [{ name: 'Jagung', grams: '150', energy: '100', protein: '3,4', fiber: '2' }] }, reflection: { learned: 'Porsi penting.\nSumber data juga.', contribution: 'Menghitung.' } };
  const own = Buffer.from(MP.forStudent({ alias: 'Penjelajah07', regu: 'AB12CD', members: ['Penjelajah07', 'TimTempe'], post6, project: proj, pjblGroup: { menu: pres }, pjblMine: {} })).toString('latin1');
  ok(own.startsWith('%PDF-1.4') && /\/Count 2\b/.test(own) && own.includes('(A1. Nasi Jagung \\(Pepes\\)) Tj') && own.includes('(B1. Piring Nara Nusantara) Tj') && own.includes('Regu AB12CD: Penjelajah07, TimTempe') && own.includes('(Sumber data juga.) Tj'), 'Kartu menu siswa: PDF 2 halaman berisi Menu Juara & menu PjBL regu');
  ok(MP.forStudent({ alias: 'Baru', post6: {}, project: proj, pjblGroup: {}, pjblMine: {} }) === null, 'Kartu menu siswa: tanpa menu tersimpan tidak ada PDF');
  ok(
    PJ.reflectFeedback(
      0,
      'Menu kami menurunkan gula dari 50 g menjadi 6 g per hari.'
    ) === 'good' && PJ.reflectFeedback(0, 'Menu kami sehat dan enak sekali rasanya.') === 'fix',
    'PjBL: umpan balik refleksi membedakan jawaban berbukti'
  );
})();

// ---------- Excel mini untuk Rekap Jawaban guru (1.7) ----------
(() => {
  const sb = { window: {}, TextEncoder };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'xlsx.js'), 'utf8'), sb);
  const XL = sb.window.NutraXlsx;
  const book = Buffer.from(XL.build([
    { name: 'Uji: [1]', cols: [{ h: 'Siswa' }, { h: 'Isi', wrap: true }], rows: [['Ana', '=1+1 <b>'], ['Budi', 30]] }
  ]));
  const text = book.toString('utf8');
  ok(
    XL.crc32(Buffer.from('123456789')) === 0xcbf43926
        && book.readUInt32LE(0) === 0x04034b50
        && book.readUInt32LE(book.length - 22) === 0x06054b50
        && book.readUInt16LE(book.length - 12) === 6,
    'Excel: berkas ZIP sah (CRC-32, 6 bagian SpreadsheetML)'
  );
  ok(
    text.includes('t="inlineStr" s="2"><is><t xml:space="preserve">=1+1 &lt;b&gt;</t>')
        && !text.includes('<f>')
        && text.includes('<v>30</v>')
        && text.includes('name="Uji   1"')
        && text.includes('<autoFilter ref="A1:B3"/>'),
    'Excel: teks siswa tetap teks (bukan rumus), angka tetap angka, nama lembar aman, filter otomatis'
  );
})();

// ---------- Berkas hasil & penilaian ulang untuk hosting statis (2.3, nilai-core.js) ----------
(() => {
  const N = loadBrowser('nilai-core.js').NUTRANTARA_NILAI;
  const m1 = MISSIONS.find((m) => m.id === 1);
  const defs = N.challengesFor(m1, { variant: 3 }, []);
  const progress = {
    posts: {
      1: {
        variant: 3, sealed: true, reason: 'Bukti dari dua menu menunjukkan perbedaan gizi.',
        challenges: [
          { complete: true, correct: true, points: 30, response: defs[0].correct },
          { complete: true, correct: true, points: 30, response: null }
        ]
      },
      2: { sealed: true, reason: 'x', challenges: [] }
    }
  };
  const r = N.validateProgress(progress, MISSIONS);
  ok(
    r.score === 30 && r.seals === 0 && progress.posts[1].challenges[1].complete === false
        && r.flags.some((f) => /tanpa jawaban/.test(f)) && r.flags.some((f) => /Pos 2: segel tidak memenuhi/.test(f)),
    'Nilai: kunci varian siswa dipakai, klaim benar tanpa jawaban & segel tak sah dibatalkan'
  );
  const file = { game: 'NUTRANTARA', alias: 'Ana', progress: { b: 1, a: [1, { y: 2, x: undefined }] } };
  file.seal = N.fileSeal(file);
  const reordered = { seal: file.seal, progress: { a: [1, { y: 2 }], b: 1 }, alias: 'Ana', game: 'NUTRANTARA' };
  ok(
    /^[0-9a-f]{28}$/.test(file.seal) && N.fileSeal(JSON.parse(JSON.stringify(file))) === file.seal
        && N.fileSeal(reordered) === file.seal && N.fileSeal({ ...file, alias: 'Budi' }) !== file.seal,
    'Berkas hasil: segel tetap setelah JSON & urutan kunci berubah, berubah bila isi diedit'
  );
})();

// ---------- PDF mini untuk Rekap Menu Juara (2.2) ----------
(() => {
  const sb = { window: {} };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'pdf-mini.js'), 'utf8'), sb);
  const PDF = sb.window.NutraPdf;
  const doc = PDF.create({ title: 'Uji (menu)', footer: 'kaki' });
  doc.band('Nasi Jagung — Ikan 🐟');
  for (let i = 0; i < 80; i += 1) doc.row([
    `Bahan ${i}`,
    'tempe goreng dengan nama yang sangat panjang sekali sampai harus dibungkus',
    '30 g'
  ], [120, 200, 60]);
  const buf = Buffer.from(doc.build());
  const text = buf.toString('latin1');
  const xref = Number(/startxref\n(\d+)/.exec(text)[1]);
  const objOk = [
    ...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)
  ].every((m, i) => text.startsWith(`${i + 1} 0 obj`, Number(m[1])));
  ok(
    text.startsWith('%PDF-1.4') && text.trimEnd().endsWith('%%EOF') && text.startsWith(
      'xref',
      xref
    ) && objOk && /\/Count ([2-9]|\d\d)/.test(text),
    'PDF: berkas sah (xref menunjuk tiap objek), halaman berganti otomatis'
  );
  ok(
    text.includes('(Nasi Jagung \x97 Ikan ) Tj') && text.includes('/Title (Uji \\(menu\\))') && PDF.wrap(
      'a b c d e f',
      20,
      10
    ).length > 1 && PDF.ansi('baris 1\r\nbaris 2') === 'baris 1\nbaris 2',
    'PDF: huruf WinAnsi, emoji dibuang, kurung di-escape, baris baru dipertahankan, teks dibungkus'
  );
})();

function client() {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    inbox.push(msg);
    waiters.slice().forEach((w) => {
      if (w.pred(msg)) { waiters.splice(waiters.indexOf(w), 1); inbox.splice(inbox.indexOf(msg), 1); w.resolve(msg); }
    });
  });
  return {
    ws,
    send: (m) => ws.send(JSON.stringify(m)),
    wait: (pred, ms = 3000) => new Promise((resolve, reject) => {
      const found = inbox.find(pred);
      if (found) { inbox.splice(inbox.indexOf(found), 1); return resolve(found); }
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => {
        if (waiters.includes(w)) { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`timeout menunggu pesan`)); }
      }, ms);
    }),
    // Buang pesan lama di kotak masuk agar wait() berikutnya hanya melihat pesan baru.
    drain: (pred) => { for (let i = inbox.length - 1; i >= 0; i--) if (pred(inbox[i])) inbox.splice(i, 1); },
    open: () => new Promise((r) => ws.once('open', r))
  };
}

const type = (t) => (m) => m.type === t;

function api(route, data, token) {
  return fetch(`http://localhost:${PORT}/api/${route}`, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: data ? JSON.stringify(data) : undefined
  }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
}

function fakeState(overrides) {
  const correct = MISSIONS[0].challenges.map((c) => c.correct);
  return {
    schemaVersion: 2, alias: 'x', activePos: 1, updatedAt: new Date().toISOString(),
    posts: {
      1: {
        started: true,
        sealed: true,
        reason: 'Energi sama tetapi protein dan serat berbeda.',
        challenges: correct.map((r) => ({ complete: true, attempts: 1, response: r, log: [] }))
      },
      ...overrides
    }
  };
}

async function adminProbe() {
  const probe = client();
  await probe.open();
  probe.send({ type: 'admin-auth', pin: PIN });
  const snap = await probe.wait(type('admin-state'));
  probe.ws.close();
  return snap;
}

(async () => {
  await new Promise((r) => server.stdout.on('data', (d) => { if (String(d).includes('PIN')) r(); }));
  try {
    // ---------- Halaman ----------
    const html = await fetch(`http://localhost:${PORT}/`).then((r) => r.text());
    ok(html.includes('hero-canvas'), 'landing page disajikan di /');
    ok(html.includes('id="splash"') && html.includes('splash.js'), 'beranda memuat layar muat utama');
    const splashAssets = await Promise.all([
      '/splash.js',
      '/assets/layar-muat.webp',
      '/assets/layar-muat-960.webp'
    ].map((p) => fetch(`http://localhost:${PORT}${p}`)));
    ok(splashAssets.every((r) => r.ok), 'skrip & ilustrasi layar muat disajikan server');
    const play = await fetch(`http://localhost:${PORT}/play`).then((r) => r.text());
    ok(play.includes('world3d.js') && play.includes('app.js'), 'halaman game disajikan di /play');
    // Semua modul ES yang diimpor halaman (termasuk terrain.js & weather.js sejak 1.1) harus ada di whitelist STATIC.
    const modules = new Set(); const queue = ['app.js', 'world3d.js', 'landing.js', 'shop.js'];
    while (queue.length) {
      const file = queue.shift();
      if (modules.has(file)) continue;
      modules.add(file);
      for (const m of fs.readFileSync(
        path.join(__dirname, '..', file),
        'utf8'
      ).matchAll(/from '\.\/([\w./-]+\.js)'/g)) if (!m[1].startsWith('vendor/')) queue.push(m[1]);
    }
    const served = await Promise.all([...modules].map(async (f) => [
      f,
      (await fetch(`http://localhost:${PORT}/${f}`)).ok
    ]));
    ok(
      served.every(([, s]) => s)
          && modules.has('terrain.js')
          && modules.has('weather.js')
          && modules.has('fashion.js')
          && (await fetch(`http://localhost:${PORT}/shop-data.js`)).ok,
      `semua modul halaman disajikan server (${served.filter(([, s]) => !s).map(([f]) => f).join(', ')
          || `${served.length} modul`})`
    );
    // Semua skrip biasa di play.html (termasuk music-data.js & music.js sejak 1.7) juga harus ada di STATIC.
    const classic = [...play.matchAll(/<script src="([\w.-]+\.js)" defer>/g)].map((m) => m[1]);
    const classicOk = await Promise.all(classic.map(async (f) => (await fetch(`http://localhost:${PORT}/${f}`)).ok));
    ok(
      classic.includes('music.js') && classicOk.every(Boolean),
      `semua skrip biasa halaman game disajikan (${classic.length})`
    );
    // Musik latar: tiap lagu punya 4 birama A/B × 8 ketukan, akor per birama, nada sah untuk tangga nadanya.
    const MU = loadBrowser('music-data.js').NUTRANTARA_MUSIC;
    const badSong = Object.entries(MU.THEMES).filter(([, t]) => {
      const five = MU.SCALES[t.scale].cents.length === 5;
      return ['A', 'B'].some((L) => {
        const bars = t[L].split('|').map((x) => x.trim().split(/\s+/));
        return bars.length !== MU.BARS || bars.some(
          (b) => b.length !== 8 || b.some((k) => !/^([1-7]['',]*|-|\.)$/.test(k) || (five && /^[47]/.test(k)))
        ) || t.chords[L].length !== MU.BARS;
      });
    }).map(([id]) => id);
    ok(badSong.length === 0 && W.islands.every((i) => MU.THEMES[`pulau-${i.id}`]) && [
      'menu',
      'lobi',
      'peta',
      'butik',
      'arsip',
      'pjbl',
      'bos'
    ].every((id) => MU.THEMES[id]), `musik: lagu tiap pulau & fitur lengkap dan sah (${badSong.join(', ')
        || Object.keys(MU.THEMES).length + ' lagu'})`);
    const three = await fetch(`http://localhost:${PORT}/vendor/three/three.module.min.js`);
    ok(three.ok && three.headers.get('cache-control').includes('max-age'), 'Three.js lokal disajikan dengan cache');
    ok((await fetch(`http://localhost:${PORT}/server.js`)).status === 404, 'berkas server tidak dapat diunduh');
    const health = await fetch(`http://localhost:${PORT}/health`).then((r) => r.json());
    ok(health.ok === true && health.storage === true, '/health melaporkan folder data bisa ditulis');
    ok(
      typeof health.accounts === 'number' && typeof health.uptime === 'number' && 'lastSave' in health,
      '/health melaporkan metrik penyimpanan'
    );

    // ---------- Akun ----------
    const regA = await api('register', { username: 'Penjelajah07', password: 'rahasia123', color: '#ffd17c' });
    ok(regA.status === 201 && regA.token && regA.user.color === '#ffd17c', 'daftar akun baru');
    ok((await api('register', {
      username: 'penjelajah07',
      password: 'lainnya123'
    })).status === 409, 'nama pengguna ganda ditolak');
    ok((await api('register', {
      username: 'Nama Lengkap Saya',
      password: 'x'
    })).status === 400, 'nama pengguna/kata sandi tidak valid ditolak');
    ok((await api('login', {
      username: 'Penjelajah07',
      password: 'salah'
    })).status === 401, 'kata sandi salah ditolak');
    const logA = await api('login', { username: 'PENJELAJAH07', password: 'rahasia123' });
    ok(logA.status === 200 && Boolean(logA.token), 'masuk dengan kata sandi benar');
    ok((await api('me', null, logA.token)).user.username === 'Penjelajah07', '/api/me mengenali sesi');
    const regB = await api('register', { username: 'TimTempe', password: 'tempe12345' });

    const bad = client(); await bad.open();
    bad.send({ type: 'join', session: 'token-palsu-yang-cukup-panjang-123' });
    ok((await bad.wait(type('error'))).code === 'auth', 'sesi palsu ditolak');
    bad.ws.close();

    // ---------- Lobi & pulau ----------
    const a = client(); await a.open();
    a.send({ type: 'join', session: logA.token });
    const wa = await a.wait(type('welcome'));
    ok(wa.you.alias === 'Penjelajah07' && wa.you.zone === 'lobby', 'pemain A masuk lobi');

    const b = client(); await b.open();
    b.send({ type: 'join', session: regB.token });
    const wb = await b.wait(type('welcome'));
    ok(wb.players.some((p) => p.alias === 'Penjelajah07'), 'pemain B melihat pemain A');

    a.send({ type: 'spawn', island: 3 });
    ok((await a.wait(type('spawn-denied'))).island === 3, 'terjun ke pulau terkunci ditolak');
    a.send({ type: 'spawn', island: 1 });
    const sp = await a.wait(type('spawned'));
    ok(sp.island === 1 && W.islandAt(sp.x, sp.y) === 1, 'terjun ke Pulau Pos 1');
    ok(
      W.islands.length === 13 && W.islands.filter((i) => i.kind === 'wild').every((i) => W.allowedIslands(
        [],
        []
      ).has(i.id)),
      'pulau jelajah selalu terbuka'
    );
    // Tata letak 2.0 (mengikuti peta): kawasan jelajah berada di pulau pusat, jalur cahaya Pos 1 → 6 tersambung.
    const zonesOk = W.islands.filter((i) => i.kind === 'wild').every((z) => z.zone && W.islandAt(
      z.cx,
      z.cy
    ) === z.id && W.parentOf(z.id) === 0
      && W.islandAt(z.cx + z.rx + 30, z.cy) === 0 && W.islandAt(z.cx, z.cy + z.ry + 30) === 0);
    ok(zonesOk, 'kawasan jelajah 7–12 berada di dalam pulau pusat Alun-alun');
    ok(
      W.bridges.every((br) => Math.hypot(br.a[0] - br.b[0], br.a[1] - br.b[1]) < 1100),
      'semua jembatan cahaya ≤ 110 m'
    );
    const routeOk = W.routes.length === 6 && W.routes.every((r, k) => {
      const st = (id) => W.stations.find((s) => s.id === id);
      const first = r.pts[0]; const last = r.pts[r.pts.length - 1];
      const startOk = k === 0 ? W.islandAt(first[0], first[1]) === 0 : first[0] === st(k).x && first[1] === st(k).y;
      const endOk = last[0] === st(k + 1).x && last[1] === st(k + 1).y;
      // tiap ruas berada di daratan atau jembatan (titik sampel tidak digeser oleh clamp)
      const onLand = r.pts.slice(1).every((p, i) => [0.25, 0.5, 0.75].every((t) => {
        const x = r.pts[i][0] + (p[0] - r.pts[i][0]) * t; const y = r.pts[i][1] + (p[1] - r.pts[i][1]) * t;
        const c = W.clamp(x, y); return Math.hypot(c.x - x, c.y - y) < 2;
      }));
      return startOk && endOk && onLand;
    });
    ok(routeOk, 'jalur cahaya Pos 1 → 6 tersambung lewat daratan dan jembatan');
    b.send({ type: 'spawn', island: 1 });
    await b.wait(type('spawned'));

    a.send({ type: 'move', x: sp.x + 30, y: sp.y });
    const pos = await b.wait((m) => m.type === 'positions' && m.list.some(([
      id,
      x
    ]) => id === wa.you.id && x > sp.x + 20));
    ok(pos.list.find(([id]) => id === wa.you.id)[6] === 1, 'gerak A tersiar ke B (zona dunia)');

    // Coba berjalan ke timur menyeberangi celah ke Wilayah Pos 3 yang masih terkunci (tanpa jembatan di jalur ini).
    const pos3 = W.islands.find((i) => i.id === 3);
    ok(
      W.islands.find((i) => i.id === 1).rx * 0.2 >= 1000 && pos3.rx * 0.2 >= 1000,
      'wilayah pos dunia terbuka berukuran ±1000 × 650 m'
    );
    let cur = { x: sp.x + 30, y: sp.y };
    const steps = Math.ceil((pos3.cx - cur.x) / 58);
    for (let i = 0; i < steps; i += 1) {
      cur = { x: cur.x + 58, y: cur.y };
      a.send({ type: 'move', x: cur.x, y: cur.y });
      await sleep(30);
    } // di bawah batas ~40 pesan/detik
    await sleep(1100); // tunggu jatah pesan per detik pulih
    const meA = (await adminProbe()).players.find((p) => p.alias === 'Penjelajah07');
    ok(
      W.islandAt(meA.x, meA.y) === 1 && meA.x > sp.x + 3000 && Math.abs(W.clamp(
        meA.x,
        meA.y,
        W.allowedIslands([], [1])
      ).x - meA.x) < 2,
      'pemain bisa menjelajah wilayah pos tetapi tidak bisa berjalan ke pos yang belum terbuka'
    );

    a.send({ type: 'emote', emote: 'wave' });
    ok((await b.wait(type('emote'))).emote === 'wave', 'emote tersiar');

    // Regu mabar: kode undangan, gabung, terjun ke teman, keluar.
    a.send({ type: 'party', action: 'create' });
    const partyA = (await a.wait((m) => m.type === 'party' && m.party)).party;
    ok(
      /^[A-HJ-NP-Z2-9]{6}$/.test(partyA.code) && partyA.members.length === 1,
      'membuat regu memberi kode undangan 6 karakter'
    );
    b.send({ type: 'party', action: 'join', code: 'ZZZZZZ' });
    ok(/tidak ditemukan/.test((await b.wait(type('party-error'))).message), 'kode regu salah ditolak');
    b.send({ type: 'party', action: 'join', code: partyA.code.toLowerCase() });
    ok(
      (await b.wait((m) => m.type === 'party' && m.party && m.party.members.length === 2)).party.code === partyA.code,
      'teman bergabung dengan kode undangan'
    );
    ok((await b.wait(type('notice'))).message.includes(partyA.code), 'pemberitahuan bergabung regu');
    ok(
      (await a.wait((m) => m.type === 'party'
          && m.party
          && m.party.members.length === 2)).party.members.some((m) => m.alias === 'TimTempe'),
      'pembuat regu melihat anggota baru'
    );
    ok(
      (await adminProbe()).players.find((p) => p.alias === 'TimTempe').party === partyA.code,
      'guru melihat regu siswa'
    );

    // Regu proyek (PjBL): data misi bersama lewat operasi kecil, jawaban regu lewat voting.
    a.send({
      type: 'team-op',
      pos: 1,
      note: 'menyimpan bukti Energi',
      ops: [
        { p: [1, 'evidence'], push: 0 },
        { p: [1, 'activity', 'stations', 'x'], set: true },
        { p: [1, 'challenges'], set: [] },
        { p: [1, '__proto__', 'x'], set: 1 }
      ]
    });
    const shared = (await b.wait(
      (m) => m.type === 'party' && m.party && (m.party.posts[1] || {}).evidence && m.party.posts[1].evidence.includes(0)
    )).party;
    ok(
      shared.posts[1].activity.stations.x === true && shared.log.some((e) => e.text === 'menyimpan bukti Energi'),
      'bukti & misi anggota A tampil di regu anggota B, lengkap dengan log kontribusi'
    );
    ok(
      (shared.posts[1].challenges || []).every((c) => !c.complete),
      'operasi regu tidak bisa menandai tantangan selesai (hanya lewat voting)'
    );
    const tv = Number.isInteger(shared.posts[1].variant) ? shared.posts[1].variant : 0;
    const key0 = MISSIONS[0].variants[tv].mission.challenges[0].correct;
    a.send({ type: 'team-vote', pos: 1, index: 0, response: key0 });
    const pending = (await b.wait(
      (m) => m.type === 'party' && m.party && ((m.party.posts[1] || {}).votes || {})[0]
    )).party;
    ok(!pending.posts[1].challenges[0].complete, 'satu usulan belum mengunci jawaban bila anggota lain aktif');
    b.send({ type: 'team-vote', pos: 1, index: 0, response: key0 });
    const locked = (await a.wait(
      (m) => m.type === 'party' && m.party && m.party.posts[1]?.challenges?.[0]?.complete
    )).party;
    ok(
      locked.posts[1].challenges[0].correct === true
          && locked.posts[1].challenges[0].points === 30
          && locked.posts[1].challenges[0].by.length === 2,
      'dua suara sama mengunci jawaban regu (30 poin)'
    );
    const teamAdmin = (await adminProbe()).teams.find((t) => t.code === partyA.code);
    ok(
      teamAdmin
          && teamAdmin.members.length === 2
          && teamAdmin.posts[0].done === 1
          && teamAdmin.members.every((m) => m.contrib >= 1),
      'guru melihat kemajuan regu dan kontribusi setiap anggota'
    );
    // Ruang Arsip Pos 6: alasan Paspor anggota yang sudah disegel ikut terkirim ke regu untuk telaah sejawat.
    const key1 = MISSIONS[0].variants[tv].mission.challenges[1].correct;
    a.send({ type: 'team-vote', pos: 1, index: 1, response: key1 });
    b.send({ type: 'team-vote', pos: 1, index: 1, response: key1 });
    await a.wait((m) => m.type === 'party' && m.party && m.party.posts[1]?.challenges?.[1]?.complete);

    // Pos yang belum terbuka (Pos 1 belum disegel) tidak bisa dijawab lewat usulan regu.
    const key2 = MISSIONS[1].challenges[0].correct;
    a.send({ type: 'team-vote', pos: 2, index: 0, response: key2 });
    b.send({ type: 'team-vote', pos: 2, index: 0, response: key2 });
    ok(
      /Pos 2 belum terbuka/.test((await a.wait((m) => m.type === 'notice' && /belum terbuka/.test(m.message))).message),
      'usulan jawaban regu untuk pos yang belum terbuka ditolak'
    );
    b.drain((m) => m.type === 'notice' && /belum terbuka/.test(m.message));

    // Masuk regu lalu keluar demi jawaban: jawaban yang dikunci sebelum ia bergabung tercatat ⚠ untuk guru.
    const regC = await api('register', { username: 'Penumpang01', password: 'penumpang1' });
    const pc = client(); await pc.open();
    pc.send({ type: 'join', session: regC.token });
    await pc.wait(type('welcome'));
    pc.send({ type: 'party', action: 'join', code: partyA.code });
    await pc.wait((m) => m.type === 'party' && m.party && m.party.members.length === 3);
    pc.send({ type: 'progress', state: { schemaVersion: 2, alias: 'x', posts: {} } }); // klien menyimpan data regu
    await sleep(200);
    pc.send({ type: 'party', action: 'leave' });
    await pc.wait((m) => m.type === 'party' && m.party === null);
    const snapC = await adminProbe();
    const flagsOf = (alias) => snapC.players.find((p) => p.alias === alias).flags;
    ok(
      flagsOf('Penumpang01').some((f) => /membawa 2 jawaban regu/.test(f))
          && !flagsOf('TimTempe').some((f) => /membawa/.test(f)),
      'keluar regu dengan jawaban yang dikunci sebelum bergabung tercatat ⚠ (anggota yang ikut menjawab tidak)'
    );
    const admC = client(); await admC.open();
    admC.send({ type: 'admin-auth', pin: PIN });
    await admC.wait(type('admin-state'));
    admC.send({ type: 'admin', action: 'delete', playerId: snapC.players.find((p) => p.alias === 'Penumpang01').id });
    await admC.wait(type('admin-ok'));
    admC.ws.close();
    // Indeks raksasa di tengah jalur operasi regu ditolak; penyimpanan kelas tetap berjalan.
    a.send({ type: 'team-op', pos: 1, ops: [{ p: [1, 'activity', 'x', 300000000, 'y'], set: 1 }] });
    await sleep(1300);
    const hOp = await fetch(`http://localhost:${PORT}/health`).then((r) => r.json());
    ok(hOp.storage === true && Date.now() - Date.parse(hOp.lastSave) < 5000, 'indeks raksasa di operasi regu ditolak, data kelas tetap tersimpan');
    // ---------- PjBL: jawab individu, lalu kunci kelompok ----------
    a.send({ type: 'pjbl', action: 'pick', q: 'p1q1', r: 'a' });
    await a.wait((m) => m.type === 'pjbl' && m.action === 'pick');
    a.send({ type: 'pjbl', action: 'lock', q: 'p1q1', r: 'a' });
    ok(
      /TimTempe/.test((await a.wait(type('pjbl-error'))).message),
      'PjBL: kunci kelompok menunggu teman daring memilih sendiri'
    );
    b.send({ type: 'pjbl', action: 'pick', q: 'p1q1', r: 'c' });
    const seen = await a.wait(
      (m) => m.type === 'pjbl' && m.members.some((x) => x.alias === 'TimTempe' && x.picks.p1q1 === true)
    );
    ok(Boolean(seen), 'PjBL: anggota melihat teman sudah memilih (isinya masih tertutup)');
    a.send({ type: 'pjbl', action: 'lock', q: 'p1q1', r: 'a' });
    const wrong1 = await a.wait((m) => m.type === 'pjbl' && m.action === 'lock');
    ok(
      wrong1.result && !wrong1.result.correct && !wrong1.result.done,
      'PjBL: jawaban salah pertama memberi kesempatan kedua'
    );
    b.send({ type: 'pjbl', action: 'lock', q: 'p1q1', r: 'c' });
    const right2 = await b.wait((m) => m.type === 'pjbl' && m.action === 'lock');
    ok(
      right2.result && right2.result.correct && right2.result.points === 5 && right2.group.answers.p1q1.done,
      'PjBL: benar di percobaan kedua = 5 poin'
    );
    const shownA = await a.wait((m) => m.type === 'pjbl' && m.group.answers.p1q1 && m.group.answers.p1q1.done);
    ok(
      shownA.members.find((x) => x.alias === 'TimTempe').picks.p1q1 === 'c',
      'PjBL: isi pilihan teman dibuka setelah soal terkunci'
    );
    a.send({ type: 'pjbl', action: 'pick', q: 'p2q1', r: 'c' });
    ok(/belum terbuka/.test((await a.wait(type('pjbl-error'))).message), 'PjBL: POS 2 masih terkunci di server');
    a.send({
      type: 'pjbl',
      action: 'logbook',
      pos: 1,
      text: 'Bagaimana merancang menu kantin harian yang bergizi seimbang, terjangkau, dan disukai siswa?'
    });
    ok(
      Boolean((await b.wait((m) => m.type === 'pjbl' && m.group.logbook[1])).group.logbook[1].by === 'Penjelajah07'),
      'PjBL: logbook kelompok tersimpan untuk semua anggota'
    );
    ok(
      (await adminProbe()).players.find((p) => p.alias === 'TimTempe').pjbl.total === 5,
      'PjBL: guru melihat skor analisis kelompok'
    );

    const reasonB = 'Energi kedua menu sama, tetapi protein dan serat menu B lebih tinggi.';
    const stB = fakeState();
    stB.posts[1].reason = reasonB;
    b.send({ type: 'progress', state: stB });
    const withReason = (await a.wait(
      (m) => m.type === 'party' && m.party && m.party.members.some((x) => (x.reasons || {})[1] === reasonB)
    )).party;
    ok(
      Boolean(withReason) && withReason.members.every((x) => !x.reasons || !x.reasons[2]),
      'alasan Paspor yang sudah disegel tampil untuk teman regu (telaah sejawat Ruang Arsip)'
    );
    b.send({ type: 'spawn', to: wa.you.id });
    const nearA = await b.wait((m) => m.type === 'spawned' && m.friend === wa.you.id);
    ok(
      Number.isFinite(nearA.x) && W.islandAt(nearA.x, nearA.y) === nearA.island || nearA.island === 0,
      'terjun ke dekat teman satu regu'
    );
    b.send({ type: 'party', action: 'leave' });
    ok(
      (await b.wait((m) => m.type === 'party' && m.party === null)).party === null
          && (await a.wait((m) => m.type === 'party' && m.party && m.party.members.length === 1)),
      'keluar dari regu'
    );
    b.send({ type: 'spawn', to: wa.you.id });
    ok(
      /bukan anggota/.test((await b.wait((m) => m.type === 'spawn-denied' && m.friend === wa.you.id)).message),
      'tidak bisa terjun ke pemain di luar regu'
    );
    a.send({ type: 'party', action: 'leave' });
    ok(
      (await a.wait((m) => m.type === 'party' && m.party === null)).party === null,
      'anggota terakhir keluar: regu bubar, progres pribadi tetap ada'
    );

    // ---------- Progres ----------
    a.send({ type: 'progress', state: fakeState() });
    const board = await b.wait(
      (m) => m.type === 'leaderboard' && m.leaderboard.some((r) => r.alias === 'Penjelajah07' && r.score === 80)
    );
    ok(Boolean(board), 'progres sah Pos 1 dihitung server = 80 poin');
    a.send({ type: 'spawn', island: 2 });
    ok((await a.wait(type('spawned'))).island === 2, 'segel Pos 1 membuka Pulau Pos 2');

    // Pesan salah bentuk dari konsol siswa tidak boleh mematikan server kelas.
    [{ posts: 5 }, { posts: [] }, 'x', null].forEach((state) => a.send({ type: 'progress', state }));
    b.send({ type: 'progress', state: { posts: { 1: 5, 2: { challenges: [null, 5] } } } });
    a.send({ type: 'team-op', pos: 1, ops: 5 });
    a.send({ type: 'team-vote', pos: {}, index: 'x', response: null });
    a.send({ type: 'shop', action: 'buy', item: { id: 1 } });
    a.send({ type: 'pjbl', action: 'pick', q: { a: 1 }, r: [] });
    a.send({ type: 'move', x: 'a', y: null, h: {} });
    await sleep(400);
    ok(
      server.exitCode === null && (await fetch(`http://localhost:${PORT}/health`)).ok,
      'pesan salah bentuk tidak mematikan server'
    );
    a.send({ type: 'spawn', island: 2 });
    ok((await a.wait(type('spawned'))).island === 2, 'progres sah tetap utuh setelah pesan salah bentuk');
    const huge = fakeState();
    huge.posts[1].junk = 'x'.repeat(120 * 1024);
    a.send({ type: 'progress', state: huge });
    ok(
      /terlalu besar/.test((await a.wait(type('notice'))).message),
      'progres di atas 96 KB ditolak dengan pemberitahuan'
    );

    // ---------- RPG (1.5): XP, level, lencana ----------
    const RPG = loadBrowser('rpg-data.js').NUTRANTARA_RPG;
    const fresh = RPG.compute(RPG.factsFrom(null));
    ok(fresh.level === 1 && fresh.xp === 0 && !fresh.badges.length, 'RPG: penjelajah baru level 1 tanpa lencana');
    const allPosts = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [
      id,
      { sealed: true, challenges: [{ complete: true, correct: true }, { complete: true, correct: true }] }
    ]));
    allPosts[6] = { sealed: true, activity: { presented: true } };
    const tamat = RPG.compute(RPG.factsFrom({ posts: allPosts }, { shards: 48, islands: 6 }));
    ok(tamat.xp === 1338 && tamat.level === 7 && [
      'tamat',
      'sempurna',
      'panggung',
      'keping',
      'pulau'
    ].every((id) => tamat.badges.includes(id)), 'RPG: ekspedisi tamat + jelajah penuh memberi level tinggi dan lencananya');
    ok(
      RPG.compute(RPG.factsFrom({ posts: allPosts }, { shards: 999 })).facts.shards === RPG.SHARD_GOAL,
      'RPG: jumlah kepingan dibatasi jumlah yang ada di dunia'
    );
    // Gerbang Pilah & Menara Siaran dulu menyimpan streak di `best`: data lama itu tidak boleh terbaca sebagai bintang.
    const legacy = RPG.factsFrom({
      posts: {
        3: { activity: { sort: { stars: 1, best: 9 }, villi: { best: 2 } } },
        4: { activity: { siaran: { stars: 3, wrong: 4, best: 7 } } }
      }
    });
    ok(
      legacy.stars.sortir === 1 && legacy.stars.vili === 2 && legacy.stars.siaran === 1 && legacy.starTotal === 4,
      'RPG: streak lama di `best` (Pilah/Siaran) bukan bintang; bintang Siaran dijepit jumlah salah lensa'
    );
    a.drain(type('rpg'));
    a.send({ type: 'explore', shards: [0, 1, 2, 2, 'x', -1, 999], islands: [7, 99, 0] });
    const rv = await a.wait((m) => m.type === 'rpg' && m.rpg.facts.shards === 3);
    const part = (id) => (rv.rpg.parts.find((x) => x.id === id) || {}).xp;
    ok(
      rv.rpg.facts.islands === 1
          && part('shards') === 3 * RPG.XP.shard
          && part('islands') === RPG.XP.island
          && part('seal') === RPG.XP.seal,
      'RPG: kepingan & pulau dari klien divalidasi server lalu menambah XP'
    );

    // ---------- Event kelas: Bos Mitos Gizi ----------
    const BOSSQ = loadBrowser('boss-data.js').NUTRANTARA_BOSS;
    const keyOf = (id) => BOSSQ.questions.find((q) => q.id === id).answer;
    const wrongOf = (id) => (keyOf(id) === 'mitos' ? 'fakta' : 'mitos');
    ok(BOSSQ.questions.length >= 30 && BOSSQ.questions.every((q) => [
      'mitos',
      'fakta'
    ].includes(q.answer) && q.explain), 'Bos: bank soal lengkap dengan kunci & penjelasan');
    ok(
      (await fetch(`http://localhost:${PORT}/boss-data.js`)).status === 404,
      'Bos: bank soal (kunci) tidak disajikan ke peramban'
    );
    a.send({ type: 'boss', action: 'next' });
    ok(/Tidak ada event/.test((await a.wait(type('boss-error'))).message), 'Bos: tanpa event, tidak ada soal');
    a.send({ type: 'boss-start' });
    const ad = client(); await ad.open();
    ad.send({ type: 'admin-auth', pin: PIN });
    await ad.wait(type('admin-state'));
    ad.send({ type: 'admin', action: 'boss-start', hp: 25, minutes: 5 });
    const started = await b.wait((m) => m.type === 'boss' && m.boss.state === 'active');
    ok(
      started.boss.maxHp === 25 && started.boss.hp === 25 && !('questions' in started.boss),
      'Bos: guru memulai event, semua siswa menerima status bos'
    );
    const askA = async () => {
      a.drain(type('boss-q'));
      a.send({ type: 'boss', action: 'next' });
      return (await a.wait(type('boss-q'))).q;
    };
    const q1 = await askA();
    ok(q1.text && !('answer' in q1) && !('explain' in q1), 'Bos: soal dikirim tanpa kunci jawaban');
    a.drain(type('boss-error'));
    a.send({ type: 'boss', action: 'answer', id: q1.id, a: keyOf(q1.id) });
    ok(/Baca dulu/.test((await a.wait(type('boss-error'))).message), 'Bos: jawaban kilat (< 1,2 detik) ditolak');
    await sleep(1300);
    a.send({ type: 'boss', action: 'answer', id: q1.id, a: keyOf(q1.id) });
    const r1 = await a.wait(type('boss-result'));
    ok(r1.correct && r1.dmg === 10 && r1.explain, 'Bos: jawaban tepat memberi 10 kerusakan dan penjelasan');
    a.send({ type: 'boss', action: 'answer', id: q1.id, a: keyOf(q1.id) });
    ok(/sudah dijawab/.test((await a.wait(type('boss-error'))).message), 'Bos: satu soal tidak bisa dijawab dua kali');
    b.drain(type('boss-q'));
    b.send({ type: 'boss', action: 'next' });
    const qb = (await b.wait(type('boss-q'))).q;
    await sleep(1300);
    b.send({ type: 'boss', action: 'answer', id: qb.id, a: wrongOf(qb.id) });
    const rb = await b.wait(type('boss-result'));
    ok(
      !rb.correct && rb.dmg === 0 && rb.answer === keyOf(qb.id),
      'Bos: jawaban keliru tanpa kerusakan, kunci & penjelasan ditampilkan'
    );
    ok(
      (await b.wait((m) => m.type === 'boss' && m.boss.hp === 18)).boss.players === 2,
      'Bos: mitos yang dipercaya memulihkan 3 HP bos'
    );
    for (let i = 0; i < 2; i += 1) {
      const q = await askA();
      await sleep(1300);
      a.send({ type: 'boss', action: 'answer', id: q.id, a: keyOf(q.id) });
      await a.wait(type('boss-result'));
    }
    const won = await b.wait((m) => m.type === 'boss' && m.boss.state === 'won');
    ok(won.boss.final === 'Penjelajah07' && won.boss.hp === 0, 'Bos kalah; pukulan pamungkas tercatat');
    const rpgWin = await a.wait((m) => m.type === 'rpg' && m.rpg.badges.includes('bos'));
    ok(
      rpgWin.rpg.badges.includes('pamungkas') && rpgWin.rpg.facts.bossHits === 3,
      'Bos: peserta mendapat lencana dan XP event'
    );
    ok(
      (await b.wait((m) => m.type === 'rpg' && m.rpg.badges.includes('bos'))).rpg.facts.bossHits === 0,
      'Bos: peserta yang belum tepat tetap ikut menang'
    );
    ad.send({ type: 'admin', action: 'boss-stop' });
    ok(
      /Tidak ada event/.test((await ad.wait(type('admin-error'))).message),
      'Bos: event yang sudah selesai tidak bisa dihentikan lagi'
    );
    ad.ws.close();

    // ---------- Kampung (1.6): tas bahan, Dapur Lapangan, quest warga ----------
    const KS = (() => {
      const sb = { window: {} };
      vm.createContext(sb);
      [
        'kampung-data.js',
        'kampung-core.js'
      ].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sb));
      return sb.window;
    })();
    const KD = KS.NUTRANTARA_KAMPUNG; const KC = KS.NUTRANTARA_KAMPUNG_CORE;
    const allIds = new Set([...Object.keys(KD.ITEMS), ...Object.keys(KD.RECIPES)]);
    const gatherable = new Set(Object.values(KD.NODES).flat());
    const obtainable = new Set([...KD.START_RECIPES, ...KD.QUESTS.flatMap((q) => q.recipes || [])]);
    ok(
      Object.keys(KD.RECIPES).every((id) => obtainable.has(id)) && Object.keys(KD.ITEMS).every((id) => gatherable.has(id)) && KD.QUESTS.every(
        (q) => KD.NPCS[q.npc] && Object.keys(q.needs || {}).every((id) => allIds.has(id))
      ),
      'Kampung: semua resep bisa didapat, semua bahan bisa dipetik, rujukan quest sah'
    );
    const ks = KC.fresh();
    let t0 = 1e9;
    ok(/Dekati/.test(KC.apply(ks, {
      action: 'gather',
      node: '1:0'
    }, { island: 2, now: t0 }).message), 'Kampung: memetik dari pulau lain ditolak');
    ok(KC.apply(ks, {
      action: 'gather',
      node: '1:0'
    }, {
      island: 1,
      now: t0
    }).ok && ks.items.jagung === 1, 'Kampung: memetik di pulau yang sama menambah bahan ke tas');
    ok(/Pelan/.test(KC.apply(ks, {
      action: 'gather',
      node: '1:1'
    }, { island: 1, now: t0 + 500 }).message), 'Kampung: ada jeda antarpetik');
    ok(/belum tumbuh/.test(KC.apply(ks, {
      action: 'gather',
      node: '1:0'
    }, { island: 1, now: t0 += 5000 }).message), 'Kampung: titik yang sama tumbuh lagi setelah jeda');
    ok(/belum tumbuh/.test(KC.apply(ks, {
      action: 'gather',
      node: '1:00'
    }, { island: 1, now: t0 += 2000 }).message) && /tidak dikenal/.test(KC.apply(ks, {
      action: 'gather',
      node: '1:0.0'
    }, { island: 1, now: t0 }).message), 'Kampung: ejaan id titik lain tidak bisa melewati jeda tumbuh');
    KC.apply(ks, { action: 'gather', node: '1:1' }, { island: 1, now: t0 += 2000 });
    ok(/Bahan kurang/.test(KC.apply(ks, {
      action: 'cook',
      recipe: 'sayur-bening'
    }, { now: t0 }).message), 'Kampung: memasak dengan bahan kurang ditolak');
    KC.apply(ks, { action: 'gather', node: '1:6' }, { island: 1, now: t0 += 2000 });
    ok(/belum kamu pelajari/.test(KC.apply(ks, {
      action: 'cook',
      recipe: 'papeda'
    }, { now: t0 }).message), 'Kampung: resep terkunci tidak bisa dimasak');
    const cooked = KC.apply(ks, { action: 'cook', recipe: 'sayur-bening' }, { now: t0 });
    ok(
      cooked.ok && cooked.result.first && ks.dishes['sayur-bening'] === 1 && !ks.items.kelor && !ks.items.jagung,
      'Kampung: memasak memakai bahan dan mengisi rantang'
    );
    ok(/Selesaikan dulu/.test(KC.apply(ks, {
      action: 'accept',
      quest: 'darto-sayur'
    }, { now: t0 }).message), 'Kampung: quest lanjutan terkunci sebelum quest sebelumnya tuntas');
    KC.apply(ks, { action: 'accept', quest: 'darto-kuis' }, { now: t0 });
    ok(KC.apply(ks, {
      action: 'answer',
      quest: 'darto-kuis',
      choice: 'a'
    }, { now: t0 }).result.correct === false && KC.status(
      ks,
      KC.QUEST['darto-kuis']
    ) === 'active', 'Kampung: jawaban kuis keliru boleh dicoba lagi');
    ok(KC.apply(ks, {
      action: 'answer',
      quest: 'darto-kuis',
      choice: 'b'
    }, { now: t0 }).result.state === 'done', 'Kampung: jawaban kuis tepat menuntaskan quest');
    KC.apply(ks, { action: 'accept', quest: 'darto-sayur' }, { now: t0 });
    const turned = KC.apply(ks, { action: 'turnin', quest: 'darto-sayur' }, { now: t0 });
    ok(
      turned.ok && ks.recipes.includes('tinutuan') && !ks.dishes['sayur-bening'],
      'Kampung: menyerahkan hidangan menuntaskan quest dan membuka resep'
    );
    ok(KC.facts(ks).questXp === 90 && KC.facts(ks).cooked === 1, 'Kampung: XP quest dihitung dari quest yang tuntas');
    const forgedBag = KC.norm({
      items: { jagung: 999, racun: 5 },
      quests: { palsu: { state: 'done' } },
      recipes: ['papeda', 'racun'],
      cool: { 'x:y': 1 }
    });
    ok(
      forgedBag.items.jagung === KD.ITEM_MAX
          && !forgedBag.items.racun
          && !forgedBag.quests.palsu
          && forgedBag.recipes.includes('papeda')
          && !forgedBag.recipes.includes('racun')
          && !Object.keys(forgedBag.cool).length,
      'Kampung: data tas dinormalkan (id asing dibuang, jumlah dibatasi)'
    );
    // Lewat server: pulau ditentukan dari posisi server, bukan dari klien.
    a.drain((m) => m.type === 'kampung' || m.type === 'kampung-error');
    a.send({ type: 'zone', zone: 'lobby' });
    a.send({ type: 'kampung', action: 'gather', node: '2:0' });
    ok(/Dekati/.test((await a.wait(type('kampung-error'))).message), 'Kampung (server): memetik dari lobi ditolak');
    a.send({ type: 'spawn', island: 2 });
    await a.wait(type('spawned'));
    a.send({ type: 'kampung', action: 'gather', node: '2:0' });
    const kg = await a.wait((m) => m.type === 'kampung' && m.action === 'gather');
    ok(
      kg.result.item === KD.NODES[2][0] && kg.state.items[KD.NODES[2][0]] === 1,
      'Kampung (server): memetik di pulau tempat pemain berada'
    );
    a.send({ type: 'kampung', action: 'accept', quest: 'laras-kuis' });
    await a.wait((m) => m.type === 'kampung' && m.action === 'accept');
    a.drain(type('rpg'));
    a.send({ type: 'kampung', action: 'answer', quest: 'laras-kuis', choice: 'b' });
    ok(
      (await a.wait((m) => m.type === 'kampung' && m.action === 'answer')).result.state === 'done',
      'Kampung (server): kuis warga dinilai server'
    );
    ok(
      ((await a.wait((m) => m.type === 'rpg' && m.rpg.facts.questsDone === 1)).rpg.parts.find((x) => x.id === 'quests')
          || {}).xp === 30,
      'Kampung (server): quest tuntas menambah XP'
    );

    // Tiap skenario penilaian dimulai dari progres kosong (guru mengatur ulang), karena jawaban
    // yang sudah tersimpan di server terkunci dan tidak bisa diganti lewat progres baru.
    const resetB = async () => {
      const probe = client(); await probe.open();
      probe.send({ type: 'admin-auth', pin: PIN });
      await probe.wait(type('admin-state'));
      probe.send({ type: 'admin', action: 'reset', playerId: wb.you.id });
      await b.wait(type('reset'));
      probe.ws.close();
      b.drain(() => true);
    };
    const scoreB = (pred) => b.wait(
      (m) => m.type === 'leaderboard' && m.leaderboard.some((r) => r.alias === 'TimTempe' && pred(r))
    );

    // Jawaban salah tetap sah (0 poin) dan pos boleh disegel.
    await resetB();
    const wrongState = fakeState();
    wrongState.posts[1].challenges = [
      { complete: true, attempts: 1, response: 'salah-total', correct: true },
      { complete: true, attempts: 1, response: ['x'], correct: true }
    ];
    b.send({ type: 'progress', state: wrongState });
    const wb2 = await scoreB((r) => r.seals === 1);
    ok(
      wb2.leaderboard.find((r) => r.alias === 'TimTempe').score === 20,
      'jawaban salah = 0 poin, segel tetap sah (klaim "benar" dari klien diabaikan)'
    );

    // Setelah melihat kunci, jawaban yang sudah terkunci tidak bisa diganti lewat progres.
    b.send({ type: 'progress', state: fakeState() });
    const relock = await b.wait(type('progress-sync'));
    ok(
      relock.progress.posts[1].challenges[0].response === 'salah-total',
      'jawaban yang sudah terkunci tidak bisa diganti lewat progres'
    );
    const afterTry = (await adminProbe()).players.find((p) => p.alias === 'TimTempe');
    ok(
      afterTry.score === 20 && afterTry.flags.some((f) => f.includes('sudah terkunci')),
      'skor tetap 20 dan guru melihat catatan upaya mengganti jawaban'
    );

    // Pos 1 punya 100 varian kasus; server menilai dengan kunci varian milik siswa.
    const V = MISSIONS[0].variants;
    ok(
      V.length === 100 && new Set(V.map((v) => v.mission.stimulus.columns.join('|'))).size === 100,
      'Pos 1 punya 100 varian dengan pasangan menu berbeda'
    );
    const k = V.findIndex(
      (
        v,
        i
      ) => i > 0
          && JSON.stringify(v.mission.challenges[1].correct) !== JSON.stringify(V[0].mission.challenges[1].correct)
    );
    const variantState = (keys, variant = k) => {
      const st = fakeState();
      st.posts[1].variant = variant;
      st.posts[1].challenges = keys.map((r) => ({ complete: true, attempts: 1, response: r, log: [] }));
      return st;
    };
    await resetB();
    b.send({ type: 'progress', state: variantState(V[k].mission.challenges.map((x) => x.correct)) });
    ok(Boolean(await scoreB((r) => r.score === 80)), `jawaban benar varian ${k + 1} = 80 poin`);
    await resetB();
    b.send({ type: 'progress', state: variantState(V[0].mission.challenges.map((x) => x.correct)) });
    ok(Boolean(await scoreB((r) => r.score === 50)), 'kunci kasus asli tidak berlaku untuk varian lain');
    // Varian tidak bisa ditukar ke varian 0 (kuncinya paling mudah ditemukan) setelah pos dimulai.
    b.send({ type: 'progress', state: variantState(V[0].mission.challenges.map((x) => x.correct), 0) });
    ok(
      (await b.wait(type('progress-sync'))).progress.posts[1].variant === k,
      'nomor varian tidak bisa ditukar setelah pos dimulai'
    );

    // Pos 2 punya 4 kasus gangguan jalur; tiap kasus cocok dengan kasus Meja Uji Reagen.
    const P2 = MISSIONS[1];
    ok(
      P2.variants.length === 4 && P2.variants.every(
        (v) => P2.activity.lab.cases[v.activity.caseId] && v.mission.stimulus.rows.length === 4
      ),
      'Pos 2 punya 4 kasus yang cocok dengan Meja Uji Reagen'
    );
    // Pos 4: papan benang, Mesin Uji Adil, dan kartu Menara Siaran konsisten dengan catatan harian.
    const P4 = MISSIONS[3].activity;
    const ids4 = new Set(P4.threads.nodes.map((n) => n.id));
    const complaint = MISSIONS[3].stimulus.rows[3].values;
    const days4 = (hi) => P4.colon.base.days - P4.colon.factors.reduce((n, f) => n + (hi ? f.days : 0), 0);
    ok(
      P4.threads.links.every(
        (l) => ids4.has(l.from) && ids4.has(l.to) && P4.threads.lanes[l.lane]
      ) && Object.keys(TEAMDEF.tasks[4].threads).every((k) => ids4.has(k)),
      'Pos 4: benang dan peta peran merujuk kartu yang ada'
    );
    ok(
      String(days4(false)) === complaint[0][0] && String(days4(true)) === complaint[1][0],
      'Pos 4: Mesin Uji Adil mengulang catatan harian (5 → 1 hari keluhan)'
    );
    ok(
      Object.keys(P4.tower.lenses).every((k) => P4.tower.cards.filter((c) => c.lens === k).length >= P4.tower.deal / 4),
      'Pos 4: tiap lensa Menara Siaran punya cukup kartu'
    );
    // Pos 5: tiap klaim punya tepat satu asumsi inti; tiap kemasan menyembunyikan info di belakang/samping; naskah
    // punya satu kepingan jujur per bagian.
    const P5 = MISSIONS[4].activity;
    ok(P5.geode.claims.every((c) => c.options.filter((o) => o.ok).length === 1 && [
      'data',
      'kesimpulan'
    ].every((k) => c.pieces.some((p) => p.kind === k))), 'Pos 5: tiap klaim punya data, kesimpulan, dan satu asumsi inti');
    ok(
      P5.pack.products.every(
        (p) => p.facts.some((f) => f.ignored && f.face === 'back')
            && p.facts.some((f) => f.ignored && f.face === 'side')
            && p.facts.some((f) => !f.ignored)
      ),
      'Pos 5: tiap kemasan menyembunyikan informasi di belakang dan samping'
    );
    ok(
      P5.studio.slots.every(
        (sl) => sl.options.filter((o) => o.ok).length === 1 && sl.options.every((o) => o.ok || o.trick)
      ) && P5.studio.personas.every((x) => x.options[x.answer]),
      'Pos 5: naskah dan sasaran Studio konsisten'
    );
    const AR = MISSIONS[5].activity.archive;
    ok(MISSIONS[5].type === 'project' && AR && [
      'k',
      'b',
      'p'
    ].every((id) => AR.rubric.some((r) => r.id === id)) && AR.plus.length >= 3 && AR.tips.length >= 3, 'Pos 6: Ruang Arsip punya rubrik Klaim–Bukti–Penalaran dan kalimat pemandu masukan');
    const p2State = (v, keys) => {
      const st = fakeState({
        2: {
          started: true,
          sealed: false,
          reason: '',
          variant: v,
          challenges: keys.map((r) => ({ complete: true, attempts: 1, response: r, log: [] }))
        }
      });
      st.posts[1].variant = 0;
      return st;
    };
    await resetB();
    b.send({ type: 'progress', state: p2State(3, P2.variants[3].mission.challenges.map((c) => c.correct)) });
    ok(Boolean(await scoreB((r) => r.score === 140)), 'kasus empedu Pos 2 dinilai dengan kuncinya sendiri');

    await resetB();
    const forged = fakeState({
      2: {
        started: true,
        sealed: true,
        reason: 'aaaaaaaaaaaaaaaaaaaaaaaaa',
        challenges: [{ complete: false, attempts: 0 }, { complete: false, attempts: 0 }]
      }
    });
    b.send({ type: 'progress', state: forged });
    const sync = await b.wait(type('progress-sync'));
    ok(sync.progress.posts[2].sealed === false, 'segel tanpa menjawab semua tantangan dibatalkan server');

    // Pos 6 (Dapur Juara): server memakai syarat segel yang sama dengan game.js, termasuk refleksi individu.
    const keysOf = (m) => (m.variants ? m.variants[0].mission.challenges : m.challenges).map((c) => c.correct);
    const fullState = (reflection) => {
      const st = fakeState();
      MISSIONS.filter((m) => m.type === 'analysis').forEach((m) => {
        st.posts[m.id] = {
          started: true,
          sealed: true,
          reason: 'Alasan berbasis bukti dari data pos ini.',
          challenges: keysOf(m).map((r) => ({ complete: true, attempts: 1, response: r, log: [] }))
        };
        if (m.variants) st.posts[m.id].variant = 0;
      });
      const at = new Date().toISOString();
      st.posts[6] = {
        started: true,
        sealed: true,
        initial: { savedAt: at },
        review: { savedAt: at },
        revision: { savedAt: at },
        reflection
      };
      return st;
    };
    await resetB();
    b.send({ type: 'progress', state: fullState({ learned: '', contribution: '' }) });
    ok(
      (await b.wait(type('progress-sync'))).progress.posts[6].sealed === false,
      'segel Pos 6 tanpa refleksi individu dibatalkan server'
    );
    await resetB();
    b.send({
      type: 'progress',
      state: fullState({
        learned: 'Menu seimbang butuh protein, serat, dan porsi yang tepat.',
        contribution: 'Menghitung porsi bahan.'
      })
    });
    ok(
      Boolean(await scoreB((r) => r.score === 420 && r.seals === MISSIONS.length)),
      'enam pos tersegel sah = 420 poin (sama dengan maksimum di game.js)'
    );
    await resetB();
    // Urutan dengan kartu tambahan tidak sah (panjang jawaban harus sama dengan kunci).
    const ord = keysOf(MISSIONS[1]).map((r, i) => (i === 0 ? [...r, 'ekstra'] : r));
    b.send({ type: 'progress', state: p2State(0, ord) });
    ok(Boolean(await scoreB((r) => r.score === 110)), 'jawaban urutan dengan kartu tambahan tidak dinilai benar');
    // Batas laju: progres yang terbuang dibalas progress-nack, lalu kiriman ulang setelah retryMs diterima.
    await resetB();
    for (let i = 0; i < 45; i += 1) b.send({ type: 'ping' });
    const p2ok = p2State(0, keysOf(MISSIONS[1]));
    b.send({ type: 'progress', state: p2ok });
    const nack = await b.wait(type('progress-nack'));
    ok(nack.retryMs > 0, 'progres yang terbuang karena batas laju dibalas progress-nack');
    await new Promise((r) => setTimeout(r, nack.retryMs + 100));
    b.send({ type: 'progress', state: p2ok });
    ok(Boolean(await scoreB((r) => r.score === 140)), 'progres yang dikirim ulang setelah progress-nack tersimpan');
    const netSrc = fs.readFileSync(path.join(ROOT, 'net.js'), 'utf8');
    ok(
      netSrc.includes("case 'progress-nack'") && /send\(\{ type: 'progress', state/.test(netSrc),
      'net.js mengantre ulang progres dan menulis type sebagai kunci pertama'
    );
    // ---------- Kunci jawaban hanya di server (sejak 2.0, utang #1) ----------
    {
      const res = await fetch(`http://localhost:${PORT}/missions.js`, { headers: { 'Accept-Encoding': 'gzip' } });
      const src = await res.text();
      const pub = vm.createContext({ window: {} });
      vm.runInContext(src, pub);
      const PM = pub.window.NUTRANTARA_MISSIONS;
      const allCh = PM.flatMap((m) => [
        ...(m.challenges || []),
        ...(m.variants || []).flatMap((v) => (v.mission && v.mission.challenges) || [])
      ]);
      ok(
        res.status === 200
            && res.headers.get('content-encoding') === 'gzip'
            && Array.isArray(PM)
            && PM.length === MISSIONS.length
            && pub.window.NUTRANTARA_TEAM
            && pub.window.NUTRANTARA_TEAM.roles !== undefined === (TEAMDEF.roles !== undefined),
        '/missions.js server kelas disajikan (gzip) beserta NUTRANTARA_TEAM'
      );
      ok(
        allCh.length > 0 && allCh.every((c) => !('correct' in c) && !('success' in c) && !('hints' in c)),
        '/missions.js server kelas tanpa kunci, penjelasan, dan petunjuk (termasuk varian)'
      );
      ok(
        PM[0].variants.length === MISSIONS[0].variants.length
            && PM[0].variants[5].mission.challenges[0].question === MISSIONS[0].variants[5].mission.challenges[0].question,
        'soal dan varian kasus tetap lengkap tanpa kunci'
      );
      const etag = res.headers.get('etag');
      ok(etag && (await fetch(`http://localhost:${PORT}/missions.js`, {
        headers: { 'If-None-Match': etag }
      })).status === 304, '/missions.js memakai ETag (304 bila tidak berubah)');
      // Berkas statis lain: gzip + ETag, sehingga muat ulang hanya memeriksa (304) tanpa mengunduh lagi.
      const three = await fetch(`http://localhost:${PORT}/vendor/three/three.module.min.js`, {
        headers: { 'Accept-Encoding': 'gzip' }
      });
      const threeTag = three.headers.get('etag');
      ok(
        three.status === 200
            && three.headers.get('content-encoding') === 'gzip'
            && (await three.text()).includes('WebGLRenderer'),
        'berkas statis JS dikirim terkompres gzip'
      );
      ok(threeTag && (await fetch(`http://localhost:${PORT}/vendor/three/three.module.min.js`, {
        headers: { 'If-None-Match': threeTag }
      })).status === 304, 'berkas statis memakai ETag (304 bila tidak berubah)');

      const regK = await api('register', { username: 'UjiKunci', password: 'kunci12345' });
      const k = client(); await k.open();
      k.send({ type: 'join', session: regK.token });
      await k.wait(type('welcome'));
      const keys0 = await k.wait(type('keys'));
      ok(
        keys0.replace === true && Object.keys(keys0.posts).length === 0,
        'akun baru menerima keys kosong setelah welcome'
      );
      const P1 = MISSIONS[0];
      const v = 7;
      const defs1 = P1.variants[v].mission.challenges;
      k.send({ type: 'grade', pos: 2, index: 0, response: defs1[0].correct });
      ok(
        /belum terbuka/.test((await k.wait(type('grade-error'))).message),
        'grade untuk pos yang belum terbuka ditolak'
      );
      k.send({ type: 'grade', pos: 1, index: 0, response: defs1[0].correct, variant: v });
      const g1 = await k.wait(type('graded'));
      ok(
        g1.correct === true
            && g1.points === 30
            && g1.variant === v
            && JSON.stringify(g1.key) === JSON.stringify(defs1[0].correct)
            && g1.success === defs1[0].success,
        'grade benar: 30 poin, kunci & penjelasan varian siswa dikirim'
      );
      const wrong = defs1[1].type === 'single' ? (defs1[1].options.find((o) => o.value !== defs1[1].correct)
          || {}).value : [
        defs1[1].options.map((o) => o.value).find((x) => !defs1[1].correct.includes(x))
      ];
      k.send({ type: 'grade', pos: 1, index: 1, response: wrong, variant: 0 });
      const g2 = await k.wait(type('graded'));
      ok(
        g2.correct === false && g2.points === 0 && g2.variant === v,
        'grade salah: 0 poin, varian tidak bisa ditukar setelah ada jawaban'
      );
      k.send({ type: 'grade', pos: 1, index: 1, response: defs1[1].correct });
      const g3 = await k.wait(type('graded'));
      ok(
        g3.already === true && g3.correct === false && g3.points === 0,
        'menjawab ulang mengembalikan hasil lama (tidak berubah)'
      );
      k.send({ type: 'grade', pos: 1, index: 0, response: '' });
      ok((await k.wait(type('graded'))).already === true, 'tantangan yang sudah dijawab tetap terkunci');
      const probeK = client(); await probeK.open();
      probeK.send({ type: 'admin-auth', pin: PIN });
      const snapK = await probeK.wait(type('admin-state'));
      const rowK = snapK.players.find((x) => x.alias === 'UjiKunci');
      ok(rowK && rowK.score === 30, 'skor hasil grade tersimpan di server (30)');
      k.ws.close();
      const k2 = client(); await k2.open();
      k2.send({ type: 'join', session: regK.token });
      const wk2 = await k2.wait(type('welcome'));
      const keys1 = await k2.wait(type('keys'));
      ok(
        wk2.progress.posts[1].variant === v
            && wk2.progress.posts[1].challenges[0].complete
            && keys1.posts[1].variant === v
            && keys1.posts[1][0]
            && keys1.posts[1][1]
            && !keys1.posts[3],
        'masuk lagi: progres grade ada, keys hanya untuk tantangan yang sudah dijawab (dengan varian)'
      );
      k2.send({ type: 'grade', pos: 1, index: 0, response: 'x', variant: 0 });
      await k2.wait(type('graded'));

      // ---------- Tunggangan & perjalanan cepat (Sesi 2, ide #1) ----------
      const RPGT = loadBrowser('rpg-data.js').NUTRANTARA_RPG;
      // Aturan tunggangan ada di rpg-data.js (Agent 4); uji dilewati bila versi itu belum terpasang.
      if (!RPGT.mountsFor) console.log(
        '– Tunggangan: rpg-data.js belum memuat MOUNTS/travelCheck, uji tunggangan dilewati'
      );
      else {
        ok(JSON.stringify(RPGT.mountsFor({
          level: 7,
          facts: { questsDone: 0 }
        })) === '["kerbau","kuda"]' && RPGT.mountsFor({
          level: 10,
          facts: { questsDone: 8 }
        }).includes('rusa') && !RPGT.mountsFor({
          level: 2,
          facts: {}
        }).length, 'mountsFor: tunggangan terbuka sesuai level dan quest warga');
        ok(RPGT.travelCheck({ from: 0, to: 3, now: 1e6, lastAt: 0, open: [0] }).ok === false && RPGT.travelCheck({
          from: 0,
          to: 3,
          now: 1e6,
          lastAt: 0,
          open: [0, 3]
        }).ok === true && RPGT.travelCheck({
          from: 0,
          to: 3,
          now: 1e6,
          lastAt: 1e6 - 5000,
          open: [0, 3]
        }).ok === false && RPGT.travelCheck({
          from: 0,
          to: 3,
          now: 1e6,
          lastAt: 0,
          open: [0, 3],
          paused: true
        }).ok === false, 'travelCheck: titik harus terbuka, ada jeda, dan patuh jeda guru');
        const mv = await k2.wait(type('mount'));
        ok(
          mv.mount === null
              && Array.isArray(mv.open)
              && mv.travel.open.includes(0)
              && mv.travel.open.includes(1)
              && !mv.travel.open.includes(3),
          'status tunggangan dikirim setelah welcome (Pos 1 terbuka karena sudah dimulai)'
        );
        k2.send({ type: 'mount', id: 'kuda' });
        ok((await k2.wait(type('mount'))).ok === false, 'tunggangan yang belum terbuka ditolak server');
        k2.send({ type: 'travel', to: 1 });
        ok(/dunia dulu/.test((await k2.wait(type('travel'))).message), 'perjalanan cepat dari lobi ditolak');
        k2.send({ type: 'spawn', island: 0 });
        await k2.wait(type('spawned'));
        k2.send({ type: 'travel', to: 3 });
        ok((await k2.wait(type('travel'))).ok === false, 'perjalanan cepat ke pos yang belum dikunjungi ditolak');
        k2.send({ type: 'travel', to: 1 });
        const tp = await k2.wait(type('teleport'));
        const tr = await k2.wait(type('travel'));
        ok(
          tr.ok === true && tp.reason === 'travel' && W.islandAt(tp.x, tp.y) === 1,
          'perjalanan cepat ke Pos 1 memindahkan pemain ke pulau tujuan'
        );
        k2.send({ type: 'travel', to: 0 });
        ok(
          /Tunggu \d+ detik/.test((await k2.wait(type('travel'))).message),
          'perjalanan cepat berikutnya harus menunggu jeda'
        );
      }
      probeK.send({ type: 'admin', action: 'delete', playerId: rowK.id });
      await probeK.wait(type('admin-state'));
      probeK.ws.close();
      k2.ws.close();
    }

    // Kembalikan progres palsu di atas: uji panel guru di bawah memeriksa catatannya.
    await resetB();
    b.send({ type: 'progress', state: forged });
    await b.wait(type('progress-sync'));

    // ---------- Butik Nusantara (toko busana, sejak 1.2) ----------
    const ids = SHOP.items.map((it) => it.id);
    ok(
      new Set(ids).size === ids.length && SHOP.slots.every(
        (s) => SHOP.items.filter((it) => it.slot === s.id && it.bawaan).length === 1
      ) && SHOP.items.every(
        (it) => SHOP.slots.some((s) => s.id === it.slot) && it.price >= 0 && it.name && it.origin
      ),
      'katalog butik: id unik, satu barang bawaan per slot, harga & asal lengkap'
    );
    // A punya 80 poin (Pos 1 benar semua + segel). Saldo = skor − dibelanjakan; skor tidak berkurang.
    a.drain(type('wardrobe')); b.drain(type('player-outfit'));
    a.send({ type: 'shop', action: 'buy', item: 'siger' });
    const pricey = await a.wait(type('wardrobe'));
    ok(
      pricey.ok === false && pricey.message.includes('belum cukup') && pricey.balance === 80,
      'barang di atas saldo ditolak (saldo 80)'
    );
    a.send({ type: 'shop', action: 'buy', item: 'peci' });
    const peci = await a.wait(type('wardrobe'));
    ok(
      peci.ok
          && peci.wardrobe.owned.includes('peci')
          && peci.wardrobe.wear.kepala === 'peci'
          && peci.wardrobe.spent === 40
          && peci.balance === 40,
      'beli Peci (40 poin): langsung dipakai, saldo jadi 40'
    );
    ok((await b.wait(type('player-outfit'))).wear.kepala === 'peci', 'teman melihat busana baru');
    a.send({ type: 'shop', action: 'buy', item: 'peci' });
    ok((await a.wait(type('wardrobe'))).ok === false, 'barang yang sudah dimiliki tidak dibeli dua kali');
    a.send({ type: 'shop', action: 'wear', item: 'kawung' });
    ok((await a.wait(type('wardrobe'))).ok === false, 'busana yang belum dimiliki tidak bisa dipakai');
    a.send({ type: 'shop', action: 'buy', item: 'tidak-ada' });
    ok((await a.wait(type('wardrobe'))).ok === false, 'barang yang tidak ada di katalog ditolak');
    a.send({ type: 'shop', action: 'wear', item: 'caping' });
    ok((await a.wait(type('wardrobe'))).wardrobe.wear.kepala === 'caping', 'busana bawaan bisa dipakai lagi');
    const shopper = (await adminProbe()).players.find((p) => p.alias === 'Penjelajah07');
    ok(
      shopper.score === 80
          && shopper.shop.spent === 40
          && shopper.shop.balance === 40
          && shopper.shop.owned.includes('peci'),
      'skor tetap 80; guru melihat 40 poin dibelanjakan'
    );

    // ---------- Admin ----------
    const adm = client(); await adm.open();
    adm.send({ type: 'admin-auth', pin: '000000' });
    ok((await adm.wait(type('admin-error'))).message.includes('PIN'), 'PIN salah ditolak');
    adm.send({ type: 'admin', action: 'set-paused', value: true });
    await sleep(100);
    adm.send({ type: 'admin-auth', pin: PIN });
    await adm.wait(type('admin-welcome'));
    const snap = await adm.wait(type('admin-state'));
    ok(snap.settings.paused === false, 'perintah admin sebelum login diabaikan');
    const pa = snap.players.find((p) => p.alias === 'Penjelajah07');
    const pb = snap.players.find((p) => p.alias === 'TimTempe');
    ok(pa && pa.score === 80 && pa.online && pa.zone === 'world', 'admin melihat skor, status daring, dan zona');
    ok(pb.flags.length > 0, 'admin melihat catatan validasi untuk progres palsu');

    adm.send({ type: 'admin', action: 'set-post', pos: 2, open: false });
    const st = await a.wait((m) => m.type === 'settings' && !m.settings.openPosts.includes(2));
    ok(!('classCode' in st.settings), 'menutup Pos 2 tersiar ke pemain (tanpa membocorkan kode kelas)');

    adm.send({ type: 'admin', action: 'set-paused', value: true });
    ok((await a.wait((m) => m.type === 'settings' && m.settings.paused)).settings.paused, 'jeda tersiar');
    adm.send({ type: 'admin', action: 'set-paused', value: false });
    await a.wait((m) => m.type === 'settings' && !m.settings.paused);

    adm.send({ type: 'admin', action: 'set-music', value: false });
    ok(
      (await a.wait((m) => m.type === 'settings' && m.settings.musicOn === false)).settings.musicOn === false,
      'guru membisukan musik semua siswa'
    );
    adm.send({ type: 'admin', action: 'set-music', value: true });
    await a.wait((m) => m.type === 'settings' && m.settings.musicOn === true);

    adm.send({ type: 'admin', action: 'set-shop', value: false });
    await a.wait((m) => m.type === 'settings' && m.settings.shopOpen === false);
    a.send({ type: 'shop', action: 'buy', item: 'selendang' });
    ok((await a.wait(type('wardrobe'))).message.includes('ditutup'), 'toko yang ditutup guru menolak pembelian');
    adm.send({ type: 'admin', action: 'set-shop', value: true });
    await a.wait((m) => m.type === 'settings' && m.settings.shopOpen === true);
    a.send({ type: 'shop', action: 'buy', item: 'selendang' });
    const selendang = await a.wait(type('wardrobe'));
    ok(selendang.ok && selendang.balance === 0, 'toko dibuka lagi: Selendang (40) terbeli, saldo habis');

    // ---------- Analitik PostHog (dari server, ID acak, tanpa alias) ----------
    await sleep(400);
    const phEvents = posthogBodies.flatMap((t) => JSON.parse(t).batch);
    ok(posthogBodies.every((t) => JSON.parse(t).api_key === 'phc_uji'), 'Analitik: dikirim ke /batch/ dengan kunci proyek');
    ok(phEvents.some((e) => e.event === 'masuk') && phEvents.some((e) => e.event === 'pos_disegel'), 'Analitik: peristiwa masuk & pos disegel terkirim');
    ok(phEvents.every((e) => /^[0-9a-f]{32}$/.test(e.distinct_id) && e.properties.$geoip_disable === true), 'Analitik: ID berupa hash acak, GeoIP mati');
    ok(!posthogBodies.some((t) => /Penjelajah07|TimTempe|rahasia123/i.test(t)), 'Analitik: alias & kata sandi tidak pernah keluar');
    adm.send({ type: 'admin', action: 'set-analytics', value: false });
    await a.wait((m) => m.type === 'settings' && m.settings.analyticsOn === false);
    const phBefore = posthogBodies.length;
    const regPh = await api('register', { username: 'UjiAnalitik', password: 'analitik123' });
    const a2 = client(); await a2.open();
    a2.send({ type: 'join', session: regPh.token });
    await a2.wait(type('welcome'));
    await sleep(400);
    ok(posthogBodies.length === phBefore, 'Analitik: dimatikan guru, tidak ada yang dikirim');
    adm.send({ type: 'admin', action: 'set-analytics', value: true });
    a2.ws.close();

    // ---------- Nilai ke Google Sheets guru (setiap pos disegel) ----------
    await sleep(400);
    const shRows = sheetsBodies.flatMap((t) => JSON.parse(t).rows);
    const shSecret = JSON.parse(sheetsBodies[0] || '{}').secret;
    ok(sheetsBodies.length > 0 && /^[\w-]{20,}$/.test(shSecret || '') && sheetsBodies.every((t) => JSON.parse(t).secret === shSecret),
      'Sheets: baris dikirim ke Apps Script dengan kode rahasia server');
    const tempe = shRows.filter((r) => r.alias === 'TimTempe');
    // TimTempe diatur ulang guru berkali-kali (tiap atur ulang membuat pos dilaporkan lagi); lihat putaran yang tamat.
    const tamatAt = tempe.findIndex((r) => r.peristiwa === 'Tamat');
    const lastRun = tamatAt >= 0 ? tempe.slice(tamatAt - MISSIONS.length + 1, tamatAt + 1) : [];
    ok(lastRun.length === MISSIONS.length && new Set(lastRun.map((r) => r.pos)).size === MISSIONS.length
        && lastRun.every((r, i) => (i < MISSIONS.length - 1 ? r.peristiwa === 'Pos disegel' : true))
        && tempe[tamatAt].skor === 420 && tempe[tamatAt].nilai === 100 && tempe[tamatAt].predikat === 'A' && tempe[tamatAt].segel === MISSIONS.length,
      'Sheets: satu baris per pos disegel, pos terakhir "Tamat" dengan skor 420 / nilai 100 / A');
    ok(shRows.every((r) => Object.keys(r).sort().join() === 'alias,nilai,peristiwa,pjbl,pjblMaks,pos,predikat,regu,segel,skor,skorMaks,waktu'),
      'Sheets: hanya kolom nilai yang dikirim (tanpa jawaban, tulisan, atau pesan)');
    adm.send({ type: 'admin', action: 'set-sheets-url', url: 'http://contoh.local/curi' });
    ok(/script\.google\.com/.test((await adm.wait(type('admin-error'))).message), 'Sheets: URL selain Apps Script ditolak');
    adm.send({ type: 'admin', action: 'sheets-info' });
    const shInfo = await adm.wait(type('admin-sheets'));
    ok(shInfo.fromEnv && shInfo.secret === shSecret && shInfo.on && shInfo.sent >= shRows.length, 'Sheets: info admin (URL dari env, rahasia, jumlah terkirim)');
    adm.send({ type: 'admin', action: 'sheets-test' });
    await adm.wait(type('admin-ok'));
    await sleep(400);
    ok(sheetsBodies.flatMap((t) => JSON.parse(t).rows).some((r) => r.peristiwa === 'Uji koneksi'), 'Sheets: baris uji terkirim');
    adm.send({ type: 'admin', action: 'set-sheets', value: false });
    await adm.wait(type('admin-ok'));
    const shBefore = sheetsBodies.length;
    adm.send({ type: 'admin', action: 'sheets-test' });
    ok(/dimatikan/.test((await adm.wait(type('admin-error'))).message), 'Sheets: dimatikan guru, baris uji ditolak');
    await sleep(400);
    ok(sheetsBodies.length === shBefore, 'Sheets: dimatikan guru, tidak ada yang dikirim');
    adm.send({ type: 'admin', action: 'set-sheets', value: true });
    await adm.wait(type('admin-ok'));

    // ---------- Sosial 2.1: teman, pesan pribadi, hadiah, duel Adu Fakta ----------
    ok(
      (await fetch(`http://localhost:${PORT}/social.js`)).status === 200
          && (await fetch(`http://localhost:${PORT}/play`).then((r) => r.text())).includes('social.js'),
      'Sosial: social.js disajikan dan dimuat play.html'
    );
    a.send({ type: 'social', action: 'dm', id: pb.id, text: 'halo' });
    ok(
      /hanya untuk teman/.test((await a.wait(type('social-error'))).message),
      'Sosial: pesan pribadi ke yang bukan teman ditolak'
    );
    a.send({ type: 'social', action: 'request', id: pb.id });
    const reqB = await b.wait((m) => m.type === 'social' && m.incoming.some((x) => x.id === pa.id));
    ok(/Penjelajah07/.test(reqB.note || ''), 'Sosial: permintaan pertemanan sampai ke B');
    b.send({ type: 'social', action: 'accept', id: pa.id });
    const frA = await a.wait((m) => m.type === 'social' && m.friends.some((x) => x.id === pb.id));
    ok(!frA.outgoing.length && frA.gifts.max === 5, 'Sosial: B menerima, keduanya berteman');
    a.send({ type: 'social', action: 'dm', id: pb.id, text: 'Ayo ke Pos 3!' });
    const dmB = await b.wait(type('dm'));
    const dmAdm = await adm.wait(type('dm'));
    ok(
      dmB.entry.text === 'Ayo ke Pos 3!' && dmB.entry.fromAlias === 'Penjelajah07' && dmAdm.entry.id === dmB.entry.id,
      'Sosial: pesan pribadi sampai ke teman dan terbaca guru'
    );
    a.send({ type: 'social', action: 'dm', id: pb.id, text: 'lagi' });
    ok(/Tunggu sebentar/.test((await a.wait(type('social-error'))).message), 'Sosial: pesan pribadi beruntun dibatasi');
    const giftItem = KD.NODES[2][0];
    a.send({ type: 'social', action: 'gift', id: pb.id, item: 'papeda' });
    ok(
      /tidak ada di tasmu/.test((await a.wait(type('social-error'))).message),
      'Sosial: hadiah yang tidak dimiliki ditolak'
    );
    a.drain(type('kampung')); b.drain(type('kampung'));
    a.send({ type: 'social', action: 'gift', id: pb.id, item: giftItem, note: 'Untuk quest' });
    const kA = await a.wait(type('kampung'));
    const kB = await b.wait(type('kampung'));
    ok(
      !kA.state.items[giftItem] && kB.state.items[giftItem] === 1,
      'Sosial: hadiah memindahkan bahan dari tas A ke tas B'
    );
    ok(
      (await b.wait((m) => m.type === 'dm' && m.entry.gift)).entry.text === 'Untuk quest',
      'Sosial: hadiah beserta catatannya tercatat sebagai pesan'
    );
    ok(
      ((await a.wait((m) => m.type === 'rpg' && m.rpg.facts.giftsGiven === 1)).rpg.parts.find((x) => x.id === 'social')
          || {}).xp === 4,
      'Sosial: memberi hadiah menambah XP'
    );
    adm.send({ type: 'admin', action: 'dms' });
    const dl = (await adm.wait(type('admin-dms'))).list;
    ok(
      dl.length === 2 && dl[1].gift && dl[1].gift.item === giftItem,
      'Sosial: guru membaca semua pesan pribadi dan catatan hadiah'
    );
    adm.send({ type: 'admin', action: 'set-social', value: false });
    await a.wait((m) => m.type === 'settings' && m.settings.socialOn === false);
    a.send({ type: 'social', action: 'gift', id: pb.id, item: giftItem });
    ok(
      /dimatikan guru/.test((await a.wait(type('social-error'))).message),
      'Sosial: guru bisa mematikan teman & hadiah'
    );
    adm.send({ type: 'admin', action: 'set-social', value: true });
    await a.wait((m) => m.type === 'settings' && m.settings.socialOn === true);

    adm.send({ type: 'admin', action: 'set-duel', value: false });
    await a.wait((m) => m.type === 'settings' && m.settings.duelOn === false);
    a.send({ type: 'duel', action: 'invite', id: pb.id });
    ok(/dimatikan guru/.test((await a.wait(type('duel-error'))).message), 'Duel: guru bisa mematikan duel');
    adm.send({ type: 'admin', action: 'set-duel', value: true });
    await a.wait((m) => m.type === 'settings' && m.settings.duelOn === true);
    a.send({ type: 'duel', action: 'invite', id: pb.id });
    const inv = await b.wait(type('duel-invite'));
    ok(
      inv.from === pa.id && inv.alias === 'Penjelajah07' && inv.expiresAt > Date.now(),
      'Duel: tantangan sampai ke lawan'
    );
    b.send({ type: 'duel', action: 'accept', id: pa.id });
    for (let r = 1; r <= 5; r += 1) {
      const qa = (await a.wait(
        (m) => m.type === 'duel' && m.duel.state === 'question' && m.duel.round === r,
        6000
      )).duel;
      if (r === 1) {
        ok(qa.q.text && !('answer' in qa.q) && !qa.reveal && qa.you === 0, 'Duel: soal dikirim tanpa kunci jawaban');
        a.send({ type: 'duel', action: 'answer', round: 1, a: keyOf(qa.q.id) });
        ok(/Baca dulu/.test((await a.wait(type('duel-error'))).message), 'Duel: jawaban kilat (< 1,2 detik) ditolak');
      }
      await sleep(1250);
      a.send({ type: 'duel', action: 'answer', round: r, a: keyOf(qa.q.id) });
      b.send({ type: 'duel', action: 'answer', round: r, a: r <= 2 ? keyOf(qa.q.id) : wrongOf(qa.q.id) });
      const rv = (await a.wait((m) => m.type === 'duel' && m.duel.state === 'reveal' && m.duel.round === r, 4000)).duel;
      if (r === 1) ok(
        rv.reveal.answer === keyOf(qa.q.id) && rv.reveal.explain && rv.score.join() === '1,1',
        'Duel: pembahasan dan skor tampil setelah keduanya menjawab'
      );
    }
    const endA = (await a.wait((m) => m.type === 'duel' && m.duel.state === 'end', 4000)).duel;
    ok(
      endA.result.winner === 0 && endA.score.join() === '5,2',
      'Duel: 5 soal, skor dihitung server, pemenang ditentukan'
    );
    ok(
      (await a.wait((m) => m.type === 'rpg' && m.rpg.badges.includes('penantang'))).rpg.facts.duelWins === 1,
      'Duel: pemenang mendapat lencana dan XP'
    );
    ok(
      (await b.wait((m) => m.type === 'duel' && m.duel.state === 'end')).duel.you === 1,
      'Duel: kedua pemain menerima hasil akhir'
    );
    a.drain(type('duel')); b.drain(type('duel'));
    b.send({ type: 'duel', action: 'invite', id: pa.id });
    await a.wait(type('duel-invite'));
    a.send({ type: 'duel', action: 'accept', id: pb.id });
    await b.wait((m) => m.type === 'duel' && m.duel.state === 'start');
    a.send({ type: 'duel', action: 'leave' });
    const ff = (await b.wait((m) => m.type === 'duel' && m.duel.state === 'end')).duel;
    ok(ff.result.reason === 'menyerah' && ff.result.winner === 0, 'Duel: yang menyerah kalah');
    const socB = (await adminProbe()).players.find((p) => p.id === pb.id).social;
    ok(
      socB.duels === 1 && socB.wins === 0 && socB.friends.includes('Penjelajah07') && !socB.inDuel,
      'Duel: menyerah sebelum soal ke-2 tidak dicatat sebagai kemenangan'
    );

    adm.send({ type: 'admin', action: 'announce', text: 'Kumpul di Pos 3' });
    ok((await b.wait(type('announce'))).text === 'Kumpul di Pos 3', 'pengumuman diterima pemain');

    adm.send({ type: 'admin', action: 'teleport', playerId: pa.id, x: W.spawn.x, y: W.spawn.y });
    ok(Math.round((await a.wait(type('teleport'))).x) === W.spawn.x, 'admin memindahkan pemain');

    b.send({ type: 'chat', text: 'Halo tim!' });
    ok((await a.wait(type('chat'))).entry.text === 'Halo tim!', 'obrolan tersiar');
    adm.send({ type: 'admin', action: 'mute', playerId: pb.id, value: true });
    await b.wait(type('muted'));
    await sleep(1600);
    b.send({ type: 'chat', text: 'tes' });
    ok((await b.wait(type('notice'))).message.includes('dibisukan'), 'pemain yang dibisukan tidak bisa mengobrol');
    b.send({ type: 'social', action: 'dm', id: pa.id, text: 'tes' });
    ok(
      /dibisukan/.test((await b.wait(type('social-error'))).message),
      'pemain yang dibisukan tidak bisa mengirim pesan pribadi'
    );

    // ---------- Rekap Jawaban Siswa untuk guru (1.7) ----------
    const rkFiles = await Promise.all([
      'admin-rekap.js',
      'xlsx.js',
      'rekap-core.js'
    ].map((f) => fetch(`http://localhost:${PORT}/${f}`).then((r) => r.status)));
    ok(
      rkFiles[0] === 200
          && rkFiles[1] === 200
          && rkFiles[2] === 404
          && (await fetch(`http://localhost:${PORT}/admin`).then((r) => r.text())).includes('admin-rekap.js'),
      'Rekap: skrip panel guru disajikan, penyusun rekap hanya ada di server'
    );
    adm.send({ type: 'admin', action: 'rekap' });
    const rk = (await adm.wait(type('admin-rekap'))).rekap;
    const sA = rk.siswa.find((s) => s.siswa === 'Penjelajah07');
    ok(
      rk.siswa.length === 3 // Penjelajah07, TimTempe, UjiAnalitik
          && rk.meta.maksEkspedisi === 420
          && sA.skor === 80
          && sA.nilai === 19
          && sA.predikat === 'D'
          && sA.segel === 1
          && sA.pos1 === 2
          && sA.ekspBenar === 2,
      'Rekap: ringkasan nilai per siswa sama dengan skor server'
    );
    const jA = rk.jawaban.filter((j) => j.siswa === 'Penjelajah07' && j.bagian === 'Ekspedisi');
    ok(
      jA.length === 2 && jA.every(
        (j) => j.pos === 1
            && j.soal
            && j.hasil === 'Benar'
            && j.poin === 30
            && j.jawaban
            && j.jawaban === j.kunci
            && /^Kasus \d+\/100/.test(j.keterangan)
      ),
      'Rekap: jawaban Ekspedisi lengkap dengan soal & kunci kasus siswa, hasil, dan poin'
    );
    const pjA = rk.jawaban.find((j) => j.siswa === 'Penjelajah07' && j.butir === 'P1Q1');
    ok(
      pjA && pjA.hasil === 'Salah' && pjA.jawaban.startsWith('A.') && pjA.kunci.startsWith('C.') && pjA.poin === null,
      'Rekap: pilihan pribadi PjBL dinilai dengan kunci (huruf sesuai dokumen PjBL)'
    );
    const anP = rk.analisis.find((x) => x.butir === 'P1Q1');
    const anE = rk.analisis.find((x) => x.butir === 'E1.1');
    ok(
      anP.dijawab === 1
          && anP.benar === 0
          && anP.sebaran.find((o) => o.pilihan.startsWith('A.')).n === 1
          && anP.keliru.startsWith('A.')
          && anE.dijawab === 2
          && anE.persen === 100
          && anE.tingkat === 'Mudah'
          && anE.dayaBeda === null,
      'Rekap: analisis butir menghitung % benar, tingkat kesukaran, dan sebaran pilihan'
    );
    const bosAn = rk.analisis.filter((x) => x.bagian === 'Bos Mitos Gizi');
    ok(
      bosAn.length === BOSSQ.questions.length && bosAn.reduce(
        (n, x) => n + x.dijawab,
        0
      ) === 4 && bosAn.reduce((n, x) => n + x.benar, 0) === 3 && sA.bosBenar === 3 && sA.bosDijawab === 3,
      'Rekap: jawaban Bos Mitos Gizi tercatat per soal (3 tepat dari 4) dan per siswa'
    );
    ok(
      rk.jawaban.some((j) => j.siswa === 'Penjelajah07' && j.butir === 'K-laras-kuis' && j.hasil === 'Benar'),
      'Rekap: kuis warga Kampung tercatat'
    );
    ok(
      rk.tulisan.some(
        (t) => t.siswa === 'TimTempe' && t.jenis === 'Alasan Paspor' && t.pos === 1 && t.isi.includes('protein')
      ),
      'Rekap: alasan Paspor masuk lembar Tulisan Siswa'
    );
    adm.send({ type: 'admin', action: 'detail', playerId: pa.id });
    const det = (await adm.wait(type('admin-detail'))).player;
    ok(
      det.rekap
          && det.rekap.siswa.length === 1
          && det.rekap.jawaban.length === rk.jawaban.filter((j) => j.sid === pa.id).length,
      'Rekap: dialog Detail memuat jawaban siswa itu saja'
    );

    // Menu Juara (Pos 6): tersimpan → panel guru diberi tahu → lembar Menu Juara di rekap memuat totalnya.
    const pdfStatus = Math.max(...(await Promise.all(['pdf-mini.js', 'menu-core.js', 'menu-pdf.js'].map((f) => fetch(`http://localhost:${PORT}/${f}`).then((r) => r.status)))));
    const mjState = fakeState();
    const mjAt = new Date().toISOString();
    mjState.posts[6] = { started: true, sealed: false, step: 'review', reached: 2,
      initial: { menuName: 'Nasi Jagung Pepes Ikan', target: 'Siswa SMA', mealTime: 'Makan siang', rationale: 'Protein ikan dari Pos 1.', missingNote: '', changeReason: '', savedAt: mjAt,
        ingredients: [
          { name: 'Jagung', form: 'olahan', grams: '150', energy: '100', protein: '3,4', fiber: '2', source: 'TKPI' },
          { name: 'Ikan kembung', form: 'olahan', grams: '50', energy: '112', protein: '22', fiber: '', source: 'TKPI' }
        ] },
      review: {
        checks: [],
        reviewer: '',
        notes: '',
        savedAt: null
      }, revision: null, reflection: { learned: '', contribution: '' } };
    a.send({ type: 'progress', state: mjState });
    const mjNote = await adm.wait(type('menu-juara'));
    ok(
      pdfStatus === 200
          && mjNote.alias === 'Penjelajah07'
          && mjNote.menu === 'Nasi Jagung Pepes Ikan'
          && !mjNote.sealed,
      'Menu Juara: panel guru langsung diberi tahu saat siswa menyimpan rancangan'
    );
    adm.send({ type: 'admin', action: 'rekap' });
    const mjRow = (await adm.wait(type('admin-rekap'))).rekap.menu.find((r) => r.siswa === 'Penjelajah07');
    ok(
      mjRow
          && mjRow.menu === 'Nasi Jagung Pepes Ikan'
          && mjRow.energi === 206
          && mjRow.protein === 16.1
          && mjRow.serat === 3
          && mjRow.dataKurang === 1
          && mjRow.bahan.length === 2
          && mjRow.status === 'Draf',
      'Menu Juara: rekap memuat menu dengan total gizi seperti game.js'
    );

    a.drain(type('wardrobe'));
    adm.send({ type: 'admin', action: 'reset', playerId: pa.id });
    ok(Boolean(await a.wait(type('reset'))), 'atur ulang progres sampai ke pemain');
    const emptied = await a.wait(type('wardrobe'));
    ok(
      emptied.wardrobe.owned.length === 0
          && emptied.wardrobe.spent === 0
          && emptied.wardrobe.wear.leher === 'syal-tumpal',
      'atur ulang progres ikut mengosongkan lemari'
    );

    adm.send({ type: 'admin', action: 'kick', playerId: pb.id });
    await b.wait(type('kicked'));
    ok((await api('login', {
      username: 'TimTempe',
      password: 'tempe12345'
    })).status === 403, 'akun yang dikeluarkan tidak bisa masuk lagi');

    adm.send({ type: 'admin', action: 'set-class-code', code: 'XI-IPA-2' });
    await adm.wait(type('admin-ok'));
    ok((await api('status')).needsClassCode === true, 'status memberi tahu kode kelas dibutuhkan');
    ok((await api('register', {
      username: 'Tamu01',
      password: 'abcdef1'
    })).status === 403, 'daftar tanpa kode kelas ditolak');
    ok((await api('register', {
      username: 'Tamu01',
      password: 'abcdef1',
      classCode: 'xi-ipa-2'
    })).status === 201, 'daftar dengan kode kelas diterima');

    adm.send({ type: 'admin', action: 'export' });
    const exp = await adm.wait(type('admin-export'));
    ok(
      exp.data.players.length === 4 && exp.data.players.every((p) => !('passHash' in p) && !('sessions' in p)),
      'ekspor tanpa kata sandi/sesi'
    );
    ok(Array.isArray(exp.data.dms) && exp.data.dms.length === 2, 'pesan pribadi ikut diekspor');
    ok(
      Array.isArray(exp.data.audit)
          && exp.data.audit.some((e) => e.action === 'admin-login')
          && exp.data.audit.some((e) => e.action === 'set-class-code'),
      'jejak audit guru tercatat dan ikut diekspor'
    );

    adm.send({ type: 'admin', action: 'reset-password', playerId: pa.id });
    const pw = await adm.wait(type('admin-password'));
    await a.wait(type('kicked'));
    ok((await api('login', {
      username: 'Penjelajah07',
      password: 'rahasia123'
    })).status === 401, 'kata sandi lama tidak berlaku setelah diatur ulang');
    const relog = await api('login', { username: 'Penjelajah07', password: pw.password });
    ok(relog.status === 200, 'masuk dengan kata sandi sementara dari guru');
    const c = client(); await c.open();
    c.send({ type: 'join', session: relog.token });
    ok(Boolean(await c.wait(type('welcome'))), 'bergabung lagi setelah atur ulang kata sandi');
    ok(Boolean((await c.wait(type('wardrobe'))).wardrobe.wear), 'lemari busana dikirim saat bergabung');
    ok(Boolean((await c.wait(type('pjbl'))).summary), 'data PjBL dikirim saat bergabung');

    [a, b, c, adm].forEach((x) => x.ws.close());

    // ---------- Masuk dengan Google (Google tiruan) ----------
    {
      const G = `http://localhost:${PORT}/api/auth/google`;
      const frag = (r) => new URLSearchParams((r.headers.get('location') || '').split('#')[1] || '');
      const start = async (fetchStart) => {
        const r = await fetchStart();
        const loc = new URL(r.headers.get('location'));
        const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
        return { state: loc.searchParams.get('state'), cookie, loc };
      };
      const back = (st, code, cookie = st.cookie) => fetch(`${G}/callback?state=${st.state}&code=${code}`, { redirect: 'manual', headers: { Cookie: cookie } });
      const status = await api('status');
      ok(status.google === true, 'Google: /api/status melaporkan login Google aktif');
      const s1 = await start(() => fetch(G, { redirect: 'manual' }));
      ok(s1.loc.origin === 'https://accounts.google.com' && s1.loc.searchParams.get('client_id') === 'uji-klien'
          && s1.loc.searchParams.get('scope') === 'openid email' && s1.cookie.startsWith('nutra_gstate='),
        'Google: /api/auth/google mengarah ke halaman Google (scope openid email) + cookie state');
      const noCookie = frag(await back(s1, 'kode-g1', 'nutra_gstate=palsu'));
      ok(noCookie.has('g-error') && !noCookie.has('g-daftar'), 'Google: state tanpa cookie yang cocok ditolak (anti login-CSRF)');
      const s2 = await start(() => fetch(G, { redirect: 'manual' }));
      const f2 = frag(await back(s2, 'kode-g1'));
      ok(f2.get('g-daftar') && f2.get('email') === 'g1@contoh.sch.id' && f2.get('alias') === 'penjelajahg1',
        'Google: dengan kode kelas aktif, akun baru diminta kode kelas sekali (alias dari email sudah terisi)');
      ok(frag(await back(s2, 'kode-g1')).has('g-error'), 'Google: state tidak bisa dipakai dua kali');
      const reg = await api('register', { username: 'googler1', googleTicket: f2.get('g-daftar'), classCode: 'XI-IPA-2' });
      ok(reg.status === 201 && reg.user.google === 'g1@contoh.sch.id', 'Google: daftar dengan tiket tanpa kata sandi');
      ok((await api('register', { username: 'googler2', googleTicket: f2.get('g-daftar'), classCode: 'XI-IPA-2' })).status === 400, 'Google: tiket daftar hanya sekali pakai');
      const s3 = await start(() => fetch(G, { redirect: 'manual' }));
      const f3 = frag(await back(s3, 'kode-g1'));
      const me = f3.get('g-token') ? await api('me', null, f3.get('g-token')) : {};
      ok(me.status === 200 && me.user.username === 'googler1', 'Google: masuk lagi langsung memberi sesi akun yang sama');
      // Tautkan akun kelas yang sudah ada.
      const link = await fetch(`http://localhost:${PORT}/api/google-link`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${relog.token}` }, body: '{}' });
      const lj = await link.json();
      const s4 = { state: new URL(lj.url).searchParams.get('state'), cookie: (link.headers.get('set-cookie') || '').split(';')[0] };
      ok(frag(await back(s4, 'kode-g2')).get('g-linked') === '1', 'Google: akun lama bisa ditautkan dari lobi');
      const s5 = await start(() => fetch(G, { redirect: 'manual' }));
      const me2 = await api('me', null, frag(await back(s5, 'kode-g2')).get('g-token'));
      ok(me2.status === 200 && me2.user.id === relog.user.id, 'Google: akun tertaut masuk ke akun dan progres lama');
      ok(frag(await back(await start(() => fetch(G, { redirect: 'manual' })), 'salah')).has('g-error'), 'Google: kode yang ditolak Google tidak memberi sesi');
      // Tanpa kode kelas: akun baru langsung dibuat dan langsung masuk, alias dari bagian depan email.
      const ga = client(); await ga.open();
      ga.send({ type: 'admin-auth', pin: PIN }); await ga.wait(type('admin-state'));
      ga.send({ type: 'admin', action: 'set-class-code', code: '' }); await sleep(150); ga.ws.close();
      const f6 = frag(await back(await start(() => fetch(G, { redirect: 'manual' })), 'kode-googler1'));
      const me6 = f6.get('g-token') ? await api('me', null, f6.get('g-token')) : {};
      ok(f6.get('g-new') === '1' && me6.status === 200 && me6.user.username === 'googler12' && me6.user.google === 'googler1@contoh.sch.id',
        'Google: tanpa kode kelas akun baru otomatis masuk dengan alias dari email (diberi angka bila sudah dipakai)');
    }

    // ---------- Pembatas masuk (kode kelas sudah dikosongkan di atas) ----------
    {
      // Pembatas masuk: satu kelas satu IP. Pendaftaran serentak tidak saling blokir; tebak sandi dibatasi per akun.
      const serentak = await Promise.all(Array.from({ length: 14 }, (_, i) => api('register', { username: 'Serentak' + i, password: 'serentak123' })));
      ok(serentak.every((r) => r.status === 201), '14 pendaftaran serentak dari satu IP semuanya berhasil');
      const tebak = [];
      for (let i = 0; i < 11; i++) tebak.push((await api('login', { username: 'Serentak0', password: 'tebak' + i })).status);
      ok(tebak.slice(0, 10).every((s) => s === 401) && tebak[10] === 429, 'tebak sandi satu akun dikunci setelah 10 kali gagal');
      ok((await api('login', { username: 'Serentak1', password: 'serentak123' })).status === 200, 'akun lain di IP yang sama tetap bisa masuk');
      }

    // ---------- Akun staf panel guru (2.2). Harus paling akhir: setelah akun pertama ada, PIN tidak membuka panel. ----------
    {
      const st = await fetch(`http://localhost:${PORT}/api/status`).then((r) => r.json());
      ok(st.staffSetup === true, 'Staf: server tanpa akun staf meminta penyiapan');
      ok((await fetch(`http://localhost:${PORT}/admin-staff.js`)).status === 200, 'Staf: skrip panel akun staf disajikan');
      const pinWs = client(); await pinWs.open();
      pinWs.send({ type: 'admin-auth', pin: PIN });
      const w0 = await pinWs.wait(type('admin-welcome'));
      ok(w0.setupNeeded && w0.me.pinMode && w0.perms.includes('staff-create'), 'Staf: mode PIN berkuasa penuh dan diminta membuat Administrator');
      pinWs.send({ type: 'admin', action: 'staff-create', username: 'bu.elvi', name: 'Bu Elvi', role: 'guru', password: 'pendek' });
      ok(/10/.test((await pinWs.wait(type('admin-error'))).message), 'Staf: kata sandi staf kurang dari 10 karakter ditolak');
      pinWs.send({ type: 'admin', action: 'staff-create', username: 'bu.elvi', name: 'Bu Elvi', role: 'guru', password: 'Gizi-Seimbang-2026' });
      ok((await pinWs.wait(type('admin-relogin'))).username === 'bu.elvi', 'Staf: akun pertama dibuat dan sesi PIN diminta masuk ulang');
      pinWs.send({ type: 'admin', action: 'set-paused', value: true }); // harus diabaikan
      await sleep(150);
      pinWs.ws.close();
      ok((await fetch(`http://localhost:${PORT}/api/status`).then((r) => r.json())).staffSetup === false, 'Staf: penyiapan selesai');

      const pinAgain = client(); await pinAgain.open();
      pinAgain.send({ type: 'admin-auth', pin: PIN });
      ok((await pinAgain.wait(type('admin-error'))).code === 'use-account', 'Staf: PIN tidak lagi membuka panel');
      pinAgain.ws.close();

      const login = async (username, password) => {
        const w = client(); await w.open();
        w.send({ type: 'admin-auth', username, password });
        const tok = await w.wait((m) => m.type === 'admin-token' || m.type === 'admin-error');
        if (tok.type === 'admin-error') return { w, error: tok };
        return { w, token: tok.token, welcome: await w.wait(type('admin-welcome')) };
      };
      ok(Boolean((await login('bu.elvi', 'salah-salah-salah')).error), 'Staf: kata sandi salah ditolak');
      const el = await login('BU.ELVI', 'Gizi-Seimbang-2026');
      ok(el.welcome && el.welcome.me.role === 'administrator', 'Staf: akun pertama selalu Administrator (nama pengguna tidak peka huruf besar)');
      const E = el.w;
      ok((await E.wait(type('admin-state'))).settings.paused === false, 'Staf: soket PIN lama tidak bisa memberi perintah lagi');
      E.send({ type: 'admin', action: 'staff-create', username: 'pak.budi', name: 'Pak Budi', role: 'guru' });
      ok((await E.wait(type('admin-error'))).code === 'sudo', 'Staf: membuat akun staf butuh konfirmasi kata sandi');
      E.send({ type: 'admin', action: 'staff-create', username: 'pak.budi', name: 'Pak Budi', role: 'guru', confirm: 'bukan-sandinya' });
      ok((await E.wait(type('admin-error'))).code === 'sudo', 'Staf: konfirmasi dengan kata sandi salah ditolak');
      E.send({ type: 'admin', action: 'staff-create', username: 'pak.budi', name: 'Pak Budi', role: 'guru', confirm: 'Gizi-Seimbang-2026' });
      const tmpG = await E.wait(type('admin-staff-password'));
      E.send({ type: 'admin', action: 'staff-create', username: 'tamu.amat', name: 'Pengamat', role: 'pengamat' });
      const tmpP = await E.wait(type('admin-staff-password')); // jendela konfirmasi 5 menit masih terbuka
      ok(tmpG.username === 'pak.budi' && tmpP.password.length >= 10, 'Staf: Guru dan Pengamat dibuat dengan kata sandi sementara');

      const gu = await login('pak.budi', tmpG.password);
      ok(gu.welcome.me.mustChange === true, 'Staf: kata sandi sementara wajib diganti');
      gu.w.send({ type: 'admin', action: 'set-paused', value: true });
      ok(/Ganti kata sandi/.test((await gu.w.wait(type('admin-error'))).message), 'Staf: sebelum ganti sandi, perintah ditolak');
      gu.w.send({ type: 'admin', action: 'me-password', old: tmpG.password, password: 'Budi-Mengajar-99' });
      ok((await gu.w.wait(type('admin-me'))).me.mustChange === false, 'Staf: Guru mengganti kata sandi sementara');
      gu.w.send({ type: 'admin', action: 'set-paused', value: false });
      ok(Boolean(await gu.w.wait(type('admin-ok'))), 'Staf: Guru boleh mengendalikan sesi');
      const victim = Object.values((await (async () => { E.send({ type: 'admin-refresh' }); return E.wait(type('admin-state')); })()).players)[0];
      gu.w.send({ type: 'admin', action: 'delete', playerId: victim.id });
      ok(/tidak boleh/.test((await gu.w.wait(type('admin-error'))).message), 'Staf: Guru tidak boleh menghapus siswa');
      gu.w.send({ type: 'admin', action: 'staff-list' });
      ok(/tidak boleh/.test((await gu.w.wait(type('admin-error'))).message), 'Staf: Guru tidak boleh mengelola akun staf');
      gu.w.send({ type: 'admin', action: 'reset-password', playerId: victim.id });
      ok((await gu.w.wait(type('admin-error'))).code === 'sudo', 'Staf: atur ulang sandi siswa oleh Guru minta konfirmasi');

      const pg = await login('tamu.amat', tmpP.password);
      pg.w.send({ type: 'admin', action: 'me-password', old: tmpP.password, password: 'Hanya-Melihat-77' });
      await pg.w.wait(type('admin-me'));
      ok(pg.welcome.dms.length === 0 && !pg.welcome.perms.includes('dms'), 'Staf: Pengamat tidak menerima pesan pribadi siswa');
      pg.w.send({ type: 'admin', action: 'set-paused', value: true });
      ok(/tidak boleh/.test((await pg.w.wait(type('admin-error'))).message), 'Staf: Pengamat tidak boleh mengubah sesi');
      pg.w.send({ type: 'admin', action: 'detail', playerId: victim.id });
      ok(Boolean(await pg.w.wait(type('admin-detail'))), 'Staf: Pengamat boleh melihat detail siswa');

      // Sesi dilanjutkan dengan token, dicabut saat peran diubah.
      const re = client(); await re.open();
      re.send({ type: 'admin-auth', token: el.token });
      ok((await re.wait(type('admin-welcome'))).me.username === 'bu.elvi', 'Staf: sesi dilanjutkan dengan token');
      re.ws.close();
      const budi = (await (async () => { E.send({ type: 'admin', action: 'staff-list' }); return E.wait(type('admin-staff')); })()).list.find((s) => s.username === 'pak.budi');
      E.send({ type: 'admin', action: 'staff-update', staffId: budi.id, role: 'pengamat' });
      ok(Boolean(await gu.w.wait(type('admin-logout'))), 'Staf: mengubah peran mengeluarkan sesi akun itu');
      const me = (await (async () => { E.send({ type: 'admin', action: 'staff-list' }); return E.wait(type('admin-staff')); })()).list.find((s) => s.username === 'bu.elvi');
      E.send({ type: 'admin', action: 'staff-delete', staffId: me.id });
      ok(/sendiri/.test((await E.wait(type('admin-error'))).message), 'Staf: Administrator tidak bisa menghapus akunnya sendiri');
      E.send({ type: 'admin', action: 'staff-update', staffId: me.id, role: 'guru' });
      ok(Boolean(await E.wait(type('admin-error'))), 'Staf: Administrator terakhir tidak bisa diturunkan');

      E.send({ type: 'admin', action: 'audit-list' });
      const log = (await E.wait(type('admin-audit'))).list;
      ok(log.some((x) => x.action === 'set-paused' && x.by === 'pak.budi' && x.role === 'guru'), 'Staf: log audit mencatat pelaku dan perannya');

      // PIN pemulihan: kata sandi baru, sesi lama dikeluarkan.
      const rec = client(); await rec.open();
      rec.send({ type: 'admin-auth', pin: '000000', recover: 'bu.elvi', password: 'Pulih-Kembali-2026' });
      ok(/PIN/.test((await rec.wait(type('admin-error'))).message), 'Staf: PIN pemulihan salah ditolak');
      rec.send({ type: 'admin-auth', pin: PIN, recover: 'bu.elvi', password: 'Pulih-Kembali-2026' });
      ok((await rec.wait(type('admin-recovered'))).username === 'bu.elvi', 'Staf: PIN memulihkan kata sandi Administrator');
      ok(Boolean(await E.wait(type('admin-logout'))), 'Staf: pemulihan mengeluarkan sesi lama');
      rec.ws.close();
      ok(Boolean((await login('bu.elvi', 'Pulih-Kembali-2026')).welcome), 'Staf: masuk dengan kata sandi hasil pemulihan');
      [E, gu.w, pg.w].forEach((x) => x.ws.close());
    }
  } catch (err) {
    console.error('✗ Uji berhenti:', err.message);
    failures += 1;
  } finally {
    // Tunggu server berhenti (ia menyimpan data dan cadangan terakhir) sebelum folder uji dihapus.
    await new Promise((r) => { server.once('exit', r); server.kill(); });
    fakeGoogle.close();
    fakePosthog.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log(failures ? `\n${failures} uji gagal` : '\nSemua uji lulus');
    process.exit(failures ? 1 : 0);
  }
})();
