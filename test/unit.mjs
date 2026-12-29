// 단위 테스트: 500개 패딩 생성 규칙 + 배치 + 감옥/스폰 상수
import assert from 'node:assert/strict';
import {
  PILE, COLORS, TRAIT_KEYS, generateRound, generatePilePositions, generateLayout, traitsKey, traitDiffCount,
  spawnPoints, jailSpot, insideJail, JAIL, HALL, PLAYER,
} from '../public/js/gameShared.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.error('FAIL', name, '—', e.message); }
}

const seeds = [1, 42, 777, 20260116, 123456789, 0xdeadbeef, 0x7fffffff];

for (const seed of seeds) {
  t(`seed ${seed}: 정확히 500개 · 고유 id/code`, () => {
    const r = generateRound(seed);
    assert.equal(r.paddings.length, PILE.count);
    assert.equal(new Set(r.paddings.map((p) => p.id)).size, 500);
    assert.equal(new Set(r.paddings.map((p) => p.code)).size, 500);
  });
  t(`seed ${seed}: 모든 특징 조합이 서로 다름`, () => {
    const r = generateRound(seed);
    assert.equal(new Set(r.paddings.map((p) => traitsKey(p.traits))).size, 500);
  });
  t(`seed ${seed}: 진짜는 검은색 1개뿐 · 100% 일치 1개`, () => {
    const r = generateRound(seed);
    assert.equal(r.target.color, 'black');
    const reals = r.paddings.filter((p) => p.real);
    assert.equal(reals.length, 1);
    assert.equal(traitsKey(reals[0].traits), traitsKey(r.target));
    const same = r.paddings.filter((p) => traitDiffCount(p.traits, r.target) === 0);
    assert.equal(same.length, 1);
  });
  t(`seed ${seed}: 검은색 낚시 패딩 여러 개 (1~2개 특징 차이)`, () => {
    const r = generateRound(seed);
    const blacks = r.paddings.filter((p) => p.traits.color === 'black');
    const decoys1 = blacks.filter((p) => traitDiffCount(p.traits, r.target) === 1);
    const decoys2 = blacks.filter((p) => traitDiffCount(p.traits, r.target) === 2);
    assert.ok(decoys1.length >= 5, `decoy1=${decoys1.length}`);
    assert.ok(decoys2.length >= 4, `decoy2=${decoys2.length}`);
    assert.ok(blacks.length >= 15, `blacks=${blacks.length}`);
  });
  t(`seed ${seed}: 진짜 외 다른 색 패딩은 검은색이 아님 + 다양한 색상`, () => {
    const r = generateRound(seed);
    const colored = r.paddings.filter((p) => !p.real && p.traits.color !== 'black');
    assert.ok(colored.length > 400, `colored=${colored.length}`);
    const colorSet = new Set(colored.map((p) => p.traits.color));
    assert.ok(colorSet.size >= 9, `colors=${colorSet.size}`);
    for (const c of colorSet) assert.notEqual(c, 'black');
  });
  t(`seed ${seed}: 결정적 (같은 seed → 같은 결과)`, () => {
    const a = generateRound(seed), b = generateRound(seed);
    assert.deepEqual(a.target, b.target);
    assert.deepEqual(a.paddings.map((p) => [p.id, traitsKey(p.traits)]), b.paddings.map((p) => [p.id, traitsKey(p.traits)]));
  });
  t(`seed ${seed}: 500개 배치 — 강당 안 · 산더미 언덕 형태 · 결정적`, () => {
    const pos = generatePilePositions(seed);
    assert.equal(pos.length, 500);
    const pos2 = generatePilePositions(seed);
    assert.deepEqual(pos.slice(0, 5), pos2.slice(0, 5));
    let maxY = 0, maxR = 0;
    for (const p of pos) {
      assert.ok(p.y > 0 && p.y < PILE.height + 1, `y=${p.y}`);
      const r = Math.hypot(p.x - PILE.x, p.z - PILE.z);
      maxR = Math.max(maxR, r);
      assert.ok(r <= PILE.radius + 0.6, `r=${r}`);
      assert.ok(p.x > HALL.minX + 1 && p.x < HALL.maxX - 1 && p.z > HALL.minZ + 1 && p.z < HALL.maxZ - 1);
      assert.ok(Math.abs(p.lie + Math.PI / 2) < 0.5, '누워있는 자세');
      maxY = Math.max(maxY, p.y);
    }
    assert.ok(maxY > PILE.height * 0.72, `maxY=${maxY}`);
    assert.ok(maxR > PILE.radius * 0.8, `maxR=${maxR}`);
    // 원뿔: 아래층일수록 넓게 퍼짐 (y 낮은 그룹 평균 반경 > y 높은 그룹)
    const low = pos.filter((p) => p.y < 1.0), high = pos.filter((p) => p.y > 3.0);
    const avg = (a) => a.reduce((s, p) => s + Math.hypot(p.x, p.z), 0) / Math.max(1, a.length);
    assert.ok(avg(low) > avg(high) * 1.3, `low=${avg(low).toFixed(2)} high=${avg(high).toFixed(2)}`);
  });
  t(`seed ${seed}: 층별 y 분포가 겹치며 쌓임(지지 관계 존재)`, () => {
    const pos = generatePilePositions(seed);
    let supported = 0;
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        if (i === j) continue;
        const dx = pos[i].x - pos[j].x, dz = pos[i].z - pos[j].z;
        if (dx * dx + dz * dz < 0.6 * 0.6 && pos[j].y < pos[i].y && pos[j].y > pos[i].y - 0.55) { supported++; break; }
      }
    }
    assert.ok(supported > 300, `supported=${supported}`);
  });
}

t('배치(layout): 진짜 패딩은 항상 처음부터 손이 닿는 바깥쪽 표면에 있다 (100개 seed)', () => {
  for (let k = 0; k < 100; k++) {
    const seed = (k * 2654435761 + 17) >>> 0;
    const L = generateLayout(seed);
    const idx = L.paddings.findIndex((p) => p.real);
    assert.equal(idx >= 0, true);
    const pos = L.positions[idx];
    const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z);
    assert.ok(r > PILE.radius * 0.65 && r <= PILE.radius * 1.01, `r=${r.toFixed(2)}`);
    assert.ok(pos.y < 1.9, `y=${pos.y.toFixed(2)}`);
    // 서버 규칙(위에 0.34m 이상 올라앉은 패딩 없음) 통과
    let covered = false;
    for (let j = 0; j < L.positions.length; j++) {
      if (j === idx) continue;
      if (L.positions[j].y <= pos.y + 0.34) continue;
      const dx = L.positions[j].x - pos.x, dz = L.positions[j].z - pos.z;
      if (dx * dx + dz * dz < 0.58 * 0.58) { covered = true; break; }
    }
    assert.equal(covered, false, `seed ${seed} real buried`);
    // 바깥쪽에 서서 닿을 수 있다
    const ux = (pos.x - PILE.x) / (r || 1), uz = (pos.z - PILE.z) / (r || 1);
    const sx = PILE.x + ux * (PILE.blockRadius + 0.02), sz = PILE.z + uz * (PILE.blockRadius + 0.02);
    const d = Math.hypot(pos.x - sx, pos.y - 1.45, pos.z - sz);
    assert.ok(d <= PLAYER.reach, `seed ${seed} dist=${d.toFixed(2)}`);
    assert.equal(L.paddings.filter((p) => traitsKey(p.traits) === traitsKey(L.target)).length, 1);
    assert.equal(L.paddings.filter((p) => traitsKey(p.traits) === traitsKey(L.target))[0].real, true);
  }
});

t('blueprint: 다른 seed → 다른 진짜 특징/배치', () => {
  const a = generateRound(11), b = generateRound(22);
  const ka = traitsKey(a.target), kb = traitsKey(b.target);
  const pa = generatePilePositions(11), pb = generatePilePositions(22);
  assert.ok(ka !== kb || JSON.stringify(pa[10]) !== JSON.stringify(pb[10]));
});

t('스폰 지점: 강당 안 · 산더미 밖 · 감옥 밖', () => {
  const pts = spawnPoints(12);
  assert.equal(pts.length, 12);
  for (const p of pts) {
    assert.ok(Math.hypot(p.x, p.z) > PILE.blockRadius + 0.5);
    assert.ok(!insideJail(p.x, p.z));
    assert.ok(p.x > HALL.minX && p.x < HALL.maxX && p.z > HALL.minZ && p.z < HALL.maxZ);
  }
});

t('감옥: 대기 좌표는 감옥 내부 · 여러 명 수용', () => {
  for (let i = 0; i < 10; i++) {
    const s = jailSpot(i);
    assert.ok(insideJail(s.x, s.z), `slot ${i}: ${s.x},${s.z}`);
  }
  assert.ok(JAIL.maxX < 0 && JAIL.minZ > 0, '강당 한쪽 구석');
});

t('특징 카탈로그: 진짜와 100% 일치하는 조합이 유일하도록 색상 12종', () => {
  assert.ok(COLORS.length >= 9);
  assert.equal(TRAIT_KEYS.includes('color'), true);
});

console.log(`\n[unit] ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
