/*
 * Isi pulau dunia terbuka (sejak 0.9; tata letak 2.0 mengikuti ilustrasi peta).
 * Wilayah pos (±1000 × 650 m): kompleks landmark raksasa di tengah (dibangun landmarks.js), titik pendaratan di depan
 * gerbangnya, desa Kampung di selatan, jalur cahaya ke ujung jembatan, jalan setapak, kampung budaya, bukit terasering
 * yang bisa didaki, kolam, menara batu karst, dan vegetasi tropis. Pulau pusat (Alun-alun, ±1500 × 1000 m): sabana
 * dengan kawasan jelajah, sungai, kolam, karst, dan rumpun nyiur seperti di peta.
 * Semua deterministik (benih per pulau), jadi tiap siswa melihat dunia yang sama. Area penting dikunci rata di medan
 * (terrain.js), dan tanaman berdiri di permukaan medan halus, tidak tumbuh di air atau di lereng terlalu curam.
 * Musim tropis per pulau (weather.js SEASONS) mengatur warna daun/bunga/rumput, pohon berbunga, buah, serakan, jerami.
 */
import * as THREE from './vendor/three/three.module.min.js';
import { toon, createLabel } from './characters.js';
import { seasonOf } from './weather.js';
import { COMPOUND } from './landmarks.js';
import {
  createRumahGadang,
  createMeru,
  createStupa,
  createGunungan,
  createOndelOndel,
  createGong,
  createPenjor,
  createKite,
  kawungTexture
} from './culture.js';

const CAMPS = [
  { name: 'Kampung Gadang', make: () => createRumahGadang(1.5) },
  { name: 'Pura Meru', make: () => createMeru(7, 1.6) },
  { name: 'Candi Stupa', make: () => {
    const g = new THREE.Group();
    [[0, 0, 1.6], [-3.2, 1.5, 0.9], [3.2, 1.5, 0.9]].forEach(([x, z, s]) => {
      const st = createStupa(s);
      st.position.set(x, 0, z);
      g.add(st);
    });
    return g;
  } },
  { name: 'Panggung Wayang', make: () => createGunungan(1.8) },
  { name: 'Kampung Betawi', make: () => {
    const g = new THREE.Group();
    const a = createOndelOndel('#d9442b', 1.1);
    a.position.x = -1.3;
    const b = createOndelOndel('#f4efe6', 1.1);
    b.position.x = 1.3;
    g.add(a, b);
    return g;
  } },
  { name: 'Balai Gamelan', make: () => createGong(1.3) }
];
const KITE_COLORS = [
  ['#e2553f', '#f5b72b'],
  ['#1fc3d3', '#ffffff'],
  ['#2fa36b', '#f5b72b'],
  ['#f472b6', '#ffffff'],
  ['#2b4c7e', '#f5b72b'],
  ['#f08a3c', '#2fa36b']
];

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
const distSeg = (px, pz, a, b) => {
  const vx = b.x - a.x; const vz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (pz - a.z) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - (a.x + vx * t), pz - (a.z + vz * t));
};

// Tanaman per bioma (pengali jumlah dasar). Semua tropis: nyiur, pisang, bambu, pohon rindang, bakau di laguna.
const FLORA = {
  sabana: {
    bamboo: 0.3,
    banana: 0.6,
    logs: 0.4,
    mush: 0.3,
    trees: 0.7,
    palms: 1.6,
    mangroves: 0,
    bushes: 1.2,
    rocks: 0.6,
    flowers: 1.6,
    grass: 1.3,
    karst: 16
  },
  hutan: {
    bamboo: 0.6,
    banana: 0.8,
    logs: 1,
    mush: 1,
    trees: 1.4,
    palms: 0.4,
    mangroves: 0,
    bushes: 1,
    rocks: 0.4,
    flowers: 1,
    grass: 1,
    karst: 4
  },
  lembah: {
    bamboo: 1,
    banana: 0.6,
    logs: 0.6,
    mush: 0.6,
    trees: 0.8,
    palms: 0.5,
    mangroves: 0,
    bushes: 1,
    rocks: 0.6,
    flowers: 1.6,
    grass: 1.2,
    karst: 8
  },
  tebing: {
    bamboo: 0.4,
    banana: 0.4,
    logs: 1,
    mush: 0.6,
    trees: 1,
    palms: 0.4,
    mangroves: 0,
    bushes: 0.9,
    rocks: 1.6,
    flowers: 0.8,
    grass: 0.9,
    karst: 12
  },
  laguna: {
    bamboo: 0.4,
    banana: 0.5,
    logs: 0.8,
    mush: 1.2,
    trees: 0.4,
    palms: 0.6,
    mangroves: 1.4,
    bushes: 1.4,
    rocks: 0.3,
    flowers: 0.8,
    grass: 1.3,
    karst: 6
  },
  pesisir: {
    bamboo: 0,
    banana: 0.3,
    logs: 0.3,
    mush: 0,
    trees: 0.25,
    palms: 1.6,
    mangroves: 0.3,
    bushes: 0.8,
    rocks: 0.8,
    flowers: 0.6,
    grass: 1,
    karst: 6
  },
  kebun: {
    bamboo: 0.5,
    banana: 1.2,
    logs: 0.8,
    mush: 0.6,
    trees: 0.9,
    palms: 0.6,
    mangroves: 0,
    bushes: 1,
    rocks: 1.2,
    flowers: 1.2,
    grass: 0.9,
    karst: 5
  }
};

/** Bangun isi semua wilayah pos dan pulau pusat. */
export function buildRegions(ctx) {
  const { W } = ctx;
  W.islands.filter((i) => W.isPost(i.id)).forEach((isl) => buildRegion(ctx, isl.id));
  buildCentral(ctx);
}

// Ruas jalur cahaya (world-data routes) yang berada di dalam pulau ini, dalam koordinat dunia 3D.
function routeSegs(ctx, id) {
  const { W, toX, toZ } = ctx;
  const out = [];
  W.routes.forEach((r) => {
    for (let i = 1; i < r.pts.length; i += 1) {
      const [ax, ay] = r.pts[i - 1]; const [bx, by] = r.pts[i];
      const mid = W.islandAt((ax + bx) / 2, (ay + by) / 2);
      if (W.parentOf(mid) !== id) continue;
      out.push([{ x: toX(ax), z: toZ(ay) }, { x: toX(bx), z: toZ(by) }]);
    }
  });
  return out;
}

/** Bangun isi satu wilayah pos (dipanggil per langkah muat agar layar tidak membeku). */
export function buildRegion(ctx, id) {
  const { scene, W, frame, toX, toZ, items, platforms, shardSpots, gfx, terrain } = ctx;
  const f = frame(id);
  const rand = seeded(7000 + id * 7919);
  const root = new THREE.Group();
  root.name = `wilayah-pos-${id}`;
  scene.add(root);

  // Kompleks landmark di tengah, titik pendaratan di depan gerbangnya, desa Kampung lebih ke selatan.
  const compound = { x: f.x, z: f.z + COMPOUND.cz, r: COMPOUND.r };
  const st = W.stations.find((s) => s.id === id);
  const station = { x: toX(st.x), z: toZ(st.y) };
  const hub = { x: f.x, z: f.z + COMPOUND.hubZ };
  const quest = items.filter((it) => it.pos === id).map((it) => ({ x: it.x, z: it.z }));
  const ends = W.bridges.filter((b) => b.from === id || b.to === id).map((b) => (b.from === id ? b.a : b.b));
  const inside = (x, z, m = 6) => ((x - f.x) / (f.rx - m)) ** 2 + ((z - f.z) / (f.rz - m)) ** 2 <= 1;
  const randomPoint = (m = 20) => {
    for (;;) {
      const x = f.x + (rand() * 2 - 1) * f.rx;
      const z = f.z + (rand() * 2 - 1) * f.rz;
      if (inside(x, z, m)) return { x, z };
    }
  };

  // ---- Jalan: jalur cahaya (dari world-data), ujung jembatan lain, desa, dan titik menarik ----
  const segs = routeSegs(ctx, id);
  const onRoute = (e) => segs.some(([
    a,
    b
  ]) => Math.hypot(a.x - toX(e[0]), a.z - toZ(e[1])) < 1 || Math.hypot(b.x - toX(e[0]), b.z - toZ(e[1])) < 1);
  ends.filter((e) => !onRoute(e)).forEach((e) => {
    const pts = W.legIn(id, e).map(([x, y]) => ({ x: toX(x), z: toZ(y) }));
    for (let i = 1; i < pts.length; i += 1) segs.push([pts[i - 1], pts[i]]);
  });
  const endPts = ends.map((e) => ({ x: toX(e[0]), z: toZ(e[1]) }));

  // ---- Penempatan titik menarik: kampung, bukit, kolam (jauh dari kompleks, desa, dan jalan) ----
  const pois = [];
  const farFromAll = (p, d) => pois.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d + q.r)
    && endPts.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d)
    && Math.hypot(compound.x - p.x, compound.z - p.z) > d + compound.r + 20
    && Math.hypot(hub.x - p.x, hub.z - p.z) > d + 50
    && segs.every(([a, b]) => distSeg(p.x, p.z, a, b) > d * 0.6);
  const place = (r, minD) => {
    for (let k = 0; k < 600; k += 1) { const p = randomPoint(r + 10); if (farFromAll(p, minD + r)) return p; }
    for (let k = 0; k < 600; k += 1) {
      const p = randomPoint(r + 10);
      if (farFromAll(p, r)) return p;
    } // cadangan agar jumlah kepingan tetap
    return randomPoint(r + 10);
  };
  const camps = [];
  for (let i = 0; i < 3; i += 1) {
    const p = place(10, 30);
    camps.push({ ...p, r: 10, kind: (id + i * 2) % CAMPS.length });
    pois.push({ ...p, r: 12 });
  }
  // Desa pusat & kampung budaya (area rata bersambung jalan) dipakai Kampung untuk warga dan titik bahan.
  if (ctx.spots) ctx.spots[id] = { hub: { ...hub }, camps: camps.map((c) => ({ x: c.x, z: c.z })) };
  const hills = [];
  for (let i = 0; i < 3; i += 1) { const p = place(14, 30); hills.push({ ...p, r: 14 }); pois.push({ ...p, r: 18 }); }
  const ponds = [];
  for (let i = 0; i < 2; i += 1) {
    const p = place(16, 25);
    const r = 9 + rand() * 8;
    ponds.push({ ...p, r, k: 0.6 + rand() * 0.3 });
    pois.push({ ...p, r: r + 3 });
  }

  const route = (a, b) => {
    // sedikit berbelok lewat titik tengah acak agar tidak lurus kaku
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / (len || 1); const nz = (b.x - a.x) / (len || 1);
    const bend = (rand() - 0.5) * Math.min(30, len * 0.15);
    const m = { x: (a.x + b.x) / 2 + nx * bend, z: (a.z + b.z) / 2 + nz * bend };
    segs.push([a, m], [m, b]);
  };
  route(station, hub);
  camps.forEach((c) => route(hub, c));
  hills.forEach((h) => route(hub, { x: h.x, z: h.z + 14 }));
  ponds.forEach((p) => route(hub, { x: p.x, z: p.z + p.r * p.k + 3 }));
  buildPaths(root, segs);

  // ---- Medan: semua titik penting & jalan setapak dikunci rata di ketinggian 0 ----
  if (terrain) {
    const points = [
      compound, { ...hub, r: 30 }, { ...station, r: 12 },
      ...quest.map((q) => ({ ...q, r: 6 })), ...endPts.map((e) => ({ ...e, r: 15 })),
      ...camps.map((c) => ({ x: c.x, z: c.z, r: 13 })), ...hills.map((h) => ({ x: h.x, z: h.z, r: 20 })),
      ...ponds.map((p) => ({ x: p.x, z: p.z, r: p.r + 3 }))
    ];
    terrain.addRegion(id, f, { points, segs, tint: seasonOf(id).ground });
  }
  const flora = FLORA[(terrain && terrain.biomeOf(id) || { key: 'hutan' }).key];

  buildCamps(ctx, root, camps, hub, (c, i) => { if (i === 0) shardSpots.push([c.x + 3, 0.9, c.z + 3, id]); });
  buildHills(root, hills, platforms, (h, i) => { if (i < 2) shardSpots.push([h.x + 1.5, 3.6 + 0.9, h.z + 1.5, id]); });
  buildPonds(root, ponds, rand);
  buildKites(ctx, f, id, rand);

  const blocked = (x, z, pad = 0) => {
    if (!inside(x, z, 5)) return true;
    if (Math.hypot(x - compound.x, z - compound.z) < compound.r + 4 + pad) return true;
    if (Math.hypot(x - hub.x, z - hub.z) < 26 + pad) return true;
    if (Math.hypot(x - station.x, z - station.z) < 10 + pad) return true;
    if (quest.some((q) => Math.hypot(q.x - x, q.z - z) < 8 + pad)) return true;
    if (endPts.some((q) => Math.hypot(q.x - x, q.z - z) < 12 + pad)) return true;
    if (pois.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + pad)) return true;
    return segs.some(([a, b]) => distSeg(x, z, a, b) < 2.6 + pad);
  };
  buildKarst(ctx, root, rand, Math.round(flora.karst * (gfx === 'high' ? 1 : 0.7)), randomPoint, blocked);
  buildFlora(ctx, root, id, rand, flora, randomPoint, blocked, segs, hub);
}

/** Pulau pusat (Alun-alun Nusantara): sabana, kawasan jelajah, jalur cahaya, kolam, karst, kampung budaya. */
export function buildCentral(ctx) {
  const { scene, W, frame, toX, toZ, platforms, gfx, terrain } = ctx;
  const id = 0;
  const f = frame(id);
  const rand = seeded(7000 + 31337);
  const root = new THREE.Group();
  root.name = 'pulau-pusat';
  scene.add(root);
  const plaza = { x: f.x, z: f.z, r: 46 };
  const hubPt = { x: toX(W.hub.x), z: toZ(W.hub.y) };
  const zones = W.islands.filter((i) => i.zone).map((z) => {
    const fz = frame(z.id);
    return { x: fz.x, z: fz.z, r: Math.max(fz.rx, fz.rz) + 8 };
  });
  const ends = W.bridges.filter((b) => b.from === id || b.to === id).map((b) => {
    const p = b.from === id ? b.a : b.b;
    return { x: toX(p[0]), z: toZ(p[1]) };
  });
  const inside = (x, z, m = 6) => ((x - f.x) / (f.rx - m)) ** 2 + ((z - f.z) / (f.rz - m)) ** 2 <= 1;
  const randomPoint = (m = 20) => {
    for (;;) {
      const x = f.x + (rand() * 2 - 1) * f.rx;
      const z = f.z + (rand() * 2 - 1) * f.rz;
      if (inside(x, z, m)) return { x, z };
    }
  };

  const segs = routeSegs(ctx, id);
  const route = (a, b) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / (len || 1); const nz = (b.x - a.x) / (len || 1);
    const bend = (rand() - 0.5) * Math.min(40, len * 0.12);
    const m = { x: (a.x + b.x) / 2 + nx * bend, z: (a.z + b.z) / 2 + nz * bend };
    segs.push([a, m], [m, b]);
  };
  // Jalan dari titik kumpul ke tiap kawasan jelajah dan ujung jembatan yang tidak dilalui jalur cahaya.
  zones.forEach((z) => route(hubPt, { x: z.x, z: z.z + z.r - 6 }));
  ends.filter((e) => !segs.some(([
    a,
    b
  ]) => Math.hypot(a.x - e.x, a.z - e.z) < 1 || Math.hypot(b.x - e.x, b.z - e.z) < 1)).forEach((e) => route(hubPt, e));
  segs.push([{ x: plaza.x, z: plaza.z + 20 }, hubPt]);

  const pois = [];
  const farFromAll = (p, d) => pois.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d + q.r)
    && zones.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d + q.r)
    && ends.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > d)
    && Math.hypot(plaza.x - p.x, plaza.z - p.z) > d + 80
    && segs.every(([a, b]) => distSeg(p.x, p.z, a, b) > d * 0.6);
  const place = (r, minD) => {
    for (let k = 0; k < 600; k += 1) { const p = randomPoint(r + 40); if (farFromAll(p, minD + r)) return p; }
    return null;
  };
  const camps = [];
  for (let i = 0; i < 3; i += 1) {
    const p = place(10, 40);
    if (p) { camps.push({ ...p, r: 10, kind: (i * 2 + 1) % CAMPS.length }); pois.push({ ...p, r: 12 }); }
  }
  const hills = [];
  for (let i = 0; i < 2; i += 1) {
    const p = place(14, 40);
    if (p) { hills.push({ ...p, r: 14 }); pois.push({ ...p, r: 18 }); }
  }
  const ponds = [];
  for (let i = 0; i < 4; i += 1) {
    const p = place(18, 30);
    if (p) {
      const r = 12 + rand() * 12;
      ponds.push({ ...p, r, k: 0.55 + rand() * 0.35 });
      pois.push({ ...p, r: r + 3 });
    }
  }
  camps.forEach((c) => route(hubPt, c));
  hills.forEach((h) => route(hubPt, { x: h.x, z: h.z + 14 }));
  buildPaths(root, segs);

  if (terrain) {
    const points = [
      plaza, { ...hubPt, r: 14 }, ...zones, ...ends.map((e) => ({ ...e, r: 15 })),
      ...camps.map((c) => ({ x: c.x, z: c.z, r: 13 })), ...hills.map((h) => ({ x: h.x, z: h.z, r: 20 })),
      ...ponds.map((p) => ({ x: p.x, z: p.z, r: p.r + 3 }))
    ];
    terrain.addRegion(id, f, { points, segs, tint: seasonOf(id).ground, shard: false });
  }
  const flora = FLORA.sabana;
  buildCamps(ctx, root, camps, hubPt, () => {});
  buildHills(root, hills, platforms, () => {});
  buildPonds(root, ponds, rand);
  buildKites(ctx, f, id, rand);
  const blocked = (x, z, pad = 0) => {
    if (!inside(x, z, 5)) return true;
    if (Math.hypot(x - plaza.x, z - plaza.z) < plaza.r + 6 + pad) return true;
    if (zones.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 2 + pad)) return true;
    if (ends.some((q) => Math.hypot(q.x - x, q.z - z) < 12 + pad)) return true;
    if (pois.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + pad)) return true;
    return segs.some(([a, b]) => distSeg(x, z, a, b) < 2.6 + pad);
  };
  buildKarst(ctx, root, rand, Math.round(flora.karst * (gfx === 'high' ? 1 : 0.7)), randomPoint, blocked);
  buildFlora(ctx, root, id, rand, flora, randomPoint, blocked, segs, plaza, 1.6);
}

// ---------- Bagian bersama ----------
function buildCamps(ctx, root, camps, hub, onCamp) {
  const { animated } = ctx;
  camps.forEach((c, i) => {
    const def = CAMPS[c.kind];
    const g = new THREE.Group();
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(7, 36), new THREE.MeshToonMaterial({
      map: kawungTexture('#f6e3b8', '#b0743a', 4)
    }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.02; plaza.receiveShadow = true;
    g.add(plaza);
    const prop = def.make();
    prop.position.set(0, 0, -1.5);
    g.add(prop);
    [-4.2, 4.2].forEach((x) => {
      const p = createPenjor(0.8);
      if (x > 0) p.scale.x *= -1;
      p.position.set(x, 0, 4.5);
      g.add(p);
    });
    const sign = createLabel(`◆ ${def.name}`, {
      color: '#7a3f1c',
      bg: 'rgba(255,244,220,.92)',
      size: 28,
      scale: 0.014
    });
    sign.position.set(0, 7.2, 0);
    g.add(sign);
    g.position.set(c.x, 0, c.z);
    g.rotation.y = Math.atan2(hub.x - c.x, hub.z - c.z);
    g.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      if (o.userData.gong) animated.push(o);
    });
    if (prop.userData.disc) { prop.userData.disc.userData.gong = true; animated.push(prop.userData.disc); }
    root.add(g);
    onCamp(c, i);
  });
}

// Bukit terasering (pijakan yang bisa didaki), gubuk di puncak.
function buildHills(root, hills, platforms, onHill) {
  const tierCol = ['#79c257', '#8ccf66', '#a2db78'];
  hills.forEach((h, i) => {
    const tiers = [[13, 1.2], [9, 2.4], [5, 3.6]];
    tiers.forEach(([half, top], k) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(half * 2, top, half * 2), toon(tierCol[k]));
      b.position.set(h.x, top / 2, h.z);
      b.castShadow = true; b.receiveShadow = true;
      root.add(b);
      // pematang sawah: garis air tipis di tiap tingkat
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(half * 2 - 1, 0.6),
        new THREE.MeshBasicMaterial({ color: '#8fdcef' })
      );
      water.rotation.x = -Math.PI / 2;
      water.position.set(h.x, top + 0.02, h.z + half - 1);
      root.add(water);
      platforms.push({ x: h.x, z: h.z, hw: half, hd: half, top });
    });
    const hut = new THREE.Group();
    [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]].forEach(([x, z]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2, 5), toon('#8a5a35'));
      p.position.set(x, 1, z);
      hut.add(p);
    });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.4, 4), toon('#c9a15a'));
    roof.rotation.y = Math.PI / 4; roof.position.y = 2.6; hut.add(roof);
    hut.position.set(h.x - 2.6, 3.6, h.z - 2.6);
    hut.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    root.add(hut);
    onHill(h, i);
  });
}

function buildPonds(root, ponds, rand) {
  ponds.forEach((p) => {
    const rim = new THREE.Mesh(new THREE.CircleGeometry(p.r + 1.4, 32), toon('#f0dca4'));
    rim.rotation.x = -Math.PI / 2; rim.scale.y = p.k; rim.position.set(p.x, 0.014, p.z);
    const water = new THREE.Mesh(new THREE.CircleGeometry(p.r, 32), new THREE.MeshToonMaterial({
      color: '#5fd3e8',
      emissive: '#22a8c8',
      emissiveIntensity: 0.2
    }));
    water.rotation.x = -Math.PI / 2; water.scale.y = p.k; water.position.set(p.x, 0.024, p.z);
    water.receiveShadow = true;
    root.add(rim, water);
    for (let k = 0; k < 6; k += 1) {
      const a = rand() * Math.PI * 2; const r = rand() * p.r * 0.75;
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.5 + rand() * 0.4, 10), toon('#4caf6e'));
      pad.rotation.x = -Math.PI / 2; pad.position.set(p.x + Math.cos(a) * r, 0.034, p.z + Math.sin(a) * r * p.k);
      root.add(pad);
    }
  });
}

function buildKites(ctx, f, id, rand) {
  const { scene, animated } = ctx;
  for (let k = 0; k < 2; k += 1) {
    const [c1, c2] = KITE_COLORS[(id + k * 3) % KITE_COLORS.length];
    const kite = createKite(c1, c2);
    kite.userData.kite = {
      a: rand() * Math.PI * 2,
      r: 60 + rand() * 140,
      y: 26 + rand() * 12,
      s: 0.02 + rand() * 0.02,
      cx: f.x,
      cz: f.z
    };
    kite.scale.setScalar(2.2);
    scene.add(kite);
    animated.push(kite);
  }
}

// Menara batu karst seperti di peta: tiang batu abu-abu berlapis dengan puncak hijau. Padat (tidak bisa ditembus).
function buildKarst(ctx, root, rand, count, randomPoint, blocked) {
  const { terrain, solids } = ctx;
  if (!count) return;
  const list = [];
  for (let i = 0; i < count; i += 1) {
    for (let t = 0; t < 30; t += 1) {
      const p = randomPoint(40);
      if (blocked(p.x, p.z, 10)) continue;
      const s = terrain ? terrain.surface(p.x, p.z) : { h: 0, water: false };
      if (s.water || s.locked) continue;
      const r = 3 + rand() * 3.5; const h = 10 + rand() * 18;
      list.push({ x: p.x, y: s.h - 1.5, z: p.z, r, h, rot: rand() * Math.PI * 2, c: rand() });
      if (solids) solids.push({ x: p.x, z: p.z, hw: r * 0.78, hd: r * 0.78, y0: -10, top: s.h - 1.5 + h, round: true });
      break;
    }
  }
  if (!list.length) return;
  // Satu tiang dasar setinggi 1 dan berjari-jari 1, diskalakan per instans.
  const body = new THREE.CylinderGeometry(0.62, 1, 1, 7, 4).translate(0, 0.5, 0);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const k = 1 + Math.sin(y * 9 + i) * 0.07;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  body.computeVertexNormals();
  const cap = new THREE.IcosahedronGeometry(0.85, 0).scale(1, 0.45, 1).translate(0, 1.02, 0);
  const meshB = new THREE.InstancedMesh(body, toon('#ffffff', { unique: true }), list.length);
  const meshC = new THREE.InstancedMesh(cap, toon('#ffffff', { unique: true }), list.length);
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(
    0,
    1,
    0
  ); const col = new THREE.Color();
  list.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot);
    m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.r, t.h, t.r));
    meshB.setMatrixAt(i, m); meshC.setMatrixAt(i, m);
    meshB.setColorAt(i, col.set(t.c < 0.5 ? '#9c978c' : '#8b867c'));
    meshC.setColorAt(i, col.set(t.c < 0.5 ? '#4fae5e' : '#62bd62'));
  });
  [meshB, meshC].forEach((mesh) => {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = ctx.gfx === 'high';
    mesh.receiveShadow = true;
    root.add(mesh);
  });
}

// Vegetasi tersebar (instanced): pohon rindang, nyiur, bakau, bambu, pisang, semak, batu, bunga, rumput, lampu jalan.
function buildFlora(ctx, root, id, rand, flora, randomPoint, blocked, segs, center, scale = 1) {
  const { gfx, terrain } = ctx;
  const high = gfx === 'high';
  const ground = (x, z) => (terrain ? terrain.surface(x, z) : {
    h: 0,
    level: 0,
    water: false,
    built: false,
    shore: false
  });
  const groves = Array.from({ length: Math.round(18 * scale) }, () => randomPoint(30));
  const taken = new Set();
  const fits = {
    land: (s) => !s.water && !s.steep,
    shore: (s) => (s.shore && s.level >= 0 && s.level <= 0.6) || (s.level < 0 && s.level >= -1.2),
    dry: (s) => !s.water && !s.steep && !s.sand,
    sand: (s) => !s.water && !s.steep,
    any: (s) => s.level >= -1.2
  };
  const scatter = (count, { grove = 0, spread = 18, pad = 0, on = 'land' } = {}) => {
    const out = [];
    if (count < 1) return out;
    for (let i = 0; i < count; i += 1) {
      for (let tries = 0; tries < (on === 'shore' ? 14 : 6); tries += 1) {
        let x; let z;
        if (rand() < grove) {
          const g = groves[Math.floor(rand() * groves.length)];
          const a = rand() * Math.PI * 2; const r = Math.sqrt(-2 * Math.log(1 - rand() * 0.999)) * spread;
          x = g.x + Math.cos(a) * r; z = g.z + Math.sin(a) * r;
        } else { const p = randomPoint(6); x = p.x; z = p.z; }
        x = (Math.floor(x / 2) + 0.5) * 2; z = (Math.floor(z / 2) + 0.5) * 2;
        const key = `${x},${z}`;
        if (taken.has(key) || blocked(x, z, pad)) continue;
        const s = ground(x, z);
        if (!fits[on](s)) continue;
        taken.add(key);
        out.push({
          x,
          y: Math.max(s.h, -1.2) - 0.05,
          z,
          s: 0.8 + rand() * 0.45,
          rot: rand() * Math.PI * 2,
          c: rand(),
          c2: rand()
        });
        break;
      }
    }
    return out;
  };
  const n = (hi, lo, k) => Math.round((high ? hi : lo) * k * scale);
  const season = seasonOf(id);
  const trees = scatter(n(720, 280, flora.trees), { grove: 0.75, pad: 1 });
  const palms = scatter(n(220, 90, flora.palms), { grove: 0.35, spread: 22, pad: 1, on: 'sand' });
  const mangroves = scatter(n(300, 120, flora.mangroves), { grove: 0, pad: 1, on: 'shore' });
  const bamboo = scatter(n(140, 50, flora.bamboo), { grove: 0.6, spread: 10, pad: 1, on: 'dry' });
  const bananas = scatter(n(120, 45, flora.banana), { grove: 0.5, spread: 16, pad: 1, on: 'dry' });
  const logs = scatter(n(70, 30, flora.logs), { grove: 0.6, spread: 22, on: 'dry' });
  const stumps = scatter(n(90, 35, flora.logs), { grove: 0.6, spread: 22 });
  const bushes = scatter(n(520, 200, flora.bushes), { grove: 0.4, spread: 24 });
  const rocks = scatter(n(130, 55, flora.rocks), { on: 'any' });
  const mushrooms = scatter(n(160, 50, flora.mush * (season.mushrooms || 0.4)), { grove: 0.8, spread: 14, on: 'dry' });
  const hay = season.hay ? scatter(n(45, 18, 1), { on: 'dry', pad: 1 }) : [];
  const cover = scatter(n(800, 260, season.coverN), {
    grove: season.puddle ? 0.1 : 0.55,
    spread: 20,
    on: season.puddle ? 'dry' : 'land'
  });
  const flowers = high ? scatter(n(900, 0, flora.flowers * (season.key === 'semi' ? 1.5 : 1)), {
    grove: 0.2,
    spread: 30,
    on: 'dry'
  }) : [];
  const grass = high ? scatter(n(1400, 0, flora.grass), { on: 'dry' }) : [];

  const pick = (arr, v) => arr[Math.min(arr.length - 1, Math.floor(v * arr.length))];
  const leaf = (t) => (season.bloom && t.c2 < 0.35 ? pick(season.bloom, t.c) : pick(season.leaf, t.c));
  const shade = (t) => pick(season.leaf, t.c);
  // Pohon rindang tropis: batang dan tajuk bulat bertumpuk (gaya ilustrasi peta).
  instanced(root, merge([cyl(0.28, 0.4, 2.8, 0, 1.4, 0)]), '#8a5f37', trees, () => '#8a5f37', { shadow: high });
  instanced(root, merge([
    ico(1.8, 0, 3.6, 0),
    ico(1.3, 1.1, 4.1, 0.4),
    ico(1.2, -1, 3.9, -0.5),
    ico(1, 0.2, 5, 0.1)
  ]), '#ffffff', trees, leaf, { shadow: high });
  // Nyiur: batang tinggi melengkung dan pelepah menjuntai.
  instanced(root, merge([
    cyl(0.2, 0.28, 2.6, 0, 1.3, 0),
    cyl(0.17, 0.2, 2.6, 0.35, 3.8, 0, 0.14),
    cyl(0.15, 0.17, 1.4, 0.8, 5.6, 0, 0.3)
  ]), '#9a6c40', palms, () => '#9a6c40', { shadow: high });
  instanced(root, merge([
    0,
    1,
    2,
    3,
    4,
    5
  ].map((k) => frond(1, 6.2, 0, (k / 6) * Math.PI * 2))), '#ffffff', palms, shade, { shadow: high });
  instanced(root, merge([
    ico(0.22, 1.05, 6, 0.2),
    ico(0.22, 0.85, 5.95, -0.25),
    ico(0.22, 1.25, 5.9, -0.05)
  ]), '#6b4a2a', palms, () => '#6b4a2a');
  // Bakau: akar penyangga di atas air, tajuk lebar.
  instanced(root, merge([
    cyl(0.22, 0.26, 2.2, 0, 1.7, 0),
    cyl(0.08, 0.1, 1.4, 0.55, 0.55, 0, -0.5),
    cyl(0.08, 0.1, 1.4, -0.55, 0.55, 0, 0.5),
    cyl(0.08, 0.1, 1.4, 0, 0.55, 0.55, 0, 0.5),
    cyl(0.08, 0.1, 1.4, 0, 0.55, -0.55, 0, -0.5)
  ]), '#6e5034', mangroves, () => '#6e5034', { shadow: high });
  instanced(root, merge([
    ico(1.9, 0, 3.2, 0).scale(1, 0.6, 1),
    ico(1.2, 0.3, 3.9, 0.2)
  ]), '#ffffff', mangroves, shade, { shadow: high });
  // Rumpun bambu: lima batang tinggi dan jumbai daun.
  instanced(root, merge([
    cyl(0.11, 0.11, 7, 0, 3.5, 0),
    cyl(0.1, 0.1, 6, 0.5, 3, 0.3),
    cyl(0.1, 0.1, 6.5, -0.4, 3.25, 0.4),
    cyl(0.1, 0.1, 5.5, 0.3, 2.75, -0.5),
    cyl(0.1, 0.1, 6.2, -0.5, 3.1, -0.3)
  ]), '#ffffff', bamboo, (t) => (t.c < 0.5 ? '#7fb04a' : '#9cc25a'), { shadow: high });
  instanced(root, merge([
    ico(0.9, 0, 6.6, 0),
    ico(0.6, 0.5, 5.7, 0.3),
    ico(0.6, -0.5, 5.9, -0.2)
  ]), '#ffffff', bamboo, shade);
  // Pohon pisang: batang semu dan pelepah lebar.
  instanced(root, merge([
    cyl(0.18, 0.22, 2.2, 0, 1.1, 0),
    ...[0, 1, 2, 3, 4].map((k) => frond(0.75, 2.4, 0, (k / 5) * Math.PI * 2 + 0.3, 0.55))
  ]), '#ffffff', bananas, (t) => (t.c < 0.5 ? '#6fcf5a' : '#5fbf4e'));
  instanced(root, merge([
    ico(0.75, 0, 0.5, 0),
    ico(0.5, 0.45, 0.85, -0.2)
  ]), '#ffffff', bushes, (t) => (t.c < 0.5 ? leaf(t) : shade({ c: 1 - t.c })));
  instanced(root, merge([
    dod(0.75, 0, 0.35, 0),
    dod(0.45, 0.45, 0.75, 0.1)
  ]), '#ffffff', rocks, (t) => (t.c < 0.5 ? '#a19d93' : '#8b877e'));
  instanced(root, merge([
    cyl(0.32, 0.32, 3.2, 0, 0.32, 0, 0, Math.PI / 2),
    cyl(0.12, 0.12, 0.5, 0.6, 0.8, 0.15)
  ]), '#ffffff', logs, (t) => (t.c < 0.5 ? '#7a5434' : '#8a5f37'));
  instanced(root, merge([
    cyl(0.42, 0.48, 0.7, 0, 0.35, 0)
  ]), '#ffffff', stumps, (t) => (t.c < 0.5 ? '#9a6c40' : '#7a5434'));
  instanced(root, merge([
    cyl(0.06, 0.07, 0.3, 0, 0.15, 0),
    half(0.25, 0.7, 0, 0.3, 0),
    cyl(0.04, 0.05, 0.2, 0.3, 0.1, 0.2),
    half(0.15, 0.7, 0.3, 0.2, 0.2)
  ]), '#ffffff', mushrooms, (t) => pick(['#e5533f', '#f5d43b', '#f6efe2', '#c98a5a'], t.c));
  instanced(root, merge([
    cyl(0.8, 0.9, 1.1, 0, 0.55, 0, 0, 0, 8),
    cone(0.85, 0.8, 0, 1.5, 0)
  ]), '#ffffff', hay, (t) => (t.c < 0.5 ? '#e2c25a' : '#d4b04a'), { shadow: high });
  const coverGeo = season.puddle ? merge([
    new THREE.CircleGeometry(0.9, 10).rotateX(-Math.PI / 2).scale(1, 1, 0.65).translate(0, 0.03, 0)
  ])
    : merge([
      new THREE.CircleGeometry(0.32, 5).rotateX(-Math.PI / 2).translate(0, 0.03, 0),
      new THREE.CircleGeometry(0.26, 5).rotateX(-Math.PI / 2).translate(0.5, 0.03, 0.35)
    ]);
  instanced(root, coverGeo, '#ffffff', cover, (t) => pick(season.cover, t.c));
  if (flowers.length) instanced(root, merge([
    cyl(0.03, 0.03, 0.35, 0, 0.17, 0),
    ico(0.15, 0, 0.42, 0)
  ]), '#ffffff', flowers, (t) => pick(season.flowers, t.c));
  if (grass.length) instanced(root, merge([
    cone(0.08, 0.55, 0, 0.27, 0),
    cone(0.07, 0.42, 0.16, 0.21, 0.07),
    cone(0.07, 0.46, -0.14, 0.23, -0.09)
  ]), '#ffffff', grass, (t) => pick(season.grass, t.c));
  if (season.fruit) {
    const fruiting = trees.filter((t) => t.c2 < 0.6);
    instanced(root, merge([
      ico(0.22, 1.6, 3.4, 0.4),
      ico(0.22, -0.6, 3.5, 1.5),
      ico(0.22, -1.5, 3.8, -0.5),
      ico(0.2, 0.7, 3.2, -1.4)
    ]), '#ffffff', fruiting, (t) => pick(season.fruit, (t.c * 7) % 1));
  }

  // Lampu jalan di sepanjang jalan setapak (tiap ±34 m), di sisi jalan yang rata.
  const lamps = [];
  segs.forEach(([a, b], si) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const side = si % 2 ? 1 : -1;
    const nx = -(b.z - a.z) / (len || 1); const nz = (b.x - a.x) / (len || 1);
    for (let d = 17; d < len - 8; d += 34) {
      const t = d / len;
      const x = a.x + (b.x - a.x) * t + nx * 2.3 * side; const z = a.z + (b.z - a.z) * t + nz * 2.3 * side;
      if (Math.hypot(x - center.x, z - center.z) < 28) continue;
      const sf = ground(x, z);
      if (sf.water) continue;
      lamps.push({ x, y: sf.h, z, s: 1, rot: Math.atan2(nx, nz) + (side > 0 ? Math.PI : 0), c: 0 });
    }
  });
  instanced(root, merge([
    cyl(0.08, 0.1, 2.2, 0, 1.1, 0),
    cyl(0.25, 0.3, 0.12, 0, 0.06, 0),
    cyl(0.05, 0.05, 0.7, 0, 2.2, 0.3, Math.PI / 2)
  ]), '#7a4a24', lamps, () => '#7a4a24');
  instanced(root, merge([ico(0.22, 0, 1.95, 0.6)]), '#ffd45c', lamps, () => '#ffd45c');
}

// ---------- Geometri tanaman (low-poly halus, gaya ilustrasi peta) ----------
function cyl(rt, rb, h, x, y, z, rz = 0, rx = 0, seg = 6) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(-rz);
  return g.translate(x, y, z);
}
const ico = (r, x, y, z) => new THREE.IcosahedronGeometry(r, 0).translate(x, y, z);
const dod = (r, x, y, z) => new THREE.DodecahedronGeometry(r, 0).translate(x, y, z);
const cone = (r, h, x, y, z) => new THREE.ConeGeometry(r, h, 4).translate(x, y, z);
const half = (r, h, x, y, z) => new THREE.SphereGeometry(
  r,
  7,
  3,
  0,
  Math.PI * 2,
  0,
  Math.PI / 2
).scale(1, h, 1).translate(x, y, z);
// Pelepah: daun pipih memanjang yang menjuntai dari pucuk.
function frond(len, y, x0, yaw, droop = 0.75) {
  const g = new THREE.ConeGeometry(0.32 * len, 2.4 * len, 3);
  g.scale(1, 1, 0.3);
  g.translate(0, 1.2 * len, 0); // pangkal di titik asal, ujung ke +y
  g.rotateZ(-(Math.PI / 2 + droop * 0.6)); // rebah ke +x lalu menjuntai ke bawah
  g.rotateY(yaw);
  return g.translate(x0, y, 0);
}

/** Gabungkan beberapa geometri bertumpuk menjadi satu (tanpa indeks), untuk InstancedMesh. */
function merge(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  parts.forEach((g) => { count += g.attributes.position.count; });
  const pos = new Float32Array(count * 3);
  let v = 0;
  parts.forEach((g) => { pos.set(g.attributes.position.array, v * 3); v += g.attributes.position.count; });
  list.forEach((g) => g.dispose());
  parts.forEach((g) => g.dispose());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function instanced(root, geo, base, list, colorOf, { shadow = false } = {}) {
  if (!list.length) return;
  const mesh = new THREE.InstancedMesh(geo, toon(base, { unique: true }), list.length);
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  list.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot);
    m.compose(new THREE.Vector3(t.x, t.y || 0, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(colorOf(t)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = shadow;
  mesh.receiveShadow = false;
  root.add(mesh);
}

// Jalan setapak: satu geometri gabungan per pulau (pita datar selebar 2,6 m).
function buildPaths(root, segs) {
  const pos = []; const idx = [];
  const W2 = 1.3;
  segs.forEach(([a, b]) => {
    const dx = b.x - a.x; const dz = b.z - a.z; const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * W2; const nz = (dx / len) * W2;
    // perpanjang sedikit agar sambungan antarsegmen tidak berlubang
    const ex = (dx / len) * W2; const ez = (dz / len) * W2;
    const i = pos.length / 3;
    pos.push(
      a.x - ex + nx,
      0,
      a.z - ez + nz,
      a.x - ex - nx,
      0,
      a.z - ez - nz,
      b.x + ex - nx,
      0,
      b.z + ez - nz,
      b.x + ex + nx,
      0,
      b.z + ez + nz
    );
    idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = toon('#e6c98f', { unique: true });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.012;
  mesh.receiveShadow = true;
  root.add(mesh);
}
