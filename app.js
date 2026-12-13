/*
 * Alur aplikasi NUTRANTARA:
 *   Beranda (index.html) → Tujuan Pembelajaran → Masuk / Daftar akun → Memuat → Lobi → MAIN → Pilih map → Terjun ke pulau.
 * Tanpa server kelas (hosting statis/berkas lokal) tersedia mode tamu luring.
 */
import * as THREE from './vendor/three/three.module.min.js';
import { createExplorer, createNara, toon, PALETTE } from './characters.js';
import { SUN_DIR, createSkyDome, createCloudSea, cumulusTextures, createCumulus } from './sky.js';
import { createPenjor, createKite, createStupa, createCorn, createTempe, kawungTexture } from './culture.js';
import { applyOutfit } from './fashion.js';

const net = window.NutraNet;
const game = window.NutraGame;
const W3 = window.NutraWorld3D;
const W = window.NUTRANTARA_WORLD;
const MISSIONS = window.NUTRANTARA_MISSIONS || [];
const COLORS = ['#68dce7', '#78f4bd', '#ffd17c', '#ff9f91', '#c58cf0', '#7fa8ff', '#f59e5b', '#f472b6'];
const COLOR_NAMES = {
  '#68dce7': 'toska',
  '#78f4bd': 'hijau mint',
  '#ffd17c': 'kuning emas',
  '#ff9f91': 'merah koral',
  '#c58cf0': 'ungu',
  '#7fa8ff': 'biru',
  '#f59e5b': 'jingga',
  '#f472b6': 'merah muda'
};
const GUEST_KEY = 'nutrantara-guest-v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// net.js tidak punya `off`, jadi pendengar sekali-pakai lewat satu pendengar tetap per peristiwa.
// Tanpa ini setiap terjun/masuk menambah pendengar baru yang tidak pernah dilepas.
const waiters = new Map(); // nama peristiwa → Set<fn>
function waitFor(events, match, ms) {
  return new Promise((resolve) => {
    const finish = (v) => { clearTimeout(timer); events.forEach((ev) => waiters.get(ev).delete(handler)); resolve(v); };
    const handler = (ev, data) => { const r = match(ev, data); if (r !== undefined) finish(r); };
    const timer = setTimeout(() => finish(null), ms);
    events.forEach((ev) => {
      if (!waiters.has(ev)) {
        waiters.set(ev, new Set());
        if (net) net.on(ev, (data) => [...waiters.get(ev)].forEach((fn) => fn(ev, data)));
      }
      waiters.get(ev).add(handler);
    });
  });
}
// Ganti innerHTML hanya bila isinya berubah, agar fokus papan ketik tidak hilang setiap pembaruan berkala.
const lastHTML = new WeakMap();
function setHTML(el, html) { if (lastHTML.get(el) !== html) { lastHTML.set(el, html); el.innerHTML = html; } }

let user = null; // { username, color, offline }
let regColor = COLORS[Math.floor(Math.random() * COLORS.length)];

const TIPS = [
  'Energi yang sama belum tentu berarti komposisi zat gizinya sama.',
  'Pencernaan memecah molekul; penyerapan memindahkan hasilnya ke darah.',
  'Klaim “paling sehat” butuh bukti, bukan hanya satu angka.',
  'Tempe, jagung, kelor, dan ubi adalah pangan lokal kaya manfaat.',
  'Saat beberapa faktor berubah bersamaan, hati-hati menyimpulkan sebab.',
  'Kumpulkan kepingan arsip emas di atas blok tempe melayang!',
  'Tekan 1–4 di dunia untuk emote: lambai, sorak, tari, pikir.'
];

// ---------- Fase ----------
function phase(name) {
  document.body.dataset.phase = name;
  ['tujuan', 'auth', 'loading', 'lobby'].forEach((p) => { $(`#phase-${p}`).hidden = p !== name; });
  $('.shell').hidden = !['game'].includes(name);
  document.body.classList.toggle('in-world', name === 'game');
  if (name === 'lobby') lobby.start(); else lobby.stop();
}

// ---------- Masuk / daftar ----------
function setTab(which, focusTab = false) {
  const login = which === 'login';
  $('#tab-login').setAttribute('aria-selected', String(login));
  $('#tab-register').setAttribute('aria-selected', String(!login));
  // Tab yang tidak aktif keluar dari urutan Tab; panah kiri/kanan berpindah tab (pola ARIA tabs).
  $('#tab-login').tabIndex = login ? 0 : -1;
  $('#tab-register').tabIndex = login ? -1 : 0;
  $('#form-login').hidden = !login;
  $('#form-register').hidden = login;
  (focusTab ? (login ? $('#tab-login') : $('#tab-register')) : (login ? $('#login-user') : $('#reg-user'))).focus();
}
$('#tab-login').addEventListener('click', () => setTab('login'));
$('#tab-register').addEventListener('click', () => setTab('register'));
$('.auth-tabs').addEventListener('keydown', (e) => {
  const keys = { ArrowLeft: 'toggle', ArrowRight: 'toggle', Home: 'login', End: 'register' };
  if (!keys[e.key]) return;
  e.preventDefault();
  const current = $('#tab-login').getAttribute('aria-selected') === 'true' ? 'login' : 'register';
  setTab(keys[e.key] === 'toggle' ? (current === 'login' ? 'register' : 'login') : keys[e.key], true);
});
document.querySelectorAll('.pass-toggle').forEach((b) => b.addEventListener('click', () => {
  const input = document.getElementById(b.dataset.toggle);
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.setAttribute('aria-label', show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi');
}));

function renderColors() {
  $('#reg-colors').innerHTML = COLORS.map(
    (c) => `<button type="button" class="swatch${c === regColor ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Warna ${COLOR_NAMES[c] || c}" aria-pressed="${c === regColor}"></button>`
  ).join('');
}
$('#reg-colors').addEventListener('click', (e) => {
  const b = e.target.closest('[data-color]');
  if (!b) return;
  regColor = b.dataset.color;
  renderColors();
  $(`#reg-colors [data-color="${regColor}"]`).focus(); // tombol digambar ulang: kembalikan fokus papan ketik
});

function authError(form, msg) {
  const el = form.querySelector('.auth-error');
  el.hidden = !msg;
  el.textContent = msg || '';
  if (msg) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }
}

function busy(form, on) {
  form.querySelectorAll('button, input').forEach((x) => { x.disabled = on; });
  form.classList.toggle('busy', on);
}

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const username = $('#login-user').value.trim();
  const password = $('#login-pass').value;
  if (!username || !password) return authError(form, 'Isi nama pengguna dan kata sandi.');
  busy(form, true);
  const r = await net.login({ username, password });
  busy(form, false);
  if (!r.token) return authError(form, r.error || 'Gagal masuk.');
  authError(form, '');
  enter({ username: r.user.username, color: r.user.color }, r.token);
});

$('#form-register').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const username = $('#reg-user').value.trim();
  const password = $('#reg-pass').value;
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return authError(
    form,
    'Nama pengguna 3–20 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.'
  );
  if (password.length < 6) return authError(form, 'Kata sandi minimal 6 karakter.');
  if (password !== $('#reg-pass2').value) return authError(form, 'Kedua kata sandi tidak sama.');
  busy(form, true);
  const r = await net.register({ username, password, color: regColor, classCode: $('#reg-code').value.trim() });
  busy(form, false);
  if (!r.token) return authError(form, r.error || 'Gagal mendaftar.');
  authError(form, '');
  enter({ username: r.user.username, color: r.user.color, isNew: true }, r.token);
});

// ---------- Masuk dengan Google ----------
// Server mengembalikan hasilnya lewat #fragmen: g-token (masuk), g-daftar (akun baru: pilih alias),
// g-linked (akun lama tertaut), g-error. Fragmen dibaca sekali lalu dihapus dari bilah alamat.
const googleBack = (() => {
  const h = new URLSearchParams(location.hash.slice(1));
  const keys = ['g-token', 'g-daftar', 'g-linked', 'g-error'];
  if (!keys.some((k) => h.has(k))) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return { token: h.get('g-token'), isNew: h.has('g-new'), ticket: h.get('g-daftar'), email: h.get('email') || '', alias: h.get('alias') || '', linked: h.has('g-linked'), error: h.get('g-error') };
})();
let googleOn = false;

$('#form-google').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const username = $('#g-user').value.trim();
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return authError(form, 'Nama pengguna 3–20 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.');
  busy(form, true);
  const r = await net.register({ username, googleTicket: form.dataset.ticket, color: regColor, classCode: $('#g-code').value.trim() });
  busy(form, false);
  if (!r.token) return authError(form, r.error || 'Gagal mendaftar.');
  authError(form, '');
  enter({ username: r.user.username, color: r.user.color, google: r.user.google, isNew: true }, r.token);
});

$('#lobby-google').addEventListener('click', async () => {
  const r = await net.googleLink();
  if (r.url) location.assign(r.url);
  else window.alert(r.error || 'Gagal membuka halaman Google.');
});

function showGoogleSignup(ticket, email, alias) {
  phase('auth');
  $('.auth-tabs').hidden = true;
  $('#form-login').hidden = true;
  $('#form-register').hidden = true;
  const form = $('#form-google');
  form.hidden = false;
  form.dataset.ticket = ticket;
  $('#g-email').textContent = email;
  $('#g-user').value = alias || '';
  setTimeout(() => (alias ? $('#g-code') : $('#g-user')).focus(), 50);
}

$('#form-guest').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#guest-name').value.trim().slice(0, 20);
  if (!name) return;
  const guest = { username: name, color: regColor, offline: true };
  try { localStorage.setItem(GUEST_KEY, JSON.stringify(guest)); } catch { /* abaikan */ }
  enter(guest, null);
});

// ---------- Memuat ----------
async function enter(account, token) {
  user = account;
  // Akun kelas tanpa Google boleh menautkannya dari lobi (progres tetap di akun yang sama).
  const gBtn = $('#lobby-google');
  gBtn.hidden = !(googleOn && token && !account.google);
  if (account.google && googleBack && googleBack.linked) { gBtn.hidden = false; gBtn.disabled = true; gBtn.textContent = `Google tertaut ✓ ${account.google === true ? '' : account.google}`; }
  phase('loading');
  const fill = $('#load-fill');
  const step = $('#load-step');
  const bar = fill.parentElement;
  let tipIndex = Math.floor(Math.random() * TIPS.length);
  $('#load-tip').textContent = `💡 ${TIPS[tipIndex]}`;
  const tipTimer = setInterval(() => {
    tipIndex = (tipIndex + 1) % TIPS.length;
    $('#load-tip').textContent = `💡 ${TIPS[tipIndex]}`;
  }, 2200);
  const progress = (k, text) => {
    fill.style.width = `${Math.round(k * 100)}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(k * 100)));
    if (text) step.textContent = text;
  };
  const started = performance.now();

  progress(0.08, 'Menyiapkan akun penjelajah…');
  game.begin(account.username);
  await sleep(250);

  if (token) {
    progress(0.2, 'Menyambung ke server kelas…');
    const wait = waitFor(['welcome', 'join-error'], (ev, data) => (ev === 'welcome' ? 'ok' : data), 6000);
    net.join(token);
    const ok = (await wait) || 'timeout';
    if (ok !== 'ok') {
      clearInterval(tipTimer);
      if (ok && ok.code === 'auth') {
        await net.logout();
        showAuth();
        authError($('#form-login'), 'Sesi berakhir. Silakan masuk lagi.');
        return;
      }
      if (ok && ok.code === 'blocked') { showAuth(); authError($('#form-login'), ok.message); return; }
      game.showToast('Server kelas lambat merespons. Mencoba terus di latar belakang…');
    }
    if (net.me) user.color = net.me.color;
  }

  progress(0.35, 'Membangun Kepulauan NUTRANTARA…');
  await W3.prepare(
    (k) => progress(
      0.35 + k * 0.5,
      k < 0.4 ? 'Menumbuhkan pulau melayang…' : k < 0.8 ? 'Menyalakan jembatan cahaya…' : 'Menyiapkan terminal arsip…'
    )
  );
  progress(0.92, 'Memanggil Nara…');
  const wait = Math.max(0, 1800 - (performance.now() - started));
  await sleep(wait);
  progress(1, 'Siap!');
  await sleep(350);
  clearInterval(tipTimer);
  toLobby(account.isNew);
}

function showAuth() {
  phase('auth');
  setTimeout(() => $('#login-user').focus(), 50);
}

// ---------- Lobi ----------
const lobby = (() => {
  let renderer; let scene; let camera; let hero; let nara; let ring; let clouds = []; let kites = []; let sea = null;
  document.addEventListener('nutra:outfit', (e) => { if (hero) applyOutfit(hero, e.detail || {}); });
  let running = false;
  let yaw = 0.3;
  let drag = null;
  let idleT = 6;
  const clock = new THREE.Clock();
  const canvas = $('#lobby-canvas');

  function build() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#86d4f7');
    scene.fog = new THREE.Fog('#bfe9fb', 22, 65);
    scene.add(createSkyDome({ radius: 150, horizon: '#bfe9fb' }));
    camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight('#f0fbff', '#4d8a5e', 1.7));
    const sun = new THREE.DirectionalLight('#fff0d0', 2.2);
    sun.position.copy(SUN_DIR).multiplyScalar(12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);
    const island = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.5, 32), toon('#62c46f'));
    top.position.y = -0.25; top.receiveShadow = true;
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.4, 0.5, 32), toon('#ecd8a0'));
    sand.position.y = -0.35;
    const cliff = new THREE.Mesh(new THREE.ConeGeometry(3.5, 4.5, 12), toon('#7a5f48'));
    cliff.rotation.x = Math.PI; cliff.position.y = -2.8;
    island.add(top, sand, cliff);
    scene.add(island);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(1.9, 40), new THREE.MeshToonMaterial({
      map: kawungTexture('#f6e3b8', '#b0743a', 2)
    }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.01; plaza.receiveShadow = true; scene.add(plaza);
    [[-2.6, -1.4, false], [2.6, -1.4, true]].forEach(([x, z, flip]) => {
      const p = createPenjor(0.8);
      if (flip) p.scale.x *= -1;
      p.position.set(x, 0, z);
      scene.add(p);
    });
    const stupa = createStupa(0.4); stupa.position.set(2.1, 0, 1.2); scene.add(stupa);
    const corn = createCorn(0.7); corn.position.set(-1.4, 0.18, 1.6); corn.rotation.z = 1.3; scene.add(corn);
    const tempe = createTempe(0.6); tempe.position.set(-0.8, 0.1, 2.0); scene.add(tempe);
    kites = [
      ['#e2553f', '#f5b72b', -4, 5],
      ['#1fc3d3', '#ffffff', 4.5, 6],
      ['#2fa36b', '#f5b72b', 1, 7.5]
    ].map(([a, b, x, y]) => {
      const k = createKite(a, b);
      k.scale.setScalar(0.6);
      k.position.set(x, y, -5);
      scene.add(k);
      return k;
    });
    ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.3, 40), new THREE.MeshBasicMaterial({
      color: '#1fc3d3',
      transparent: true,
      opacity: 0.7
    }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    scene.add(ring);
    hero = createExplorer(user ? user.color : PALETTE.cyan);
    hero.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(hero);
    nara = createNara();
    nara.position.set(-1.9, 0, -0.4);
    nara.scale.setScalar(0.85);
    scene.add(nara);
    sea = createCloudSea({ radius: 110, y: -7, quality: 'high', renderer });
    scene.add(sea);
    const tex = cumulusTextures(3, 'high');
    for (let i = 0; i < 10; i += 1) {
      const c = createCumulus(tex[i % 3], 7 + Math.random() * 7, { opacity: 0.95 });
      c.position.set(-30 + Math.random() * 60, -3 + Math.random() * 9, -28 + Math.random() * 18);
      c.userData.drift = 0.3 + Math.random() * 0.5;
      scene.add(c);
      clouds.push(c);
    }
    canvas.addEventListener('pointerdown', (e) => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (drag !== null) { yaw -= (e.clientX - drag) * 0.008; drag = e.clientX; }
    });
    const release = () => { drag = null; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('lostpointercapture', release);
  }

  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, clock.getDelta());
    const t = clock.elapsedTime;
    const w = canvas.clientWidth; const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    if (drag === null) yaw += dt * 0.08;
    const wide = w > 900;
    const look = new THREE.Vector3(wide ? 0 : 0, 1.1, 0);
    camera.position.set(Math.sin(yaw) * 7, 2.6, Math.cos(yaw) * 7);
    camera.lookAt(look);
    hero.rotation.y += (Math.atan2(camera.position.x, camera.position.z) - hero.rotation.y) * Math.min(1, dt * 3);
    hero.userData.animate(dt, { speed: 0 });
    nara.userData.animate(dt);
    nara.rotation.y = Math.atan2(camera.position.x - nara.position.x, camera.position.z - nara.position.z) * 0.6;
    ring.scale.setScalar(1 + Math.sin(t * 2) * 0.06);
    clouds.forEach((c) => { c.position.x += c.userData.drift * dt; if (c.position.x > 30) c.position.x = -30; });
    if (sea) sea.userData.update(dt);
    kites.forEach((k, i) => {
      k.position.y += Math.sin(t * 1.3 + i) * 0.004;
      k.rotation.z = Math.sin(t * 1.1 + i) * 0.3;
      k.userData.tail.forEach((b, j) => { b.position.x = Math.sin(t * 5 + j + i) * 0.1 * j; });
    });
    idleT -= dt;
    if (idleT <= 0) {
      idleT = 7 + Math.random() * 5;
      hero.userData.emote(['wave', 'think', 'cheer'][Math.floor(Math.random() * 3)]);
    }
    renderer.render(scene, camera);
  }

  return {
    start() {
      if (running) return;
      try { if (!renderer) build(); } catch { canvas.hidden = true; return; }
      if (user) hero.userData.setColor(user.color);
      if (window.NutraShop) applyOutfit(hero, window.NutraShop.wear); // busana Butik Nusantara
      running = true;
      clock.getDelta();
      loop();
    },
    stop() { running = false; },
    emote(name) {
      if (hero) hero.userData.emote(name);
      if (nara && name === 'cheer') nara.userData.react('celebrate', 1.4);
    }
  };
})();

function renderLobby() {
  const st = game.state;
  $('#lobby-name').textContent = user ? user.username : '—';
  $('#lobby-score').textContent = String(game.computeScore());
  $('#lobby-seals').textContent = `${game.sealCount()}/6`;
  let shards = 0;
  try {
    shards = (JSON.parse(
      localStorage.getItem(`nutrantara-shards-v1:${(st.alias || '').toLocaleLowerCase('id')}`)
    ) || []).length;
  } catch { /* abaikan */ }
  $('#lobby-shards').textContent = String(shards);
  setHTML(
    $('#lobby-badges'),
    MISSIONS.map(
      (m) => `<span class="${st.posts[m.id].sealed ? 'on' : ''}" title="Pos ${m.id} ${m.title} ${m.titleEm}">${st.posts[m.id].sealed ? '✦' : m.id}</span>`
    ).join('')
  );
  const online = net && net.online;
  $('#lobby-conn').textContent = user && user.offline
      ? '○ MODE TAMU (LURING)'
      : online ? '● TERSAMBUNG KE SERVER KELAS' : '◌ MENYAMBUNG…';
  $('#lobby-conn').dataset.on = String(Boolean(online));
  const friends = online ? [...net.players.values()] : [];
  $('#lobby-count').textContent = String(friends.length);
  setHTML($('#lobby-friends'), friends.length
    ? friends.map(
      (p) => `<li><i style="background:${esc(p.color)}"></i><b>${net.isTeammate(p.id) ? '🤝 ' : ''}${esc(p.alias)}</b><span>${p.zone === 'world' ? (W.isPost(W.islandAt(
        p.tx ?? p.x,
        p.ty ?? p.y
      )) ? `di Pos ${W.islandAt(p.tx ?? p.x, p.ty ?? p.y)}` : 'menjelajah') : 'di lobi'} · ✦${p.seals || 0}</span></li>`
    ).join('')
    : `<li class="empty">${user && user.offline
        ? 'Main sendiri dalam mode tamu.'
        : 'Belum ada teman lain yang daring.'}</li>`);
  const ann = online && net.settings.announcement;
  $('#lobby-ann').hidden = !ann;
  if (ann) $('#lobby-ann').innerHTML = `<b>PENGUMUMAN GURU</b> ${esc(ann)}`;
  const next = MISSIONS.find((m) => !st.posts[m.id].sealed);
  setHTML($('#lobby-next'), next
    ? `<span>POS ${String(next.id).padStart(
      2,
      '0'
    )} · ${esc(next.location)}</span><b>${esc(next.title)} ${esc(next.titleEm)}</b><small>${game.isUnlocked(next.id)
        ? 'Siap — tekan MAIN lalu terjun!'
        : esc(game.lockMessage(next.id))}</small>`
    : '<b>Ekspedisi selesai ✦</b><small>Semua segel aktif. Bantu temanmu!</small>');
  renderParty();
}

function toLobby(isNew) {
  W3.leave();
  if (window.NutraWorld2D) window.NutraWorld2D.stop();
  if (net) net.sendZone('lobby');
  phase('lobby');
  renderLobby();
  setTimeout(() => $('#lobby-play').focus(), 80);
  if (isNew) game.showToast(`Akun ${user.username} siap! Tekan MAIN untuk memilih map.`);
}

// ---------- Regu mabar (kode undangan) ----------
// Tautan undangan: play.html?regu=KODE → otomatis bergabung setelah masuk ke lobi.
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
let pendingInvite = cleanCode(new URLSearchParams(location.search).get('regu')) || null;
let partyIds = null;

function partyMsg(text, warn = false) {
  const el = $('#party-msg');
  el.textContent = text || '';
  el.dataset.warn = String(warn);
}

function memberStatus(m) {
  if (net.me && m.id === net.me.id) return 'kamu';
  const live = net.players.get(m.id);
  if (!live) return '○ luring';
  if (live.zone !== 'world') return '● di lobi';
  const isl = W.islandAt(live.tx ?? live.x, live.ty ?? live.y);
  if (W.isPost(isl)) return `● di Pos ${isl}`;
  const found = W.islands.find((i) => i.id === isl);
  return `● ${found ? found.name : 'di jembatan'}`;
}

function renderParty() {
  const offline = !net || (user && user.offline);
  const online = net && net.online;
  $('#party-create').disabled = !online;
  $('#party-join').querySelectorAll('input,button').forEach((el) => { el.disabled = !online; });
  if (offline) {
    $('#party-none').hidden = false; $('#party-in').hidden = true;
    partyMsg('Regu proyek butuh server kelas. Dalam mode tamu kamu bermain solo dan memegang semua peran.');
    return;
  }
  if (online && pendingInvite) {
    const code = pendingInvite;
    pendingInvite = null;
    try { history.replaceState(null, '', location.pathname); } catch { /* abaikan */ }
    if (!net.party || net.party.code !== code) { net.partyJoin(code); partyMsg(`Bergabung ke regu ${code}…`); }
  }
  const party = online ? net.party : null;
  $('#party-none').hidden = Boolean(party);
  $('#party-in').hidden = !party;
  if (!party) return;
  $('#party-code-text').textContent = party.code;
  const sc = window.NutraTeam ? window.NutraTeam.scenario() : null;
  setHTML($('#party-scn'), sc ? `<b>${esc(sc.name)}</b> ${esc(sc.text)}` : '');
  setHTML($('#party-members'), party.members.map((m) => {
    const me = net.me && m.id === net.me.id;
    const live = net.players.get(m.id);
    const canJoin = !me && live && live.zone === 'world';
    return `<li><i style="background:${esc(m.color)}"></i><b>${esc(m.alias)}${m.id === party.leaderId
        ? ' <span title="Pembuat regu">👑</span>'
        : ''}</b><span>${esc(memberStatus(m))}</span>${canJoin
        ? `<button type="button" class="button button-primary party-go" data-friend="${esc(m.id)}">Terjun ke dia ↓</button>`
        : ''}</li>`;
  }).join('') + (party.members.length < 2
      ? '<li class="empty">Belum ada teman. Bagikan kode di atas, atau mulai solo dulu.</li>'
      : `<li class="empty">${party.members.length}/${party.max} anggota · peran berputar setiap pos</li>`));
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* http di jaringan kelas: pakai cara lama */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

let dropping = false; // cegah klik ganda mengirim dua permintaan terjun
async function dropToFriend(friendId) {
  if (dropping) return;
  dropping = true;
  const friend = net.players.get(friendId);
  const wait = waitFor([
    'spawned',
    'spawn-denied'
  ], (ev, msg) => (msg && msg.friend === friendId ? msg : undefined), 4000);
  net.spawnNear(friendId);
  const res = await wait;
  dropping = false;
  if (!res || res.message) { game.showToast((res && res.message) || 'Server tidak merespons. Coba lagi.'); return; }
  phase('game');
  game.goTo('world');
  const in3d = W3.dropTo(res.island, res.x, res.y);
  if (!in3d && window.NutraWorld2D) { window.NutraWorld2D.placeAt(res.x, res.y); window.NutraWorld2D.start(); }
  const name = friend ? friend.alias : 'temanmu';
  game.showToast(
    res.near ? `Terjun ke dekat ${name}! 🤝` : `Pulau ${name} belum terbuka untukmu, jadi kamu mendarat di dekat sana.`
  );
}

$('#party-create').addEventListener('click', () => { net.partyCreate(); partyMsg('Membuat regu…'); });
$('#party-join').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = cleanCode($('#party-code').value);
  if (code.length !== 6) { partyMsg('Kode regu terdiri dari 6 huruf/angka.', true); $('#party-code').focus(); return; }
  net.partyJoin(code);
  partyMsg(`Bergabung ke regu ${code}…`);
});
$('#party-copy').addEventListener('click', async () => {
  const ok = await copyText(net.party.code);
  partyMsg(ok ? `Kode ${net.party.code} disalin. Kirim ke temanmu!` : `Salin manual: ${net.party.code}`, !ok);
});
$('#party-link').addEventListener('click', async () => {
  const link = `${location.origin}${location.pathname}?regu=${net.party.code}`;
  const ok = await copyText(link);
  partyMsg(ok ? 'Tautan undangan disalin. Teman yang membukanya langsung bergabung.' : `Salin manual: ${link}`, !ok);
});
$('#party-leave').addEventListener('click', () => { net.partyLeave(); partyMsg('Kamu keluar dari regu.'); });
$('#party-members').addEventListener('click', (e) => {
  const b = e.target.closest('[data-friend]');
  if (b) dropToFriend(b.dataset.friend);
});

if (net) {
  net.on('party', (party) => {
    const ids = party ? party.members.map((m) => m.id) : null;
    if (party && partyIds && party.code === partyIds.code) {
      party.members.filter((m) => !partyIds.ids.includes(m.id)).forEach((m) => game.showToast(`🤝 ${m.alias} bergabung ke regumu!`));
    }
    partyIds = party ? { code: party.code, ids } : null;
    if (party) partyMsg('');
    if (document.body.dataset.phase === 'lobby') renderParty();
  });
  net.on('party-error', (message) => { partyMsg(message, true); game.showToast(message); });
}

document.querySelectorAll('[data-lemote]').forEach(
  (b) => b.addEventListener('click', () => lobby.emote(b.dataset.lemote))
);
$('#lobby-play').addEventListener('click', toMaps);
document.querySelectorAll('.lobby-btn[data-go]').forEach((b) => b.addEventListener('click', () => {
  phase('game');
  game.goTo(b.dataset.go);
}));
$('#nav-lobby').addEventListener('click', () => toLobby(false));
$('#lobby-logout').addEventListener('click', async () => {
  if (!window.confirm('Keluar dari akun ini?')) return;
  if (user && user.offline) { try { localStorage.removeItem(GUEST_KEY); } catch { /* abaikan */ } }
  else await net.logout();
  game.end();
  location.replace('play.html');
});

if (net) {
  ['players', 'settings', 'leaderboard', 'status', 'welcome'].forEach((ev) => net.on(ev, () => {
    if (document.body.dataset.phase === 'lobby') renderLobby();
  }));
  setInterval(() => { if (document.body.dataset.phase === 'lobby') renderLobby(); }, 3000);
  net.on('reset', () => { if (document.body.dataset.phase === 'game') toLobby(false); });
}

// ---------- Pilih map & terjun ----------
function toMaps() {
  phase('game');
  game.goTo('world');
  W3.showOverview({ onBack: () => toLobby(false), onDrop: dropTo });
}

async function dropTo(id) {
  let px; let py;
  if (net && net.online) {
    if (dropping) return;
    dropping = true;
    const wait = waitFor([
      'spawned',
      'spawn-denied'
    ], (ev, msg) => (msg && msg.island === id && msg.friend === undefined ? msg : undefined), 4000);
    net.spawn(id);
    const res = await wait;
    dropping = false;
    if (!res || res.type === 'spawn-denied' || res.message) {
      game.showToast((res && res.message) || 'Server tidak merespons. Coba lagi.');
      return;
    }
    px = res.x; py = res.y;
  } else {
    const sealed = MISSIONS.filter((m) => game.state.posts[m.id].sealed).map((m) => m.id);
    if (!W.allowedIslands(sealed, null).has(id)) { game.showToast(game.lockMessage(id)); return; }
    const st = W.stations.find((s) => s.id === id);
    const isl = W.islands.find((i) => i.id === id);
    // Pos: di depan portal; pulau jelajah: di tengah pulau; alun-alun: titik kumpul.
    px = st ? st.x : id === 0 ? W.spawn.x : isl.cx; py = st ? st.y + 20 : id === 0 ? W.spawn.y : isl.cy + isl.ry * 0.62;
  }
  const in3d = W3.dropTo(id, px, py);
  if (!in3d && window.NutraWorld2D) { window.NutraWorld2D.placeAt(px, py); window.NutraWorld2D.start(); }
}

// ---------- Mulai ----------
// Halaman awal: Tujuan Pembelajaran selalu tampil lebih dulu, sebelum login/daftar atau sesi dilanjutkan.
function showTujuan() {
  return new Promise((resolve) => {
    const btn = $('#tujuan-next');
    const early = window.NUTRA_TUJUAN; // dari tujuan-awal.js: halaman sudah tampil sebelum modul siap
    if (early) {
      early.ready = true;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = early.label;
      if (early.done) { resolve(); return; } // pemain sudah menekan "lanjut" saat modul masih dimuat
    }
    phase('tujuan');
    setTimeout(() => btn.focus({ preventScroll: true }), 50);
    btn.addEventListener('click', resolve, { once: true });
  });
}

// ---------- Perjalanan cepat & tunggangan (Sesi 2, ide #1; aturan di rpg-data.js milik Agent 4) ----------
// Tombol 🧭 di HUD dunia atau tombol T membuka dialog. Daring: server yang memutuskan (NutraNet.travel/mount).
// Luring/tamu: aturan yang sama (travelCheck/mountsFor) dihitung di sini, lalu NutraWorld3D.travelTo bila tersedia.
// Hanya kenyamanan bergerak: tidak mengubah skor, rapor, XP, atau saldo Butik.
const travelUI = (() => {
  const R = window.NUTRANTARA_RPG;
  if (!R || !R.travelCheck || !R.TRAVEL_POINTS) return null;
  const dlg = $('#travel-dialog');
  const LOCAL_KEY = () => `nutrantara-jalan-v1:${(game.state.alias || '').toLocaleLowerCase('id')}`;
  const online = () => Boolean(net && net.online && !(user && user.offline));
  const islandName = (id) => { const i = W.islands.find((x) => x.id === id); return i ? i.name : `Pulau ${id}`; };
  const kindLabel = (id) => (id === 0 ? 'Titik kumpul' : W.isPost(id) ? `Pos ${id}` : 'Pulau jelajah');
  let pending = null; // tujuan yang sedang menunggu jawaban server
  let message = '';

  function localState() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY())) || {}; } catch { return {}; } }
  function saveLocal(patch) {
    try { localStorage.setItem(LOCAL_KEY(), JSON.stringify({ ...localState(), ...patch })); } catch { /* abaikan */ }
  }
  function discoveredIslands() {
    try {
      return JSON.parse(
        localStorage.getItem(`nutrantara-pulau-v1:${(game.state.alias || '').toLocaleLowerCase('id')}`)
      ) || [];
    } catch { return []; }
  }
  function here() { const id = W3 && W3.island; return Number.isInteger(id) ? id : null; }
  /** Titik terbuka, jeda, dan tunggangan: dari server saat daring, dihitung lokal saat luring. */
  function info() {
    const ms = online() ? net.mountState : null;
    if (ms) return {
      open: (ms.travel && ms.travel.open) || [],
      nextAt: (ms.travel && ms.travel.nextAt) || 0,
      mounts: ms.open || [],
      mount: ms.mount || null
    };
    const loc = localState();
    const open = R.travelPoints(game.state, { visited: loc.visits || [], islands: discoveredIslands() });
    const view = window.NutraRPG && window.NutraRPG.view;
    const mounts = R.mountsFor ? R.mountsFor(view) : [];
    return {
      open,
      nextAt: (Number(loc.lastAt) || 0) + R.TRAVEL_GAP_MS,
      mounts,
      mount: mounts.includes(loc.mount) ? loc.mount : null
    };
  }
  function check(to, inf) {
    const s = net ? net.settings : {};
    const sealed = MISSIONS.filter((m) => game.state.posts[m.id] && game.state.posts[m.id].sealed).map((m) => m.id);
    const allowed = online() ? null : [...W.allowedIslands(sealed, null)];
    return R.travelCheck({
      from: here(),
      to,
      now: Date.now(),
      lastAt: inf.nextAt - R.TRAVEL_GAP_MS,
      open: inf.open,
      paused: online() && s.paused,
      frozen: online() && s.movementLocked,
      allowed
    });
  }

  function render() {
    if (!dlg.open) return;
    // Daftar digambar ulang tiap detik (hitung mundur): kembalikan fokus papan ketik ke tombol yang sama.
    const fa = document.activeElement;
    const keep = fa && dlg.contains(fa)
        ? (fa.dataset.travel !== undefined
            ? `[data-travel="${fa.dataset.travel}"]`
            : fa.dataset.mount !== undefined ? `[data-mount="${fa.dataset.mount}"]` : null)
        : null;
    const inf = info();
    const wait = Math.max(0, Math.ceil((inf.nextAt - Date.now()) / 1000));
    $('#travel-wait').textContent = wait
        ? `Perjalanan cepat berikutnya bisa dalam ${wait} detik.`
        : 'Perjalanan cepat siap dipakai.';
    setHTML($('#travel-list'), R.TRAVEL_POINTS.map((id) => {
      const isHere = here() === id;
      const open = inf.open.includes(id);
      const c = check(id, inf);
      const state = isHere
          ? '📍 Kamu di sini'
          : !open ? '🔒 Belum dikunjungi' : c.ok ? '✓ Siap dituju' : `⏳ ${c.message}`;
      const disabled = isHere || !open || pending !== null;
      return `<li class="${open ? 'open' : 'locked'}${isHere ? ' here' : ''}"><button type="button" data-travel="${id}" ${disabled ? 'aria-disabled="true"' : ''} aria-describedby="travel-st-${id}"><b>${esc(islandName(id))}</b><small>${esc(kindLabel(id))}</small></button><span id="travel-st-${id}">${esc(pending === id ? '… menunggu server' : state)}</span></li>`;
    }).join(''));
    const mounts = R.MOUNTS || [];
    setHTML($('#travel-mounts'), [`<button type="button" class="travel-mount" data-mount="" aria-pressed="${!inf.mount}"><b><span aria-hidden="true">🚶</span> Jalan kaki</b><small>Kecepatan biasa</small></button>`, ...mounts.map((m) => {
      const ok = inf.mounts.includes(m.id);
      return `<button type="button" class="travel-mount" data-mount="${esc(m.id)}" aria-pressed="${inf.mount === m.id}" ${ok ? '' : 'aria-disabled="true"'}><b><span aria-hidden="true">${esc(m.icon)}</span> ${esc(m.name)}</b><small>${ok
          ? `×${m.speed} kecepatan`
          : `🔒 Level ${m.level}${m.quests ? ` + ${m.quests} quest warga` : ''}`}</small></button>`;
    })].join(''));
    setHTML($('#travel-msg'), esc(message));
    if (keep) { const back = dlg.querySelector(keep); if (back && document.activeElement !== back) back.focus(); }
  }

  function setMount(id) {
    const inf = info();
    if (id && !inf.mounts.includes(id)) {
      const m = R.mountById(id);
      message = m
          ? `${m.name} terbuka di Level ${m.level}${m.quests ? ` dan ${m.quests} quest warga` : ''}.`
          : 'Tunggangan tidak dikenal.';
      render();
      return;
    }
    if (online()) { net.mount(id || null); message = 'Mengganti tunggangan…'; render(); return; }
    saveLocal({ mount: id || null });
    document.dispatchEvent(new CustomEvent('nutra:mount', { detail: id || null }));
    const m = id && R.mountById(id);
    message = m ? `Kamu menunggang ${m.name}.` : 'Kamu berjalan kaki.';
    render();
  }

  async function go(to) {
    const inf = info();
    const c = check(to, inf);
    if (!c.ok) { message = c.message; render(); return; }
    if (online()) {
      pending = to; message = `Menuju ${islandName(to)}…`; render();
      const wait = waitFor(['travel'], (ev, msg) => (msg && Number(msg.to) === to ? msg : undefined), 5000);
      net.travel(to);
      const res = await wait;
      pending = null;
      if (!res || !res.ok) { message = (res && res.message) || 'Server tidak merespons. Coba lagi.'; render(); return; }
      dlg.close();
      game.showToast(`🧭 Tiba di ${islandName(to)}.`);
      return;
    }
    if (!W3 || typeof W3.travelTo !== 'function') {
      message = 'Perjalanan cepat luring belum tersedia di versi dunia ini.';
      render();
      return;
    }
    // travelTo: true = tiba, 'pending' = menunggu server, false = ditolak dunia 3D.
    const done = W3.travelTo(to);
    if (done === false) {
      message = 'Perjalanan cepat tidak bisa dilakukan sekarang. Coba lagi sebentar.';
      render();
      return;
    }
    saveLocal({ lastAt: Date.now() });
    dlg.close();
    game.showToast(`🧭 Tiba di ${islandName(to)}.`);
  }

  function open() {
    if (document.body.dataset.phase !== 'game' || !W3 || W3.mode !== 'play' || dlg.open) return;
    message = '';
    dlg.showModal();
    render();
    const first = dlg.querySelector('[data-travel]:not([aria-disabled])') || $('#travel-close');
    first.focus();
  }

  // Catat pos yang pernah dimasuki (luring) agar titiknya terbuka seperti di server.
  setInterval(() => {
    if (online() || document.body.dataset.phase !== 'game') return;
    const id = here();
    if (id === null) return;
    const loc = localState();
    const visits = loc.visits || [];
    if (!visits.includes(id)) saveLocal({ visits: [...visits, id] });
  }, 3000);
  setInterval(render, 1000);

  dlg.addEventListener('keydown', (e) => e.stopPropagation()); // jangan gerakkan karakter saat dialog terbuka
  $('#travel-close').addEventListener('click', () => dlg.close());
  $('#travel-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-travel]');
    if (b && !b.hasAttribute('aria-disabled')) go(Number(b.dataset.travel)); else if (b) {
      const id = Number(b.dataset.travel);
      message = here() === id ? 'Kamu sudah berada di sini.' : check(id, info()).message || '';
      render();
    }
  });
  $('#travel-mounts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mount]');
    if (b) setMount(b.dataset.mount || null);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = document.activeElement;
    if (t
        && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    open();
  });
  if (net) net.on('mount', (msg) => {
    if (!msg) return;
    if (msg.ok) document.dispatchEvent(new CustomEvent('nutra:mount', { detail: msg.mount || null }));
    if (dlg.open) {
      const m = msg.mount && R.mountById(msg.mount);
      message = msg.ok ? (m ? `Kamu menunggang ${m.name}.` : 'Kamu berjalan kaki.') : msg.message || '';
      render();
    }
  });
  // Tombol di HUD dunia 3D (di samping chip tas Kampung).
  setInterval(() => {
    const host = $('.w3-hud-left');
    if (!host || $('#travel-chip')) return;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.id = 'travel-chip';
    chip.className = 'w3-chip travel-chip';
    chip.title = 'Perjalanan cepat & tunggangan (tombol T)';
    chip.dataset.key = 'T';
    chip.innerHTML = '<i aria-hidden="true">🧭</i><small>Jalan</small>';
    chip.addEventListener('click', open);
    host.append(chip);
  }, 1500);
  return { open };
})();

(async function boot() {
  renderColors();
  const statusReq = net ? net.serverStatus() : Promise.resolve(null);
  if (!googleBack) await showTujuan(); // kembali dari halaman Google: langsung lanjut
  const status = await statusReq;
  if (!status) {
    $('.auth-tabs').hidden = true;
    $('#form-login').hidden = true;
    $('#form-register').hidden = true;
    $('#auth-offline').hidden = false;
    let guest = null;
    try { guest = JSON.parse(localStorage.getItem(GUEST_KEY)); } catch { /* abaikan */ }
    if (guest && guest.username) { enter(guest, null); return; }
    phase('auth');
    $('#guest-name').focus();
    return;
  }
  $('#reg-code-wrap').hidden = !status.needsClassCode;
  $('#g-code-wrap').hidden = !status.needsClassCode;
  googleOn = Boolean(status.google);
  document.querySelectorAll('.auth-google').forEach((el) => { el.hidden = !googleOn; });
  const g = googleBack || {};
  if (g.ticket) { showGoogleSignup(g.ticket, g.email, g.alias); return; }
  if (g.token) {
    const s = await net.adoptToken(g.token);
    if (s) { enter({ username: s.user.username, color: s.user.color, google: s.user.google, isNew: g.isNew }, s.token); return; }
  }
  const session = await net.resume();
  if (session && session.user) {
    enter({ username: session.user.username, color: session.user.color, google: session.user.google }, session.token);
    if (g.error) setTimeout(() => window.alert(g.error), 400); // mis. gagal menautkan Google
    return;
  }
  const want = new URLSearchParams(location.search).get('mode');
  showAuth();
  if (want === 'daftar') setTab('register');
  if (g.error || g.token) authError($('#form-login'), g.error || 'Sesi Google berakhir. Silakan masuk lagi.');
})();
