/*
 * Panel kendali guru NUTRANTARA.
 * Tersambung ke server kelas lewat /ws memakai akun staf (sejak 2.2), atau PIN selama akun belum dibuat.
 */
(() => {
  const W = window.NUTRANTARA_WORLD;
  const MISSIONS = window.NUTRANTARA_MISSIONS || [];
  const PIN_KEY = 'nutrantara-admin-pin';
  const TOKEN_KEY = 'nutrantara-staff-token';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const pad = (n) => String(n).padStart(2, '0');

  let ws = null;
  let authed = false;
  let pin = sessionStorage.getItem(PIN_KEY) || '';
  let token = sessionStorage.getItem(TOKEN_KEY) || '';
  let me = null; // { username, name, role, pinMode?, mustChange? }
  let perms = new Set();
  let sudoActs = new Set();
  let sudoUntil = 0;
  let snapshot = null;
  const positions = new Map();
  let selected = null; // id pemain yang dipilih untuk dipindahkan
  let toastTimer;
  let mapLoop = false; // satu putaran requestAnimationFrame saja, juga setelah tersambung ulang

  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  // ---------- Catatan validasi server dalam bahasa yang mudah dibaca ----------
  // Bentuk catatan dari server: "2026-12-04T02:10:00.000Z · Pos 3: segel tidak memenuhi syarat dan dibatalkan".
  // Bila server kelak menambahkan alasan setelah "dibatalkan" (mis. "dibatalkan: alasan Paspor kurang dari 20
  // karakter"), alasan itu ikut ditampilkan.
  const SEAL_RULES = {
    analysis: 'Syarat segel: kedua tantangan sudah dijawab, pos sebelumnya sudah tersegel, dan alasan Paspor minimal 20 karakter.',
    project: 'Syarat segel Pos 6: Pos 5 sudah tersegel, serta rancangan awal, telaah, dan revisi menu sudah disimpan.'
  };
  function explainFlag(raw) {
    const text = String(raw || '');
    const m = text.match(/^(\S+) · (.*)$/);
    const at = m && !Number.isNaN(Date.parse(m[1])) ? m[1] : null;
    const body = m && at ? m[2] : text;
    const pm = body.match(/^Pos (\d+)/);
    const pos = pm ? Number(pm[1]) : null;
    const mission = pos ? MISSIONS.find((x) => x.id === pos) : null;
    const posName = mission ? `Pos ${pos} · ${mission.title} ${mission.titleEm}` : pos ? `Pos ${pos}` : 'Progres';
    if (/segel .*dibatalkan/.test(body)) {
      const extra = (body.split(/dibatalkan[:,;]?\s*/)[1] || '').trim();
      const rule = mission && mission.type === 'project' ? SEAL_RULES.project : SEAL_RULES.analysis;
      return {
        kind: 'seal',
        at,
        pos,
        title: `Segel ${posName} dibatalkan`,
        detail: extra ? `Alasan: ${extra}. ${rule}` : `Syaratnya belum lengkap saat diperiksa server. ${rule}`
      };
    }
    if (/tanpa jawaban/.test(body)) return {
      kind: 'answer',
      at,
      pos,
      title: `${posName}: tantangan kosong`,
      detail: 'Tantangan ditandai selesai tetapi tidak ada jawabannya, jadi dikembalikan menjadi belum dijawab.'
    };
    if (/terkunci tidak bisa diganti/.test(body)) return {
      kind: 'answer',
      at,
      pos,
      title: `${posName}: jawaban coba diganti`,
      detail: 'Jawaban yang sudah terkunci tidak bisa diubah; server mempertahankan jawaban pertama.'
    };
    if (/varian/.test(body)) return {
      kind: 'variant',
      at,
      pos,
      title: `${posName}: kasus diganti`,
      detail: 'Nomor kasus (varian) tidak boleh berubah; server mengembalikannya ke kasus semula.'
    };
    return { kind: 'other', at, pos, title: posName, detail: body };
  }
  const flagTime = (at) => (at ? new Date(at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const flagLine = (f) => {
    const e = explainFlag(f);
    return `${e.at ? `${flagTime(e.at)} · ` : ''}${e.title}. ${e.detail}`;
  };

  // Notifikasi segel batal: catatan yang sudah ada saat panel dibuka dianggap lama; yang datang sesudahnya ditandai
  // "BARU".
  const SEEN_KEY = 'nutrantara-admin-segel-dibaca';
  let seenSeal = null; // Set kunci catatan yang sudah dibaca
  try {
    const saved = JSON.parse(sessionStorage.getItem(SEEN_KEY));
    if (Array.isArray(saved)) seenSeal = new Set(saved);
  } catch { /* abaikan */ }
  const sealKey = (p, f) => `${p.id}|${f}`;
  function renderSealAlerts() {
    const list = [];
    snapshot.players.forEach((p) => (p.flags || []).forEach((f) => {
      const e = explainFlag(f);
      if (e.kind === 'seal') list.push({ p, f, e });
    }));
    list.sort((a, b) => String(b.e.at || '').localeCompare(String(a.e.at || '')));
    const first = seenSeal === null;
    if (first) seenSeal = new Set(list.map((x) => sealKey(x.p, x.f)));
    const fresh = list.filter((x) => !seenSeal.has(sealKey(x.p, x.f)));
    const announced = new Set(JSON.parse($('#seal-alerts').dataset.announced || '[]'));
    const newly = fresh.filter((x) => !announced.has(sealKey(x.p, x.f)));
    if (newly.length) {
      const msg = newly.length === 1
          ? `⚠ ${newly[0].p.alias}: ${newly[0].e.title}.`
          : `⚠ ${newly.length} segel siswa dibatalkan server.`;
      toast(msg);
      $('#seal-alert-live').textContent = msg;
      newly.forEach((x) => announced.add(sealKey(x.p, x.f)));
      $('#seal-alerts').dataset.announced = JSON.stringify([...announced]);
    }
    $('#seal-alerts').hidden = !list.length;
    $('#seal-alerts-read').hidden = !fresh.length;
    setBadge('#tab-badge-siswa', fresh.length ? `⚠ ${fresh.length}` : '');
    $('#seal-alerts-title').textContent = `⚠ SEGEL DIBATALKAN SERVER · ${list.length}${fresh.length ? ` (${fresh.length} BARU)` : ''}`;
    $('#seal-alert-list').innerHTML = list.slice(0, 30).map((x) => {
      const isNew = !seenSeal.has(sealKey(x.p, x.f));
      return `<li class="${isNew ? 'new' : ''}"><div><b>${isNew ? '<span class="tag warn">BARU</span> ' : ''}${esc(x.p.alias)} · ${esc(x.e.title)}</b><span>${esc(x.e.detail)}</span>${x.e.at
          ? `<time datetime="${esc(x.e.at)}">${esc(flagTime(x.e.at))}</time>`
          : ''}</div><button type="button" class="button button-secondary admin-small" data-alert-detail="${esc(x.p.id)}">Lihat detail</button></li>`;
    }).join('') + (list.length > 30
        ? `<li class="more-note">${list.length - 30} catatan lama lainnya ada di Detail tiap siswa.</li>`
        : '');
  }
  $('#seal-alerts-read').addEventListener('click', () => {
    if (!snapshot) return;
    snapshot.players.forEach((p) => (p.flags || []).forEach((f) => seenSeal.add(sealKey(p, f))));
    try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seenSeal].slice(-500))); } catch { /* abaikan */ }
    renderSealAlerts();
  });
  $('#seal-alert-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-alert-detail]');
    if (b) command('detail', { playerId: b.dataset.alertDetail });
  });

  function setConn(state, text) { const el = $('#admin-conn'); el.dataset.state = state; el.textContent = text; }

  function send(msg) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); else toast('Belum tersambung ke server.');
  }

  // ---------- Hak per peran & konfirmasi ulang (sejak 2.2) ----------
  // Server yang menegakkan; di sini tombol yang tidak diizinkan hanya disembunyikan.
  const ROLE_LABEL = { administrator: '🛡 Administrator', guru: '📘 Guru', pengamat: '👁 Pengamat' };
  const can = (action) => perms.has(action);
  const ACT_PERM = { select: 'teleport', spawn: 'teleport' };
  function applyPerms(root = document) {
    root.querySelectorAll('[data-perm]').forEach((el) => { el.hidden = !can(el.dataset.perm); });
    root.querySelectorAll('[data-act]').forEach((el) => { el.hidden = !can(ACT_PERM[el.dataset.act] || el.dataset.act); });
    root.querySelectorAll('[data-dissolve]').forEach((el) => { el.hidden = !can('team-dissolve'); });
    root.querySelectorAll('[data-del]').forEach((el) => { el.hidden = !can('delete-chat'); });
    root.querySelectorAll('[data-del-dm]').forEach((el) => { el.hidden = !can('delete-dm'); });
    root.querySelectorAll('[data-rubric]').forEach((el) => { el.disabled = !can('pjbl-rubric'); });
    root.querySelectorAll('details.more').forEach((d) => { d.hidden = ![...d.querySelectorAll('[data-act]')].some((b) => !b.hidden); });
  }
  // Tabel, regu, obrolan, dan detail digambar ulang terus: terapkan hak setiap kali isinya berganti.
  const permObs = new MutationObserver((list) => { if (authed) list.forEach((r) => { if (r.target.nodeType === 1) applyPerms(r.target); }); });
  ['#admin-view', '#detail-body'].forEach((sel) => permObs.observe($(sel), { childList: true, subtree: true }));

  // ---------- Tab panel (Kelas · Siswa & Regu · Rekap Nilai · Obrolan & Pesan · Administrator) ----------
  const TAB_KEY = 'nutrantara-admin-tab';
  const TABS = ['kelas', 'siswa', 'rekap', 'pesan', 'admin'];
  const tabOk = (name) => TABS.includes(name) && (name !== 'admin' || can('staff-list'));
  let tab = TABS.find((t) => location.hash === `#${t}`) || sessionStorage.getItem(TAB_KEY) || 'kelas';
  let unreadPesan = 0;
  function setBadge(id, text) { const b = $(id); b.hidden = !text; b.textContent = text || ''; }
  function showTab(name, focus) {
    tab = tabOk(name) ? name : 'kelas';
    document.querySelectorAll('[data-tab]').forEach((el) => el.classList.toggle('tab-off', el.dataset.tab !== tab));
    document.querySelectorAll('[data-tab-btn]').forEach((b) => {
      const on = b.dataset.tabBtn === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    sessionStorage.setItem(TAB_KEY, tab);
    if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
    if (tab === 'pesan') { unreadPesan = 0; setBadge('#tab-badge-pesan', ''); }
    if (tab === 'admin') loadHealth();
  }
  function bumpPesan() { if (tab !== 'pesan' && authed) { unreadPesan += 1; setBadge('#tab-badge-pesan', String(unreadPesan > 99 ? '99+' : unreadPesan)); } }
  /** Ringkasan /health untuk Administrator: siswa daring, jumlah akun, penyimpanan, waktu hidup server. */
  function loadHealth() {
    fetch('/health').then((r) => r.json()).then((h) => {
      const up = Math.round((h.uptime || 0) / 60);
      $('#server-health').textContent = `Server: ${h.players} siswa daring · ${h.accounts} akun siswa · penyimpanan ${h.storage === false ? '⚠ TIDAK BISA DITULIS' : '✓ aman'}${h.lastSave ? ` · tersimpan ${new Date(h.lastSave).toLocaleTimeString('id-ID')}` : ''} · berjalan ${up >= 60 ? `${Math.floor(up / 60)} jam ${up % 60} mnt` : `${up} mnt`}`;
    }).catch(() => { $('#server-health').textContent = 'Status server tidak bisa dimuat.'; });
  }
  document.querySelector('.admin-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab-btn]'); if (b) showTab(b.dataset.tabBtn); });
  document.querySelector('.admin-tabs').addEventListener('keydown', (e) => {
    const list = [...document.querySelectorAll('[data-tab-btn]')].filter((b) => !b.hidden);
    const i = list.findIndex((b) => b.dataset.tabBtn === tab);
    const go = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (go === undefined) return;
    e.preventDefault();
    showTab(list[(go + list.length) % list.length].dataset.tabBtn, true);
  });
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== tab) showTab(t); });
  document.addEventListener('click', (e) => { const a = e.target.closest('[data-goto-tab]'); if (a) { e.preventDefault(); showTab(a.dataset.gotoTab); } });

  /** Minta kata sandi lewat dialog (bukan prompt(), agar tidak terbaca saat layar diproyeksikan). */
  function askPassword(text) {
    return new Promise((resolve) => {
      const dlg = $('#sudo-dialog');
      $('#sudo-text').textContent = text;
      $('#sudo-pass').value = '';
      const finish = (val) => { dlg.removeEventListener('close', onClose); $('#sudo-form').onsubmit = null; resolve(val); };
      const onClose = () => finish(dlg.returnValue === 'ok' ? $('#sudo-pass').value : null);
      dlg.addEventListener('close', onClose);
      dlg.returnValue = '';
      dlg.showModal();
      $('#sudo-pass').focus();
    });
  }
  $('#sudo-cancel').addEventListener('click', () => $('#sudo-dialog').close(''));

  let pendingSudo = null;
  async function command(action, extra = {}, note = '') {
    if (sudoActs.has(action) && !(sudoUntil > Date.now())) {
      const pass = await askPassword(note || 'Perintah ini mengubah atau membuka data penting. Ketik ulang kata sandi Anda untuk melanjutkan.');
      if (!pass) return;
      pendingSudo = { action, extra };
      sudoUntil = Date.now() + 4.5 * 60e3;
      send({ type: 'admin', action, ...extra, confirm: pass });
      return;
    }
    if (sudoActs.has(action)) pendingSudo = { action, extra };
    send({ type: 'admin', action, ...extra });
  }
  // Jembatan untuk modul panel lain (admin-rekap.js, admin-staff.js): kirim perintah, toast, status masuk, hak.
  window.NutraAdmin = { command, toast: (m) => toast(m), isAuthed: () => authed, can, me: () => me, askPassword };
  const relay = (m) => window.dispatchEvent(new CustomEvent('nutra:admin', { detail: m }));

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.addEventListener('open', () => {
      setConn('wait', '◌ TERSAMBUNG — SILAKAN MASUK');
      if (token) send({ type: 'admin-auth', token });
      else if (pin) send({ type: 'admin-auth', pin });
    });
    ws.addEventListener('message', (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); });
    ws.addEventListener('close', () => {
      authed = false;
      setConn('off', '● TERPUTUS — MENYAMBUNG ULANG…');
      setTimeout(connect, 2000);
    });
  }

  /** Tampilkan layar masuk. Formulir PIN hanya muncul selama server belum punya akun staf. */
  async function showLogin(message, ok = false) {
    authed = false;
    me = null;
    $('#admin-view').hidden = true;
    $('#login-view').hidden = false;
    $('#admin-me').hidden = true;
    const err = $('#login-error');
    err.hidden = !message;
    err.textContent = message || '';
    err.classList.toggle('success', ok); // pesan berhasil (akun dibuat, sandi dipulihkan) jangan tampil seperti galat
    let setup = false;
    try { setup = Boolean((await fetch('/api/status').then((r) => r.json())).staffSetup); } catch { /* biarkan formulir akun */ }
    $('#login-account').hidden = setup;
    $('#login-pin').hidden = !setup;
    $('#login-recover').hidden = setup;
    $('#login-lede').textContent = setup
      ? 'Server ini belum punya akun staf. Masuk sekali dengan PIN yang tampil di jendela server, lalu buat akun Administrator.'
      : 'Masuk dengan akun staf panel guru. Akun Guru dan Pengamat dibuat oleh Administrator.';
  }
  function dropCredentials() {
    token = ''; pin = '';
    sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(PIN_KEY);
    sudoUntil = 0;
  }

  function handle(m) {
    switch (m.type) {
      case 'admin-token': token = m.token; sessionStorage.setItem(TOKEN_KEY, token); sessionStorage.removeItem(PIN_KEY); pin = ''; break;
      case 'admin-welcome':
        authed = true;
        me = m.me;
        perms = new Set(m.perms || []);
        sudoActs = new Set(m.sudo || []);
        if (me.pinMode) sessionStorage.setItem(PIN_KEY, pin);
        $('#login-view').hidden = true;
        $('#admin-view').hidden = false;
        $('#admin-me').hidden = false;
        $('#me-name').textContent = me.name;
        $('#me-role').textContent = me.pinMode ? '🔑 Mode PIN' : ROLE_LABEL[me.role] || me.role;
        $('#btn-account').hidden = Boolean(me.pinMode);
        $('#setup-banner').hidden = !m.setupNeeded;
        setConn('on', `● TERSAMBUNG · ${me.pinMode ? 'MODE PIN' : me.username.toUpperCase()}`);
        applyPerms();
        showTab(tab);
        renderChat(m.chat || []);
        dms = m.dms || []; renderDms();
        if (!mapLoop) { mapLoop = true; requestAnimationFrame(drawMap); }
        relay(m);
        if (me.mustChange) relay({ type: 'admin-must-change' });
        break;
      case 'admin-me': me = { ...me, ...m.me }; relay(m); break;
      case 'admin-logout': dropCredentials(); showLogin(m.message); relay(m); break;
      case 'admin-relogin':
        dropCredentials();
        showLogin(m.message, true);
        $('#staff-user').value = m.username || '';
        break;
      case 'admin-recovered':
        $('#login-recover').open = false;
        showLogin(m.message, true);
        $('#staff-user').value = m.username || '';
        break;
      case 'admin-error':
        if (!authed) {
          // Sesi habis atau PIN/kata sandi salah: tampilkan lagi formulir masuk, jangan biarkan panel lama terlihat.
          if (m.code === 'session' || m.code === 'use-account') dropCredentials();
          else if (!token) pin = '';
          showLogin(m.message);
        } else if (m.code === 'sudo') {
          sudoUntil = 0;
          const retry = pendingSudo && pendingSudo.action === m.action ? pendingSudo : null;
          pendingSudo = null;
          toast(m.message);
          if (retry) command(retry.action, retry.extra, m.message);
        } else toast(m.message);
        relay(m);
        break;
      case 'admin-ok': pendingSudo = null; toast(m.message); break;
      case 'admin-password': window.alert(
        `Kata sandi sementara untuk ${m.alias}:\n\n${m.password}\n\nBerikan langsung kepada siswa. Siswa masuk dengan kata sandi ini.`
      ); break;
      case 'admin-state': snapshot = m; render(); relay(m); break;
      case 'boss': if (snapshot) { snapshot.boss = m.boss; renderBoss(); } break;
      case 'positions': m.list.forEach(([id, x, y]) => positions.set(id, { x, y })); break;
      case 'chat': appendChat(m.entry); bumpPesan(); break;
      case 'dm': dms.push(m.entry); if (dms.length > 1000) dms.shift(); renderDms(); bumpPesan(); break;
      case 'admin-dms': dms = m.list || []; renderDms(); break;
      case 'dm-deleted': dms = dms.filter((e) => e.id !== m.id); renderDms(); break;
      case 'chat-cleared': renderChat([]); break;
      case 'chat-deleted': { const li = $(`#admin-chat [data-id="${CSS.escape(m.id)}"]`); if (li) li.remove(); break; }
      case 'admin-detail': showDetail(m.player); break;
      case 'admin-export': pendingSudo = null; exportData(m.data); break;
      default: relay(m); break;
    }
  }

  $('#login-account').addEventListener('submit', (e) => {
    e.preventDefault();
    $('#login-error').hidden = true;
    send({ type: 'admin-auth', username: $('#staff-user').value.trim(), password: $('#staff-pass').value });
    $('#staff-pass').value = '';
  });
  $('#login-pin').addEventListener('submit', (e) => {
    e.preventDefault();
    pin = $('#pin').value.trim();
    $('#login-error').hidden = true;
    send({ type: 'admin-auth', pin });
  });
  $('#recover-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const pass = $('#recover-pass').value;
    if (pass !== $('#recover-pass2').value) { showLogin('Kedua kata sandi baru tidak sama.'); return; }
    send({ type: 'admin-auth', pin: $('#recover-pin').value.trim(), recover: $('#recover-user').value.trim(), password: pass });
    $('#recover-pin').value = ''; $('#recover-pass').value = ''; $('#recover-pass2').value = '';
  });
  $('#btn-logout').addEventListener('click', () => {
    if (me && me.pinMode) { dropCredentials(); showLogin('Anda sudah keluar.'); ws.close(); return; }
    send({ type: 'admin-logout' });
  });

  // ---------- Render ----------

  function render() {
    const { settings, players } = snapshot;
    const online = players.filter((p) => p.online);
    const finished = players.filter((p) => p.finishedAt).length;
    const avg = players.length ? Math.round(players.reduce((s, p) => s + p.score, 0) / players.length) : 0;
    const flagged = players.filter((p) => p.flags.length).length;
    renderSealAlerts();
    $('#admin-stats').innerHTML = [
      ['DARING', `${online.length} <small>/ ${players.length}</small>`],
      ['SELESAI 6 POS', `${finished}`],
      ['RATA-RATA SKOR', `${avg} <small>/ 420</small>`],
      ['STATUS', settings.paused ? '<span class="warn">Dijeda</span>' : 'Berjalan'],
      ['PERLU DICEK', flagged ? `<span class="warn">⚠ ${flagged}</span>` : '0']
    ].map(([k, v]) => `<div><span>${k}</span><strong>${v}</strong></div>`).join('');
    $('#server-time').textContent = `DIPERBARUI ${new Date(snapshot.serverTime).toLocaleTimeString('id-ID')}`;
    renderTeams();

    toggleBtn('#btn-pause', settings.paused, '▶ Lanjutkan permainan', '❚❚ Jeda semua pemain');
    toggleBtn('#btn-move', settings.movementLocked, '↔ Bebaskan gerak', '⌑ Bekukan gerak');
    toggleBtn('#btn-chat', !settings.chatEnabled, '✉ Nyalakan obrolan', '✕ Matikan obrolan');
    toggleBtn('#btn-shop', settings.shopOpen === false, '🛍 Buka Butik Nusantara', '🛍 Tutup Butik Nusantara');
    toggleBtn(
      '#btn-rpg',
      settings.rpgVisible === false,
      '★ Tampilkan level & lencana',
      '★ Sembunyikan level & lencana'
    );
    toggleBtn('#btn-music', settings.musicOn === false, '♪ Nyalakan musik siswa', '♪ Bisukan musik siswa');
    toggleBtn('#btn-social', settings.socialOn === false, '👥 Nyalakan teman & hadiah', '👥 Matikan teman & hadiah');
    toggleBtn('#btn-dm', settings.dmOn === false, '💬 Nyalakan pesan pribadi', '💬 Matikan pesan pribadi');
    toggleBtn('#btn-duel', settings.duelOn === false, '🧠 Nyalakan duel Adu Fakta', '🧠 Matikan duel Adu Fakta');
    toggleBtn('#btn-analytics', settings.analyticsOn === false, '📈 Nyalakan analitik PostHog', '📈 Matikan analitik PostHog');
    $('#btn-analytics').disabled = !snapshot.analytics;
    if (!snapshot.analytics) $('#btn-analytics').textContent = '📈 Analitik: belum dikonfigurasi';
    renderBoss();

    $('#post-toggles').innerHTML = MISSIONS.map((m) => {
      const open = settings.openPosts.includes(m.id);
      const reached = players.filter((p) => p.posts[m.id - 1] && p.posts[m.id - 1].sealed).length;
      return `<button type="button" class="post-toggle" data-post="${m.id}" aria-pressed="${open}"><b>POS ${pad(m.id)}</b><span>${esc(m.title)} ${esc(m.titleEm)}</span><i>${open ? '● DIBUKA' : '⌑ DITUTUP'} · ${reached} segel</i></button>`;
    }).join('');

    if (document.activeElement !== $('#class-code')) $('#class-code').value = settings.classCode || '';
    $('#ann-current').textContent = settings.announcement
        ? `Pengumuman aktif: “${settings.announcement}”`
        : 'Tidak ada pengumuman aktif.';
    renderPlayers();
  }

  /** Status event Bos Mitos Gizi (HP, waktu, penyerang terbaik). */
  function renderBoss() {
    const b = (snapshot && snapshot.boss) || { state: 'idle' };
    const active = b.state === 'active';
    $('#btn-boss-start').disabled = active;
    $('#btn-boss-stop').disabled = !active;
    const el = $('#boss-admin-status');
    if (b.state === 'idle') {
      el.textContent = 'Belum ada event. HP bos dihitung dari jumlah siswa daring saat event dimulai.';
      return;
    }
    const left = Math.max(0, Math.ceil((b.endsAt - Date.now()) / 1000));
    const state = active ? `Berlangsung · sisa ${Math.floor(left / 60)}:${String(left % 60).padStart(
      2,
      '0'
    )}` : b.state === 'won'
        ? `Bos kalah ✦ · pukulan pamungkas ${esc(b.final || '—')}`
        : b.state === 'lost' ? 'Waktu habis, bos kabur' : 'Dihentikan guru';
    el.innerHTML = `<b>${state}</b> · HP ${b.hp}/${b.maxHp} · ${b.players} siswa ikut · ${b.answers} jawaban${(b.top || []).length
        ? ` · Teratas: ${b.top.map((t) => `${esc(t.alias)} (${t.dmg})`).join(', ')}`
        : ''}`;
  }

  function toggleBtn(sel, active, onText, offText) {
    const b = $(sel);
    b.textContent = active ? onText : offText;
    b.classList.toggle('button-primary', active);
    b.classList.toggle('button-secondary', !active);
    b.setAttribute('aria-pressed', String(active));
  }

  function ago(iso) {
    if (!iso) return '—';
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return `${s} dtk lalu`;
    if (s < 3600) return `${Math.round(s / 60)} mnt lalu`;
    return new Date(iso).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
  }

  function renderPlayers() {
    if (!snapshot) return;
    // Jangan menggambar ulang saat menu aksi sedang terbuka.
    if ($('#players-body details[open]')) return;
    const q = $('#player-filter').value.trim().toLocaleLowerCase('id');
    const rows = snapshot.players.filter((p) => !q || p.alias.toLocaleLowerCase('id').includes(q));
    // Simpan fokus papan ketik (baris + tombol) agar tidak hilang saat tabel digambar ulang tiap pembaruan.
    const fa = document.activeElement;
    const keep = fa && $('#players-body').contains(fa) && fa.dataset.act ? {
      id: fa.closest('tr').dataset.id,
      act: fa.dataset.act
    } : null;
    if (!rows.length) {
      $('#players-body').innerHTML = `<tr><td colspan="8">${snapshot.players.length
          ? 'Tidak ada yang cocok.'
          : 'Belum ada siswa yang bergabung. Bagikan alamat server kepada siswa.'}</td></tr>`;
      return;
    }
    $('#players-body').innerHTML = rows.map((p) => {
      const cells = p.posts.map((s) => {
        const cls = s.sealed ? 'sealed' : s.started ? 'started' : '';
        const txt = s.started || s.sealed ? (s.total ? `${s.correct ?? s.done}/${s.total}` : s.sealed ? '✓' : (s.step || '…').slice(
          0,
          3
        )) : '·';
        return `<span class="pcell ${cls}" title="Pos ${s.id}: ${s.sealed
            ? 'tersegel'
            : s.started ? 'dalam proses' : 'belum dimulai'}${s.attempts ? `, ${s.attempts} percobaan` : ''}">${esc(txt)}</span>`;
      }).join('');
      const answered = p.posts.reduce((n, s) => n + (s.total ? s.done : 0), 0);
      const right = p.posts.reduce((n, s) => n + (s.total ? (s.correct ?? s.done) : 0), 0);
      const flags = p.flags.length
          ? ` <span class="warn" title="${esc(p.flags.map(flagLine).join('\n'))}" aria-label="${p.flags.length} catatan validasi server">⚠</span>`
          : '';
      const tags = `${p.muted ? ' <span class="tag">bisu</span>' : ''}${p.blocked
          ? ' <span class="tag warn">dikeluarkan</span>'
          : ''}${p.google
          ? ` <span class="tag" title="Masuk dengan Google: ${esc(p.google)}">G ${esc(p.google)}</span>`
          : !p.hasPassword
          ? ' <span class="tag warn">tanpa kata sandi</span>'
          : ''}${p.party
          ? ` <span class="tag" title="Regu proyek">🤝 ${esc(p.party)}</span>`
          : ''}${p.pjbl && (p.pjbl.total || p.pjbl.menu)
          ? ` <span class="tag" title="Skor analisis PjBL POS 1–5 (terpisah dari skor ekspedisi)${p.pjbl.presented ? '; menu POS 6 sudah disajikan' : ''}">PjBL ${p.pjbl.total}/${p.pjbl.max}${p.pjbl.presented ? ' · menu ✓' : ''}</span>`
          : ''}`;
      return `<tr data-id="${p.id}"${selected === p.id ? ' class="selected"' : ''}>
        <th scope="row"><span class="roster-dot" style="background:${esc(p.color)}"></span> ${esc(p.alias)} <span class="tag" title="Level penjelajah (XP ${p.xp || 0})">Lv ${p.lv || 1}</span>${p.kampung && (p.kampung.quests || p.kampung.cooked)
            ? ` <span class="tag" title="Kampung: quest warga tuntas, resep dikuasai, bahan dipetik">🏡 ${p.kampung.quests} quest · 🍳 ${p.kampung.cooked} resep</span>`
            : ''} <small class="${p.online ? 'on' : 'off'}">${p.online ? '● daring' : '○ luring'}</small>${flags}${tags}</th>
        <td>${p.score}</td><td>${p.seals} / 6</td><td class="pcells">${cells}</td><td>${right}/${answered}</td>
        <td>${p.online ? (p.zone === 'world' ? `Dunia · ${(() => {
          const id = W.islandAt(p.x, p.y);
          return W.isPost(id) ? `Pos ${id}` : id >= 0 ? W.islands.find((i) => i.id === id).name : 'jembatan';
        })()}` : 'Lobi') : '—'}</td><td>${p.online ? 'sekarang' : ago(p.lastSeen)}</td>
        <td class="row-actions">
          <button type="button" class="admin-small button button-secondary" data-act="select">${selected === p.id ? 'Batal pilih' : 'Pindahkan'}</button>
          <button type="button" class="admin-small button button-secondary" data-act="detail">Detail</button>
          <details class="more"><summary class="admin-small button button-secondary">Lainnya</summary><div class="more-menu">
            <button type="button" data-act="message">Kirim pesan pribadi</button>
            <button type="button" data-act="mute">${p.muted ? 'Izinkan mengobrol' : 'Bisukan obrolan'}</button>
            <button type="button" data-act="spawn">Pindahkan ke Nara</button>
            <button type="button" data-act="reset-password">Atur ulang kata sandi</button>
            <button type="button" data-act="reset" class="danger">Atur ulang progres</button>
            <button type="button" data-act="${p.blocked ? 'unblock' : 'kick'}" class="${p.blocked ? '' : 'danger'}">${p.blocked
                ? 'Izinkan bergabung kembali'
                : 'Keluarkan dari sesi'}</button>
            <button type="button" data-act="delete" class="danger">Hapus data penjelajah</button>
          </div></details>
        </td></tr>`;
    }).join('');
    if (keep) {
      const back = $(`#players-body tr[data-id="${CSS.escape(keep.id)}"] [data-act="${CSS.escape(keep.act)}"]`);
      if (back) back.focus({ preventScroll: true });
    }
  }

  // Filter dirender ulang 150 ms setelah ketukan terakhir, bukan per huruf.
  $('#player-filter').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(renderPlayers, 150); }; })());

  $('#players-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const row = btn.closest('tr');
    const id = row.dataset.id;
    const p = snapshot.players.find((x) => x.id === id);
    if (!p) return;
    const act = btn.dataset.act;
    const details = btn.closest('details');
    if (details) details.open = false;
    switch (act) {
      case 'select': selected = selected === id ? null : id; renderPlayers(); updateMapMode(); break;
      case 'detail': command('detail', { playerId: id }); break;
      case 'message': {
        const text = prompt(`Pesan pribadi untuk ${p.alias}:`);
        if (text && text.trim()) command('message', { playerId: id, text });
        break;
      }
      case 'mute': command('mute', { playerId: id, value: !p.muted }); break;
      case 'spawn': command('teleport', { playerId: id, x: W.spawn.x, y: W.spawn.y }); break;
      case 'reset-password': if (confirm(
        `Atur ulang kata sandi ${p.alias}? Siswa akan keluar dan harus masuk dengan kata sandi sementara yang ditampilkan.`
      )) command('reset-password', { playerId: id }); break;
      case 'reset': if (confirm(
        `Atur ulang SELURUH progres ${p.alias}? Tindakan ini tidak dapat dibatalkan. Unduh Rekap Jawaban (Excel) terlebih dahulu bila perlu.`
      )) command('reset', { playerId: id }); break;
      case 'kick': if (confirm(
        `Keluarkan ${p.alias} dari sesi? Siswa tidak bisa bergabung lagi sampai diizinkan kembali.`
      )) command('kick', { playerId: id }); break;
      case 'unblock': command('unblock', { playerId: id }); break;
      case 'delete': if (confirm(
        `Hapus permanen data ${p.alias} dari server kelas? Unduh Rekap Jawaban (Excel) terlebih dahulu bila perlu.`
      )) command('delete', { playerId: id }); break;
      default: break;
    }
  });

  // ---------- Regu proyek ----------

  function renderTeams() {
    const teams = (snapshot && snapshot.teams) || [];
    const solo = snapshot ? snapshot.players.filter((p) => !p.party).length : 0;
    if (!teams.length) {
      $('#admin-teams').innerHTML = `<p class="field-hint">Belum ada regu. ${solo} siswa bermain solo.</p>`;
      return;
    }
    $('#admin-teams').innerHTML = teams.map((t) => {
      const total = t.members.reduce((n, m) => n + m.contrib, 0) || 1;
      const posts = t.posts.map((x) => {
        const text = x.type === 'project'
            ? `${x.archive ? 'arsip pulih ✓' : 'arsip belum pulih'} · ${x.reviews || 0} telaah sejawat · ${x.steps}/3 langkah · ${x.collected} bahan`
            : `${x.done}/${x.total} jawab (${x.correct} tepat)${x.stationTotal
                ? ` · misi ${x.stations}/${x.stationTotal}`
                : ''} · bukti ${x.evidence}${x.variant ? ` · kasus ${x.variant}` : ''}${x.pendingVotes
                    ? ` · 🗳 ${x.pendingVotes} menunggu suara`
                    : ''}`;
        const full = x.type === 'project' ? x.steps === 3 : x.done === x.total;
        return `<li class="${full ? 'done' : ''}"><b>Pos ${x.id}</b> ${esc(text)}</li>`;
      }).join('');
      const members = t.members.map(
        (m) => `<li><span class="team-bar" style="--w:${Math.round((m.contrib / total) * 100)}%"></span><b>${m.online ? '●' : '○'} ${esc(m.alias)}</b> <span>${m.contrib} aksi · ${m.score} poin · ${m.seals}/6 segel</span></li>`
      ).join('');
      const log = t.log.slice().reverse().map((e) => `<li><time>${new Date(e.at).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit'
      })}</time> <b>${esc(e.alias)}</b> ${esc(e.text)}${e.pos ? ` <small>(Pos ${e.pos})</small>` : ''}</li>`).join('');
      return `<article class="admin-team"><header><b>REGU ${esc(t.code)}</b><span>${t.members.length} orang · ${[
        '',
        'Solo',
        'Duo',
        'Trio',
        'Penuh'
      ][t.members.length] || ''}</span><button type="button" class="button button-secondary admin-small" data-dissolve="${esc(t.code)}">Bubarkan</button></header>
        <div class="admin-team-grid"><div><p class="admin-team-h">ANGGOTA &amp; KONTRIBUSI</p><ul class="admin-team-members">${members}</ul></div><div><p class="admin-team-h">KEMAJUAN PER POS</p><ul class="admin-team-posts">${posts}</ul></div></div>
        <details><summary>Log regu terbaru</summary><ul class="admin-team-log">${log || '<li>Belum ada aktivitas.</li>'}</ul></details></article>`;
    }).join('') + (solo ? `<p class="field-hint">${solo} siswa belum berada di regu (bermain solo).</p>` : '');
  }
  $('#admin-teams').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dissolve]');
    if (b && confirm(
      `Bubarkan regu ${b.dataset.dissolve}? Progres setiap anggota tetap tersimpan; mereka bisa membentuk regu baru.`
    )) command('team-dissolve', {
      code: b.dataset.dissolve
    });
  });

  // ---------- Kendali ----------

  $('#btn-pause').addEventListener('click', () => command('set-paused', { value: !snapshot.settings.paused }));
  $('#btn-move').addEventListener('click', () => command('set-movement', { value: !snapshot.settings.movementLocked }));
  $('#btn-chat').addEventListener('click', () => command('set-chat', { value: !snapshot.settings.chatEnabled }));
  $('#btn-shop').addEventListener('click', () => command('set-shop', { value: snapshot.settings.shopOpen === false }));
  $('#btn-analytics').addEventListener('click', () => command('set-analytics', { value: snapshot.settings.analyticsOn === false }));
  $('#btn-music').addEventListener('click', () => command('set-music', { value: snapshot.settings.musicOn === false }));
  $('#btn-rpg').addEventListener('click', () => command('set-rpg', { value: snapshot.settings.rpgVisible === false }));
  $('#btn-social').addEventListener('click', () => command('set-social', {
    value: snapshot.settings.socialOn === false
  }));
  $('#btn-dm').addEventListener('click', () => command('set-dm', { value: snapshot.settings.dmOn === false }));
  $('#btn-duel').addEventListener('click', () => command('set-duel', { value: snapshot.settings.duelOn === false }));
  $('#btn-boss-start').addEventListener('click', () => {
    if (window.confirm('Mulai event Bos Mitos Gizi untuk semua siswa daring?')) command('boss-start', {
      minutes: Number($('#boss-minutes').value),
      level: $('#boss-level').value
    });
  });
  $('#btn-boss-stop').addEventListener('click', () => {
    if (window.confirm('Hentikan event bos sekarang? Siswa tidak mendapat hadiah event.')) command('boss-stop');
  });
  setInterval(() => { if (snapshot && snapshot.boss && snapshot.boss.state === 'active') renderBoss(); }, 1000);
  $('#btn-gather').addEventListener('click', () => command('teleport', {
    playerId: 'all',
    x: W.nara.x + 30,
    y: W.nara.y + 30
  }));
  $('#post-toggles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-post]');
    if (b) command('set-post', { pos: Number(b.dataset.post), open: b.getAttribute('aria-pressed') !== 'true' });
  });
  $('#btn-open-all').addEventListener('click', () => command('set-posts', { posts: MISSIONS.map((m) => m.id) }));
  $('#btn-only-first').addEventListener('click', () => command('set-posts', { posts: [1] }));
  $('#btn-class-code').addEventListener('click', () => command('set-class-code', {
    code: $('#class-code').value.trim()
  }));
  $('#btn-announce').addEventListener('click', () => {
    const text = $('#ann-text').value.trim();
    if (!text) { toast('Tulis pengumuman terlebih dahulu.'); return; }
    command('announce', { text });
    $('#ann-text').value = '';
  });
  $('#btn-clear-ann').addEventListener('click', () => command('announce', { text: '' }));
  $('#btn-clear-chat').addEventListener('click', () => {
    if (confirm('Bersihkan seluruh obrolan kelas?')) command('clear-chat');
  });
  $('#btn-export-json').addEventListener('click', () => command('export'));

  // ---------- Obrolan ----------

  function chatItem(e) {
    const li = document.createElement('li');
    li.dataset.id = e.id;
    li.innerHTML = `<span class="chat-time">${esc(new Date(e.at).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit'
    }))}</span> <b style="color:${esc(e.color)}">${esc(e.from)}</b> ${esc(e.text)} <button type="button" class="icon-button" data-del="${esc(e.id)}" aria-label="Hapus pesan dari ${esc(e.from)}">×</button>`;
    return li;
  }
  function renderChat(list) {
    const ol = $('#admin-chat');
    ol.innerHTML = '';
    list.forEach((e) => ol.append(chatItem(e)));
    ol.scrollTop = ol.scrollHeight;
  }
  function appendChat(e) { const ol = $('#admin-chat'); ol.append(chatItem(e)); ol.scrollTop = ol.scrollHeight; }
  $('#admin-chat').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (b) command('delete-chat', { id: b.dataset.del });
  });

  // ---------- Pesan pribadi & hadiah antarteman (2.1) ----------
  let dms = [];
  function renderDms() {
    const q = $('#dm-filter').value.trim().toLocaleLowerCase('id');
    const list = q ? dms.filter(
      (e) => `${e.fromAlias} ${e.toAlias} ${e.text} ${e.gift ? e.gift.name : ''}`.toLocaleLowerCase('id').includes(q)
    ) : dms;
    const ol = $('#admin-dms');
    const atBottom = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 30;
    ol.innerHTML = list.slice(-400).map((e) => {
      const when = new Date(e.at).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
      const gift = e.gift ? `<span class="dm-gift">🎁 ${esc(e.gift.icon)} ${esc(e.gift.name)}</span> ` : '';
      return `<li data-id="${esc(e.id)}"><span class="chat-time">${esc(when)}</span> <b>${esc(e.fromAlias)}</b> → <b>${esc(e.toAlias)}</b>: ${gift}${esc(e.text)} <button type="button" class="icon-button" data-del-dm="${esc(e.id)}" aria-label="Hapus pesan dari ${esc(e.fromAlias)}">×</button></li>`;
    }).join('') || '<li class="empty">Belum ada pesan pribadi.</li>';
    $('#dm-count').textContent = `${dms.length} PESAN`;
    if (atBottom || !q) ol.scrollTop = ol.scrollHeight;
  }
  $('#dm-filter').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(renderDms, 150); }; })());
  $('#admin-dms').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del-dm]');
    if (b && confirm('Hapus pesan pribadi ini?')) command('delete-dm', { id: b.dataset.delDm });
  });

  // ---------- Peta langsung ----------

  const map = $('#admin-map');
  const mctx = map.getContext('2d');
  // Rasio kanvas = rasio dunia (32400×15200); rasio CSS lama 960/600 membuat peta gepeng.
  map.style.aspectRatio = `${W.width} / ${W.height}`;

  function updateMapMode() {
    const p = selected && snapshot && snapshot.players.find((x) => x.id === selected);
    $('#map-mode').textContent = p
        ? `KLIK PETA UNTUK MEMINDAHKAN ${p.alias.toUpperCase()}`
        : 'KLIK PEMAIN DI TABEL, LALU KLIK PETA UNTUK MEMINDAHKAN';
    map.classList.toggle('targeting', Boolean(p));
  }

  map.addEventListener('click', (e) => {
    if (!selected || !can('teleport')) return;
    const r = map.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W.width;
    const y = ((e.clientY - r.top) / r.height) * W.height;
    command('teleport', { playerId: selected, x, y });
    selected = null;
    renderPlayers();
    updateMapMode();
  });

  function drawMap() {
    if (!authed) { mapLoop = false; return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(map.getBoundingClientRect().width * dpr);
    const h = Math.round((w * W.height) / W.width);
    if (map.width !== w || map.height !== h) { map.width = w; map.height = h; }
    const s = w / W.width;
    mctx.setTransform(s, 0, 0, s, 0, 0);
    mctx.fillStyle = '#04161a'; mctx.fillRect(0, 0, W.width, W.height);
    mctx.fillStyle = '#a8e3f0'; mctx.fillRect(0, 0, W.width, W.height);
    const k = W.width / 960; // ikon & teks ikut diskalakan agar tetap terbaca di peta yang lebih luas
    W.bridges.forEach((br) => {
      mctx.strokeStyle = 'rgba(104,220,231,.9)';
      mctx.lineWidth = Math.max(br.w * 0.7, 4 * k);
      mctx.lineCap = 'round';
      mctx.beginPath();
      mctx.moveTo(br.a[0], br.a[1]);
      mctx.lineTo(br.b[0], br.b[1]);
      mctx.stroke();
    });
    const openPosts = snapshot ? snapshot.settings.openPosts : [];
    // Pulau kecil diberi ukuran minimum; wilayah pos tampil sesuai ukuran aslinya.
    W.islands.forEach((isl) => {
      const m = Math.max(isl.rx, 7 * k) / isl.rx;
      mctx.fillStyle = '#e6d29b';
      mctx.beginPath();
      mctx.ellipse(isl.cx, isl.cy, isl.rx * m + 5, isl.ry * m + 5, 0, 0, Math.PI * 2);
      mctx.fill();
      mctx.fillStyle = '#4fae66';
      mctx.beginPath();
      mctx.ellipse(isl.cx, isl.cy, isl.rx * m, isl.ry * m, 0, 0, Math.PI * 2);
      mctx.fill();
    });
    const font = (wt, px, fam) => `${wt} ${Math.round(px * k)}px ${fam}`;
    mctx.textAlign = 'center';
    W.islands.filter((isl) => isl.kind === 'wild').forEach((isl) => {
      mctx.fillStyle = '#1f5a3a'; mctx.font = font(
        600,
        10,
        '"DM Sans", sans-serif'
      ); mctx.fillText(`◆ ${isl.name}`, isl.cx, isl.cy);
    });
    W.stations.forEach((st) => {
      const open = openPosts.includes(st.id);
      mctx.fillStyle = open ? '#68dce7' : '#6c7f79';
      mctx.beginPath(); mctx.arc(st.x, st.y - 30 * k, 16 * k, 0, Math.PI * 2); mctx.fill();
      mctx.fillStyle = '#071516'; mctx.font = font(700, 13, 'Manrope, sans-serif'); mctx.fillText(
        open ? String(st.id) : '⌑',
        st.x,
        st.y - 25 * k
      );
      mctx.font = font(500, 11, '"DM Mono", monospace'); mctx.fillText(`POS ${st.id}`, st.x, st.y + 2 * k);
    });
    mctx.fillStyle = '#d9fff0'; mctx.beginPath(); mctx.arc(W.nara.x, W.nara.y, 8 * k, 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = '#1f7a4f'; mctx.font = font(600, 11, '"DM Sans", sans-serif'); mctx.fillText(
      'NARA',
      W.nara.x,
      W.nara.y - 14 * k
    );
    if (snapshot) snapshot.players.filter((p) => p.online && p.zone === 'world').forEach((p) => {
      const pos = positions.get(p.id) || p;
      mctx.fillStyle = p.color; mctx.beginPath(); mctx.arc(pos.x, pos.y, 8 * k, 0, Math.PI * 2); mctx.fill();
      if (selected === p.id) {
        mctx.strokeStyle = '#ffd17c';
        mctx.lineWidth = 3 * k;
        mctx.beginPath();
        mctx.arc(pos.x, pos.y, 13 * k, 0, Math.PI * 2);
        mctx.stroke();
      }
      mctx.fillStyle = '#071516'; mctx.font = font(
        600,
        11,
        '"DM Sans", sans-serif'
      ); mctx.fillText(p.alias, pos.x, pos.y - 13 * k);
    });
    requestAnimationFrame(drawMap);
  }

  // ---------- Detail & ekspor ----------

  function showDetail(p) {
    const prog = p.progress;
    const posts = prog ? MISSIONS.map((m) => {
      const s = prog.posts[m.id] || {};
      if (m.type === 'project') {
        const d = s.revision && s.revision.savedAt ? s.revision : s.initial || {};
        return `<article class="passport-record"><h2>Pos ${m.id} · ${esc(m.title)} ${esc(m.titleEm)} ${s.sealed ? '✓' : ''}</h2><p><b>Menu:</b> ${esc(d.menuName || '—')} · <b>Sasaran:</b> ${esc(d.target || '—')}</p><p><b>Alasan:</b> ${esc(d.rationale || '—')}</p><p><b>Telaah:</b> ${esc((s.review && s.review.notes) || '—')}</p><p><b>Refleksi:</b> ${esc((s.reflection && s.reflection.learned) || '—')}</p></article>`;
      }
      // Jawaban asli + kunci dari rekap server (kasus/varian milik siswa, jawaban regu sudah ditimpa).
      const answers = ((p.rekap && p.rekap.jawaban) || []).filter((j) => j.bagian === 'Ekspedisi' && j.pos === m.id);
      const ch = m.challenges.map((def, i) => {
        const j = answers.find((x) => x.butir === `E${m.id}.${i + 1}`);
        if (!j) return `<li>Tantangan ${i + 1} · ${esc(def.label)}: <i>belum dijawab</i></li>`;
        return `<li>${esc(j.no)}: <b>${j.hasil === 'Benar' ? '✓ Benar' : '✗ Salah'}</b> · ${j.poin} poin${j.keterangan
            ? ` <small>(${esc(j.keterangan)})</small>`
            : ''}<br>Jawaban: ${esc(j.jawaban)}${j.hasil === 'Benar' ? '' : `<br>Kunci: ${esc(j.kunci)}`}</li>`;
      }).join('');
      const kasus = m.variants
          ? `<p><b>Kasus:</b> varian ${(Number.isInteger(s.variant) ? s.variant : 0) + 1}/${m.variants.length} · ${esc((m.variants[s.variant] || m.variants[0]).name)}</p>`
          : '';
      return `<article class="passport-record"><h2>Pos ${m.id} · ${esc(m.title)} ${esc(m.titleEm)} ${s.sealed ? '✓' : ''}</h2>${kasus}<ul>${ch}</ul><p><b>Alasan:</b> ${esc(s.reason || '—')}</p></article>`;
    }).join('') : '<p>Belum ada progres.</p>';
    const flags = p.flags.length ? `<div class="feedback"><b>Catatan validasi server:</b><ul>${p.flags.map((f) => {
      const e = explainFlag(f);
      return `<li><b>${esc(e.title)}</b>${e.at ? ` <small>(${esc(flagTime(e.at))})</small>` : ''}<br>${esc(e.detail)}</li>`;
    }).join('')}</ul></div>` : '';
    // Butik Nusantara: belanja tidak mengurangi skor; saldo = skor − poin dibelanjakan.
    const SHOP = window.NUTRANTARA_SHOP;
    const itemName = (id) => { const it = SHOP && SHOP.byId(id); return it ? it.name : id; };
    const shop = p.shop
        ? `<article class="passport-record"><h2>Butik Nusantara</h2><p><b>Dibelanjakan:</b> ${p.shop.spent} poin · <b>Saldo:</b> ${p.shop.balance} poin (skor tetap ${p.score})</p><p><b>Busana milik:</b> ${p.shop.owned.length
            ? p.shop.owned.map((id) => esc(itemName(id))).join(', ')
            : '—'}</p><p><b>Sedang dipakai:</b> ${p.wear
                ? Object.values(p.wear).map((id) => esc(itemName(id))).join(', ')
                : '—'}</p></article>`
        : '';
    const dlg = $('#detail-dialog');
    const fa = document.activeElement;
    const keepRubric = dlg.open && fa && fa.dataset && fa.dataset.rubric;
    $('#detail-title').textContent = `DETAIL · ${p.alias.toUpperCase()} · ${p.score} POIN · ${p.seals}/6 SEGEL`;
    const sheet = `<div class="admin-controls"><button type="button" class="button button-primary admin-small" id="detail-sheet">📄 Lembar jawaban lengkap (bisa dicetak)</button></div>`;
    const so = p.social;
    const social = so
        ? `<article class="passport-record"><h2>Teman &amp; Adu Fakta</h2><p><b>Teman (${so.friends.length}):</b> ${so.friends.length ? so.friends.map(esc).join(', ') : '—'}</p><p><b>Hadiah diberikan:</b> ${so.gifts} · <b>Duel:</b> ${so.duels} (menang ${so.wins})${so.pending
            ? ` · <b>Permintaan menunggu:</b> ${so.pending}`
            : ''}</p></article>`
        : '';
    $('#detail-body').innerHTML = `${sheet}${flags}${pjblDetail(p)}${posts}${shop}${social}`;
    $('#detail-sheet').addEventListener('click', () => {
      $('#detail-dialog').close();
      if (window.NutraRekap) { showTab('rekap'); window.NutraRekap.focusStudent(p.id); }
    });
    detailId = p.id;
    // Detail dimuat ulang setelah rubrik diubah: dialog sudah terbuka, jadi jangan showModal lagi (InvalidStateError di
    // sebagian browser).
    if (!dlg.open) dlg.showModal();
    if (keepRubric) { const sel = $(`#detail-body [data-rubric="${CSS.escape(keepRubric)}"]`); if (sel) sel.focus(); }
  }

  // Proyek PjBL POS 1–6 (sejak 1.3): skor analisis, logbook, prototype menu, rubrik guru, refleksi.
  let detailId = null;
  function pjblDetail(p) {
    const C = window.NUTRANTARA_PJBL_CORE;
    const d = p.pjblDetail;
    if (!C || !d) return '';
    const sum = d.summary;
    const g = d.group;
    const S = C.data.pos6;
    const rows = sum.pos.map(
      (s) => `<li>POS ${s.pos} · ${esc(C.data.steps[s.pos - 1].name)}: <b>${s.points}/100</b> (${s.done}/${s.total} soal${s.passed
          ? ', lulus'
          : s.done === s.total ? `, ${s.rereadLeft} feedback belum dibaca ulang` : ''})${g.logbook[s.pos]
              ? `<br><small>Logbook: ${esc(g.logbook[s.pos].text)}</small>`
              : ''}</li>`
    ).join('');
    let menu = '<p><b>Menu POS 6:</b> belum disusun.</p>';
    if (g.menu) {
      const v = C.validateMenu(g.menu);
      menu = `<p><b>Menu POS 6:</b> ${esc(g.menu.name || '(tanpa nama)')} · ${v.passed}/${v.checks.length} kriteria · ${v.totals.energy} kkal · protein ${v.totals.protein} g · Rp${v.totals.price.toLocaleString('id-ID')} · ${g.presented
          ? `disajikan oleh ${esc(g.presented.by)}`
          : 'belum disajikan'}</p>
        <p><small>${v.totals.rows.map(
          (r) => `${esc(r.card.name)} (${esc(C.methods[r.method].name.toLowerCase())}, ${r.portion}×)`
        ).join(', ')}</small></p>
        ${v.failed
            ? `<p><small>Belum terpenuhi: ${v.checks.filter((c) => !c.ok).map((c) => esc(c.name)).join('; ')}</small></p>`
            : ''}
        <p><b>Alasan:</b> ${esc(g.menu.reason || '—')}</p>`;
    }
    const auto = C.autoRubric(g.menu);
    const rubric = `<table class="admin-rubric"><tbody>${S.rubric.map((r) => {
      const val = g.rubric[r.id];
      const opts = [
        `<option value="0">${r.auto ? `otomatis${auto[r.id] ? ` (${auto[r.id]})` : ''}` : '—'}</option>`,
        ...[
          1,
          2,
          3,
          4
        ].map((n) => `<option value="${n}" ${val === n ? 'selected' : ''}>${n} · ${esc(r.levels[n - 1])}</option>`)
      ].join('');
      return `<tr><th scope="row">${esc(r.name)}</th><td><label class="sr-only" for="rub-${r.id}">Skor ${esc(r.name)}</label><select id="rub-${r.id}" data-rubric="${r.id}">${opts}</select></td></tr>`;
    }).join('')}</tbody></table>`;
    const refl = S.reflection.map((r, i) => {
      const e = d.mine.reflect[i];
      return `<li>${esc(r.q)}<br>${e
          ? `${esc(e.text)} <small>(${e.fb === 'good' ? 'berbukti' : 'perlu diperbaiki'})</small>`
          : '—'}</li>`;
    }).join('');
    return `<article class="passport-record"><h2>Proyek PjBL · ${sum.total}/${sum.max} poin analisis${d.team ? ` · regu ${esc(d.team)}` : ''}</h2><ul>${rows}</ul>${menu}<h3>Rubrik prototype${d.team ? ' (berlaku untuk seluruh regu)' : ''}</h3>${rubric}<h3>Refleksi individu</h3><ol>${refl}</ol></article>`;
  }
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-rubric]');
    if (!sel || !detailId) return;
    command('pjbl-rubric', { playerId: detailId, aspect: sel.dataset.rubric, value: Number(sel.value) });
    setTimeout(() => command('detail', { playerId: detailId }), 200);
  });
  $('#detail-close').addEventListener('click', () => $('#detail-dialog').close());

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  // Cadangan lengkap data kelas (JSON) untuk arsip/pemulihan. Rekap yang mudah dibaca guru ada di admin-rekap.js.
  function exportData(data) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    download(`nutrantara-kelas-${stamp}.json`, JSON.stringify(data, null, 2), 'application/json');
    toast('Cadangan data kelas diunduh (JSON).');
  }

  setInterval(() => { if (authed) renderPlayers(); }, 15000);
  // Tanpa sesi tersimpan: pilih formulir masuk (PIN penyiapan atau akun) dari /api/status.
  if (!token && !pin) showLogin();
  connect();
})();
