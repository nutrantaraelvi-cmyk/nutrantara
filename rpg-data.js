/*
 * NUTRANTARA — aturan RPG (sejak 1.5): XP, level, gelar penjelajah, dan lencana prestasi.
 * Skrip biasa tanpa DOM: dimuat peramban (window.NUTRANTARA_RPG) dan server/uji lewat vm.
 *
 * XP tidak pernah disimpan sebagai angka yang bisa dinaikkan klien. XP selalu dihitung ulang dari "fakta":
 * progres yang sudah divalidasi server (jawaban & segel), bintang mini-game, kepingan arsip, pulau jelajah,
 * busana Butik, poin PjBL, regu, dan event Bos Mitos Gizi. Skor rapor 420 tidak terpengaruh.
 */
window.NUTRANTARA_RPG = (() => {
  const SHARD_GOAL = 48; // jumlah kepingan arsip di dunia 3D (HUD "✦ n/48")
  const ISLAND_GOAL = 6; // pulau jelajah (kind: 'wild')
  const MAX_LEVEL = 30;
  const RECIPE_GOAL = 9; // resep Dapur Lapangan (kampung-data.js)
  const GATHER_XP_CAP = 150; // XP dari memetik bahan dibatasi agar tidak sekadar diulang-ulang
  // Sosial (2.1): XP hadiah & duel dibatasi agar tidak bisa "dipanen" berdua. Jumlah teman hanya memberi lencana.
  const SOCIAL_CAP = { gifts: 15, duels: 30, duelWins: 20 };

  // [pos, kunci di activity, id stasiun, nama] — bintang ★ tiap mini-game khas pulau.
  const STARS = [
    [2, 'lab', 'lab', 'Meja Uji Reagen'],
    [3, 'sort', 'sortir', 'Gerbang Pilah'],
    [3, 'villi', 'vili', 'Simulator Vili 3D'],
    [4, 'benang', 'benang', 'Papan Benang Merah'],
    [4, 'kolon', 'kolon', 'Mesin Uji Adil'],
    [4, 'siaran', 'siaran', 'Menara Siaran'],
    [5, 'pecah', 'pecah', 'Mesin Pemecah Klaim'],
    [5, 'kemasan', 'kemasan', 'Kemasan Berputar'],
    [5, 'studio', 'studio', 'Studio Naskah Jujur']
  ];

  const XP = {
    answered: 10,
    correct: 30,
    seal: 60,
    allSeals: 100,
    star: 8,
    presented: 40,
    shard: 6,
    island: 25,
    owned: 5,
    pjbl: 1,
    team: 30,
    bossHit: 4,
    bossWin: 50,
    bossFinal: 25,
    cooked: 15,
    gathered: 1,
    gift: 4,
    duel: 5,
    duelWin: 10
  };

  const TITLES = [
    [1, 'Penjelajah Pemula'], [3, 'Pengamat Pangan'], [5, 'Detektif Gizi'], [7, 'Analis Arsip'],
    [9, 'Ahli Cerna'], [12, 'Pakar Bukti'], [15, 'Duta Pangan Nusantara'], [20, 'Legenda Nusantara']
  ];

  const star3 = (id) => (f) => (f.stars[id] || 0) >= 3;
  const BADGES = [
    {
      id: 'langkah',
      group: 'Ekspedisi',
      icon: '🥾',
      name: 'Langkah Pertama',
      desc: 'Menyegel Pos 1.',
      test: (f) => f.sealedIds.includes(1)
    },
    {
      id: 'setengah',
      group: 'Ekspedisi',
      icon: '🧭',
      name: 'Separuh Jalan',
      desc: 'Menyegel 3 pos.',
      test: (f) => f.sealed >= 3
    },
    {
      id: 'tamat',
      group: 'Ekspedisi',
      icon: '✦',
      name: 'Ekspedisi Tamat',
      desc: 'Menyegel keenam pos.',
      test: (f) => f.sealed >= 6
    },
    {
      id: 'tepat5',
      group: 'Ekspedisi',
      icon: '🎯',
      name: 'Penembak Jitu',
      desc: '5 jawaban Papan Laporan tepat.',
      test: (f) => f.correct >= 5
    },
    {
      id: 'sempurna',
      group: 'Ekspedisi',
      icon: '💯',
      name: 'Tanpa Cela',
      desc: 'Kesepuluh jawaban Papan Laporan tepat.',
      test: (f) => f.correct >= 10
    },
    {
      id: 'panggung',
      group: 'Ekspedisi',
      icon: '🎤',
      name: 'Koki Juara',
      desc: 'Mempresentasikan kartu menu di Panggung Pos 6.',
      test: (f) => f.presented
    },
    {
      id: 'laboran',
      group: 'Mini-game',
      icon: '⚗',
      name: 'Laboran Teliti',
      desc: '★★★ di Meja Uji Reagen.',
      test: star3('lab')
    },
    {
      id: 'pemilah',
      group: 'Mini-game',
      icon: '⇵',
      name: 'Pemilah Jitu',
      desc: '★★★ di Gerbang Pilah.',
      test: star3('sortir')
    },
    {
      id: 'vili',
      group: 'Mini-game',
      icon: '🧬',
      name: 'Ahli Vili',
      desc: '★★★ di Simulator Vili 3D.',
      test: star3('vili')
    },
    {
      id: 'benang',
      group: 'Mini-game',
      icon: '🧵',
      name: 'Penelusur Benang',
      desc: '★★★ di Papan Benang Merah.',
      test: star3('benang')
    },
    {
      id: 'adil',
      group: 'Mini-game',
      icon: '⚖',
      name: 'Penguji Adil',
      desc: '★★★ di Mesin Uji Adil.',
      test: star3('kolon')
    },
    {
      id: 'penyiar',
      group: 'Mini-game',
      icon: '📡',
      name: 'Penyiar Jujur',
      desc: '★★★ di Menara Siaran.',
      test: star3('siaran')
    },
    {
      id: 'pemecah',
      group: 'Mini-game',
      icon: '🔨',
      name: 'Pemecah Klaim',
      desc: '★★★ di Mesin Pemecah Klaim.',
      test: star3('pecah')
    },
    {
      id: 'label',
      group: 'Mini-game',
      icon: '📦',
      name: 'Pembaca Label',
      desc: '★★★ di Kemasan Berputar.',
      test: star3('kemasan')
    },
    {
      id: 'naskah',
      group: 'Mini-game',
      icon: '🎬',
      name: 'Penulis Jujur',
      desc: '★★★ di Studio Naskah Jujur.',
      test: star3('studio')
    },
    {
      id: 'bintang',
      group: 'Mini-game',
      icon: '🌟',
      name: 'Kolektor Bintang',
      desc: '20 bintang dari semua mini-game.',
      test: (f) => f.starTotal >= 20
    },
    {
      id: 'keping10',
      group: 'Jelajah',
      icon: '✨',
      name: 'Pemburu Kepingan',
      desc: 'Mengumpulkan 10 kepingan arsip.',
      test: (f) => f.shards >= 10
    },
    {
      id: 'keping',
      group: 'Jelajah',
      icon: '🏆',
      name: 'Penjaga Arsip',
      desc: `Mengumpulkan ${SHARD_GOAL} kepingan arsip.`,
      test: (f) => f.shards >= SHARD_GOAL
    },
    {
      id: 'pulau',
      group: 'Jelajah',
      icon: '🏝',
      name: 'Penjelajah Pulau',
      desc: `Menemukan ${ISLAND_GOAL} pulau jelajah.`,
      test: (f) => f.islands >= ISLAND_GOAL
    },
    {
      id: 'gaya',
      group: 'Jelajah',
      icon: '👘',
      name: 'Gaya Nusantara',
      desc: 'Memiliki 3 busana Butik Nusantara.',
      test: (f) => f.owned >= 3
    },
    {
      id: 'pemetik',
      group: 'Kampung',
      icon: '🧺',
      name: 'Pemetik Rajin',
      desc: 'Memetik 50 bahan pangan lokal.',
      test: (f) => f.gathered >= 50
    },
    {
      id: 'koki',
      group: 'Kampung',
      icon: '🍳',
      name: 'Koki Nusantara',
      desc: 'Menguasai 5 resep Dapur Lapangan.',
      test: (f) => f.cooked >= 5
    },
    {
      id: 'juru',
      group: 'Kampung',
      icon: '👩‍🍳',
      name: 'Juru Masak Agung',
      desc: `Menguasai ${RECIPE_GOAL} resep daerah.`,
      test: (f) => f.cooked >= RECIPE_GOAL
    },
    {
      id: 'warga',
      group: 'Kampung',
      icon: '🏡',
      name: 'Sahabat Warga',
      desc: 'Menuntaskan 8 quest warga.',
      test: (f) => f.questsDone >= 8
    },
    {
      id: 'regu',
      group: 'Sosial & event',
      icon: '🤝',
      name: 'Rekan Regu',
      desc: 'Bergabung dalam regu proyek 2–4 orang.',
      test: (f) => f.team >= 2
    },
    {
      id: 'pjbl',
      group: 'Sosial & event',
      icon: '📘',
      name: 'Analis PjBL',
      desc: 'Skor analisis PjBL minimal 350.',
      test: (f) => f.pjbl >= 350
    },
    {
      id: 'bos',
      group: 'Sosial & event',
      icon: '⚔',
      name: 'Pemburu Hoaks',
      desc: 'Ikut mengalahkan Bos Mitos Gizi.',
      test: (f) => f.bossWins >= 1
    },
    {
      id: 'pamungkas',
      group: 'Sosial & event',
      icon: '💥',
      name: 'Pukulan Pamungkas',
      desc: 'Memberi pukulan terakhir kepada Bos Mitos Gizi.',
      test: (f) => f.bossFinals >= 1
    },
    {
      id: 'penangkal',
      group: 'Sosial & event',
      icon: '🛡',
      name: 'Penangkal Mitos',
      desc: '25 jawaban benar di event Bos Mitos Gizi.',
      test: (f) => f.bossHits >= 25
    },
    {
      id: 'sahabat',
      group: 'Sosial & event',
      icon: '🫂',
      name: 'Sahabat Nusantara',
      desc: 'Berteman dengan 3 penjelajah.',
      test: (f) => f.friends >= 3
    },
    {
      id: 'dermawan',
      group: 'Sosial & event',
      icon: '🎁',
      name: 'Dermawan',
      desc: 'Memberi 5 hadiah bahan atau hidangan kepada teman.',
      test: (f) => f.giftsGiven >= 5
    },
    {
      id: 'penantang',
      group: 'Sosial & event',
      icon: '🧠',
      name: 'Penantang Cerdas',
      desc: 'Menyelesaikan satu duel Adu Fakta.',
      test: (f) => f.duels >= 1
    },
    {
      id: 'juaraduel',
      group: 'Sosial & event',
      icon: '🏅',
      name: 'Juara Adu Fakta',
      desc: 'Memenangi 5 duel Adu Fakta.',
      test: (f) => f.duelWins >= 5
    }
  ];

  const LEGACY_STREAK = new Set(['sort', 'siaran']); // kunci activity yang dulu memakai `best` untuk streak
  const starsForWrong = (wrong) => (wrong === 0 ? 3 : wrong <= 2 ? 2 : 1); // sama dengan starsFor di causal.js
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);

  /** Fakta dari progres (state game.js / progres server) dan data tambahan di luar progres. */
  function factsFrom(progress, extra = {}) {
    const posts = progress && typeof progress.posts === 'object' && progress.posts ? progress.posts : {};
    const f = {
      sealed: 0, sealedIds: [], answered: 0, correct: 0, stars: {}, starTotal: 0, presented: false,
      shards: Math.min(SHARD_GOAL, num(extra.shards)), islands: Math.min(
        ISLAND_GOAL,
        num(extra.islands)
      ), owned: num(extra.owned),
      pjbl: num(extra.pjbl), team: num(extra.team),
      bossHits: num(extra.bossHits), bossWins: num(extra.bossWins), bossFinals: num(extra.bossFinals), bossJoined: num(extra.bossJoined),
      clampedStars: 0, // bintang lama yang dipangkas (lihat LEGACY_STREAK); dipakai untuk pesan sekali di layar Prestasi
      questsDone: num(extra.questsDone), questXp: num(extra.questXp), cooked: Math.min(
        RECIPE_GOAL,
        num(extra.cooked)
      ), gathered: num(extra.gathered),
      friends: num(extra.friends), giftsGiven: num(extra.giftsGiven), duels: num(extra.duels), duelWins: num(extra.duelWins)
    };
    for (let id = 1; id <= 6; id += 1) {
      const p = posts[id];
      if (!p || typeof p !== 'object') continue;
      if (p.sealed) { f.sealed += 1; f.sealedIds.push(id); }
      (Array.isArray(p.challenges) ? p.challenges : []).forEach((c) => {
        if (!c || typeof c !== 'object' || !c.complete) return;
        f.answered += 1;
        if (c.correct !== false) f.correct += 1; // sama dengan isRight di game.js; server selalu mengisi c.correct
      });
      if (id === 6 && p.activity && p.activity.presented) f.presented = true;
    }
    STARS.forEach(([pos, key, id]) => {
      const a = posts[pos] && posts[pos].activity;
      const s = a && a[key];
      let n = 0;
      if (s && typeof s === 'object') {
        // Gerbang Pilah & Menara Siaran dulu menyimpan streak terbaik di `best`, jadi `best` di sana bukan bintang.
        // Data lama: abaikan `best`; bintang Menara Siaran juga dijepit oleh jumlah salah lensa pada putaran itu.
        if (LEGACY_STREAK.has(key)) {
          n = num(s.stars);
          if (key === 'siaran' && Number.isFinite(Number(s.wrong))) n = Math.min(n, starsForWrong(num(s.wrong)));
          // Selisih dengan cara hitung lama (maks. stars/best) = bintang yang dulu terhitung berlebih.
          f.clampedStars += Math.max(0, Math.min(3, Math.max(num(s.stars), num(s.best))) - Math.min(3, n));
        } else n = Math.max(num(s.stars), num(s.best));
      }
      f.stars[id] = Math.min(3, n);
      f.starTotal += f.stars[id];
    });
    return f;
  }

  /** XP total yang dibutuhkan untuk mencapai level n (level 1 = 0 XP). */
  const threshold = (n) => 20 * (n - 1) * (n + 2);
  function levelOf(xp) {
    let n = 1;
    while (n < MAX_LEVEL && threshold(n + 1) <= xp) n += 1;
    return n;
  }
  const titleOf = (level) => TITLES.filter(([lv]) => level >= lv).pop()[1];

  function xpParts(f) {
    return [
      ['answered', 'Tantangan Papan Laporan dijawab', f.answered * XP.answered],
      ['correct', 'Jawaban tepat', f.correct * XP.correct],
      ['seal', 'Segel pos', f.sealed * XP.seal + (f.sealed >= 6 ? XP.allSeals : 0)],
      ['stars', 'Bintang mini-game', f.starTotal * XP.star],
      ['presented', 'Presentasi menu', f.presented ? XP.presented : 0],
      ['shards', 'Kepingan arsip', f.shards * XP.shard],
      ['islands', 'Pulau jelajah ditemukan', f.islands * XP.island],
      ['owned', 'Busana Butik', f.owned * XP.owned],
      ['pjbl', 'Poin analisis PjBL', f.pjbl * XP.pjbl],
      ['team', 'Regu proyek', f.team >= 2 ? XP.team : 0],
      ['boss', 'Event Bos Mitos Gizi', f.bossHits * XP.bossHit + f.bossWins * XP.bossWin + f.bossFinals * XP.bossFinal],
      ['quests', 'Quest warga', f.questXp],
      ['cooked', 'Resep Dapur Lapangan dikuasai', f.cooked * XP.cooked],
      ['gathered', 'Bahan lokal dipetik', Math.min(GATHER_XP_CAP, f.gathered) * XP.gathered],
      [
        'social',
        'Hadiah & duel Adu Fakta',
        Math.min(SOCIAL_CAP.gifts, f.giftsGiven) * XP.gift + Math.min(SOCIAL_CAP.duels, f.duels) * XP.duel + Math.min(
          SOCIAL_CAP.duelWins,
          f.duelWins
        ) * XP.duelWin
      ]
    ].map(([id, label, xp]) => ({ id, label, xp }));
  }

  /** Ringkasan RPG: { xp, level, title, base, next, into, need, pct, badges: [id], parts, facts }. */
  function compute(f) {
    const parts = xpParts(f);
    const xp = parts.reduce((n, p) => n + p.xp, 0);
    const level = levelOf(xp);
    const base = threshold(level);
    const next = level >= MAX_LEVEL ? base : threshold(level + 1);
    const into = xp - base;
    const need = next - base;
    return {
      xp, level, title: titleOf(level), base, next, into, need, pct: need ? Math.min(
        100,
        Math.round((into / need) * 100)
      ) : 100,
      badges: BADGES.filter((b) => b.test(f)).map((b) => b.id),
      parts: parts.filter((p) => p.xp > 0),
      facts: {
        clampedXp: num(f.clampedStars) * XP.star,
        sealed: f.sealed,
        correct: f.correct,
        starTotal: f.starTotal,
        shards: f.shards,
        islands: f.islands,
        bossHits: f.bossHits,
        bossWins: f.bossWins,
        questsDone: f.questsDone,
        cooked: f.cooked,
        gathered: f.gathered,
        friends: f.friends,
        giftsGiven: f.giftsGiven,
        duels: f.duels,
        duelWins: f.duelWins
      }
    };
  }

  // ---------- Tunggangan & perjalanan cepat (Sesi 2, ide #1) ----------
  // Hanya kenyamanan bergerak: tidak memberi XP, tidak memengaruhi skor 420, rapor, atau saldo Butik.
  // Jangan mengganti id tunggangan/titik: id disimpan (pilihan tunggangan, log perjalanan).
  const MOUNTS = [
    {
      id: 'kerbau',
      icon: '🐃',
      name: 'Kerbau Sawah',
      speed: 1.2,
      level: 3,
      quests: 0,
      desc: 'Tenang dan kuat, sahabat petani di pematang sawah.'
    },
    {
      id: 'kuda',
      icon: '🐎',
      name: 'Kuda Sandel',
      speed: 1.35,
      level: 7,
      quests: 0,
      desc: 'Kuda tangkas dari padang sabana Sumba.'
    },
    {
      id: 'rusa',
      icon: '🦌',
      name: 'Rusa Timor',
      speed: 1.45,
      level: 10,
      quests: 8,
      desc: 'Lincah melompat; terbuka untuk Sahabat Warga (8 quest warga tuntas).'
    }
  ];
  const mountById = (id) => MOUNTS.find((m) => m.id === id) || null;
  /** Tunggangan yang sudah terbuka untuk ringkasan RPG v (hasil compute). */
  const mountsFor = (v) => MOUNTS.filter(
    (m) => v && v.level >= m.level && ((v.facts && v.facts.questsDone) || 0) >= m.quests
  ).map((m) => m.id);

  // Titik perjalanan cepat: desa pusat tiap pos (1–6), Alun-alun (0), dan pulau jelajah (7–12).
  const TRAVEL_GAP_MS = 30 * 1000; // jeda antarperjalanan cepat (tidak bisa dipakai untuk melompat terus-menerus)
  const TRAVEL_POINTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  /**
   * Titik yang sudah boleh dituju. Alun-alun selalu terbuka; pos terbuka bila sudah dikunjungi (progres pos dimulai
   * atau tercatat di extra.visited); pulau jelajah terbuka bila sudah ditemukan (extra.islands = daftar id pulau).
   */
  function travelPoints(progress, extra = {}) {
    const posts = progress && typeof progress.posts === 'object' && progress.posts ? progress.posts : {};
    const ids = (v) => (Array.isArray(v) ? v.filter(Number.isInteger) : []);
    const visited = new Set([...ids(extra.visited), ...ids(extra.islands)]);
    return TRAVEL_POINTS.filter(
      (id) => id === 0
          || visited.has(id)
          || (id <= 6 && posts[id] && typeof posts[id] === 'object' && posts[id].started)
    );
  }
  /** Aturan bersama klien & server. ctx = { from, to, now, lastAt, open: [id titik terbuka], paused, frozen, allowed: [pulau dibuka guru] }. */
  function travelCheck(ctx = {}) {
    const to = Number(ctx.to);
    if (!TRAVEL_POINTS.includes(to)) return { ok: false, message: 'Titik tujuan tidak dikenal.' };
    if (ctx.paused) return { ok: false, message: 'Permainan sedang dijeda guru.' };
    if (ctx.frozen) return { ok: false, message: 'Guru sedang mengunci gerakan.' };
    if (Array.isArray(ctx.allowed) && !ctx.allowed.includes(to)) return {
      ok: false,
      message: 'Pulau itu belum dibuka guru.'
    };
    if (!(ctx.open || []).includes(to)) return {
      ok: false,
      message: 'Kunjungi desanya dulu dengan berjalan; setelah itu titiknya terbuka.'
    };
    if (Number(ctx.from) === to) return { ok: false, message: 'Kamu sudah berada di sini.' };
    const left = TRAVEL_GAP_MS - ((Number(ctx.now) || 0) - (Number(ctx.lastAt) || 0));
    if (left > 0) return {
      ok: false,
      message: `Tunggu ${Math.ceil(left / 1000)} detik sebelum perjalanan cepat berikutnya.`
    };
    return { ok: true };
  }

  const badge = (id) => BADGES.find((b) => b.id === id) || null;
  return {
    MOUNTS,
    mountById,
    mountsFor,
    TRAVEL_POINTS,
    TRAVEL_GAP_MS,
    travelPoints,
    travelCheck,
    XP,
    TITLES,
    BADGES,
    STARS,
    SHARD_GOAL,
    ISLAND_GOAL,
    MAX_LEVEL,
    RECIPE_GOAL,
    threshold,
    levelOf,
    titleOf,
    factsFrom,
    compute,
    badge
  };
})();
