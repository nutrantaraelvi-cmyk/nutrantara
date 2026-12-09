/*
 * Data dunia NUTRANTARA (dipakai bersama oleh peramban dan server).
 * Kepulauan melayang di atas awan. Sejak 2.0 tata letaknya mengikuti ilustrasi peta (assets/peta-nusantara.webp):
 * Pulau Alun-alun Nusantara adalah pulau pusat yang luas (±1500 × 1000 m) dengan sabana, sungai, dan laguna;
 * keenam wilayah pos (±1000 × 650 m, di cerita game "100 × 65 km") mengelilinginya seperti di peta: Pos 1 kiri atas,
 * Pos 2 kiri, Pos 3 atas, Pos 4 kanan atas, Pos 5 kanan, Pos 6 kanan bawah. Pulau jelajah 7–12 kini menjadi kawasan
 * di pulau pusat (id tetap sama, jadi kepingan, warga Kampung, dan misi "kunjungi" yang tersimpan tetap berlaku).
 * Jalur cahaya (routes) menghubungkan Pos 1 → 6 berurutan seperti garis putus-putus di peta.
 * Koordinat dalam satuan peta logis 37800 × 23400 (1 satuan = 0,1 m di dunia 3D).
 */
(function (root) {
  // Ukuran wilayah pos (setengah sumbu elips): 5000 × 3250 satuan = 1000 × 650 m.
  const PRX = 5000;
  const PRY = 3250;
  // Pulau pusat (Alun-alun): 7500 × 5000 satuan = 1500 × 1000 m.
  const C = { x: 18800, y: 13000 };
  // kind: 'plaza' (pulau pusat & titik kumpul), 'post' (Pos 1–6 berisi misi),
  // 'wild' (kawasan jelajah bebas di pulau pusat, selalu terbuka; zone: true).
  const islands = [
    { id: 0, kind: 'plaza', name: 'Alun-alun Nusantara', cx: C.x, cy: C.y, rx: 7500, ry: 5000 },
    { id: 1, kind: 'post', name: 'Kantin Nusantara', cx: 8900, cy: 7000, rx: PRX, ry: PRY },
    { id: 2, kind: 'post', name: 'Pasar & Lab Pencernaan', cx: 5700, cy: 13900, rx: PRX, ry: PRY },
    { id: 3, kind: 'post', name: 'Gerbang Usus Halus', cx: 20900, cy: 4000, rx: PRX, ry: PRY },
    { id: 4, kind: 'post', name: 'Kota Terapung', cx: 31400, cy: 5200, rx: PRX, ry: PRY },
    { id: 5, kind: 'post', name: 'Studio Iklan', cx: 32100, cy: 12500, rx: PRX, ry: PRY },
    { id: 6, kind: 'post', name: 'Dapur Juara', cx: 28400, cy: 19300, rx: PRX, ry: PRY },
    {
      id: 7,
      kind: 'wild',
      zone: true,
      name: 'Bukit Sawah Terasering',
      cx: C.x + 4800,
      cy: C.y - 1200,
      rx: 224,
      ry: 148,
      desc: 'Sawah bertingkat yang bisa didaki sampai gubuk di puncak. Padi adalah sumber karbohidrat utama di banyak daerah Indonesia.'
    },
    {
      id: 8,
      kind: 'wild',
      zone: true,
      name: 'Hutan Bambu',
      cx: C.x - 5200,
      cy: C.y + 800,
      rx: 190,
      ry: 140,
      desc: 'Hutan bambu yang rimbun dengan angklung raksasa dan tunggul kayu untuk dilompati.'
    },
    {
      id: 9,
      kind: 'wild',
      zone: true,
      name: 'Danau Kawah',
      cx: C.x + 2600,
      cy: C.y - 3000,
      rx: 200,
      ry: 148,
      desc: 'Laguna biru di kawah tua, dengan dermaga kayu, teratai, dan batu loncatan menuju candi kecil.'
    },
    {
      id: 10,
      kind: 'wild',
      zone: true,
      name: 'Pantai Kelapa',
      cx: C.x - 1200,
      cy: C.y + 4100,
      rx: 192,
      ry: 122,
      desc: 'Pantai berpasir di tepi selatan pulau pusat, dengan nyiur melambai, mercusuar, dan perahu pinisi yang bersandar.'
    },
    {
      id: 11,
      kind: 'wild',
      zone: true,
      name: 'Bukit Layang-layang',
      cx: C.x - 4200,
      cy: C.y - 2600,
      rx: 190,
      ry: 128,
      desc: 'Bukit berangin tempat layang-layang menari dan kincir angin berputar.'
    },
    {
      id: 12,
      kind: 'wild',
      zone: true,
      name: 'Kebun Rempah',
      cx: C.x + 4400,
      cy: C.y + 2400,
      rx: 180,
      ry: 134,
      desc: 'Kebun rempah Nusantara: kunyit, cabai, kayu manis, dan cengkeh dijemur di atas para-para.'
    }
  ];

  // Jembatan cahaya antarpulau (kawasan jelajah sudah menyatu dengan pulau pusat, jadi tidak perlu jembatan).
  // Jembatan terbuka bila kedua ujungnya terbuka.
  const links = [[0, 1], [0, 2], [0, 3], [0, 5], [0, 6], [1, 2], [3, 4], [4, 5], [5, 6]];
  const byId = (id) => islands.find((i) => i.id === id);
  const isBig = (isl) => isl.rx > 1000;
  // Pulau kecil: titik pada elips searah tujuan, ditarik masuk sedikit agar jembatan menyatu dengan pulau.
  function edgeToward(isl, tx, ty) {
    const dx = tx - isl.cx; const dy = ty - isl.cy;
    const len = Math.hypot(dx, dy);
    const ux = dx / len; const uy = dy / len;
    const t = 1 / Math.sqrt((ux * ux) / (isl.rx * isl.rx) + (uy * uy) / (isl.ry * isl.ry));
    return [isl.cx + ux * t * 0.82, isl.cy + uy * t * 0.82];
  }
  // Wilayah pos: titik tepi yang paling dekat ke tujuan (agar jembatan tidak melintasi separuh wilayah), masuk 4 m.
  function edgeNearest(isl, tx, ty) {
    let best = null; let bestD = Infinity;
    for (let k = 0; k < 720; k += 1) {
      const a = (k / 720) * Math.PI * 2;
      const x = isl.cx + Math.cos(a) * isl.rx; const y = isl.cy + Math.sin(a) * isl.ry;
      const d = Math.hypot(x - tx, y - ty);
      if (d < bestD) { bestD = d; best = a; }
    }
    return [isl.cx + Math.cos(best) * (isl.rx - 40), isl.cy + Math.sin(best) * (isl.ry - 40)];
  }
  // Dua wilayah besar: pasangan titik tepi yang paling berdekatan (jembatan sependek mungkin), masuk 4 m.
  function closestPair(A, B) {
    // Cari kasar (setiap 4°), lalu perhalus di sekitar pasangan terbaik (setiap 0,1°).
    let best = [0, 0]; let bestD = Infinity;
    const search = (a0, b0, span, n) => {
      const [ca, cb] = best;
      for (let i = 0; i <= n; i += 1) {
        const a = a0 === null ? (i / n) * Math.PI * 2 : ca + ((i / n) - 0.5) * span;
        const ax = A.cx + Math.cos(a) * A.rx; const ay = A.cy + Math.sin(a) * A.ry;
        for (let j = 0; j <= n; j += 1) {
          const b = b0 === null ? (j / n) * Math.PI * 2 : cb + ((j / n) - 0.5) * span;
          const d = Math.hypot(B.cx + Math.cos(b) * B.rx - ax, B.cy + Math.sin(b) * B.ry - ay);
          if (d < bestD) { bestD = d; best = [a, b]; }
        }
      }
    };
    search(null, null, 0, 90);
    search(0, 0, (Math.PI * 2) / 45, 80);
    const inset = (isl, t) => [isl.cx + Math.cos(t) * (isl.rx - 40), isl.cy + Math.sin(t) * (isl.ry - 40)];
    return [inset(A, best[0]), inset(B, best[1])];
  }
  function bridgeEnds(A, B) {
    if (isBig(A) && isBig(B)) return closestPair(A, B);
    if (isBig(A)) { const a = edgeNearest(A, B.cx, B.cy); return [a, edgeToward(B, a[0], a[1])]; }
    if (isBig(B)) { const b = edgeNearest(B, A.cx, A.cy); return [edgeToward(A, b[0], b[1]), b]; }
    return [edgeToward(A, B.cx, B.cy), edgeToward(B, A.cx, A.cy)];
  }
  const bridges = links.map(([a, b]) => {
    const [pa, pb] = bridgeEnds(byId(a), byId(b));
    return { from: a, to: b, a: pa, b: pb, w: 30 };
  });

  // Titik pendaratan/portal tiap pos = 45 m di selatan pusat wilayah, tepat di depan gerbang kompleks landmark
  // raksasa (landmark di utara pusat, pelataran misi di sekitar pusat, desa Kampung di selatan titik pendaratan).
  const stations = islands.filter((i) => i.kind === 'post').map((i) => ({
    id: i.id,
    x: i.cx,
    y: i.cy + 450,
    name: i.name
  }));
  const plaza = islands[0];
  // Titik kumpul jalur cahaya di pulau pusat: 30 m di selatan Alun-alun (di luar alun-alun yang ramai).
  const HUB = { x: plaza.cx, y: plaza.cy + 300 };

  const W = {
    version: 2, // tata letak dunia; server mengembalikan posisi pemain ke Alun-alun bila versinya berganti
    width: 37800,
    height: 23400,
    islands,
    bridges,
    stations,
    island: plaza, // kompatibilitas: pulau utama
    hub: HUB,
    spawn: { x: plaza.cx - 50, y: plaza.cy + 25 },
    nara: { x: plaza.cx, y: plaza.cy - 38 },
    interactRadius: 46,
    speed: 170,
    trees: [],
    routes: [],
    isPost: (id) => Boolean(byId(id) && byId(id).kind === 'post'),
    isWild: (id) => Boolean(byId(id) && byId(id).kind === 'wild'),
    /** Pulau tempat sebuah kawasan berada (kawasan jelajah → 0), atau id itu sendiri. */
    parentOf: (id) => (byId(id) && byId(id).zone ? 0 : id)
  };

  // Pohon (deterministik, dipakai peta 2D): tersebar di pulau pusat dan wilayah pos, sedikit di tepi kawasan jelajah.
  let seed = 9091;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  islands.forEach((isl) => {
    if (isBig(isl)) {
      for (let k = 0; k < (isl.id === 0 ? 140 : 90); k += 1) {
        const a = rnd() * Math.PI * 2; const r = Math.sqrt(rnd()) * 0.92;
        const x = Math.round(isl.cx + Math.cos(a) * isl.rx * r); const y = Math.round(isl.cy + Math.sin(a) * isl.ry * r);
        const zone = islands.some((z) => z.zone && Math.hypot(x - z.cx, y - z.cy) < z.rx + 60);
        if (Math.hypot(x - isl.cx, y - isl.cy) > 500 && !zone) W.trees.push([x, y]);
      }
      return;
    }
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * Math.PI * 2 + isl.id * 0.7;
      W.trees.push([
        Math.round(isl.cx + Math.cos(a) * isl.rx * 0.72),
        Math.round(isl.cy + Math.sin(a) * isl.ry * 0.72)
      ]);
    }
  });

  // ---------- Jalur cahaya Pos 1 → 6 (seperti garis putus-putus di peta) ----------
  // Rute k (0–5): dari titik pendaratan pos k (rute 0: titik kumpul Alun-alun) ke titik pendaratan pos k+1,
  // lewat jembatan langsung bila ada, atau lewat pulau pusat. Di dalam wilayah pos, rute ke ujung jembatan di sisi
  // utara memutar lewat samping kompleks landmark agar tidak menembus bangunannya.
  const bridgeOf = (a, b) => bridges.find((br) => (br.from === a && br.to === b) || (br.from === b && br.to === a));
  const endOn = (br, id) => (br.from === id ? br.a : br.b);
  function legIn(id, end) {
    const isl = byId(id);
    const st = stations.find((s) => s.id === id);
    const pts = [[st.x, st.y]];
    if (end[1] < isl.cy + 200) {
      const side = end[0] >= isl.cx ? 1 : -1;
      pts.push([isl.cx + side * 520, st.y], [isl.cx + side * 520, Math.max(isl.cy - 700, end[1])]);
    }
    pts.push(end);
    return pts;
  }
  const hops = (a, b) => (bridgeOf(a, b) ? [[a, b]] : [[a, 0], [0, b]]);
  for (let k = 0; k <= 5; k += 1) {
    const from = k === 0 ? 0 : k; const to = k + 1;
    let pts = k === 0 ? [[HUB.x, HUB.y]] : [];
    hops(from, to).forEach(([a, b], n) => {
      const br = bridgeOf(a, b);
      if (a === 0) {
        if (n > 0) pts.push([HUB.x, HUB.y]);
        pts.push(endOn(br, 0));
      } else pts = pts.concat(legIn(a, endOn(br, a)));
      if (b === 0) { pts.push(endOn(br, 0), [HUB.x, HUB.y]); } else pts = pts.concat(legIn(b, endOn(br, b)).reverse());
    });
    // buang titik kembar berurutan
    W.routes.push({
      k,
      from,
      to,
      pts: pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]).map(([x, y]) => [
        Math.round(x),
        Math.round(y)
      ])
    });
  }
  /** Jalan dari titik pendaratan pos ke ujung jembatannya (memutari kompleks landmark bila perlu). */
  W.legIn = legIn;


  function inEllipse(isl, x, y, m) {
    const ax = isl.rx - m; const ay = isl.ry - m;
    return ((x - isl.cx) ** 2) / (ax * ax) + ((y - isl.cy) ** 2) / (ay * ay) <= 1;
  }
  function nearestOnEllipse(isl, x, y, m) {
    const ax = isl.rx - m; const ay = isl.ry - m;
    const dx = x - isl.cx; const dy = y - isl.cy;
    const k = (dx * dx) / (ax * ax) + (dy * dy) / (ay * ay);
    if (k <= 1) return { x, y };
    const s = 1 / Math.sqrt(k);
    return { x: isl.cx + dx * s, y: isl.cy + dy * s };
  }
  function nearestOnBridge(br, x, y) {
    const [ax, ay] = br.a; const [bx, by] = br.b;
    const vx = bx - ax; const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    const px = ax + vx * t; const py = ay + vy * t;
    const d = Math.hypot(x - px, y - py);
    const half = br.w / 2 - 3;
    if (d <= half) return { x, y, inside: true };
    return { x: px + ((x - px) / d) * half, y: py + ((y - py) / d) * half, inside: false };
  }

  /** Pulau mana (id) yang memuat titik ini, atau -1 bila di jembatan/laut. Kawasan jelajah didahulukan dari pulau pusat. */
  const lookup = [...islands.filter((i) => i.zone), ...islands.filter((i) => !i.zone)];
  W.islandAt = function (x, y) {
    const hit = lookup.find((i) => inEllipse(i, x, y, 0));
    return hit ? hit.id : -1;
  };

  /**
   * Kunci posisi ke daratan yang boleh dipijak.
   * allowed: Set id pulau yang terbuka untuk pemain (bawaan: semua). Jembatan terbuka bila kedua ujungnya terbuka.
   */
  W.clamp = function (x, y, allowed) {
    const ok = (id) => !allowed || allowed.has(id);
    const margin = 10;
    for (const isl of islands) if (ok(isl.id) && inEllipse(isl, x, y, margin)) return { x, y };
    let best = null;
    let bestD = Infinity;
    for (const br of bridges) {
      if (!ok(br.from) || !ok(br.to)) continue;
      const p = nearestOnBridge(br, x, y);
      if (p.inside) return { x, y };
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    for (const isl of islands) {
      if (!ok(isl.id)) continue;
      const p = nearestOnEllipse(isl, x, y, margin);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best ? { x: best.x, y: best.y } : { x: W.spawn.x, y: W.spawn.y };
  };

  /** Pulau yang terbuka: alun-alun & pulau jelajah selalu; pos k bila sudah disegel, atau (urutan terpenuhi dan dibuka guru). */
  W.allowedIslands = function (sealedIds, openPosts) {
    const sealed = new Set(sealedIds);
    const open = new Set(openPosts || [1, 2, 3, 4, 5, 6]);
    const set = new Set(islands.filter((i) => i.kind !== 'post').map((i) => i.id));
    for (let k = 1; k <= 6; k += 1) {
      if (sealed.has(k) || ((k === 1 || sealed.has(k - 1)) && open.has(k))) set.add(k);
    }
    return set;
  };

  root.NUTRANTARA_WORLD = W;
})(typeof window !== 'undefined' ? window : globalThis);
