/*
 * Panel guru NUTRANTARA · akun staf (sejak 2.2).
 * Penyiapan Administrator pertama (mode PIN), tabel akun staf, log audit, dan dialog "Akun saya".
 * Berbicara dengan server lewat window.NutraAdmin (admin.js) dan event 'nutra:admin'.
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const A = () => window.NutraAdmin;
  const ROLE = { administrator: '🛡 Administrator', guru: '📘 Guru', pengamat: '👁 Pengamat' };
  const when = (iso) => (iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  let staff = [];
  let audit = [];

  // ---------- Penyiapan Administrator pertama (masuk dengan PIN) ----------
  $('#setup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const password = $('#setup-pass').value;
    if (password !== $('#setup-pass2').value) { A().toast('Kedua kata sandi tidak sama.'); return; }
    A().command('staff-create', { username: $('#setup-user').value.trim().toLowerCase(), name: $('#setup-name').value.trim(), role: 'administrator', password });
    $('#setup-pass').value = ''; $('#setup-pass2').value = '';
  });

  // ---------- Akun staf ----------
  function renderStaff() {
    const me = A().me();
    $('#staff-body').innerHTML = staff.map((s) => {
      const self = me && me.username === s.username;
      const roleSel = self ? esc(ROLE[s.role]) : `<label class="sr-only" for="role-${esc(s.id)}">Peran ${esc(s.username)}</label><select id="role-${esc(s.id)}" class="text-input admin-small" data-staff-role="${esc(s.id)}">${Object.keys(ROLE).map((r) => `<option value="${r}" ${r === s.role ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select>`;
      const status = s.disabled ? '<span class="tag warn">⛔ nonaktif</span>' : s.mustChange ? '<span class="tag">🔑 sandi sementara</span>' : '<span class="tag">✓ aktif</span>';
      return `<tr data-staff="${esc(s.id)}"><th scope="row">${esc(s.name)} <small>@${esc(s.username)}${self ? ' · Anda' : ''}</small><br><small>dibuat ${esc(when(s.createdAt))} oleh ${esc(s.createdBy || '—')}</small></th>
        <td>${roleSel}</td><td>${status}</td><td>${esc(when(s.lastLogin))}</td><td>${s.sessions}</td>
        <td class="row-actions">
          ${self ? '' : `<button type="button" class="button button-secondary admin-small" data-staff-act="toggle">${s.disabled ? 'Aktifkan' : 'Nonaktifkan'}</button>`}
          <button type="button" class="button button-secondary admin-small" data-staff-act="reset">Atur ulang sandi</button>
          <button type="button" class="button button-secondary admin-small" data-staff-act="revoke">Cabut sesi</button>
          ${self ? '' : '<button type="button" class="button button-secondary admin-small danger" data-staff-act="delete">Hapus</button>'}
        </td></tr>`;
    }).join('') || '<tr><td colspan="6">Belum ada akun staf.</td></tr>';
  }
  $('#staff-form').addEventListener('submit', (e) => {
    e.preventDefault();
    A().command('staff-create', { username: $('#staff-new-user').value.trim().toLowerCase(), name: $('#staff-new-name').value.trim(), role: $('#staff-new-role').value });
    $('#staff-new-user').value = ''; $('#staff-new-name').value = '';
  });
  $('#staff-body').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-staff-role]');
    if (!sel) return;
    const s = staff.find((x) => x.id === sel.dataset.staffRole);
    if (s && confirm(`Ubah peran ${s.username} menjadi ${ROLE[sel.value]}? Staf itu akan keluar dan harus masuk lagi.`)) A().command('staff-update', { staffId: s.id, role: sel.value });
    else if (s) sel.value = s.role;
  });
  $('#staff-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-staff-act]');
    if (!b) return;
    const s = staff.find((x) => x.id === b.closest('tr').dataset.staff);
    if (!s) return;
    const act = b.dataset.staffAct;
    if (act === 'toggle' && confirm(`${s.disabled ? 'Aktifkan' : 'Nonaktifkan'} akun ${s.username}?`)) A().command('staff-update', { staffId: s.id, disabled: !s.disabled });
    if (act === 'reset' && confirm(`Atur ulang kata sandi ${s.username}? Semua sesinya dikeluarkan dan kata sandi sementara ditampilkan sekali.`)) A().command('staff-reset-password', { staffId: s.id });
    if (act === 'revoke' && confirm(`Keluarkan ${s.username} dari semua perangkat?`)) A().command('staff-revoke', { staffId: s.id });
    if (act === 'delete' && confirm(`Hapus akun staf ${s.username}? Log audit atas namanya tetap disimpan.`)) A().command('staff-delete', { staffId: s.id });
  });
  $('#btn-max-players').addEventListener('click', () => A().command('set-max-players', { value: Number($('#max-players').value) }));

  // ---------- Log audit ----------
  const auditRows = () => {
    const q = $('#audit-filter').value.trim().toLocaleLowerCase('id');
    return audit.slice().reverse().filter((e) => !q || `${e.by || ''} ${e.action} ${e.target || ''} ${e.role || ''}`.toLocaleLowerCase('id').includes(q));
  };
  function renderAudit() {
    const rows = auditRows();
    $('#audit-count').textContent = `${rows.length} DARI ${audit.length} ENTRI`;
    $('#audit-body').innerHTML = rows.slice(0, 300).map((e) => `<tr><td>${esc(when(e.at))}</td><td>${esc(e.by || '—')}</td><td>${esc(e.role ? ROLE[e.role] || e.role : '—')}</td><td>${esc(e.action)}</td><td>${esc(e.target || '')}</td><td><small>${esc(e.ip)}</small></td></tr>`).join('')
      + (rows.length > 300 ? `<tr><td colspan="6">${rows.length - 300} entri lama lainnya ada di CSV.</td></tr>` : '')
      || '<tr><td colspan="6">Tidak ada entri.</td></tr>';
    $('#btn-audit-csv').disabled = !audit.length;
  }
  $('#btn-audit-load').addEventListener('click', () => A().command('audit-list'));
  $('#audit-filter').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(renderAudit, 150); }; })());
  $('#btn-audit-csv').addEventListener('click', () => {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['waktu', 'pelaku', 'peran', 'perintah', 'sasaran', 'ip'].join(','), ...auditRows().map((e) => [e.at, e.by, e.role, e.action, e.target, e.ip].map(cell).join(','))];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `nutrantara-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  });

  // ---------- Akun saya ----------
  const accDlg = $('#account-dialog');
  function openAccount(must) {
    $('#account-must').hidden = !must;
    $('#account-close').hidden = must;
    if (!accDlg.open) accDlg.showModal();
    $('#acc-old').focus();
  }
  $('#btn-account').addEventListener('click', () => openAccount(false));
  $('#account-close').addEventListener('click', () => accDlg.close());
  // Selama kata sandi sementara belum diganti, dialog tidak bisa ditutup dengan Esc.
  accDlg.addEventListener('cancel', (e) => { if (!$('#account-must').hidden) e.preventDefault(); });
  $('#account-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('#acc-new').value !== $('#acc-new2').value) { A().toast('Kedua kata sandi baru tidak sama.'); return; }
    A().command('me-password', { old: $('#acc-old').value, password: $('#acc-new').value });
  });
  $('#btn-logout-all').addEventListener('click', () => { if (confirm('Keluar dari panel guru di semua perangkat, termasuk yang ini?')) A().command('me-logout-all'); });

  window.addEventListener('nutra:admin', (ev) => {
    const m = ev.detail;
    switch (m.type) {
      case 'admin-welcome':
        if (A().can('staff-list')) A().command('staff-list');
        break;
      case 'admin-must-change': openAccount(true); break;
      case 'admin-me':
        ['#acc-old', '#acc-new', '#acc-new2'].forEach((s) => { $(s).value = ''; });
        $('#account-must').hidden = true;
        if (accDlg.open) accDlg.close();
        break;
      case 'admin-logout': if (accDlg.open) accDlg.close(); break;
      case 'admin-staff': staff = m.list || []; renderStaff(); break;
      case 'admin-staff-password':
        window.alert(`Kata sandi sementara untuk staf ${m.username}:\n\n${m.password}\n\nBerikan langsung, jangan lewat obrolan kelas. Staf wajib menggantinya saat pertama masuk.`);
        break;
      case 'admin-audit': audit = m.list || []; renderAudit(); break;
      case 'admin-state':
        if (document.activeElement !== $('#max-players') && m.settings) $('#max-players').value = m.maxPlayers || m.settings.maxPlayers || '';
        break;
      default: break;
    }
  });
})();
