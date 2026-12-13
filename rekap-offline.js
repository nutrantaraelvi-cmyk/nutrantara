/*
 * NUTRANTARA — Rekap offline guru (sejak 2.3), untuk kelas yang bermain dari hosting statis tanpa server.
 * Guru memasukkan berkas hasil siswa (JSON dari game.js `resultFile`, atau .zip unduhan folder Google Drive).
 * Setiap berkas dinilai ulang di sini dengan aturan server (nilai-core.js validateProgress + kunci missions.js),
 * lalu disusun dengan rekap-core.js seperti `buildRekap` di server.js. Tampilan, Excel, CSV, cetak, dan PDF Menu
 * Juara memakai admin-rekap.js apa adanya: skrip ini menyediakan window.NutraAdmin tiruan (command 'rekap' →
 * event `nutra:admin` berisi `admin-rekap`). Dimuat SEBELUM admin-rekap.js.
 * Halaman ini tidak ada di STATIC server kelas: di sana missions.js disajikan tanpa kunci, dan rekap sudah ada.
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const MISSIONS = window.NUTRANTARA_MISSIONS || [];
  const NILAI = window.NUTRANTARA_NILAI;
  const PJ = window.NUTRANTARA_PJBL_CORE;
  const RPG = window.NUTRANTARA_RPG;
  const KD = window.NUTRANTARA_KAMPUNG;
  const KC = window.NUTRANTARA_KAMPUNG_CORE;
  const SHOP = window.NUTRANTARA_SHOP;
  const REKAP = window.NUTRANTARA_REKAP;
  const STORE = 'nutrantara-rekap-offline-v1';
  const MAX_FILE = 2 * 1024 * 1024; // satu berkas hasil ±10–60 KB
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clone = (v) => JSON.parse(JSON.stringify(v));

  let toastTimer;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
  }
  function showError(msg) {
    const el = $('#ro-error');
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  // Di server kelas, missions.js disajikan tanpa kunci: penilaian ulang di sini tidak mungkin.
  const hasKeys = MISSIONS.length > 0 && MISSIONS.every(
    (m) => m.type !== 'analysis' || (m.challenges || []).every((d) => d.correct !== undefined)
  );
  const ready = Boolean(hasKeys && NILAI && PJ && RPG && KC && REKAP && SHOP);

  // ---------- Simpanan berkas di peramban guru ----------
  /** files: Map(kunci alias → berkas mentah) */
  const files = new Map();
  const keyOf = (f) => String(f.alias || '').toLocaleLowerCase('id').trim();
  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify([...files.values()])); } catch {
      toast('Penyimpanan peramban penuh: berkas tetap dipakai, tetapi harus dimuat ulang bila halaman ditutup.');
    }
  }
  function restore() {
    try {
      const list = JSON.parse(localStorage.getItem(STORE));
      (Array.isArray(list) ? list : []).forEach((f) => { if (isObj(f) && keyOf(f)) files.set(keyOf(f), f); });
    } catch { /* abaikan */ }
  }

  // ---------- Membaca .zip (unduhan folder Google Drive) ----------
  // Pembaca ZIP kecil: direktori pusat → entri .json, metode 0 (stored) atau 8 (deflate, lewat DecompressionStream).
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Peramban ini tidak bisa membuka .zip. Ekstrak dulu, lalu pilih berkas .json-nya.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function readZip(buf) {
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i -= 1) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Berkas .zip rusak atau bukan .zip.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [];
    const dec = new TextDecoder();
    for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n += 1) {
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (!/\.json$/i.test(name) || csize > MAX_FILE) continue;
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + csize);
      if (method === 0) out.push({ name, text: dec.decode(data) });
      else if (method === 8) out.push({ name, text: dec.decode(await inflateRaw(data)) });
    }
    return out;
  }

  // ---------- Menambah berkas ----------
  async function addFiles(list) {
    showError('');
    const texts = [];
    const skipped = [];
    for (const f of list) {
      try {
        if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
          (await readZip(await f.arrayBuffer())).forEach((x) => texts.push(x));
        } else if (/\.json$/i.test(f.name) || f.type === 'application/json') {
          if (f.size > MAX_FILE) skipped.push(`${f.name} (terlalu besar)`);
          else texts.push({ name: f.name, text: await f.text() });
        } else skipped.push(`${f.name} (bukan .json/.zip; PDF kartu menu tidak perlu dimasukkan)`);
      } catch (err) {
        skipped.push(`${f.name} (${err.message || 'tidak bisa dibaca'})`);
      }
    }
    let added = 0;
    let replaced = 0;
    let same = 0;
    texts.forEach(({ name, text }) => {
      let file = null;
      try { file = JSON.parse(text); } catch { file = null; }
      if (!isObj(file) || file.game !== 'NUTRANTARA') { skipped.push(`${name} (bukan berkas NUTRANTARA)`); return; }
      if (!isObj(file.progress)) { skipped.push(`${name} (Paspor lama tanpa data progres: minta siswa mengunduh berkas hasil yang baru)`); return; }
      const key = keyOf(file);
      if (!key) { skipped.push(`${name} (tanpa nama penjelajah)`); return; }
      const old = files.get(key);
      // Satu berkas per alias: yang diunduh paling akhir dipakai.
      if (old && String(old.exportedAt || '') > String(file.exportedAt || '')) { skipped.push(`${name} (versi lebih lama dari berkas ${file.alias} yang sudah ada)`); return; }
      if (old && old.exportedAt === file.exportedAt && old.seal === file.seal) { same += 1; return; }
      if (old) replaced += 1; else added += 1;
      files.set(key, file);
    });
    persist();
    renderFiles();
    rebuild();
    const parts = [`${added} berkas baru`];
    if (replaced) parts.push(`${replaced} diganti versi lebih baru`);
    if (same) parts.push(`${same} sudah ada`);
    toast(`${parts.join(', ')} · total ${files.size} siswa.`);
    if (skipped.length) showError(`Dilewati: ${skipped.join(' · ')}`);
  }

  // ---------- Penilaian ulang satu berkas ----------
  const ownedCount = (w) => (isObj(w) && Array.isArray(w.owned)
      ? new Set(w.owned.filter((id) => { const it = SHOP.byId(id); return it && !it.bawaan; })).size
      : 0);
  const intList = (v) => (Array.isArray(v) ? [...new Set(v.filter(Number.isInteger))] : []);

  function grade(file) {
    const progress = clone(file.progress);
    const res = NILAI.validateProgress(progress, MISSIONS);
    const flags = res.flags.slice();
    let segel = 'tanpa';
    if (typeof file.seal === 'string') {
      segel = NILAI.fileSeal(file) === file.seal ? 'utuh' : 'diubah';
      if (segel === 'diubah') flags.unshift('⚠ Berkas diubah setelah diunduh (segel tidak cocok)');
    } else flags.unshift('Berkas tanpa segel');
    const claim = isObj(file.ringkasan) ? Number(file.ringkasan.score) : Number(file.score);
    if (Number.isFinite(claim) && claim !== res.score) flags.push(`⚠ Skor tertulis di berkas ${claim}, hasil hitung ulang ${res.score}`);
    const pj = isObj(file.pjbl) ? file.pjbl : {};
    const mine = PJ.normMine(pj.mine);
    const group = PJ.normGroup(pj.group);
    const kampung = KC.norm(file.kampung);
    const ex = isObj(file.explore) ? file.explore : {};
    let rpg = { level: 1, xp: 0 };
    try {
      rpg = RPG.compute(RPG.factsFrom(progress, {
        shards: intList(ex.shards).length, islands: intList(ex.islands).length, owned: ownedCount(file.wardrobe),
        pjbl: PJ.summary(group, mine).total, ...KC.facts(kampung)
      }));
    } catch { /* level tetap 1 */ }
    const posts = isObj(progress.posts) ? progress.posts : {};
    const sealedAt = MISSIONS.map((m) => posts[m.id] && posts[m.id].sealed && posts[m.id].sealedAt).filter(Boolean).sort();
    return {
      segel, claim,
      player: {
        id: `f:${keyOf(file)}`, alias: String(file.alias || '').slice(0, 40), team: '', online: false,
        lastSeen: String(file.exportedAt || ''), createdAt: '', finishedAt: res.seals >= MISSIONS.length ? sealedAt[sealedAt.length - 1] || null : null,
        score: res.score, seals: res.seals, level: rpg.level || 1, xp: rpg.xp || 0, flags, progress, sharedPosts: [],
        pjblMine: mine, pjblGroup: group, kampung, rpg: {}
      }
    };
  }

  let graded = [];
  function rebuild() {
    graded = [...files.values()].map((f) => {
      try { return { file: f, ...grade(f) }; } catch (err) {
        console.error(err);
        return { file: f, error: true };
      }
    });
  }

  // ---------- Daftar berkas ----------
  const stamp = (iso) => {
    const d = new Date(iso);
    if (!iso || Number.isNaN(d.getTime())) return '—';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const SEGEL = { utuh: '✓ utuh', diubah: '⚠ diubah', tanpa: '— tanpa segel' };
  function renderFiles() {
    $('#ro-count').textContent = files.size ? `${files.size} SISWA` : 'BELUM ADA BERKAS';
    $('#ro-clear').disabled = !files.size;
    const rows = graded.slice().sort((a, b) => String(a.file.alias).localeCompare(String(b.file.alias), 'id'));
    $('#ro-table').innerHTML = rows.length ? `<thead><tr><th>Penjelajah</th><th>Diunduh</th><th>Segel berkas</th><th>Skor dihitung ulang</th><th>Skor di berkas</th><th>Segel pos</th><th>Catatan</th><th><span class="sr-only">Aksi</span></th></tr></thead><tbody>${rows.map((g) => {
      if (g.error) return `<tr><td>${esc(g.file.alias)}</td><td colspan="6">⚠ Berkas tidak bisa dinilai (rusak)</td><td><button type="button" class="button button-secondary admin-small" data-ro-del="${esc(keyOf(g.file))}">Hapus</button></td></tr>`;
      const p = g.player;
      const notes = p.flags.filter((x) => x !== 'Berkas tanpa segel');
      return `<tr><td><b>${esc(p.alias)}</b></td><td>${esc(stamp(g.file.exportedAt))}</td><td>${esc(SEGEL[g.segel])}</td><td>${p.score}</td><td>${Number.isFinite(g.claim) ? (g.claim === p.score ? `${g.claim} ✓` : `${g.claim} ⚠`) : '—'}</td><td>${p.seals}/${MISSIONS.length}</td><td>${notes.length ? esc(notes.join(' · ')) : '—'}</td><td><button type="button" class="button button-secondary admin-small" data-ro-del="${esc(keyOf(g.file))}" aria-label="Hapus berkas ${esc(p.alias)}">Hapus</button></td></tr>`;
    }).join('')}</tbody>` : '';
  }

  // ---------- Jembatan ke admin-rekap.js ----------
  function emitRekap() {
    if (!ready) return;
    const rekap = REKAP.build(
      {
        at: new Date().toISOString(),
        classCode: $('#ro-kelas').value.trim(),
        players: graded.filter((g) => !g.error).map((g) => g.player),
        bossStats: {}
      },
      {
        missions: MISSIONS,
        pjbl: PJ,
        kampung: KD,
        boss: [],
        defsFor: (m, post) => NILAI.challengesFor(m, { ...post }, []),
        points: NILAI.awardForAttempt(1),
        seal: NILAI.SEAL_POINTS
      }
    );
    window.dispatchEvent(new CustomEvent('nutra:admin', { detail: { type: 'admin-rekap', rekap } }));
  }
  window.NutraAdmin = {
    isAuthed: () => ready,
    toast,
    command(type) {
      if (type !== 'rekap') return;
      try { emitRekap(); } catch (err) {
        console.error(err);
        toast('Rekap gagal disusun. Periksa berkas yang bertanda ⚠.');
        window.dispatchEvent(new CustomEvent('nutra:admin', { detail: { type: 'admin-error' } }));
      }
    }
  };
  const refreshRekap = () => window.NutraAdmin.command('rekap');

  // ---------- Peristiwa ----------
  $('#ro-pick').addEventListener('click', () => { $('#ro-file').value = ''; $('#ro-file').click(); });
  $('#ro-file').addEventListener('change', (e) => addFiles([...e.target.files]).then(refreshRekap));
  const drop = $('#ro-drop');
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) drop.classList.remove('is-over'); }));
  document.addEventListener('drop', (e) => {
    const list = e.dataTransfer && e.dataTransfer.files ? [...e.dataTransfer.files] : [];
    if (list.length) addFiles(list).then(refreshRekap);
  });
  $('#ro-table').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ro-del]');
    if (!b) return;
    files.delete(b.dataset.roDel);
    persist();
    rebuild();
    renderFiles();
    refreshRekap();
  });
  $('#ro-clear').addEventListener('click', () => {
    if (!window.confirm(`Hapus ${files.size} berkas siswa dari peramban ini? Berkas asli di Drive/unduhan tidak ikut terhapus.`)) return;
    files.clear();
    try { localStorage.removeItem(STORE); } catch { /* abaikan */ }
    rebuild();
    renderFiles();
    refreshRekap();
  });
  $('#ro-kelas').addEventListener('change', refreshRekap);

  if (!ready) {
    showError(hasKeys
      ? 'Sebagian skrip gagal dimuat. Muat ulang halaman.'
      : 'Halaman ini dibuka dari server kelas, yang menyembunyikan kunci jawaban. Di server kelas pakai Rekap Nilai di panel guru (/admin). Rekap offline hanya untuk hosting statis atau berkas lokal.');
    $('#ro-pick').disabled = true;
  }
  restore();
  rebuild();
  renderFiles();
})();
