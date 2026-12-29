// paddingModel.js v2.0.0 — 정밀 3D 다운 패딩(겨울 패딩 점퍼) 절차적 모델링
// 누빔(Baffle) 로프트 몸통(깊은 봉제선 홈 + 부푼 배플) + 어깨 캡 + 입체 칼라/후드/털 트리밍 + 지퍼 이빨/슬라이더/당김줄
// + 스냅 플랩 + 입체 포켓 + 가슴 패치/와펜/등판 프린트 + 시보리 소매 + 변주 디테일
// 모든 파츠를 정점 색상 + UV(나일론 직조 범프/러프니스 텍스처용)로 구운 단일 지오메트리로 병합 → 패딩 1개 = 드로우콜 1개
import * as THREE from '../vendor/three.module.min.js';
import { COLOR_BY_ID, LENGTHS, QUILTS } from './gameShared.js';

const _c = new THREE.Color();

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const ACCENTS = ['#f2f2f2', '#d43b3b', '#2e6be6', '#f2c14a'];
const FURS = ['#d9d0be', '#b7a88f', '#7e6d57'];

function paletteFor(traits) {
  const col = COLOR_BY_ID[traits.color] || COLOR_BY_ID.black;
  const h1 = hashStr(traits.color + '|acc');
  const accent = ACCENTS[h1 % ACCENTS.length];
  const fur = FURS[hashStr(traits.color + '|fur') % FURS.length];
  const isDark = ['black', 'navy', 'charcoal', 'burgundy', 'olive', 'brown', 'red'].includes(traits.color);
  const zip = traits.zipper === 'silver' ? '#c9ced6' : traits.zipper === 'white' ? '#f0f0f0' : '#101114';
  const shell = new THREE.Color(col.hex);
  if (isDark) shell.lerp(new THREE.Color('#ffffff'), 0.055);
  return {
    shell,
    shellDark: shell.clone().multiplyScalar(0.68),
    shellLight: shell.clone().multiplyScalar(1.18),
    accent: new THREE.Color(accent),
    accentDark: new THREE.Color(accent).multiplyScalar(0.45),
    fur: new THREE.Color(fur),
    trim: new THREE.Color(isDark ? '#0c0d10' : '#d9d5cc'),
    zip: new THREE.Color(zip),
    metal: new THREE.Color('#b9c0ca'),
    isDark,
  };
}

// ---------- 지오메트리 병합 유틸 (정점 색상 + UV) ----------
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
  const uv = new Float32Array(vTotal * 2);
  const index = vTotal > 65535 ? new Uint32Array(iTotal) : new Uint16Array(iTotal);
  let vOff = 0, iOff = 0;
  for (const p of prepared) {
    const g = p.geo;
    const pa = g.attributes.position.array;
    position.set(pa, vOff * 3);
    normal.set(g.attributes.normal.array, vOff * 3);
    for (let i = 0; i < p.n; i++) {
      // 나일론 직조가 3D 전 표면에 균일하게 반복되도록 위치 기반 UV 생성
      uv[(vOff + i) * 2] = pa[i * 3] * 2.35 + pa[i * 3 + 2] * 0.6;
      uv[(vOff + i) * 2 + 1] = pa[i * 3 + 1] * 2.35 + pa[i * 3 + 2] * 0.6;
    }
    if (p.colors) color.set(p.colors, vOff * 3);
    else {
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
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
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
const hash3 = (x, y, z) => {
  let h = Math.imul(Math.round(x * 913) + 17, 374761393) ^ Math.imul(Math.round(y * 811) + 31, 668265263) ^ Math.imul(Math.round(z * 787) + 7, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------- 누빔 로프트 (몸통/소매 공통) ----------
// t: 0(밑단) → 1(어깨). t>0.78 구간은 어깨에서 목 쪽으로 오므라든다.
// 배플마다 [봉제선(움푹) → 부푼 가운데] 반복 + 봉제선 색을 어둡게 해 스티치 홈을 표현.
function buildLoft(opts) {
  const {
    height, baffles, segs = 16, twist = 0, color, colorsFn = null,
    wBottom, wShoulder, wNeck, dBottom, dShoulder, dNeck, boxN = 4.0,
    bulgeAmp = 0.085, seamGroove = 0.105, seamDark = 0.42, wrinkle = 0.035,
  } = opts;
  const rings = [];
  for (let b = 0; b < baffles; b++) {
    rings.push({ t: b / baffles, seam: true });
    rings.push({ t: (b + 0.5) / baffles, seam: false });
  }
  rings.push({ t: 1, seam: true });
  const R = segs;
  const count = rings.length * R + 2;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const idx = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const { t, seam } = rings[ri];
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
    // 첫/마지막 링은 밑단·목둘레 밴드처럼 살짝 조여짐
    const edge = (ri === 0 || ri === rings.length - 1);
    let bulge, seamT;
    if (seam) {
      bulge = edge ? 0.94 : 1 - seamGroove;
      seamT = edge ? 0.5 : 0.08;
    } else {
      bulge = 1 + bulgeAmp;
      seamT = 1;
    }
    const twistOff = twist * y;
    for (let si = 0; si < R; si++) {
      const th = (si / R) * Math.PI * 2 + twistOff;
      const [cx, cz] = superellipse(th, w * bulge, d * bulge, boxN);
      // 미세한 천 주름(정점 위치를 아주 살짝 흔들어 자연스러운 실루엣)
      const wr = (hash3(cx, y, cz) - 0.5) * wrinkle * (seam ? 0.4 : 1);
      const o = (ri * R + si) * 3;
      pos[o] = cx + (cx / (Math.abs(cx) + Math.abs(cz) + 0.01)) * wr;
      pos[o + 1] = y + wr * 0.5;
      pos[o + 2] = cz + (cz / (Math.abs(cx) + Math.abs(cz) + 0.01)) * wr;
      let c;
      if (colorsFn) c = colorsFn(seamT, t, seam, cx, y, cz);
      else {
        const shade = (1 - seamDark) + seamDark * Math.pow(seamT, 0.6);
        c = _c.copy(color).multiplyScalar(shade * (0.94 + 0.08 * t));
      }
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
  pos[botC * 3 + 1] = -height / 2 - 0.012; pos[topC * 3 + 1] = height / 2 + 0.006;
  for (const ci of [botC, topC]) {
    const c = _c.copy(color || new THREE.Color(0x222222)).multiplyScalar(ci === botC ? 0.34 : 0.42);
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

// 봉제선 스티치(가는 점선 띠) — 배플 경계에 살짝 도드라진 실밥 느낌의 얇은 띠
function stitchRing(parts, w, d, y, color, n = 3.8) {
  const segs = 20, R = 0.008;
  const g = new THREE.TorusGeometry(1, R, 4, segs);
  // 타원형 링으로 스케일: 토러스 반지름 1 → x=w/2, z=d/2, 그리고 수평으로 눕힘
  for (let i = 0; i < segs; i++) { /* geometry merged as ring */ }
  const geo = new THREE.TorusGeometry(0.5, 0.006, 4, 28);
  parts.push({ geo, color, matrix: mat4([0, y, 0], [Math.PI / 2, 0, 0], [w * 0.985, d * 0.985, 1]) });
}

// 스냅 버튼 (금속)
function snapButton(parts, x, y, z, pal, scale = 1) {
  const base = new THREE.CylinderGeometry(0.015 * scale, 0.017 * scale, 0.010 * scale, 10);
  parts.push({ geo: base, color: pal.metal.clone().multiplyScalar(0.56), matrix: mat4([x, y, z], [Math.PI / 2, 0, 0]) });
  const cap = new THREE.CylinderGeometry(0.0085 * scale, 0.0085 * scale, 0.014 * scale, 10);
  parts.push({ geo: cap, color: pal.metal.clone().multiplyScalar(0.92), matrix: mat4([x, y, z + 0.004], [Math.PI / 2, 0, 0]) });
}

// ---------- 정밀 패딩 지오메트리 생성 ----------
export function buildPaddingGeometry(traits, opts = {}) {
  const low = opts.lod === 'low';
  const pal = paletteFor(traits);
  const L = LENGTHS[traits.length] || LENGTHS.mid;
  const H = L.height;
  const Q = QUILTS[traits.quilt] || QUILTS.wide4;
  const baffles = Q.baffles;
  const twist = traits.quilt === 'diagonal' ? 1.28 : 0;
  const SEG = low ? 10 : 16;

  const wBottom = traits.length === 'long' ? 0.60 : traits.length === 'short' ? 0.54 : 0.57;
  const wShoulder = 0.63;
  const wNeck = 0.265;
  const dBottom = 0.35, dShoulder = 0.40, dNeck = 0.26;
  const frontZ = dBottom / 2;
  const shoulderY = H / 2 - 0.20;
  const parts = [];

  const shellShade = (seamT, t, seam) => {
    // 봉제선 홈은 짙게, 배플 가운데는 밝게 + 미세한 얼룩(나일론 광택 변화)
    let s = (1 - 0.34) + 0.34 * Math.pow(seamT, 0.55);
    s *= 0.94 + 0.1 * t;
    if (!seam) s *= 1 + 0.035 * Math.sin(t * 37.0);
    return _c.copy(pal.shell).multiplyScalar(s);
  };

  // 1) 누빔 몸통
  const bodyGeo = buildLoft({
    height: H, baffles, segs: SEG, twist,
    wBottom, wShoulder, wNeck, dBottom, dShoulder, dNeck, boxN: 2.7,
    bulgeAmp: 0.10, seamGroove: 0.12, seamDark: 0.42, wrinkle: 0.02,
    color: pal.shell, colorsFn: shellShade,
  });
  parts.push({ geo: bodyGeo, colors: bodyGeo.attributes.color.array });

  // 밑단 시보리 밴드
  const hem = new THREE.TorusGeometry(0.5, 0.012, 4, 24);
  parts.push({ geo: hem, color: pal.trim, matrix: mat4([0, -H / 2 + 0.012, 0], [Math.PI / 2, 0, 0], [wBottom * 0.97, dBottom * 0.97, 1]) });

  // 2) 입체 스탠드 칼라(목깃) — 겉면/안감/스티치
  const neckR = 0.118;
  const collarOuter = new THREE.CylinderGeometry(neckR * 0.92, neckR * 1.05, 0.105, 14, 1, true);
  parts.push({ geo: collarOuter, color: pal.shell.clone().multiplyScalar(0.9), matrix: mat4([0, H / 2 + 0.035, -0.005]) });
  const collarIn = new THREE.CylinderGeometry(neckR * 0.82, neckR * 0.9, 0.11, 14, 1, true);
  parts.push({ geo: collarIn, color: pal.trim, matrix: mat4([0, H / 2 + 0.04, -0.005]) });
  const collarRim = new THREE.TorusGeometry(neckR * 0.94, 0.017, 6, 18);
  parts.push({ geo: collarRim, color: pal.shell.clone().multiplyScalar(1.04), matrix: mat4([0, H / 2 + 0.088, -0.005], [Math.PI / 2, 0, 0]) });
  // 목 안쪽 어두운 속감
  const neckHole = new THREE.CircleGeometry(neckR * 0.84, 14);
  parts.push({ geo: neckHole, color: pal.trim.clone().multiplyScalar(0.5), matrix: mat4([0, H / 2 + 0.032, -0.005], [-Math.PI / 2, 0, 0]) });

  // 3) 하이넥 / 일반 후드 / 털 후드
  if (traits.hood === 'none') {
    const highNeck = new THREE.CylinderGeometry(neckR * 0.9, neckR * 1.08, 0.115, 14, 1, true);
    parts.push({ geo: highNeck, color: pal.shell.clone().multiplyScalar(0.86), matrix: mat4([0, H / 2 + 0.075, -0.006], [0.04, 0, 0]) });
    const topRim = new THREE.TorusGeometry(neckR * 0.9, 0.016, 6, 18);
    parts.push({ geo: topRim, color: pal.shell.clone().multiplyScalar(1.06), matrix: mat4([0, H / 2 + 0.133, -0.009], [Math.PI / 2, 0, 0]) });
  } else {
    // 후드 본체: 속이 빈 느낌의 둥근 돔(뒤로 젖혀진 후드)
    const hood = new THREE.SphereGeometry(0.205, 14, 10);
    hood.scale(1.08, 0.72, 0.86);
    parts.push({ geo: hood, color: pal.shell.clone().multiplyScalar(0.82), matrix: mat4([0, H / 2 + 0.03, -0.155], [-0.5, 0, 0]) });
    // 후드 주름(가운데 봉제선)
    const hoodSeam = new THREE.TorusGeometry(0.2, 0.008, 4, 16);
    parts.push({ geo: hoodSeam, color: pal.shell.clone().multiplyScalar(0.56), matrix: mat4([0, H / 2 + 0.035, -0.16], [0.1, 0, 0], [1.05, 0.72, 0.85]) });
    if (traits.hood === 'fur') {
      // 털 트리밍: 부드러운 볼륨의 털 다발(겹겹이 둥근 솜털 + 길쭉 털)
      const furRing = new THREE.TorusGeometry(0.172, 0.058, 7, 18);
      parts.push({ geo: furRing, color: pal.fur.clone().multiplyScalar(0.86), matrix: mat4([0, H / 2 + 0.07, -0.06], [Math.PI / 2 - 0.42, 0, 0], [1.12, 1, 0.98]) });
      const N = low ? 8 : 20;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const rx = Math.cos(a) * 0.185, rz = Math.sin(a) * 0.135;
        const y = H / 2 + 0.073 - Math.sin(a) * 0.04 + (i % 3 === 0 ? 0.034 : i % 3 === 1 ? -0.022 : 0.008);
        const sc = 0.82 + ((i * 37) % 11) / 22;
        const blob = new THREE.IcosahedronGeometry(0.04, 1);
        parts.push({
          geo: blob, color: pal.fur.clone().multiplyScalar(0.8 + ((i * 13) % 9) / 26),
          matrix: mat4([rx, y, -0.06 - rz * 0.88], [i * 0.7, i, i * 0.4], [sc * 1.15, sc * 0.92, sc * 1.0]),
        });
        if (i % 2 === 0) {
          const tuft = new THREE.ConeGeometry(0.022, 0.1, 5);
          parts.push({
            geo: tuft, color: pal.fur.clone().multiplyScalar(0.92 + ((i * 7) % 5) / 30),
            matrix: mat4([rx * 1.12, y + 0.01, -0.06 - rz * 0.98], [0.5 + Math.sin(a) * 0.6, i * 0.5, Math.cos(a) * 0.7], [1, 1, 1]),
          });
        }
      }
    }
  }

  // 4) 소매 2개 (몸통 어깨 안쪽에 자연스럽게 겹쳐 달라붙는 누빔 소매 + 시보리 + 변주)
  const sleeveLen = traits.length === 'short' ? 0.60 : traits.length === 'long' ? 0.70 : 0.66;
  const sleeveBaffles = low ? 3 : 4;
  for (const side of [-1, 1]) {
    const shoulder = [side * (wShoulder / 2 - 0.095), shoulderY, 0.0];
    const M = mat4(shoulder, [0.06, 0, side * 0.14]).multiply(mat4([0, -sleeveLen / 2 + 0.02, 0]));
    const sleeveGeo = buildLoft({
      height: sleeveLen, baffles: sleeveBaffles, segs: low ? 8 : 10, twist: 0,
      wBottom: 0.155, wShoulder: 0.215, wNeck: 0.19, dBottom: 0.155, dShoulder: 0.225, dNeck: 0.20,
      boxN: 2.5, bulgeAmp: 0.095, seamGroove: 0.11, seamDark: 0.38, wrinkle: 0.014,
      color: pal.shell, colorsFn: shellShade,
    });
    parts.push({ geo: sleeveGeo, colors: sleeveGeo.attributes.color.array, matrix: M });
    // 손목 시보리(니트 골지 + 3줄 요철)
    const cuffM = M.clone().multiply(mat4([0, -sleeveLen / 2 - 0.025, 0]));
    const cuff = new THREE.CylinderGeometry(0.072, 0.06, 0.09, 10, 1, false);
    parts.push({ geo: cuff, color: pal.trim, matrix: cuffM });
    for (const ry of [-0.028, 0, 0.028]) {
      const rib = new THREE.TorusGeometry(0.066 - (ry < 0 ? 0.004 : 0), 0.009, 4, 10);
      parts.push({ geo: rib, color: pal.trim.clone().multiplyScalar(1.75), matrix: cuffM.clone().multiply(mat4([0, ry, 0], [Math.PI / 2, 0, 0])) });
    }
    // 변주: 소매 완장
    if (traits.extra === 'armband' && side === 1) {
      const band = new THREE.CylinderGeometry(0.099, 0.104, 0.085, 10, 1, true);
      parts.push({ geo: band, color: pal.accent, matrix: M.clone().multiply(mat4([0, -sleeveLen * 0.32, 0])) });
      const stripe = new THREE.CylinderGeometry(0.1005, 0.1025, 0.024, 10, 1, true);
      parts.push({ geo: stripe, color: pal.accentDark, matrix: M.clone().multiply(mat4([0, -sleeveLen * 0.32, 0])) });
    }
    // 변주: 소매 키링 태그
    if (traits.extra === 'keyring' && side === -1) {
      const wr = new THREE.Vector3(0, -sleeveLen / 2 - 0.075, 0).applyMatrix4(M);
      const ring = new THREE.TorusGeometry(0.03, 0.008, 5, 12);
      parts.push({ geo: ring, color: pal.metal, matrix: mat4([wr.x, wr.y, wr.z + 0.04], [0.15, 0, 0]) });
      const tag = new THREE.BoxGeometry(0.062, 0.092, 0.016);
      parts.push({ geo: tag, color: pal.accent, matrix: mat4([wr.x, wr.y - 0.082, wr.z + 0.04], [0.12, 0.28, 0.12]) });
      const tagStripe = new THREE.BoxGeometry(0.062, 0.024, 0.018);
      parts.push({ geo: tagStripe, color: pal.accentDark, matrix: mat4([wr.x, wr.y - 0.062, wr.z + 0.042], [0.12, 0.28, 0.12]) });
    }
  }

  const surfZ = dBottom / 2 + 0.012;
  // 5) 앞면 중앙 지퍼 / 스냅 버튼 덮개 (플래킷 + 이빨 + 슬라이더 + 당김줄)
  const zipZ = surfZ - 0.006;
  const zipTop = H / 2 - 0.02, zipBot = -H / 2 + 0.03;
  if (traits.zipper === 'snapFlap') {
    const flap = new THREE.BoxGeometry(0.082, zipTop - zipBot, 0.056);
    parts.push({ geo: flap, color: pal.shell.clone().multiplyScalar(0.76), matrix: mat4([0, (zipTop + zipBot) / 2, zipZ + 0.002]) });
    // 덮개 좌우 스티치 라인
    for (const sx of [-0.038, 0.038]) {
      const line = new THREE.BoxGeometry(0.006, zipTop - zipBot - 0.03, 0.058);
      parts.push({ geo: line, color: pal.shell.clone().multiplyScalar(0.48), matrix: mat4([sx, (zipTop + zipBot) / 2, zipZ + 0.003]) });
    }
    const NS = low ? 3 : 5;
    for (let i = 0; i < NS; i++) {
      const y = zipBot + 0.1 + (i / (NS - 1)) * (zipTop - zipBot - 0.18);
      snapButton(parts, 0, y, zipZ + 0.036, pal);
    }
  } else {
    // 양쪽 플래킷(지퍼 천 테두리)
    for (const sx of [-0.036, 0.036]) {
      const pl = new THREE.BoxGeometry(0.028, zipTop - zipBot, 0.05);
      parts.push({ geo: pl, color: pal.shell.clone().multiplyScalar(0.72), matrix: mat4([sx, (zipTop + zipBot) / 2, zipZ - 0.002]) });
    }
    const zipGeo = new THREE.BoxGeometry(0.026, zipTop - zipBot, 0.05);
    parts.push({ geo: zipGeo, color: pal.zip.clone().multiplyScalar(0.86), matrix: mat4([0, (zipTop + zipBot) / 2, zipZ + 0.008]) });
    const NT = low ? 9 : 16;
    for (let i = 0; i < NT; i++) {
      const y = zipBot + 0.03 + (i / (NT - 1)) * (zipTop - zipBot - 0.06);
      const tooth = new THREE.BoxGeometry(0.032, 0.010, 0.048);
      parts.push({ geo: tooth, color: pal.zip.clone().multiplyScalar(i % 2 ? 0.74 : 1.18), matrix: mat4([0, y, zipZ + 0.014]) });
    }
    // 슬라이더 + 풀러(당김줄)
    const slider = new THREE.BoxGeometry(0.046, 0.058, 0.03);
    parts.push({ geo: slider, color: traits.zipper === 'silver' ? pal.metal : pal.shellLight.clone().multiplyScalar(0.5), matrix: mat4([0, zipTop - 0.02, zipZ + 0.045]) });
    const pullRing = new THREE.TorusGeometry(0.02, 0.006, 5, 12);
    parts.push({ geo: pullRing, color: traits.zipper === 'silver' ? pal.metal : pal.accent, matrix: mat4([0, zipTop - 0.078, zipZ + 0.05], [0, 0, 0]) });
    const pullCord = new THREE.CylinderGeometry(0.007, 0.007, 0.05, 5);
    parts.push({ geo: pullCord, color: pal.zip, matrix: mat4([0, zipTop - 0.04, zipZ + 0.048]) });
  }

  // 6) 양쪽 주머니 (입체 웰트 + 지퍼/덮개 + 스냅 + 그림자 홈)
  for (const side of [-1, 1]) {
    const py = -H / 2 + (traits.length === 'short' ? 0.17 : traits.length === 'long' ? 0.35 : 0.24);
    const px = side * 0.195;
    if (traits.pocket === 'zip') {
      const welt = new THREE.BoxGeometry(0.185, 0.048, 0.036);
      parts.push({ geo: welt, color: pal.shell.clone().multiplyScalar(0.66), matrix: mat4([px, py, surfZ - 0.006], [0, 0, side * -0.28]) });
      const zip = new THREE.BoxGeometry(0.145, 0.016, 0.05);
      parts.push({ geo: zip, color: (traits.zipper === 'silver' || traits.zipper === 'white') ? pal.zip : pal.shellLight.clone().multiplyScalar(0.42), matrix: mat4([px, py, surfZ + 0.004], [0, 0, side * -0.28]) });
      for (let k = -2; k <= 2; k++) {
        const tooth = new THREE.BoxGeometry(0.026, 0.009, 0.054);
        parts.push({ geo: tooth, color: pal.zip.clone().multiplyScalar(k % 2 ? 1.15 : 0.82), matrix: mat4([px + side * k * 0.028 * -0.96, py + k * 0.0086 * side * -1, surfZ + 0.005], [0, 0, side * -0.28]) });
      }
      const pPull = new THREE.BoxGeometry(0.02, 0.052, 0.018);
      parts.push({ geo: pPull, color: pal.metal, matrix: mat4([px + side * -0.1, py + 0.03, surfZ + 0.02], [0, 0, side * -0.28]) });
    } else {
      const flap = new THREE.BoxGeometry(0.165, 0.09, 0.05);
      parts.push({ geo: flap, color: pal.shell.clone().multiplyScalar(0.72), matrix: mat4([px, py + 0.01, surfZ - 0.004], [0.06, 0, side * -0.1]) });
      const shadow = new THREE.BoxGeometry(0.184, 0.012, 0.054);
      parts.push({ geo: shadow, color: pal.shell.clone().multiplyScalar(0.44), matrix: mat4([px, py - 0.042, surfZ - 0.002], [0.06, 0, side * -0.1]) });
      snapButton(parts, px, py - 0.022, surfZ + 0.022, pal, 0.92);
    }
  }

  // 7) 가슴 로고/와펜 / 등판 프린트
  const chestY = H / 2 - (traits.length === 'short' ? 0.2 : 0.25);
  if (traits.logo === 'leftPatch') {
    const patch = new THREE.BoxGeometry(0.112, 0.078, 0.024);
    parts.push({ geo: patch, color: pal.accent, matrix: mat4([0.16, chestY, surfZ + 0.002]) });
    const inner = new THREE.BoxGeometry(0.066, 0.042, 0.028);
    parts.push({ geo: inner, color: pal.accentDark, matrix: mat4([0.16, chestY, surfZ + 0.004]) });
    // 테두리 스티치
    for (const [sx, sy, w, h] of [[0, 0.03, 0.09, 0.008], [0, -0.03, 0.09, 0.008], [0.045, 0, 0.008, 0.066], [-0.045, 0, 0.008, 0.066]]) {
      const st = new THREE.BoxGeometry(w, h, 0.027);
      parts.push({ geo: st, color: pal.accent.clone().multiplyScalar(0.62), matrix: mat4([0.16 + sx, chestY + sy, surfZ + 0.004]) });
    }
  } else if (traits.logo === 'rightCircle') {
    const outer = new THREE.CylinderGeometry(0.054, 0.054, 0.022, 14);
    parts.push({ geo: outer, color: pal.accent, matrix: mat4([-0.16, chestY, surfZ + 0.002], [Math.PI / 2, 0, 0]) });
    const mid = new THREE.CylinderGeometry(0.036, 0.036, 0.026, 12);
    parts.push({ geo: mid, color: pal.accentDark, matrix: mat4([-0.16, chestY, surfZ + 0.004], [Math.PI / 2, 0, 0]) });
    const dot = new THREE.CylinderGeometry(0.016, 0.016, 0.03, 10);
    parts.push({ geo: dot, color: pal.accent, matrix: mat4([-0.16, chestY, surfZ + 0.006], [Math.PI / 2, 0, 0]) });
  } else if (traits.logo === 'backPrint') {
    const print = new THREE.BoxGeometry(0.36, 0.29, 0.02);
    parts.push({ geo: print, color: pal.accent, matrix: mat4([0, 0.07, -surfZ - 0.004]) });
    const p2 = new THREE.BoxGeometry(0.24, 0.13, 0.024);
    parts.push({ geo: p2, color: pal.accentDark, matrix: mat4([0, 0.07, -surfZ - 0.006]) });
    const p3 = new THREE.BoxGeometry(0.1, 0.2, 0.026);
    parts.push({ geo: p3, color: pal.accentDark, matrix: mat4([0, 0.07, -surfZ - 0.008]) });
    const p4 = new THREE.BoxGeometry(0.13, 0.045, 0.028);
    parts.push({ geo: p4, color: pal.accent, matrix: mat4([0, 0.14, -surfZ - 0.01]) });
  }

  // 8) 변주: 가슴 스트링 (코드 + 토글 + 매듭)
  if (traits.extra === 'cord') {
    for (const side of [-1, 1]) {
      const cord = new THREE.CylinderGeometry(0.008, 0.008, 0.17, 6);
      parts.push({ geo: cord, color: pal.accent, matrix: mat4([side * 0.055, chestY - 0.05, surfZ + 0.022], [0.12, 0, side * 0.08]) });
      const tog = new THREE.CylinderGeometry(0.015, 0.015, 0.028, 8);
      parts.push({ geo: tog, color: pal.accentDark, matrix: mat4([side * 0.062, chestY - 0.14, surfZ + 0.03]) });
      const knot = new THREE.SphereGeometry(0.012, 6, 5);
      parts.push({ geo: knot, color: pal.accent, matrix: mat4([side * 0.055, chestY + 0.035, surfZ + 0.022]) });
    }
  }

  const geo = mergeIndexed(parts);
  for (const p of parts) { if (p.geo !== bodyGeo) { try { p.geo.dispose(); } catch (_) {} } }
  return geo;
}

// ---------- 나일론 직조 / 주름 범프·러프니스 텍스처 (공유) ----------
let _fabric = null;
function makeFabricTextures() {
  if (_fabric) return _fabric;
  const S = 256;
  const bc = document.createElement('canvas'); bc.width = bc.height = S;
  const bctx = bc.getContext('2d');
  bctx.fillStyle = '#808080'; bctx.fillRect(0, 0, S, S);
  // 미세한 대각선 직조(나일론 립스탑)
  for (let i = 0; i < S; i += 2) {
    bctx.strokeStyle = i % 4 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';
    bctx.beginPath(); bctx.moveTo(i, 0); bctx.lineTo(i + S, S); bctx.stroke();
    bctx.strokeStyle = i % 6 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    bctx.beginPath(); bctx.moveTo(i, 0); bctx.lineTo(i - S, S); bctx.stroke();
  }
  // 주름(저주파 밝기 흐름)
  for (let k = 0; k < 26; k++) {
    const x = Math.random() * S, y = Math.random() * S;
    const g = bctx.createRadialGradient(x, y, 0, x, y, 30 + Math.random() * 40);
    g.addColorStop(0, `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},0.10)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    bctx.fillStyle = g; bctx.fillRect(0, 0, S, S);
  }
  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;

  const rc = document.createElement('canvas'); rc.width = rc.height = S;
  const rctx = rc.getContext('2d');
  rctx.fillStyle = '#6f6f6f'; rctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const v = 90 + Math.floor(Math.random() * 70);
    rctx.fillStyle = `rgba(${v},${v},${v},0.18)`;
    rctx.fillRect(Math.random() * S, Math.random() * S, 3 + Math.random() * 14, 2);
  }
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    const g = rctx.createLinearGradient(x, y, x + 40, y + 14);
    g.addColorStop(0, 'rgba(40,40,40,0.28)'); g.addColorStop(1, 'rgba(160,160,160,0.22)');
    rctx.fillStyle = g; rctx.fillRect(x, y, 46, 10 + Math.random() * 10);
  }
  const rough = new THREE.CanvasTexture(rc);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.anisotropy = 4;
  _fabric = { bump, rough };
  return _fabric;
}

// 월드용(수백 메시 공유) — 가볍게: 정점 색상 + 환경광만 (모바일 60fps)
let _sharedMaterial = null;
export function createPaddingMaterial() {
  if (!_sharedMaterial) {
    _sharedMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.5, metalness: 0.08, envMapIntensity: 1.1,
    });
  }
  return _sharedMaterial;
}

// 검사/참고 사진용 고화질 — 나일론 직조 범프·러프니스 텍스처 포함
let _fabricMaterial = null;
export function createFabricMaterial() {
  if (!_fabricMaterial) {
    const f = makeFabricTextures();
    _fabricMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.56, metalness: 0.1, envMapIntensity: 1.0,
      bumpMap: f.bump, bumpScale: 0.5, roughnessMap: f.rough,
    });
  }
  return _fabricMaterial;
}

let _highlightMaterial = null;
export function createHighlightMaterial() {
  if (!_highlightMaterial) {
    _highlightMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.35, metalness: 0.15, envMapIntensity: 1.3,
      emissive: new THREE.Color(0xffa31a), emissiveIntensity: 0.42,
    });
  }
  return _highlightMaterial;
}

export function buildPaddingMesh(traits, material = createPaddingMaterial(), opts = {}) {
  const geo = buildPaddingGeometry(traits, opts);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = true;
  mesh.userData.isPadding = true;
  return mesh;
}

// ---------- 참고 사진(오프스크린 고화질 렌더) ----------
let _refRenderer = null;
let _refScene = null;
export function renderReferencePhoto(targetTraits) {
  let renderer = _refRenderer;
  if (!renderer) {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    } catch (e) { return null; }
    _refRenderer = renderer;
  }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x11141b, 1);

  if (!_refScene) {
    _refScene = new THREE.Scene();
    _refScene.background = new THREE.Color(0x11141b);
    _refScene.add(new THREE.HemisphereLight(0xffffff, 0x555a66, 1.45));
    const key = new THREE.DirectionalLight(0xfff3e2, 2.9); key.position.set(2.6, 3.4, 4.2); _refScene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc2ff, 2.0); rim.position.set(-3.2, 2.4, -3.2); _refScene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 1.1); fill.position.set(-2.4, 1.2, 3.2); _refScene.add(fill);
    const low = new THREE.DirectionalLight(0xffe6c0, 0.8); low.position.set(0.5, -1.5, 2.5); _refScene.add(low);
    // 스튜디오 바닥(부드러운 그림자 그라디언트)
    const fc = document.createElement('canvas'); fc.width = fc.height = 256;
    const fx = fc.getContext('2d');
    const g = fx.createRadialGradient(128, 128, 10, 128, 128, 128);
    g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.55, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    fx.fillStyle = g; fx.fillRect(0, 0, 256, 256);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.5, 40), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = -0.74; _refScene.add(shadow);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshStandardMaterial({ color: 0x1c212b, roughness: 0.82 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.745; _refScene.add(floor);
  }
  const scene = _refScene;
  const mesh = buildPaddingMesh(targetTraits, createFabricMaterial());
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

  const outW = 960, outH = 1160;
  const frontH = 700;
  const halfW = 476, halfH = outH - frontH - 8;
  const tanF = Math.tan((28 / 2) * Math.PI / 180);
  const distV = (h * 0.62 + 0.18) / tanF;
  const camY = 0.04;
  const front = shot(outW, frontH, [0, camY + 0.12, distV], [0, 0.0, 0], 28, 0);
  const back = shot(halfW, halfH, [0, camY + 0.12, distV], [0, 0.0, 0], 28, Math.PI);
  // 디테일 컷: 칼라·후드·가슴 로고·지퍼 클로즈업
  const detail = shot(halfW, halfH, [0.55, h * 0.34 + 0.05, 1.32], [0.0, h * 0.24, 0.02], 32, 0.28);

  const out = document.createElement('canvas');
  out.width = outW; out.height = outH;
  const ctx = out.getContext('2d');
  // 배경 그라디언트
  const bg = ctx.createLinearGradient(0, 0, 0, outH);
  bg.addColorStop(0, '#161b25'); bg.addColorStop(1, '#0d1016');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(front, 0, 0);
  ctx.drawImage(back, 0, frontH + 8);
  ctx.drawImage(detail, halfW + 8, frontH + 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, frontH + 4); ctx.lineTo(outW, frontH + 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(halfW + 4, frontH + 8); ctx.lineTo(halfW + 4, outH); ctx.stroke();
  const label = (text, x, y) => {
    ctx.font = 'bold 28px "Pretendard","Noto Sans KR",sans-serif';
    const tw = ctx.measureText(text).width + 28;
    ctx.fillStyle = 'rgba(8,10,14,0.82)';
    ctx.fillRect(x, y, tw, 44);
    ctx.fillStyle = '#f4f6fa';
    ctx.fillText(text, x + 14, y + 32);
  };
  label('앞면', 16, 14);
  label('뒷면', 16, frontH + 22);
  label('디테일', halfW + 24, frontH + 22);

  const url = out.toDataURL('image/png');
  scene.remove(mesh);
  mesh.geometry.dispose();
  return url;
}
