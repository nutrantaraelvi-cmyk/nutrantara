/*
 * Landmark raksasa tiap pos (sejak 2.0), mengikuti ilustrasi peta Kepulauan NUTRANTARA:
 *   Pos 1 Kantin Nusantara: gedung kantin sekolah bertingkat dengan taman atap dan portal lengkung bersulur.
 *   Pos 2 Pasar & Lab Pencernaan: balai pasar beratap joglo, kubah lab kaca, dan menara jam yang bisa didaki.
 *   Pos 3 Gerbang Usus Halus: pohon beringin raksasa dengan gerbang emas, tangga melingkar ke dek tajuk, air terjun.
 *   Pos 4 Kota Terapung: menara sains bercincin cahaya, bola molekul raksasa, tangga melingkar ke dek pandang.
 *   Pos 5 Studio Iklan: ruang riset raksasa (meja, kaca pembesar, papan pin), atap bisa dinaiki, patung kaca pembesar.
 *   Pos 6 Dapur Juara: pendopo dapur joglo di atas batur, tungku berasap, dan portal daun emas di atas undakan.
 * Tinggi 20–50 m, jadi terlihat dari jauh sebagai penunjuk arah. Tiap kompleks punya pelataran berpaving kawung
 * dengan pergola di atas Terminal Arsip, gapura candi bentar di depan, dan semua objek misi pos (quest.js memakai
 * CORE) berada di dalam kompleks.
 *
 * Bangunan padat dicatat sebagai "solid" (kotak, boleh diputar, atau bulat): penjelajah tidak bisa menembusnya,
 * bisa naik undakan setinggi ≤ 1,05 m (tangga), dan bisa berdiri di atasnya (atap, dek). Lihat world3d.js.
 * Koordinat lokal relatif pusat wilayah pos; z negatif = utara (belakang kompleks), z positif = selatan (gerbang).
 */
import * as THREE from './vendor/three/three.module.min.js';
import { toon, createLabel, PALETTE } from './characters.js';
import {
  createCandiBentar,
  createPenjor,
  createOndelOndel,
  createGunungan,
  createCorn,
  createTempe,
  createPapaya,
  kawungTexture
} from './culture.js';

/** Tata letak kompleks (meter, relatif pusat wilayah). Dipakai juga oleh region.js dan quest.js. */
export const COMPOUND = { cz: -12, r: 66, heroZ: -22, gateZ: 36, hubZ: 95 };
/** Skala tata letak objek misi di pelataran (quest.js: posisi lokal [-1..1] × CORE). */
export const CORE = { sx: 46, sz: 32 };

const GOLD = '#f5b72b';

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

/**
 * Bangun landmark pos id ke dalam grup g (grup berada di pusat wilayah, tidak diputar).
 * ctx: { f (bingkai wilayah), gfx, solids, animated, waterfall() → tekstur air terjun yang dianimasikan }
 * Mengembalikan { top: tinggi bangunan (m), update(dt, t) }.
 */
export function buildPostLandmark(g, id, ctx) {
  const { f, solids } = ctx;
  const low = ctx.gfx === 'low';
  const rand = seeded(4400 + id * 977);
  const updates = [];

  // ---------- Perkakas ----------
  const put = (mesh, x, y, z) => {
    mesh.position.set(x, y, z);
    mesh.castShadow = !low;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const solid = (s) => { solids.push({ ...s, x: f.x + s.x, z: f.z + s.z }); };
  const box = (w, h, d, x, y, z, c, { hard = false, rot = 0, o } = {}) => {
    const m = put(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(c, o)), x, y, z);
    m.rotation.y = rot;
    if (hard) solid({ x, z, hw: w / 2, hd: d / 2, y0: y - h / 2, top: y + h / 2, rot });
    return m;
  };
  const cyl = (rt, rb, h, x, y, z, c, { hard = false, seg = 16, o } = {}) => {
    const m = put(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), toon(c, o)), x, y, z);
    if (hard) solid({
      x,
      z,
      hw: Math.max(rt, rb) * 0.92,
      hd: Math.max(rt, rb) * 0.92,
      y0: y - h / 2,
      top: y + h / 2,
      round: true
    });
    return m;
  };
  const sph = (r, x, y, z, c, o) => put(new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), toon(c, o)), x, y, z);
  const glow = (c, k = 0.6) => ({ emissive: c, emissiveIntensity: k });
  // Tangga lurus: n anak tangga dari (x, z) ke arah (dx, dz), tiap anak tangga naik rise dan maju run.
  const stairs = (x, z, dx, dz, width, n, rise, run, y0, c) => {
    const rot = Math.atan2(dx, dz);
    for (let k = 0; k < n; k += 1) {
      const top = y0 + (k + 1) * rise;
      const cx = x + dx * (k + 0.5) * run; const cz = z + dz * (k + 0.5) * run;
      const h = Math.min(top, 1.2 + rise);
      box(width, h, run, cx, top - h / 2, cz, k % 2 ? c : shade(c, 0.92), { rot });
      solid({ x: cx, z: cz, hw: width / 2, hd: run / 2, y0: top - h, top, rot });
    }
    return y0 + n * rise;
  };
  // Tangga melingkar mengitari (cx, cz) berjari-jari R.
  const spiral = (cx, cz, R, n, rise, a0, da, width, c, y0 = 0) => {
    const depth = R * Math.abs(da) * 1.18;
    for (let k = 0; k < n; k += 1) {
      const a = a0 + k * da; const top = y0 + (k + 1) * rise;
      const x = cx + Math.cos(a) * R; const z = cz + Math.sin(a) * R;
      const rot = -a;
      box(width, 0.4, depth, x, top - 0.2, z, k % 2 ? c : shade(c, 0.9), { rot });
      solid({ x, z, hw: width / 2, hd: depth / 2, y0: top - 0.6, top, rot });
      if (!low && k % 4 === 0) cyl(
        0.12,
        0.12,
        0.9,
        x + Math.cos(a) * (width / 2 - 0.1),
        top + 0.45,
        z + Math.sin(a) * (width / 2 - 0.1),
        '#8a5a35',
        { seg: 6 }
      );
    }
    return y0 + n * rise;
  };
  // Dek cincin di ketinggian y (dek pandang mengitari batang/menara).
  const deck = (cx, cz, rIn, rOut, y, c, segs = 16) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 40), toon(c, { side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    put(ring, cx, y, cz);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(rOut, 0.12, 6, 48), toon('#8a5a35'));
    rim.rotation.x = -Math.PI / 2;
    put(rim, cx, y + 0.9, cz);
    for (let k = 0; k < segs; k += 1) {
      const a = (k / segs) * Math.PI * 2; const r = (rIn + rOut) / 2;
      const w = rOut - rIn; const d = ((Math.PI * 2 * rOut) / segs) * 1.08;
      solid({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, hw: w / 2, hd: d / 2, y0: y - 0.5, top: y, rot: -a });
      if (k % 2 === 0) cyl(
        0.08,
        0.08,
        0.9,
        cx + Math.cos(a) * rOut,
        y + 0.45,
        cz + Math.sin(a) * rOut,
        '#8a5a35',
        { seg: 5 }
      );
    }
  };
  const label = (text, x, y, z, scale = 0.05, color = '#7a3f1c') => {
    const l = createLabel(text, { color, bg: 'rgba(255,244,220,.95)', size: 30, scale });
    l.position.set(x, y, z);
    g.add(l);
    return l;
  };
  const portalDisc = (r, x, y, z, color) => {
    const d = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide
    }));
    d.position.set(x, y, z);
    d.userData.pulse = true;
    g.add(d);
    return d;
  };

  // ---------- Pelataran bersama ----------
  const pave = new THREE.Mesh(new THREE.PlaneGeometry(100, 62), new THREE.MeshToonMaterial({
    map: kawungTexture('#f6e3b8', '#c08a4a', 18)
  }));
  pave.rotation.x = -Math.PI / 2;
  put(pave, 0, 0.016, 5);
  pave.castShadow = false;
  // Pergola di atas Terminal Arsip: tiang kayu dan kisi atap tembus cahaya.
  for (let i = -3; i <= 3; i += 1) [-7.5, 5.5].forEach((z) => cyl(0.32, 0.36, 5.6, i * 9, 2.8, z, '#8a5a35', {
    hard: true,
    seg: 8
  }));
  for (let i = 0; i < (low ? 7 : 14); i += 1) box(
    56,
    0.18,
    0.5,
    0,
    5.75,
    -7.5 + i * (13 / ((low ? 7 : 14) - 1)),
    i % 2 ? '#a8713e' : '#c08a4a'
  );
  [-7.5, 5.5].forEach((z) => box(57, 0.4, 0.5, 0, 5.55, z, '#7a4a24'));
  if (!low) for (let i = 0; i < 22; i += 1) sph(
    0.5 + rand() * 0.4,
    -27 + rand() * 54,
    6.05,
    -7.5 + rand() * 13,
    rand() < 0.5 ? '#4fae5e' : '#68c26a'
  );
  // Gapura candi bentar di depan, penjor, dan papan nama.
  const gate = createCandiBentar(2.4);
  gate.position.set(0, 0, COMPOUND.gateZ);
  g.add(gate);
  [-9, 9].forEach((x) => {
    const p = createPenjor(1.6);
    if (x > 0) p.scale.x *= -1;
    p.position.set(x, 0, COMPOUND.gateZ + 2);
    g.add(p);
  });
  // Pagar tanaman rendah di sisi pelataran (hiasan, tidak menghalangi).
  if (!low) for (let i = 0; i < 18; i += 1) {
    const z = -20 + i * 3.2;
    [-49, 49].forEach((x) => sph(1 + rand() * 0.4, x, 0.6, z, rand() < 0.5 ? '#4fae5e' : '#5fbf62'));
  }

  const H = HEROES[id];
  const top = H ? H({
    g,
    box,
    cyl,
    sph,
    put,
    solid,
    stairs,
    spiral,
    deck,
    label,
    portalDisc,
    glow,
    low,
    rand,
    updates,
    ctx
  }) : 10;
  return {
    top,
    update(dt, t) { updates.forEach((u) => u(dt, t)); }
  };
}

function shade(c, k) { return `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`; }

// ---------- Bangunan utama tiap pos ----------
const HEROES = {
  // Pos 1 · Kantin Nusantara
  1({ g, box, cyl, sph, put, stairs, label, portalDisc, glow, low, rand }) {
    const z0 = -42;
    box(46, 12, 16, 0, 6, z0, '#f6ead2', { hard: true });
    box(46.4, 1.1, 16.4, 0, 4.7, z0, '#f08a3c');
    box(46.6, 0.5, 16.6, 0, 12.1, z0, '#4f6d6b');
    // Jendela: kaca toko di lantai dasar dan deretan jendela di lantai atas.
    const pane = toonPane();
    if (low) {
      put(new THREE.Mesh(new THREE.BoxGeometry(42, 2.6, 0.1), pane), 0, 2.4, z0 + 8.06);
      put(new THREE.Mesh(new THREE.BoxGeometry(42, 2.4, 0.1), pane), 0, 8, z0 + 8.06);
    } else {
      for (let i = 0; i < 9; i += 1) {
        put(new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.8, 0.1), pane), -20 + i * 5, 2.3, z0 + 8.06);
        put(new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 0.1), pane), -20 + i * 5, 8, z0 + 8.06);
        box(0.5, 12, 0.3, -22.5 + i * 5, 6, z0 + 8.1, '#e8d9b8');
      }
    }
    // Teras beratap di depan (bisa dilewati di bawahnya) dan meja saji.
    box(46, 0.4, 6, 0, 4.45, z0 + 11, '#c0573a', { hard: true });
    for (let i = 0; i < 6; i += 1) cyl(0.35, 0.35, 4.3, -21 + i * 8.4, 2.15, z0 + 13.6, '#f6ead2', {
      hard: true,
      seg: 10
    });
    box(22, 1.1, 1.4, 0, 0.55, z0 + 9.5, '#a0683e', { hard: true });
    [
      '#ffd17c',
      '#ff9f91',
      '#9bdc5a',
      '#f5a623',
      '#ffffff',
      '#e2553f'
    ].forEach((c, i) => box(2.4, 0.25, 1, -8 + i * 3.2, 1.25, z0 + 9.5, c));
    const tempe = createTempe(2.2); tempe.position.set(-9, 1.15, z0 + 9.5); g.add(tempe);
    const papaya = createPapaya(2.2); papaya.position.set(9, 1.12, z0 + 9.5); g.add(papaya);
    // Taman atap dan tangga ke atap di sisi timur.
    box(42, 0.3, 13, 0, 12.45, z0, '#7cc95a', { hard: true });
    [[-14, -3], [-5, 2], [6, -2], [15, 3]].forEach(([x, z], k) => {
      cyl(0.35, 0.45, 3, x, 14.1, z0 + z, '#8a5f37', { seg: 7 });
      sph(2 + (k % 2) * 0.6, x, 16.4, z0 + z, k % 2 ? '#4fae5e' : '#68c26a');
    });
    for (let i = 0; i < (low ? 0 : 14); i += 1) sph(0.4, -18 + rand() * 36, 12.8, z0 - 5 + rand() * 10, [
      '#f472b6',
      '#ffd17c',
      '#ffffff',
      '#f59e5b'
    ][i % 4]);
    const topY = stairs(25.5, z0 + 18, 0, -1, 3, 25, 0.5, 1, 0, '#d9b07a');
    box(4, 0.4, 3, 25, topY - 0.2, z0 - 8.5, '#d9b07a', { hard: true });
    box(4, topY - 0.4, 0.4, 25, (topY - 0.4) / 2, z0 - 9.8, '#c79a63');
    // Papan nama di atap.
    box(20, 3, 0.6, 0, 15, z0 + 7, '#2f7f8c');
    label('KANTIN NUSANTARA', 0, 15, z0 + 7.5, 0.06, '#ffffff').renderOrder = 3;
    // Portal lengkung bersulur di sisi barat.
    const px = -33; const pz = z0 + 4;
    const arch = put(
      new THREE.Mesh(new THREE.TorusGeometry(7, 0.75, 12, 40, Math.PI), toon(GOLD, glow('#c98a1a', 0.45))),
      px,
      0.4,
      pz
    );
    arch.castShadow = true;
    portalDisc(6.2, px, 0.4, pz, '#ffe08a').scale.y = 1;
    for (let i = 0; i < (low ? 8 : 18); i += 1) {
      const a = (i / ((low ? 8 : 18) - 1)) * Math.PI;
      sph(
        0.6 + (i % 3) * 0.2,
        px + Math.cos(a) * 7.2,
        0.4 + Math.sin(a) * 7.2,
        pz + 0.5,
        i % 2 ? '#4caf6e' : '#3f9a5a'
      );
    }
    [-7, 7].forEach((dx) => box(2.2, 1.4, 2.2, px + dx, 0.7, pz, '#c79a63', { hard: true }));
    // Meja makan panjang di pelataran.
    [[-13, 19], [13, 19], [-13, 25], [13, 25]].forEach(([x, z]) => {
      box(8, 0.2, 1.8, x, 0.85, z, '#c08a4a', { hard: true }); [
        -3.5,
        3.5
      ].forEach((dx) => box(0.25, 0.8, 1.4, x + dx, 0.4, z, '#8a5a35'));
      [-1.4, 1.4].forEach((dz) => box(8, 0.15, 0.5, x, 0.5, z + dz, '#a0683e', { hard: true }));
      const corn = createCorn(1); corn.position.set(x - 2, 1.05, z); corn.rotation.z = 1.3; g.add(corn);
    });
    return 17;
  },

  // Pos 2 · Pasar & Lab Pencernaan
  2({ g, box, cyl, sph, put, spiral, deck, label, glow, low, rand }) {
    const z0 = -42;
    // Balai pasar terbuka beratap joglo bertingkat.
    box(42, 0.4, 24, 0, 0.2, z0, '#c79a63', { hard: true }); // lantai balai: dipijak, bukan ditembus
    for (let i = 0; i < 6; i += 1) for (let j = 0; j < 3; j += 1) cyl(0.45, 0.5, 7, -17.5 + i * 7, 3.5, z0 - 9 + j * 9, '#8a5a35', {
      hard: true,
      seg: 8
    });
    const roof1 = put(new THREE.Mesh(new THREE.ConeGeometry(29, 5, 4, 1, true), toon('#b5532f', {
      side: THREE.DoubleSide
    })), 0, 9.4, z0);
    roof1.rotation.y = Math.PI / 4; roof1.scale.set(1, 1, 0.62);
    const roof2 = put(new THREE.Mesh(new THREE.ConeGeometry(13, 6, 4), toon('#9e4630')), 0, 14.4, z0);
    roof2.rotation.y = Math.PI / 4; roof2.scale.set(1, 1, 0.62);
    box(40, 0.3, 22, 0, 7.05, z0, '#8a5a35');
    label('PASAR NUSANTARA', 0, 9, z0 + 12.4, 0.055);
    // Lapak buah berwarna di dalam balai.
    const fruits = ['#ff7043', '#ffd54f', '#8bc34a', '#ab47bc', '#ff8a65', '#e2553f'];
    for (let r = 0; r < 2; r += 1) for (let c = 0; c < 4; c += 1) {
      const x = -13.5 + c * 9; const z = z0 - 4.5 + r * 9;
      box(6, 1, 2, x, 0.9, z, '#a0683e', { hard: true });
      box(6.6, 0.12, 3, x, 3, z + 0.4, ['#e4604b', '#ffd17c', '#68dce7', '#9bdc5a'][(r + c) % 4]).rotation.x = -0.18;
      [-2.8, 2.8].forEach((dx) => cyl(0.08, 0.08, 2.6, x + dx, 1.7, z + 1.4, '#7a4a2a', { seg: 5 }));
      for (let k = 0; k < (low ? 4 : 10); k += 1) sph(
        0.32,
        x - 2.4 + (k % 5) * 1.2,
        1.6 + Math.floor(k / 5) * 0.35,
        z - 0.4 + Math.floor(k / 5) * 0.5,
        fruits[(k + r + c) % fruits.length]
      );
    }
    // Kubah lab kaca di timur (bisa dimasuki), dengan model usus berputar.
    const lx = 27; const lz = z0 + 2;
    cyl(9, 9.4, 1, lx, 0.5, lz, '#d4e3df', { hard: true, seg: 32 });
    const dome = put(new THREE.Mesh(new THREE.SphereGeometry(
      8.2,
      28,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2
    ), new THREE.MeshToonMaterial({
      color: PALETTE.cyan,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide
    })), lx, 1, lz);
    dome.castShadow = false;
    const ribs = new THREE.Mesh(new THREE.SphereGeometry(
      8.25,
      12,
      5,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2
    ), new THREE.MeshBasicMaterial({
      color: '#e8fbff',
      wireframe: true,
      transparent: true,
      opacity: 0.45
    }));
    put(ribs, lx, 1, lz).castShadow = false;
    const knot = put(
      new THREE.Mesh(new THREE.TorusKnotGeometry(1.8, 0.5, 90, 10, 2, 3), toon(PALETTE.coral, glow('#ff6f61', 0.2))),
      lx,
      5,
      lz
    );
    knot.userData.spin = 0.5;
    [[-4, 2], [4, 2], [0, -4]].forEach(([dx, dz]) => box(2.6, 1, 1.2, lx + dx, 1.5, lz + dz, '#ffffff', { hard: true }));
    label('LAB PENCERNAAN', lx, 10.6, lz, 0.045, '#1d6b74');
    // Menara jam pasar di barat dengan tangga melingkar ke puncak.
    const tx = -28; const tz = z0;
    box(6, 20, 6, tx, 10, tz, '#f2e2c4', { hard: true });
    [0, 1, 2, 3].forEach((k) => {
      const a = (k * Math.PI) / 2;
      const c = put(
        new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), toon('#fffaf0', glow('#ffe9a8', 0.3))),
        tx + Math.sin(a) * 3.05,
        17,
        tz + Math.cos(a) * 3.05
      );
      c.rotation.y = a;
    });
    box(7.4, 0.5, 7.4, tx, 20.25, tz, '#b5532f', { hard: true });
    const cap = put(new THREE.Mesh(new THREE.ConeGeometry(4.4, 4, 4), toon('#9e4630')), tx, 24.5, tz);
    cap.rotation.y = Math.PI / 4;
    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ].forEach(([sx, sz]) => cyl(0.18, 0.18, 2.2, tx + sx * 3.3, 21.6, tz + sz * 3.3, '#8a5a35', { seg: 6 }));
    // tangga mengitari menara (lingkaran R 6,2 di sekeliling badan 6 × 6 m)
    spiral(tx, tz, 6.4, 40, 0.5, Math.PI / 2, 0.3, 2.2, '#c79a63');
    deck(tx, tz, 2.6, 7.8, 20.5, '#c79a63', 14);
    // Umbul-umbul warna-warni
    if (!low) for (let i = 0; i < 8; i += 1) {
      const x = -44 + i * 12.5;
      cyl(0.08, 0.08, 8, x, 4, 30, '#ffffff', { seg: 5 });
      box(0.9, 3.2, 0.05, x + 0.5, 6.4, 30, ['#e2553f', '#f5b72b', '#1fc3d3', '#2fa36b'][i % 4]);
    }
    return 26;
  },

  // Pos 3 · Gerbang Usus Halus (pohon beringin raksasa)
  3({ g, box, cyl, sph, put, spiral, deck, label, portalDisc, glow, low, rand, updates, ctx }) {
    const tx = 0; const tz = -44;
    cyl(4.2, 7, 34, tx, 17, tz, '#7a5134', { hard: true, seg: 14 });
    // Akar banir yang melebar
    for (let k = 0; k < 7; k += 1) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      if (Math.abs(Math.sin(a) - 1) < 0.25) continue; // sisi depan tetap terbuka untuk gerbang
      const root = put(
        new THREE.Mesh(new THREE.ConeGeometry(2.2, 11, 6), toon('#6d4a30')),
        tx + Math.cos(a) * 7.5,
        2.2,
        tz + Math.sin(a) * 7.5
      );
      root.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
    }
    // Tajuk
    const crowns = [
      [0, 42, 0, 13],
      [-11, 39, 4, 9.5],
      [11, 39.5, -2, 10],
      [3, 48, -5, 9],
      [-6, 46, -7, 8],
      [7, 38.5, 9, 8],
      [-9, 38.5, -10, 8]
    ];
    crowns.forEach(([
      x,
      y,
      z,
      r
    ], k) => put(
      new THREE.Mesh(new THREE.IcosahedronGeometry(r, low ? 0 : 1), toon(k % 2 ? '#3f9a5a' : '#57b06c')),
      tx + x,
      y,
      tz + z
    ));
    // Akar gantung
    if (!low) for (let k = 0; k < 26; k += 1) {
      const a = rand() * Math.PI * 2;
      const r = 9 + rand() * 9;
      const len = 6 + rand() * 10;
      cyl(0.12, 0.08, len, tx + Math.cos(a) * r, 27 - len / 2, tz + Math.sin(a) * r, '#6d4a30', { seg: 4 });
    }
    // Gerbang emas di depan batang
    const ring = put(
      new THREE.Mesh(new THREE.TorusGeometry(5, 0.6, 12, 44), toon(GOLD, glow('#e09a2a', 0.6))),
      tx,
      5.6,
      tz + 7.2
    );
    ring.castShadow = true;
    portalDisc(4.5, tx, 5.6, tz + 7.25, '#ffb347');
    [[-6, 0], [6, 0]].forEach(([dx]) => box(1.6, 1.2, 1.6, tx + dx, 0.6, tz + 7.6, '#d9b07a', { hard: true }));
    box(12, 0.5, 4, tx, 0.25, tz + 9.5, '#c9b08a', { hard: true });
    box(9, 0.5, 3, tx, 0.75, tz + 8.6, '#d9c29a', { hard: true });
    // Untai cahaya berbentuk spiral ganda yang naik mengitari batang (lambang penyerapan).
    const beads = new THREE.Group(); beads.position.set(tx, 0, tz); g.add(beads);
    const n = low ? 24 : 56;
    const bead = new THREE.SphereGeometry(0.45, 8, 6);
    const ma = toon('#9be36b', glow('#6fd04a', 0.7)); const mb = toon('#ffd17c', glow('#f5a623', 0.7));
    for (let k = 0; k < n; k += 1) { const s = new THREE.Mesh(bead, k % 2 ? ma : mb); s.userData.k = k; beads.add(s); }
    beads.userData.dinamis = true; // digerakkan updates: jangan digabung (lihat mergeBucket di world3d.js)
    updates.push((dt, t) => beads.children.forEach((s) => {
      const k = s.userData.k;
      const y = (k >> 1) * (28 / (n / 2));
      const a = y * 0.42 + t * 0.6 + (k % 2) * Math.PI;
      s.position.set(Math.cos(a) * 8, y + 1, Math.sin(a) * 8);
    }));
    // Tangga melingkar ke dek tajuk (tinggi 26 m)
    const deckY = spiral(tx, tz, 9.4, 52, 0.5, Math.PI / 2 + 0.6, 0.24, 2.6, '#b88250');
    deck(tx, tz, 5.3, 12, deckY, '#c79a63', 16);
    label('GERBANG USUS HALUS', tx, 12, tz + 8, 0.06);
    // Tebing batu dengan air terjun dan kolam di timur
    box(12, 18, 10, 26, 9, tz + 2, '#8f8a80', { hard: true });
    box(12.4, 1.2, 10.4, 26, 18.4, tz + 2, '#5fae5e', { hard: true });
    const tex = ctx.waterfall();
    const fall = put(new THREE.Mesh(new THREE.PlaneGeometry(4, 18), new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.88
    })), 24, 9.2, tz + 7.1);
    fall.castShadow = false;
    const pool = put(
      new THREE.Mesh(new THREE.CircleGeometry(5, 28), toon('#5fd3e8', glow('#22a8c8', 0.2))),
      24,
      0.03,
      tz + 11
    );
    pool.rotation.x = -Math.PI / 2; pool.scale.y = 0.6; pool.castShadow = false;
    return 57;
  },

  // Pos 4 · Kota Terapung (menara sains & bola molekul)
  4({ g, box, cyl, sph, put, spiral, deck, label, glow, low, rand, updates }) {
    const tx = 10; const tz = -44;
    let y = 0;
    [[6, 6.4, 12], [5, 5.4, 12], [4.2, 4.6, 12], [3.4, 3.8, 10]].forEach(([rt, rb, h], k) => {
      cyl(rt, rb, h, tx, y + h / 2, tz, k % 2 ? '#e2ecea' : '#f4f7f6', { hard: true, seg: 24 });
      cyl(rb + 0.08, rb + 0.08, 0.6, tx, y + 0.4, tz, PALETTE.cyan, { seg: 24, o: glow(PALETTE.cyan, 0.8) });
      if (!low) for (let w = 0; w < 8; w += 1) {
        const a = (w / 8) * Math.PI * 2;
        const p = put(
          new THREE.Mesh(new THREE.BoxGeometry(1.2, h * 0.5, 0.1), toonPane()),
          tx + Math.cos(a) * (rt + (rb - rt) * 0.5 + 0.02),
          y + h * 0.55,
          tz + Math.sin(a) * (rt + (rb - rt) * 0.5 + 0.02)
        );
        p.rotation.y = -a + Math.PI / 2;
      }
      y += h;
    });
    cyl(4.4, 4.4, 0.6, tx, y + 0.3, tz, '#f08a3c', { hard: true, seg: 24 });
    cyl(0.25, 0.25, 6, tx, y + 3.5, tz, '#c9d3cf', { seg: 6 });
    const beaconLight = sph(0.6, tx, y + 6.8, tz, GOLD, glow(GOLD, 1.2)); beaconLight.userData.blink = true;
    const dish = put(new THREE.Mesh(new THREE.SphereGeometry(
      2,
      16,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI / 3
    ), toon('#ffffff', {
      side: THREE.DoubleSide
    })), tx + 2.2, y + 1.6, tz);
    dish.rotation.z = 0.9;
    // Tangga melingkar ke dek pandang setinggi 20 m (mengitari dua bagian bawah menara)
    const deckY = spiral(tx, tz, 8.6, 40, 0.5, Math.PI * 0.75, 0.27, 2.4, '#c9d3cf');
    deck(tx, tz, 5.3, 10.6, deckY, '#e2ecea', 18);
    // Pita emas melengkung (seluncuran) di sekeliling menara, seperti di peta.
    if (!low) {
      const pts = []; for (let k = 0; k <= 60; k += 1) {
        const a = k * 0.21;
        pts.push(
          new THREE.Vector3(tx + Math.cos(a) * (7.5 - k * 0.04), 40 - k * 0.55, tz + Math.sin(a) * (7.5 - k * 0.04))
        );
      }
      put(
        new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.35, 6),
          toon(GOLD, glow('#e09a2a', 0.35))
        ),
        0,
        0,
        0
      );
    }
    // Bola molekul raksasa di atas tiang
    const gx = -20; const gz = tz + 6;
    cyl(3, 4, 3, gx, 1.5, gz, '#c9d3cf', { hard: true, seg: 20 });
    cyl(4.2, 4.2, 0.4, gx, 3.1, gz, PALETTE.cyan, { seg: 20, o: glow(PALETTE.cyan, 0.7) });
    const globe = new THREE.Group(); globe.position.set(gx, 10.5, gz); g.add(globe);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(7, 28, 18), new THREE.MeshToonMaterial({
      color: '#c9f3ff',
      transparent: true,
      opacity: 0.2,
      depthWrite: false
    }));
    globe.add(glass);
    const atoms = [
      [0, 0, 0, 1.6],
      [3.2, 1.8, 0, 1.1],
      [-2.9, 1.6, 1, 1.1],
      [0.6, -3.1, 1.8, 1.1],
      [0, 1.4, -3.1, 1],
      [-1.6, -1.8, -2.4, 0.9]
    ];
    const core = new THREE.Group(); globe.add(core);
    atoms.forEach(([x, yy, z, r]) => {
      const a = new THREE.Mesh(
        new THREE.SphereGeometry(r, 16, 12),
        toon(r > 1.2 ? '#f08a3c' : GOLD, glow('#e09a2a', 0.25))
      ); a.position.set(x, yy, z); core.add(a);
      if (x || yy || z) {
        const len = Math.hypot(x, yy, z);
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, len, 6), toon('#ffffff'));
        stick.position.set(x / 2, yy / 2, z / 2);
        stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, yy, z).normalize());
        core.add(stick);
      }
    });
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(8.4, 0.18, 6, 60),
      toon(PALETTE.cyan, glow(PALETTE.cyan, 0.8))
    );
    orbitRing.rotation.x = 1.2; globe.add(orbitRing);
    core.userData.dinamis = true; orbitRing.userData.dinamis = true;
    updates.push((dt) => {
      core.rotation.y += dt * 0.4;
      core.rotation.x += dt * 0.15;
      orbitRing.rotation.z += dt * 0.5;
    });
    // Kapsul kota kecil di sisi timur
    [[30, tz + 10, 4], [33, tz - 4, 3.2]].forEach(([x, z, r]) => {
      cyl(r, r, 2.5, x, 1.25, z, '#f4f7f6', { hard: true, seg: 20 });
      put(
        new THREE.Mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon('#e2ecea')),
        x,
        2.5,
        z
      );
      cyl(r + 0.05, r + 0.05, 0.4, x, 2.3, z, PALETTE.cyan, { seg: 20, o: glow(PALETTE.cyan, 0.6) });
    });
    label('KOTA TERAPUNG', tx, 14, tz + 8, 0.06, '#1d6b74');
    return 50;
  },

  // Pos 5 · Studio Iklan (ruang riset raksasa)
  5({ g, box, cyl, sph, put, stairs, label, glow, low, rand, updates }) {
    const z0 = -42;
    box(36, 0.3, 20, 0, 0.15, z0, '#d9c3a0', { hard: true });
    box(36, 10, 1, 0, 5, z0 - 10, '#f2e8d6', { hard: true });
    [-18, 18].forEach((x) => box(1, 10, 20, x, 5, z0, '#f2e8d6', { hard: true }));
    box(37.4, 0.6, 21.4, 0, 10.3, z0, '#5a6d6b', { hard: true });
    [-17.5, 17.5].forEach((x) => box(1.2, 10, 1.2, x, 5, z0 + 10, '#c79a63', { hard: true }));
    // Meja kerja raksasa, kertas, lampu meja
    box(14, 1, 5, 0, 0.8, z0 - 2, '#a0683e', { hard: true });
    for (let i = 0; i < (low ? 5 : 12); i += 1) {
      const p = box(1.6, 0.04, 2.1, -5.5 + i * 0.95, 1.33 + i * 0.005, z0 - 2 + (rand() - 0.5) * 2.4, '#ffffff');
      p.rotation.y = rand() - 0.5;
    }
    cyl(0.12, 0.12, 3, 5.5, 2.8, z0 - 3.4, '#5a6d6b', { seg: 6 });
    const shadeL = put(new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.2, 14, 1, true), toon('#2f7f8c', {
      side: THREE.DoubleSide
    })), 5.5, 4.2, z0 - 3.4);
    shadeL.castShadow = false;
    sph(0.35, 5.5, 3.8, z0 - 3.4, '#fff3b0', glow('#ffd54f', 1.2));
    // Kaca pembesar di atas meja (melayang naik-turun)
    const lens = new THREE.Group();
    lens.add(new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.18, 8, 28), toon(GOLD)));
    lens.add(new THREE.Mesh(new THREE.CircleGeometry(1.5, 28), new THREE.MeshBasicMaterial({
      color: '#dff',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide
    })));
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 2.4, 8),
      toon('#7a4a2a')
    ); handle.position.y = -2.7; lens.add(handle);
    lens.rotation.z = 0.6; lens.position.set(-3, 4.2, z0 - 1.5); g.add(lens);
    lens.userData.dinamis = true;
    updates.push((dt, t) => { lens.position.y = 4.2 + Math.sin(t * 1.5) * 0.3; });
    // Papan pin raksasa di dinding belakang, catatan warna-warni, benang merah
    box(30, 7, 0.4, 0, 5.4, z0 - 9.3, '#c8a27a');
    const notes = [];
    for (let i = 0; i < (low ? 8 : 18); i += 1) {
      const x = -13 + (i % 9) * 3.2 + (rand() - 0.5);
      const y = 3 + Math.floor(i / 9) * 3.2 + rand() * 0.8;
      box(1.8, 1.6, 0.08, x, y, z0 - 9.05, ['#ffd17c', '#ff9f91', '#68dce7', '#78f4bd', '#ffffff'][i % 5]);
      notes.push([x, y]);
    }
    if (!low) for (let i = 1; i < notes.length; i += 2) {
      const [ax, ay] = notes[i - 1];
      const [bx, by] = notes[i];
      const len = Math.hypot(bx - ax, by - ay);
      const s = put(
        new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 4), toon('#e2553f')),
        (ax + bx) / 2,
        (ay + by) / 2,
        z0 - 8.95
      );
      s.rotation.z = Math.atan2(bx - ax, by - ay) * -1;
    }
    const onair = label('● ON AIR', 0, 11.6, z0 + 10.6, 0.05, '#e2553f');
    onair.userData.dinamis = true;
    updates.push((dt, t) => { onair.visible = Math.sin(t * 3) > -0.4; });
    // Tangga ke atap di sisi timur, antena di atap
    const topY = stairs(20.6, z0 + 14, 0, -1, 3, 21, 0.505, 1, 0, '#d9b07a');
    box(3.4, 0.4, 3, 20.4, topY - 0.2, z0 - 8.5, '#d9b07a', { hard: true });
    cyl(0.2, 0.25, 9, -12, 15.1, z0 - 5, '#c9d3cf', { seg: 6 });
    const dish = put(new THREE.Mesh(new THREE.SphereGeometry(
      2.4,
      16,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI / 3
    ), toon('#ffffff', {
      side: THREE.DoubleSide
    })), -6, 12.4, z0 - 4);
    dish.rotation.x = -0.8;
    label('STUDIO IKLAN', 0, 13.5, z0 - 2, 0.07);
    // Patung kaca pembesar raksasa di barat, kelir wayang di timur
    const big = new THREE.Group(); big.position.set(-30, 0, z0 + 6); g.add(big);
    const bigRing = new THREE.Mesh(
      new THREE.TorusGeometry(5, 0.6, 10, 40),
      toon(GOLD, glow('#e09a2a', 0.3))
    ); bigRing.position.y = 15; big.add(bigRing);
    const bigGlass = new THREE.Mesh(new THREE.CircleGeometry(4.6, 40), new THREE.MeshBasicMaterial({
      color: '#dff7ff',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide
    })); bigGlass.position.y = 15; big.add(bigGlass);
    const bigHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.9, 10, 10),
      toon('#7a4a2a')
    ); bigHandle.position.y = 5; big.add(bigHandle);
    big.traverse((o) => { if (o.isMesh) o.castShadow = !low; });
    big.rotation.z = 0.12;
    cyl(1.6, 1.8, 1, -30, 0.5, z0 + 6, '#8a5a35', { hard: true, seg: 12 });
    const gun = createGunungan(2.2); gun.position.set(30, 0, z0 + 8); gun.rotation.y = -0.4; g.add(gun);
    return 22;
  },

  // Pos 6 · Dapur Juara (pendopo dapur joglo & portal daun emas)
  6({ g, box, cyl, sph, put, label, portalDisc, glow, low, rand, updates }) {
    const z0 = -42;
    box(34, 1, 22, 0, 0.5, z0, '#b8a07a', { hard: true });
    for (let i = 0; i < 4; i += 1) for (let j = 0; j < 4; j += 1) cyl(0.5, 0.55, 7, -15 + i * 10, 4.5, z0 - 9 + j * 6, '#7a4a2a', {
      hard: true,
      seg: 8
    });
    box(33, 0.4, 21, 0, 8.2, z0, '#8a5a35');
    const r1 = put(new THREE.Mesh(new THREE.ConeGeometry(26, 5, 4, 1, true), toon('#8b3b2c', {
      side: THREE.DoubleSide
    })), 0, 10.9, z0);
    r1.rotation.y = Math.PI / 4; r1.scale.set(1, 1, 0.7);
    const r2 = put(new THREE.Mesh(new THREE.ConeGeometry(12, 7, 4), toon('#73301f')), 0, 16.4, z0);
    r2.rotation.y = Math.PI / 4; r2.scale.set(1, 1, 0.7);
    label('DAPUR JUARA', 0, 9.6, z0 + 11.6, 0.06);
    // Tungku berasap di belakang, wajan, panci bergantung
    const smoke = [];
    [-9, 0, 9].forEach((x) => {
      box(4, 1.4, 2.4, x, 1.7, z0 - 7.5, '#a9a39a', { hard: true });
      put(
        new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon('#3a3a3a')),
        x,
        2.75,
        z0 - 7.5
      );
      for (let k = 0; k < (low ? 2 : 4); k += 1) {
        const p = sph(0.6, x, 3, z0 - 7.5, '#f3f6f5');
        p.castShadow = false;
        p.material = p.material.clone();
        p.material.transparent = true;
        p.userData.dinamis = true;
        smoke.push({ p, x, o: k / 4 });
      }
    });
    updates.push((dt, t) => smoke.forEach((s) => {
      const k = (t * 0.3 + s.o) % 1;
      s.p.position.set(s.x + k * 0.8, 3.2 + k * 6, z0 - 7.5);
      s.p.scale.setScalar(0.7 + k * 1.8);
      s.p.material.opacity = 0.9 - k * 0.8;
    }));
    if (!low) for (let i = 0; i < 10; i += 1) {
      const x = -12 + i * 2.7;
      cyl(0.03, 0.03, 1.4, x, 7.3, z0 + 3, '#3a3a3a', { seg: 4 });
      cyl(0.6, 0.5, 0.25, x, 6.5, z0 + 3, i % 2 ? '#3a3a3a' : '#b06a3a', { seg: 12 });
    }
    box(12, 0.25, 2.2, 0, 1.95, z0 + 1, '#c08a4a', { hard: true });
    [-5.5, 5.5].forEach((x) => box(0.3, 0.9, 1.8, x, 1.45, z0 + 1, '#8a5a35', { hard: true }));
    ['#ffd17c', '#9bdc5a', '#e9d8a6', '#ff9f43', '#f5f0e6'].forEach((c, i) => sph(0.4, -4 + i * 2, 2.35, z0 + 1, c));
    // Portal daun emas di atas undakan batu (timur)
    const px = 28; const pz = z0 + 6;
    [[11, 0.6], [8, 1.2], [5, 1.8]].forEach(([s, top]) => box(s, top, s, px, top / 2, pz, '#c9b08a', { hard: true }));
    const portal = new THREE.Group(); portal.position.set(px, 7.6, pz); g.add(portal);
    portal.add(new THREE.Mesh(new THREE.TorusGeometry(5, 0.55, 12, 40), toon(GOLD, glow('#e09a2a', 0.5))));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4.5, 40), new THREE.MeshBasicMaterial({
      color: '#ffe08a',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide
    }));
    disc.userData.pulse = true; portal.add(disc);
    for (let i = 0; i < 11; i += 1) {
      const lf = new THREE.Mesh(
        new THREE.ConeGeometry(0.9, 4.2, 4),
        toon(i % 2 ? '#f5a623' : '#ffd17c', glow('#f08a3c', 0.25))
      );
      const a = Math.PI * 0.08 + (i / 10) * Math.PI * 0.84;
      lf.position.set(Math.cos(a) * 6.6, Math.sin(a) * 6.6, 0);
      lf.rotation.z = a - Math.PI / 2;
      portal.add(lf);
    }
    portal.traverse((o) => { if (o.isMesh) o.castShadow = !low; });
    // Kebun bumbu di barat dan ondel-ondel di dekat gerbang
    for (let i = 0; i < 3; i += 1) {
      const x = -30; const z = z0 - 2 + i * 6;
      box(9, 0.8, 3.6, x, 0.4, z, '#8a5a35', { hard: true }); // bedeng: dinaiki, bukan ditembus
      for (let k = 0; k < (low ? 3 : 8); k += 1) sph(
        0.45,
        x - 3.6 + k * 1.02,
        1.1,
        z + (k % 2 ? 0.6 : -0.6),
        k % 3 === 0 ? '#e2553f' : '#4fae5e'
      );
    }
    [[-6, 0], [6, 1.5]].forEach(([x, s]) => {
      const o = createOndelOndel(s ? '#f4efe6' : '#d9442b', 1.4);
      o.position.set(x, 0, COMPOUND.gateZ - 4);
      o.userData.sway = s;
      g.add(o);
    });
    return 20;
  }
};

let paneMat = null;
function toonPane() {
  if (!paneMat) paneMat = toon('#2f7f8c', { emissive: '#3ad0e0', emissiveIntensity: 0.3 });
  return paneMat;
}
