// gameShared.js — 서버(Node)와 클라이언트(브라우저)가 함께 쓰는 순수 ESM 모듈
// 강당/감옥/산더미 좌표 상수 + 500개 패딩 결정적 생성기(특징 조합·고유 코드·배치)

export const VERSION = '1.0.0';

// 강당(체육관) 내부 좌표계: x 좌우(-14..14), z 앞뒤(-22..22), y 위(0..11)
export const HALL = { minX: -14, maxX: 14, minZ: -22, maxZ: 22, height: 11 };
// 강당 왼쪽 뒤편 철창 감옥
export const JAIL = { minX: -13.2, maxX: -8.2, minZ: 13, maxZ: 18.5, height: 3.1, ceil: 3.2 };
// 강당 중앙 패딩 산더미 (원뿔 언덕)
export const PILE = {
  x: 0, z: 0,
  radius: 6.4,      // 바닥 반지름
  topRadius: 0.6,
  height: 5.0,      // 꼭대기 높이
  count: 500,
  blockRadius: 6.85, // 플레이어가 산더미 속으로 들어가지 못하는 반경
};

export const PLAYER = {
  radius: 0.36,
  eye: 1.62,
  speed: 3.7,
  reach: 2.75,
  maxName: 12,
  halfThick: 0.17,  // 눕혀진 패딩의 반두께(배치·물리용)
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
  { id: 'black', name: '검정', hex: '#17191d', rough: 0.42 },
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
  diagonal: { name: '사선 퀄팅', baffles: 6 },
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

// ---------- 라운드 생성 (500개) ----------
// 반환: { seed, target: traits, paddings: [{ id, code, traits, real }] } — 배치 좌표는 generatePilePositions(seed)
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

  // 결정적 Fisher-Yates 셔플 (엔진 간 동일 결과 보장)
  const shuffled = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  // 검은색 낚시 패딩 1: 1개 특징만 다른 것 (특징 축마다 1개씩, 7개)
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
  while (paddings.length < PILE.count && guard++ < 20000) {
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
  // 그래도 모자라면(확률상 거의 없음) 변형으로 채움
  guard = 0;
  while (paddings.length < PILE.count && guard++ < 50000) {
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
  // 셔플 후 id/code 재부여
  paddings.forEach((p, i) => { p.id = i; p.code = 'P-' + String(i + 1).padStart(3, '0'); });

  return { seed: seed >>> 0, target, paddings };
}

// ---------- 산더미 배치 (원뿔 언덕 표면을 덮는 500개) ----------
// 원뿔 옆면적에 균등하게 500개를 깔고, 겹겹이(기와처럼) 살짝씩 쌓아 올려
// 실제로 500개 모두가 산더미 표면에 보이도록 배치한다.
// 반환: [{ x, y, z, yaw, lie, roll }] — 눕혀서 쌓인 패딩 중심 좌표
export function generatePilePositions(seed, count = PILE.count) {
  const rnd = mulberry32((seed ^ 0x51ed270b) >>> 0);
  const R = PILE.radius, H = PILE.height;
  const GOLD = Math.PI * (3 - Math.sqrt(5));
  const surfaceY = (r) => {
    const q = clamp(1 - r / R, 0, 1);
    return H * Math.pow(q, 0.9) + PLAYER.halfThick;
  };
  // 원뿔 옆면적 균등 반경 분포 + 결정적 셔플
  const radii = [];
  for (let i = 0; i < count; i++) radii.push(R * 0.975 * Math.sqrt((i + 0.5) / count));
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [radii[i], radii[j]] = [radii[j], radii[i]];
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    const rad = clamp(radii[i] + (rnd() - 0.5) * 0.42, 0.2, R * 1.0);
    const ang = i * GOLD + rnd() * 0.55;
    const x = PILE.x + Math.cos(ang) * rad;
    const z = PILE.z + Math.sin(ang) * rad;
    // 기와처럼 겹쳐 올라간 두께 (꼭대기·중턱일수록 두껍게 겹침)
    const slope = rad / R;
    const shingle = Math.floor(rnd() * 3) * 0.165 * (0.5 + 0.5 * (1 - slope));
    let y = surfaceY(rad) + shingle + (rnd() - 0.5) * 0.05;
    y = Math.max(PLAYER.halfThick + 0.012, y);
    // 경사면을 따라 살짝 기울인 자세
    const tilt = (1 - slope) * 0.32 * ((i % 3) - 1) * 0.5;
    out.push({
      x, y, z,
      yaw: rnd() * Math.PI * 2,
      lie: -Math.PI / 2 + tilt + (rnd() - 0.5) * 0.2,
      roll: (rnd() - 0.5) * 0.45,
    });
  }
  return out;
}

// ---------- 라운드 배치(패딩 + 좌표) — 진짜 패딩은 처음부터 손이 닿는 바깥쪽 표면에 ----------
// pos[i] 와 paddings[i] 는 같은 패딩을 가리킨다.
export function generateLayout(seed) {
  const data = generateRound(seed);
  const pos = generatePilePositions(seed, PILE.count);
  const n = pos.length;
  // 깊이 묻힌 패딩(위에 다른 패딩이 0.34m 이상 올라앉은 것) 판정
  const buried = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      if (pos[j].y <= pos[i].y + 0.34) continue;
      const dx = pos[j].x - pos[i].x, dz = pos[j].z - pos[i].z;
      if (dx * dx + dz * dz < 0.58 * 0.58) { buried[i] = true; break; }
    }
  }
  const realIdx = data.paddings.findIndex((p) => p.real);
  const rnd = mulberry32((seed ^ 0x2f6e2b1d) >>> 0);
  const cands = [];
  for (let i = 0; i < n; i++) {
    if (buried[i]) continue;
    const r = Math.hypot(pos[i].x - PILE.x, pos[i].z - PILE.z);
    if (r > PILE.radius * 0.68 && r <= PILE.radius * 0.985 && pos[i].y < 1.75) cands.push(i);
  }
  if (cands.length && !cands.includes(realIdx)) {
    // 진짜 패딩의 특징·진위를 바깥쪽 표면 위치의 패딩과 교환 (패딩 번호 id는 그대로)
    const k = cands[Math.floor(rnd() * cands.length)];
    const a = data.paddings[realIdx], b = data.paddings[k];
    const t = a.traits; a.traits = b.traits; b.traits = t;
    const rl = a.real; a.real = b.real; b.real = rl;
    const kd = a.kind; a.kind = b.kind; b.kind = kd;
  }
  return { seed: data.seed, target: data.target, paddings: data.paddings, positions: pos };
}

// ---------- 입장 스폰 지점 (산더미 둘레) ----------
export function spawnPoints(count = 12) {
  const pts = [];
  const R = PILE.blockRadius + PLAYER.radius + 1.35;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.PI / 12;
    // yaw 규칙: 카메라 rotation.y 기준 (전방 = (-sin yaw, -cos yaw)) → 산더미 중앙을 바라보도록
    pts.push({ x: PILE.x + Math.cos(a) * R, z: PILE.z + Math.sin(a) * R, yaw: Math.atan2(Math.cos(a), Math.sin(a)) });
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

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
