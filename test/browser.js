'use strict';
/*
 * Uji browser otomatis (headless) tanpa dependensi tambahan: Chrome/Chromium/Edge dikendalikan lewat
 * Chrome DevTools Protocol memakai paket `ws` yang sudah ada.
 * Alur: beranda → /play.html mode tamu → lobi → MAIN → Terjun ke Pos 1 → dunia (3D atau 2D cadangan)
 * → ganti GRAFIS → panel guru. Uji GAGAL bila ada error konsol, galat JS yang tidak tertangkap,
 * atau berkas yang tidak bisa dimuat (status ≥ 400, misalnya berkas baru yang lupa masuk daftar STATIC).
 *
 * Jalankan: node test/browser.js
 * Peramban dicari otomatis; bisa ditentukan lewat CHROME_PATH. Bila tidak ada peramban, uji dilewati,
 * kecuali di CI (env CI=true) atau NUTRANTARA_BROWSER_REQUIRED=1: di sana uji gagal.
 */
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const WebSocket = require('ws');

const PORT = 3997;
const PIN = 'uji-browser-1357';
const BASE = `http://localhost:${PORT}`;
const ROOT = path.join(__dirname, '..');
const REQUIRED = process.env.CI === 'true' || process.env.NUTRANTARA_BROWSER_REQUIRED === '1';

let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? '✓' : '✗'} ${label}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const files = process.platform === 'win32'
    ? ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((v) => (process.env[v]
      ? [
        path.join(process.env[v], 'Google/Chrome/Application/chrome.exe'),
        path.join(process.env[v], 'Microsoft/Edge/Application/msedge.exe')
      ]
      : []))
    : process.platform === 'darwin'
      ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium'
      ]
      : ['/opt/pw-browsers/chromium'];
  const found = files.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  if (found) return found;
  if (process.platform === 'win32') return null;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); } catch { /* coba berikutnya */ }
  }
  return null;
}

// Klien CDP kecil: satu koneksi ke peramban, perintah per sesi tab (flatten).
function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { perMessageDeflate: false });
    let seq = 0;
    const pending = new Map();
    const listeners = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(`${msg.error.message}`)); else res(msg.result);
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
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, [
      '--headless=new', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--mute-audio',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader', // WebGL lunak agar dunia 3D ikut teruji
      '--window-size=1280,800', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => reject(new Error('peramban tidak memberi alamat DevTools dalam 20 detik')), 20000);
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve({ proc, url: m[1] }); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`peramban berhenti (kode ${code})`)); });
  });
}

async function waitServer() {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(`${BASE}/health`)).ok) return true; } catch { /* belum siap */ }
    await sleep(250);
  }
  return false;
}

(async () => {
  const exe = findBrowser();
  if (!exe) {
    console.log(`${REQUIRED ? '✗' : '–'} Uji browser: Chrome/Chromium/Edge tidak ditemukan (atur CHROME_PATH).`);
    process.exit(REQUIRED ? 1 : 0);
  }

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrantara-browser-data-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrantara-browser-profil-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: { ...process.env, PORT: String(PORT), NUTRANTARA_ADMIN_PIN: PIN, NUTRANTARA_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  let browser = null;
  let cdp = null;
  const cleanup = () => {
    try { if (cdp) cdp.close(); } catch { /* abaikan */ }
    try { if (browser) browser.proc.kill(); } catch { /* abaikan */ }
    try { server.kill(); } catch { /* abaikan */ }
  };

  try {
    ok(await waitServer(), 'server kelas siap untuk uji browser');
    browser = await launchBrowser(exe, profile);
    cdp = await connectCdp(browser.url);

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (method, params) => cdp.send(method, params, sessionId);

    // Semua masalah yang tampil di konsol DevTools dikumpulkan per halaman.
    let problems = [];
    let loaded = false;
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      const p = msg.params || {};
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = p.exceptionDetails || {};
        problems.push(
          `galat JS: ${(d.exception && d.exception.description) || d.text} (${d.url || ''}:${d.lineNumber})`
        );
      } else if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) {
        problems.push(
          `console.${p.type}: ${(p.args || []).map((a) => a.value !== undefined ? a.value : a.description).join(' ')}`
        );
      } else if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') {
        problems.push(`log ${p.entry.source}: ${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ''}`);
      } else if (msg.method === 'Network.responseReceived' && p.response.status >= 400) {
        problems.push(`HTTP ${p.response.status}: ${p.response.url}`);
      } else if (msg.method === 'Network.loadingFailed' && !p.canceled) {
        problems.push(`gagal memuat: ${p.errorText} (${p.type})`);
      } else if (msg.method === 'Page.loadEventFired') loaded = true;
    });
    await Promise.all(['Runtime.enable', 'Log.enable', 'Page.enable', 'Network.enable'].map((m) => s(m)));

    const evaluate = async (expression) => {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(
        `evaluate: ${r.exceptionDetails.text} ${(r.exceptionDetails.exception || {}).description || ''}`
      );
      return r.result.value;
    };
    const waitFor = async (expression, ms = 15000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        try { const v = await evaluate(expression); if (v) return v; } catch { /* halaman sedang berganti */ }
        await sleep(200);
      }
      return null;
    };
    const open = async (url) => {
      problems = [];
      loaded = false;
      await s('Page.navigate', { url });
      const end = Date.now() + 20000;
      while (!loaded && Date.now() < end) await sleep(100);
      return loaded;
    };
    const report = (label) => {
      ok(!problems.length, `${label}: tanpa error konsol`);
      problems.slice(0, 15).forEach((x) => console.log(`    ↳ ${x}`));
      problems = [];
    };
    const visible = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return Boolean(e && !e.hidden && e.getClientRects().length); })()`;

    // ---------- Beranda (layar muat + peta 3D) ----------
    ok(await open(`${BASE}/`), 'beranda termuat');
    await sleep(6000); // intro layar muat 2,4 detik, lalu cover menunggu
    ok(await evaluate('document.title.includes("NUTRANTARA")'), 'beranda: judul NUTRANTARA');
    // Cover tidak pernah masuk sendiri: setelah intro selesai, cover tetap tampil sampai MULAI GAME diklik.
    ok(await evaluate(visible('#splash')), 'cover: tetap tampil setelah intro (tidak masuk otomatis)');
    ok(
      await evaluate('document.querySelector("#splash").classList.contains("is-full")'),
      'cover: bilah muat penuh, menunggu klik'
    );
    if (process.env.NUTRANTARA_SHOTS) {
      const shot = async (name) => fs.writeFileSync(path.join(process.env.NUTRANTARA_SHOTS, name),
        Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await shot('cover-menunggu.png');
      await evaluate('document.querySelector("#splash-start").click(), true');
      await sleep(1200);
      await shot('beranda-setelah-klik.png');
    } else await evaluate('document.querySelector("#splash-start").click(), true');
    ok(await waitFor('!document.querySelector("#splash")', 3000), 'cover: klik MULAI GAME membuka beranda');
    report('beranda');
    // Mulai di 3D Ringan (tanpa anti-aliasing) agar pembuatan ulang renderer saat → Tinggi ikut teruji.
    await evaluate('localStorage.setItem("nutrantara-gfx", "low"), true');

    // ---------- /play.html mode tamu ----------
    ok(await open(`${BASE}/play.html`), 'halaman main termuat');
    // Halaman awal Tujuan Pembelajaran tampil lebih dulu dan menunggu klik "lanjut".
    ok(await waitFor(visible('#phase-tujuan')), 'halaman awal: Tujuan Pembelajaran tampil');
    ok(
      await evaluate('document.querySelector("#tujuan-title").textContent.trim() === "Tujuan Pembelajaran"'),
      'halaman awal: judul Tujuan Pembelajaran'
    );
    await sleep(1500);
    ok(!(await evaluate(visible('#phase-auth'))), 'halaman awal: layar login belum tampil sebelum lanjut');
    if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(path.join(process.env.NUTRANTARA_SHOTS, 'tujuan.png'),
      Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await evaluate('document.querySelector("#tujuan-next").click(), true');
    ok(await waitFor(visible('#phase-auth')), 'halaman awal: lanjut membuka layar masuk');
    ok(
      await waitFor('Boolean(document.querySelector("#form-guest") && window.NutraGame)'),
      'formulir tamu & skrip game siap'
    );
    await evaluate(
      `(() => { document.querySelector('#guest-name').value = 'TamuUji'; document.querySelector('#form-guest').requestSubmit(); return true; })()`
    );
    ok(await waitFor(visible('#lobby-play')), 'mode tamu: lobi tampil');
    // Tata letak lobi: panel profil, panel kelas, dok menu, tombol MAIN, dan kontrol musik tidak saling bertabrakan.
    const overlapCheck = (sel) => `(() => {
      const sel = ${JSON.stringify(sel)};
      const r = sel.map((q) => { const e = document.querySelector(q); return e && e.getClientRects().length ? [q, e.getBoundingClientRect()] : null; }).filter(Boolean);
      const hit = [];
      for (let i = 0; i < r.length; i += 1) for (let j = i + 1; j < r.length; j += 1) {
        const a = r[i][1]; const b = r[j][1];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hit.push(r[i][0] + ' × ' + r[j][0]);
      }
      return hit.join(', ');
    })()`;
    const lobbyOverlap = overlapCheck([
      '.lobby-top .wordmark',
      '#lobby-conn',
      '#lobby-logout',
      '.lobby-profile',
      '.lobby-side',
      '.lobby-dock',
      '.lobby-go',
      '.music-bar'
    ]);
    for (const [w, h, mobile] of [[1366, 768, false], [1024, 640, false], [1920, 900, false], [412, 820, true]]) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
      await sleep(500);
      const hit = await evaluate(lobbyOverlap);
      ok(!hit, `lobi ${w}×${h}: tidak ada elemen bertabrakan${hit ? ` (${hit})` : ''}`);
      if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(path.join(process.env.NUTRANTARA_SHOTS, `lobi-${w}x${h}.png`),
        Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    await s('Emulation.clearDeviceMetricsOverride');
    await sleep(300);
    await evaluate('document.querySelector("#lobby-play").click(), true');
    ok(
      await waitFor(
        '(() => { const b = document.querySelector("#ov-drop"); return Boolean(b && !b.disabled); })()',
        30000
      ),
      'pilih map: tombol Terjun ke Pos 1 siap'
    );
    // Tata letak pilih map: daftar, panel info, judul, tombol Lobi, dan musik tidak bertabrakan dan muat di panggung.
    const ovLayout = overlapCheck(['.ov-top h2', '#ov-back', '.ov-side', '.ov-info', '.music-bar'])
      .replace(`return hit.join(', ');`, `const box = document.querySelector('.w-overview').getBoundingClientRect();
      for (const q of ['.ov-side', '.ov-info', '#ov-drop']) { const e = document.querySelector(q).getBoundingClientRect(); if (e.bottom > box.bottom + 1 || e.right > box.right + 1) hit.push(q + ' keluar panggung'); }
      return hit.join(', ');`);
    for (const [w, h, mobile] of [[1366, 768, false], [1024, 640, false], [1920, 900, false], [412, 820, true]]) {
      await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
      await sleep(500);
      const hit = await evaluate(ovLayout);
      ok(!hit, `pilih map ${w}×${h}: tidak ada elemen bertabrakan${hit ? ` (${hit})` : ''}`);
      if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(path.join(
        process.env.NUTRANTARA_SHOTS,
        `pilih-map-${w}x${h}.png`
      ),
        Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    await s('Emulation.clearDeviceMetricsOverride');
    await sleep(300);
    await evaluate('document.querySelector("#ov-drop").click(), true');
    // 3D: tunggu pemain mendarat; tanpa WebGL: dunia 2D cadangan berjalan.
    const mode = await waitFor(`(() => { const w = window.NutraWorld3D;
      if (window.NUTRA_WORLD_MODE === '3d' && w && w.landed && w.mode === 'play') return '3d';
      if (window.NUTRA_WORLD_MODE === '2d' && window.NutraWorld2D && window.NutraWorld2D.running) return '2d';
      return null; })()`, 45000);
    ok(mode === '3d' || mode === '2d', `mendarat di Pos 1 (mode ${mode || 'tidak ada'})`);
    await sleep(5000); // beberapa bingkai: medan blok, wilayah, cuaca
    ok(await evaluate(visible('.world-screen')), 'layar dunia tampil');
    report('dunia mode tamu');

    // ---------- Pengaturan ⚙ (KAMERA, GRAFIS, panel HUD) & peta mini HD ----------
    if (mode === '3d') {
      const shotHud = async (name) => {
        if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(
          path.join(process.env.NUTRANTARA_SHOTS, name),
          Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64')
        );
      };
      await shotHud('hud-awal.png');
      // HUD ringkas: hanya target, peta mini, teks aksi & hotbar; sisanya di Menu (J).
      ok(
        await evaluate(visible('#w3-slot-menu'))
            && !(await evaluate(visible('.chat-card')))
            && !(await evaluate(visible('[data-cam="orbit"]'))),
        'HUD ringkas: hotbar tampil, obrolan & pengaturan tersimpan di Menu'
      );
      await evaluate('document.querySelector("#w3-slot-menu").click(), true');
      await sleep(300);
      ok(
        await evaluate(visible('#w3-menu')) && await evaluate(visible('#w3-place')),
        'Menu (J): terbuka di tab Status'
      );
      await evaluate("document.querySelector('[data-tab=atur]').click(), true");
      ok(
        await evaluate(visible('[data-cam="orbit"]')) && await evaluate(visible('[data-gfx="low"]')),
        'Menu: tab Pengaturan memuat KAMERA & GRAFIS'
      );
      await shotHud('hud-pengaturan.png');
      // Tombol ⚙ kanan atas: membuka Menu langsung di tab Pengaturan, volume musik langsung terlihat.
      await evaluate('document.querySelector("#w3-menu .w3-menu-close").click(), true');
      await sleep(200);
      await evaluate('document.querySelector("#w3-gear").click(), true');
      await sleep(300);
      ok(
        await evaluate(visible('#w3-menu')) && await evaluate(visible('#music-vol')) && await evaluate(visible('[data-cam="orbit"]')),
        'tombol ⚙: Menu terbuka di Pengaturan dengan volume musik'
      );
      await shotHud('hud-gerigi.png');
      await evaluate("document.querySelector('[data-tab=obrolan]').click(), true");
      ok(
        await evaluate(visible('#chat-log')) && await evaluate(visible('#chat-input')),
        'Menu: tab Obrolan menampilkan obrolan tim'
      );
      await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true');
      await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true');
      await sleep(200);
      ok(
        !(await evaluate(visible('#w3-menu')))
            && !(await evaluate(visible('.chat-card')))
            && !(await evaluate(visible('[data-cam="orbit"]'))),
        'Menu: Esc menutup, panel kembali tersembunyi'
      );
      ok(
        await evaluate(
          '(() => { const c = document.querySelector("#w3-minimap canvas"); return c.width >= 1.9 * c.clientWidth; })()'
        ),
        'peta mini dilukis beresolusi tinggi (≥ 2×)'
      );
      await shotHud('hud-akhir.png');
      report('pengaturan & panel HUD');
    }

    // ---------- Perjalanan cepat & tunggangan (mode tamu, aturan luring dari rpg-data.js) ----------
    if (mode === '3d' && await waitFor('Boolean(document.querySelector("#travel-chip"))', 8000)) {
      const dlgOpen = 'document.querySelector("#travel-dialog").open';
      await evaluate('document.querySelector("#travel-chip").click(), true');
      ok(await waitFor(dlgOpen, 3000), 'perjalanan cepat: tombol 🧭 membuka dialog');
      const st = await evaluate(`(() => { const b = (id) => document.querySelector('[data-travel="' + id + '"]');
        return { alun: Boolean(b(0)) && !b(0).hasAttribute('aria-disabled'), pos3: Boolean(b(3)) && b(3).hasAttribute('aria-disabled'),
          kuda: Boolean(document.querySelector('[data-mount="kuda"][aria-disabled]')) }; })()`);
      ok(st.alun && st.pos3, 'perjalanan cepat: Alun-alun terbuka, Pos 3 (belum dikunjungi) terkunci');
      ok(st.kuda, 'tunggangan: kuda terkunci untuk penjelajah level 1');
      await evaluate('document.querySelector(\'[data-travel="0"]\').click(), true');
      ok(
        await waitFor(`!${dlgOpen} && NutraWorld3D.mode === 'play' && NutraWorld3D.island === 0`, 15000),
        'perjalanan cepat: tiba di Alun-alun, dialog tertutup'
      );
      await evaluate('document.querySelector("#travel-chip").click(), true');
      await waitFor(dlgOpen, 3000);
      await evaluate('document.querySelector(\'[data-travel="1"]\').click(), true');
      await sleep(400);
      ok(
        /Tunggu \d+ detik/.test(await evaluate('document.querySelector("#travel-msg").textContent'))
            && (await evaluate('NutraWorld3D.island')) === 0,
        'perjalanan cepat: perjalanan kedua harus menunggu jeda 30 detik'
      );
      await evaluate('document.querySelector("#travel-close").click(), true');
      report('perjalanan cepat');
    } else console.log('– perjalanan cepat: tombol 🧭 tidak ada, uji dilewati');

    // ---------- Ganti GRAFIS ----------
    if (mode === '3d') {
      const canvasInfo = `(() => { const c = [...document.querySelectorAll('canvas.w3-canvas')];
        const gl = c[0] && (c[0].getContext('webgl2') || c[0].getContext('webgl'));
        return { n: c.length, aa: Boolean(gl && gl.getContextAttributes().antialias), lost: Boolean(gl && gl.isContextLost()) }; })()`;
      const first = await evaluate(canvasInfo);
      ok(first.n === 1 && !first.aa, 'GRAFIS: dibuka di 3D Ringan tanpa anti-aliasing');
      // Ringan ↔ Tinggi berulang: satu kanvas saja, anti-aliasing aktif setelah Tinggi, konteks tidak hilang.
      let flips = true;
      for (let i = 0; i < 3; i += 1) {
        for (const gfx of ['high', 'low']) {
          await evaluate(`document.querySelector('[data-gfx="${gfx}"]').click(), true`);
          await sleep(1500);
          const c = await evaluate(canvasInfo);
          // Anti-aliasing mengikuti mode: Tinggi = aktif, Ringan = mati (renderer dibuat ulang dua arah).
          if (c.n !== 1
              || c.aa !== (gfx === 'high')
              || c.lost
              || (await evaluate('window.NUTRA_WORLD_MODE')) !== '3d') {
            flips = false;
            console.log(`    ↳ ${gfx} ke-${i + 1}: ${JSON.stringify(c)}`);
          }
        }
      }
      ok(
        flips,
        'GRAFIS Ringan ↔ Tinggi 3×: satu kanvas, anti-aliasing ikut mode (Tinggi aktif, Ringan mati), konteks WebGL utuh'
      );
      ok(
        await evaluate('window.NutraWorld3D.landed && window.NutraWorld3D.mode === "play"'),
        'GRAFIS: pemain tetap di dunia setelah berganti mode'
      );
      report('GRAFIS Ringan ↔ Tinggi');
      for (const [gfx, want] of [['low', '3d'], ['2d', '2d'], ['high', '3d']]) {
        await evaluate(
          `(() => { const b = document.querySelector('[data-gfx="${gfx}"]'); if (b && !b.disabled) b.click(); return true; })()`
        );
        const got = await waitFor(`window.NUTRA_WORLD_MODE === '${want}' && '${want}'`, 15000);
        await sleep(2500);
        ok(got === want, `GRAFIS ${gfx}: mode ${want} aktif`);
        report(`GRAFIS ${gfx}`);
      }
    } else console.log('– GRAFIS: peramban tanpa WebGL, uji ganti mode dilewati');

    // ---------- Pos 1–6: terjun ke tiap wilayah, buka setiap objek misi ----------
    // Tamu luring hanya boleh terjun ke pos yang terbuka; uji memakai dropTo langsung agar keenam wilayah termuat.
    if (mode === '3d') {
      for (let id = 1; id <= 6; id += 1) {
        await evaluate(
          `(() => { const st = NUTRANTARA_WORLD.stations.find((s) => s.id === ${id}); NutraWorld3D.dropTo(${id}, st.x, st.y + 20); return true; })()`
        );
        const landedHere = await waitFor(
          `NutraWorld3D.mode === 'play' && NutraWorld3D.island === ${id}`,
          60000
        ); // swiftshader lambat di mesin sibuk
        await sleep(2500);
        const info = await evaluate(
          `({ chunks: NutraWorld3D.debug.chunks, items: NutraWorld3D.debug.items.filter((i) => i.pos === ${id}).length })`
        );
        ok(
          Boolean(landedHere) && info.chunks > 0 && info.items > 0,
          `Pos ${id}: wilayah termuat (${info.chunks} chunk medan, ${info.items} objek misi)`
        );
        if (!landedHere) console.log(
          `    ↳ status: ${JSON.stringify(
            await evaluate(
              '({ mode: NutraWorld3D.mode, island: NutraWorld3D.island, x: Math.round(NutraWorld3D.debug.self.x), z: Math.round(NutraWorld3D.debug.self.z), h: NutraWorld3D.debug.self.h, panel: document.querySelector(".w3-panel:not([hidden])") ? "terbuka" : "-" })'
            )
          )}`
        );
        // Datangi setiap objek misi pos ini, tekan E (interact), lalu tutup panelnya dengan Esc.
        let opened = 0;
        for (let k = 0; k < info.items; k += 1) {
          const near = await evaluate(`(async () => { const d = NutraWorld3D.debug; const it = d.items.filter((i) => i.pos === ${id})[${k}];
            d.self.x = it.x + 1.2; d.self.z = it.z + 1.2;
            // Tunggu sampai objek terdeteksi (maks 2 s): pada mesin lambat satu frame bisa lebih dari 400 ms.
            let n = null; for (let t = 0; t < 20 && !n; t += 1) { await new Promise((r) => setTimeout(r, 100)); n = d.nearby; } if (!n) return { kind: it.kind, x: Math.round(it.x), z: Math.round(it.z), sx: Math.round(d.self.x), sz: Math.round(d.self.z), vis: it.obj ? it.obj.visible : null, h: Math.round(d.self.h * 10) / 10, ground: Math.round(d.ground(it.x, it.z) * 10) / 10 }; d.interact(); return true; })()`);
          await sleep(700);
          if (near === true) opened += 1; else console.log(`    ↳ tidak terjangkau: ${JSON.stringify(near)}`);
          for (const type of ['keyDown', 'keyUp']) await s('Input.dispatchKeyEvent', {
            type,
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27
          });
          await sleep(300);
        }
        ok(opened === info.items, `Pos ${id}: ${opened}/${info.items} objek misi bisa didekati & dibuka`);
        // Ruang dalam gedung (2.4): dari luar gedung, penjelajah harus bisa berjalan masuk lewat pintunya
        // (pencarian jalur berkisi 0,5 m memakai aturan langkah & benda padat yang sama dengan permainan).
        const rooms = await evaluate(`(() => { const d = NutraWorld3D.debug;
          return d.interiors.filter((r) => Math.hypot(r.x - d.self.x, r.z - d.self.z) < 400).map((r) => {
            const S = 0.5; const ni = Math.ceil((r.hw + 7) / S); const nj = Math.ceil((r.hd + 7) / S);
            const inRoom = (x, z) => (r.round ? Math.hypot(x - r.x, z - r.z) < r.hw - 0.8
              : Math.abs(x - r.x) < r.hw - 1 && Math.abs(z - r.z) < r.hd - 1);
            const seen = new Set(); const q = [];
            for (let i = -ni; i <= ni; i += 1) for (let j = -nj; j <= nj; j += 1) {
              if (Math.abs(i) !== ni && Math.abs(j) !== nj) continue;
              const x = r.x + i * S; const z = r.z + j * S; const h = d.step(x, z, d.ground(x, z));
              if (h !== null) { seen.add(i + ',' + j); q.push([i, j, h]); }
            }
            while (q.length) {
              const [i, j, h] = q.shift();
              if (inRoom(r.x + i * S, r.z + j * S)) return { name: r.name, ok: true };
              for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const a = i + di; const b = j + dj;
                if (Math.abs(a) > ni || Math.abs(b) > nj || seen.has(a + ',' + b)) continue;
                const nh = d.step(r.x + a * S, r.z + b * S, h);
                if (nh === null) continue;
                seen.add(a + ',' + b); q.push([a, b, nh]);
              }
            }
            return { name: r.name, ok: false };
          }); })()`);
        ok(rooms.length > 0 && rooms.every((r) => r.ok), `Pos ${id}: ruang dalam bisa dimasuki lewat pintu (${rooms.map((r) => `${r.name} ${r.ok ? '✓' : '✗'}`).join(', ')})`);
        report(`Pos ${id}`);
      }
    }

    // ---------- Prestasi: pesan sekali bila XP dijepit (bintang lama Gerbang Pilah) ----------
    await evaluate('NutraGame.updateActivity(3, (a) => { a.sort = { stars: 1, best: 3 }; }), true');
    await sleep(2500); // tampilan RPG luring dihitung ulang tiap 2 detik
    await evaluate('NutraGame.goTo("prestasi"), true');
    const clamp = await waitFor(
      '(() => { const c = document.querySelector("#prestasi-body .rpg-clamp"); return c && c.textContent; })()',
      8000
    );
    ok(
      Boolean(clamp) && /dihitung ulang/.test(clamp) && /16 XP/.test(clamp),
      'Prestasi: pesan "XP-mu dihitung ulang" menyebut 16 XP (2 bintang lama)'
    );
    await evaluate('(() => { const b = document.querySelector("[data-clamp-ok]"); if (b) b.click(); return true; })()');
    await evaluate('NutraGame.goTo("world"), true');
    await sleep(300);
    await evaluate('NutraGame.goTo("prestasi"), true');
    await sleep(800);
    ok(
      !(await evaluate('Boolean(document.querySelector("#prestasi-body .rpg-clamp"))')),
      'Prestasi: pesan XP hanya tampil sekali'
    );
    report('Prestasi');

    // ---------- Sosial 2.1 (daring): teman, pesan pribadi, duel Adu Fakta lewat UI ----------
    {
      const reg = async (username) => (await fetch(`${BASE}/api/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: 'sosial12345', color: '#78f4bd' })
      })).json();
      const ra = await reg('SosialA');
      const rb = await reg('SosialB');
      // Siswa B = klien WebSocket dari Node; siswa A = peramban.
      const bws = new WebSocket(`ws://localhost:${PORT}/ws`);
      const binbox = [];
      bws.on('message', (raw) => binbox.push(JSON.parse(raw)));
      await new Promise((r) => bws.once('open', r));
      const bsend = (m) => bws.send(JSON.stringify(m));
      const bwait = async (pred, ms = 8000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const i = binbox.findIndex(pred);
          if (i >= 0) return binbox.splice(i, 1)[0];
          await sleep(100);
        }
        return null;
      };
      bsend({ type: 'join', session: rb.token });
      const wb = await bwait((m) => m.type === 'welcome');
      await evaluate(`localStorage.setItem('nutrantara-session-v1', ${JSON.stringify(JSON.stringify({
        token: ra.token,
        user: ra.user
      }))}), true`);
      ok(await open(`${BASE}/play.html`), 'sosial: halaman main termuat dengan akun A');
      await waitFor(visible('#tujuan-next'));
      await evaluate('document.querySelector("#tujuan-next").click(), true');
      ok(
        await waitFor(
          'Boolean(window.NutraNet && NutraNet.online && document.querySelector("#lobby-social") && !document.querySelector("#lobby-social").hidden)',
          20000
        ),
        'sosial: lobi daring menampilkan tombol 👥 Teman'
      );
      const idA = await evaluate('NutraNet.me.id');
      bsend({ type: 'social', action: 'request', id: idA });
      ok(
        await waitFor('Boolean(document.querySelector("#lobby-social .sc-count"))', 8000),
        'sosial: permintaan pertemanan muncul sebagai penanda baru'
      );
      await evaluate('document.querySelector("#lobby-social").click(), true');
      ok(
        await waitFor('Boolean(document.querySelector(\'#sc-panel:not([hidden]) [data-sc="accept"]\'))', 5000),
        'sosial: panel Teman terbuka dengan tombol Terima'
      );
      await evaluate('document.querySelector(\'[data-sc="accept"]\').click(), true');
      ok(
        Boolean(await bwait((m) => m.type === 'social' && m.friends.some((f) => f.id === idA))),
        'sosial: menerima lewat UI membuat keduanya berteman'
      );
      bsend({ type: 'social', action: 'dm', id: idA, text: 'Halo dari B!' });
      ok(
        await waitFor('Boolean(document.querySelector(\'[data-sc-open="chat"] .sc-count\'))', 5000),
        'sosial: pesan pribadi baru diberi penanda'
      );
      await evaluate('document.querySelector(\'[data-sc-open="chat"]\').click(), true');
      ok(
        await waitFor(
          '(() => { const c = document.querySelector("#sc-chat"); return c && c.textContent.includes("Halo dari B!") && document.querySelector(".sc-watch").textContent.includes("dibaca guru"); })()',
          5000
        ),
        'sosial: percakapan tampil beserta pemberitahuan bahwa guru dapat membaca'
      );
      await evaluate(
        `(() => { document.querySelector('#sc-text').value = 'Halo juga!'; document.querySelector('#sc-send').requestSubmit(); return true; })()`
      );
      ok(
        Boolean(await bwait((m) => m.type === 'dm' && m.entry.text === 'Halo juga!')),
        'sosial: balasan dari UI sampai ke teman'
      );
      if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(
        path.join(process.env.NUTRANTARA_SHOTS, 'sosial-pesan.png'),
        Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64')
      );
      await evaluate('document.querySelector("#sc-close").click(), true');
      bsend({ type: 'duel', action: 'invite', id: idA });
      ok(
        await waitFor('Boolean(document.querySelector(\'.sc-invite [data-inv="accept"]\'))', 5000),
        'duel: kartu tantangan tampil'
      );
      await evaluate('document.querySelector(\'.sc-invite [data-inv="accept"]\').click(), true');
      const q1 = await bwait((m) => m.type === 'duel' && m.duel.state === 'question' && m.duel.round === 1, 10000);
      ok(
        Boolean(q1) && await waitFor(
          '(() => { const b = document.querySelector(\'#sc-duel:not([hidden]) [data-duel="fakta"]\'); return b && !b.disabled; })()',
          6000
        ),
        'duel: soal pertama tampil, tombol MITOS/FAKTA aktif setelah jeda baca'
      );
      if (q1) bsend({ type: 'duel', action: 'answer', round: 1, a: 'mitos' });
      await evaluate('document.querySelector(\'[data-duel="fakta"]\').click(), true');
      ok(
        await waitFor('Boolean(document.querySelector("#sc-duel .boss-result"))', 6000),
        'duel: pembahasan tampil setelah keduanya menjawab'
      );
      if (process.env.NUTRANTARA_SHOTS) fs.writeFileSync(
        path.join(process.env.NUTRANTARA_SHOTS, 'sosial-duel.png'),
        Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64')
      );
      await evaluate('window.confirm = () => true, document.querySelector(\'[data-duel-end="leave"]\').click(), true');
      ok(
        await waitFor(
          '(() => { const e = document.querySelector("#sc-duel .boss-end"); return e && e.textContent.includes("menyerah"); })()',
          6000
        ),
        'duel: menyerah mengakhiri duel dan hasilnya tampil'
      );
      await evaluate('document.querySelector(\'[data-duel-end="close"]\').click(), true');
      ok(!(await evaluate(visible('#sc-duel'))), 'duel: panel hasil bisa ditutup');
      bws.close();
      void wb;
      report('sosial & duel');
    }

    // ---------- Panel guru ----------
    ok(await open(`${BASE}/admin.html`), 'panel guru termuat');
    ok(await waitFor('Boolean(document.querySelector("input[type=password]"))'), 'panel guru: kolom PIN tampil');
    // Satu akun siswa agar Rekap punya baris.
    await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'SiswaUji01', password: 'ujibrowser123', color: '#ffd17c' })
    });
    // Server baru belum punya akun staf: formulir PIN tampil, lalu guru membuat akun Administrator.
    ok(await waitFor(visible('#login-pin'), 5000), 'panel guru: formulir PIN penyiapan tampil');
    await evaluate(
      `(() => { document.querySelector('#pin').value = ${JSON.stringify(PIN)}; document.querySelector('#login-pin').requestSubmit(); return true; })()`
    );
    ok(await waitFor(visible('#setup-banner'), 10000), 'panel guru: masuk dengan PIN, diminta membuat akun Administrator');
    await evaluate(`(() => {
      const v = (s, x) => { document.querySelector(s).value = x; };
      v('#setup-user', 'guru.uji'); v('#setup-name', 'Guru Uji'); v('#setup-pass', 'Sandi-Uji-Browser-1'); v('#setup-pass2', 'Sandi-Uji-Browser-1');
      document.querySelector('#setup-form').requestSubmit(); return true; })()`);
    ok(await waitFor(visible('#login-account'), 10000), 'panel guru: setelah akun dibuat, kembali ke formulir masuk akun');
    await evaluate(`(() => { document.querySelector('#staff-pass').value = 'Sandi-Uji-Browser-1'; document.querySelector('#login-account').requestSubmit(); return true; })()`);
    ok(await waitFor(visible('#tab-admin'), 10000), 'panel guru: masuk dengan akun Administrator, tab Administrator tampil');
    ok(await evaluate(`(() => !document.querySelector('#rekap').offsetParent && Boolean(document.querySelector('#btn-pause').offsetParent))()`), 'panel guru: tab Kelas terbuka, Rekap tersembunyi');
    await evaluate('document.querySelector("#tab-admin").click(), true');
    ok(await waitFor(visible('#staff-section'), 3000) && !(await evaluate(visible('#btn-pause'))), 'panel guru: tab Administrator menampilkan akun staf');
    await evaluate('document.querySelector("#tab-rekap").click(), true');
    ok(await waitFor(visible('#rk-load'), 3000), 'panel guru: tab Rekap Nilai menampilkan tombol Muat rekap');
    ok(await waitFor('(() => /Administrator/.test(document.querySelector("#me-role").textContent) && document.querySelectorAll("#staff-body tr[data-staff]").length === 1)()', 5000),
      'panel guru: peran tampil dan tabel akun staf terisi');
    ok(
      await waitFor(
        '(() => { const l = document.querySelector("#admin-dms"); return l && l.textContent.includes("Halo dari B!") && l.textContent.includes("SosialB") && /duel/i.test(document.querySelector("#btn-duel").textContent); })()',
        5000
      ),
      'panel guru: pesan pribadi siswa terbaca dan tombol saklar sosial tampil'
    );
    await evaluate('document.querySelector("#rk-load").click(), true');
    const rk = await waitFor(
      '(() => { const t = document.querySelector("#rk-table"); return t && t.rows.length > 1 && t.textContent; })()',
      15000
    );
    ok(
      Boolean(rk) && /SiswaUji01/.test(rk) && /pos dikerjakan/i.test(rk),
      'Rekap guru: Ringkasan nilai memuat siswa dan kolom nilai pos dikerjakan'
    );
    for (const v of [
      'jawaban',
      'analisis',
      'tulisan',
      'nilai'
    ]) await evaluate(`document.querySelector('[data-rk-view="${v}"]').click(), true`);
    await sleep(1000);
    report('panel guru & Rekap');
  } catch (err) {
    ok(false, `uji browser berhenti: ${err.message}`);
  } finally {
    cleanup();
  }
  console.log(failures ? `\n${failures} uji browser gagal` : '\nSemua uji browser lulus');
  process.exit(failures ? 1 : 0);
})();
