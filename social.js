/*
 * NUTRANTARA — Sosial di klien (sejak 2.1): teman, hadiah, pesan pribadi, dan duel kuis "Adu Fakta" 1 lawan 1.
 * Skrip biasa (defer) setelah kampung.js → window.NutraSocial. Semua aturan ada di server (server.js, bagian Sosial);
 * fitur ini butuh server kelas. Dalam mode tamu panelnya hanya memberi tahu bahwa fitur ini butuh server.
 * Pesan pribadi dan catatan hadiah tersimpan di server dan dapat dibaca guru; panel menyebutkannya dengan jelas.
 */
(() => {
  const net = window.NutraNet;
  const game = window.NutraGame;
  const W = window.NUTRANTARA_WORLD;
  const KD = window.NUTRANTARA_KAMPUNG;
  if (!net || !game) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const online = () => Boolean(net.online);
  const settings = () => net.settings || {};
  const on = (key) => settings()[key] !== false;
  const meId = () => (net.me ? net.me.id : '');
  const toast = (m) => game.showToast(m);
  const sting = (id) => { if (window.NutraMusic) window.NutraMusic.sting(id); };

  // ---------- Pesan pribadi: log per teman & penanda belum dibaca ----------
  const log = new Map(); // id teman -> [entri], urut waktu
  const readKey = () => `nutrantara-dm-baca-v1:${meId()}`;
  let readAt = {};
  const loadRead = () => { try { readAt = JSON.parse(localStorage.getItem(readKey())) || {}; } catch { readAt = {}; } };
  const saveRead = () => { try { localStorage.setItem(readKey(), JSON.stringify(readAt)); } catch { /* abaikan */ } };
  const peer = (e) => (e.from === meId() ? e.to : e.from);
  function addEntries(list) {
    list.forEach((e) => {
      const id = peer(e);
      const arr = log.get(id) || [];
      if (!arr.some((x) => x.id === e.id)) arr.push(e);
      arr.sort((a, b) => (a.at < b.at ? -1 : 1));
      log.set(id, arr.slice(-80));
    });
  }
  const unreadOf = (id) => (log.get(id) || []).filter((e) => e.from === id && e.at > (readAt[id] || '')).length;
  const unreadTotal = () => [...log.keys()].reduce((n, id) => n + unreadOf(id), 0);
  function markRead(id) {
    const arr = log.get(id) || [];
    if (!arr.length) return;
    readAt[id] = arr[arr.length - 1].at;
    saveRead();
  }

  // ---------- Status ----------
  const social = () => net.social || { friends: [], incoming: [], outgoing: [], gifts: { today: 0, max: 5 } };
  const isFriend = (id) => social().friends.some((f) => f.id === id);
  const live = (id) => net.players.get(id) || null;
  function placeOf(id) {
    const p = live(id);
    if (!p) return '○ luring';
    if (p.zone !== 'world') return '● daring · lobi';
    const isl = W && Number.isFinite(p.tx) ? W.islandAt(p.tx, p.ty) : null;
    const i = W && Number.isInteger(isl) ? W.islands.find((x) => x.id === isl) : null;
    return `● daring · ${i ? esc(i.name) : 'di dunia'}`;
  }

  let view = null; // { tab: 'friends'|'find'|'chat'|'gift', id?, item? }
  let note = null; // { kind: 'ok'|'warn', text }
  let duel = null; // tampilan duel dari server
  let invites = []; // tantangan masuk: [{ from, alias, color, lv, expiresAt }]
  let sentInvite = null; // tantangan yang kukirim: { to, alias, expiresAt }

  // ---------- Panel Teman ----------
  const layer = document.createElement('div');
  layer.id = 'sc-layer';
  layer.innerHTML = `
    <div class="kp-panel wide sc-panel" id="sc-panel" role="dialog" aria-modal="false" aria-labelledby="sc-title" hidden>
      <button type="button" class="holo-close" id="sc-close" aria-label="Tutup panel Teman (Esc)">×</button>
      <div id="sc-body"></div>
    </div>
    <div class="sc-invites" id="sc-invites" aria-live="polite"></div>
    <div class="kp-panel sc-duel" id="sc-duel" role="dialog" aria-modal="false" aria-labelledby="sc-duel-title" hidden>
      <div id="sc-duel-body"></div>
    </div>`;
  document.body.append(layer);
  const panel = $('#sc-panel');
  const duelPanel = $('#sc-duel');
  [panel, duelPanel].forEach((el) => el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && el === panel) close();
  }));
  $('#sc-close').addEventListener('click', () => close());

  function open(v = { tab: 'friends' }) {
    view = v; note = null;
    panel.hidden = false;
    if (v.tab === 'chat' && v.id) { net.socialAct({ action: 'history', id: v.id }); markRead(v.id); }
    render();
    setTimeout(() => {
      const f = panel.querySelector('[data-autofocus]') || panel.querySelector('.sc-tabs button[aria-pressed="true"]');
      if (f) f.focus();
    }, 40);
  }
  function close() { panel.hidden = true; view = null; note = null; renderChip(); }

  const tabBtn = (
    id,
    label,
    extra = ''
  ) => `<button type="button" data-sc-tab="${id}" aria-pressed="${view.tab === id}">${label}${extra}</button>`;
  const badgeN = (n) => (n ? ` <b class="sc-count" aria-label="${n} baru">${n}</b>` : '');
  const noteHtml = () => (note ? `<div class="kp-note ${note.kind}" role="status"><b>${esc(note.text)}</b></div>` : '');
  const face = (p) => `<span class="sc-face" style="--c:${esc(p.color || '#68dce7')}" aria-hidden="true">${esc((p.alias || '?').slice(
    0,
    1
  ).toUpperCase())}</span>`;

  function renderFriends() {
    const s = social();
    const duelOff = !on('duelOn');
    const req = s.incoming.length ? `<h3>Permintaan pertemanan</h3><ul class="sc-list">${s.incoming.map((p) => `<li>${face(p)}<span class="sc-who"><b>${esc(p.alias)}</b><small>Lv ${p.lv} · ingin berteman</small></span>
      <span class="sc-acts"><button type="button" class="button button-primary" data-sc="accept" data-id="${esc(p.id)}">✓ Terima</button><button type="button" class="button button-secondary" data-sc="decline" data-id="${esc(p.id)}">Tolak</button></span></li>`).join('')}</ul>` : '';
    const friends = s.friends.length ? `<ul class="sc-list">${s.friends.map((p) => {
      const here = Boolean(live(p.id));
      const n = unreadOf(p.id);
      return `<li>${face(p)}<span class="sc-who"><b>${esc(p.alias)}</b><small>Lv ${p.lv} · ${placeOf(p.id)}</small></span>
        <span class="sc-acts">
          <button type="button" class="button button-secondary" data-sc-open="chat" data-id="${esc(p.id)}"${on('dmOn')
              ? ''
              : ' disabled title="Pesan pribadi dimatikan guru"'}>💬 Pesan${n ? ` <b class="sc-count">${n}</b>` : ''}</button>
          <button type="button" class="button button-secondary" data-sc-open="gift" data-id="${esc(p.id)}">🎁 Hadiah</button>
          <button type="button" class="button button-primary" data-sc="duel" data-id="${esc(p.id)}"${here && !duelOff
              ? ''
              : ` disabled title="${duelOff ? 'Duel dimatikan guru' : 'Teman harus sedang daring'}"`}>🧠 Duel</button>
          <button type="button" class="link-button" data-sc="remove" data-id="${esc(p.id)}" aria-label="Hapus ${esc(p.alias)} dari daftar teman">Hapus</button>
        </span></li>`;
    }).join('')}</ul>` : '<p class="kp-tip">Belum ada teman. Buka tab <b>Cari teman</b> untuk mengirim permintaan ke teman kelas yang sedang daring.</p>';
    const out = s.outgoing.length ? `<h3>Menunggu jawaban</h3><ul class="sc-list small">${s.outgoing.map(
      (p) => `<li>${face(p)}<span class="sc-who"><b>${esc(p.alias)}</b><small>permintaan terkirim</small></span><span class="sc-acts"><button type="button" class="link-button" data-sc="cancel" data-id="${esc(p.id)}">Batalkan</button></span></li>`
    ).join('')}</ul>` : '';
    return `${req}<h3>Temanku <small>${s.friends.length}/30</small></h3>${friends}${out}`;
  }

  function renderFind() {
    const s = social();
    const list = [
      ...net.players.values()
    ].filter((p) => p.id !== meId()).sort((a, b) => a.alias.localeCompare(b.alias, 'id'));
    if (!list.length) return '<p class="kp-tip">Belum ada teman kelas lain yang daring. Coba lagi nanti.</p>';
    return `<p class="kp-tip">Teman kelas yang sedang daring. Kirim permintaan pertemanan, atau tantang adu fakta tentang sistem pencernaan.</p>
      <ul class="sc-list">${list.map((p) => {
        const friend = isFriend(p.id);
        const pending = s.outgoing.some((x) => x.id === p.id);
        const incoming = s.incoming.some((x) => x.id === p.id);
        const add = friend ? '<span class="sc-tag">✓ teman</span>'
          : pending ? '<span class="sc-tag">menunggu…</span>'
            : `<button type="button" class="button button-secondary" data-sc="request" data-id="${esc(p.id)}"${on('socialOn')
                ? ''
                : ' disabled title="Fitur teman dimatikan guru"'}>${incoming ? '✓ Terima teman' : '+ Teman'}</button>`;
        return `<li>${face(p)}<span class="sc-who"><b>${esc(p.alias)}</b><small>Lv ${p.lv || 1} · ${placeOf(p.id)}</small></span>
          <span class="sc-acts">${add}<button type="button" class="button button-primary" data-sc="duel" data-id="${esc(p.id)}"${on('duelOn') ? '' : ' disabled title="Duel dimatikan guru"'}>🧠 Duel</button></span></li>`;
      }).join('')}</ul>`;
  }

  function renderChat(id) {
    const f = social().friends.find((x) => x.id === id);
    if (!f) return '<p class="kp-tip">Penjelajah ini bukan temanmu lagi.</p>';
    const arr = log.get(id) || [];
    const items = arr.length ? arr.map((e) => {
      const mine = e.from === meId();
      const time = new Date(e.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const gift = e.gift
          ? `<span class="sc-gift">${esc(e.gift.icon)} ${mine ? 'Kamu mengirim' : 'Mengirimimu'} <b>${esc(e.gift.name)}</b></span>`
          : '';
      return `<li class="${mine ? 'me' : 'them'}"><small>${mine ? 'Kamu' : esc(f.alias)} · ${time}</small>${gift}${e.text ? `<p>${esc(e.text)}</p>` : ''}</li>`;
    }).join('') : '<li class="sc-empty">Belum ada pesan. Sapa temanmu!</li>';
    const can = on('dmOn') && !net.muted;
    return `<button type="button" class="link-button" data-sc-tab="friends">← Kembali ke daftar teman</button>
      <h3>${face(f)} Pesan dengan ${esc(f.alias)}</h3>
      <p class="sc-watch" role="note">🔍 Pesan pribadi tersimpan di server kelas dan <b>dapat dibaca guru</b>. Tulis dengan sopan, dan jangan bagikan data pribadi.</p>
      <ol class="sc-chat" id="sc-chat">${items}</ol>
      <form class="sc-send" id="sc-send">
        <label class="sr-only" for="sc-text">Pesan untuk ${esc(f.alias)}</label>
        <input id="sc-text" maxlength="200" autocomplete="off" placeholder="${can
            ? 'Tulis pesan…'
            : net.muted
                ? 'Kamu sedang dibisukan guru.'
                : 'Pesan pribadi dimatikan guru.'}" ${can ? 'data-autofocus' : 'disabled'} />
        <button type="submit" class="button button-primary"${can ? '' : ' disabled'}>Kirim</button>
      </form>`;
  }

  function renderGift(id) {
    const f = social().friends.find((x) => x.id === id);
    if (!f) return '<p class="kp-tip">Penjelajah ini bukan temanmu lagi.</p>';
    const g = social().gifts;
    const st = net.kampung ? net.kampung.state : null;
    const own = st ? [
      ...Object.entries(st.items || {}).map(([k, n]) => [k, n, KD.ITEMS[k]]),
      ...Object.entries(st.dishes || {}).map(([k, n]) => [k, n, KD.RECIPES[k]])
    ].filter(([, n, d]) => n > 0 && d) : [];
    const left = Math.max(0, g.max - g.today);
    const grid = own.length ? `<div class="sc-items" role="radiogroup" aria-label="Pilih barang untuk dihadiahkan">${own.map(([
      k,
      n,
      d
    ]) => `<button type="button" role="radio" aria-checked="${view.item === k}" data-sc-item="${esc(k)}"><span aria-hidden="true">${esc(d.icon)}</span><b>${esc(d.name)}</b><small>punya ${n}</small></button>`).join('')}</div>`
      : '<p class="kp-tip">Tasmu masih kosong. Petik bahan lokal di titik bercahaya atau masak di Dapur Lapangan, lalu hadiahkan ke teman.</p>';
    const noteOk = on('dmOn') && !net.muted;
    return `<button type="button" class="link-button" data-sc-tab="friends">← Kembali ke daftar teman</button>
      <h3>${face(f)} Hadiah untuk ${esc(f.alias)}</h3>
      <p class="kp-tip">Pilih satu bahan atau hidangan dari tasmu. Barangnya pindah ke tas temanmu. Sisa hadiah hari ini: <b>${left}/${g.max}</b>.</p>
      ${grid}
      ${own.length ? `<label class="sc-note-label" for="sc-note">Catatan (boleh kosong, dapat dibaca guru)</label>
      <input id="sc-note" maxlength="80" autocomplete="off" placeholder="${noteOk
          ? 'Mis. Buat quest Bu Laras ya!'
          : 'Catatan tidak tersedia'}"${noteOk ? '' : ' disabled'} />
      <p><button type="button" class="button button-primary" data-sc="gift" data-id="${esc(f.id)}"${view.item && left ? '' : ' disabled'}>🎁 Kirim hadiah</button></p>` : ''}`;
  }

  function render() {
    if (!view) return;
    const body = $('#sc-body');
    if (!online()) {
      body.innerHTML = `<h2 id="sc-title">👥 Teman</h2><p class="kp-tip">Teman, hadiah, pesan pribadi, dan duel Adu Fakta butuh server kelas. Dalam mode tamu fitur ini tidak tersedia.</p>`;
      return;
    }
    const s = social();
    const off = !on('socialOn')
        ? '<p class="kp-note warn" role="status"><b>Guru sedang mematikan permintaan teman dan hadiah.</b></p>'
        : '';
    const msgs = s.friends.reduce((n, f) => n + unreadOf(f.id), 0);
    const tabs = view.tab === 'chat' || view.tab === 'gift' ? '' : `<div class="sc-tabs" role="group" aria-label="Bagian panel Teman">${tabBtn(
      'friends',
      '👥 Teman',
      badgeN(s.incoming.length + msgs)
    )}${tabBtn('find', '🔎 Cari teman')}</div>`;
    const inner = view.tab === 'find'
        ? renderFind()
        : view.tab === 'chat' ? renderChat(view.id) : view.tab === 'gift' ? renderGift(view.id) : renderFriends();
    body.innerHTML = `<h2 id="sc-title">👥 Teman &amp; Adu Fakta</h2>${tabs}${off}${noteHtml()}${inner}`;
    const chat = $('#sc-chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }

  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || !view) return;
    if (b.dataset.scTab) { view = { tab: b.dataset.scTab }; note = null; render(); return; }
    if (b.dataset.scOpen) { open({ tab: b.dataset.scOpen, id: b.dataset.id }); return; }
    if (b.dataset.scItem) {
      view.item = b.dataset.scItem;
      render();
      const again = panel.querySelector(`[data-sc-item="${CSS.escape(view.item)}"]`);
      if (again) again.focus();
      return;
    }
    const a = b.dataset.sc;
    if (!a) return;
    const id = b.dataset.id;
    if (a === 'duel') { challenge(id); return; }
    if (a === 'remove') {
      const f = social().friends.find((x) => x.id === id);
      if (!window.confirm(
        `Hapus ${f ? f.alias : 'teman ini'} dari daftar teman? Riwayat pesan tetap tersimpan.`
      )) return;
    }
    if (a === 'gift') {
      const noteEl = $('#sc-note');
      net.socialAct({ action: 'gift', id, item: view.item, note: noteEl ? noteEl.value : '' });
      return;
    }
    net.socialAct({ action: a, id });
  });
  panel.addEventListener('submit', (e) => {
    if (e.target.id !== 'sc-send') return;
    e.preventDefault();
    const input = $('#sc-text');
    const text = input.value.trim();
    if (!text || !view || !view.id) return;
    net.socialAct({ action: 'dm', id: view.id, text });
    input.value = '';
  });

  // ---------- Duel Adu Fakta ----------
  function challenge(id) {
    if (!online()) return;
    if (duel) { toast('Selesaikan dulu duelmu yang sedang berjalan.'); return; }
    net.duelAct({ action: 'invite', id });
  }
  const secsLeft = (t) => Math.max(0, Math.ceil((t - Date.now()) / 1000));

  function renderInvites() {
    const host = $('#sc-invites');
    invites = invites.filter((i) => i.expiresAt > Date.now());
    if (sentInvite && sentInvite.expiresAt <= Date.now()) sentInvite = null;
    const sent = sentInvite
        ? `<div class="sc-invite sent" role="status"><span>🧠 Menunggu <b>${esc(sentInvite.alias)}</b> menerima tantangan… <small>${secsLeft(sentInvite.expiresAt)} dtk</small></span></div>`
        : '';
    const prevFocus = document.activeElement && host.contains(document.activeElement)
        ? document.activeElement.dataset.inv
        : null;
    host.innerHTML = sent + invites.map((i) => `<div class="sc-invite" role="alertdialog" aria-label="Tantangan duel dari ${esc(i.alias)}">
      ${face(i)}<span><b>${esc(i.alias)}</b> (Lv ${i.lv}) menantangmu <b>Adu Fakta</b>: 5 pernyataan “Mitos atau Fakta?”. <small>${secsLeft(i.expiresAt)} dtk</small></span>
      <span class="sc-acts"><button type="button" class="button button-primary" data-inv="accept" data-id="${esc(i.from)}">Terima</button><button type="button" class="button button-secondary" data-inv="decline" data-id="${esc(i.from)}">Tolak</button></span></div>`).join('');
    if (prevFocus) { const f = host.querySelector(`[data-inv="${prevFocus}"]`); if (f) f.focus(); }
  }
  $('#sc-invites').addEventListener('click', (e) => {
    const b = e.target.closest('[data-inv]');
    if (!b) return;
    net.duelAct({ action: b.dataset.inv, id: b.dataset.id });
    invites = invites.filter((i) => i.from !== b.dataset.id);
    renderInvites();
  });
  $('#sc-invites').addEventListener('keydown', (e) => e.stopPropagation());

  const pickLabel = (a) => (a === 'mitos' ? 'Mitos' : a === 'fakta' ? 'Fakta' : 'tidak menjawab');
  const mark = (v) => (v ? '— ✓ tepat' : '— ✗ keliru');
  function renderDuel() {
    if (!duel) { duelPanel.hidden = true; return; }
    const d = duel;
    const me = d.you; const them = 1 - me;
    const [pa, pb] = [d.players[me], d.players[them]];
    const head = `<div class="sc-duel-head"><h2 id="sc-duel-title">🧠 Adu Fakta</h2><span>Soal ${Math.min(
      d.round || 1,
      d.rounds
    )}/${d.rounds}</span></div>
      <div class="sc-score"><span>${face(pa)} <b>Kamu</b> <em>${d.score[me]}</em></span><span class="vs" aria-hidden="true">vs</span><span><em>${d.score[them]}</em> <b>${esc(pb.alias)}</b> ${face(pb)}</span></div>`;
    let body = '';
    if (d.state === 'start') body = `<p class="boss-hint" role="status">Duel dimulai! Bersiap: tentukan apakah tiap pernyataan <b>mitos</b> atau <b>fakta</b>. Jawaban tepat = 1 poin.</p>`;
    else if (d.state === 'question' && d.q) {
      const answered = Boolean(d.mine);
      const wait = !answered && Date.now() - (d.shownAt || 0) < 1200;
      body = `<div class="sc-timer" aria-hidden="true"><i style="--t:${Math.max(
        0,
        d.deadline - Date.now()
      )}ms"></i></div>
        <p class="boss-statement">“${esc(d.q.text)}”</p>
        <div class="boss-answers"><button type="button" class="boss-answer mitos" data-duel="mitos"${answered || wait ? ' disabled' : ''}><span aria-hidden="true">✗</span> MITOS</button><button type="button" class="boss-answer fakta" data-duel="fakta"${answered || wait ? ' disabled' : ''}><span aria-hidden="true">✓</span> FAKTA</button></div>
        <p class="boss-hint" role="status">${answered
            ? `Jawabanmu: <b>${pickLabel(d.mine)}</b>. ${d.answered[them] ? '' : `Menunggu ${esc(pb.alias)}…`}`
            : wait
                ? 'Baca pernyataannya dulu…'
                : `${d.answered[them] ? `${esc(pb.alias)} sudah menjawab. ` : ''}Sisa waktu <span id="sc-secs">${secsLeft(d.deadline)}</span> detik.`}</p>`;
    } else if (d.state === 'reveal' && d.reveal) {
      const r = d.reveal;
      body = `<p class="boss-statement">“${esc(d.q ? d.q.text : '')}”</p>
        <div class="boss-result ${r.ok[me] ? 'ok' : 'no'}" role="status"><b>${r.ok[me] ? '✓ Tepat!' : '✗ Belum tepat.'} Jawabannya: ${r.answer === 'mitos' ? 'MITOS' : 'FAKTA'}</b><span>${esc(r.explain)}</span></div>
        <ul class="sc-picks"><li>Kamu: ${pickLabel(r.picks[me])} ${mark(r.ok[me])}</li><li>${esc(pb.alias)}: ${pickLabel(r.picks[them])} ${mark(r.ok[them])}</li></ul>
        <p class="boss-hint">${d.round < d.rounds ? 'Soal berikutnya sebentar lagi…' : 'Menghitung hasil…'}</p>`;
    } else if (d.state === 'end' && d.result) {
      const r = d.result;
      const why = r.reason === 'menyerah' ? (r.winner === me ? `${esc(pb.alias)} menyerah.` : 'Kamu menyerah.')
        : r.reason === 'terputus' ? (r.winner === me
            ? `${esc(pb.alias)} terputus dari server.`
            : 'Sambunganmu terputus.')
          : r.reason === 'dihentikan' ? 'Duel dihentikan guru.' : '';
      const title = r.reason === 'dihentikan'
          ? 'Duel dihentikan'
          : r.winner === -1 ? '🤝 Seri!' : r.winner === me ? '🏅 Kamu menang!' : `${esc(pb.alias)} menang`;
      body = `<div class="boss-end ${r.winner === me ? 'won' : ''}" role="status"><b>${title}</b><span>${why} Skor akhir ${d.score[me]}–${d.score[them]}. ${r.winner === me || r.winner === -1
          ? 'Hebat, pemahamanmu makin tajam!'
          : 'Baca lagi pembahasannya, lalu coba tantang lagi.'}</span></div>
        <p class="sc-acts"><button type="button" class="button button-primary" data-duel-end="again" data-id="${esc(pb.id)}"${live(pb.id) && on('duelOn') ? '' : ' disabled'}>Tantang lagi</button><button type="button" class="button button-secondary" data-duel-end="close">Tutup</button></p>`;
    }
    const leave = d.state === 'question' || d.state === 'reveal' || d.state === 'start'
        ? '<p class="sc-leave"><button type="button" class="link-button" data-duel-end="leave">Menyerah</button></p>'
        : '';
    duelPanel.hidden = false;
    $('#sc-duel-body').innerHTML = head + body + leave;
  }
  duelPanel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || !duel) return;
    if (b.dataset.duel) {
      duelPanel.querySelectorAll('[data-duel]').forEach((x) => { x.disabled = true; });
      net.duelAct({ action: 'answer', round: duel.round, a: b.dataset.duel });
      return;
    }
    const a = b.dataset.duelEnd;
    if (a === 'leave') {
      if (window.confirm('Menyerah? Lawanmu akan dinyatakan menang.')) net.duelAct({ action: 'leave' });
      return;
    }
    if (a === 'again') { const id = b.dataset.id; duel = null; renderDuel(); challenge(id); return; }
    if (a === 'close') { duel = null; renderDuel(); }
  });

  // Hitung mundur: detik tersisa, kartu tantangan, dan tombol yang menunggu jeda baca.
  setInterval(() => {
    if (invites.length || sentInvite) renderInvites();
    if (duel && duel.state === 'question') {
      const secs = $('#sc-secs');
      if (secs) secs.textContent = String(secsLeft(duel.deadline));
      if (!duel.mine
          && duelPanel.querySelector('[data-duel][disabled]')
          && Date.now() - (duel.shownAt || 0) >= 1200) renderDuel();
    }
  }, 500);

  net.on('duel', (m) => {
    const prev = duel;
    duel = {
      ...m.duel,
      shownAt: prev && prev.round === m.duel.round && prev.state === 'question' ? prev.shownAt : Date.now()
    };
    if (duel.state === 'start') {
      sentInvite = null;
      invites = [];
      renderInvites();
      if (!panel.hidden) close();
      sting('naik');
    }
    if (duel.state === 'end'
        && duel.result
        && duel.result.winner === duel.you
        && (!prev || prev.state !== 'end')) sting('menang');
    renderDuel();
    if (duel.state === 'question' && (!prev || prev.round !== duel.round)) setTimeout(() => {
      const f = duelPanel.querySelector('[data-duel]');
      if (f && !f.disabled) f.focus();
    }, 1250);
  });
  net.on('duel-error', (m) => {
    if (duel && !duelPanel.hidden) {
      const h = duelPanel.querySelector('.boss-hint');
      if (h) h.textContent = m.message;
      renderDuelSoon();
    } else toast(m.message);
  });
  let soon = null;
  function renderDuelSoon() { clearTimeout(soon); soon = setTimeout(renderDuel, 1500); }
  net.on('duel-invite', (m) => {
    invites = invites.filter((i) => i.from !== m.from).concat(m);
    renderInvites();
    sting('lencana');
  });
  net.on('duel-invite-sent', (m) => {
    sentInvite = { to: m.to, alias: m.alias, expiresAt: m.expiresAt };
    renderInvites();
  });
  net.on('duel-invite-end', (m) => {
    if (sentInvite && m.to === sentInvite.to) {
      if (m.reason === 'ditolak') toast(`${sentInvite.alias} menolak tantangan.`);
      else if (m.reason === 'kedaluwarsa') toast(`${sentInvite.alias} belum menjawab tantangan.`);
      sentInvite = null;
    }
    invites = invites.filter((i) => i.from !== m.from || i.to !== m.to);
    renderInvites();
  });

  // ---------- Pesan & status dari server ----------
  net.on('social', (m) => {
    if (m.recent) { log.clear(); loadRead(); addEntries(m.recent); }
    if (m.note) toast(m.note);
    if (m.action === 'gift' && m.ok) { note = { kind: 'ok', text: '🎁 Hadiah terkirim!' }; if (view) view.item = null; }
    else if (m.action === 'request' && m.ok) note = {
      kind: 'ok',
      text: 'Permintaan pertemanan terkirim (atau langsung diterima bila ia sudah memintamu).'
    };
    else if (m.action === 'accept' && m.ok) note = { kind: 'ok', text: 'Kalian sekarang berteman!' };
    if (!panel.hidden) render();
    renderChip();
  });
  net.on('social-error', (m) => {
    if (!panel.hidden) { note = { kind: 'warn', text: m.message }; render(); } else toast(m.message);
  });
  net.on('dm', (m) => {
    const e = m.entry;
    addEntries([e]);
    const id = peer(e);
    if (view && view.tab === 'chat' && view.id === id && !panel.hidden) {
      markRead(id);
      render();
      const t = $('#sc-text');
      if (t && !t.disabled) t.focus();
    }
    else if (e.from !== meId()) {
      toast(
        e.gift ? `🎁 ${e.fromAlias} mengirimimu ${e.gift.name}${e.text ? `: “${e.text}”` : ''}` : `💬 ${e.fromAlias}: ${e.text.length > 60 ? `${e.text.slice(
          0,
          60
        )}…` : e.text}`
      );
      if (!panel.hidden) render();
    }
    renderChip();
  });
  net.on('dm-history', (m) => {
    addEntries(m.list || []);
    if (view && view.tab === 'chat' && view.id === m.with) { markRead(m.with); render(); }
    renderChip();
  });
  net.on('players', () => { if (!panel.hidden && view && (view.tab === 'find' || view.tab === 'friends')) render(); });
  net.on('settings', () => { if (!panel.hidden) render(); renderChip(); });
  net.on('welcome', () => { duel = null; invites = []; sentInvite = null; renderDuel(); renderInvites(); });

  // ---------- Tombol HUD dunia & lobi, tombol O ----------
  function chipLabel() {
    const n = social().incoming.length + unreadTotal();
    return `👥 <b>Teman</b>${n ? ` <b class="sc-count" aria-label="${n} baru">${n}</b>` : ''}`;
  }
  function renderChip() {
    const show = online();
    const host = $('.w3-hud-left');
    let chip = $('#sc-chip');
    if (host && !chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.id = 'sc-chip';
      chip.className = 'w3-chip kp-chip sc-chip';
      chip.title = 'Teman, hadiah, pesan pribadi, dan duel Adu Fakta (tombol O)';
      chip.addEventListener('click', () => (panel.hidden ? open() : close()));
      host.append(chip);
    }
    if (chip) {
      const n = social().incoming.length + unreadTotal();
      chip.hidden = !show;
      chip.dataset.key = 'O';
      chip.innerHTML = `<i aria-hidden="true">👥</i><small>Teman</small>${n ? `<b class="w3-slot-badge">${n}</b>` : ''}`;
      chip.setAttribute('aria-label', `Teman${n ? `, ${n} baru` : ''} (tombol O)`);
    }
    const lobbyHost = $('#lobby-friends');
    let lb = $('#lobby-social');
    if (lobbyHost && !lb) {
      lb = document.createElement('button');
      lb.type = 'button';
      lb.id = 'lobby-social';
      lb.className = 'button button-secondary lobby-social';
      lb.addEventListener('click', () => open());
      lobbyHost.after(lb);
    }
    if (lb) { lb.hidden = !show; lb.innerHTML = `${chipLabel()} <small>· pesan, hadiah, duel</small>`; }
  }
  setInterval(renderChip, 3000);
  net.on('status', renderChip);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyO' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = document.activeElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (document.body.dataset.phase !== 'game' || game.visibleScreen !== 'world') return;
    if (panel.hidden) open(); else close();
  });
  document.addEventListener('nutra:screen', (e) => {
    if (e.detail !== 'world' && e.detail !== 'lobby' && !panel.hidden) close();
  });

  window.NutraSocial = {
    open: (tab = 'friends', id) => open({ tab, id }),
    close,
    challenge,
    get duel() { return duel; },
    get unread() { return unreadTotal(); }
  };
})();
