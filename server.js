'use strict';
/*
 * Server kelas NUTRANTARA.
 * - Menyajikan berkas statis permainan dan panel admin.
 * - WebSocket /ws untuk dunia bersama, obrolan, sinkronisasi progres, dan kendali guru.
 * - Data kelas disimpan di data/classroom.json pada komputer guru (alias saja, tanpa identitas pribadi).
 *
 * Jalankan: npm start   (PIN admin: variabel NUTRANTARA_ADMIN_PIN, atau dibuat acak saat start)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const vm = require('vm');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.NUTRANTARA_DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'classroom.json');
const PRODUCTION = process.env.NODE_ENV === 'production';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
if (PRODUCTION && !/^\S{6,64}$/.test(process.env.NUTRANTARA_ADMIN_PIN || '')) {
  console.error('[config] NODE_ENV=production membutuhkan NUTRANTARA_ADMIN_PIN (6–64 karakter, tanpa spasi).');
  process.exit(1);
}
if (PRODUCTION && process.env.NUTRANTARA_ADMIN_PIN.length < 10) console.warn('[config] PIN admin kurang dari 10 karakter: mudah ditebak atau terbaca saat layar guru diproyeksikan. Disarankan ≥ 10 karakter.');
const ADMIN_PIN = String(process.env.NUTRANTARA_ADMIN_PIN || crypto.randomInt(100000, 1000000));
const MAX_PLAYERS = Number(process.env.NUTRANTARA_MAX_PLAYERS) || 60;
const SEAL_POINTS = 20;
const MIN_REASON = 20;
const MIN_CONTRIBUTION = 10; // refleksi Pos 6: "kontribusimu" minimal 10 karakter (sama dengan game.js)

// ---------- Data bersama (sama dengan yang dipakai peramban) ----------

function loadBrowserScript(...files) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  files.forEach((file) => vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file }));
  return sandbox.window;
}

const MISSION_WIN = loadBrowserScript('missions.js');
const MISSIONS = MISSION_WIN.NUTRANTARA_MISSIONS;
const WORLD = loadBrowserScript('world-data.js').NUTRANTARA_WORLD;
const SHOP = loadBrowserScript('shop-data.js').NUTRANTARA_SHOP;
const PJBL = loadBrowserScript('pjbl-data.js', 'pjbl-core.js').NUTRANTARA_PJBL_CORE;
const RPG = loadBrowserScript('rpg-data.js').NUTRANTARA_RPG;
const KAMPUNG_WIN = loadBrowserScript('kampung-data.js', 'kampung-core.js');
const KAMPUNG = KAMPUNG_WIN.NUTRANTARA_KAMPUNG_CORE;
// Bank soal Bos Mitos Gizi hanya dibaca server (tidak ada di STATIC), jadi kuncinya tidak sampai ke peramban.
const BOSS = loadBrowserScript('boss-data.js').NUTRANTARA_BOSS;
// Rekap Jawaban untuk guru (sejak 1.7): disusun di server, dikirim ke panel guru lewat `admin-rekap`.
const REKAP = loadBrowserScript('rekap-core.js').NUTRANTARA_REKAP;

// Kunci jawaban hanya di server (sejak 2.0, utang #1): /missions.js di server kelas disajikan tanpa
// `correct`, `success`, dan `hints` pada setiap tantangan (termasuk tantangan tiap varian kasus).
// Klien menilai lewat WS `grade`; kunci tantangan yang sudah dijawab dikirim lewat `keys`/`graded`.
// Mode tamu/hosting statis tetap memakai berkas missions.js asli (dengan kunci).
const SECRET_FIELDS = ['correct', 'success', 'hints'];
function publicMissionsScript() {
  const missions = JSON.parse(JSON.stringify(MISSIONS));
  const strip = (list) => (Array.isArray(list) ? list : []).forEach((c) => SECRET_FIELDS.forEach((k) => { delete c[k]; }));
  missions.forEach((m) => {
    strip(m.challenges);
    (m.variants || []).forEach((v) => strip(v.mission && v.mission.challenges));
  });
  const js = `/* Dibuat server kelas NUTRANTARA dari missions.js tanpa kunci jawaban. */\nwindow.NUTRANTARA_MISSIONS = ${JSON.stringify(missions)};\nwindow.NUTRANTARA_TEAM = ${JSON.stringify(MISSION_WIN.NUTRANTARA_TEAM || null)};\n`;
  const body = Buffer.from(js, 'utf8');
  return { body, gzip: zlib.gzipSync(body), etag: `"m-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 16)}"` };
}
const PUBLIC_MISSIONS = publicMissionsScript();
const ALL_POSTS = MISSIONS.map((m) => m.id);

// ---------- Penyimpanan ----------

function freshDb() {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    settings: { paused: false, chatEnabled: true, movementLocked: false, openPosts: ALL_POSTS.slice(), announcement: '', classCode: '', shopOpen: true, rpgVisible: true, musicOn: true, socialOn: true, dmOn: true, duelOn: true },
    players: {},
    teams: {},
    chat: [],
    dms: [], // pesan pribadi & catatan hadiah antarteman (sejak 2.1), dibaca guru
    bossStats: {} // { idSoal: { mitos, fakta } }: jumlah jawaban event bos per soal, untuk analisis butir guru
  };
}

// Cadangan bergulir: salinan classroom.json di data/backup, dibuat saat mulai, tiap 30 menit bila ada perubahan,
// dan saat server berhenti. Hanya BACKUP_KEEP berkas terbaru yang disimpan.
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
const BACKUP_KEEP = Number(process.env.NUTRANTARA_BACKUP_KEEP) || 48;
const BACKUP_EVERY_MS = 30 * 60 * 1000;
const BACKUP_RE = /^classroom-\d{8}-\d{6}(-\d+)?\.json$/;
let dataRecovery = null; // null | 'backup' | 'empty': diisi bila classroom.json rusak saat server mulai

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const listBackups = () => { try { return fs.readdirSync(BACKUP_DIR).filter((f) => BACKUP_RE.test(f)).sort(); } catch { return []; } };

function parseDb(text) {
  const saved = JSON.parse(text);
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('isi berkas bukan objek data kelas');
  const base = freshDb();
  return { ...base, ...saved, settings: { ...base.settings, ...saved.settings }, players: saved.players || {}, teams: saved.teams || {}, chat: saved.chat || [] };
}

function loadDb() {
  let text;
  try {
    text = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[data] Gagal membaca data kelas:', err.message);
    return freshDb();
  }
  try {
    return parseDb(text);
  } catch (err) {
    // Berkas rusak TIDAK boleh tertimpa data kosong: simpan dengan nama lain, lalu pulihkan dari cadangan terbaru.
    const corrupt = path.join(DATA_DIR, `classroom.corrupt-${stamp()}.json`);
    try { fs.renameSync(DATA_FILE, corrupt); } catch { /* biarkan, tetap jangan ditimpa diam-diam */ }
    console.error(`[data] ⚠ classroom.json rusak (${err.message}). Berkas asli disimpan sebagai ${corrupt}.`);
    for (const file of listBackups().reverse()) {
      try {
        const restored = parseDb(fs.readFileSync(path.join(BACKUP_DIR, file), 'utf8'));
        console.error(`[data] Data kelas dipulihkan dari cadangan ${file}. Periksa progres siswa sejak cadangan itu dibuat.`);
        dataRecovery = 'backup';
        return restored;
      } catch { /* cadangan ini juga rusak, coba yang lebih lama */ }
    }
    console.error('[data] Tidak ada cadangan yang bisa dipakai. Memulai data kelas kosong.');
    dataRecovery = 'empty';
    return freshDb();
  }
}

const db = loadDb();
// Tata letak dunia berganti (2.0: pulau pusat & pos mengikuti peta): posisi lama bisa jatuh di laut awan,
// jadi semua pemain dikembalikan ke titik awal Alun-alun. Progres, kepingan, dan isi lain tidak berubah.
if (db.worldVersion !== WORLD.version) {
  Object.values(db.players || {}).forEach((p) => { if (p) { p.x = WORLD.spawn.x; p.y = WORLD.spawn.y; p.h = 0; } });
  db.worldVersion = WORLD.version;
}
let backupDirty = true;
let saveTimer = null;

// Folder data harus bisa ditulis (mis. disk permanen Render di /data); tanpanya progres siswa hilang.
// Dicek saat server mulai dan setiap kali menyimpan, lalu dilaporkan di /health sebagai "storage".
function checkStorage() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const probe = path.join(DATA_DIR, '.uji-tulis');
    fs.writeFileSync(probe, new Date().toISOString());
    fs.unlinkSync(probe);
    return true;
  } catch (err) {
    console.error(`[data] Folder data tidak bisa ditulis (${DATA_DIR}): ${err.message}. Progres siswa TIDAK akan tersimpan.`);
    return false;
  }
}
let storageOk = checkStorage();

const saveStats = { at: 0, ms: 0, bytes: 0 }; // untuk /health: kapan & seberapa berat penyimpanan terakhir

function flushDb() {
  const t0 = Date.now();
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db)); // tanpa indentasi: berkas ±separuh ukuran dan lebih cepat ditulis
    fs.renameSync(tmp, DATA_FILE);
    storageOk = true;
    saveStats.at = Date.now(); saveStats.ms = saveStats.at - t0; saveStats.bytes = fs.statSync(DATA_FILE).size;
  } catch (err) {
    storageOk = false;
    console.error('[data] Gagal menyimpan data kelas:', err.message);
  }
}

/** Salin classroom.json ke data/backup dan hapus cadangan lama di luar BACKUP_KEEP. */
function backupDb() {
  if (!backupDirty) return;
  flushDb();
  if (!storageOk) return;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    let name = `classroom-${stamp()}.json`;
    for (let i = 1; fs.existsSync(path.join(BACKUP_DIR, name)); i += 1) name = `classroom-${stamp()}-${i}.json`;
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, name));
    backupDirty = false;
    const all = listBackups();
    all.slice(0, Math.max(0, all.length - BACKUP_KEEP)).forEach((f) => fs.unlinkSync(path.join(BACKUP_DIR, f)));
  } catch (err) {
    console.error('[data] Gagal membuat cadangan:', err.message);
  }
}

function scheduleSave() {
  backupDirty = true;
  if (!saveTimer) saveTimer = setTimeout(flushDb, 1000);
}

if (dataRecovery) { flushDb(); backupDirty = false; } // data pulihan langsung ditulis sebagai classroom.json baru
else if (fs.existsSync(DATA_FILE)) backupDb(); // cadangan saat mulai, sebelum ada perubahan
else backupDirty = false;
setInterval(backupDb, BACKUP_EVERY_MS).unref();

// ---------- Utilitas ----------

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');
const now = () => new Date().toISOString();

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function safeEqual(a, b) {
  const x = Buffer.from(sha256(a));
  const y = Buffer.from(sha256(b));
  return crypto.timingSafeEqual(x, y);
}

// ---------- Akun (nama pengguna + kata sandi, tanpa email) ----------

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
const PLAYER_COLORS = ['#68dce7', '#78f4bd', '#ffd17c', '#ff9f91', '#c58cf0', '#7fa8ff', '#f59e5b', '#f472b6'];
const SESSION_DAYS = 30;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function checkPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function issueSession(player) {
  const token = newToken();
  player.sessions = (player.sessions || []).filter((s) => s.exp > Date.now()).slice(-4);
  player.sessions.push({ hash: sha256(token), exp: Date.now() + SESSION_DAYS * 864e5 });
  return token;
}

function playerBySession(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const hash = sha256(token);
  return Object.values(db.players).find((p) => (p.sessions || []).some((s) => s.exp > Date.now() && s.hash === hash)) || null;
}

const accountView = (p) => ({ id: p.id, username: p.alias, color: p.color, score: p.score, seals: p.seals, createdAt: p.createdAt });

function tempPassword() {
  const words = ['tempe', 'jagung', 'sagu', 'kelor', 'pisang', 'ubi', 'beras', 'kacang'];
  return `${words[crypto.randomInt(words.length)]}-${crypto.randomInt(1000, 10000)}`;
}

function sealedIds(p) {
  const posts = (p.progress && p.progress.posts) || {};
  return ALL_POSTS.filter((id) => posts[id] && posts[id].sealed);
}
const allowedFor = (p) => WORLD.allowedIslands(sealedIds(p), db.settings.openPosts);

// ---------- Validasi progres (server menghitung ulang skor) ----------

const awardForAttempt = (attempts) => Math.max(10, 30 - 5 * Math.max(0, attempts - 1));

function isCorrect(def, response) {
  if (def.type === 'single') return typeof response === 'string' && response === def.correct;
  if (def.type === 'multi') return Array.isArray(response) && response.length === def.correct.length && def.correct.every((v) => response.includes(v));
  if (def.type === 'order') return Array.isArray(response) && response.length === def.correct.length && def.correct.every((v, i) => response[i] === v);
  if (def.type === 'sort') return response && typeof response === 'object' && Object.keys(def.correct).every((k) => response[k] === def.correct[k]);
  return false;
}

// Pos bervarian (Pos 1): kunci jawaban diambil dari varian milik siswa. Progres lama tanpa nomor = varian 0.
function challengesFor(m, p, flags) {
  if (!m.variants) return m.challenges;
  if (p.variant === undefined) return m.variants[0].mission.challenges;
  if (!Number.isInteger(p.variant) || !m.variants[p.variant]) {
    flags.push(`Pos ${m.id}: nomor varian tidak sah, dikembalikan ke varian 1`);
    p.variant = 0;
  }
  return m.variants[p.variant].mission.challenges;
}

function validateProgress(state) {
  const flags = [];
  let score = 0;
  let seals = 0;
  let prevSealed = true;
  const posts = state.posts || {};
  for (const m of MISSIONS) {
    const p = posts[m.id];
    if (!p || typeof p !== 'object') { prevSealed = false; continue; }
    if (m.type === 'analysis') {
      const list = Array.isArray(p.challenges) ? p.challenges : [];
      let allDone = true;
      challengesFor(m, p, flags).forEach((def, i) => {
        const c = list[i];
        if (!c || typeof c !== 'object' || !c.complete) { allDone = false; return; }
        // Satu jawaban per tantangan: benar = poin, salah = 0 poin (tetap dianggap selesai).
        // Kebenaran selalu dihitung ulang dari kunci, bukan dari klaim klien.
        const empty = c.response === null || c.response === undefined || (Array.isArray(c.response) && !c.response.length);
        if (empty) { flags.push(`Pos ${m.id} tantangan ${i + 1}: ditandai selesai tanpa jawaban`); c.complete = false; c.points = 0; allDone = false; return; }
        c.attempts = 1; // satu jawaban per tantangan (sejak 0.7); jumlah percobaan dari klien diabaikan
        c.correct = isCorrect(def, c.response);
        c.points = c.correct ? awardForAttempt(c.attempts) : 0;
        score += c.points;
      });
      const why = [];
      if (!prevSealed) why.push(`Pos ${m.id - 1} belum tersegel`);
      if (!allDone) why.push('belum semua tantangan dijawab');
      if (String(p.reason || '').trim().length < MIN_REASON) why.push(`alasan kurang dari ${MIN_REASON} karakter`);
      if (p.sealed && why.length) {
        // Alasan syarat yang gagal ditulis setelah "dibatalkan:" (ditampilkan panel guru).
        flags.push(`Pos ${m.id}: segel tidak memenuhi syarat dan dibatalkan: ${why.join('; ')}`);
        p.sealed = false;
        p.sealedAt = null;
      }
    } else if (p.sealed) {
      // Sama dengan syarat tombol segel Dapur Juara di game.js: rancangan, telaah, revisi, dan refleksi individu.
      const refl = isObj(p.reflection) ? p.reflection : {};
      const why = [];
      if (!prevSealed) why.push(`Pos ${m.id - 1} belum tersegel`);
      if (!(p.initial && p.initial.savedAt)) why.push('rancangan awal belum disimpan');
      if (!(p.review && p.review.savedAt)) why.push('telaah belum disimpan');
      if (!(p.revision && p.revision.savedAt)) why.push('revisi belum disimpan');
      if (String(refl.learned || '').trim().length < MIN_REASON) why.push(`refleksi "yang dipelajari" kurang dari ${MIN_REASON} karakter`);
      if (String(refl.contribution || '').trim().length < MIN_CONTRIBUTION) why.push(`refleksi "kontribusi" kurang dari ${MIN_CONTRIBUTION} karakter`);
      if (why.length) {
        // Alasan syarat yang gagal ditulis setelah "dibatalkan:" (ditampilkan panel guru).
        flags.push(`Pos ${m.id}: segel tidak memenuhi syarat dan dibatalkan: ${why.join('; ')}`);
        p.sealed = false;
        p.sealedAt = null;
      }
    }
    if (p.sealed) { score += SEAL_POINTS; seals += 1; }
    prevSealed = Boolean(p.sealed);
  }
  return { score, seals, flags };
}

/**
 * Jawaban yang sudah tersimpan di server terkunci: tantangan yang sudah dijawab tidak bisa diganti
 * (mis. setelah siswa melihat kunci), dan nomor varian kasus tidak bisa ditukar setelah pos dimulai.
 * Pos yang dimiliki regu dilewati karena bagian itu ditimpa data regu (`overlayTeam`).
 * Mengembalikan { flags, corrected }: flags = upaya mengganti jawaban (tampil ⚠ di panel guru),
 * corrected = state klien diubah sehingga klien perlu dikirimi progres server.
 */
function lockAnswers(prev, state, team) {
  const flags = [];
  let corrected = false;
  const oldPosts = (prev && prev.posts) || {};
  const posts = state.posts;
  for (const m of MISSIONS) {
    if (m.type !== 'analysis' || (team && team.posts[m.id])) continue;
    const o = oldPosts[m.id];
    if (!o || typeof o !== 'object') continue;
    const oldList = Array.isArray(o.challenges) ? o.challenges : [];
    const answered = oldList.some((c) => c && c.complete);
    let p = posts[m.id];
    if (!p || typeof p !== 'object') {
      if (!answered && o.variant === undefined) continue;
      p = posts[m.id] = {};
      corrected = true;
    }
    // Progres lama tanpa nomor varian dinilai sebagai varian 0 (sama dengan `challengesFor`).
    const ov = Number.isInteger(o.variant) ? o.variant : 0;
    const nv = Number.isInteger(p.variant) ? p.variant : 0;
    if (m.variants && (Number.isInteger(o.variant) || answered) && nv !== ov) {
      flags.push(`Pos ${m.id}: nomor varian tidak boleh diganti, dikembalikan ke varian ${ov + 1}`);
      p.variant = ov;
      corrected = true;
    }
    if (!answered) continue;
    if (!Array.isArray(p.challenges)) p.challenges = [];
    oldList.forEach((c, i) => {
      if (!c || !c.complete) return;
      const n = p.challenges[i];
      if (n && n.complete && same(n.response, c.response)) return;
      if (n && n.complete) flags.push(`Pos ${m.id} tantangan ${i + 1}: jawaban yang sudah terkunci tidak bisa diganti`);
      p.challenges[i] = clone(c);
      corrected = true;
    });
  }
  return { flags, corrected };
}

// ---------- Ringkasan untuk klien ----------

const conns = new Map(); // ws -> { role, playerId, ip }
const onlineIds = () => new Set([...conns.values()].filter((c) => c.role === 'player').map((c) => c.playerId));

function publicPlayer(p) {
  return { id: p.id, alias: p.alias, color: p.color, x: Math.round(p.x), y: Math.round(p.y), seals: p.seals, activePos: p.activePos || null, zone: p.zone || 'lobby', wear: wardrobeOf(p).wear, lv: p.level || 1, mount: p.mount || null };
}

// ---------- Butik Nusantara: lemari busana tiap akun (sejak 1.2) ----------
// Disimpan di luar progres (player.wardrobe), jadi simpanan progres tidak berubah bentuk.
// Saldo = skor yang dihitung server − poin yang sudah dibelanjakan; skor rapor & peringkat tetap utuh.

/** Lemari yang sudah dinormalkan: hanya barang katalog, pakaian tiap slot selalu sah. */
function wardrobeOf(p) {
  const w = p.wardrobe && typeof p.wardrobe === 'object' ? p.wardrobe : {};
  const owned = [...new Set((Array.isArray(w.owned) ? w.owned : []).filter((id) => { const it = SHOP.byId(id); return it && !it.bawaan; }))];
  const wear = {};
  SHOP.slots.forEach((s) => {
    const id = w.wear && w.wear[s.id];
    const it = SHOP.byId(id);
    wear[s.id] = it && it.slot === s.id && (it.bawaan || owned.includes(id)) ? id : SHOP.defaults[s.id];
  });
  return { owned, wear, spent: Math.max(0, Math.floor(Number(w.spent)) || 0), log: Array.isArray(w.log) ? w.log.slice(-30) : [] };
}
const shopBalance = (p) => Math.max(0, (p.score || 0) - wardrobeOf(p).spent);

function sendWardrobe(ws, p, extra = {}) {
  const w = wardrobeOf(p);
  send(ws, { type: 'wardrobe', wardrobe: { owned: w.owned, wear: w.wear, spent: w.spent }, balance: shopBalance(p), ...extra });
}

function handleShop(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  const w = wardrobeOf(p);
  const fail = (message) => sendWardrobe(ws, p, { ok: false, message });
  const item = SHOP.byId(String(msg.item || ''));
  if (msg.action === 'buy') {
    if (!db.settings.shopOpen) return fail('Toko sedang ditutup guru.');
    if (!item || item.bawaan) return fail('Barang tidak dikenal.');
    if (w.owned.includes(item.id)) return fail(`${item.name} sudah menjadi milikmu.`);
    const balance = shopBalance(p);
    if (balance < item.price) return fail(`Poinmu belum cukup: perlu ${item.price}, saldo ${balance}.`);
    w.owned.push(item.id);
    w.spent += item.price;
    w.wear[item.slot] = item.id; // barang baru langsung dipakai
    w.log.push({ at: now(), item: item.id, price: item.price });
    p.wardrobe = w;
  } else if (msg.action === 'wear') {
    if (!item || (!item.bawaan && !w.owned.includes(item.id))) return fail('Barang itu belum kamu miliki.');
    w.wear[item.slot] = item.id;
    p.wardrobe = w;
  } else return;
  scheduleSave();
  adminDirty = true;
  sendWardrobe(ws, p, { ok: true, action: msg.action, item: item.id });
  if (msg.action === 'buy') refreshRpg(p);
  broadcast({ type: 'player-outfit', id: p.id, wear: w.wear }, (c) => c.role === 'player' && c.playerId !== p.id);
}

// ---------- PjBL POS 1–6 (sejak 1.3): soal analisis, logbook, prototype menu ----------
// Disimpan di luar progres: player.pjbl = { picks, reflect, group } dan team.pjbl (bagian kelompok bila ada regu).
// Siswa tanpa regu memakai player.pjbl.group. Skor PjBL terpisah dari skor 420 (rapor, peringkat, dan saldo Butik tidak berubah).

function pjblMine(p) {
  const raw = p.pjbl && typeof p.pjbl === 'object' ? p.pjbl : {};
  const mine = PJBL.normMine(raw);
  p.pjbl = { ...mine, group: raw.group };
  return p.pjbl;
}
function pjblGroup(p) {
  const team = teamOf(p);
  if (team) { team.pjbl = PJBL.normGroup(team.pjbl); return team.pjbl; }
  const mine = pjblMine(p);
  mine.group = PJBL.normGroup(mine.group);
  return mine.group;
}

/** Tampilan untuk satu siswa: pilihannya sendiri, data kelompok, dan status pilihan teman (isi pilihan teman dibuka setelah soal terkunci). */
function pjblView(p) {
  const mine = pjblMine(p);
  const group = pjblGroup(p);
  const team = teamOf(p);
  const online = onlineIds();
  const members = team ? team.members.filter((id) => db.players[id]).map((id) => {
    const m = pjblMine(db.players[id]);
    const picks = {};
    Object.entries(m.picks).forEach(([qid, r]) => { picks[qid] = group.answers[qid] && group.answers[qid].done ? r : true; });
    return { id, alias: db.players[id].alias, online: online.has(id), picks };
  }) : [];
  return { mine: { picks: mine.picks, reflect: mine.reflect }, group, members, team: team ? team.code : null, summary: PJBL.summary(group, mine) };
}

function sendPjbl(p, extra = {}) {
  const view = pjblView(p);
  socketsOf(p.id).forEach((ws) => send(ws, { type: 'pjbl', ...view, ...extra }));
}
function pjblChanged(p, extraSelf = {}) {
  const team = teamOf(p);
  sendPjbl(p, extraSelf);
  refreshRpg(p);
  if (team) team.members.filter((id) => id !== p.id && db.players[id]).forEach((id) => { sendPjbl(db.players[id]); refreshRpg(db.players[id]); });
  adminDirty = true;
  scheduleSave();
}

function handlePjbl(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  const team = teamOf(p);
  const mine = pjblMine(p);
  const group = pjblGroup(p);
  const online = onlineIds();
  // Anggota regu yang sedang daring wajib memilih jawabannya sendiri sebelum jawaban kelompok dikunci.
  const waiting = (qid) => (team ? team.members.filter((id) => id !== p.id && online.has(id) && db.players[id] && !pjblMine(db.players[id]).picks[qid]).map((id) => db.players[id].alias) : []);
  const res = PJBL.apply({ mine, group, actor: { id: p.id, alias: p.alias }, waiting, at: now() }, msg);
  if (!res.ok) return send(ws, { type: 'pjbl-error', message: res.message, action: msg && msg.action });
  if (team && res.changed === 'group') {
    const q = PJBL.questions[msg.q];
    const pos = q ? q.pos : Number(msg.pos) || 6;
    const notes = { lock: () => `mengunci jawaban kelompok soal ${q.id.toUpperCase()} (${res.result.correct ? 'benar' : 'belum tepat'}, percobaan ${res.result.attempt})`, reread: () => `membaca ulang feedback soal ${q.id.toUpperCase()}`, logbook: () => `menulis logbook POS ${pos}`, menu: () => 'merevisi rancangan menu POS 6', present: () => `menyajikan menu “${group.presented.name}” kepada Kepala Kantin` };
    if (notes[msg.action]) {
      teamLog(team, p, pos, notes[msg.action]());
      team.contrib = team.contrib || {};
      const c = team.contrib[p.id] || (team.contrib[p.id] = {});
      c[pos] = (c[pos] || 0) + 1;
      teamChanged(team.code);
    }
  }
  pjblChanged(p, { ok: true, action: msg.action, result: res.result || null });
}

// ---------- RPG: level, XP, dan lencana (sejak 1.5) ----------
// XP tidak disimpan sebagai angka dari klien: selalu dihitung ulang dari progres tervalidasi, jelajah, Butik, PjBL,
// regu, dan statistik event bos (RPG.factsFrom → RPG.compute). p.xp/p.level hanya salinan untuk panel guru & label.

const WILD_IDS = WORLD.islands.filter((i) => i.kind === 'wild').map((i) => i.id);
const intList = (list, ok, max) => [...new Set((Array.isArray(list) ? list : []).filter((v) => Number.isInteger(v) && ok(v)))].slice(0, max);

/** Kepingan arsip & pulau jelajah yang ditemukan (dilaporkan klien; hanya id yang mungkin ada yang diterima). */
function exploreOf(p) {
  const e = p && p.explore && typeof p.explore === 'object' ? p.explore : {};
  // visits: pos 1–6 yang pernah dimasuki (dicatat server dari posisi pemain); membuka titik perjalanan cepat.
  return { shards: intList(e.shards, (v) => v >= 0 && v < 200, 200), islands: intList(e.islands, (v) => WILD_IDS.includes(v), WILD_IDS.length), visits: intList(e.visits, (v) => ALL_POSTS.includes(v), ALL_POSTS.length) };
}
function rpgStatsOf(p) {
  const r = p.rpg && typeof p.rpg === 'object' ? p.rpg : {};
  const n = (v) => Math.max(0, Math.floor(Number(v)) || 0);
  return { bossHits: n(r.bossHits), bossAnswers: n(r.bossAnswers), bossWins: n(r.bossWins), bossFinals: n(r.bossFinals), bossJoined: n(r.bossJoined), duels: n(r.duels), duelWins: n(r.duelWins), duelCorrect: n(r.duelCorrect) };
}
function rpgView(p) {
  const e = exploreOf(p);
  const team = teamOf(p);
  return RPG.compute(RPG.factsFrom(p.progress, {
    shards: e.shards.length, islands: e.islands.length, owned: wardrobeOf(p).owned.length,
    pjbl: PJBL.summary(pjblGroup(p), pjblMine(p)).total, team: team ? team.members.length : 0, ...rpgStatsOf(p),
    ...KAMPUNG.facts(kampungOf(p)), friends: socialOf(p).friends.length, giftsGiven: socialOf(p).giftsGiven
  }));
}
/** Hitung ulang XP/level pemain; kirim 'rpg' bila ada yang berubah (atau bila force). */
function refreshRpg(p, force = false) {
  if (!p) return null;
  const v = rpgView(p);
  const changed = v.xp !== p.xp || v.level !== p.level || v.badges.length !== (p.badgeCount || 0);
  if (v.level !== p.level) positionsDirty = true; // level tampil di label nama pemain lain
  p.xp = v.xp; p.level = v.level; p.badgeCount = v.badges.length;
  if (changed || force) { socketsOf(p.id).forEach((ws) => send(ws, { type: 'rpg', rpg: v })); adminDirty = true; }
  return v;
}

function handleExplore(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  const cur = exploreOf(p);
  const add = exploreOf({ explore: { shards: msg.shards, islands: msg.islands } });
  const next = { shards: [...new Set([...cur.shards, ...add.shards])].slice(0, 200), islands: [...new Set([...cur.islands, ...add.islands])], visits: cur.visits };
  if (next.shards.length === cur.shards.length && next.islands.length === cur.islands.length) return;
  p.explore = next;
  scheduleSave();
  refreshRpg(p);
}

// ---------- Kampung (sejak 1.6): tas bahan, Dapur Lapangan, quest warga ----------
// Logika ada di kampung-core.js (sama dengan mode luring). Server memberi konteks dari datanya sendiri:
// pulau tempat pemain berada (dari posisi server), pulau jelajah yang sudah ditemukan, dan jam server.

function kampungOf(p) {
  p.kampung = KAMPUNG.norm(p.kampung);
  return p.kampung;
}
function sendKampung(ws, p, extra = {}) {
  send(ws, { type: 'kampung', state: kampungOf(p), now: Date.now(), ...extra });
}
function handleKampung(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  if (db.settings.paused) return send(ws, { type: 'kampung-error', message: 'Permainan sedang dijeda guru.', action: msg.action });
  const st = kampungOf(p);
  const island = p.zone === 'world' ? WORLD.islandAt(p.x, p.y) : null;
  const res = KAMPUNG.apply(st, msg, { now: Date.now(), island, explored: exploreOf(p).islands });
  if (!res.ok) return send(ws, { type: 'kampung-error', message: res.message, action: msg.action });
  scheduleSave();
  adminDirty = true;
  socketsOf(p.id).forEach((sock) => sendKampung(sock, p, sock === ws ? { action: msg.action, result: res.result } : {}));
  refreshRpg(p);
}

// ---------- Event kelas: Bos Mitos Gizi (sejak 1.5) ----------
// Guru memulai event; semua siswa daring menjawab "Mitos atau Fakta?" untuk mengurangi HP bos bersama.
// Status event hanya di memori (server dinyalakan ulang = event berakhir tanpa hadiah); hadiahnya di player.rpg.

const BOSS_LEVELS = { ringan: 50, sedang: 80, berat: 120 }; // HP per siswa daring
const BOSS_MIN_GAP = 1200; // ms minimal antara soal diberikan dan dijawab (mencegah klik beruntun)
let boss = null;
const bossAsk = new Map(); // playerId -> { q, at, asked: [id], streak }
let bossDirty = false;

function bossPublic() {
  if (!boss) return { state: 'idle' };
  const top = [...boss.dmg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, dmg]) => ({ alias: db.players[id] ? db.players[id].alias : '—', dmg }));
  return {
    state: boss.state, id: BOSS.boss.id, name: BOSS.boss.name, intro: BOSS.boss.intro, taunts: BOSS.boss.taunts,
    hp: boss.hp, maxHp: boss.maxHp, startedAt: boss.startedAt, endsAt: boss.endsAt, endedAt: boss.endedAt || null,
    players: boss.part.size, answers: boss.answers, top, last: boss.last, final: boss.finalAlias || null
  };
}

function startBoss(opts = {}) {
  const level = Object.prototype.hasOwnProperty.call(BOSS_LEVELS, opts.level) ? opts.level : 'sedang';
  const hp = Number.isInteger(opts.hp) && opts.hp >= 10 ? Math.min(100000, opts.hp) : Math.max(150, onlineIds().size * BOSS_LEVELS[level]);
  const minutes = Math.min(20, Math.max(2, Number(opts.minutes) || 8));
  boss = { state: 'active', level, hp, maxHp: hp, startedAt: Date.now(), endsAt: Date.now() + minutes * 60000, endedAt: null, dmg: new Map(), part: new Set(), answers: 0, last: null, finalId: null, finalAlias: null };
  bossAsk.clear();
  bossDirty = true;
}

/** state: 'won' (HP habis), 'lost' (waktu habis), 'stopped' (dihentikan guru, tanpa catatan hadiah). */
function endBoss(state) {
  if (!boss || boss.state !== 'active') return;
  boss.state = state;
  boss.endedAt = Date.now();
  if (state !== 'stopped') {
    boss.part.forEach((id) => {
      const p = db.players[id];
      if (!p) return;
      const r = rpgStatsOf(p);
      r.bossJoined += 1;
      if (state === 'won') r.bossWins += 1;
      if (state === 'won' && id === boss.finalId) r.bossFinals += 1;
      p.rpg = r;
      refreshRpg(p);
    });
    scheduleSave();
  }
  adminDirty = true;
  bossDirty = true;
}

function handleBoss(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return undefined;
  if (!boss || boss.state !== 'active') return send(ws, { type: 'boss-error', message: 'Tidak ada event Bos Mitos Gizi yang sedang berlangsung.' });
  if (db.settings.paused) return send(ws, { type: 'boss-error', message: 'Permainan sedang dijeda guru.' });
  const st = bossAsk.get(p.id) || { q: null, at: 0, asked: [], streak: 0 };
  bossAsk.set(p.id, st);
  const ask = (q) => send(ws, { type: 'boss-q', q: { id: q.id, text: q.text }, streak: st.streak });
  if (msg.action === 'next') {
    // Soal yang belum dijawab dikirim ulang (mis. panel ditutup lalu dibuka), bukan diganti soal lain.
    if (st.q) return ask(BOSS.questions.find((x) => x.id === st.q));
    let pool = BOSS.questions.filter((q) => !st.asked.includes(q.id));
    if (!pool.length) { st.asked = []; pool = BOSS.questions.slice(); }
    const q = pool[crypto.randomInt(pool.length)];
    st.q = q.id; st.at = Date.now(); st.asked.push(q.id);
    return ask(q);
  }
  if (msg.action !== 'answer') return undefined;
  if (!st.q || msg.id !== st.q) return send(ws, { type: 'boss-error', message: 'Soal ini sudah dijawab. Ambil soal berikutnya.' });
  if (msg.a !== 'mitos' && msg.a !== 'fakta') return undefined;
  if (Date.now() - st.at < BOSS_MIN_GAP) return send(ws, { type: 'boss-error', message: 'Baca dulu soalnya baik-baik.' });
  const q = BOSS.questions.find((x) => x.id === st.q);
  st.q = null;
  const correct = msg.a === q.answer;
  // Catatan untuk Rekap Jawaban guru: jumlah jawaban per soal (analisis butir) dan per siswa (benar/dijawab).
  if (!isObj(db.bossStats)) db.bossStats = {};
  const tally = db.bossStats[q.id] = isObj(db.bossStats[q.id]) ? db.bossStats[q.id] : { mitos: 0, fakta: 0 };
  tally[msg.a] = (Number(tally[msg.a]) || 0) + 1;
  const r = rpgStatsOf(p);
  r.bossAnswers += 1;
  let dmg = 0;
  if (correct) {
    st.streak += 1;
    dmg = 10 + Math.min(10, (st.streak - 1) * 2); // combo: +2 per jawaban benar beruntun, maks. 20
    boss.hp = Math.max(0, boss.hp - dmg);
    r.bossHits += 1;
  } else {
    st.streak = 0;
    boss.hp = Math.min(boss.maxHp, boss.hp + 3); // mitos yang dipercaya membuat bos sedikit pulih
  }
  p.rpg = r;
  boss.part.add(p.id);
  boss.dmg.set(p.id, (boss.dmg.get(p.id) || 0) + dmg);
  boss.answers += 1;
  boss.last = { alias: p.alias, dmg, correct, at: Date.now() };
  send(ws, { type: 'boss-result', id: q.id, correct, answer: q.answer, explain: q.explain, dmg, streak: st.streak });
  if (correct) refreshRpg(p);
  scheduleSave();
  if (boss.hp <= 0) { boss.finalId = p.id; boss.finalAlias = p.alias; endBoss('won'); }
  bossDirty = true;
  return undefined;
}

// ---------- Sosial (sejak 2.1): teman, hadiah, pesan pribadi, dan duel kuis Adu Fakta ----------
// Relasi antarsiswa disimpan di player.social; semua pesan pribadi dan catatan hadiah masuk db.dms dan bisa dibaca
// guru. Guru bisa mematikan tiap fitur: settings.socialOn (teman & hadiah), dmOn (pesan pribadi), duelOn (duel).
// Duel hanya di memori (server dinyalakan ulang = duel berakhir tanpa catatan); statistiknya di player.rpg.

const FRIEND_MAX = 30;
const PENDING_MAX = 20;
const GIFT_DAILY = 5;
const DM_KEEP = 3000;
const DM_GAP = 1500;
const DM_HISTORY = 60;
const featureOn = (key) => db.settings[key] !== false;
const dayKey = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD menurut jam server

function socialOf(p) {
  const s = isObj(p.social) ? p.social : {};
  const ids = (v, max) => [...new Set((Array.isArray(v) ? v : []).filter((id) => typeof id === 'string' && id !== p.id && db.players[id]))].slice(0, max);
  const n = (v) => Math.max(0, Math.floor(Number(v)) || 0);
  p.social = {
    friends: ids(s.friends, FRIEND_MAX), incoming: ids(s.incoming, PENDING_MAX), outgoing: ids(s.outgoing, PENDING_MAX),
    giftDay: typeof s.giftDay === 'string' ? s.giftDay.slice(0, 10) : '', giftsToday: n(s.giftsToday), giftsGiven: n(s.giftsGiven), giftsGot: n(s.giftsGot)
  };
  return p.social;
}
const dmList = () => { if (!Array.isArray(db.dms)) db.dms = []; return db.dms; };
const dmsOf = (id, max = DM_HISTORY) => dmList().filter((e) => e.from === id || e.to === id).slice(-max);
const dmsBetween = (a, b) => dmList().filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a)).slice(-DM_HISTORY);

function socialView(p) {
  const s = socialOf(p);
  const card = (id) => { const f = db.players[id]; return { id, alias: f.alias, color: f.color, lv: f.level || 1 }; };
  const today = dayKey();
  return {
    friends: s.friends.map(card), incoming: s.incoming.map(card), outgoing: s.outgoing.map(card),
    gifts: { today: s.giftDay === today ? s.giftsToday : 0, max: GIFT_DAILY, given: s.giftsGiven, got: s.giftsGot }
  };
}
function sendSocial(p, extra = {}) {
  if (!p) return;
  socketsOf(p.id).forEach((ws) => send(ws, { type: 'social', ...socialView(p), ...extra }));
}

function logDm(p, other, text, gift) {
  const entry = { id: newId(), at: now(), from: p.id, to: other.id, fromAlias: p.alias, toAlias: other.alias, text, ...(gift ? { gift } : {}) };
  const list = dmList();
  list.push(entry);
  if (list.length > DM_KEEP) list.splice(0, list.length - DM_KEEP);
  scheduleSave();
  return entry;
}
function deliverDm(entry) {
  new Set([entry.from, entry.to]).forEach((id) => socketsOf(id).forEach((ws) => send(ws, { type: 'dm', entry })));
  toAdmins({ type: 'dm', entry });
}

function befriend(p, other) {
  const s = socialOf(p); const o = socialOf(other);
  const pull = (list, id) => { const i = list.indexOf(id); if (i >= 0) list.splice(i, 1); };
  pull(s.incoming, other.id); pull(s.outgoing, other.id); pull(o.incoming, p.id); pull(o.outgoing, p.id);
  if (!s.friends.includes(other.id)) s.friends.push(other.id);
  if (!o.friends.includes(p.id)) o.friends.push(p.id);
}

function handleSocial(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return undefined;
  const fail = (message) => send(ws, { type: 'social-error', action: msg.action, message });
  const action = msg.action;
  const other = typeof msg.id === 'string' && msg.id !== p.id ? db.players[msg.id] || null : null;
  if (action === 'history') return other ? send(ws, { type: 'dm-history', with: other.id, list: dmsBetween(p.id, other.id) }) : undefined;
  if (db.settings.paused) return fail('Permainan sedang dijeda guru.');
  if (action === 'dm') return sendDm(ws, conn, p, other, msg, fail);
  if (!featureOn('socialOn')) return fail('Fitur teman & hadiah sedang dimatikan guru.');
  if (!other) return fail('Penjelajah itu tidak ditemukan.');
  const s = socialOf(p); const o = socialOf(other);
  const pull = (list, id) => { const i = list.indexOf(id); if (i >= 0) list.splice(i, 1); };
  let note = '';
  switch (action) {
    case 'request': {
      if (s.friends.includes(other.id)) return fail(`${other.alias} sudah menjadi temanmu.`);
      if (s.outgoing.includes(other.id)) return fail('Permintaan sudah terkirim. Tunggu jawabannya.');
      if (s.friends.length >= FRIEND_MAX || o.friends.length >= FRIEND_MAX) return fail(`Daftar teman paling banyak ${FRIEND_MAX} orang.`);
      if (s.incoming.includes(other.id)) { befriend(p, other); note = `${p.alias} menerima permintaan pertemananmu.`; break; }
      if (s.outgoing.length >= PENDING_MAX || o.incoming.length >= PENDING_MAX) return fail('Terlalu banyak permintaan yang belum dijawab.');
      if (conn.lastFriendReq && Date.now() - conn.lastFriendReq < 1000) return fail('Pelan-pelan, tunggu sebentar.');
      conn.lastFriendReq = Date.now();
      s.outgoing.push(other.id); o.incoming.push(p.id);
      note = `${p.alias} ingin berteman denganmu.`;
      break;
    }
    case 'accept':
      if (!s.incoming.includes(other.id)) return fail('Permintaan pertemanan itu sudah tidak ada.');
      if (s.friends.length >= FRIEND_MAX || o.friends.length >= FRIEND_MAX) return fail(`Daftar teman paling banyak ${FRIEND_MAX} orang.`);
      befriend(p, other);
      note = `${p.alias} menerima permintaan pertemananmu.`;
      break;
    case 'decline': pull(s.incoming, other.id); pull(o.outgoing, p.id); break;
    case 'cancel': pull(s.outgoing, other.id); pull(o.incoming, p.id); break;
    case 'remove': pull(s.friends, other.id); pull(o.friends, p.id); break;
    case 'gift': return giveGift(p, other, msg, fail);
    default: return undefined;
  }
  scheduleSave();
  adminDirty = true;
  sendSocial(p, { action, ok: true });
  sendSocial(other, note ? { note } : {});
  refreshRpg(p); refreshRpg(other);
  return undefined;
}

function giveGift(p, other, msg, fail) {
  const s = socialOf(p); const o = socialOf(other);
  if (!s.friends.includes(other.id)) return fail('Hadiah hanya bisa dikirim ke teman.');
  const today = dayKey();
  if (s.giftDay !== today) { s.giftDay = today; s.giftsToday = 0; }
  if (s.giftsToday >= GIFT_DAILY) return fail(`Hadiah paling banyak ${GIFT_DAILY} kali sehari. Coba lagi besok.`);
  const KD = KAMPUNG_WIN.NUTRANTARA_KAMPUNG;
  const id = String(msg.item || '');
  const isItem = Object.prototype.hasOwnProperty.call(KD.ITEMS, id);
  const def = isItem ? KD.ITEMS[id] : Object.prototype.hasOwnProperty.call(KD.RECIPES, id) ? KD.RECIPES[id] : null;
  if (!def) return fail('Barang itu tidak dikenal.');
  const mine = kampungOf(p); const theirs = kampungOf(other);
  const bag = isItem ? mine.items : mine.dishes;
  const tbag = isItem ? theirs.items : theirs.dishes;
  if (!(bag[id] > 0)) return fail(`${def.name} tidak ada di tasmu.`);
  if ((tbag[id] || 0) >= (isItem ? KD.ITEM_MAX : KD.DISH_MAX)) return fail(`Tas ${other.alias} sudah penuh untuk ${def.name}.`);
  const note = p.muted || !featureOn('dmOn') ? '' : cleanText(msg.note, 80);
  bag[id] -= 1;
  if (!bag[id]) delete bag[id];
  tbag[id] = (tbag[id] || 0) + 1;
  s.giftsToday += 1; s.giftsGiven += 1; o.giftsGot += 1;
  deliverDm(logDm(p, other, note, { item: id, name: def.name, icon: def.icon }));
  adminDirty = true;
  socketsOf(p.id).forEach((sock) => sendKampung(sock, p));
  socketsOf(other.id).forEach((sock) => sendKampung(sock, other));
  sendSocial(p, { action: 'gift', ok: true });
  sendSocial(other, { note: `${p.alias} mengirimimu ${def.icon} ${def.name}!` });
  refreshRpg(p);
  return undefined;
}

function sendDm(ws, conn, p, other, msg, fail) {
  if (!featureOn('dmOn')) return fail('Pesan pribadi sedang dimatikan guru.');
  if (p.muted) return fail('Kamu sedang dibisukan oleh guru.');
  if (!other || !socialOf(p).friends.includes(other.id)) return fail('Pesan pribadi hanya untuk teman. Kirim permintaan pertemanan dulu.');
  const text = cleanText(msg.text, 200);
  if (!text) return undefined;
  if (conn.lastDm && Date.now() - conn.lastDm < DM_GAP) return fail('Tunggu sebentar sebelum mengirim pesan lagi.');
  conn.lastDm = Date.now();
  deliverDm(logDm(p, other, text));
  return undefined;
}

// ---------- Duel kuis "Adu Fakta" 1 lawan 1 ----------
// Dua siswa menjawab 5 pernyataan "Mitos atau Fakta?" yang sama dari bank soal server (boss-data.js, kunci tidak
// pernah dikirim sebelum dijawab). Benar = 1 poin; tidak ada hukuman. Bukan pertarungan fisik: adu pemahaman.

const DUEL_ROUNDS = 5;
const DUEL_TIME = 20000; // ms per soal
const DUEL_INVITE_MS = 30000;
const DUEL_REVEAL_MS = Number(process.env.NUTRANTARA_DUEL_REVEAL_MS) || 3500; // jeda pembahasan antarsoal
const duels = new Map(); // id duel -> duel
const duelInvites = new Map(); // "dari>ke" -> { from, to, at, timer }
const duelOfPlayer = (id) => [...duels.values()].find((d) => d.ids.includes(id)) || null;

function duelView(d, forId) {
  const me = d.ids.indexOf(forId);
  const q = d.round >= 1 && d.round <= DUEL_ROUNDS ? BOSS.questions.find((x) => x.id === d.qs[d.round - 1]) : null;
  return {
    id: d.id, state: d.state, round: d.round, rounds: DUEL_ROUNDS, you: me,
    players: d.ids.map((id, i) => ({ id, alias: d.alias[i], color: d.color[i] })),
    score: d.score.slice(), answered: d.answers.map(Boolean), mine: me >= 0 && d.answers[me] ? d.answers[me].a : null,
    q: q && d.state !== 'start' ? { id: q.id, text: q.text } : null,
    deadline: d.deadline, reveal: d.reveal, result: d.result
  };
}
function sendDuel(d) { d.ids.forEach((id) => socketsOf(id).forEach((ws) => send(ws, { type: 'duel', duel: duelView(d, id) }))); }

function clearInvites(id) {
  [...duelInvites.entries()].forEach(([key, inv]) => {
    if (inv.from !== id && inv.to !== id) return;
    clearTimeout(inv.timer);
    duelInvites.delete(key);
    [inv.from, inv.to].forEach((pid) => socketsOf(pid).forEach((ws) => send(ws, { type: 'duel-invite-end', from: inv.from, to: inv.to, reason: 'batal' })));
  });
}

function startDuel(aId, bId) {
  clearInvites(aId); clearInvites(bId);
  const pool = BOSS.questions.slice();
  const qs = [];
  while (qs.length < DUEL_ROUNDS && pool.length) qs.push(pool.splice(crypto.randomInt(pool.length), 1)[0].id);
  const ps = [db.players[aId], db.players[bId]];
  const d = { id: newId(), ids: [aId, bId], alias: ps.map((p) => p.alias), color: ps.map((p) => p.color), qs, round: 0, score: [0, 0], answers: [null, null], state: 'start', askedAt: 0, deadline: 0, reveal: null, result: null, timer: null };
  duels.set(d.id, d);
  sendDuel(d);
  d.timer = setTimeout(() => nextDuelRound(d), DUEL_REVEAL_MS);
  adminDirty = true;
}

function nextDuelRound(d) {
  if (!duels.has(d.id)) return;
  d.round += 1;
  if (d.round > DUEL_ROUNDS) { finishDuel(d, 'selesai'); return; }
  d.state = 'question'; d.answers = [null, null]; d.reveal = null;
  d.askedAt = Date.now(); d.deadline = d.askedAt + DUEL_TIME;
  d.timer = setTimeout(() => revealDuel(d), DUEL_TIME);
  sendDuel(d);
}

function revealDuel(d) {
  if (!duels.has(d.id) || d.state !== 'question') return;
  clearTimeout(d.timer);
  const q = BOSS.questions.find((x) => x.id === d.qs[d.round - 1]);
  const ok = d.answers.map((x) => Boolean(x && x.a === q.answer));
  ok.forEach((v, i) => { if (v) d.score[i] += 1; });
  d.state = 'reveal';
  d.reveal = { answer: q.answer, explain: q.explain, picks: d.answers.map((x) => (x ? x.a : null)), ok };
  sendDuel(d);
  d.timer = setTimeout(() => nextDuelRound(d), DUEL_REVEAL_MS);
}

/** reason: 'selesai' | 'menyerah' | 'terputus' (loser = indeks yang keluar) | 'dihentikan' (guru, tanpa catatan). */
function finishDuel(d, reason, loser = -1) {
  if (!duels.has(d.id)) return;
  clearTimeout(d.timer);
  duels.delete(d.id);
  const winner = loser >= 0 ? 1 - loser : d.score[0] === d.score[1] ? -1 : d.score[0] > d.score[1] ? 0 : 1;
  d.state = 'end';
  d.result = { reason, winner };
  // Kemenangan karena lawan keluar baru dihitung bila duel sudah berjalan minimal 2 soal (cegah "menang titipan").
  const counts = reason === 'selesai' || ((reason === 'menyerah' || reason === 'terputus') && d.round >= 2);
  if (counts) {
    d.ids.forEach((id, i) => {
      const p = db.players[id];
      if (!p || i === loser) return;
      const r = rpgStatsOf(p);
      r.duels += 1;
      if (winner === i) r.duelWins += 1;
      r.duelCorrect += reason === 'selesai' ? d.score[i] : 0;
      p.rpg = r;
      refreshRpg(p);
    });
    scheduleSave();
  }
  sendDuel(d);
  adminDirty = true;
}

function handleDuel(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return undefined;
  const fail = (message) => send(ws, { type: 'duel-error', action: msg.action, message });
  const d = duelOfPlayer(p.id);
  if (msg.action === 'answer') {
    if (!d || d.state !== 'question' || Number(msg.round) !== d.round) return fail('Soal ini sudah ditutup.');
    if (msg.a !== 'mitos' && msg.a !== 'fakta') return undefined;
    const i = d.ids.indexOf(p.id);
    if (d.answers[i]) return fail('Kamu sudah menjawab soal ini.');
    if (Date.now() - d.askedAt < BOSS_MIN_GAP) return fail('Baca dulu pernyataannya baik-baik.');
    d.answers[i] = { a: msg.a, ms: Date.now() - d.askedAt };
    if (d.answers.every(Boolean)) revealDuel(d); else sendDuel(d);
    return undefined;
  }
  if (msg.action === 'leave') { if (d) finishDuel(d, 'menyerah', d.ids.indexOf(p.id)); return undefined; }
  const other = typeof msg.id === 'string' && msg.id !== p.id ? db.players[msg.id] || null : null;
  if (msg.action === 'decline') {
    const key = `${msg.id}>${p.id}`;
    const inv = duelInvites.get(key);
    if (!inv) return undefined;
    clearTimeout(inv.timer); duelInvites.delete(key);
    [inv.from, inv.to].forEach((pid) => socketsOf(pid).forEach((sock) => send(sock, { type: 'duel-invite-end', from: inv.from, to: inv.to, reason: 'ditolak', alias: p.alias })));
    return undefined;
  }
  if (!featureOn('duelOn')) return fail('Duel Adu Fakta sedang dimatikan guru.');
  if (db.settings.paused) return fail('Permainan sedang dijeda guru.');
  if (!other || !onlineIds().has(other.id)) return fail('Lawanmu harus sedang daring.');
  if (d) return fail('Selesaikan dulu duelmu yang sedang berjalan.');
  if (duelOfPlayer(other.id)) return fail(`${other.alias} sedang berduel. Coba lagi nanti.`);
  if (msg.action === 'invite') {
    const key = `${p.id}>${other.id}`;
    if (duelInvites.has(key)) return fail('Tantangan sudah terkirim. Tunggu jawabannya.');
    if (duelInvites.has(`${other.id}>${p.id}`)) { startDuel(other.id, p.id); return undefined; }
    if (conn.lastInvite && Date.now() - conn.lastInvite < 5000) return fail('Tunggu sebentar sebelum menantang lagi.');
    conn.lastInvite = Date.now();
    const expiresAt = Date.now() + DUEL_INVITE_MS;
    const inv = { from: p.id, to: other.id, at: Date.now() };
    inv.timer = setTimeout(() => {
      if (duelInvites.get(key) !== inv) return;
      duelInvites.delete(key);
      [inv.from, inv.to].forEach((pid) => socketsOf(pid).forEach((sock) => send(sock, { type: 'duel-invite-end', from: inv.from, to: inv.to, reason: 'kedaluwarsa' })));
    }, DUEL_INVITE_MS);
    duelInvites.set(key, inv);
    socketsOf(other.id).forEach((sock) => send(sock, { type: 'duel-invite', from: p.id, to: other.id, alias: p.alias, color: p.color, lv: p.level || 1, expiresAt }));
    send(ws, { type: 'duel-invite-sent', from: p.id, to: other.id, alias: other.alias, expiresAt });
    return undefined;
  }
  if (msg.action === 'accept') {
    if (!duelInvites.has(`${other.id}>${p.id}`)) return fail('Tantangan itu sudah kedaluwarsa.');
    startDuel(other.id, p.id);
  }
  return undefined;
}

/** Pemain terputus: duelnya berakhir (lawan menang bila sudah ≥ 2 soal) dan tantangan yang tertunda dibatalkan. */
function duelDisconnect(id) {
  const d = duelOfPlayer(id);
  if (d) finishDuel(d, 'terputus', d.ids.indexOf(id));
  clearInvites(id);
}
function stopAllDuels() {
  [...duels.values()].forEach((d) => finishDuel(d, 'dihentikan'));
  [...duelInvites.values()].forEach((inv) => clearInvites(inv.from));
}

function leaderboard() {
  const online = onlineIds();
  return Object.values(db.players)
    .filter((p) => p.progress)
    .sort((a, b) => b.score - a.score || b.seals - a.seals || String(a.finishedAt || '9').localeCompare(String(b.finishedAt || '9')))
    .slice(0, 50)
    .map((p) => ({ alias: p.alias, score: p.score, seals: p.seals, online: online.has(p.id), finished: Boolean(p.finishedAt) }));
}

function postSummary(p) {
  const posts = (p.progress && p.progress.posts) || {};
  return MISSIONS.map((m) => {
    const s = posts[m.id] || {};
    const attempts = Array.isArray(s.challenges) ? s.challenges.reduce((n, c) => n + (Number(c && c.attempts) || 0), 0) : 0;
    const done = Array.isArray(s.challenges) ? s.challenges.filter((c) => c && c.complete).length : 0;
    const correct = Array.isArray(s.challenges) ? s.challenges.filter((c) => c && c.complete && c.correct !== false).length : 0;
    return { id: m.id, started: Boolean(s.started), sealed: Boolean(s.sealed), attempts, done, correct, total: m.type === 'analysis' ? m.challenges.length : 0, step: s.step || null };
  });
}

/** Ringkasan regu untuk panel guru: kemajuan per pos dan kontribusi tiap anggota. */
function adminTeam(team) {
  const online = onlineIds();
  return {
    code: team.code,
    createdAt: team.createdAt,
    members: team.members.filter((id) => db.players[id]).map((id) => {
      const c = (team.contrib && team.contrib[id]) || {};
      return { id, alias: db.players[id].alias, online: online.has(id), lastSeen: db.players[id].lastSeen, score: db.players[id].score, seals: db.players[id].seals, contrib: Object.values(c).reduce((n, x) => n + x, 0), perPost: c };
    }),
    posts: MISSIONS.map((m) => {
      const t = team.posts[m.id] || {};
      const stations = m.activity && m.activity.stations ? m.activity.stations.filter((st) => t.activity && t.activity.stations && t.activity.stations[st.id]).length : 0;
      if (m.type === 'project') {
        const arsip = (t.activity && t.activity.arsip) || {};
        return { id: m.id, type: m.type, steps: ['initial', 'review', 'revision'].filter((k) => t[k] && t[k].savedAt).length, collected: ((t.activity && t.activity.collected) || []).length, archive: Boolean(t.activity && t.activity.stations && t.activity.stations.arsip), reviews: Object.keys(arsip.reviews || {}).length };
      }
      const ch = Array.isArray(t.challenges) ? t.challenges : [];
      return { id: m.id, type: m.type, done: ch.filter((c) => c && c.complete).length, correct: ch.filter((c) => c && c.complete && c.correct).length, total: m.challenges.length, stations, stationTotal: m.activity && m.activity.stations ? m.activity.stations.length : 0, evidence: (t.evidence || []).length, variant: Number.isInteger(t.variant) ? t.variant + 1 : null, pendingVotes: Object.keys(t.votes || {}).length };
    }),
    log: (team.log || []).slice(-12)
  };
}

function adminPlayer(p, online) {
  return {
    ...publicPlayer(p),
    online: online.has(p.id),
    score: p.score,
    muted: Boolean(p.muted),
    blocked: Boolean(p.blocked),
    hasPassword: Boolean(p.passHash),
    screen: p.screen || null,
    flags: p.flags || [],
    lastSeen: p.lastSeen,
    createdAt: p.createdAt,
    finishedAt: p.finishedAt || null,
    party: teamOf(p) ? p.team : null,
    posts: postSummary(p),
    pjbl: PJBL.summary(pjblGroup(p), pjblMine(p)),
    shop: (() => { const w = wardrobeOf(p); return { owned: w.owned, spent: w.spent, balance: shopBalance(p), log: w.log.slice(-10) }; })(),
    xp: p.xp || 0,
    kampung: (() => { const f = KAMPUNG.facts(KAMPUNG.norm(p.kampung)); return { quests: f.questsDone, cooked: f.cooked, gathered: f.gathered }; })(),
    social: (() => { const so = socialOf(p); const r = rpgStatsOf(p); return { friends: so.friends.map((id) => db.players[id].alias), pending: so.incoming.length, gifts: so.giftsGiven, duels: r.duels, wins: r.duelWins, inDuel: Boolean(duelOfPlayer(p.id)) }; })()
  };
}

function adminSnapshot() {
  const online = onlineIds();
  return {
    type: 'admin-state',
    settings: db.settings,
    players: Object.values(db.players).sort((a, b) => a.alias.localeCompare(b.alias, 'id')).map((p) => adminPlayer(p, online)),
    teams: Object.values(db.teams).map(adminTeam),
    missions: MISSIONS.map((m) => ({ id: m.id, title: `${m.title} ${m.titleEm}`, type: m.type })),
    world: { width: WORLD.width, height: WORLD.height },
    boss: bossPublic(),
    serverTime: now()
  };
}

// ---------- Rekap Jawaban Siswa untuk guru (sejak 1.7) ----------
// Progres dibaca dari salinan yang ditimpa data regu lalu divalidasi ulang, jadi benar/poin selalu dari kunci server.

function rekapPlayer(p, online) {
  const team = teamOf(p);
  const progress = p.progress ? overlayTeam(clone(p.progress), team) : null;
  if (progress) validateProgress(progress);
  return {
    id: p.id, alias: p.alias, team: team ? team.code : '', online: online.has(p.id), lastSeen: p.lastSeen, createdAt: p.createdAt, finishedAt: p.finishedAt || null,
    score: p.score || 0, seals: p.seals || 0, level: p.level || 1, xp: p.xp || 0, flags: p.flags || [], progress,
    sharedPosts: team ? Object.keys(team.posts).filter((id) => Array.isArray(team.posts[id].challenges) || missionOf(id)?.type === 'project').map(Number) : [],
    pjblMine: pjblMine(p), pjblGroup: pjblGroup(p), kampung: kampungOf(p), rpg: rpgStatsOf(p)
  };
}

function buildRekap(list = Object.values(db.players)) {
  const online = onlineIds();
  return REKAP.build(
    { at: now(), classCode: db.settings.classCode || '', players: list.map((p) => rekapPlayer(p, online)), bossStats: isObj(db.bossStats) ? db.bossStats : {} },
    { missions: MISSIONS, pjbl: PJBL, kampung: KAMPUNG_WIN.NUTRANTARA_KAMPUNG, boss: BOSS.questions, defsFor: (m, post) => challengesFor(m, { ...post }, []), points: awardForAttempt(1), seal: SEAL_POINTS }
  );
}

// ---------- Kirim pesan ----------

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(msg, filter = () => true) {
  const data = JSON.stringify(msg);
  for (const [ws, c] of conns) if (ws.readyState === 1 && filter(c)) ws.send(data);
}

const toPlayers = (msg) => broadcast(msg, (c) => c.role === 'player');
const toAdmins = (msg) => broadcast(msg, (c) => c.role === 'admin');
const socketsOf = (playerId) => [...conns].filter(([, c]) => c.role === 'player' && c.playerId === playerId).map(([ws]) => ws);

let adminDirty = true;
let boardDirty = false;
let positionsDirty = false;

function settingsChanged() {
  toPlayers({ type: 'settings', settings: publicSettings() });
  adminDirty = true;
  scheduleSave();
}

const publicSettings = () => { const { classCode, ...rest } = db.settings; return rest; };

// ---------- Penanganan pesan pemain ----------

function handleJoin(ws, conn, msg) {
  const player = playerBySession(msg.session);
  if (!player) return send(ws, { type: 'error', code: 'auth', message: 'Sesi masuk sudah berakhir. Silakan masuk lagi.' });
  if (player.blocked) return send(ws, { type: 'error', code: 'blocked', message: 'Akun ini sedang dikeluarkan oleh guru. Minta guru mengizinkan kembali.' });
  // Tab/perangkat lain dengan akun yang sama ditutup.
  socketsOf(player.id).forEach((other) => { if (other !== ws) { send(other, { type: 'replaced' }); other.close(4001, 'replaced'); } });
  player.zone = 'lobby';

  conn.role = 'player';
  conn.playerId = player.id;
  player.lastSeen = now();
  scheduleSave();

  if (teamOf(player) && player.progress) overlayTeam(player.progress, teamOf(player));
  const online = onlineIds();
  send(ws, {
    type: 'welcome',
    you: { ...publicPlayer(player), muted: player.muted },
    progress: player.progress,
    progressUpdatedAt: player.progressUpdatedAt,
    settings: publicSettings(),
    players: Object.values(db.players).filter((p) => online.has(p.id) && p.id !== player.id).map(publicPlayer),
    chat: db.chat.slice(-30),
    leaderboard: leaderboard()
  });
  sendKeys(ws, player);
  if (RPG.mountsFor) send(ws, { type: 'mount', ...mountView(player), ok: true }); // butuh rpg-data.js Sesi 2 (Agent 4)
  sendWardrobe(ws, player);
  send(ws, { type: 'pjbl', ...pjblView(player) });
  sendKampung(ws, player);
  send(ws, { type: 'social', ...socialView(player), recent: dmsOf(player.id) });
  refreshRpg(player, true);
  send(ws, { type: 'boss', boss: bossPublic() });
  broadcast({ type: 'player-join', player: publicPlayer(player) }, (c) => c.role === 'player' && c.playerId !== player.id);
  if (teamOf(player)) teamChanged(player.team, true); else { player.team = null; send(ws, { type: 'party', party: null }); }
  adminDirty = true;
  boardDirty = true;
}

function handleMove(conn, msg) {
  const p = db.players[conn.playerId];
  if (!p || p.zone !== 'world' || db.settings.paused || db.settings.movementLocked) return;
  let x = Number(msg.x);
  let y = Number(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  // Batasi lompatan per pesan agar tidak bisa teleport sendiri.
  const dx = x - p.x;
  const dy = y - p.y;
  const dist = Math.hypot(dx, dy);
  const maxStep = 60;
  if (dist > maxStep) { x = p.x + (dx / dist) * maxStep; y = p.y + (dy / dist) * maxStep; }
  const c = WORLD.clamp(x, y, allowedFor(p));
  p.x = c.x;
  p.y = c.y;
  noteVisit(p);
  p.h = Math.max(0, Math.min(600, Math.round(Number(msg.h)) || 0)); // tinggi di atas medan (×0,1 m; dek landmark sampai ±30 m), hanya tampilan
  positionsDirty = true;
}

function handleZone(conn, msg) {
  const p = db.players[conn.playerId];
  if (!p || !['lobby', 'world'].includes(msg.zone)) return;
  p.zone = msg.zone;
  positionsDirty = true;
  adminDirty = true;
}

/** Catat pos 1–6 yang dimasuki (dari posisi server, bukan klaim klien) untuk titik perjalanan cepat. */
function noteVisit(p) {
  const id = WORLD.islandAt(p.x, p.y);
  if (!ALL_POSTS.includes(id)) return;
  const e = exploreOf(p);
  if (e.visits.includes(id)) return;
  e.visits.push(id);
  p.explore = e;
  scheduleSave();
}

/** Titik tiba di pulau: depan portal pos, Alun-alun = titik awal, pulau jelajah = sedikit di selatan pusat. */
function arrivalPoint(id, allowed) {
  const isl = WORLD.islands.find((i) => i.id === id);
  const st = WORLD.stations.find((x) => x.id === id);
  const base = id === 0 ? WORLD.spawn : { x: isl.cx, y: st ? st.y + 22 : isl.cy + isl.ry * 0.62 };
  return WORLD.clamp(base.x + (Math.random() * 30 - 15), base.y + (Math.random() * 16 - 8), allowed);
}

/** Titik tiba perjalanan cepat (sama dengan world3d.js): pos 1–6 = depan gerbang landmark (titik pendaratan + 22),
 *  Alun-alun = titik awal, kawasan jelajah (cx, cy + ry × 0,62). */
function travelPoint(id, allowed) {
  const isl = WORLD.islands.find((i) => i.id === id);
  const st = WORLD.stations.find((x) => x.id === id);
  const base = id === 0 || !isl ? WORLD.spawn : ALL_POSTS.includes(id) && st ? { x: st.x, y: st.y + 22 } : { x: isl.cx, y: Math.round(isl.cy + isl.ry * 0.62) };
  return WORLD.clamp(base.x, base.y, allowed);
}

// ---------- Tunggangan & perjalanan cepat (Sesi 2, ide #1; aturan di rpg-data.js) ----------
// Hanya kenyamanan bergerak: tidak memberi XP dan tidak memengaruhi skor 420, rapor, atau saldo Butik.

/** WS `travel { to }` → `travel { ok, to, message?, open, nextAt? }`; bila berhasil juga `teleport { x, y, island, travel: true }`. */
function handleTravel(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p || !RPG.travelCheck) return;
  const e = exploreOf(p);
  const open = RPG.travelPoints(p.progress, { visited: e.visits, islands: e.islands });
  const to = Number(msg.to);
  const allowed = allowedFor(p);
  const lastAt = (p.travel && Number(p.travel.lastAt)) || 0;
  const check = RPG.travelCheck({
    from: p.zone === 'world' ? WORLD.islandAt(p.x, p.y) : -1, to, now: Date.now(), lastAt, open,
    paused: db.settings.paused, frozen: db.settings.movementLocked, allowed: [...allowed]
  });
  if (p.zone !== 'world' && check.ok) Object.assign(check, { ok: false, message: 'Masuk ke dunia dulu, lalu gunakan perjalanan cepat.' });
  if (!check.ok) return send(ws, { type: 'travel', ok: false, to, message: check.message, open, nextAt: lastAt + RPG.TRAVEL_GAP_MS });
  const c = travelPoint(to, allowed);
  p.x = c.x; p.y = c.y; p.h = 0;
  p.travel = { lastAt: Date.now(), to };
  noteVisit(p);
  positionsDirty = true;
  adminDirty = true;
  scheduleSave();
  // reason 'travel': klien menampilkan efek tiba, bukan pesan "Guru memindahkan posisimu" (Agent 3).
  send(ws, { type: 'teleport', x: p.x, y: p.y, island: to, reason: 'travel', travel: true });
  send(ws, { type: 'travel', ok: true, to, open, nextAt: p.travel.lastAt + RPG.TRAVEL_GAP_MS });
}

/** Status tunggangan untuk pemilik: tunggangan yang terbuka (dari level & quest warga) dan pilihan sekarang. */
function mountView(p) {
  const open = RPG.mountsFor(rpgView(p));
  if (p.mount && !open.includes(p.mount)) p.mount = null;
  const e = exploreOf(p);
  return { mount: p.mount || null, open, travel: { open: RPG.travelPoints(p.progress, { visited: e.visits, islands: e.islands }), nextAt: ((p.travel && Number(p.travel.lastAt)) || 0) + RPG.TRAVEL_GAP_MS } };
}

/** WS `mount { id }` (id null = turun) → `mount { mount, open, travel, ok, message? }`; teman menerima `player-mount`. */
function handleMount(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p || !RPG.mountsFor) return;
  const id = msg.id === null || msg.id === '' || msg.id === undefined ? null : String(msg.id);
  const view = mountView(p);
  if (id !== null && !RPG.mountById(id)) return send(ws, { type: 'mount', ...view, ok: false, message: 'Tunggangan tidak dikenal.' });
  if (id !== null && !view.open.includes(id)) {
    const m = RPG.mountById(id);
    return send(ws, { type: 'mount', ...view, ok: false, message: `${m.name} terbuka di Level ${m.level}${m.quests ? ` dan ${m.quests} quest warga` : ''}.` });
  }
  p.mount = id;
  scheduleSave();
  send(ws, { type: 'mount', ...mountView(p), ok: true });
  broadcast({ type: 'player-mount', id: p.id, mount: p.mount }, (c) => c.role === 'player' && c.playerId !== p.id);
}

// Terjun ke pulau pilihan: server memeriksa apakah pulau itu terbuka untuk pemain.
function handleSpawn(ws, conn, msg) {
  const p = db.players[conn.playerId];
  const id = Number(msg.island);
  if (!p) return;
  const allowed = allowedFor(p);
  if (msg.to) return spawnNearFriend(ws, p, String(msg.to), allowed);
  if (!allowed.has(id)) return send(ws, { type: 'spawn-denied', island: id, message: 'Pulau ini belum terbuka untukmu.' });
  // Pos: di depan portal; pulau jelajah: sedikit di selatan pusat (pusatnya berisi penanda khas).
  const c = arrivalPoint(id, allowed);
  p.x = c.x; p.y = c.y; p.h = 0; p.zone = 'world';
  noteVisit(p);
  positionsDirty = true;
  adminDirty = true;
  send(ws, { type: 'spawned', island: id, x: p.x, y: p.y });
}

// Terjun ke dekat teman satu regu yang sedang berada di dunia.
function spawnNearFriend(ws, p, friendId, allowed) {
  const f = db.players[friendId];
  const deny = (message) => send(ws, { type: 'spawn-denied', friend: friendId, message });
  if (!f || !sameTeam(p, f)) return deny('Pemain itu bukan anggota regumu.');
  if (!onlineIds().has(f.id) || f.zone !== 'world') return deny(`${f.alias} sedang tidak berada di dunia.`);
  const c = WORLD.clamp(f.x + (Math.random() * 40 - 20), f.y + (Math.random() * 24 - 12), allowed);
  const near = Math.hypot(c.x - f.x, c.y - f.y) < 60;
  const island = WORLD.islandAt(c.x, c.y);
  p.x = c.x; p.y = c.y; p.h = 0; p.zone = 'world';
  positionsDirty = true;
  adminDirty = true;
  send(ws, { type: 'spawned', island: island >= 0 ? island : 0, x: p.x, y: p.y, friend: f.id, near });
}

const EMOTES = new Set(['wave', 'dance', 'cheer', 'think']);
function handleEmote(conn, msg) {
  const p = db.players[conn.playerId];
  if (!p || !EMOTES.has(msg.emote) || db.settings.paused) return;
  const t = Date.now();
  if (conn.lastEmote && t - conn.lastEmote < 1200) return;
  conn.lastEmote = t;
  broadcast({ type: 'emote', id: p.id, emote: msg.emote }, (c) => c.role === 'player');
}

// ---------- Regu proyek (PjBL): 1–4 anggota, tersimpan permanen ----------
// Regu dibentuk bebas oleh siswa dengan kode undangan. Misi di setiap pos dikerjakan bersama:
// bukti, misi khas, rancangan Dapur Juara, dan jawaban Papan Laporan milik regu; alasan/refleksi
// dan segel tetap milik masing-masing siswa (tanggung jawab individu). Anggota boleh bermain
// pada waktu berbeda: perubahan dikirim sebagai operasi kecil (set/push) agar tidak saling menimpa.
const TEAM_MAX = 4;
const TEAM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa 0/O, 1/I/L agar mudah didikte
const ACTIVE_MS = 24 * 3600 * 1000; // anggota dianggap aktif bila daring atau terlihat < 24 jam terakhir
const SHARED_KEYS = { analysis: ['variant', 'evidence', 'activity', 'challenges', 'started'], project: ['activity', 'initial', 'review', 'revision', 'reached', 'started'] };
const OP_KEYS = { analysis: ['variant', 'evidence', 'activity', 'started'], project: ['activity', 'initial', 'review', 'revision', 'reached', 'started'] };
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const missionOf = (id) => MISSIONS.find((m) => m.id === Number(id));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const MAX_PROGRESS = 96 * 1024;
const TEAM_LIMIT = 400000; // byte JSON data bersama satu regu
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const teamOf = (p) => (p && p.team && db.teams[p.team]) || null;
const sameTeam = (a, b) => Boolean(a && b && a.team && a.team === b.team && db.teams[a.team]);
const isActive = (id) => onlineIds().has(id) || (db.players[id] && Date.now() - Date.parse(db.players[id].lastSeen || 0) < ACTIVE_MS);
const freshTeamChallenge = () => ({ complete: false, attempts: 0, points: 0, response: null, log: [] });

function newTeamCode() {
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i += 1) code += TEAM_ALPHABET[crypto.randomInt(TEAM_ALPHABET.length)];
    if (!db.teams[code]) return code;
  }
}

/** Kunci jawaban sesuai varian kasus regu. */
function teamDefs(m, t) {
  return challengesFor(m, { variant: Number.isInteger(t.variant) ? t.variant : undefined }, []);
}

function normalizeTeamPost(m, t) {
  if (m.type !== 'analysis') return t;
  const defs = teamDefs(m, t);
  t.challenges = defs.map((def, i) => {
    const c = Array.isArray(t.challenges) ? t.challenges[i] : null;
    // Sama dengan validateProgress: jawaban kosong (null atau larik kosong) tidak dihitung selesai.
    if (!c || !c.complete || c.response === null || c.response === undefined || (Array.isArray(c.response) && !c.response.length)) return freshTeamChallenge();
    const correct = isCorrect(def, c.response);
    return { ...c, complete: true, attempts: 1, correct, points: correct ? awardForAttempt(1) : 0 };
  });
  if (Array.isArray(t.evidence)) t.evidence = [...new Set(t.evidence.filter(Number.isInteger))].sort((a, b) => a - b);
  return t;
}

function extractShared(progress) {
  const out = {};
  const posts = (progress && progress.posts) || {};
  MISSIONS.forEach((m) => {
    const src = posts[m.id];
    if (!src || typeof src !== 'object') return;
    const dst = {};
    SHARED_KEYS[m.type].forEach((k) => { if (src[k] !== undefined && src[k] !== null) dst[k] = clone(src[k]); });
    out[m.id] = normalizeTeamPost(m, dst);
  });
  return out;
}

/** Gabung isi (bukan timpa): boolean OR, angka maksimum, larik digabung, teks milik regu dipertahankan. */
function fillMerge(a, b) {
  if (a === undefined || a === null) return clone(b);
  if (b === undefined || b === null) return a;
  if (Array.isArray(a) && Array.isArray(b)) { b.forEach((x) => { if (!a.some((y) => same(x, y))) a.push(clone(x)); }); return a; }
  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    Object.keys(b).forEach((k) => { if (!BAD_KEYS.has(k)) a[k] = fillMerge(a[k], b[k]); });
    return a;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return a || b;
  if (typeof a === 'number' && typeof b === 'number') return Math.max(a, b);
  return a;
}

/** Anggota baru membawa progresnya: isi yang belum dikerjakan regu diambil dari anggota itu. */
function mergeIntoTeam(team, progress) {
  const incoming = extractShared(progress);
  Object.entries(incoming).forEach(([pid, s]) => {
    const m = missionOf(pid);
    const t = team.posts[pid] || (team.posts[pid] = {});
    if (t.variant === undefined && s.variant !== undefined) t.variant = s.variant;
    if (s.started) t.started = true;
    if (Array.isArray(s.evidence)) t.evidence = [...new Set([...(t.evidence || []), ...s.evidence])];
    if (s.activity) t.activity = fillMerge(t.activity, s.activity);
    if (m.type === 'analysis' && Array.isArray(s.challenges) && (t.variant === s.variant || !m.variants)) {
      t.challenges = t.challenges || [];
      s.challenges.forEach((c, i) => { if (c && c.complete && !(t.challenges[i] && t.challenges[i].complete)) t.challenges[i] = c; });
    }
    if (m.type === 'project') {
      ['initial', 'review', 'revision'].forEach((k) => { if (s[k] && (!t[k] || (s[k].savedAt && !t[k].savedAt))) t[k] = s[k]; });
      if (Number.isFinite(s.reached)) t.reached = Math.max(t.reached || 0, s.reached);
    }
    normalizeTeamPost(m, t);
  });
}

/** Salin bagian milik regu ke progres seorang anggota (server berwenang atas bagian bersama). */
function overlayTeam(progress, team) {
  if (!progress || typeof progress !== 'object' || !team) return progress;
  progress.posts = progress.posts || {};
  Object.entries(team.posts).forEach(([pid, t]) => {
    const m = missionOf(pid);
    if (!m) return;
    const dst = isObj(progress.posts[pid]) ? progress.posts[pid] : (progress.posts[pid] = {});
    SHARED_KEYS[m.type].forEach((k) => { if (t[k] !== undefined) dst[k] = clone(t[k]); });
  });
  return progress;
}

function refreshMemberScores(team) {
  team.members.forEach((id) => {
    const p = db.players[id];
    if (!p || !p.progress) return;
    overlayTeam(p.progress, team);
    const { score, seals } = validateProgress(p.progress);
    if (score !== p.score || seals !== p.seals) boardDirty = true;
    p.score = score;
    p.seals = seals;
    if (seals === MISSIONS.length && !p.finishedAt) p.finishedAt = now();
    socketsOf(id).forEach((ws) => sendKeys(ws, p));
  });
}

function teamLog(team, p, pos, text) {
  team.log = team.log || [];
  const entry = { at: now(), id: p.id, alias: p.alias, pos: Number(pos) || 0, text: cleanText(text, 100) };
  team.log.push(entry);
  if (team.log.length > 300) team.log.splice(0, team.log.length - 300);
  return entry;
}

/** Alasan Paspor (Pos analisis yang sudah disegel) untuk telaah sejawat di Ruang Arsip Pos 6. */
function reasonsOf(p) {
  const posts = (p.progress && p.progress.posts) || {};
  const out = {};
  MISSIONS.forEach((m) => {
    const t = posts[m.id];
    if (m.type === 'analysis' && t && t.sealed && typeof t.reason === 'string' && t.reason.trim()) out[m.id] = t.reason.trim().slice(0, 1200);
  });
  return out;
}

function teamView(team) {
  const online = onlineIds();
  return {
    code: team.code,
    leaderId: team.leaderId,
    max: TEAM_MAX,
    createdAt: team.createdAt,
    members: team.members.filter((id) => db.players[id]).map((id) => ({
      ...publicPlayer(db.players[id]),
      online: online.has(id),
      active: isActive(id),
      island: online.has(id) && db.players[id].zone === 'world' ? WORLD.islandAt(db.players[id].x, db.players[id].y) : null,
      contrib: (team.contrib && team.contrib[id]) || {},
      reasons: reasonsOf(db.players[id])
    })),
    posts: team.posts,
    log: (team.log || []).slice(-25)
  };
}

const teamTimers = new Map();
function teamChanged(code, immediate) {
  adminDirty = true;
  scheduleSave();
  const fire = () => {
    teamTimers.delete(code);
    const team = db.teams[code];
    if (!team) return;
    const view = teamView(team);
    team.members.forEach((id) => socketsOf(id).forEach((ws) => send(ws, { type: 'party', party: view })));
    team.members.forEach((id) => refreshRpg(db.players[id])); // ukuran regu memengaruhi lencana Rekan Regu
  };
  if (immediate) { clearTimeout(teamTimers.get(code)); return fire(); }
  if (!teamTimers.has(code)) teamTimers.set(code, setTimeout(fire, 150));
}

function sendNoTeam(playerId) { socketsOf(playerId).forEach((ws) => send(ws, { type: 'party', party: null })); }

function leaveTeam(playerId) {
  const p = db.players[playerId];
  const team = teamOf(p);
  if (p) p.team = null;
  if (team) {
    team.members = team.members.filter((id) => id !== playerId);
    if (!team.members.length) delete db.teams[team.code];
    else {
      if (team.leaderId === playerId) team.leaderId = team.members[0];
      if (p) teamLog(team, p, 0, 'keluar dari regu');
      teamChanged(team.code, true);
      team.members.forEach((id) => db.players[id] && sendPjbl(db.players[id]));
    }
  }
  sendNoTeam(playerId);
  if (p) { sendPjbl(p); refreshRpg(p); }
  adminDirty = true;
  scheduleSave();
}

function handleParty(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  if (msg.action === 'create') {
    if (!teamOf(p)) {
      const code = newTeamCode();
      // Data PjBL kelompok yang sudah dikerjakan sendiri ikut dibawa ke regu baru.
      db.teams[code] = { code, leaderId: p.id, members: [p.id], createdAt: now(), posts: extractShared(p.progress), log: [], contrib: {}, pjbl: clone(pjblGroup(p)) };
      p.team = code;
      teamLog(db.teams[code], p, 0, 'membentuk regu');
      sendPjbl(p);
    }
    return teamChanged(p.team, true);
  }
  if (msg.action === 'join') {
    const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    // Batasi tebakan kode: maksimal 8 kode salah per menit per koneksi.
    const t = Date.now();
    conn.partyFails = (conn.partyFails || []).filter((x) => t - x < 60000);
    if (conn.partyFails.length >= 8) return send(ws, { type: 'party-error', message: 'Terlalu banyak kode salah. Tunggu satu menit.' });
    const team = db.teams[code];
    if (!team) { conn.partyFails.push(t); return send(ws, { type: 'party-error', message: 'Kode regu tidak ditemukan. Periksa lagi hurufnya.' }); }
    if (team.members.includes(p.id)) return teamChanged(code, true);
    if (team.members.length >= TEAM_MAX) return send(ws, { type: 'party-error', message: `Regu sudah penuh (maksimal ${TEAM_MAX} orang).` });
    if (teamOf(p)) leaveTeam(p.id);
    team.members.push(p.id);
    p.team = code;
    mergeIntoTeam(team, p.progress);
    teamLog(team, p, 0, 'bergabung ke regu');
    refreshMemberScores(team);
    teamChanged(code, true);
    team.members.forEach((id) => db.players[id] && sendPjbl(db.players[id]));
    socketsOf(p.id).forEach((s) => send(s, { type: 'notice', message: `Kamu bergabung dengan regu ${code}. Bagi peran, lalu kerjakan misi bersama!` }));
    return;
  }
  if (msg.action === 'leave') return leaveTeam(p.id);
}

/** Operasi kecil dari anggota: { p: [pos, kunci, ...jalur], set } atau { p, push }. */
function applyTeamOps(team, ops) {
  let changed = 0;
  for (const op of ops.slice(0, 200)) {
    if (!op || !Array.isArray(op.p) || op.p.length < 2 || op.p.length > 10) continue;
    if (op.p.some((seg) => (typeof seg !== 'string' && !Number.isInteger(seg)) || BAD_KEYS.has(seg) || (typeof seg === 'string' && seg.length > 40))) continue;
    const m = missionOf(op.p[0]);
    if (!m || !OP_KEYS[m.type].includes(op.p[1])) continue;
    const hasPush = Object.prototype.hasOwnProperty.call(op, 'push');
    const value = hasPush ? op.push : op.set;
    if (value === undefined || JSON.stringify(value).length > 20000) continue;
    const t = team.posts[m.id] || (team.posts[m.id] = {});
    if (op.p[1] === 'variant') {
      if (t.variant === undefined && m.variants && Number.isInteger(value) && m.variants[value]) { t.variant = value; normalizeTeamPost(m, t); changed += 1; }
      continue;
    }
    if (op.p[1] === 'evidence' && !(hasPush ? Number.isInteger(value) : Array.isArray(value) && value.every(Number.isInteger))) continue;
    const rest = op.p.slice(1);
    let obj = t;
    let ok = true;
    for (let i = 0; i < rest.length - 1; i += 1) {
      const k = rest[i];
      if (Array.isArray(obj) && !Number.isInteger(k)) { ok = false; break; }
      if (obj[k] === null || typeof obj[k] !== 'object') obj[k] = Number.isInteger(rest[i + 1]) ? [] : {};
      obj = obj[k];
    }
    const last = rest[rest.length - 1];
    if (!ok || (Array.isArray(obj) && !Number.isInteger(last)) || (Number.isInteger(last) && (last < 0 || last > 500))) continue;
    if (hasPush) {
      if (!Array.isArray(obj[last])) obj[last] = [];
      if (obj[last].length < 500 && !obj[last].some((x) => same(x, value))) obj[last].push(clone(value));
    } else obj[last] = clone(value);
    changed += 1;
  }
  return changed;
}

function handleTeamOp(ws, conn, msg) {
  const p = db.players[conn.playerId];
  const team = teamOf(p);
  if (!team || !Array.isArray(msg.ops)) return;
  const tooBig = () => send(ws, { type: 'notice', message: 'Data regu sudah terlalu besar. Hubungi guru.' });
  const before = JSON.stringify(team.posts);
  if (before.length > TEAM_LIMIT) return tooBig();
  const changed = applyTeamOps(team, msg.ops);
  if (!changed) return;
  // Batas dicek sesudah operasi diterapkan; bila terlampaui, data regu dikembalikan ke keadaan sebelumnya.
  if (JSON.stringify(team.posts).length > TEAM_LIMIT) { team.posts = JSON.parse(before); return tooBig(); }
  const pos = Number(msg.pos) || Number(msg.ops[0] && msg.ops[0].p && msg.ops[0].p[0]) || 0;
  team.contrib = team.contrib || {};
  const mine = team.contrib[p.id] || (team.contrib[p.id] = {});
  if (msg.note) { mine[pos] = (mine[pos] || 0) + 1; teamLog(team, p, pos, msg.note); }
  teamChanged(team.code);
}

/** Bentuk jawaban yang diterima server (dipakai `team-vote` dan `grade`). */
function responseShapeOk(def, r) {
  if (def.type === 'single') return typeof r === 'string' && r.length > 0 && r.length <= 40;
  if (def.type === 'sort') return Boolean(r) && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length > 0 && Object.keys(r).length <= 20 && Object.values(r).every((x) => typeof x === 'string' && x.length <= 40);
  return Array.isArray(r) && r.length > 0 && r.length <= 20 && r.every((x) => typeof x === 'string' && x.length <= 40);
}

/** Jawaban regu: usulan anggota; terkunci bila ada 2 suara sama (atau 1 bila anggota lain tidak aktif). */
function handleTeamVote(ws, conn, msg) {
  const p = db.players[conn.playerId];
  const team = teamOf(p);
  const m = missionOf(msg.pos);
  if (!team || !m || m.type !== 'analysis') return;
  const t = team.posts[m.id] || (team.posts[m.id] = {});
  normalizeTeamPost(m, t);
  const index = Number(msg.index);
  const defs = teamDefs(m, t);
  const def = defs[index];
  if (!def || t.challenges[index].complete) return;
  const r = msg.response;
  if (!responseShapeOk(def, r)) return send(ws, { type: 'notice', message: 'Jawaban belum lengkap.' });
  t.votes = t.votes || {};
  const v = t.votes[index] || (t.votes[index] = {});
  v[p.id] = { alias: p.alias, response: clone(r), at: now() };
  const supporters = Object.entries(v).filter(([id, x]) => team.members.includes(id) && same(x.response, r));
  const others = team.members.filter((id) => id !== p.id && isActive(id));
  const need = others.length ? 2 : 1;
  team.contrib = team.contrib || {};
  const mine = team.contrib[p.id] || (team.contrib[p.id] = {});
  mine[m.id] = (mine[m.id] || 0) + 1;
  if (supporters.length >= need) {
    const correct = isCorrect(def, r);
    t.challenges[index] = { complete: true, attempts: 1, response: clone(r), correct, points: correct ? awardForAttempt(1) : 0, by: supporters.map(([, x]) => x.alias), at: now(), log: [] };
    delete t.votes[index];
    t.started = true;
    teamLog(team, p, m.id, `mengunci jawaban regu Tantangan ${index + 1} (${correct ? 'tepat' : 'belum tepat'})`);
    refreshMemberScores(team);
  } else {
    teamLog(team, p, m.id, `mengusulkan jawaban Tantangan ${index + 1} (${supporters.length}/${need} suara)`);
  }
  teamChanged(team.code, true);
}

function handleProgress(ws, conn, msg) {
  const p = db.players[conn.playerId];
  // Progres yang bentuknya salah (mis. dikirim dari konsol) ditolak; pos yang bukan objek dianggap belum ada.
  if (!p || !isObj(msg.state) || !isObj(msg.state.posts)) return;
  const state = msg.state;
  // Progres siswa yang menamatkan keenam pos ±11 KB; batas ini mencegah berkas data kelas membengkak.
  if (JSON.stringify(state).length > MAX_PROGRESS) return send(ws, { type: 'notice', message: 'Progres terlalu besar untuk disimpan. Muat ulang halaman, lalu coba lagi.' });
  Object.keys(state.posts).forEach((k) => { if (!isObj(state.posts[k])) delete state.posts[k]; });
  Object.values(state.posts).forEach((post) => { if (Array.isArray(post.challenges)) post.challenges = post.challenges.map((c) => (isObj(c) ? c : {})); });
  state.alias = p.alias;
  const lock = lockAnswers(p.progress, state, teamOf(p));
  overlayTeam(state, teamOf(p));
  const { score, seals, flags: checkFlags } = validateProgress(state);
  const flags = [...lock.flags, ...checkFlags];
  p.progress = state;
  p.progressUpdatedAt = now();
  p.screen = cleanText(msg.screen, 20) || p.screen;
  p.activePos = ALL_POSTS.includes(Number(state.activePos)) ? Number(state.activePos) : p.activePos;
  if (score !== p.score || seals !== p.seals) boardDirty = true;
  p.score = score;
  refreshRpg(p);
  p.seals = seals;
  if (seals === MISSIONS.length && !p.finishedAt) p.finishedAt = now();
  // Alasan Paspor baru (pos baru disegel) dikirim ke anggota regu untuk telaah sejawat di Ruang Arsip.
  const reasonSig = JSON.stringify(reasonsOf(p));
  if (reasonSig !== p.reasonSig) {
    p.reasonSig = reasonSig;
    const team = teamOf(p);
    if (team) teamChanged(team.code);
  }
  if (flags.length) p.flags = [...flags.map((f) => `${now()} · ${f}`), ...(p.flags || [])].slice(0, 20);
  if (flags.length || lock.corrected) {
    send(ws, { type: 'progress-sync', progress: state, message: flags.length ? 'Sebagian progres tidak sah menurut server dan telah dikoreksi.' : 'Progres disamakan dengan data di server.' });
  }
  positionsDirty = true; // seals/activePos ikut tampil di dunia
  adminDirty = true;
  scheduleSave();
}

// ---------- Penilaian di server (sejak 2.0): kunci jawaban tidak dikirim ke peramban ----------

/** Kunci & penjelasan untuk tantangan yang SUDAH dijawab (milik sendiri atau regu). replace: kunci lain di klien dibuang. */
function keysOf(p) {
  const out = {};
  const progress = p && p.progress && typeof p.progress === 'object' ? p.progress : null;
  const team = teamOf(p);
  if (progress && team) overlayTeam(progress, team);
  const posts = (progress && isObj(progress.posts)) ? progress.posts : {};
  MISSIONS.forEach((m) => {
    const s = posts[m.id];
    if (m.type !== 'analysis' || !isObj(s) || !Array.isArray(s.challenges)) return;
    challengesFor(m, { ...s }, []).forEach((def, i) => {
      const c = s.challenges[i];
      const empty = !c || c.response === null || c.response === undefined || (Array.isArray(c.response) && !c.response.length);
      if (!isObj(c) || !c.complete || empty) return;
      const row = out[m.id] || (out[m.id] = m.variants ? { variant: Number.isInteger(s.variant) ? s.variant : 0 } : {});
      row[i] = { key: clone(def.correct), success: def.success || '' };
    });
  });
  return out;
}
function sendKeys(ws, p) { send(ws, { type: 'keys', posts: keysOf(p), replace: true }); }

/** Pos boleh dijawab: pos sebelumnya tersegel (menurut server) dan tidak ditutup guru. */
function postOpenFor(p, m) {
  const posts = (p.progress && isObj(p.progress.posts)) ? p.progress.posts : {};
  const prev = MISSIONS.filter((x) => x.id < m.id);
  const sequence = prev.every((x) => isObj(posts[x.id]) && posts[x.id].sealed);
  const gate = (db.settings.openPosts || []).includes(m.id) || Boolean(isObj(posts[m.id]) && posts[m.id].sealed);
  return sequence && gate;
}

/** WS `grade` { pos, index, response, variant? } → `graded` { pos, index, correct, points, key, success, response, variant, already? } atau `grade-error`. */
function handleGrade(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  const pos = Number(msg.pos);
  const index = Number(msg.index);
  const fail = (message) => send(ws, { type: 'grade-error', pos, index, message });
  const m = missionOf(pos);
  if (!m || m.type !== 'analysis' || !Number.isInteger(index) || index < 0) return fail('Tantangan tidak dikenal.');
  // Anggota regu menjawab lewat usulan regu (`team-vote`), jadi jawaban regu tetap satu sumber.
  if (teamOf(p)) return fail('Pos ini dikerjakan regu; gunakan usulan jawaban regu.');
  if (!postOpenFor(p, m)) return fail(`Pos ${m.id} belum terbuka untukmu.`);
  if (!isObj(p.progress)) p.progress = { schemaVersion: 2, alias: p.alias, posts: {} };
  if (!isObj(p.progress.posts)) p.progress.posts = {};
  const post = isObj(p.progress.posts[m.id]) ? p.progress.posts[m.id] : (p.progress.posts[m.id] = { started: false, sealed: false, reason: '', challenges: [] });
  if (!Array.isArray(post.challenges)) post.challenges = [];
  const answered = post.challenges.some((c) => isObj(c) && c.complete);
  // Varian kasus: progres dikirim dengan jeda, jadi varian dari pesan dipakai hanya bila belum ada varian tersimpan
  // dan belum ada jawaban (aturan yang sama dengan lockAnswers: varian tidak boleh ditukar setelah pos dimulai).
  if (m.variants && !Number.isInteger(post.variant) && !answered && Number.isInteger(msg.variant) && m.variants[msg.variant]) post.variant = msg.variant;
  const defs = challengesFor(m, post, []);
  const def = defs[index];
  if (!def) return fail('Tantangan tidak dikenal.');
  const reply = (c, already) => send(ws, { type: 'graded', pos: m.id, index, correct: Boolean(c.correct), points: c.points || 0, key: clone(def.correct), success: def.success || '', response: clone(c.response), ...(m.variants ? { variant: Number.isInteger(post.variant) ? post.variant : 0 } : {}), ...(already ? { already: true } : {}) });
  const old = post.challenges[index];
  if (isObj(old) && old.complete && !(old.response === null || old.response === undefined || (Array.isArray(old.response) && !old.response.length))) {
    old.correct = isCorrect(def, old.response);
    old.points = old.correct ? awardForAttempt(1) : 0;
    return reply(old, true);
  }
  const r = msg.response;
  if (!responseShapeOk(def, r)) return fail('Jawaban belum lengkap.');
  defs.forEach((_, i) => { if (!isObj(post.challenges[i])) post.challenges[i] = { complete: false, attempts: 0, points: 0, response: null, draft: null, log: [] }; });
  const correct = isCorrect(def, r);
  const at = now();
  post.challenges[index] = { ...post.challenges[index], complete: true, attempts: 1, response: clone(r), draft: null, correct, points: correct ? awardForAttempt(1) : 0, at, log: [{ attempt: 1, response: clone(r), correct, at }] };
  post.started = true;
  const { score, seals, flags } = validateProgress(p.progress);
  if (flags.length) p.flags = [...flags.map((f) => `${at} · ${f}`), ...(p.flags || [])].slice(0, 20);
  if (score !== p.score || seals !== p.seals) boardDirty = true;
  p.score = score;
  p.seals = seals;
  p.progressUpdatedAt = at;
  refreshRpg(p);
  adminDirty = true;
  scheduleSave();
  reply(post.challenges[index], false);
}

function handleChat(ws, conn, msg) {
  const p = db.players[conn.playerId];
  if (!p) return;
  if (!db.settings.chatEnabled) return send(ws, { type: 'notice', message: 'Obrolan sedang dimatikan oleh guru.' });
  if (p.muted) return send(ws, { type: 'notice', message: 'Kamu sedang dibisukan oleh guru.' });
  const text = cleanText(msg.text, 200);
  if (!text) return;
  const t = Date.now();
  if (conn.lastChat && t - conn.lastChat < 1500) return send(ws, { type: 'notice', message: 'Tunggu sebentar sebelum mengirim pesan lagi.' });
  conn.lastChat = t;
  const entry = { id: newId(), from: p.alias, playerId: p.id, color: p.color, text, at: now() };
  db.chat.push(entry);
  if (db.chat.length > 200) db.chat.splice(0, db.chat.length - 200);
  broadcast({ type: 'chat', entry }, (c) => c.role === 'player' || c.role === 'admin');
  scheduleSave();
}

// ---------- Kendali admin ----------

const failedLogins = new Map(); // ip -> { count, until }
// Kunci global: menahan tebakan PIN dari banyak IP sekaligus (batas per IP saja bisa diakali).
const adminGuard = { fails: [], until: 0 };
const ADMIN_GLOBAL_FAILS = 30, ADMIN_GLOBAL_WINDOW = 10 * 60 * 1000, ADMIN_GLOBAL_LOCK = 5 * 60 * 1000;
const AUDIT_KEEP = 1000;

/** Catat aksi guru ke db.audit (cincin AUDIT_KEEP entri; ikut ekspor JSON) agar perubahan nilai bisa ditelusuri. */
function audit(action, ip, detail) {
  if (!Array.isArray(db.audit)) db.audit = [];
  db.audit.push({ at: now(), ip: String(ip || ''), action: String(action || ''), ...detail });
  if (db.audit.length > AUDIT_KEEP) db.audit.splice(0, db.audit.length - AUDIT_KEEP);
  scheduleSave();
}

function handleAdminAuth(ws, conn, msg) {
  const rec = failedLogins.get(conn.ip) || { count: 0, until: 0 };
  if (rec.until > Date.now()) return send(ws, { type: 'admin-error', message: 'Terlalu banyak percobaan. Coba lagi dalam 30 detik.' });
  if (adminGuard.until > Date.now()) return send(ws, { type: 'admin-error', message: 'Masuk guru dikunci sementara karena banyak PIN salah. Coba lagi dalam 5 menit.' });
  if (typeof msg.pin !== 'string' || !safeEqual(msg.pin, ADMIN_PIN)) {
    const t = Date.now();
    adminGuard.fails = adminGuard.fails.filter((x) => t - x < ADMIN_GLOBAL_WINDOW);
    adminGuard.fails.push(t);
    if (adminGuard.fails.length >= ADMIN_GLOBAL_FAILS) {
      adminGuard.until = t + ADMIN_GLOBAL_LOCK; adminGuard.fails = [];
      console.warn('[admin] Terlalu banyak PIN salah dari berbagai alamat: masuk guru dikunci 5 menit.');
      audit('admin-lockout', conn.ip, {});
    }
    rec.count += 1;
    rec.at = Date.now();
    if (rec.count >= 5) { rec.until = Date.now() + 30000; rec.count = 0; }
    failedLogins.set(conn.ip, rec);
    return send(ws, { type: 'admin-error', message: 'PIN salah.' });
  }
  failedLogins.delete(conn.ip);
  conn.role = 'admin';
  audit('admin-login', conn.ip, {});
  send(ws, { type: 'admin-welcome', chat: db.chat.slice(-100), dms: dmList().slice(-300) });
  send(ws, adminSnapshot());
}

function kickSockets(playerId, reason) {
  socketsOf(playerId).forEach((ws) => { send(ws, { type: 'kicked', message: reason }); ws.close(4003, 'kicked'); });
}

const AUDIT_SKIP = new Set(['detail', 'rekap', 'dms']); // hanya membaca, terlalu sering untuk dicatat

function handleAdmin(ws, msg, conn) {
  const s = db.settings;
  const target = msg.playerId ? db.players[msg.playerId] : null;
  if (typeof msg.action === 'string' && !AUDIT_SKIP.has(msg.action)) {
    audit(cleanText(msg.action, 32), conn && conn.ip, target ? { target: target.alias } : {});
  }
  const needTarget = () => { if (!target) { send(ws, { type: 'admin-error', message: 'Pemain tidak ditemukan.' }); return false; } return true; };
  const done = (message) => send(ws, { type: 'admin-ok', message });

  switch (msg.action) {
    case 'set-paused': s.paused = Boolean(msg.value); if (s.paused) stopAllDuels(); settingsChanged(); return done(s.paused ? 'Permainan dijeda.' : 'Permainan dilanjutkan.');
    case 'set-music': s.musicOn = Boolean(msg.value); settingsChanged(); return done(s.musicOn ? 'Musik latar siswa dinyalakan.' : 'Musik latar dan efek bunyi semua siswa dibisukan.');
    case 'set-rpg': s.rpgVisible = Boolean(msg.value); settingsChanged(); return done(s.rpgVisible ? 'Level dan lencana ditampilkan.' : 'Level dan lencana disembunyikan dari siswa.');
    case 'boss-start':
      if (boss && boss.state === 'active') return send(ws, { type: 'admin-error', message: 'Event bos masih berlangsung.' });
      startBoss({ minutes: msg.minutes, level: msg.level, hp: msg.hp });
      adminDirty = true;
      return done(`Event ${BOSS.boss.name} dimulai: ${boss.maxHp} HP, ${Math.round((boss.endsAt - boss.startedAt) / 60000)} menit.`);
    case 'boss-stop':
      if (!boss || boss.state !== 'active') return send(ws, { type: 'admin-error', message: 'Tidak ada event bos yang berlangsung.' });
      endBoss('stopped');
      return done('Event bos dihentikan tanpa hadiah.');
    case 'set-social': s.socialOn = Boolean(msg.value); settingsChanged(); return done(s.socialOn ? 'Teman & hadiah dinyalakan.' : 'Permintaan teman dan hadiah dimatikan.');
    case 'set-dm': s.dmOn = Boolean(msg.value); settingsChanged(); return done(s.dmOn ? 'Pesan pribadi antarteman dinyalakan.' : 'Pesan pribadi antarteman dimatikan.');
    case 'set-duel':
      s.duelOn = Boolean(msg.value);
      if (!s.duelOn) stopAllDuels();
      settingsChanged();
      return done(s.duelOn ? 'Duel Adu Fakta dinyalakan.' : 'Duel Adu Fakta dimatikan; duel yang berjalan dihentikan.');
    case 'dms':
      return send(ws, { type: 'admin-dms', list: dmList().slice(-1000) });
    case 'delete-dm': {
      db.dms = dmList().filter((e) => e.id !== msg.id);
      toAdmins({ type: 'dm-deleted', id: msg.id });
      scheduleSave();
      return done('Pesan pribadi dihapus.');
    }
    case 'set-shop': s.shopOpen = Boolean(msg.value); settingsChanged(); return done(s.shopOpen ? 'Butik Nusantara dibuka. Siswa bisa menukar poin.' : 'Butik Nusantara ditutup. Siswa masih bisa memakai busana yang sudah dimiliki.');
    case 'set-chat': s.chatEnabled = Boolean(msg.value); settingsChanged(); return done(s.chatEnabled ? 'Obrolan dinyalakan.' : 'Obrolan dimatikan.');
    case 'set-movement': s.movementLocked = Boolean(msg.value); settingsChanged(); return done(s.movementLocked ? 'Gerak pemain dibekukan.' : 'Gerak pemain dibebaskan.');
    case 'set-post': {
      const pos = Number(msg.pos);
      if (!ALL_POSTS.includes(pos)) return;
      const set = new Set(s.openPosts);
      if (msg.open) set.add(pos); else set.delete(pos);
      s.openPosts = ALL_POSTS.filter((id) => set.has(id));
      settingsChanged();
      return done(`Pos ${pos} ${msg.open ? 'dibuka' : 'ditutup'}.`);
    }
    case 'set-posts': {
      const list = Array.isArray(msg.posts) ? msg.posts.map(Number) : [];
      s.openPosts = ALL_POSTS.filter((id) => list.includes(id));
      settingsChanged();
      return done('Akses pos diperbarui.');
    }
    case 'announce': {
      s.announcement = cleanText(msg.text, 280);
      settingsChanged();
      if (s.announcement) toPlayers({ type: 'announce', text: s.announcement, at: now() });
      return done(s.announcement ? 'Pengumuman dikirim.' : 'Pengumuman dihapus.');
    }
    case 'teleport': {
      const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
      const point = WORLD.clamp(num(msg.x, WORLD.spawn.x), num(msg.y, WORLD.spawn.y));
      const list = msg.playerId === 'all' ? [...onlineIds()].map((id) => db.players[id]).filter(Boolean) : target ? [target] : [];
      list.forEach((p, i) => {
        const offset = list.length > 1 ? { x: Math.cos(i * 2.4) * (12 + i * 3), y: Math.sin(i * 2.4) * (12 + i * 3) } : { x: 0, y: 0 };
        const c = WORLD.clamp(point.x + offset.x, point.y + offset.y);
        p.x = c.x; p.y = c.y;
        socketsOf(p.id).forEach((sock) => send(sock, { type: 'teleport', x: p.x, y: p.y }));
      });
      positionsDirty = true;
      adminDirty = true;
      return done(list.length > 1 ? `${list.length} pemain dipindahkan.` : list.length ? `${list[0].alias} dipindahkan.` : 'Tidak ada pemain daring.');
    }
    case 'mute':
      if (!needTarget()) return;
      target.muted = Boolean(msg.value);
      socketsOf(target.id).forEach((sock) => send(sock, { type: 'muted', value: target.muted }));
      adminDirty = true; scheduleSave();
      return done(`${target.alias} ${target.muted ? 'dibisukan' : 'boleh mengobrol lagi'}.`);
    case 'kick':
      if (!needTarget()) return;
      target.blocked = true;
      kickSockets(target.id, 'Kamu dikeluarkan dari sesi oleh guru.');
      adminDirty = true; boardDirty = true; scheduleSave();
      return done(`${target.alias} dikeluarkan.`);
    case 'unblock':
      if (!needTarget()) return;
      target.blocked = false;
      adminDirty = true; scheduleSave();
      return done(`${target.alias} boleh bergabung kembali.`);
    case 'reset-password': {
      if (!needTarget()) return;
      const pw = tempPassword();
      target.passHash = hashPassword(pw);
      target.sessions = [];
      kickSockets(target.id, 'Kata sandimu diatur ulang oleh guru. Masuk lagi dengan kata sandi baru.');
      target.blocked = false;
      adminDirty = true; scheduleSave();
      return send(ws, { type: 'admin-password', alias: target.alias, password: pw });
    }
    case 'set-class-code':
      s.classCode = cleanText(msg.code, 24);
      adminDirty = true; scheduleSave();
      return done(s.classCode ? `Kode kelas diatur: ${s.classCode}. Pendaftaran baru wajib memakai kode ini.` : 'Kode kelas dihapus. Pendaftaran terbuka.');
    case 'reset':
      if (!needTarget()) return;
      target.progress = null; target.progressUpdatedAt = null; target.score = 0; target.seals = 0; target.finishedAt = null; target.flags = [];
      target.wardrobe = null; // poin yang dipakai berbelanja ikut hilang, jadi lemari dikosongkan
      target.pjbl = null; // pilihan & refleksi PjBL pribadi ikut diatur ulang (data kelompok milik regu tetap)
      target.rpg = null; // statistik event bos (XP); kepingan & pulau jelajah milik perangkat tetap
      target.kampung = null; // tas bahan, resep, dan quest warga
      socketsOf(target.id).forEach((sock) => { send(sock, { type: 'reset', message: 'Guru mengatur ulang progresmu.' }); sendKeys(sock, target); sendWardrobe(sock, target); send(sock, { type: 'pjbl', ...pjblView(target) }); });
      broadcast({ type: 'player-outfit', id: target.id, wear: wardrobeOf(target).wear }, (c) => c.role === 'player' && c.playerId !== target.id);
      socketsOf(target.id).forEach((sock) => sendKampung(sock, target));
      refreshRpg(target, true);
      adminDirty = true; boardDirty = true; scheduleSave();
      return done(`Progres ${target.alias} diatur ulang.`);
    case 'delete':
      if (!needTarget()) return;
      kickSockets(target.id, 'Data penjelajahmu dihapus oleh guru.');
      leaveTeam(target.id);
      db.dms = dmList().filter((e) => e.from !== target.id && e.to !== target.id); // pesan pribadinya ikut dihapus
      delete db.players[target.id];
      toPlayers({ type: 'player-leave', id: target.id });
      adminDirty = true; boardDirty = true; scheduleSave();
      return done(`${target.alias} dihapus dari data kelas.`);
    case 'message':
      if (!needTarget()) return;
      socketsOf(target.id).forEach((sock) => send(sock, { type: 'announce', text: cleanText(msg.text, 280), at: now(), private: true }));
      return done(`Pesan terkirim ke ${target.alias}.`);
    case 'clear-chat':
      db.chat = [];
      broadcast({ type: 'chat-cleared' }, (c) => c.role === 'player' || c.role === 'admin');
      scheduleSave();
      return done('Obrolan dibersihkan.');
    case 'delete-chat': {
      db.chat = db.chat.filter((e) => e.id !== msg.id);
      broadcast({ type: 'chat-deleted', id: msg.id }, (c) => c.role === 'player' || c.role === 'admin');
      scheduleSave();
      return done('Pesan dihapus.');
    }
    case 'detail':
      if (!needTarget()) return;
      return send(ws, { type: 'admin-detail', player: { ...adminPlayer(target, onlineIds()), progress: target.progress, pjblDetail: pjblView(target), rekap: buildRekap([target]) } });
    case 'pjbl-rubric': {
      // Guru mengisi rubrik prototype POS 6 (skor 1–4 per aspek) untuk kelompok siswa ini.
      if (!needTarget()) return;
      const aspect = PJBL.data.pos6.rubric.find((r) => r.id === msg.aspect);
      const value = Number(msg.value);
      if (!aspect || !(value === 0 || (Number.isInteger(value) && value >= 1 && value <= 4))) return send(ws, { type: 'admin-error', message: 'Skor rubrik harus 1–4.' });
      const group = pjblGroup(target);
      if (value === 0) delete group.rubric[aspect.id]; else group.rubric[aspect.id] = value;
      pjblChanged(target);
      return done(`Rubrik “${aspect.name}” untuk ${teamOf(target) ? `regu ${target.team}` : target.alias} diatur ke ${value || 'otomatis'}.`);
    }
    case 'team-dissolve': {
      const team = db.teams[String(msg.code || '')];
      if (!team) return send(ws, { type: 'admin-error', message: 'Regu tidak ditemukan.' });
      [...team.members].forEach((id) => leaveTeam(id));
      delete db.teams[team.code];
      adminDirty = true; scheduleSave();
      return done(`Regu ${team.code} dibubarkan. Progres anggota tetap tersimpan.`);
    }
    case 'rekap':
      // Rekap Jawaban Siswa: ringkasan nilai, jawaban per soal + kunci, tulisan, dan analisis butir soal.
      return send(ws, { type: 'admin-rekap', rekap: buildRekap() });
    case 'export':
      return send(ws, { type: 'admin-export', data: { exportedAt: now(), game: 'NUTRANTARA', settings: db.settings, players: Object.values(db.players).map(({ tokenHash, aliasKey, passHash, sessions, ...rest }) => rest), teams: Object.values(db.teams), chat: db.chat, dms: dmList(), audit: db.audit || [] } });
    default:
      return send(ws, { type: 'admin-error', message: 'Perintah tidak dikenal.' });
  }
}

// ---------- HTTP statis ----------

const STATIC = {
  '/': 'index.html', '/index.html': 'index.html', '/play': 'play.html', '/play.html': 'play.html', '/admin': 'admin.html', '/admin.html': 'admin.html',
  '/styles.css': 'styles.css', '/admin.css': 'admin.css', '/landing.css': 'landing.css',
  '/missions.js': 'missions.js', '/world-data.js': 'world-data.js', '/net.js': 'net.js', '/team.js': 'team.js', '/game.js': 'game.js', '/world.js': 'world.js', '/admin.js': 'admin.js', '/admin-rekap.js': 'admin-rekap.js', '/xlsx.js': 'xlsx.js',
  '/characters.js': 'characters.js', '/world3d.js': 'world3d.js', '/landing.js': 'landing.js', '/peta3d.js': 'peta3d.js',
  '/app.js': 'app.js', '/app.css': 'app.css', '/quest.js': 'quest.js', '/fx.js': 'fx.js', '/culture.js': 'culture.js', '/lab.js': 'lab.js', '/absorb.js': 'absorb.js', '/causal.js': 'causal.js', '/claims.js': 'claims.js', '/archive.js': 'archive.js', '/theme.css': 'theme.css',
  '/map-art.js': 'map-art.js', '/island-data.js': 'island-data.js', '/islands.js': 'islands.js', '/sky.js': 'sky.js', '/region.js': 'region.js', '/terrain.js': 'terrain.js', '/landmarks.js': 'landmarks.js', '/weather.js': 'weather.js', '/shop-data.js': 'shop-data.js', '/fashion.js': 'fashion.js', '/shop.js': 'shop.js', '/pjbl-data.js': 'pjbl-data.js', '/pjbl-core.js': 'pjbl-core.js', '/pjbl.js': 'pjbl.js', '/rpg-data.js': 'rpg-data.js', '/rpg.js': 'rpg.js', '/boss3d.js': 'boss3d.js', '/kampung-data.js': 'kampung-data.js', '/kampung-core.js': 'kampung-core.js', '/kampung.js': 'kampung.js', '/social.js': 'social.js', '/kampung3d.js': 'kampung3d.js', '/music-data.js': 'music-data.js', '/music.js': 'music.js', '/assets/peta-nusantara.webp': 'assets/peta-nusantara.webp', '/assets/peta-nusantara-960.webp': 'assets/peta-nusantara-960.webp',
  '/splash.js': 'splash.js', '/assets/layar-muat.webp': 'assets/layar-muat.webp', '/assets/layar-muat-960.webp': 'assets/layar-muat-960.webp',
  '/vendor/three/three.module.min.js': 'vendor/three/three.module.min.js'
};
const IMMUTABLE = new Set(['vendor/three/three.module.min.js']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'"
};

/** /missions.js tanpa kunci (dibuat sekali saat server mulai), dikompres gzip bila peramban mendukung. */
function serveMissions(req, res) {
  const head = { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache', ETag: PUBLIC_MISSIONS.etag, Vary: 'Accept-Encoding', ...SECURITY_HEADERS };
  if (req.headers['if-none-match'] === PUBLIC_MISSIONS.etag) { res.writeHead(304, head); return res.end(); }
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  res.writeHead(200, { ...head, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  return res.end(gz ? PUBLIC_MISSIONS.gzip : PUBLIC_MISSIONS.body);
}

const authAttempts = new Map(); // ip -> { count, reset }
function authLimited(ip) {
  const t = Date.now();
  const rec = authAttempts.get(ip) || { count: 0, reset: t + 60000 };
  if (t > rec.reset) { rec.count = 0; rec.reset = t + 60000; }
  rec.count += 1;
  authAttempts.set(ip, rec);
  return rec.count > 12;
}

// Di balik satu proksi tepercaya (Render), IP asli ditambahkan proksi di ujung KANAN X-Forwarded-For.
// Entri di kiri ditulis klien sendiri, jadi tidak boleh dipakai untuk pembatas laju.
function clientIp(req) {
  const xff = TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean) : [];
  return xff.length ? xff[xff.length - 1] : req.socket.remoteAddress;
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 4096) { req.destroy(); resolve(null); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

const bearer = (req) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

async function handleApi(req, res, url) {
  const route = url.pathname;
  if (route === '/api/status' && req.method === 'GET') {
    return json(res, 200, { ok: true, needsClassCode: Boolean(db.settings.classCode), online: onlineIds().size });
  }
  if (route === '/api/me' && req.method === 'GET') {
    const p = playerBySession(bearer(req));
    return p ? json(res, 200, { user: accountView(p) }) : json(res, 401, { error: 'Sesi berakhir. Silakan masuk lagi.' });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak didukung.' });
  if (!String(req.headers['content-type'] || '').includes('application/json')) return json(res, 415, { error: 'Format harus JSON.' });

  if (route === '/api/logout') {
    const token = bearer(req);
    const p = playerBySession(token);
    if (p) { const h = sha256(token); p.sessions = p.sessions.filter((x) => x.hash !== h); scheduleSave(); }
    return json(res, 200, { ok: true });
  }

  if (route !== '/api/register' && route !== '/api/login') return json(res, 404, { error: 'Tidak ditemukan.' });
  if (authLimited(clientIp(req))) return json(res, 429, { error: 'Terlalu banyak percobaan. Tunggu satu menit.' });
  const body = await readJson(req);
  if (!body) return json(res, 400, { error: 'Data tidak valid.' });
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const key = username.toLocaleLowerCase('id');

  if (route === '/api/register') {
    if (!USERNAME_RE.test(username)) return json(res, 400, { error: 'Nama pengguna 3–20 karakter: huruf, angka, titik, garis bawah, atau tanda hubung. Jangan pakai nama lengkap.' });
    if (password.length < 6 || password.length > 72) return json(res, 400, { error: password.length > 72 ? 'Kata sandi maksimal 72 karakter.' : 'Kata sandi minimal 6 karakter.' });
    if (db.settings.classCode && String(body.classCode || '').trim().toLocaleLowerCase('id') !== db.settings.classCode.toLocaleLowerCase('id')) return json(res, 403, { error: 'Kode kelas salah. Tanyakan kepada guru.' });
    if (Object.values(db.players).some((p) => p.aliasKey === key)) return json(res, 409, { error: 'Nama pengguna sudah dipakai. Pilih nama lain.' });
    if (Object.keys(db.players).length >= MAX_PLAYERS) return json(res, 403, { error: 'Kelas sudah penuh. Hubungi guru.' });
    const color = PLAYER_COLORS.includes(body.color) ? body.color : PLAYER_COLORS[crypto.randomInt(PLAYER_COLORS.length)];
    const player = {
      id: newId(), alias: username, aliasKey: key, passHash: hashPassword(password), sessions: [], color,
      x: WORLD.spawn.x, y: WORLD.spawn.y, zone: 'lobby',
      createdAt: now(), lastSeen: now(), progress: null, progressUpdatedAt: null, score: 0, seals: 0, flags: [], muted: false, blocked: false
    };
    db.players[player.id] = player;
    const token = issueSession(player);
    adminDirty = true;
    scheduleSave();
    return json(res, 201, { token, user: accountView(player) });
  }

  const player = Object.values(db.players).find((p) => p.aliasKey === key);
  if (!player || !player.passHash || !checkPassword(password, player.passHash)) {
    return json(res, 401, { error: player && !player.passHash ? 'Akun ini belum punya kata sandi. Minta guru mengatur ulang kata sandi.' : 'Nama pengguna atau kata sandi salah.' });
  }
  if (player.blocked) return json(res, 403, { error: 'Akun ini sedang dikeluarkan oleh guru.' });
  const token = issueSession(player);
  scheduleSave();
  return json(res, 200, { token, user: accountView(player) });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((err) => { console.error('[api]', err); json(res, 500, { error: 'Kesalahan server.' }); });
    return;
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...SECURITY_HEADERS });
    return res.end(JSON.stringify({ ok: true, players: onlineIds().size, accounts: Object.keys(db.players).length, storage: storageOk, recovery: dataRecovery, lastSave: saveStats.at ? new Date(saveStats.at).toISOString() : null, saveMs: saveStats.ms, dataBytes: saveStats.bytes, uptime: Math.round(process.uptime()) }));
  }
  if (url.pathname === '/missions.js' && req.method === 'GET') return serveMissions(req, res);
  const file = STATIC[url.pathname];
  if (!file || req.method !== 'GET') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    return res.end('Tidak ditemukan');
  }
  fs.readFile(path.join(ROOT, file), (err, data) => {
    // Berkas di daftar STATIC yang tidak ada di disk (mis. folder assets tidak ikut disalin) = 404, galat lain = 500.
    if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }); return res.end(err.code === 'ENOENT' ? 'Tidak ditemukan' : 'Gagal membaca berkas'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': IMMUTABLE.has(file) ? 'public, max-age=604800' : 'no-cache', ...SECURITY_HEADERS });
    res.end(data);
  });
});

// ---------- WebSocket ----------

/** Meneruskan pesan WebSocket ke penangannya sesuai peran koneksi. */
function routeMessage(ws, conn, msg) {
  if (msg.type === 'join') return handleJoin(ws, conn, msg);
  if (msg.type === 'admin-auth') return handleAdminAuth(ws, conn, msg);
  if (conn.role === 'player') {
    if (msg.type === 'move') return handleMove(conn, msg);
    if (msg.type === 'progress') return handleProgress(ws, conn, msg);
    if (msg.type === 'grade') return handleGrade(ws, conn, msg);
    if (msg.type === 'travel') return handleTravel(ws, conn, msg);
    if (msg.type === 'mount') return handleMount(ws, conn, msg);
    if (msg.type === 'chat') return handleChat(ws, conn, msg);
    if (msg.type === 'zone') return handleZone(conn, msg);
    if (msg.type === 'spawn') return handleSpawn(ws, conn, msg);
    if (msg.type === 'emote') return handleEmote(conn, msg);
    if (msg.type === 'shop') return handleShop(ws, conn, msg);
    if (msg.type === 'pjbl') return handlePjbl(ws, conn, msg);
    if (msg.type === 'party') return handleParty(ws, conn, msg);
    if (msg.type === 'team-op') return handleTeamOp(ws, conn, msg);
    if (msg.type === 'team-vote') return handleTeamVote(ws, conn, msg);
    if (msg.type === 'explore') return handleExplore(ws, conn, msg);
    if (msg.type === 'boss') return handleBoss(ws, conn, msg);
    if (msg.type === 'kampung') return handleKampung(ws, conn, msg);
    if (msg.type === 'social') return handleSocial(ws, conn, msg);
    if (msg.type === 'duel') return handleDuel(ws, conn, msg);
    if (msg.type === 'ping') return send(ws, { type: 'pong' });
  }
  if (conn.role === 'admin') {
    if (msg.type === 'admin') return handleAdmin(ws, msg, conn);
    if (msg.type === 'admin-refresh') return send(ws, adminSnapshot());
  }
  return undefined;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });

// Jatah pesan terisi 4 per 100 ms, jadi setelah 1 detik progres yang dikirim ulang pasti diterima.
const PROGRESS_RETRY_MS = 1000;
const PROGRESS_PREFIX = Buffer.from('{"type":"progress"');
/** Cek murah tanpa JSON.parse: net.js selalu menulis `type` sebagai kunci pertama pesan progres. */
const isProgressRaw = (raw) => Buffer.isBuffer(raw) && raw.length >= PROGRESS_PREFIX.length && raw.subarray(0, PROGRESS_PREFIX.length).equals(PROGRESS_PREFIX);

wss.on('connection', (ws, req) => {
  const conn = { role: null, playerId: null, ip: clientIp(req), alive: true, budget: 40 };
  conns.set(ws, conn);
  ws.on('pong', () => { conn.alive = true; });

  ws.on('message', (raw) => {
    // Pembatas laju sederhana: maksimal ~40 pesan per detik.
    if (--conn.budget < 0) {
      // Progres yang dibuang tidak boleh hilang diam-diam: klien diberi tahu (paling banyak 2×/detik)
      // dan mengirim ulang progres terakhirnya setelah jatah pesan terisi lagi.
      if (conn.role === 'player' && isProgressRaw(raw) && Date.now() - (conn.nackAt || 0) >= 500) {
        conn.nackAt = Date.now();
        send(ws, { type: 'progress-nack', retryMs: PROGRESS_RETRY_MS });
      }
      return;
    }
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    // Galat di satu penangan hanya menggagalkan pesan itu, tidak mematikan server untuk seluruh kelas.
    try { routeMessage(ws, conn, msg); } catch (err) { console.error(`[ws] galat saat memproses "${msg.type}":`, err && err.stack ? err.stack : err); }
  });

  ws.on('close', () => {
    conns.delete(ws);
    if (conn.role === 'player' && conn.playerId) {
      const p = db.players[conn.playerId];
      if (p) p.lastSeen = now();
      if (!onlineIds().has(conn.playerId)) { toPlayers({ type: 'player-leave', id: conn.playerId }); if (p && teamOf(p)) teamChanged(p.team); duelDisconnect(conn.playerId); }
      adminDirty = true;
      boardDirty = true;
      scheduleSave();
    }
  });
});

// Siaran posisi per wilayah: tiap 100 ms seorang pemain hanya menerima posisi pemain di dunia dalam radius
// NEAR_UNITS (400 m, lebih jauh dari kabut 330 m) dan teman satu regunya. Daftar lengkap dikirim ke semua
// pemain setiap 2 detik (untuk peta mini besar dan papan nama), dan ke guru setiap 100 ms.
// Ringkasan admin 1×/detik, heartbeat 30 detik.
const NEAR_UNITS = 4000; // 1 unit = 0,1 m
const FULL_EVERY = 20; // × 100 ms
let positionTick = 0;
let farDirty = false;
setInterval(() => {
  for (const c of conns.values()) c.budget = Math.min(40, c.budget + 4);
  positionTick += 1;
  if (positionsDirty) farDirty = true;
  const full = farDirty && positionTick % FULL_EVERY === 0;
  if (!positionsDirty && !full) return;
  positionsDirty = false;
  const online = [...onlineIds()].map((id) => db.players[id]).filter(Boolean);
  const entry = (p) => [p.id, Math.round(p.x), Math.round(p.y), p.seals, p.activePos || 0, p.h || 0, p.zone === 'world' ? 1 : 0, p.level || 1];
  const list = online.map(entry);
  toAdmins({ type: 'positions', list });
  if (full) { farDirty = false; return toPlayers({ type: 'positions', list }); }
  const near = (a, b) => a === b || sameTeam(a, b) || (a.zone === 'world' && b.zone === 'world' && Math.hypot(a.x - b.x, a.y - b.y) <= NEAR_UNITS);
  for (const [ws, c] of conns) {
    if (c.role !== 'player' || ws.readyState !== 1) continue;
    const me = db.players[c.playerId];
    if (!me) continue;
    const mine = online.filter((p) => near(me, p)).map(entry);
    if (mine.length) ws.send(JSON.stringify({ type: 'positions', list: mine }));
  }
}, 100);

// Event bos: waktu habis, bersihkan hasil setelah 20 detik, dan siarkan status paling banyak 4×/detik.
setInterval(() => {
  if (boss && boss.state === 'active' && Date.now() >= boss.endsAt) endBoss('lost');
  if (boss && boss.state !== 'active' && Date.now() - boss.endedAt > 20000) { boss = null; bossAsk.clear(); bossDirty = true; }
  if (bossDirty) { bossDirty = false; broadcast({ type: 'boss', boss: bossPublic() }, (c) => c.role === 'player' || c.role === 'admin'); }
}, 250);

setInterval(() => {
  if (boardDirty) { boardDirty = false; toPlayers({ type: 'leaderboard', leaderboard: leaderboard() }); adminDirty = true; }
  if (adminDirty) { adminDirty = false; toAdmins(adminSnapshot()); }
}, 1000);

setInterval(() => {
  for (const [ws, c] of conns) {
    if (!c.alive) { ws.terminate(); continue; }
    c.alive = false;
    ws.ping();
  }
  // Catatan pembatas laju yang sudah kedaluwarsa dibuang agar memori tidak terus bertambah per IP.
  const t = Date.now();
  for (const [ip, r] of failedLogins) if (r.until < t && t - (r.at || 0) > 10 * 60000) failedLogins.delete(ip);
  for (const [ip, r] of authAttempts) if (r.reset < t) authAttempts.delete(ip);
}, 30000);

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

server.listen(PORT, () => {
  console.log('\n  NUTRANTARA — server kelas aktif');
  console.log(`  Beranda : http://localhost:${PORT}`);
  console.log(`  Pemain  : http://localhost:${PORT}/play`);
  lanAddresses().forEach((ip) => console.log(`            http://${ip}:${PORT}/play   (bagikan ke siswa di jaringan yang sama)`));
  console.log(`  Admin   : http://localhost:${PORT}/admin`);
  console.log(`  PIN     : ${PRODUCTION ? '(dari NUTRANTARA_ADMIN_PIN, tidak ditampilkan)' : ADMIN_PIN}${PRODUCTION ? '' : process.env.NUTRANTARA_ADMIN_PIN ? ' (dari NUTRANTARA_ADMIN_PIN)' : ' (acak — atur NUTRANTARA_ADMIN_PIN agar tetap)'}`);
  console.log(`  Data    : ${DATA_FILE}${storageOk ? '' : '  ⚠ TIDAK BISA DITULIS: progres tidak akan tersimpan'}`);
  console.log(`  Cadangan: ${BACKUP_DIR} (tiap 30 menit, ${BACKUP_KEEP} terakhir)${dataRecovery ? `  ⚠ classroom.json rusak, data ${dataRecovery === 'backup' ? 'dipulihkan dari cadangan' : 'dimulai kosong'}` : ''}\n`);
});

function shutdown() {
  flushDb();
  backupDb();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server, validateProgress };
