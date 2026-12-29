// paddingModel.js — 정밀 3D 패딩(다운 패딩 점퍼) 절차적 모델링
// 누빔(Baffle) 로프트 몸통 + 입체 칼라/후드/털 트리밍 + 지퍼/스냅 플랩 + 소매(누빔)+시보리 + 주머니 + 로고 + 변주 디테일
// 모든 파츠를 정점 색상(vertex color)으로 구운 단일 지오메트리로 병합 → 패딩 1개 = 드로우콜 1개
import * as THREE from '../vendor/three.module.min.js';
import { COLOR_BY_ID, LENGTHS, QUILTS } from './gameShared.js';

const _c = new THREE.Color();

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const ACCENTS = ['#f2f2f2', '#d43b3b', '#2e6be6', '#f2c14a'];
const FURS = ['#e9e2d4', '#cfc3ad', '#8d7c64'];

function paletteFor(traits) {
  const col = COLOR_BY_ID[traits.color] || COLOR_BY_ID.black;
  const accent = ACCENTS[hashStr(traits.color + '|acc') % ACCENTS.length];
  const fur = FURS[hashStr(traits.color + '|fur') % FURS.length];
  const isDark = ['black', 'navy', 'charcoal', 'burgundy', 'olive', 'brown', 'red'].includes(traits.color);
  const zip = traits.zipper === 'silver' ? '#c9ced6' : traits.zipper === 'white' ? '#ececec' : '#0f1012';
  return {
    shell: new THREE.Color(col.hex),
    shellDark: new THREE.Color(col.hex).multiplyScalar(0.72),
    shellLight: new THREE.Color(col.hex).multiplyScalar(1.14),
    accent: new THREE.Color(accent),
    accentDark: new THREE.Color(accent).multiplyScalar(0.5),
    fur: new THREE.Color(fur),
    trim: new THREE.Color(isDark ? '#0d0e10' : '#d9d5cc'),
    zip: new THREE.Color(zip),
    metal: new THREE.Color('#c9ced6'),
    isDark,
  };
}

// ---------- 지오메트리 병합 유틸 ----------
function mergeIndexed(parts) {
  let vTotal = 0, iTotal = 0;
  const prepared = [];
  for (const part of parts) {
    let g = part.geo;
    if (part.matrix) { g = g.clone(); g.applyMatrix4(part.matrix); }
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    const idx = g.index ? g.index.array : null;
    const iCount = idx ? idx.length : n;
    prepared.push({ ...part, geo: g, n, idx, iCount });
    vTotal += n; iTotal += iCount;
  }
  const position = new Float32Array(vTotal * 3);
  const normal = new Float32Array(vTotal * 3);
  const color = new Float32Array(vTotal * 3);
  const index = vTotal > 65535 ? new Uint32Array(iTotal) : new Uint16Array(iTotal);
  let vOff = 0, iOff = 0;
  for (const p of prepared) {
    const g = p.geo;
    position.set(g.attributes.position.array, vOff * 3);
    normal.set(g.attributes.normal.array, vOff * 3);
    if (p.colors) {
      color.set(p.colors, vOff * 3);
    } else {
      const c = p.color;
      for (let i = 0; i < p.n; i++) {
        color[(vOff + i) * 3] = c.r; color[(vOff + i) * 3 + 1] = c.g; color[(vOff + i) * 3 + 2] = c.b;
      }
    }
    if (p.idx) for (let i = 0; i < p.idx.length; i++) index[iOff + i] = p.idx[i] + vOff;
    else for (let i = 0; i < p.n; i++) index[iOff + i] = i + vOff;
    vOff += p.n; iOff += p.iCount;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setAttribute('color', new THREE.BufferAttribute(color, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

function mat4(pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ'));
  m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(scale[0], scale[1], scale[2]));
  return m;
}

// ---------- 둥근 사각 단면 (superellipse) ----------
function superellipse(th, w, d, n = 4) {
  const c = Math.cos(th), s = Math.sin(th);
  const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * (w / 2);
  const z = Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * (d / 2);
  return [x, z];
}
const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };

// ---------- 누빔 로프트 (몸통/소매 공통) ----------
// t: 0(밑단) → 1(어깨). t>0.78 구간은 어깨에서 목 쪽으로 오므라든다.
function buildLoft(opts) {
  const {
    height, baffles, segs = 20, sub = 3, twist = 0, color, colorsFn = null,
    wBottom, wShoulder, wNeck, dBottom, dShoulder, dNeck, boxN = 4.0, bulgeAmp = 0.055,
  } = opts;
  const rings = [];
  for (let b = 0; b < baffles; b++) for (let s = 0; s < sub; s++) rings.push((b + s / sub) / baffles);
  rings.push(1);
  const R = segs;
  const count = rings.length * R + 2;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const idx = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const t = rings[ri];
    const y = -height / 2 + t * height;
    let w, d;
    if (t <= 0.78) {
      const k = smooth(t / 0.78);
      w = wBottom + (wShoulder - wBottom) * k;
      d = dBottom + (dShoulder - dBottom) * k;
    } else {
      const k = smooth((t - 0.78) / 0.22);
      w = wShoulder + (wNeck - wShoulder) * k;
      d = dShoulder + (dNeck - dShoulder) * k;
    }
    let bulge, seamT = 0;
    if (ri === 0 || ri === rings.length - 1) {
      bulge = 0.97;
      seamT = 0.45;
    } else {
      const lf = (t * baffles) % 1;
      seamT = Math.pow(Math.sin(Math.PI * lf), 0.6); // 0(이음선) .. 1(가운데 부풀음)
      bulge = (1 - bulgeAmp) + bulgeAmp * seamT;
    }
    const twistOff = twist * y;
    for (let si = 0; si < R; si++) {
      const th = (si / R) * Math.PI * 2 + twistOff;
      const [cx, cz] = superellipse(th, w * bulge, d * bulge, boxN);
      const o = (ri * R + si) * 3;
      pos[o] = cx; pos[o + 1] = y; pos[o + 2] = cz;
      let c;
      if (colorsFn) c = colorsFn(cx, y, cz, seamT, t);
      else c = _c.copy(color).multiplyScalar(0.72 + 0.28 * Math.pow(seamT, 0.55));
      col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
    }
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let si = 0; si < R; si++) {
      const a = ri * R + si, b = ri * R + (si + 1) % R, c2 = (ri + 1) * R + si, d2 = (ri + 1) * R + (si + 1) % R;
      idx.push(a, d2, b, a, c2, d2);
    }
  }
  const botC = rings.length * R, topC = botC + 1;
  pos[botC * 3 + 1] = -height / 2; pos[topC * 3 + 1] = height / 2;
  for (const ci of [botC, topC]) {
    const c = _c.copy(color || new THREE.Color(0x222222)).multiplyScalar(ci === botC ? 0.42 : 0.5);
    col[ci * 3] = c.r; col[ci * 3 + 1] = c.g; col[ci * 3 + 2] = c.b;
  }
  const lastRing = (rings.length - 1) * R;
  for (let si = 0; si < R; si++) {
    const s2 = (si + 1) % R;
    idx.push(botC, si, s2);
    idx.push(topC, lastRing + s2, lastRing + si);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- 정밀 패딩 지오메트리 생성 ----------
export function buildPaddingGeometry(traits) {
  const pal = paletteFor(traits);
  const L = LENGTHS[traits.length] || LENGTHS.mid;
  const H = L.height;
  const Q = QUILTS[traits.quilt] || QUILTS.wide4;
  const baffles = Q.baffles;
  const twist = traits.quilt === 'diagonal' ? 1.35 : 0;

  // 몸통 치수 (전체 폭/깊이, 미터)
  const wBottom = traits.length === 'long' ? 0.64 : traits.length === 'short' ? 0.58 : 0.60;
  const wShoulder = 0.60;
  const wNeck = 0.27;
  const dBottom = 0.34, dShoulder = 0.36, dNeck = 0.24;
  const frontZ = dBottom / 2;   // 앞면 기준 z ≈ 0.17~0.18
  const shoulderY = H / 2 - 0.13;

  const parts = [];

  // 1) 누빔 몸통 (둥근 사각 단면 + 은은한 누빔 + 어깨→목 오므림)
  const bodyGeo = buildLoft({
    height: H, baffles, segs: 22, sub: 3, twist,
    wBottom, wShoulder, wNeck, dBottom, dShoulder, dNeck, boxN: 4.2, bulgeAmp: 0.055,
    color: pal.shell,
    colorsFn: (x, y, z, seamT, t) => {
      // 이음선 짙은 홈 + 위쪽 어깨 살짝 밝게 (부피감)
      let s = 0.7 + 0.3 * Math.pow(seamT, 0.6);
      s *= 0.93 + 0.09 * t;
      return _c.copy(pal.shell).multiplyScalar(s);
    },
  });
  parts.push({ geo: bodyGeo, colors: bodyGeo.attributes.color.array });

  // 2) 입체 칼라(목깃)
  const collar = new THREE.TorusGeometry(0.125, 0.055, 7, 20);
  collar.scale(1.05, 1.0, 1.0);
  parts.push({ geo: collar, color: pal.shell.clone().multiplyScalar(0.95), matrix: mat4([0, H / 2 + 0.005, 0.0], [Math.PI / 2, 0, 0]) });
  const collarIn = new THREE.TorusGeometry(0.088, 0.028, 6, 14);
  parts.push({ geo: collarIn, color: pal.trim, matrix: mat4([0, H / 2 + 0.045, -0.005], [Math.PI / 2, 0, 0]) });

  // 3) 하이넥(후드 없음) / 후드 / 털 후드
  if (traits.hood === 'none') {
    const highNeck = new THREE.CylinderGeometry(0.135, 0.152, 0.19, 16, 1, true);
    parts.push({ geo: highNeck, color: pal.shell.clone().multiplyScalar(0.88), matrix: mat4([0, H / 2 + 0.085, -0.005], [0.05, 0, 0]) });
    const rim = new THREE.TorusGeometry(0.138, 0.026, 6, 16);
    parts.push({ geo: rim, color: pal.shell.clone().multiplyScalar(1.04), matrix: mat4([0, H / 2 + 0.185, 0.0], [Math.PI / 2, 0, 0]) });
  } else {
    const hoodGeo = new THREE.SphereGeometry(0.2, 12, 9);
    hoodGeo.scale(1.06, 0.66, 0.82);
    parts.push({ geo: hoodGeo, color: pal.shell.clone().multiplyScalar(0.82), matrix: mat4([0, H / 2 + 0.035, -0.16], [-0.52, 0, 0]) });
    if (traits.hood === 'fur') {
      const furRing = new THREE.TorusGeometry(0.168, 0.052, 6, 16);
      parts.push({ geo: furRing, color: pal.fur, matrix: mat4([0, H / 2 + 0.075, -0.075], [Math.PI / 2 - 0.46, 0, 0], [1.1, 1, 0.95]) });
      const fluff = new THREE.IcosahedronGeometry(0.042, 0);
      const N = 14;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const rx = Math.cos(a) * 0.18, rz = Math.sin(a) * 0.13;
        const y = H / 2 + 0.075 - Math.sin(a) * 0.035 + (i % 2 ? 0.028 : -0.02);
        const sc = 0.85 + ((i * 37) % 10) / 20;
        parts.push({ geo: fluff.clone(), color: pal.fur.clone().multiplyScalar(0.84 + ((i * 13) % 7) / 30), matrix: mat4([rx, y, -0.075 - rz * 0.86], [i, i * 0.7, 0], [sc, sc, sc]) });
      }
    }
  }

  // 4) 소매 2개 (어깨 피벗 기준으로 아래로 늘어뜨림 + 손목 시보리)
  const sleeveLen = traits.length === 'short' ? 0.54 : 0.62;
  const sleeveBaffles = 4;
  for (const side of [-1, 1]) {
    const shoulder = [side * (wShoulder / 2 - 0.015), shoulderY, 0];
    const M = mat4(shoulder, [0.05, 0, side * 0.24]).multiply(mat4([0, -sleeveLen / 2, 0]));
    const sleeveGeo = buildLoft({
      height: sleeveLen, baffles: sleeveBaffles, segs: 12, sub: 2, twist: 0,
      wBottom: 0.145, wShoulder: 0.195, wNeck: 0.185, dBottom: 0.145, dShoulder: 0.195, dNeck: 0.185,
      boxN: 3.4, bulgeAmp: 0.06, color: pal.shell,
      colorsFn: (x, y, z, seamT) => _c.copy(pal.shell).multiplyScalar(0.7 + 0.3 * Math.pow(seamT, 0.6)),
    });
    parts.push({ geo: sleeveGeo, colors: sleeveGeo.attributes.color.array, matrix: M });
    // 손목 시보리
    const cuff = new THREE.CylinderGeometry(0.07, 0.058, 0.085, 10, 1, false);
    const cuffM = M.clone().multiply(mat4([0, -sleeveLen / 2 - 0.02, 0]));
    parts.push({ geo: cuff, color: pal.trim, matrix: cuffM });
    const rib = new THREE.TorusGeometry(0.063, 0.008, 5, 10);
    parts.push({ geo: rib, color: pal.trim.clone().multiplyScalar(1.7), matrix: cuffM.clone().multiply(mat4([0, 0.0, 0], [Math.PI / 2, 0, 0])) });
    // 변주: 소매 완장 / 소매 키링 태그
    if (traits.extra === 'armband' && side === 1) {
      const band = new THREE.CylinderGeometry(0.092, 0.098, 0.075, 10, 1, true);
      parts.push({ geo: band, color: pal.accent, matrix: M.clone().multiply(mat4([0, -sleeveLen * 0.34, 0])) });
    }
    if (traits.extra === 'keyring' && side === -1) {
      const wr = new THREE.Vector3(0, -sleeveLen / 2 - 0.06, 0).applyMatrix4(M);
      const ring = new THREE.TorusGeometry(0.03, 0.008, 5, 10);
      parts.push({ geo: ring, color: pal.metal, matrix: mat4([wr.x, wr.y, wr.z + 0.04], [0.2, 0, 0]) });
      const tag = new THREE.BoxGeometry(0.058, 0.085, 0.014);
      parts.push({ geo: tag, color: pal.accent, matrix: mat4([wr.x, wr.y - 0.075, wr.z + 0.04], [0.15, 0.25, 0.12]) });
      const tagStripe = new THREE.BoxGeometry(0.058, 0.022, 0.016);
      parts.push({ geo: tagStripe, color: pal.accentDark, matrix: mat4([wr.x, wr.y - 0.058, wr.z + 0.042], [0.15, 0.25, 0.12]) });
    }
  }

  // 5) 앞면 중앙 지퍼 / 스냅 버튼 덮개
  const zipZ = frontZ - 0.006;
  if (traits.zipper === 'snapFlap') {
    const flap = new THREE.BoxGeometry(0.085, H * 0.9, 0.065);
    parts.push({ geo: flap, color: pal.shell.clone().multiplyScalar(0.8), matrix: mat4([0, -H * 0.02, zipZ]) });
    const N = 6;
    for (let i = 0; i < N; i++) {
      const y = -H * 0.38 + (i / (N - 1)) * H * 0.76;
      const btn = new THREE.CylinderGeometry(0.02, 0.02, 0.016, 8);
      parts.push({ geo: btn, color: pal.metal, matrix: mat4([0, y, zipZ + 0.036], [Math.PI / 2, 0, 0]) });
    }
  } else {
    const zipGeo = new THREE.BoxGeometry(0.028, H * 0.9, 0.066);
    parts.push({ geo: zipGeo, color: pal.zip, matrix: mat4([0, -H * 0.02, zipZ]) });
    for (let i = 0; i < 8; i++) {
      const y = -H * 0.4 + (i / 7) * H * 0.78;
      const tooth = new THREE.BoxGeometry(0.036, 0.009, 0.07);
      parts.push({ geo: tooth, color: pal.zip.clone().multiplyScalar(i % 2 ? 0.78 : 1.15), matrix: mat4([0, y, zipZ + 0.002]) });
    }
    const slider = new THREE.BoxGeometry(0.036, 0.05, 0.022);
    parts.push({ geo: slider, color: traits.zipper === 'silver' ? pal.metal : pal.zip, matrix: mat4([0, H * 0.42, zipZ + 0.036]) });
    const pull = new THREE.BoxGeometry(0.02, 0.064, 0.009);
    parts.push({ geo: pull, color: traits.zipper === 'silver' ? pal.metal : pal.accent, matrix: mat4([0, H * 0.39, zipZ + 0.046], [0.2, 0, 0]) });
  }

  // 6) 양쪽 주머니
  for (const side of [-1, 1]) {
    const py = -H / 2 + (traits.length === 'short' ? 0.16 : traits.length === 'long' ? 0.34 : 0.23);
    const px = side * 0.175;
    if (traits.pocket === 'zip') {
      const pk = new THREE.BoxGeometry(0.16, 0.026, 0.05);
      parts.push({ geo: pk, color: (traits.zipper === 'silver' || traits.zipper === 'white') ? pal.zip : pal.shellDark, matrix: mat4([px, py, frontZ - 0.012], [0, 0, side * -0.3]) });
      const pPull = new THREE.BoxGeometry(0.018, 0.046, 0.016);
      parts.push({ geo: pPull, color: pal.metal, matrix: mat4([px + side * -0.07, py + 0.026, frontZ + 0.012], [0, 0, side * -0.3]) });
    } else {
      const flap = new THREE.BoxGeometry(0.16, 0.082, 0.05);
      parts.push({ geo: flap, color: pal.shell.clone().multiplyScalar(0.74), matrix: mat4([px, py, frontZ - 0.01], [0, 0, side * -0.1]) });
      const btn = new THREE.CylinderGeometry(0.015, 0.015, 0.014, 8);
      parts.push({ geo: btn, color: pal.metal, matrix: mat4([px, py - 0.014, frontZ + 0.016], [Math.PI / 2, 0, 0]) });
    }
  }

  // 7) 가슴 로고/와펜 / 등판 프린트
  const chestY = H / 2 - (traits.length === 'short' ? 0.2 : 0.25);
  if (traits.logo === 'leftPatch') {
    const patch = new THREE.BoxGeometry(0.105, 0.075, 0.026);
    parts.push({ geo: patch, color: pal.accent, matrix: mat4([0.155, chestY, frontZ + 0.004]) });
    const inner = new THREE.BoxGeometry(0.056, 0.036, 0.028);
    parts.push({ geo: inner, color: pal.accentDark, matrix: mat4([0.155, chestY, frontZ + 0.006]) });
  } else if (traits.logo === 'rightCircle') {
    const outer = new THREE.CylinderGeometry(0.05, 0.05, 0.024, 12);
    parts.push({ geo: outer, color: pal.accent, matrix: mat4([-0.155, chestY, frontZ + 0.004], [Math.PI / 2, 0, 0]) });
    const inner = new THREE.CylinderGeometry(0.026, 0.026, 0.028, 10);
    parts.push({ geo: inner, color: pal.accentDark, matrix: mat4([-0.155, chestY, frontZ + 0.006], [Math.PI / 2, 0, 0]) });
  } else if (traits.logo === 'backPrint') {
    const print = new THREE.BoxGeometry(0.34, 0.27, 0.022);
    parts.push({ geo: print, color: pal.accent, matrix: mat4([0, 0.06, -frontZ - 0.002]) });
    const p2 = new THREE.BoxGeometry(0.2, 0.11, 0.024);
    parts.push({ geo: p2, color: pal.accentDark, matrix: mat4([0, 0.06, -frontZ - 0.004]) });
    const p3 = new THREE.BoxGeometry(0.09, 0.19, 0.025);
    parts.push({ geo: p3, color: pal.accentDark, matrix: mat4([0, 0.06, -frontZ - 0.005]) });
  }

  // 8) 변주: 가슴 스트링 (코드 + 토글)
  if (traits.extra === 'cord') {
    for (const side of [-1, 1]) {
      const cord = new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6);
      parts.push({ geo: cord, color: pal.accent, matrix: mat4([side * 0.055, chestY - 0.03, frontZ + 0.03], [0.1, 0, side * 0.08]) });
      const tog = new THREE.CylinderGeometry(0.02, 0.02, 0.032, 6);
      parts.push({ geo: tog, color: pal.accentDark, matrix: mat4([side * 0.062, chestY - 0.115, frontZ + 0.038]) });
    }
  }

  const geo = mergeIndexed(parts);
  for (const p of parts) { try { p.geo.dispose(); } catch (_) {} }
  return geo;
}

let _sharedMaterial = null;
export function createPaddingMaterial() {
  if (!_sharedMaterial) {
    _sharedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.08, envMapIntensity: 0.85 });
  }
  return _sharedMaterial;
}

export function buildPaddingMesh(traits, material = createPaddingMaterial()) {
  const geo = buildPaddingGeometry(traits);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = true;
  mesh.userData.isPadding = true;
  return mesh;
}

// ---------- 참고 사진(오프스크린 렌더) ----------
// WebGL 컨텍스트를 아끼기 위해 페이지당 오프스크린 렌더러 1개를 재사용한다.
let _refRenderer = null;
let _refScene = null;
let _refFloorAdded = false;
// 진짜 동현의 패딩을 앞면(크게) + 뒷면 + 디테일 3컷으로 렌더해 하나의 세로형 고화질 사진으로 합성
export function renderReferencePhoto(targetTraits) {
  let renderer = _refRenderer;
  if (!renderer) {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    } catch (e) {
      return null;
    }
    _refRenderer = renderer;
  }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x12151c, 1);

  if (!_refScene) {
    _refScene = new THREE.Scene();
    _refScene.background = new THREE.Color(0x12151c);
    _refScene.add(new THREE.HemisphereLight(0xffffff, 0x555a66, 1.55));
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(2.5, 3, 4); _refScene.add(key);
    const rim = new THREE.DirectionalLight(0x8fb4ff, 1.7); rim.position.set(-3, 2, -3); _refScene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 1.0); fill.position.set(-2, 1, 3); _refScene.add(fill);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.0, 40), new THREE.MeshStandardMaterial({ color: 0x1d212a, roughness: 0.85 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.72; _refScene.add(floor);
    _refFloorAdded = true;
  }
  const scene = _refScene;

  const mesh = buildPaddingMesh(targetTraits);
  scene.add(mesh);

  const L = LENGTHS[targetTraits.length] || LENGTHS.mid;
  const h = L.height;
  const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 30);

  function shot(w, hpx, camPos, lookAt, fov = 28, rotY = 0) {
    renderer.setSize(w, hpx, false);
    cam.fov = fov; cam.aspect = w / hpx;
    cam.position.set(camPos[0], camPos[1], camPos[2]);
    cam.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    cam.updateProjectionMatrix();
    mesh.rotation.y = rotY;
    renderer.render(scene, cam);
    const c = document.createElement('canvas');
    c.width = w; c.height = hpx;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0, w, hpx);
    return c;
  }

  const outW = 720, outH = 860;
  const frontH = 500;
  const halfW = 356, halfH = outH - frontH - 8;
  const tanF = Math.tan((28 / 2) * Math.PI / 180);
  const distV = (h * 0.64 + 0.16) / tanF; // 세로에 꽉 차게
  const camY = 0.02;
  const front = shot(outW, frontH, [0, camY + 0.12, distV], [0, 0.0, 0], 28, 0);
  const back = shot(halfW, halfH, [0, camY + 0.12, distV], [0, 0.0, 0], 28, Math.PI);
  const detail = shot(halfW, halfH, [0.62, h * 0.36, 1.05], [0.02, h * 0.24, 0.05], 32, 0);

  const out = document.createElement('canvas');
  out.width = outW; out.height = outH;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#12151c'; ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(front, 0, 0);
  ctx.drawImage(back, 0, frontH + 8);
  ctx.drawImage(detail, halfW + 8, frontH + 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, frontH + 4); ctx.lineTo(outW, frontH + 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(halfW + 4, frontH + 8); ctx.lineTo(halfW + 4, outH); ctx.stroke();
  const label = (text, x, y) => {
    ctx.font = 'bold 26px "Pretendard","Noto Sans KR",sans-serif';
    const tw = ctx.measureText(text).width + 26;
    ctx.fillStyle = 'rgba(8,10,14,0.8)';
    ctx.fillRect(x, y, tw, 42);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x + 13, y + 31);
  };
  label('앞면', 16, 14);
  label('뒷면', 16, frontH + 22);
  label('디테일', halfW + 24, frontH + 22);

  const url = out.toDataURL('image/png');
  scene.remove(mesh);
  mesh.geometry.dispose();
  return url;
}
