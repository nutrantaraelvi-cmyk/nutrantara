/*
 * Medan halus NUTRANTARA (sejak 2.0, menggantikan medan blok 1.1).
 * Mengikuti ilustrasi peta: bukit landai membulat, sungai berkelok, laguna, pantai berpasir di tepi pulau, dan lereng
 * berbatu. Pulau pusat (Alun-alun, sabana tropis) dan keenam wilayah pos semuanya tropis, masing-masing dengan
 * subtema sendiri (hutan, lembah sungai, tebing air terjun, laguna, pesisir, kebun di kaldera hijau).
 *
 * Grid ketinggian per pulau tetap 2 × 2 m dan dihitung sekali secara deterministik (sama untuk semua siswa), tetapi
 * permukaannya digambar halus: tinggi tiap sudut = rata-rata kolom di sekitarnya, lalu diinterpolasi (segitiga yang
 * sama dengan mesh), jadi heightAt() selalu tepat di permukaan yang terlihat.
 *
 * Aturan agar misi selalu terjangkau dan tidak ada yang terjebak (sama dengan 1.1):
 * - Kompleks landmark, titik pendaratan, objek misi, desa, ujung jembatan, kampung, bukit terasering, kolam,
 *   kawasan jelajah, dan jalan setapak/jalur cahaya dikunci rata di ketinggian 0 (diisi region.js lewat addRegion).
 * - Beda tinggi antarkolom bertetangga paling banyak 1 m per 2 m (lereng ≤ 27°, selalu bisa didaki), dan makin jauh
 *   dari area terkunci makin tinggi/dalam, jadi cekungan selalu bisa didaki keluar.
 * - Tepi pulau (pita terluar) selalu rata di 0 sebagai pantai, menyambung ke cincin pasir di world3d.js.
 * - Sungai dan danau bisa direnangi di permukaan (diatur di world3d.js).
 *
 * Mesh dibangun per bongkah 64 × 64 m di sekitar pemain dan dibuang saat jauh, agar ringan di laptop sekolah.
 */
import * as THREE from './vendor/three/three.module.min.js';
import { toon } from './characters.js';

export const BLOCK = 2;      // lebar kolom grid (m)
export const WATER_Y = -0.3; // permukaan sungai & danau
const CHUNK = 32;            // kolom per sisi bongkah
const CHUNK_M = CHUNK * BLOCK;
const BEACH_E = 0.9;         // pita tepi pulau (jarak elips² > nilai ini) rata di 0 sebagai pantai

// Bahan permukaan (warna mengikuti palet peta).
const MATS = [
  { name: 'rumput', top: '#7fcf5c' },
  { name: 'tanah', top: '#c99a62' },
  { name: 'pasir', top: '#f3dda2' },
  { name: 'batu', top: '#a9a69c' },
  { name: 'rumput tua', top: '#5fb552' },
  { name: 'rumput sabana', top: '#a7d45e' },
  { name: 'dasar air', top: '#d8c48d' },
  { name: 'rumput rawa', top: '#6fbd68' },
  { name: 'lumut', top: '#68b866' },
  { name: 'tebing', top: '#8f8a80' }
];
const M = { rumput: 0, tanah: 1, pasir: 2, batu: 3, rumputTua: 4, sabana: 5, dasar: 6, rawa: 7, lumut: 8, tebing: 9 };
const GRASSY = [M.rumput, M.rumputTua, M.sabana, M.rawa, M.lumut];

/** Bioma tiap pulau (semuanya tropis, mengikuti ilustrasi peta). */
export const BIOMES = {
  0: { key: 'sabana', name: 'Sabana Tropis', desc: 'padang rumput berselang pasir, sungai berkelok, dan laguna' },
  1: { key: 'hutan', name: 'Hutan Tropis', desc: 'bukit landai berhutan lebat dan anak sungai' },
  2: { key: 'lembah', name: 'Lembah Sungai', desc: 'punggung bukit dan sungai berkelok di dasar lembah' },
  3: { key: 'tebing', name: 'Tebing Air Terjun', desc: 'bukit tinggi berbatu, telaga, dan air terjun' },
  4: { key: 'laguna', name: 'Laguna Bakau', desc: 'dataran basah penuh laguna biru dan hutan bakau' },
  5: { key: 'pesisir', name: 'Pesisir & Sabana', desc: 'bukit pasir rendah, padang sabana, dan oase' },
  6: { key: 'kebun', name: 'Kaldera Hijau', desc: 'gunung tua berumput dengan danau kawah dan kebun di lerengnya' }
};

// ---------- Derau deterministik ----------
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
function makeNoise(seed) {
  const rnd = seeded(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) val[i] = rnd() * 2 - 1;
  const v = (i, j) => val[perm[perm[i & 255] + (j & 255)]];
  function noise(x, z) {
    const xi = Math.floor(x); const zi = Math.floor(z);
    const fx = x - xi; const fz = z - zi;
    const u = fx * fx * (3 - 2 * fx); const w = fz * fz * (3 - 2 * fz);
    const a = v(xi, zi); const b = v(xi + 1, zi); const c = v(xi, zi + 1); const d = v(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  function fbm(x, z, oct = 3) {
    let s = 0; let amp = 0.5; let f = 1; let n = 0;
    for (let k = 0; k < oct; k += 1) {
      s += amp * noise(x * f + k * 17.3, z * f - k * 9.1);
      n += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return s / n;
  }
  return { noise, fbm };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const distSeg = (px, pz, a, b) => {
  const vx = b.x - a.x; const vz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (pz - a.z) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - (a.x + vx * t), pz - (a.z + vz * t));
};

// Bentuk medan mentah tiap bioma (meter, sebelum dibatasi lereng dan diratakan di sekitar area terkunci).
const RAW = {
  sabana(x, z, c) {
    const r = Math.abs(c.N2.fbm(x / 260, z / 260));
    if (r < 0.035) return -2.4 * (1 - r / 0.035) - 0.4; // sungai berkelok
    return Math.max(0, 4.5 * (c.N1.fbm(x / 150, z / 150) + 0.25) + 1.4 * c.N1.fbm(x / 42, z / 42));
  },
  hutan(x, z, c) {
    const r = Math.abs(c.N2.fbm(x / 180, z / 180));
    if (r < 0.045) return -2.6 * (1 - r / 0.045) - 0.4; // anak sungai
    return Math.max(0, 11 * (c.N1.fbm(x / 120, z / 120) + 0.28) + 3 * c.N1.fbm(x / 38, z / 38));
  },
  lembah(x, z, c) {
    const r = Math.abs(c.N2.fbm(x / 230, z / 230));
    if (r < 0.06) return -4.4 * (1 - r / 0.06) - 0.5; // sungai di dasar lembah
    const ridge = 15 * Math.max(0, c.N1.fbm(x / 150, z / 150) + 0.25) + 2.5 * c.N1.fbm(x / 45, z / 45);
    return Math.max(0, ridge) * smooth(0.04, 0.24, r);
  },
  tebing(x, z, c) {
    const m = Math.max(0, c.N1.fbm(x / 170, z / 170) + 0.2);
    let h = 44 * m * m + 3 * c.N1.fbm(x / 36, z / 36);
    h = Math.max(h, 34 * (1 - Math.hypot(x - c.peak.x, z - c.peak.z) / 190)); // bukit utama
    if (h < 3 && c.N2.fbm(x / 90, z / 90) > 0.3) return -2.5; // telaga
    return Math.max(0, h);
  },
  laguna(x, z, c) {
    const l = c.N2.fbm(x / 110, z / 110);
    if (l > 0.1) return -Math.min(4.5, 1 + (l - 0.1) * 20);
    return Math.max(0, 2.4 * c.N1.fbm(x / 70, z / 70) + 0.7);
  },
  pesisir(x, z, c) {
    if (c.N2.fbm(x / 80 - 31, z / 80 + 70) > 0.34) return -2.2; // oase
    const wave = Math.sin((x * 0.83 + z * 0.56) / 18 + 5 * c.N1.fbm(x / 90, z / 90));
    const field = smooth(-0.12, 0.18, c.N2.fbm(x / 260 + 40, z / 260));
    const dune = Math.pow(Math.max(0, wave), 1.4) * (2 + 3 * (c.N2.fbm(x / 200, z / 200) + 0.5)) * field;
    return dune + 1.5 * Math.max(0, c.N1.fbm(x / 60, z / 60));
  },
  kebun(x, z, c) {
    const d = Math.hypot(x - c.peak.x, z - c.peak.z);
    let cone = 30 * Math.pow(Math.max(0, 1 - d / 220), 1.1);
    if (d < 36) cone -= 30 * (1 - d / 36); // danau kawah
    return Math.max(cone, 4 * Math.max(0, c.N1.fbm(x / 90, z / 90) + 0.12));
  }
};

// Bahan permukaan. s = { shore: bersebelahan dengan air, d: jarak ke puncak, patch: derau bercak pasir }
const SURFACE = {
  sabana: (h, s) => (h < 0 ? M.dasar : s.shore ? M.pasir : s.patch > 0.2 ? M.pasir : h >= 4 ? M.rumput : M.sabana),
  hutan: (h, s) => (h < 0 ? M.dasar : s.shore ? M.pasir : h >= 13 ? M.batu : h >= 6 ? M.rumputTua : M.rumput),
  lembah: (h, s) => (h < 0 ? M.dasar : s.shore ? M.pasir : h >= 11 ? M.batu : M.rumput),
  tebing: (h, s) => (h < 0 ? M.dasar : s.shore ? M.pasir : h >= 22 ? M.tebing : h >= 12 ? M.batu : M.lumut),
  laguna: (h, s) => (h < 0 ? M.dasar : s.shore ? M.pasir : M.rawa),
  pesisir: (h, s) => (h < 0 ? M.dasar : s.shore ? M.rumput : h >= 1.5 ? M.pasir : M.sabana),
  kebun: (h, s) => (h < 0 ? M.dasar : s.d < 44 ? M.batu : s.shore ? M.pasir : h >= 16 ? M.rumputTua : M.rumput)
};

// Tekstur halus berbintik (kesan lukisan), diulang tiap 8 m.
function grainTexture(anisotropy) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  const rnd = seeded(99);
  for (let i = 0; i < 260; i += 1) {
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${0.025 + rnd() * 0.04})` : `rgba(255,255,255,${0.05 + rnd() * 0.08})`;
    g.beginPath(); g.arc(rnd() * 64, rnd() * 64, 0.8 + rnd() * 2.2, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy || 1;
  return t;
}

/**
 * Medan halus untuk pulau pusat dan semua wilayah pos.
 * opts: { scene, gfx ('high' | 'low'), anisotropy }
 */
export function createTerrain({ scene, gfx = 'high', anisotropy = 1 }) {
  const group = new THREE.Group();
  group.name = 'medan';
  scene.add(group);
  const regions = [];
  const chunks = new Map();
  const pick = [];
  const shardSpots = []; // kepingan arsip di puncak bukit tertinggi tiap wilayah pos: [x, y, z, pulau]
  let quality = gfx;
  let radius = quality === 'low' ? 250 : 360;
  const material = toon('#ffffff', { unique: true, vertexColors: true, map: grainTexture(anisotropy) });
  const waterMat = new THREE.MeshToonMaterial({
    color: '#4fd0e6',
    emissive: '#1fa9c9',
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.82
  });
  const colors = MATS.map((m) => new THREE.Color(m.top));
  const rockCol = new THREE.Color('#9a958a');

  function regionAt(x, z) {
    for (let n = 0; n < regions.length; n += 1) {
      const r = regions[n];
      if (x >= r.minX && x < r.maxX && z >= r.minZ && z < r.maxZ) return r;
    }
    return null;
  }

  // Tinggi sudut (vertex) dan interpolasi segitiga yang sama dengan mesh (diagonal sudut 00–11).
  function heightIn(r, x, z) {
    const fx = x / BLOCK - r.gx0; const fz = z / BLOCK - r.gz0;
    const i = Math.floor(fx); const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= r.nx || j >= r.nz) return 0;
    const u = fx - i; const v = fz - j; const vw = r.nx + 1;
    const a = r.V[j * vw + i]; const b = r.V[j * vw + i + 1]; const c = r.V[(j + 1) * vw + i]; const d = r.V[(j + 1) * vw + i + 1];
    if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d)) return 0;
    return u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  }

  /** Tinggi permukaan medan di titik dunia (0 di luar pulau bermedan). */
  function heightAt(x, z) {
    const r = regionAt(x, z);
    return r ? heightIn(r, x, z) : 0;
  }

  /** Keterangan permukaan untuk penempatan tanaman: h = tinggi halus, level = tinggi kolom grid. */
  function surface(x, z) {
    const r = regionAt(x, z);
    if (!r) return {
      h: 0,
      level: 0,
      mat: M.rumput,
      water: false,
      built: false,
      shore: false,
      sand: false,
      region: null
    };
    const i = Math.floor(x / BLOCK) - r.gx0; const j = Math.floor(z / BLOCK) - r.gz0; const k = j * r.nx + i;
    if (!r.valid[k]) return {
      h: 0,
      level: 0,
      mat: M.rumput,
      water: false,
      built: false,
      shore: false,
      sand: false,
      region: r.id
    };
    const level = r.H[k];
    const wet = (kk) => r.valid[kk] && r.H[kk] < 0;
    const shore = level >= 0
        && ((i > 0 && wet(k - 1))
            || (i < r.nx - 1 && wet(k + 1))
            || (j > 0 && wet(k - r.nx))
            || (j < r.nz - 1 && wet(k + r.nx)));
    const m = r.M[k];
    const h = heightIn(r, x, z);
    return {
      h,
      level,
      mat: m,
      water: level < 0 || h < WATER_Y + 0.05,
      built: false,
      shore,
      sand: m === M.pasir,
      steep: r.S[k] > 0.55,
      locked: Boolean(r.locked[k]),
      region: r.id
    };
  }

  /**
   * Hitung grid medan satu pulau.
   * f = bingkai { x, z, rx, rz }; flats = { points: [{ x, z, r }], segs: [[a, b]] } area yang dikunci rata.
   */
  function addRegion(id, f, { points = [], segs = [], tint = null, shard = id > 0 } = {}) {
    const biome = BIOMES[id];
    if (!biome || regions.some((r) => r.id === id)) return;
    const gx0 = Math.floor((f.x - f.rx - 3) / BLOCK); const gx1 = Math.ceil((f.x + f.rx + 3) / BLOCK);
    const gz0 = Math.floor((f.z - f.rz - 3) / BLOCK); const gz1 = Math.ceil((f.z + f.rz + 3) / BLOCK);
    const nx = gx1 - gx0; const nz = gz1 - gz0; const n = nx * nz;
    const valid = new Uint8Array(n); const locked = new Uint8Array(n);
    const H = new Float32Array(n); const Mt = new Uint8Array(n); const E = new Float32Array(n);
    const cxOf = (i) => (gx0 + i + 0.5) * BLOCK;
    const czOf = (j) => (gz0 + j + 0.5) * BLOCK;
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      const e = ((cxOf(i) - f.x) / (f.rx + 1)) ** 2 + ((czOf(j) - f.z) / (f.rz + 1)) ** 2;
      E[k] = e;
      if (e <= 1) valid[k] = 1;
      if (e > BEACH_E) locked[k] = 3; // pantai di tepi pulau
    }
    // Area terkunci: 1 = titik (kompleks, misi, jembatan, ...), 2 = jalan setapak & jalur cahaya
    const lockBox = (x0, z0, x1, z1, test, val) => {
      const i0 = Math.max(0, Math.floor(x0 / BLOCK) - gx0); const i1 = Math.min(nx - 1, Math.floor(x1 / BLOCK) - gx0);
      const j0 = Math.max(0, Math.floor(z0 / BLOCK) - gz0); const j1 = Math.min(nz - 1, Math.floor(z1 / BLOCK) - gz0);
      for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
        const k = j * nx + i;
        if (test(cxOf(i), czOf(j)) && (!locked[k] || val === 1)) locked[k] = val;
      }
    };
    points.forEach(
      (p) => lockBox(p.x - p.r, p.z - p.r, p.x + p.r, p.z + p.r, (x, z) => Math.hypot(x - p.x, z - p.z) <= p.r, 1)
    );
    segs.forEach(([
      a,
      b
    ]) => lockBox(
      Math.min(a.x, b.x) - 3.5,
      Math.min(a.z, b.z) - 3.5,
      Math.max(a.x, b.x) + 3.5,
      Math.max(a.z, b.z) + 3.5,
      (x, z) => distSeg(x, z, a, b) <= 3.2,
      2
    ));
    // Jarak Manhattan (kolom) ke area terkunci: membatasi tinggi/dalam medan di sekitarnya.
    const D = new Uint16Array(n).fill(65535);
    for (let k = 0; k < n; k += 1) if (locked[k]) D[k] = 0;
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (i > 0 && D[k - 1] + 1 < D[k]) D[k] = D[k - 1] + 1;
      if (j > 0 && D[k - nx] + 1 < D[k]) D[k] = D[k - nx] + 1;
    }
    for (let j = nz - 1; j >= 0; j -= 1) for (let i = nx - 1; i >= 0; i -= 1) {
      const k = j * nx + i;
      if (i < nx - 1 && D[k + 1] + 1 < D[k]) D[k] = D[k + 1] + 1;
      if (j < nz - 1 && D[k + nx] + 1 < D[k]) D[k] = D[k + nx] + 1;
    }
    // Puncak (bukit utama / kaldera) = titik terjauh dari semua area terkunci, tidak terlalu dekat tepi.
    let peakK = 0; let best = -1;
    for (let k = 0; k < n; k += 1) if (valid[k] && E[k] < 0.6 && D[k] > best) { best = D[k]; peakK = k; }
    const seed = 1000 + id * 7919;
    const c = {
      N1: makeNoise(seed),
      N2: makeNoise(seed + 77),
      N3: makeNoise(seed + 151),
      peak: { x: cxOf(peakK % nx), z: czOf(Math.floor(peakK / nx)) }
    };
    const raw = RAW[biome.key];
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (!valid[k] || locked[k]) { H[k] = 0; continue; }
      let v = raw(cxOf(i), czOf(j), c);
      if (v < 0) v *= smooth(0.86, 0.72, E[k]); // tidak ada air di dekat pantai
      else v *= smooth(BEACH_E + 0.005, 0.7, E[k]); // bukit melandai ke pantai
      v = Math.max(-D[k], Math.min(D[k], v, 60));
      H[k] = Math.max(-6, v);
    }
    // Lereng paling curam 1 m per kolom (dua lintasan transformasi jarak min-plus, dua arah).
    const relax = () => {
      for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
        const k = j * nx + i;
        if (!valid[k]) continue;
        if (i > 0 && valid[k - 1] && H[k - 1] + 1 < H[k]) H[k] = H[k - 1] + 1;
        if (j > 0 && valid[k - nx] && H[k - nx] + 1 < H[k]) H[k] = H[k - nx] + 1;
        if (i > 0 && valid[k - 1] && H[k - 1] - 1 > H[k]) H[k] = H[k - 1] - 1;
        if (j > 0 && valid[k - nx] && H[k - nx] - 1 > H[k]) H[k] = H[k - nx] - 1;
      }
      for (let j = nz - 1; j >= 0; j -= 1) for (let i = nx - 1; i >= 0; i -= 1) {
        const k = j * nx + i;
        if (!valid[k]) continue;
        if (i < nx - 1 && valid[k + 1] && H[k + 1] + 1 < H[k]) H[k] = H[k + 1] + 1;
        if (j < nz - 1 && valid[k + nx] && H[k + nx] + 1 < H[k]) H[k] = H[k + nx] + 1;
        if (i < nx - 1 && valid[k + 1] && H[k + 1] - 1 > H[k]) H[k] = H[k + 1] - 1;
        if (j < nz - 1 && valid[k + nx] && H[k + nx] - 1 > H[k]) H[k] = H[k + nx] - 1;
      }
    };
    relax();
    for (let k = 0; k < n; k += 1) if (locked[k]) H[k] = 0; // area terkunci selalu tepat 0

    // ---- Tinggi sudut (vertex): 0 bila menyentuh area terkunci, selain itu rata-rata kolom sekitarnya ----
    const vw = nx + 1; const vh = nz + 1;
    const V = new Float32Array(vw * vh).fill(NaN);
    for (let j = 0; j < vh; j += 1) for (let i = 0; i < vw; i += 1) {
      let s = 0; let cnt = 0; let lock = false;
      for (let dj = -1; dj <= 0; dj += 1) for (let di = -1; di <= 0; di += 1) {
        const ci = i + di; const cj = j + dj;
        if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) continue;
        const k = cj * nx + ci;
        if (!valid[k]) continue;
        if (locked[k]) lock = true;
        s += H[k]; cnt += 1;
      }
      if (cnt) V[j * vw + i] = lock ? 0 : s / cnt;
    }
    // Satu lintasan penghalusan (kesan bukit membulat), sudut terkunci tetap 0.
    const V2 = V.slice();
    for (let j = 1; j < vh - 1; j += 1) for (let i = 1; i < vw - 1; i += 1) {
      const q = j * vw + i;
      if (Number.isNaN(V[q]) || V[q] === 0) continue;
      const nb = [V[q - 1], V[q + 1], V[q - vw], V[q + vw]];
      if (nb.some((x) => Number.isNaN(x))) continue;
      V2[q] = V[q] * 0.5 + (nb[0] + nb[1] + nb[2] + nb[3]) * 0.125;
    }
    // Kemiringan per kolom (untuk warna tebing & penempatan tanaman).
    const S = new Float32Array(n);
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (!valid[k]) continue;
      const a = V2[j * vw + i]; const b = V2[j * vw + i + 1]; const cc = V2[(j + 1) * vw + i]; const d = V2[(j + 1) * vw + i + 1];
      S[k] = Math.hypot((b + d - a - cc) / (2 * BLOCK), (cc + d - a - b) / (2 * BLOCK));
    }

    const region = {
      id,
      biome,
      f,
      gx0,
      gz0,
      nx,
      nz,
      H,
      M: Mt,
      V: V2,
      S,
      valid,
      locked,
      minX: gx0 * BLOCK,
      maxX: gx1 * BLOCK,
      minZ: gz0 * BLOCK,
      maxZ: gz1 * BLOCK
    };
    // Musim: bahan berumput dicampur ke warna rumput musim pulau ini; bentuk medan tidak berubah.
    if (tint) {
      const tc = new THREE.Color(tint[0]);
      region.tops = colors.map((col, m) => (GRASSY.includes(m) ? col.clone().lerp(tc, tint[1]) : col));
    }

    // ---- Bahan permukaan ----
    const surf = SURFACE[biome.key];
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (!valid[k]) continue;
      const h = H[k];
      if (locked[k] === 3) { Mt[k] = M.pasir; continue; }
      const wet = (kk) => valid[kk] && H[kk] < 0;
      const shore = h >= 0
          && ((i > 0 && wet(k - 1))
              || (i < nx - 1 && wet(k + 1))
              || (j > 0 && wet(k - nx))
              || (j < nz - 1 && wet(k + nx)));
      Mt[k] = surf(h, {
        shore,
        d: Math.hypot(cxOf(i) - c.peak.x, czOf(j) - c.peak.z),
        patch: c.N3.fbm(cxOf(i) / 70, czOf(j) / 70)
      });
      if (locked[k] === 2 && Mt[k] === M.dasar) Mt[k] = M.tanah;
    }

    // ---- Kepingan arsip di puncak bukit tertinggi wilayah pos (menggantikan menara pandang 1.1) ----
    if (shard) {
      let top = -1; let topK = -1;
      for (let k = 0; k < n; k += 1) if (valid[k] && !locked[k] && E[k] < 0.75 && H[k] > top) { top = H[k]; topK = k; }
      if (topK >= 0) {
        const x = cxOf(topK % nx); const z = czOf(Math.floor(topK / nx));
        regions.push(region);
        shardSpots.push([x, heightAt(x, z) + 0.9, z, id]);
        return;
      }
    }
    regions.push(region);
  }

  // ---------- Mesh bongkah ----------
  function buildChunk(r, ci, cj) {
    const i0 = ci * CHUNK; const j0 = cj * CHUNK;
    const i1 = Math.min(r.nx, i0 + CHUNK); const j1 = Math.min(r.nz, j0 + CHUNK);
    const { V, M: Mt, valid, S, nx, nz, gx0, gz0, H } = r;
    const vw = nx + 1;
    const tops = r.tops || colors;
    const cw = i1 - i0 + 1; const ch = j1 - j0 + 1;
    const P = new Float32Array(cw * ch * 3); const N = new Float32Array(cw * ch * 3); const C = new Float32Array(cw * ch * 3); const U = new Float32Array(cw * ch * 2);
    const idxMap = new Int32Array(cw * ch).fill(-1);
    const tmp = new THREE.Color();
    let vc = 0;
    const Vat = (i, j) => {
      const v = V[Math.min(nz, Math.max(0, j)) * vw + Math.min(nx, Math.max(0, i))];
      return Number.isNaN(v) ? 0 : v;
    };
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
      const v = V[j * vw + i];
      if (Number.isNaN(v)) continue;
      const x = (gx0 + i) * BLOCK; const z = (gz0 + j) * BLOCK;
      P[vc * 3] = x; P[vc * 3 + 1] = v; P[vc * 3 + 2] = z;
      const gx = (Vat(
        i + 1,
        j
      ) - Vat(i - 1, j)) / (2 * BLOCK); const gz = (Vat(i, j + 1) - Vat(i, j - 1)) / (2 * BLOCK);
      const len = Math.hypot(gx, 1, gz);
      N[vc * 3] = -gx / len; N[vc * 3 + 1] = 1 / len; N[vc * 3 + 2] = -gz / len;
      // warna = rata-rata bahan kolom di sekitarnya; lereng curam bercampur batu tebing
      let r0 = 0; let g0 = 0; let b0 = 0; let cnt = 0; let steep = 0;
      for (let dj = -1; dj <= 0; dj += 1) for (let di = -1; di <= 0; di += 1) {
        const ci2 = i + di; const cj2 = j + dj;
        if (ci2 < 0 || cj2 < 0 || ci2 >= nx || cj2 >= nz) continue;
        const k = cj2 * nx + ci2;
        if (!valid[k]) continue;
        const col = tops[Mt[k]]; r0 += col.r; g0 += col.g; b0 += col.b; cnt += 1; steep = Math.max(steep, S[k]);
      }
      tmp.setRGB(r0 / cnt, g0 / cnt, b0 / cnt);
      const sk = smooth(0.42, 0.62, steep);
      if (sk > 0 && v > 0.5) tmp.lerp(rockCol, sk * 0.75);
      const hash = (((i * 73856093) ^ (j * 19349663)) >>> 0) / 4294967296;
      tmp.multiplyScalar(0.96 + hash * 0.07);
      C[vc * 3] = tmp.r; C[vc * 3 + 1] = tmp.g; C[vc * 3 + 2] = tmp.b;
      U[vc * 2] = x / 8; U[vc * 2 + 1] = z / 8;
      idxMap[(j - j0) * cw + (i - i0)] = vc;
      vc += 1;
    }
    const I = [];
    const WP = []; const WI = [];
    for (let j = j0; j < j1; j += 1) {
      for (let i = i0; i < i1; i += 1) {
        const k = j * nx + i;
        if (!valid[k]) continue;
        const a = idxMap[(j - j0) * cw + (i - i0)]; const b = idxMap[(j - j0) * cw + (i - i0 + 1)];
        const c = idxMap[(j - j0 + 1) * cw + (i - i0)]; const d = idxMap[(j - j0 + 1) * cw + (i - i0 + 1)];
        if (a < 0 || b < 0 || c < 0 || d < 0) continue;
        I.push(a, d, b, a, c, d); // diagonal a–d, sama dengan heightIn()
      }
      // Air: satu pita per baris kolom yang tergenang
      let i = i0;
      while (i < i1) {
        const k = j * nx + i;
        if (!valid[k] || H[k] >= 0) { i += 1; continue; }
        let e = i + 1;
        while (e < i1 && valid[j * nx + e] && H[j * nx + e] < 0) e += 1;
        const b = WP.length / 3; const x0 = (gx0 + i) * BLOCK - 0.6; const x1 = (gx0 + e) * BLOCK + 0.6; const z0 = (gz0 + j) * BLOCK - 0.6; const z1 = z0 + BLOCK + 1.2;
        WP.push(x0, WATER_Y, z0, x0, WATER_Y, z1, x1, WATER_Y, z1, x1, WATER_Y, z0);
        WI.push(b, b + 1, b + 2, b, b + 2, b + 3);
        i = e;
      }
    }
    const out = { cx: (gx0 + i0 + CHUNK / 2) * BLOCK, cz: (gz0 + j0 + CHUNK / 2) * BLOCK, mesh: null, water: null };
    if (I.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P.subarray(0, vc * 3), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(N.subarray(0, vc * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(C.subarray(0, vc * 3), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(U.subarray(0, vc * 2), 2));
      geo.setIndex(I);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.castShadow = quality === 'high';
      mesh.userData.terrain = true;
      group.add(mesh);
      pick.push(mesh);
      out.mesh = mesh;
    }
    if (WI.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(WP, 3));
      const nrm = new Float32Array(WP.length); for (let q = 1; q < nrm.length; q += 3) nrm[q] = 1;
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      geo.setIndex(WI);
      geo.computeBoundingSphere();
      const water = new THREE.Mesh(geo, waterMat);
      water.receiveShadow = true;
      water.renderOrder = 1;
      group.add(water);
      out.water = water;
    }
    return out;
  }

  function dispose(key) {
    const c = chunks.get(key);
    if (!c) return;
    [c.mesh, c.water].forEach((m) => {
      if (!m) return;
      group.remove(m);
      m.geometry.dispose();
      const p = pick.indexOf(m);
      if (p >= 0) pick.splice(p, 1);
    });
    chunks.delete(key);
  }

  function wanted(px, pz, rad) {
    const list = [];
    regions.forEach((r) => {
      if (px < r.minX - rad || px > r.maxX + rad || pz < r.minZ - rad || pz > r.maxZ + rad) return;
      const nci = Math.ceil(r.nx / CHUNK); const ncj = Math.ceil(r.nz / CHUNK);
      for (let cj = 0; cj < ncj; cj += 1) for (let ci = 0; ci < nci; ci += 1) {
        const x = (r.gx0 + ci * CHUNK + CHUNK / 2) * BLOCK; const z = (r.gz0 + cj * CHUNK + CHUNK / 2) * BLOCK;
        const d = Math.hypot(x - px, z - pz);
        if (d <= rad + CHUNK_M * 0.71) list.push({ key: `${r.id}:${ci}:${cj}`, r, ci, cj, d });
      }
    });
    return list;
  }

  /** Muat bongkah di sekitar pemain (terdekat dulu, dibatasi waktu per bingkai) dan buang yang jauh. */
  let lastX = Infinity; let lastZ = Infinity; let pending = true;
  function update(px, pz, budgetMs = 3) {
    // Daftar bongkah hanya dihitung ulang bila pemain bergeser > 16 m atau masih ada yang belum dibangun.
    if (!pending && Math.hypot(px - lastX, pz - lastZ) < 16) return;
    lastX = px; lastZ = pz;
    chunks.forEach((c, key) => { if (Math.hypot(c.cx - px, c.cz - pz) > radius + CHUNK_M * 1.5) dispose(key); });
    const missing = wanted(px, pz, radius).filter((w) => !chunks.has(w.key)).sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    let built = 0;
    for (let q = 0; q < missing.length; q += 1) {
      const w = missing[q];
      chunks.set(w.key, buildChunk(w.r, w.ci, w.cj));
      built += 1;
      if (performance.now() - t0 > budgetMs) break;
    }
    pending = built < missing.length;
  }

  /** Bangun langsung bongkah di dekat titik (mis. tempat mendarat) agar tanah sudah ada saat tiba. */
  function prime(px, pz, rad = 110) {
    wanted(px, pz, rad).forEach((w) => { if (!chunks.has(w.key)) chunks.set(w.key, buildChunk(w.r, w.ci, w.cj)); });
    pending = true;
  }

  function setQuality(q) {
    if (q === quality) return;
    quality = q;
    radius = q === 'low' ? 250 : 360;
    [...chunks.keys()].forEach(dispose);
    pending = true;
  }

  // ---------- Gambar peta mini beresolusi tinggi (1 piksel = 1 kolom 2 m) ----------
  // Warna bahan + air bergradasi kedalaman + jalan setapak + bayangan bukit (cahaya dari barat laut) + garis kontur 4
  // m.
  const MAP_PATH = [233, 210, 155]; const MAP_PLAZA = [243, 228, 191];
  const MAP_SHALLOW = [127, 214, 236]; const MAP_DEEP = [47, 159, 200]; const MAP_ROCK = [154, 149, 138];
  function paintRegion(r) {
    if (r.map) return r.map;
    const { nx, nz, H, M: Mt, V, S, valid, locked } = r;
    const cv = document.createElement('canvas');
    cv.width = nx; cv.height = nz;
    const g = cv.getContext('2d');
    const img = g.createImageData(nx, nz);
    const d = img.data;
    const tops = (r.tops || colors).map((c) => [c.r * 255, c.g * 255, c.b * 255]);
    const vw = nx + 1;
    const lerp = (a, b, t) => a + (b - a) * t;
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      const k = j * nx + i;
      if (!valid[k]) continue;
      const h = H[k];
      let c;
      let shade = 1;
      if (h < 0) {
        const t = Math.min(1, -h / 4);
        c = [
          lerp(MAP_SHALLOW[0], MAP_DEEP[0], t),
          lerp(MAP_SHALLOW[1], MAP_DEEP[1], t),
          lerp(MAP_SHALLOW[2], MAP_DEEP[2], t)
        ];
      } else if (locked[k] === 2) c = MAP_PATH;
      else if (locked[k] === 1) c = MAP_PLAZA;
      else {
        const base = tops[Mt[k]];
        const sk = smooth(0.42, 0.62, S[k]) * 0.75;
        c = [lerp(base[0], MAP_ROCK[0], sk), lerp(base[1], MAP_ROCK[1], sk), lerp(base[2], MAP_ROCK[2], sk)];
        const a = V[j * vw + i]; const dd = V[(j + 1) * vw + i + 1];
        if (!Number.isNaN(a) && !Number.isNaN(dd)) shade += Math.max(-0.28, Math.min(0.22, (a - dd) * 0.16));
        const band = Math.floor(h / 4);
        if (h > 1
            && ((i > 0 && valid[k - 1] && Math.floor(H[k - 1] / 4) !== band)
                || (j > 0 && valid[k - nx] && Math.floor(H[k - nx] / 4) !== band))) shade *= 0.86;
      }
      shade *= 0.97 + ((((i * 73856093) ^ (j * 19349663)) >>> 0) / 4294967296) * 0.06;
      const p = k * 4;
      d[p] = Math.min(
        255,
        c[0] * shade
      ); d[p + 1] = Math.min(255, c[1] * shade); d[p + 2] = Math.min(255, c[2] * shade); d[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    r.map = cv;
    return cv;
  }
  /** Lapisan peta mini per wilayah (meter dunia). Paling banyak `budget` wilayah baru dilukis per panggilan. */
  function mapLayers(budget = 1) {
    const out = [];
    regions.forEach((r) => {
      if (!r.map) { if (budget <= 0) return; budget -= 1; paintRegion(r); }
      out.push({ id: r.id, canvas: r.map, x: r.minX, z: r.minZ, w: r.nx * BLOCK, h: r.nz * BLOCK });
    });
    return out;
  }

  return {
    group,
    heightAt,
    surface,
    addRegion,
    mapLayers,
    update,
    prime,
    setQuality,
    shardSpots,
    biomeOf: (id) => BIOMES[id] || null,
    get radius() { return radius; },
    get pickables() { return pick; },
    set visible(v) { group.visible = v; }
  };
}
