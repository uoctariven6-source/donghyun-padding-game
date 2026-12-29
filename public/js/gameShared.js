// gameShared.js — 서버(Node)와 클라이언트(브라우저)가 함께 쓰는 순수 ESM 모듈 (v2.1.0)
// 강당/감옥/VIP/산더미 좌표 상수 + 800개 패딩 결정적 생성기 + 실제 물리 시뮬레이션(쌓기·무너짐)
// 서버와 클라이언트가 완전히 같은 규칙(이동·등반·집기 판정·감옥)을 쓰도록 여기서 공유한다.

export const VERSION = '2.1.0';

// 강당(체육관) 내부 좌표계: x 좌우(-14..14), z 앞뒤(-22..22), y 위(0..11)
export const HALL = { minX: -14, maxX: 14, minZ: -22, maxZ: 22, height: 11 };
// 강당 왼쪽 뒤편 철창 감옥
export const JAIL = { minX: -13.2, maxX: -8.2, minZ: 13, maxZ: 18.5, height: 3.1, ceil: 3.2 };
export const JAIL_INNER_MARGIN = 0.46; // 감옥 안 이동 여유(클라·서버 동일)
// 감옥 바로 옆 VIP 룸 (강당 왼쪽 뒤편)
export const VIP = {
  minX: -7.6, maxX: -1.8, minZ: 13.2, maxZ: 19.8,
  floorY: 0.36,          // 살짝 높은 데크
  wallHeight: 3.4,
  doorX: -2.7, doorZ: 13.2, doorHalf: 0.62,
  bed: { x: -5.7, z: 17.0, w: 1.55, l: 2.1, topY: 0.92 },   // 침대(머리: 남쪽 z+)
  sofa: { x: -2.95, z: 17.5, w: 1.95, d: 0.95 },            // 소파(등받이: 남쪽 z+, 창문 쪽 북쪽 -z)
};
// VIP 권한자 입구 앞(권한 없을 때 막히는 지점) 과 퇴장 지점
export const VIP_DOOR_OUT = { x: VIP.doorX, z: VIP.doorZ - 0.95 };
export const VIP_STAND = {
  bed: { x: -4.35, z: 16.15 },    // 침대에서 일어나면 서는 자리
  sofa: { x: -2.95, z: 16.15 },
};
// 강당 중앙 패딩 산더미
export const PILE = {
  x: 0, z: 0,
  radius: 5.9,       // 산더미가 퍼질 수 있는 바닥 반지름(근사)
  count: 800,
  buildRadius: 5.1,  // 쌓기 시작 시 뿌리는 반경
};

// 패딩 강체 근사: 눕혀진 패딩 = 타원체(반지름 r=0.42, 반두께 th=0.17)
export const PAD = {
  r: 0.42,           // 수평 반지름 (지름 0.84)
  th: 0.17,          // 반두께 (두께 0.34)
  mass: 1,
};

export const PLAYER = {
  radius: 0.36,
  eye: 1.62,
  speed: 3.9,
  reach: 2.85,       // 패딩 집기 사거리(가슴 기준)
  reachSlack: 0.65,  // 서버 집기 검증 여유 — 이동 중 클라 예측 위치와 서버 위치의 50ms 지연 흡수
  maxName: 12,
  halfThick: 0.17,
  jumpVel: 5.5,      // 점프 초기 상승 속도 (약 1.0m 도약)
  gravity: 15,
  stepUp: 0.40,      // 걸어서 바로 올라갈 수 있는 최대 단차
  climbSpeed: 2.6,   // 막힌 패딩 벽 앞에서 계속 밀면 기어오르는 속도(m/s) — 갇히는 일 없음
  footR: 0.16,
};

export const PLAYER_COLORS = [
  { name: '파랑', hex: '#3b82f6' },
  { name: '초록', hex: '#22c55e' },
  { name: '주황', hex: '#f97316' },
  { name: '보라', hex: '#a855f7' },
  { name: '분홍', hex: '#ec4899' },
  { name: '청록', hex: '#14b8a6' },
  { name: '노랑', hex: '#eab308' },
  { name: '빨강', hex: '#ef4444' },
];

// ---------- 패딩 특징 카탈로그 ----------
export const COLORS = [
  { id: 'black', name: '검정', hex: '#17191d' },
  { id: 'navy', name: '다크네이비', hex: '#1b2740' },
  { id: 'charcoal', name: '차콜', hex: '#3b3f45' },
  { id: 'khaki', name: '카키', hex: '#7b7257' },
  { id: 'burgundy', name: '버건디', hex: '#6a1f2b' },
  { id: 'white', name: '화이트', hex: '#e8e4da' },
  { id: 'beige', name: '베이지', hex: '#d3c5a9' },
  { id: 'olive', name: '올리브', hex: '#4c5836' },
  { id: 'gray', name: '그레이', hex: '#8b9097' },
  { id: 'brown', name: '브라운', hex: '#5c3f2c' },
  { id: 'sky', name: '스카이', hex: '#7ea8cc' },
  { id: 'red', name: '레드', hex: '#a52b25' },
];
export const COLOR_BY_ID = Object.fromEntries(COLORS.map((c) => [c.id, c]));

export const LENGTHS = {
  short: { name: '숏패딩', height: 0.74 },
  mid: { name: '미들 패딩', height: 0.98 },
  long: { name: '롱패딩', height: 1.26 },
};
export const HOODS = {
  none: { name: '하이넥 (후드 없음)' },
  hood: { name: '일반 후드' },
  fur: { name: '털 후드' },
};
export const LOGOS = {
  none: { name: '무지' },
  leftPatch: { name: '왼가슴 사각 패치' },
  rightCircle: { name: '오른가슴 원형 와펜' },
  backPrint: { name: '등판 대형 프린트' },
};
export const ZIPPERS = {
  silver: { name: '은색 지퍼' },
  matteBlack: { name: '검은 무광 지퍼' },
  white: { name: '흰색 배색 지퍼' },
  snapFlap: { name: '스냅 버튼 덮개' },
};
export const QUILTS = {
  wide4: { name: '넓은 4칸 누빔', baffles: 4 },
  tight7: { name: '촘촘한 7칸 누빔', baffles: 7 },
  diagonal: { name: '사선 퀼팅', baffles: 6 },
};
export const POCKETS = {
  zip: { name: '지퍼 포켓' },
  flap: { name: '플랩 포켓' },
};
export const EXTRAS = {
  none: { name: '없음' },
  keyring: { name: '소매 키링 태그' },
  armband: { name: '소매 완장' },
  cord: { name: '가슴 스트링' },
};

export const TRAIT_KEYS = ['color', 'length', 'hood', 'logo', 'zipper', 'quilt', 'pocket', 'extra'];
const MUTABLE = ['length', 'hood', 'logo', 'zipper', 'quilt', 'pocket', 'extra'];
const CATALOG = { length: LENGTHS, hood: HOODS, logo: LOGOS, zipper: ZIPPERS, quilt: QUILTS, pocket: POCKETS, extra: EXTRAS };

// ---------- 결정적 PRNG ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function traitsKey(t) {
  return [t.color, t.length, t.hood, t.logo, t.zipper, t.quilt, t.pocket, t.extra].join('|');
}

export function traitDiffCount(a, b) {
  let n = 0;
  for (const k of TRAIT_KEYS) if (a[k] !== b[k]) n++;
  return n;
}

export function describeTraits(t) {
  return [
    COLOR_BY_ID[t.color]?.name || t.color,
    LENGTHS[t.length]?.name,
    HOODS[t.hood]?.name,
    LOGOS[t.logo]?.name,
    ZIPPERS[t.zipper]?.name,
    QUILTS[t.quilt]?.name,
    POCKETS[t.pocket]?.name,
    EXTRAS[t.extra]?.name,
  ].join(' · ');
}

// ---------- 라운드 생성 (800개) ----------
export function generateRound(seed) {
  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  // 진짜 동현의 패딩: 반드시 검은색, 나머지 특징은 라운드마다 새로 뽑힘
  const target = {
    color: 'black',
    length: pick(['long', 'mid', 'short']),
    hood: pick(['fur', 'hood', 'none']),
    logo: pick(['leftPatch', 'rightCircle', 'backPrint']),
    zipper: pick(['silver', 'matteBlack', 'white', 'snapFlap']),
    quilt: pick(['wide4', 'tight7', 'diagonal']),
    pocket: pick(['zip', 'flap']),
    extra: pick(['keyring', 'armband', 'cord']),
  };

  const paddings = [];
  const used = new Set();
  const add = (traits, real = false, kind = 'normal') => {
    const key = traitsKey(traits);
    if (used.has(key)) return false;
    used.add(key);
    paddings.push({ id: paddings.length, code: 'P-' + String(paddings.length + 1).padStart(3, '0'), traits: { ...traits }, real, kind });
    return true;
  };
  add(target, true, 'real');

  const mutate = (base, dims) => {
    const t = { ...base };
    for (const d of dims) {
      const opts = Object.keys(CATALOG[d]).filter((v) => v !== base[d]);
      t[d] = pick(opts);
    }
    return t;
  };

  const shuffled = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  // 검은색 낚시 패딩 1: 1개 특징만 다른 것 (7개)
  for (const dim of MUTABLE) {
    for (let tries = 0; tries < 30; tries++) {
      const t = { ...target, [dim]: pick(Object.keys(CATALOG[dim]).filter((v) => v !== target[dim])) };
      if (add(t, false, 'decoy1')) break;
    }
  }
  // 검은색 낚시 패딩 2: 2개 특징만 다른 것 (8개)
  let guard = 0;
  let made = 0;
  while (made < 8 && guard++ < 400) {
    const dims = shuffled(MUTABLE).slice(0, 2);
    const t = mutate(target, dims);
    if (traitDiffCount(t, target) === 2 && add(t, false, 'decoy2')) made++;
  }
  // 검은색 일반 패딩 (진짜와 3개 이상 다른 것, 12개)
  guard = 0; made = 0;
  while (made < 12 && guard++ < 2000) {
    const dims = shuffled(MUTABLE).slice(0, 3);
    const t = mutate(target, dims);
    if (traitDiffCount(t, target) >= 3 && add(t, false, 'black-other')) made++;
  }
  // 나머지: 검은색이 아닌 다양한 색상 패딩
  const otherColors = COLORS.filter((c) => c.id !== 'black').map((c) => c.id);
  guard = 0;
  while (paddings.length < PILE.count && guard++ < 60000) {
    const t = {
      color: pick(otherColors),
      length: pick(Object.keys(LENGTHS)),
      hood: pick(Object.keys(HOODS)),
      logo: pick(Object.keys(LOGOS)),
      zipper: pick(Object.keys(ZIPPERS)),
      quilt: pick(Object.keys(QUILTS)),
      pocket: pick(Object.keys(POCKETS)),
      extra: pick(Object.keys(EXTRAS)),
    };
    add(t, false, 'colored');
  }
  guard = 0;
  while (paddings.length < PILE.count && guard++ < 80000) {
    const i = Math.floor(rnd() * paddings.length);
    const base = paddings[i].traits;
    const dim = pick(MUTABLE);
    const opts = Object.keys(CATALOG[dim]).filter((v) => v !== base[dim]);
    const t = { ...base, [dim]: pick(opts) };
    add(t, false, base.color === 'black' ? 'black-other' : 'colored');
  }

  // 셔플 (진짜 위치를 숨김)
  for (let i = paddings.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [paddings[i], paddings[j]] = [paddings[j], paddings[i]];
  }
  paddings.forEach((p, i) => { p.id = i; p.code = 'P-' + String(i + 1).padStart(3, '0'); });

  return { seed: seed >>> 0, target, paddings };
}

// =====================================================================================
// 물리: 눕혀진 패딩을 납작한 타원체(반지름 R, 반두께 TH)로 근사한 강체/더미 시뮬레이션
// 두 패딩의 접촉 조건(민코프스키 합): (d/(2R))² + (dy/(2TH))² <= 1
// 지지면 높이: 패딩 위에 중심이 놓일 때 restY = q.y + 2TH * sqrt(1 - (d/(2R))²)
// 플레이어가 밟는 표면 높이: top(d) = q.y + TH * sqrt(1 - (d/R)²)
// =====================================================================================
const TWO_R = PAD.r * 2;
const TWO_TH = PAD.th * 2;

export const PHYS = {
  gravity: 15,
  muStatic: 0.55,      // 정지 마찰(경사 약 29°까지 버팀)
  muKinetic: 0.38,     // 운동 마찰
  restitution: 0.10,   // 바운스
  sleepV: 0.07,        // 이 속도 이하 + 지지되면 잠듦
  lineDamp: 0.6,       // 공중 선형 감쇠(약간)
  maxSupFrac: 0.64,    // 지지로 인정하는 최대 수평 오프셋 (2R 대비) — 과도한 외팔(붕 뜬) 방지
  stiction: 0.28,      // 이 속도 미만 + 정지마찰 한계각 이하면 붙잡음 (0이면 끄기)
};

// 패딩 q가 (x,z) 지점에서 갖는 윗면 높이 (패딩을 밟는 표면)
export function padTopAt(q, x, z) {
  const dx = x - q.x, dz = z - q.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= PAD.r * PAD.r) return -Infinity;
  return q.y + PAD.th * Math.sqrt(1 - d2 / (PAD.r * PAD.r));
}

// x,z 지점 아래(높이 maxY 이하)에 있는 패딩들의 윗면 중 가장 높은 높이. 없으면 바닥 0.
export function surfaceBelow(pads, x, z, maxY = Infinity) {
  let best = 0;
  const rr = PAD.r * PAD.r;
  for (let i = 0; i < pads.length; i++) {
    const q = pads[i];
    if (q.state !== 'pile') continue;
    const dx = x - q.x, dz = z - q.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr) continue;
    const top = q.y + PAD.th * Math.sqrt(1 - d2 / rr);
    if (top <= maxY && top > best) best = top;
  }
  return best;
}

// x,z 지점에 있는 어떤 패딩이든 가장 높은 윗면 (발이 파고들지 못하게 막는 용도)
export function highestTopAt(pads, x, z) {
  let best = -Infinity;
  const rr = PAD.r * PAD.r;
  for (let i = 0; i < pads.length; i++) {
    const q = pads[i];
    if (q.state !== 'pile') continue;
    const dx = x - q.x, dz = z - q.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr) continue;
    const top = q.y + PAD.th * Math.sqrt(1 - d2 / rr);
    if (top > best) best = top;
  }
  return best;
}

// 바닥 기준 높이 (VIP 데크는 0.36m 높음)
export function groundBaseAt(x, z) {
  return insideVip(x, z, -0.04) ? VIP.floorY : 0;
}

// 플레이어가 x,z 에서 딛고 설 수 있는 지면 높이 (curY 기준 stepUp 까지 올라갈 수 있음)
export function getSurfaceHeightAt(pads, x, z, curY = 0, stepUp = PLAYER.stepUp) {
  return Math.max(groundBaseAt(x, z), surfaceBelow(pads, x, z, curY + stepUp));
}

// x,z 로 이동할 때 패딩 벽에 막히는가 (걸어서는 stepUp, 공중에서는 약간 여유 있게 올라탈 수 있음)
export function moveBlockedAt(pads, x, z, y, grounded) {
  const top = highestTopAt(pads, x, z);
  const limit = y + (grounded ? PLAYER.stepUp : 0.30) + 0.02;
  return top > limit;
}

// 경사(구배)로 기울어진 패딩 자세(yaw, lie, roll) 계산
function orientationFromSlope(yaw, gx, gz) {
  // uphill gradient (gx, gz): 윗면 법선 n = (-gx, 1, -gz)/|n|
  const nlen = Math.hypot(gx, 1, gz);
  const nx = -gx / nlen, ny = 1 / nlen, nz = -gz / nlen;
  // Ry(-yaw) * n
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  const ax = nx * c + nz * s;
  const az = -nx * s + nz * c;
  const ay = ny;
  const alpha = Math.atan2(ay, Math.max(0.2, -az)) * (az < 0 ? 1 : -1);
  const beta = -Math.atan2(ax, Math.max(0.2, Math.abs(az)));
  const clampT = (v) => Math.max(-0.22, Math.min(0.22, v));
  return { lie: -Math.PI / 2 + clampT(alpha), roll: clampT(beta) };
}

// ---------- 더미 시뮬레이터 (공간 그리드 포함) ----------
export class PileSim {
  constructor(pads = []) {
    this.pads = pads;          // [{ id, state:'pile'|'held'|'removed', x,y,z,vx,vy,vz }]
    this.byId = new Map(pads.map((p) => [p.id, p]));
    this.awake = new Set();
    this.cell = 1.0;
    this.grid = new Map();
    this.changed = new Set();
    this.lastGridCount = -1;
  }
  rebuildGrid() {
    this.grid.clear();
    const c = this.cell;
    for (const p of this.pads) {
      if (p.state !== 'pile') continue;
      const k = Math.floor(p.x / c) + ',' + Math.floor(p.z / c);
      let b = this.grid.get(k);
      if (!b) { b = []; this.grid.set(k, b); }
      b.push(p);
    }
  }
  neighbors(x, z, r, out = []) {
    out.length = 0;
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const b = this.grid.get(ix + ',' + iz);
      if (b) for (let i = 0; i < b.length; i++) out.push(b[i]);
    }
    return out;
  }
  wake(p) {
    if (!p || p.state !== 'pile') return false;
    if (p.asleep === false && this.awake.has(p.id)) return false;
    p.asleep = false;
    p._awakeTicks = 0;
    this.awake.add(p.id);
    return true;
  }
  wakeNear(x, y, z, radius = 1.1, minY = -Infinity, height = 2.4) {
    const r2 = radius * radius;
    let n = 0;
    for (const q of this.pads) {
      if (q.state !== 'pile') continue;
      const dx = q.x - x, dz = q.z - z;
      if (dx * dx + dz * dz > r2) continue;
      if (q.y < minY || q.y > y + height) continue;
      if (this.wake(q)) n++;
    }
    return n;
  }

  // 한 패딩을 물리 틱만큼 적분 (정적 더미 + 움직이는 패딩 모두와 상호작용)
  // 결정적 난수(패딩 id + 내부 카운터) — 서버/테스트 어디서 돌려도 같은 결과
  rand(p) {
    const s = (Math.imul(p.id + 1, 2654435761) + Math.imul(p._rc || 0, 40503)) >>> 0;
    p._rc = ((p._rc || 0) + 1) >>> 0;
    let t = (s ^ (s >>> 15)) * 2246822519 >>> 0;
    t = (t ^ (t >>> 13)) * 3266489917 >>> 0;
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
  }

  integrate(p, dt) {
    const neighbors = this._nb || (this._nb = []);
    p._awakeTicks = (p._awakeTicks || 0) + 1;
    p.vy -= PHYS.gravity * dt;
    const damp = Math.max(0, 1 - PHYS.lineDamp * 0.5 * dt);
    p.vx *= damp; p.vz *= damp;
    let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;

    // 1) 수평 분리: 같은 높이대의 다른 패딩과 겹치지 않게 밀어냄 (먼저 수평 보정)
    let latHit = false;
    this.neighbors(nx, nz, TWO_R + 0.06, neighbors);
    for (let i = 0; i < neighbors.length; i++) {
      const q = neighbors[i];
      if (q === p || q.state !== 'pile') continue;
      const dy = ny - q.y;
      if (Math.abs(dy) >= TWO_TH) continue;
      const dx = nx - q.x, dz = nz - q.z;
      const d2 = dx * dx + dz * dz;
      const req = TWO_R * Math.sqrt(Math.max(0, 1 - (dy * dy) / (TWO_TH * TWO_TH)));
      if (d2 >= req * req) continue;
      const d = Math.sqrt(d2);
      let px, pz;
      if (d > 1e-4) { px = (dx / d) * (req - d); pz = (dz / d) * (req - d); }
      else { const a = this.rand(p) * Math.PI * 2; px = Math.cos(a) * req; pz = Math.sin(a) * req; }
      const qAwake = (q.asleep === false && this.awake.has(q.id));
      const share = qAwake ? 0.5 : 1.0;
      latHit = true;
      nx += px * share; nz += pz * share;
      if (d > 1e-4) {
        const ux2 = dx / d, uz2 = dz / d;
        const vn = p.vx * ux2 + p.vz * uz2; // p가 q 쪽으로 파고드는 속도(음수)
        if (vn < 0) {
          if (vn < -0.55) {
            // 강한 충돌: 충격을 이웃 패딩에 전달하고 깨워 연쇄로 밀려나게 함
            const push = -vn * 0.62;
            q.vx -= ux2 * push; q.vz -= uz2 * push;
            if (!qAwake) this.wake(q);
            p.vx -= ux2 * vn * 0.95; p.vz -= uz2 * vn * 0.95;
            p.vx *= 0.82; p.vz *= 0.82;
          } else {
            p.vx -= ux2 * vn * 0.9; p.vz -= uz2 * vn * 0.9;
          }
        }
      }
      if (share < 1) {
        q.x -= px * (1 - share); q.z -= pz * (1 - share);
        this.changed.add(q.id);
      }
    }

    // 1.5) 경계 보정(강당 벽 / 감옥·VIP / 산더미 범위) — 지지면 탐색 전에 확정
    const limR = PILE.radius + 0.35;
    const rx = nx - PILE.x, rz = nz - PILE.z;
    const rd = Math.hypot(rx, rz);
    if (rd > limR) {
      const k = limR / rd;
      nx = PILE.x + rx * k; nz = PILE.z + rz * k;
      p.vx *= 0.3; p.vz *= 0.3;
    }
    if (nx < HALL.minX + 0.7) { nx = HALL.minX + 0.7; if (p.vx < 0) p.vx *= -0.15; }
    if (nx > HALL.maxX - 0.7) { nx = HALL.maxX - 0.7; if (p.vx > 0) p.vx *= -0.15; }
    if (nz < HALL.minZ + 0.7) { nz = HALL.minZ + 0.7; if (p.vz < 0) p.vz *= -0.15; }
    if (nz > HALL.maxZ - 0.7) { nz = HALL.maxZ - 0.7; if (p.vz > 0) p.vz *= -0.15; }
    for (const Z of [JAIL, VIP]) {
      if (nx > Z.minX - 0.3 && nx < Z.maxX + 0.3 && nz > Z.minZ - 0.3 && nz < Z.maxZ + 0.3) {
        const dL = Math.abs(nx - (Z.minX - 0.3)), dR = Math.abs((Z.maxX + 0.3) - nx);
        const dB = Math.abs(nz - (Z.minZ - 0.3)), dF = Math.abs((Z.maxZ + 0.3) - nz);
        const m = Math.min(dL, dR, dB, dF);
        if (m === dL) { nx = Z.minX - 0.3; p.vx = -Math.abs(p.vx) * 0.15; }
        else if (m === dR) { nx = Z.maxX + 0.3; p.vx = Math.abs(p.vx) * 0.15; }
        else if (m === dB) { nz = Z.minZ - 0.3; p.vz = -Math.abs(p.vz) * 0.15; }
        else { nz = Z.maxZ + 0.3; p.vz = Math.abs(p.vz) * 0.15; }
      }
    }

    // 2) 지지면 탐색: 아래에 있는 패딩 중 가장 높이 받쳐주는 것 (최종 nx,nz 기준)
    this.neighbors(nx, nz, TWO_R + 0.06, neighbors);
    let restY = PAD.th;
    let support = null;
    let supD = 0;
    for (let i = 0; i < neighbors.length; i++) {
      const q = neighbors[i];
      if (q === p || q.state !== 'pile') continue;
      if (q.y > ny + 0.02) continue;
      const dx = nx - q.x, dz = nz - q.z;
      const d2 = dx * dx + dz * dz;
      const msf = TWO_R * PHYS.maxSupFrac;
      if (d2 >= msf * msf) continue;
      const ry = q.y + TWO_TH * Math.sqrt(1 - d2 / (TWO_R * TWO_R));
      if (ry > restY) { restY = ry; support = q; supD = Math.sqrt(d2); }
    }

    // 3) 수직 충돌(지지면) + 바운스
    let grounded = false;
    if (ny <= restY + 1e-4) {
      const impact = -p.vy;
      ny = restY;
      grounded = true;
      if (impact > 0) {
        if (impact > 1.8) {
          p.vy = impact * PHYS.restitution;
          const r1 = this.rand(p), r2 = this.rand(p);
          p.vx += (r1 - 0.5) * impact * 0.07;
          p.vz += (r2 - 0.5) * impact * 0.07;
        } else p.vy = 0;
      }
    }

    // 4) 지지면 경사 미끄러짐 + 마찰
    if (grounded) {
      let slope = 0, ux = 0, uz = 0;
      if (support && supD > 0.015) {
        const qd = Math.min(0.999, supD / TWO_R);
        const sq = Math.sqrt(Math.max(1e-4, 1 - qd * qd));
        slope = (PAD.th * supD) / (2 * PAD.r * PAD.r * sq);
        ux = (nx - support.x) / supD; uz = (nz - support.z) / supD;
      }
      // 지지 패딩 자체도 기울어져 있으면(연쇄) 경사를 그대로 따라 흐름
      const speedNow = Math.hypot(p.vx, p.vz);
      if (PHYS.stiction > 0 && slope <= PHYS.muStatic && speedNow < PHYS.stiction) {
        // 정지 마찰이 버팀 (느리게 움직여도 경사가 한계각 이하면 곧 붙잡힘)
        p.vx *= 0.55; p.vz *= 0.55;
      } else if (slope > 0.02) {
        const at = PHYS.gravity * slope;
        p.vx += ux * at * dt; p.vz += uz * at * dt;
        const sp2 = Math.hypot(p.vx, p.vz);
        const f = PHYS.muKinetic * PHYS.gravity * dt;
        if (sp2 > 1e-6) { const k = Math.max(0, 1 - f / sp2); p.vx *= k; p.vz *= k; }
      } else {
        const speed = Math.hypot(p.vx, p.vz);
        const f = PHYS.muKinetic * PHYS.gravity * dt * 1.4;
        if (speed > 1e-6) { const k = Math.max(0, 1 - f / speed); p.vx *= k; p.vz *= k; }
      }
      // 이웃 패딩에 끼어 막힌 경우: 느린 속도는 끼임 마찰로 빠르게 멈춤
      if (latHit) {
        const sp3 = Math.hypot(p.vx, p.vz);
        if (sp3 < 0.7) { p.vx *= 0.72; p.vz *= 0.72; }
        else { p.vx *= 0.93; p.vz *= 0.93; }
      }
    }

    // 6) 잠자기 판정: 지지된 상태에서 거의 멈추면 정확히 지지면에 스냅 후 잠듦
    //    (아주 느리게 진동/미끄럼이 반복되면 일정 틱 후 확실히 멈춰 세운다)
    const sp = Math.hypot(p.vx, p.vz);
    let slept = false;
    if (grounded && sp < 0.32 && Math.abs(p.vy) < 0.08) p._still = (p._still || 0) + 1;
    else p._still = 0;
    if (grounded && ((sp < PHYS.sleepV && Math.abs(p.vy) < 0.08) || p._still >= 14 || p._awakeTicks > 150)) {
      p.vx = 0; p.vy = 0; p.vz = 0;
      ny = restY;
      p.asleep = true;
      p._still = 0;
      p._awakeTicks = 0;
      slept = true;
    }
    // 자세(기울기): 지지 패딩 위 경사에 맞춤
    p.y = ny; p.x = nx; p.z = nz;
    let gx = 0, gz = 0;
    if (support && supD > 0.015 && grounded) {
      const qd = Math.min(0.999, supD / TWO_R);
      const sq = Math.sqrt(Math.max(1e-4, 1 - qd * qd));
      const slope = (PAD.th * supD) / (2 * PAD.r * PAD.r * sq);
      gx = ((support.x - nx) / supD) * slope;
      gz = ((support.z - nz) / supD) * slope;
    }
    const o = orientationFromSlope(p.yaw, gx, gz);
    p.lie = o.lie; p.roll = o.roll;
    return slept;
  }

  // 실제 틱: 깨어 있는 패딩 모두 적분
  step(dt) {
    if (this.awake.size === 0) return 0;
    this.rebuildGrid();
    const ids = [...this.awake];
    let n = 0;
    const nb = [];
    for (const id of ids) {
      const p = this.byId.get(id);
      if (!p || p.state !== 'pile') { this.awake.delete(id); continue; }
      const ox = p.x, oy = p.y, oz = p.z;
      const slept = this.integrate(p, dt);
      this.changed.add(p.id);
      n++;
      if (slept) this.awake.delete(id);
      // 이 패딩이 움직였으면 그 위에 얹혀 있던 패딩도 깨워 따라 내려오게 함
      if (Math.abs(p.x - ox) > 0.006 || Math.abs(p.y - oy) > 0.006 || Math.abs(p.z - oz) > 0.006) {
        this.neighbors(p.x, p.z, 0.85, nb);
        for (let i = 0; i < nb.length; i++) {
          const q = nb[i];
          if (q === p || q.state !== 'pile') continue;
          const dy = q.y - p.y;
          if (dy > 0.05 && dy < 0.78) {
            const dx = q.x - p.x, dz = q.z - p.z;
            if (dx * dx + dz * dz < 0.78 * 0.78 && this.wake(q)) n++;
          }
        }
      }
    }
    return n;
  }

  // 패딩 제거 시: 그 패딩 위에 있던 패딩들(열)을 깨워 와르르 내려오게 함
  wakeAbove(pad, radius = 1.25, height = 3.0) {
    return this.wakeNear(pad.x, pad.y, pad.z, radius, pad.y - 0.1, height);
  }
}

// ---------- 라운드 시작용: 실제 물리로 산더미 쌓기 (결정적) ----------
// 패딩을 하나씩 아래에서 위로 떨어뜨려 기존 더미(정적)와 충돌·미끄러짐·마찰로 굳힌다.
// 결과: 모든 패딩이 바닥(또는 아래 패딩)에 실제로 접촉 지지된 진짜 산더미.
export function buildPile(seed, count = PILE.count) {
  const rnd = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const sim = new PileSim([]);
  const pads = sim.pads;
  const dt = 1 / 40;
  const nb = [];
  const R0 = PILE.buildRadius;
  const TWO_PI = Math.PI * 2;

  for (let i = 0; i < count; i++) {
    // 뿌리는 위치: 안쪽이 조금 더 촘촘하게 (자연스러운 원뿔형 산더미)
    const u = rnd();
    const ang = rnd() * TWO_PI;
    const rad = R0 * Math.pow(u, 0.58);
    const x = PILE.x + Math.cos(ang) * rad;
    const z = PILE.z + Math.sin(ang) * rad;
    // 이 지점에 이미 쌓인 더미의 꼭대기 위에서 살짝 떨어뜨림
    let topY = 0;
    const rr = PAD.r;
    for (let k = 0; k < pads.length; k++) {
      const q = pads[k];
      const dx = x - q.x, dz = z - q.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      const t = q.y + PAD.th * Math.sqrt(1 - d2 / (rr * rr));
      if (t > topY) topY = t;
    }
    const yaw = rnd() * TWO_PI;
    const p = {
      id: i, state: 'pile', x, y: topY + PAD.th + 0.35 + rnd() * 0.25, z,
      vx: 0, vy: 0, vz: 0, yaw, lie: -Math.PI / 2, roll: 0, asleep: false,
    };
    pads.push(p);
    sim.byId.set(p.id, p);
    // 이 패딩만 동적으로 시뮬레이션 (기존 더미는 정적)
    sim.rebuildGrid();
    for (let step = 0; step < 420; step++) {
      if (sim.integrate(p, dt)) break;
      sim.rebuildGrid();
    }
    if (!p.asleep) {
      // 아직 미세하게 움직이면 현재 위치의 지지면에 정확히 스냅해 멈춤
      let rest = PAD.th, bd = 0;
      const lim = TWO_R * PHYS.maxSupFrac;
      for (let k = 0; k < pads.length - 1; k++) {
        const q = pads[k];
        const dx = p.x - q.x, dz = p.z - q.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > lim * lim || q.y > p.y + 0.05) continue;
        const ry = q.y + TWO_TH * Math.sqrt(1 - d2 / (TWO_R * TWO_R));
        if (ry > rest) { rest = ry; bd = Math.sqrt(d2); }
      }
      p.y = rest;
      p.vx = p.vy = p.vz = 0; p.asleep = true;
    }
    // 이 패딩 추가 후 그리드 갱신은 다음 루프 시작에서 rebuildGrid 로 처리
  }
  sim.rebuildGrid();
  return pads.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, lie: p.lie, roll: p.roll }));
}

// ---------- 패딩 지지 검사(테스트/검증용) ----------
export function padSupportInfo(pads, i, tol = 0.03) {
  const p = pads[i];
  if (p.y <= PAD.th + tol) return { supported: true, on: 'floor' };
  for (let j = 0; j < pads.length; j++) {
    if (j === i) continue;
    const q = pads[j];
    const dx = p.x - q.x, dz = p.z - q.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= TWO_R * TWO_R) continue;
    const restY = q.y + TWO_TH * Math.sqrt(1 - d2 / (TWO_R * TWO_R));
    if (Math.abs(p.y - restY) <= tol && q.y < p.y) return { supported: true, on: j };
  }
  return { supported: false, on: null };
}

// ---------- 접촉 지지되지 않은(붕 뜬) 패딩 수 ----------
export function countFloating(pads, tol = 0.035) {
  let n = 0;
  for (let i = 0; i < pads.length; i++) if (!padSupportInfo(pads, i, tol).supported) n++;
  return n;
}

// ---------- 직접 묻힘 판정 (집을 수 있는지) ----------
// 바로 위에 다른 패딩이 얹혀 중심을 덮고 있으면 묻힌 것. (v2.1: 살짝 비껴 얹힌 패딩은 집을 수 있게 완화)
export function isPadCovered(pads, pad, tolY = 0.30, rad = 0.15) {
  const r2 = rad * rad;
  for (let i = 0; i < pads.length; i++) {
    const q = pads[i];
    if (q === pad || q.state !== 'pile') continue;
    if (q.y <= pad.y + tolY) continue;
    const dx = q.x - pad.x, dz = q.z - pad.z;
    if (dx * dx + dz * dz < r2) return true;
  }
  return false;
}

// ---------- 집기 도달 판정 (서버·클라 공용) ----------
// 플레이어 가슴 높이(발 y + 1.15)에서 패딩 타원체 표면까지의 최단 거리 근사
export function canReachPad(px, py, pz, pad, reach = PLAYER.reach) {
  const dx = pad.x - px, dz = pad.z - pz;
  const hd = Math.max(0, Math.hypot(dx, dz) - PAD.r);
  const chestY = py + 1.15;
  const vd = Math.max(0, Math.abs(pad.y - chestY) - 0.85);
  return Math.hypot(hd, vd) <= reach;
}

// ---------- 집기 가능 판정 (클라 조준 표시·서버 검증 100% 동일 규칙) ----------
export function canPickPad(pads, px, py, pz, pad, reach = PLAYER.reach) {
  if (!pad || pad.state !== 'pile') return false;
  if (isPadCovered(pads, pad)) return false;
  return canReachPad(px, py, pz, pad, reach);
}

// ---------- 이동 충돌(클라·서버 100% 동일) ----------
// 이전 위치(px,pz) → 목표(nx,nz) 로 한 번의 이동을 안전하게 보정한다.
// - 강당 벽: 사각형 안쪽으로 축별 클램핑(벽에 닿으면 미끄러짐)
// - 감옥: 갇힌 사람은 감옥 내부(동일 여백)로만, 밖의 사람은 감옥 통과 불가
// - VIP 룸: 권한자는 문을 통해 자유롭게, 비권한자는 완전 차단
export function resolveMove(prevX, prevZ, nx, nz, opts = {}) {
  const jailed = !!opts.jailed;
  const vipAllowed = !!opts.vipAllowed;
  const pad = PLAYER.radius; // 벽 여유
  let x = nx, z = nz;
  if (jailed) {
    // 감옥 내부: 축별 클램핑 → 벽에 닿으면 자연스럽게 미끄러짐
    x = clamp(x, JAIL.minX + JAIL_INNER_MARGIN, JAIL.maxX - JAIL_INNER_MARGIN);
    z = clamp(z, JAIL.minZ + JAIL_INNER_MARGIN, JAIL.maxZ - JAIL_INNER_MARGIN);
    return { x, z };
  }
  // 강당 외벽
  x = clamp(x, HALL.minX + 0.5, HALL.maxX - 0.5);
  z = clamp(z, HALL.minZ + 0.5, HALL.maxZ - 0.5);

  // 감옥(밖에서 진입 불가): 축별로 미끄러지게 처리
  const J = JAIL;
  if (x > J.minX - pad && x < J.maxX + pad && z > J.minZ - pad && z < J.maxZ + pad) {
    const fromInside = prevX > J.minX - pad && prevX < J.maxX + pad && prevZ > J.minZ - pad && prevZ < J.maxZ + pad;
    if (!fromInside) {
      // 진입한 축만 되돌림 → 벽을 따라 미끄러짐
      const prevInX = prevX > J.minX - pad && prevX < J.maxX + pad;
      const prevInZ = prevZ > J.minZ - pad && prevZ < J.maxZ + pad;
      if (!prevInX) {
        // x 로 들어온 것 → x 벽으로 밀어냄
        x = x < (J.minX + J.maxX) / 2 ? J.minX - pad : J.maxX + pad;
      } else if (!prevInZ) {
        z = z < (J.minZ + J.maxZ) / 2 ? J.minZ - pad : J.maxZ + pad;
      } else {
        x = prevX; z = prevZ;
      }
    }
  }

  // VIP 룸: 비권한자 완전 차단(축별 미끄러짐), 권한자는 자유 통행
  if (!vipAllowed) {
    const V = VIP;
    if (x > V.minX - pad && x < V.maxX + pad && z > V.minZ - pad && z < V.maxZ + pad) {
      const prevIn = prevX > V.minX - pad * 0.5 && prevX < V.maxX + pad * 0.5 && prevZ > V.minZ - pad * 0.5 && prevZ < V.maxZ + pad * 0.5;
      if (!prevIn) {
        const prevInX = prevX > V.minX - 0.1 && prevX < V.maxX + 0.1;
        const prevInZ = prevZ > V.minZ - 0.1 && prevZ < V.maxZ + 0.1;
        if (prevInZ && !prevInX) {
          x = x < (V.minX + V.maxX) / 2 ? V.minX - pad : V.maxX + pad;
        } else if (prevInX && !prevInZ) {
          z = z < (V.minZ + V.maxZ) / 2 ? V.minZ - pad : V.maxZ + pad;
        } else if (!prevInX && !prevInZ) {
          // 모서리로 접근: 더 가까운 변으로
          const dL = Math.abs(x - (V.minX - pad)), dR = Math.abs((V.maxX + pad) - x);
          const dB = Math.abs(z - (V.minZ - pad)), dF = Math.abs((V.maxZ + pad) - z);
          const m = Math.min(dL, dR, dB, dF);
          if (m === dL) x = V.minX - pad; else if (m === dR) x = V.maxX + pad;
          else if (m === dB) z = V.minZ - pad; else z = V.maxZ + pad;
        } else { x = prevX; z = prevZ; }
      } else {
        // 권한이 사라진 채 안에 있는 경우(서버가 퇴장시킴) → 밖으로
        x = prevX; z = prevZ;
      }
    }
  }
  return { x, z };
}

// ---------- 플레이어 한 스텝 (클라 예측·단위 테스트 공용) ----------
// st: { x, z, y, vy, grounded, climbing }  (그 밖의 필드는 건드리지 않는다)
// vx, vz: 이동 입력 벡터(크기 ≤ 1, 카메라 기준). dt: 초.
// opts.move: resolveMove 옵션 { jailed, vipAllowed }, opts.noPads: 감옥처럼 패딩을 무시할 때 true
// 규칙:
//  - 걸어서 stepUp 이하 단차는 바로 오르고, 그보다 높은 패딩 벽은 막히지만 '계속 밀면' climbSpeed 로 기어올라 넘는다 → 어디서도 갇히지 않는다
//  - 공중(점프)에서는 y+0.32 보다 높은 윗면으로는 수평 이동 불가(벽), 낮은 곳은 넘어간다
//  - 서 있는 동안에는 아래 표면 높이를 따라가고(≤stepUp 오르기, >0.38 떨어지면 낙하), 공중이면 포물선
// 반환: { moved, climbed }
export function stepPlayer(pads, st, vx, vz, dt, opts = {}) {
  const mag = Math.hypot(vx, vz);
  let moved = false, climbed = false;
  st.climbing = false;
  if (mag > 0.08) {
    const step = PLAYER.speed * dt * Math.min(1, mag);
    const wantX = st.x + (vx / mag) * step, wantZ = st.z + (vz / mag) * step;
    const res = resolveMove(st.x, st.z, wantX, wantZ, opts.move || {});
    let x = res.x, z = res.z;
    if (!opts.noPads && moveBlockedAt(pads, x, z, st.y, st.grounded)) {
      const wallTop = highestTopAt(pads, x, z);
      // 축별 미끄러짐 시도
      let sx = x, sz = z;
      if (!moveBlockedAt(pads, x, st.z, st.y, st.grounded)) sz = st.z;
      else if (!moveBlockedAt(pads, st.x, z, st.y, st.grounded)) sx = st.x;
      else { sx = st.x; sz = st.z; }
      const slideDist = Math.hypot(sx - st.x, sz - st.z);
      if (st.grounded && Number.isFinite(wallTop) && slideDist < step * 0.35) {
        // 벽을 정면으로 밀고 있다 → 기어오르기 (벽 꼭대기가 stepUp 안으로 들어오면 다음 스텝에 걸어 올라간다)
        const ny = Math.min(wallTop - PLAYER.stepUp + 0.02, st.y + PLAYER.climbSpeed * dt);
        if (ny > st.y + 1e-6) { st.y = ny; climbed = true; st.climbing = true; }
        x = st.x; z = st.z;
      } else { x = sx; z = sz; }
    }
    moved = Math.abs(x - st.x) > 1e-9 || Math.abs(z - st.z) > 1e-9;
    st.x = x; st.z = z;
  }
  // 수직: 지면(바닥·VIP 데크·패딩 윗면) 추적 / 공중 포물선
  const base = groundBaseAt(st.x, st.z);
  if (st.grounded) {
    if (!st.climbing) {
      const gh = Math.max(base, surfaceBelow(pads, st.x, st.z, st.y + PLAYER.stepUp));
      if (gh > st.y + 0.001) st.y = gh;
      else if (st.y - gh > 0.38) { st.grounded = false; st.vy = 0; }
      else st.y = gh;
    }
  }
  if (!st.grounded) {
    st.vy -= PLAYER.gravity * dt;
    st.y += st.vy * dt;
    const land = Math.max(base, surfaceBelow(pads, st.x, st.z, st.y + 0.34));
    if (st.vy <= 0 && st.y <= land) { st.y = land; st.vy = 0; st.grounded = true; }
    if (st.y > 7.0) { st.y = 7.0; if (st.vy > 0) st.vy = 0; }
  }
  return { moved, climbed };
}

// x,z 가 VIP 내부인가
export function insideVip(x, z, pad = 0) {
  return x > VIP.minX - pad && x < VIP.maxX + pad && z > VIP.minZ - pad && z < VIP.maxZ + pad;
}

// ---------- 라운드 배치(패딩 특징 + 물리 산더미 좌표) ----------
// 진짜 패딩은 처음부터 손이 닿는 바깥쪽 표면에 배치한다.
export function generateLayout(seed) {
  const data = generateRound(seed);
  const pos = buildPile(seed, PILE.count);
  const n = pos.length;

  // unavailable: 묻혀 있거나, 지지 않고, 높거나, 접근 불가한 것
  const idxArr = pos.map((_, i) => i);
  const eligible = [];
  for (const i of idxArr) {
    const p = pos[i];
    const r = Math.hypot(p.x - PILE.x, p.z - PILE.z);
    if (p.y < 0.45 || p.y > 1.35) continue;
    if (r < PILE.radius * 0.50 || r > PILE.radius * 0.99) continue;
    // 바로 위에 덮인 패딩이 없는지
    let covered = false;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const q = pos[j];
      if (q.y <= p.y + 0.20) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (dx * dx + dz * dz < 0.30 * 0.30) { covered = true; break; }
    }
    if (covered) continue;
    // 바깥쪽에 서서 손이 닿는지 (밖에서 1.0m 지점, 바닥 y=0)
    const ux = (p.x - PILE.x) / (r || 1), uz = (p.z - PILE.z) / (r || 1);
    const sx = PILE.x + ux * (r + 0.75), sz = PILE.z + uz * (r + 0.75);
    const gh = surfaceBelow(pos, sx, sz, 0.6);
    if (!canReachPad(sx, gh, sz, p)) continue;
    eligible.push(i);
  }
  const realIdx = data.paddings.findIndex((p) => p.real);
  let swapId = -1;
  if (eligible.length && !eligible.includes(realIdx)) {
    const rnd = mulberry32((seed ^ 0x2f6e2b1d) >>> 0);
    const k = eligible[Math.floor(rnd() * eligible.length)];
    swapId = k;
    const a = data.paddings[realIdx], b = data.paddings[k];
    const t = a.traits; a.traits = b.traits; b.traits = t;
    const rl = a.real; a.real = b.real; b.real = rl;
    const kd = a.kind; a.kind = b.kind; b.kind = kd;
  }
  return { seed: data.seed, target: data.target, paddings: data.paddings, positions: pos, eligibleReal: eligible.length, swapId, realIdx };
}

// 라운드 페이로드용 좌표 직렬화(작게): [[x,y,z,yaw,lie,roll], ...]
export function packPositions(positions) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return positions.map((p) => [r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.lie), r3(p.roll)]);
}

// swapId 를 받아 클라이언트가 동일한 특징/진위 배치를 재현 (generateRound + swap)
export function applySwap(paddings, swapId, realIdx = 0) {
  if (swapId == null || swapId < 0 || swapId >= paddings.length || swapId === realIdx) return paddings;
  const a = paddings[realIdx], b = paddings[swapId];
  const t = a.traits; a.traits = b.traits; b.traits = t;
  const rl = a.real; a.real = b.real; b.real = rl;
  const kd = a.kind; a.kind = b.kind; b.kind = kd;
  return paddings;
}

// ---------- 입장 스폰 지점 (산더미 둘레) ----------
export function spawnPoints(count = 12) {
  const pts = [];
  const R = PILE.radius + 1.9;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.PI / 12;
    let x = PILE.x + Math.cos(a) * R, z = PILE.z + Math.sin(a) * R;
    // 감옥/VIP 영역에 스폰되지 않도록
    if (insideVip(x, z, 0.6) || (x > JAIL.minX - 0.8 && x < JAIL.maxX + 0.8 && z > JAIL.minZ - 0.8 && z < JAIL.maxZ + 0.8)) {
      x = PILE.x + Math.cos(a + 0.5) * R; z = PILE.z + Math.sin(a + 0.5) * R;
    }
    pts.push({ x, z, yaw: Math.atan2(Math.cos(a), Math.sin(a)) });
  }
  return pts;
}

// 감옥 안 대기 좌표 (여러 명 수용)
export function jailSpot(index = 0) {
  const cols = 4;
  const cx = (JAIL.minX + JAIL.maxX) / 2;
  const cz = (JAIL.minZ + JAIL.maxZ) / 2;
  const col = index % cols;
  const row = Math.floor(index / cols) % 3;
  return { x: cx - 1.5 + col * 1.0 + (row % 2 ? 0.25 : 0), z: cz - 1.6 + row * 1.15 };
}

// 점이 감옥 내부인가
export function insideJail(x, z, pad = 0) {
  return x >= JAIL.minX + 0.15 + pad && x <= JAIL.maxX - 0.15 - pad && z >= JAIL.minZ + 0.15 + pad && z <= JAIL.maxZ - 0.15 - pad;
}

// ---------- VIP 권한 계산 (명예의 전당 승리 횟수 기준) ----------
// winsList: [{ name, wins }] → 최다 승리자(공동 포함) 목록
export function computeVipLeaders(winsList) {
  let max = 0;
  for (const w of winsList || []) if (w.wins > max) max = w.wins;
  if (max <= 0) return { maxWins: 0, leaders: [], counts: {} };
  const counts = {};
  for (const w of winsList || []) counts[w.name] = w.wins;
  const leaders = (winsList || []).filter((w) => w.wins === max).map((w) => w.name).sort((a, b) => a.localeCompare(b, 'ko'));
  return { maxWins: max, leaders, counts };
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
