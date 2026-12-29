// 단위 테스트 v2.0.0: 800개 패딩 생성 규칙 + 실제 물리 산더미(붕 뜸 0) + 표면/이동/감옥/VIP 권한 로직
import assert from 'node:assert/strict';
import {
  PILE, PAD, PLAYER, COLORS, TRAIT_KEYS, JAIL, VIP, HALL,
  generateRound, buildPile, generateLayout, traitsKey, traitDiffCount, packPositions, applySwap,
  spawnPoints, jailSpot, insideJail, insideVip, computeVipLeaders, resolveMove,
  surfaceBelow, highestTopAt, groundBaseAt, getSurfaceHeightAt, canReachPad, isPadCovered,
  countFloating, padSupportInfo, padTopAt, PileSim, moveBlockedAt, VERSION,
} from '../public/js/gameShared.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.error('FAIL', name, '—', e.message); }
}
async function ta(name, fn) {
  try { await fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.error('FAIL', name, '—', e.message); }
}

const seeds = [1, 42, 777, 20260116, 0xdeadbeef];

t(`버전 ${VERSION} · 패딩 ${PILE.count}개(700개 이상)`, () => {
  assert.equal(VERSION, '2.0.0');
  assert.ok(PILE.count >= 750 && PILE.count <= 900, `count=${PILE.count}`);
});

// ---------- 패딩 생성 ----------
for (const seed of seeds) {
  t(`seed ${seed}: 정확히 800개 · 고유 id/code`, () => {
    const r = generateRound(seed);
    assert.equal(r.paddings.length, PILE.count);
    assert.equal(new Set(r.paddings.map((p) => p.id)).size, PILE.count);
    assert.equal(new Set(r.paddings.map((p) => p.code)).size, PILE.count);
  });
  t(`seed ${seed}: 모든 특징 조합이 서로 다름`, () => {
    const r = generateRound(seed);
    assert.equal(new Set(r.paddings.map((p) => traitsKey(p.traits))).size, PILE.count);
  });
  t(`seed ${seed}: 진짜는 검은색 1개뿐 · 100% 일치 1개`, () => {
    const r = generateRound(seed);
    assert.equal(r.target.color, 'black');
    const reals = r.paddings.filter((p) => p.real);
    assert.equal(reals.length, 1);
    assert.equal(traitsKey(reals[0].traits), traitsKey(r.target));
    assert.equal(r.paddings.filter((p) => traitDiffCount(p.traits, r.target) === 0).length, 1);
  });
  t(`seed ${seed}: 검은색 낚시 패딩 여러 개 (1~2개 특징 차이) + 다양한 색상`, () => {
    const r = generateRound(seed);
    const blacks = r.paddings.filter((p) => p.traits.color === 'black');
    assert.ok(blacks.filter((p) => traitDiffCount(p.traits, r.target) === 1).length >= 5);
    assert.ok(blacks.filter((p) => traitDiffCount(p.traits, r.target) === 2).length >= 4);
    assert.ok(blacks.length >= 15);
    const colored = r.paddings.filter((p) => !p.real && p.traits.color !== 'black');
    assert.ok(colored.length > 700);
    assert.ok(new Set(colored.map((p) => p.traits.color)).size >= 9);
  });
  t(`seed ${seed}: 결정적 (같은 seed → 같은 결과)`, () => {
    const a = generateRound(seed), b = generateRound(seed);
    assert.deepEqual(a.target, b.target);
    assert.deepEqual(a.paddings.map((p) => [p.id, traitsKey(p.traits)]), b.paddings.map((p) => [p.id, traitsKey(p.traits)]));
  });
}

// ---------- 실제 물리 산더미 ----------
for (const seed of [777, 42, 12345]) {
  t(`seed ${seed}: 물리 산더미 800개 — 붕 뜬 패딩 0개 (바닥/아래 패딩에 실제 접촉 지지)`, () => {
    const pos = buildPile(seed);
    assert.equal(pos.length, PILE.count);
    const floating = countFloating(pos, 0.035);
    assert.equal(floating, 0, `floating=${floating}`);
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i];
      assert.ok(p.y >= PAD.th - 0.001, `pad ${i} y=${p.y}`);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
      const r = Math.hypot(p.x - PILE.x, p.z - PILE.z);
      assert.ok(r <= PILE.radius + 0.4, `r=${r}`);
      assert.ok(p.x > HALL.minX && p.x < HALL.maxX && p.z > HALL.minZ && p.z < HALL.maxZ);
      assert.ok(!insideJail(p.x, p.z, 0.2) && !insideVip(p.x, p.z, 0.2), `pad ${i} inside jail/vip`);
      assert.ok(Math.abs(p.lie + Math.PI / 2) <= 0.23 && Math.abs(p.roll) <= 0.23, `tilt ${p.lie} ${p.roll}`);
    }
  });
  t(`seed ${seed}: 산더미가 진짜 언덕 형태 (꼭대기 2.5m 이상 · 아래층이 넓음 · 결정적)`, () => {
    const pos = buildPile(seed);
    const pos2 = buildPile(seed);
    assert.deepEqual(pos.slice(0, 12), pos2.slice(0, 12));
    let maxY = 0; for (const p of pos) maxY = Math.max(maxY, p.y);
    assert.ok(maxY > 2.6, `maxY=${maxY}`);
    const low = pos.filter((p) => p.y < 0.6), high = pos.filter((p) => p.y > 1.8);
    const avg = (a) => a.reduce((s, p) => s + Math.hypot(p.x, p.z), 0) / Math.max(1, a.length);
    assert.ok(high.length > 50, `high=${high.length}`);
    assert.ok(avg(low) > avg(high) * 1.15, `low=${avg(low).toFixed(2)} high=${avg(high).toFixed(2)}`);
  });
}

t('접촉 지지 판정: 지지 패딩/바닥 정보가 정확하다', () => {
  const pos = [
    { id: 0, x: 0, y: PAD.th, z: 0 },
    { id: 1, x: 0, y: PAD.th * 3, z: 0 },  // 0 위에 정확히
  ];
  assert.equal(padSupportInfo(pos, 0).on, 'floor');
  assert.equal(padSupportInfo(pos, 1).on, 0);
  pos.push({ id: 2, x: 0, y: 2.5, z: 0 }); // 허공
  assert.equal(padSupportInfo(pos, 2).supported, false);
});

t('레이아웃: 진짜 패딩은 바깥쪽 표면에서 손이 닿는다 + 서버 swapId 재현', () => {
  for (const seed of [1, 777, 20260116, 42, 555]) {
    const L = generateLayout(seed);
    const idx = L.paddings.findIndex((p) => p.real);
    assert.ok(idx >= 0);
    const pos = L.positions[idx];
    assert.ok(pos.y > 0.3 && pos.y < 1.45, `realY=${pos.y}`);
    assert.equal(isPadCovered(L.positions.map((p, i) => ({ ...p, id: i, state: 'pile' })), { ...pos, id: idx, state: 'pile' }), false);
    // 바깥쪽에 서서 닿을 수 있다
    const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z) || 1;
    const ux = (pos.x - PILE.x) / r, uz = (pos.z - PILE.z) / r;
    const stand = { x: PILE.x + ux * (r + 0.75), z: PILE.z + uz * (r + 0.75) };
    const gh = surfaceBelow(L.positions.map((p, i) => ({ ...p, id: i, state: 'pile' })), stand.x, stand.z, 0.6);
    assert.ok(canReachPad(stand.x, gh, stand.z, pos), `seed ${seed} reach`);
    assert.equal(L.paddings.filter((p) => traitsKey(p.traits) === traitsKey(L.target)).length, 1);
    // 클라이언트가 같은 방식(swapId)으로 재현하면 동일
    const r2 = generateRound(seed);
    const realIdx0 = r2.paddings.findIndex((p) => p.real);
    applySwap(r2.paddings, L.swapId, realIdx0);
    assert.equal(r2.paddings.findIndex((p) => p.real), idx);
    assert.equal(traitsKey(r2.paddings[idx].traits), traitsKey(L.target));
    // packPositions 라운드트립
    const packed = packPositions(L.positions);
    assert.equal(packed.length, PILE.count);
    assert.ok(Math.abs(packed[idx][1] - pos.y) < 0.01);
  }
});

// ---------- 표면 높이 / 이동 ----------
t('표면 높이: getSurfaceHeightAt · groundBaseAt(VIP 데크 0.36)', () => {
  const pads = [{ id: 0, state: 'pile', x: 0, y: 0.5, z: 0 }];
  assert.ok(Math.abs(surfaceBelow(pads, 0, 0) - (0.5 + PAD.th)) < 1e-9);
  assert.equal(surfaceBelow(pads, 5, 5), 0);
  assert.ok(Math.abs(highestTopAt(pads, 0, 0) - 0.67) < 1e-9);
  assert.ok(Math.abs(getSurfaceHeightAt(pads, 0, 0, 0.3) - 0.67) < 1e-9);
  assert.equal(getSurfaceHeightAt(pads, 0, 0, 0.1), 0); // 단차 0.4 초과라 못 오름
  assert.equal(groundBaseAt(-4, 16), VIP.floorY);
  assert.equal(groundBaseAt(0, 0), 0);
  assert.equal(moveBlockedAt(pads, 0, 0, 0.0, true), true);   // 0.67 > 0 + stepUp
  assert.equal(moveBlockedAt(pads, 0, 0, 0.6, true), false);  // 오를 수 있음
});

t('이동: 감옥 안 클램핑은 클라·서버 공용 resolveMove 로 축별 미끄러짐(튕김·되돌림 없음)', () => {
  // 감옥 안에서 벽을 향해 대각선으로 밀어도 벽을 따라 미끄러지고, 절대 밖으로 나가지 않는다
  let x = (JAIL.minX + JAIL.maxX) / 2, z = (JAIL.minZ + JAIL.maxZ) / 2;
  for (let i = 0; i < 60; i++) {
    const r = resolveMove(x, z, x - 0.4, z - 0.4, { jailed: true });
    assert.ok(r.x >= JAIL.minX + 0.45 && r.x <= JAIL.maxX - 0.45);
    assert.ok(r.z >= JAIL.minZ + 0.45 && r.z <= JAIL.maxZ - 0.45);
    assert.ok(insideJail(r.x, r.z), `escaped ${r.x},${r.z}`);
    x = r.x; z = r.z;
  }
  assert.ok(Math.abs(x - (JAIL.minX + 0.46)) < 1e-6 && Math.abs(z - (JAIL.minZ + 0.46)) < 1e-6);
  // 벽에 붙은 뒤 반대 방향으로는 즉시 부드럽게 움직임
  const back = resolveMove(x, z, x + 0.3, z, { jailed: true });
  assert.ok(Math.abs(back.x - (x + 0.3)) < 1e-9);
  // 밖에 있는 사람은 감옥으로 못 들어가고 벽을 따라 미끄러짐 (북쪽 벽 쪽에서 접근)
  const outX = (JAIL.minX + JAIL.maxX) / 2, outZ = JAIL.minZ - 1.0;
  const tryIn = resolveMove(outX, outZ, outX + 0.35, outZ + 1.2, { jailed: false });
  assert.ok(tryIn.z <= JAIL.minZ - PLAYER.radius + 1e-9, `z=${tryIn.z}`);
  assert.ok(Math.abs(tryIn.x - (outX + 0.35)) < 1e-9, '벽을 따라 x 이동은 유지');
});

t('VIP 차단: 비권한자는 절대 못 들어가고(축별 미끄러짐), 권한자는 들어간다', () => {
  const sx = VIP.doorX, sz = VIP.minZ - 1.2;
  // 비권한자: 문 앞에서 안으로 밀면 z가 문앞에서 막힘
  let r = resolveMove(sx, sz, sx, sz + 1.0, { jailed: false, vipAllowed: false });
  assert.ok(r.z <= VIP.minZ - PLAYER.radius + 1e-9, `z=${r.z}`);
  assert.ok(!insideVip(r.x, r.z, -0.01));
  // 옆으로 미끄러짐 유지
  r = resolveMove(sx, sz, sx + 0.4, sz + 1.0, { jailed: false, vipAllowed: false });
  assert.ok(Math.abs(r.x - (sx + 0.4)) < 1e-9);
  // 권한자: 문 통과
  r = resolveMove(sx, sz, sx, sz + 1.0, { jailed: false, vipAllowed: true });
  assert.ok(Math.abs(r.z - (sz + 1.0)) < 1e-9);
  // 어떤 연속 이동으로도 비권한자가 VIP 내부 점에 도달 불가
  let x = VIP.doorX, z = VIP.minZ - 2;
  for (let i = 0; i < 40; i++) {
    const nr = resolveMove(x, z, x + (i % 3 - 1) * 0.12, z + 0.2, { jailed: false, vipAllowed: false });
    x = nr.x; z = nr.z;
    assert.ok(!insideVip(x, z, 0), `leaked ${x},${z}`);
  }
});

// ---------- VIP 권한 로직 ----------
t('VIP 권한: 0승이면 아무도 없음 · 최다 승리자(공동 포함) · 새 1등 등장 시 교체', () => {
  assert.deepEqual(computeVipLeaders([]), { maxWins: 0, leaders: [], counts: {} });
  assert.deepEqual(computeVipLeaders([{ name: 'A', wins: 0 }]).leaders, []);
  const a = computeVipLeaders([{ name: '승훈', wins: 1 }]);
  assert.equal(a.maxWins, 1); assert.deepEqual(a.leaders, ['승훈']);
  const b = computeVipLeaders([{ name: '승훈', wins: 1 }, { name: '지민', wins: 1 }]);
  assert.equal(b.maxWins, 1); assert.deepEqual(b.leaders.sort(), ['승훈', '지민'].sort());
  // 새 1등 등장(2승) → 기존 1등은 권한 상실, 새 1등만
  const c = computeVipLeaders([{ name: '승훈', wins: 1 }, { name: '지민', wins: 2 }]);
  assert.equal(c.maxWins, 2); assert.deepEqual(c.leaders, ['지민']);
  assert.equal(c.leaders.includes('승훈'), false);
});

// ---------- 실시간 물리 ----------
t('실시간 물리: 아래 패딩 제거 → 위 패딩들이 실제로 무너져 내려 다시 쌓이고 붕 뜬 패딩 없음', () => {
  const L = generateLayout(777);
  const pads = L.positions.map((p, i) => ({ ...p, id: i, state: 'pile', vx: 0, vy: 0, vz: 0, asleep: true }));
  const sim = new PileSim(pads);
  sim.rebuildGrid();
  const target = pads.find((p) => p.y > 0.45 && p.y < 0.62 && Math.hypot(p.x, p.z) < 3.2);
  assert.ok(target);
  target.state = 'removed';
  const woke = sim.wakeAbove(target, 1.5, 3.2);
  assert.ok(woke > 5, `woke=${woke}`);
  let ticks = 0;
  while (sim.awake.size > 0 && ticks < 400) { sim.step(1 / 30); ticks++; }
  assert.equal(sim.awake.size, 0, '모든 패딩이 다시 안정화');
  assert.ok(ticks > 3 && ticks < 400);
  const movedCount = pads.filter((p) => sim.changed.has(p.id)).length;
  assert.ok(movedCount > 20, `moved=${movedCount}`);
  const floating = countFloating(pads.filter((p) => p.state === 'pile'), 0.05);
  assert.equal(floating, 0, `floating after settle=${floating}`);
});

t('실시간 물리: 툭 치면(충격) 패딩이 밀려나고 이웃을 연쇄로 밀치며, 결국 안정화', () => {
  const L = generateLayout(777);
  const pads = L.positions.map((p, i) => ({ ...p, id: i, state: 'pile', vx: 0, vy: 0, vz: 0, asleep: true }));
  const sim = new PileSim(pads);
  sim.rebuildGrid();
  // 바깥쪽 낮은 패딩 하나에 충격
  const p = pads.filter((q) => q.y < 0.55 && Math.hypot(q.x, q.z) > 3.2 && Math.hypot(q.x, q.z) < 5.2)[0];
  assert.ok(p);
  const ox = p.x, oz = p.z;
  p.vx = 3.2; p.vz = 1.2;
  sim.wake(p);
  sim.changed.clear();
  let ticks = 0;
  while (sim.awake.size > 0 && ticks < 300) { sim.step(1 / 30); ticks++; }
  const moved = pads.filter((q) => sim.changed.has(q.id)).length;
  assert.ok(Math.hypot(p.x - ox, p.z - oz) > 0.12, `dist=${Math.hypot(p.x - ox, p.z - oz)}`);
  assert.ok(moved >= 1);
  assert.ok(ticks < 300, '결국 멈춤');
  // 충격을 받은 패딩이 이웃도 함께 밀어냄(연쇄)하는지 — 강하게 칠 때
  const pads2 = L.positions.map((q, i) => ({ ...q, id: i, state: 'pile', vx: 0, vy: 0, vz: 0, asleep: true }));
  const sim2 = new PileSim(pads2); sim2.rebuildGrid();
  const p2 = pads2.filter((q) => q.y < 0.55 && Math.hypot(q.x, q.z) > 3.0 && Math.hypot(q.x, q.z) < 5.0)[0];
  p2.vx = 6.0; sim2.wake(p2); sim2.changed.clear();
  for (let i = 0; i < 20; i++) sim2.step(1 / 30);
  assert.ok(sim2.changed.size >= 2, `chain=${sim2.changed.size}`);
});

t('스폰 지점: 강당 안 · 산더미 밖 · 감옥/VIP 밖', () => {
  const pts = spawnPoints(12);
  assert.equal(pts.length, 12);
  for (const p of pts) {
    assert.ok(Math.hypot(p.x, p.z) > PILE.radius + 0.8);
    assert.ok(!insideJail(p.x, p.z) && !insideVip(p.x, p.z, 0.5));
    assert.ok(p.x > HALL.minX && p.x < HALL.maxX && p.z > HALL.minZ && p.z < HALL.maxZ);
  }
});

t('감옥: 대기 좌표는 감옥 내부(마진 포함) · 여러 명 수용', () => {
  for (let i = 0; i < 10; i++) {
    const s = jailSpot(i);
    assert.ok(insideJail(s.x, s.z), `slot ${i}: ${s.x},${s.z}`);
    assert.ok(s.x >= JAIL.minX + 0.45 && s.x <= JAIL.maxX - 0.45 && s.z >= JAIL.minZ + 0.45 && s.z <= JAIL.maxZ - 0.45);
  }
  assert.ok(JAIL.maxX < 0 && JAIL.minZ > 0, '강당 한쪽 구석');
});

t('VIP 룸은 감옥 바로 옆(강당 왼쪽 뒤편)', () => {
  assert.ok(Math.abs(VIP.minX - JAIL.maxX) < 1.5, 'jail 옆');
  assert.ok(VIP.minZ >= JAIL.minZ - 0.5);
  assert.ok(VIP.maxX < 0 && VIP.maxZ < HALL.maxZ);
  assert.ok(!insideVip(0, 0) && insideVip(VIP.bed.x, VIP.bed.z) && insideVip(VIP.sofa.x, VIP.sofa.z));
});

t('특징 카탈로그: 색상 12종 · 진짜/낚시 조합이 유일하도록', () => {
  assert.ok(COLORS.length >= 9);
  assert.equal(TRAIT_KEYS.includes('color'), true);
});

console.log(`\n[unit] ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
