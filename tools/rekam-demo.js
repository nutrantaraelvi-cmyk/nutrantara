'use strict';
/*
 * Perekam video demo gameplay NUTRANTARA dari awal hingga tamat (alat pengembang, tidak ikut dikirim ke siswa).
 * Alur: layar muat → beranda → Tujuan Pembelajaran → daftar akun → lobi → pilih map → Pos 1–5 (terminal bukti,
 * misi khas, Papan Laporan, Altar Segel) → Pos 6 Dapur Juara → Rapor → Panggung presentasi → Prestasi → Paspor.
 * Peramban Chrome/Edge dikendalikan lewat Chrome DevTools Protocol (paket `ws`), gambar direkam dengan
 * Page.startScreencast, musik gamelan dirender luring lewat NutraMusic.renderTheme, lalu digabung ffmpeg menjadi MP4.
 *
 * Jalankan: node tools/rekam-demo.js [keluaran.mp4]
 * Butuh ffmpeg dengan libx264 (env FFMPEG, atau ffmpeg di PATH, atau paket Python imageio-ffmpeg).
 * Env: CHROME_PATH, DEMO_SWIFTSHADER=1 (WebGL lunak bila GPU tanpa kepala tidak tersedia), DEMO_KEEP=1 (simpan bingkai).
 */
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const WebSocket = require('ws');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'docs/demo/gameplay-lengkap.mp4'));
const PORT = 3995;
const BASE = `http://localhost:${PORT}`;
const W = 1280; const H = 720;
const RATE = 44100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toLocaleTimeString('id-ID')}]`, ...a);

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const files = process.platform === 'win32'
    ? ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((v) => (process.env[v] ? [
      path.join(process.env[v], 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env[v], 'Microsoft/Edge/Application/msedge.exe')
    ] : []))
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return files.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
}

function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return 'ffmpeg'; } catch { /* lanjut */ }
  for (const py of ['python', 'python3']) {
    try {
      return execFileSync(py, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim();
    } catch { /* lanjut */ }
  }
  return null;
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 512 * 1024 * 1024 });
    let seq = 0;
    const pending = new Map();
    const listeners = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      } else if (msg.method) listeners.forEach((fn) => fn(msg));
    });
    ws.on('error', reject);
    ws.on('open', () => resolve({
      send: (method, params = {}, sessionId) => new Promise((res, rej) => {
        seq += 1;
        pending.set(seq, { res, rej });
        ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
      on: (fn) => listeners.push(fn),
      close: () => ws.close()
    }));
  });
}

function launchBrowser(exe, profile) {
  const gl = process.env.DEMO_SWIFTSHADER
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=' + (process.platform === 'win32' ? 'd3d11' : 'default')];
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, [
      '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--hide-scrollbars',
      ...gl, `--window-size=${W},${H}`, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => reject(new Error('peramban tidak memberi alamat DevTools')), 20000);
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve({ proc, url: m[1] }); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`peramban berhenti (kode ${code})`)); });
  });
}

// Isian Dapur Juara (data simulasi, bukan saran gizi): per 100 g → energi, protein, serat.
// Kunci jawaban diambil dari missions.js lokal: server kelas menyajikan missions.js tanpa kunci.
const KUNCI = (() => {
  const vm = require('vm');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'missions.js'), 'utf8'), ctx);
  return ctx.window.NUTRANTARA_MISSIONS;
})();
const keysFor = (pos, variant) => {
  const m = KUNCI.find((x) => x.id === pos);
  const list = m.variants ? m.variants[Number.isInteger(variant) ? variant : 0].mission.challenges : m.challenges;
  return list.map((c) => c.correct);
};
const GIZI = {
  jagung: [140, 4.7, 2.9], tempe: [201, 20.8, 1.4], telur: [154, 12.4, 0], kelor: [92, 5.1, 8.2],
  ubi: [123, 1.8, 2.5], pisang: [99, 1.2, 1.9]
};
const GRAM = { jagung: 150, tempe: 75, telur: 55, kelor: 40, ubi: 120, pisang: 90 };

(async () => {
  const exe = findBrowser();
  const ffmpeg = findFfmpeg();
  if (!exe) throw new Error('Chrome/Edge tidak ditemukan (atur CHROME_PATH).');
  if (!ffmpeg) throw new Error('ffmpeg tidak ditemukan (atur FFMPEG atau pasang imageio-ffmpeg).');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrantara-demo-'));
  const frameDir = path.join(work, 'bingkai');
  fs.mkdirSync(frameDir);
  const dataDir = path.join(work, 'data');
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: { ...process.env, PORT: String(PORT), NUTRANTARA_ADMIN_PIN: 'demo-rekam-2468', NUTRANTARA_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  let browser = null; let cdp = null;
  const cleanup = () => {
    try { if (cdp) cdp.close(); } catch { /* abaikan */ }
    try { if (browser) browser.proc.kill(); } catch { /* abaikan */ }
    try { server.kill(); } catch { /* abaikan */ }
  };
  process.on('SIGINT', () => { cleanup(); process.exit(1); });

  try {
    for (let i = 0; i < 60; i += 1) {
      try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* belum siap */ }
      await sleep(250);
    }
    browser = await launchBrowser(exe, path.join(work, 'profil'));
    cdp = await connectCdp(browser.url);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (method, params) => cdp.send(method, params, sessionId);

    // ---------- Perekaman bingkai ----------
    const frames = []; // [berkas, detik epoch]
    let loaded = false;
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Page.loadEventFired') loaded = true;
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails || {};
        log('  galat JS:', (d.exception && d.exception.description || d.text || '').split('\n')[0]);
      }
      if (msg.method === 'Page.screencastFrame') {
        const { data, metadata, sessionId: fsid } = msg.params;
        s('Page.screencastFrameAck', { sessionId: fsid }).catch(() => {});
        const file = path.join(frameDir, `${String(frames.length).padStart(6, '0')}.jpg`);
        frames.push([file, metadata.timestamp || Date.now() / 1000]);
        fs.writeFile(file, Buffer.from(data, 'base64'), () => {});
      }
    });
    await Promise.all(['Runtime.enable', 'Page.enable'].map((m) => s(m)));
    await s('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await s('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: W, maxHeight: H, everyNthFrame: 1 });

    const evaluate = async (expression) => {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`evaluate: ${(r.exceptionDetails.exception || {}).description || r.exceptionDetails.text}`);
      return r.result.value;
    };
    const waitFor = async (expression, ms = 20000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        try { const v = await evaluate(expression); if (v) return v; } catch { /* halaman berganti */ }
        await sleep(200);
      }
      return null;
    };
    const open = async (url) => {
      loaded = false;
      await s('Page.navigate', { url });
      const end = Date.now() + 30000;
      while (!loaded && Date.now() < end) await sleep(100);
    };
    const click = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.click(); return Boolean(e); })()`);
    const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return Boolean(e && !e.hidden && e.getClientRects().length); })()`;
    const key = async (k, code, vk) => {
      for (const type of ['keyDown', 'keyUp']) await s('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk });
    };
    // Mengetik terlihat di layar: fokus, lalu sisipkan teks beberapa huruf sekaligus.
    const typeInto = async (sel, text, step = 3, gap = 28) => {
      await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center', behavior: 'smooth' }); e.focus(); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      for (let i = 0; i < text.length; i += step) {
        await s('Input.insertText', { text: text.slice(i, i + step) });
        await sleep(gap);
      }
    };
    const scrollPage = async (sel, ms = 6000) => {
      await evaluate(`(async () => { const el = ${sel ? `document.querySelector(${JSON.stringify(sel)})` : 'null'};
        const box = el && el.scrollHeight > el.clientHeight + 10 ? el : document.scrollingElement;
        const max = box.scrollHeight - box.clientHeight; const t0 = performance.now();
        await new Promise((done) => { const f = (now) => { const k = Math.min(1, (now - t0) / ${ms});
          box.scrollTop = max * (0.5 - Math.cos(Math.PI * k) / 2); if (k < 1) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
        return true; })()`);
    };

    // Teks keterangan bab di layar (disisipkan ulang setelah tiap navigasi).
    const caption = (title, sub = '') => evaluate(`(() => {
      let c = document.getElementById('demo-cap');
      if (!c) { c = document.createElement('div'); c.id = 'demo-cap';
        c.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;' +
          'background:rgba(28,18,8,.82);color:#fff6e4;border:2px solid #f5b72b;border-radius:14px;padding:8px 18px;' +
          'font:600 17px/1.3 "Baloo 2",system-ui,sans-serif;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.35);transition:opacity .4s;max-width:80vw';
        document.body.append(c); }
      c.innerHTML = '<div style="color:#f5b72b;font-size:19px">' + ${JSON.stringify(title)} + '</div>' +
        (${JSON.stringify(sub)} ? '<div style="font-weight:500;font-size:14px;opacity:.92">' + ${JSON.stringify(sub)} + '</div>' : '');
      c.style.opacity = ${JSON.stringify(title)} ? '1' : '0'; return true; })()`).catch(() => {});

    // Linimasa musik: lagu per adegan + bunyi segel.
    const music = []; const stings = [];
    const scene = (id) => { music.push([id, Date.now() / 1000]); };
    const sting = (name) => stings.push([name, Date.now() / 1000]);

    // ---------- 1. Layar muat & beranda ----------
    log('Layar muat & beranda');
    scene('menu');
    await open(`${BASE}/`);
    await sleep(4500);
    await caption('NUTRANTARA — Demo gameplay lengkap', 'Petualangan biologi sistem pencernaan · Kelas XI');
    await sleep(3000);
    await caption('');
    await click('#splash-start');
    await waitFor('!document.querySelector("#splash")', 5000);
    await sleep(1500);
    await caption('Beranda', 'Peta kepulauan 3D, cerita, dan petunjuk permainan');
    await scrollPage(null, 9000);
    await sleep(1000);
    await evaluate('window.scrollTo({ top: 0, behavior: "smooth" }), true');
    await sleep(1500);

    // ---------- 2. Tujuan Pembelajaran & daftar akun ----------
    log('Tujuan pembelajaran & daftar akun');
    await open(`${BASE}/play.html`);
    await waitFor(visible('#phase-tujuan'));
    await caption('Tujuan Pembelajaran', 'Tampil setiap kali game dibuka');
    await sleep(2500);
    await scrollPage('#phase-tujuan', 4000);
    await sleep(1000);
    await click('#tujuan-next');
    await waitFor(visible('#phase-auth'));
    await caption('Daftar akun', 'Siswa memakai nama samaran, bukan nama lengkap');
    await click('#tab-register');
    await sleep(800);
    await typeInto('#reg-user', 'Penjelajah07', 1, 70);
    await typeInto('#reg-pass', 'gizi-seimbang-2026', 2, 40);
    await typeInto('#reg-pass2', 'gizi-seimbang-2026', 2, 40);
    await evaluate('(() => { const b = document.querySelectorAll("#reg-colors button, #reg-colors input"); if (b[3]) b[3].click(); return true; })()');
    await sleep(1200);
    await evaluate('document.querySelector("#form-register").requestSubmit(), true');
    if (!(await waitFor(visible('#lobby-play'), 20000))) throw new Error('lobi tidak tampil setelah daftar');

    // ---------- 3. Lobi & pilih map ----------
    log('Lobi & pilih map');
    scene('lobi');
    await caption('Lobi', 'Profil penjelajah, regu proyek, Butik, Prestasi, dan teman');
    await sleep(6000);
    await click('#lobby-play');
    scene('peta');
    await waitFor('(() => { const b = document.querySelector("#ov-drop"); return Boolean(b && !b.disabled); })()', 60000);
    await caption('Pilih map', 'Enam pos di kepulauan Nusantara, dibuka berurutan');
    await sleep(6000);
    await click('#ov-drop');
    const mode = await waitFor(`(() => { const w = window.NutraWorld3D;
      if (window.NUTRA_WORLD_MODE === '3d' && w && w.landed && w.mode === 'play') return '3d';
      if (window.NUTRA_WORLD_MODE === '2d') return '2d'; return null; })()`, 90000);
    if (mode !== '3d') throw new Error(`dunia 3D tidak tersedia (mode ${mode}); coba DEMO_SWIFTSHADER=1`);

    // ---------- Pembantu dunia 3D ----------
    const D = 'NutraWorld3D.debug';
    const itemsOf = (pos) => evaluate(`${D}.items.filter((i) => i.pos === ${pos})`);
    const shift = async (down) => s('Input.dispatchKeyEvent', {
      type: down ? 'keyDown' : 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16
    });
    // Berjalan (berlari) ke objek misi; bila jalurnya tersangkut, penjelajah dipindah ke dekat objek.
    const goTo = async (it) => {
      const from = await evaluate(`({ x: ${D}.self.x, z: ${D}.self.z })`);
      const dx = from.x - it.x; const dz = from.z - it.z; const d = Math.hypot(dx, dz) || 1;
      const tx = it.x + (dx / d) * 1.4; const tz = it.z + (dz / d) * 1.4;
      if (d > 2) {
        await shift(true);
        await evaluate(`${D}.walk(${tx}, ${tz}), true`);
        const end = Date.now() + Math.min(20000, 2500 + d * 250);
        while (Date.now() < end && await evaluate(`${D}.walking`)) await sleep(150);
        await shift(false);
      }
      const near = `(() => { const n = ${D}.nearby; return Boolean(n && n.item && Math.abs(n.item.x - ${it.x}) < 0.01 && Math.abs(n.item.z - ${it.z}) < 0.01); })()`;
      if (!(await waitFor(near, 1200))) {
        await evaluate(`(() => { const d = ${D}; d.self.x = ${it.x} + 1.2; d.self.z = ${it.z} + 1.2; return true; })()`);
        await waitFor(near, 3000);
      }
      await sleep(250);
      await evaluate(`${D}.interact(), true`);
      await sleep(900);
    };
    const panelBtn = (sel) => click(`.holo ${sel}`);
    const closePanel = async () => {
      await key('Escape', 'Escape', 27);
      await sleep(300);
      await evaluate('(() => { document.querySelectorAll(".holo-close").forEach((b) => b.click()); return true; })()');
      await sleep(400);
    };

    const scanTerminals = async (pos) => {
      const its = (await itemsOf(pos)).filter((i) => i.kind === 'terminal');
      for (const it of its) {
        await goTo(it);
        await sleep(1800);
        if (it.distractor) await panelBtn('[data-act="reject"]');
        else if (!(await panelBtn('[data-act="relevant"]'))) await panelBtn('[data-act="keep"]');
        await sleep(1300);
      }
    };

    const answerBoard = async (pos) => {
      const board = (await itemsOf(pos)).find((i) => i.kind === 'board');
      await goTo(board);
      const keys = keysFor(pos, await evaluate(`NutraGame.state.posts[${pos}].variant`));
      const n = keys.length;
      for (let k = 0; k < n; k += 1) {
        await sleep(1800);
        await evaluate(`(async () => {
          const m = NutraGame.missionById(${pos}); const p = NutraGame.state.posts[${pos}];
          const i = p.challenges.findIndex((c) => !c.complete);
          const def = { ...m.challenges[i], correct: ${JSON.stringify(keys)}[i] };
          const q = (sel) => document.querySelector('.holo ' + sel);
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          if (def.type === 'single') q('input[name="q"][value="' + CSS.escape(def.correct) + '"]').click();
          if (def.type === 'multi') for (const v of def.correct) { q('input[name="q"][value="' + CSS.escape(v) + '"]').click(); await wait(350); }
          if (def.type === 'order') for (let t = 0; t < def.correct.length; t += 1) {
            for (let g = 0; g < 10; g += 1) {
              const vals = [...document.querySelectorAll('.holo [data-move="up"]')].map((b) => b.dataset.value);
              if (vals.indexOf(def.correct[t]) <= t) break;
              q('[data-move="up"][data-value="' + CSS.escape(def.correct[t]) + '"]').click(); await wait(300);
            }
          }
          if (def.type === 'sort') for (const [item, cat] of Object.entries(def.correct)) {
            const sel = q('select[data-item="' + CSS.escape(item) + '"]'); sel.value = cat;
            sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(350);
          }
          return true; })()`);
        await sleep(1000);
        await panelBtn('button[type="submit"]');
        await waitFor('Boolean(document.querySelector(\'.holo [data-act="next"]\'))', 8000);
        await sleep(3500);
        await panelBtn('[data-act="next"]');
      }
      await sleep(1500);
    };

    const REASON = {
      1: 'Menu B lebih seimbang karena data terminal menunjukkan protein dan seratnya lebih tinggi, sementara energinya masih wajar.',
      2: 'Enzim yang rusak terlihat dari uji reagen: zat gizinya tetap utuh di akhir pencernaan, jadi enzim itu tidak bekerja.',
      3: 'Pencernaan memecah makanan menjadi molekul kecil, lalu vili usus halus menyerapnya ke darah; keduanya proses berbeda.',
      4: 'Gangguan ini berawal dari kurang serat dan air, sehingga gerak usus besar melambat dan feses mengeras; bukti mendukungnya.',
      5: 'Klaim iklan itu tidak didukung data label, karena kandungan gizinya biasa saja dan tidak ada bukti uji yang jelas.'
    };
    const sealAltar = async (pos) => {
      const altar = (await itemsOf(pos)).find((i) => i.kind === 'altar');
      await goTo(altar);
      await sleep(1000);
      await typeInto('#altar-reason', REASON[pos], 4, 30);
      await sleep(1200);
      await panelBtn('[data-act="seal"]');
      sting('segel');
      await waitFor('/HASIL PENILAIAN/.test((document.querySelector(".holo") || {}).textContent || "")', 10000);
      await sleep(3000);
      await scrollPage('.holo', 3500);
      await sleep(1500);
      await panelBtn('[data-act="close"]');
      await sleep(1500);
    };

    const doStations = async (pos) => {
      const its = (await itemsOf(pos)).filter((i) => i.kind === 'station');
      for (const it of its) {
        await goTo(it);
        const blanks = await evaluate(`(NutraGame.missionById(${pos}).activity.stations.find((s) => s.id === ${JSON.stringify(it.st)}).blanks || []).map((b) => b.answer)`);
        if (blanks.length) {
          await sleep(1500);
          for (let i = 0; i < blanks.length; i += 1) {
            await evaluate(`(() => { const x = document.querySelector('.holo input[name="b${i}"][value="' + CSS.escape(${JSON.stringify(blanks[i])}) + '"]'); if (x) x.click(); return true; })()`);
            await sleep(500);
          }
          await panelBtn('button[type="submit"]');
          await sleep(2800);
        } else {
          await sleep(5500); // tampilkan mini-game khas pos
        }
        await closePanel();
        await evaluate(`NutraGame.updateActivity(${pos}, (a) => { a.stations[${JSON.stringify(it.st)}] = true; }), true`);
        await sleep(500);
      }
    };

    const dropTo = async (pos) => {
      await evaluate(`(() => { const st = NUTRANTARA_WORLD.stations.find((s) => s.id === ${pos}); NutraWorld3D.dropTo(${pos}, st.x, st.y + 20); return true; })()`);
      await waitFor(`NutraWorld3D.mode === 'play' && NutraWorld3D.island === ${pos}`, 90000);
      await sleep(2500);
    };

    const TITLES = {
      1: ['Pos 1 · Detektif Menu', 'Kumpulkan bukti di Terminal Arsip, tolak data pengalih'],
      2: ['Pos 2 · Laboratorium Enzim', 'Meja uji reagen: cari enzim yang rusak'],
      3: ['Pos 3 · Gerbang Penyerapan', 'Bedakan pencernaan dan penyerapan, simulator vili usus'],
      4: ['Pos 4 · Jejak Gangguan Pencernaan', 'Benang sebab-akibat, usus besar, siaran kesehatan'],
      5: ['Pos 5 · Pemecah Klaim', 'Uji klaim produk pangan dengan data label']
    };

    // ---------- 4. Pos 1–5 ----------
    for (let pos = 1; pos <= 5; pos += 1) {
      log(`Pos ${pos}`);
      if (pos > 1) { await caption(`Terbang ke Pos ${pos}`, 'Pos berikutnya terbuka setelah pos sebelumnya disegel'); await dropTo(pos); }
      scene(`pulau-${pos}`);
      await caption(...TITLES[pos]);
      if (pos === 1) { await sleep(2500); await key('c', 'KeyC', 67); await sleep(2500); }
      await doStations(pos);
      await scanTerminals(pos);
      await caption(TITLES[pos][0], 'Papan Laporan: satu kesempatan menjawab, benar = 30 poin');
      await answerBoard(pos);
      await caption(TITLES[pos][0], 'Altar Segel: tulis alasan, segel pos (+20 poin), lihat hasil penilaian');
      await sealAltar(pos);
      log(`  skor ${await evaluate('NutraGame.computeScore()')}, segel ${await evaluate('NutraGame.sealCount()')}`);
    }

    // ---------- 5. Pos 6 Dapur Juara ----------
    log('Pos 6');
    await caption('Terbang ke Pos 6', 'Pos terakhir: proyek menu bergizi');
    await dropTo(6);
    scene('pulau-6');
    await caption('Pos 6 · Dapur Juara', 'Pulihkan Ruang Arsip, kumpulkan bahan lokal, rancang menu bergizi');
    const its6 = await itemsOf(6);
    const archive = its6.find((i) => i.kind === 'archive');
    if (archive) {
      await goTo(archive);
      await sleep(5000);
      await closePanel();
      await evaluate('NutraGame.updateActivity(6, (a) => { a.stations.arsip = true; }), true');
    }
    for (const ing of its6.filter((i) => i.kind === 'ingredient').slice(0, 4)) { await goTo(ing); await sleep(900); }
    await goTo(its6.find((i) => i.kind === 'kitchen'));
    scene('butik');
    await waitFor(visible('#screen-kitchen'), 8000);
    await caption('Dapur Juara', 'Rancangan awal → telaah → revisi → refleksi');
    await sleep(3000);
    await evaluate('document.querySelector(\'.kitchen-panel[data-step="brief"] [data-goto-step="initial"]\').scrollIntoView({ block: "center", behavior: "smooth" }), true');
    await sleep(2500);
    await click('.kitchen-panel[data-step="brief"] [data-goto-step="initial"]');
    await sleep(1500);
    await typeInto('#initial-menuName', 'Nasi Jagung Tempe Kelor', 2, 40);
    await typeInto('#initial-mealTime', 'Makan siang di sekolah', 2, 30);
    await typeInto('#initial-target', 'Siswa kelas XI dengan jadwal olahraga sore', 3, 30);
    const rows = await evaluate('[...document.querySelectorAll(\'.kitchen-panel[data-step="initial"] [data-ing][data-key="name"]\')].map((e) => e.value)');
    const fillRow = async (kind, i, name) => {
      const k = Object.keys(GIZI).find((x) => name.toLowerCase().includes(x)) || 'jagung';
      const vals = { grams: GRAM[k], energy: GIZI[k][0], protein: GIZI[k][1], fiber: GIZI[k][2], source: 'TKPI' };
      for (const [f, v] of Object.entries(vals)) {
        await typeInto(`.kitchen-panel[data-step="${kind}"] [data-ing="${i}"][data-key="${f}"]`, String(v), 3, 40);
      }
    };
    for (let i = 0; i < rows.length; i += 1) if (rows[i]) await fillRow('initial', i, rows[i]);
    await typeInto('#initial-rationale', 'Jagung dan ubi memberi energi, tempe dan telur memberi protein, kelor menambah serat. Bukti Pos 1 menunjukkan menu seimbang butuh protein dan serat yang cukup.', 6, 25);
    await sleep(1500);
    await caption('Dapur Juara · Telaah', 'Penelaah memeriksa rancangan dengan daftar periksa');
    await click('[data-kitchen-action="save-draft"][data-kind="initial"]');
    await sleep(2500);
    await evaluate('(() => { [...document.querySelectorAll(\'input[name="review-check"]\')].slice(0, 4).forEach((c) => c.click()); return true; })()');
    await sleep(1200);
    await typeInto('#review-reviewer', 'Penjelajah07', 2, 40);
    await typeInto('#review-notes', 'Porsi sayur masih kecil sehingga serat kurang. Tambahkan daun kelor dan sebutkan sumber data untuk semua bahan.', 6, 25);
    await sleep(1200);
    await caption('Dapur Juara · Revisi', 'Perbaiki menu berdasarkan masukan telaah');
    await click('#save-review');
    await sleep(2500);
    const kelor = await evaluate('[...document.querySelectorAll(\'.kitchen-panel[data-step="revision"] [data-ing][data-key="name"]\')].findIndex((e) => /kelor/i.test(e.value))');
    await typeInto(`.kitchen-panel[data-step="revision"] [data-ing="${Math.max(0, kelor)}"][data-key="grams"]`, '80', 1, 120);
    await typeInto('#revision-changeReason', 'Berdasarkan telaah, saya menambah daun kelor menjadi 80 g agar serat per porsi naik tanpa banyak menambah energi.', 6, 25);
    await sleep(1500);
    await caption('Dapur Juara · Refleksi', 'Bandingkan versi 1 dan versi 2, lalu segel');
    await click('[data-kitchen-action="save-draft"][data-kind="revision"]');
    await sleep(3000);
    await scrollPage(null, 3000);
    await typeInto('#reflection-learned', 'Saya belajar bahwa menu sehat harus dibuktikan dengan data gizi, bukan perkiraan, dan revisi dari telaah membuat menu lebih baik.', 6, 25);
    await typeInto('#reflection-contribution', 'Saya mengisi data TKPI dan merevisi porsi kelor.', 5, 25);
    await sleep(1500);
    await caption('Ekspedisi selesai! Rapor penjelajah', 'Nilai per pos, predikat, dan evaluasi');
    await click('#seal-kitchen');
    sting('menang');

    // ---------- 6. Rapor, Panggung, Prestasi, Paspor ----------
    log('Rapor & penutup');
    scene('arsip');
    await waitFor(visible('#screen-report'), 8000);
    await caption('Ekspedisi selesai! Rapor penjelajah', 'Nilai per pos, predikat, dan evaluasi');
    await sleep(3000);
    await scrollPage(null, 12000);
    await sleep(2000);
    await caption('Panggung presentasi', 'Kartu menu dipresentasikan ke kelas');
    await evaluate('NutraGame.goTo("world"), true');
    scene('pulau-6');
    await sleep(2000);
    await goTo(its6.find((i) => i.kind === 'stage'));
    await sleep(6000);
    await panelBtn('[data-act="close"]');
    await sleep(2500);
    scene('menu');
    await caption('Prestasi', 'XP, level, gelar, dan lencana dari hasil belajar');
    await evaluate('NutraGame.goTo("prestasi"), true');
    await sleep(2500);
    await scrollPage(null, 7000);
    await sleep(1500);
    await caption('Paspor Nusantara', 'Enam segel aktif — ekspedisi tamat!');
    await evaluate('NutraGame.goTo("passport"), true');
    await sleep(2500);
    await scrollPage(null, 7000);
    await sleep(3000);
    await caption('');
    await sleep(1000);
    const endAt = Date.now() / 1000;
    log(`Akhir: skor ${await evaluate('NutraGame.computeScore()')}, segel ${await evaluate('NutraGame.sealCount()')}`);
    await s('Page.stopScreencast');
    await sleep(800);

    // ---------- Musik: render luring per adegan ----------
    log(`Bingkai terekam: ${frames.length}. Merender musik…`);
    const t0 = frames[0][1];
    const total = endAt - t0;
    const pcm = path.join(work, 'musik.pcm');
    const fd = fs.openSync(pcm, 'w');
    const segs = music.map(([id, at], i) => [id, Math.max(0, at - t0), i + 1 < music.length ? music[i + 1][1] - t0 : total])
      .filter(([, a, b]) => b - a > 0.2);
    let written = 0;
    for (const [id, a, b] of segs) {
      const dur = b - a;
      const local = stings.filter(([, at]) => at - t0 >= a && at - t0 < b).map(([n, at]) => [n, at - t0 - a]);
      const b64 = await evaluate(`(async () => {
        const id = NutraMusic.themes[${JSON.stringify(id)}] ? ${JSON.stringify(id)} : 'menu';
        const buf = await NutraMusic.renderTheme(id, ${dur.toFixed(3)}, ${RATE}, ${JSON.stringify(local)});
        const L = buf.getChannelData(0); const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
        const n = L.length; const out = new Int16Array(n * 2); const fade = ${RATE} * 0.6;
        for (let i = 0; i < n; i += 1) {
          const g = Math.min(1, i / fade, (n - i) / fade) * 0.9;
          out[2 * i] = Math.max(-1, Math.min(1, L[i] * g)) * 32767; out[2 * i + 1] = Math.max(-1, Math.min(1, R[i] * g)) * 32767;
        }
        const bytes = new Uint8Array(out.buffer); let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(s); })()`);
      const buf = Buffer.from(b64, 'base64');
      // Sejajarkan ke awal adegan (selisih pembulatan diisi hening atau dipotong).
      const want = Math.round(a * RATE) * 4;
      if (written < want) { fs.writeSync(fd, Buffer.alloc(want - written)); written = want; }
      fs.writeSync(fd, buf); written += buf.length;
      log(`  ${id}: ${dur.toFixed(1)} s`);
    }
    fs.closeSync(fd);

    // ---------- Gabung jadi MP4 ----------
    log('Menyusun video…');
    const list = frames.map(([file, at], i) => {
      const next = i + 1 < frames.length ? frames[i + 1][1] : endAt;
      return `file '${file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, next - at).toFixed(4)}`;
    });
    list.push(`file '${frames[frames.length - 1][0].replace(/\\/g, '/')}'`);
    const listFile = path.join(work, 'bingkai.txt');
    fs.writeFileSync(listFile, `ffconcat version 1.0\n${list.join('\n')}\n`);
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    execFileSync(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', listFile,
      '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', pcm,
      '-vf', `fps=30,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-c:a', 'aac', '-b:a', '160k',
      '-movflags', '+faststart', '-shortest', OUT
    ], { stdio: 'inherit' });
    log(`Selesai: ${OUT} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB, ±${Math.round(total)} detik)`);
  } finally {
    cleanup();
    if (!process.env.DEMO_KEEP) setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* abaikan */ } }, 500);
  }
})().catch((err) => { console.error('Gagal merekam:', err.message); process.exitCode = 1; });
