// 《동현의 패딩 찾기》 v2.0.0 — Express + ws 실시간 멀티플레이 서버
// 권위형 게임 상태 + 실제 3D 패딩 물리(쌓기·밀림·미끄러짐·무너짐) + VIP 룸 권한 + 점프/포즈 동기화
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  VERSION, HALL, JAIL, VIP, VIP_DOOR_OUT, VIP_STAND, PILE, PAD, PLAYER, PLAYER_COLORS,
  generateLayout, packPositions, spawnPoints, jailSpot, insideJail, insideVip, clamp,
  computeVipLeaders, resolveMove, moveBlockedAt, surfaceBelow, highestTopAt, groundBaseAt,
  canReachPad, isPadCovered, PileSim,
} from './public/js/gameShared.js';
import { createStore } from './lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4186;
const ROUND_END_CEREMONY_MS = 5000;
const TICK_MS = 50;

const store = await createStore();
await store.init();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));

// ---------------- 게임 상태 ----------------
const G = {
  roundNo: 0,
  seed: 0,
  target: null,
  swapId: -1,
  packedPositions: [],
  paddings: [],       // [{ id, code, traits, real, kind, state, heldBy, x,y,z,yaw,lie,roll, vx,vy,vz, asleep, origin }]
  padById: new Map(),
  sim: null,
  phase: 'playing',   // playing | won | failed
  phaseEndsAt: 0,
  roundStartedAt: 0,
  result: null,
  players: new Map(), // id -> player
  nextPlayerId: 1,
  pendingPadDelta: new Map(),
  history: [],        // 최근 이벤트/채팅 (최대 40)
  historySeq: 1,
  tickCount: 0,
  startedAt: Date.now(),
  vip: { maxWins: 0, leaders: [], counts: {} },
};

function remainingCount() {
  let n = 0;
  for (const p of G.paddings) if (p.state === 'pile') n++;
  return n;
}
function heldCount() {
  let n = 0;
  for (const p of G.paddings) if (p.state === 'held') n++;
  return n;
}

function pushHistory(kind, text, player = null, extra = {}) {
  const ev = {
    id: G.historySeq++, kind, text,
    name: player ? player.name : (extra.name || null),
    colorIdx: player ? player.colorIdx : (extra.colorIdx ?? null),
    at: Date.now(),
  };
  G.history.push(ev);
  if (G.history.length > 40) G.history.shift();
  return ev;
}

function vipPayload() {
  return { maxWins: G.vip.maxWins, leaders: G.vip.leaders.slice(), counts: G.vip.counts };
}
function isVipName(name) { return G.vip.leaders.includes(name); }
function isVipPlayer(pl) { return !pl.jailed && isVipName(pl.name); }

function roundPayload() {
  return {
    no: G.roundNo, seed: G.seed, targetTraits: G.target, phase: G.phase,
    startedAt: G.roundStartedAt, endsAt: G.phaseEndsAt, result: G.result,
    swapId: G.swapId, positions: G.packedPositions,
  };
}

function playersPayload() {
  const arr = [];
  for (const pl of G.players.values()) {
    arr.push({
      id: pl.id, name: pl.name, colorIdx: pl.colorIdx, x: r2(pl.x), y: r2(pl.y), z: r2(pl.z), yaw: r3(pl.yaw),
      jailed: pl.jailed, held: pl.heldId != null, pose: pl.pose || null, moving: !!pl.moving,
      vip: isVipPlayer(pl),
    });
  }
  return arr;
}

function padStatesPayload() {
  const removed = [], held = [];
  for (const p of G.paddings) {
    if (p.state === 'removed') removed.push(p.id);
    else if (p.state === 'held') held.push({ id: p.id, by: p.heldBy });
  }
  return { removed, held };
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

function wsSend(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  try { ws.send(JSON.stringify(obj)); } catch (_) {}
}
function broadcast(obj, exceptId = null) {
  const s = JSON.stringify(obj);
  for (const pl of G.players.values()) {
    if (pl.id === exceptId) continue;
    if (pl.ws && pl.ws.readyState === 1) { try { pl.ws.send(s); } catch (_) {} }
  }
}

function markPadDelta(p) {
  G.pendingPadDelta.set(p.id, [p.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.lie), r3(p.roll)]);
}

// ---------------- VIP 권한 (명예의 전당 최다 승리자, 공동 1등 포함) ----------------
async function refreshVip(reason = '') {
  let list = [];
  try { list = await store.getLeaderboard(); } catch (_) { list = []; }
  const next = computeVipLeaders(list);
  const prevKey = G.vip.leaders.join('|');
  const nextKey = next.leaders.join('|');
  G.vip = next;
  // 권한이 사라진 플레이어는 즉시 퇴장
  for (const pl of G.players.values()) {
    const ok = isVipName(pl.name) && !pl.jailed;
    if (!ok && (insideVip(pl.x, pl.z, 0.2) || pl.pose)) {
      const leadersTxt = next.leaders.length ? next.leaders.join(', ') : '없음';
      pl.pose = null;
      pl.x = VIP_DOOR_OUT.x; pl.z = VIP_DOOR_OUT.z; pl.y = 0; pl.vy = 0; pl.grounded = true; pl.moving = false;
      wsSend(pl.ws, { t: 'poseSet', pose: null });
      notice(pl, `VIP 자격이 새 1등에게 넘어가 퇴장되었습니다. (현재 1등: ${leadersTxt} · ${next.maxWins}회)`, 'warn');
    }
  }
  if (prevKey !== nextKey && reason) {
    const txt = next.leaders.length
      ? `최다 패딩 발견자 변경! 현재 VIP 주인: ${next.leaders.join(', ')} (${next.maxWins}회 승리)`
      : '아직 패딩을 찾은 1등이 없어 VIP 룸은 비어 있습니다.';
    const ev = pushHistory('vip', txt);
    broadcast({ t: 'event', event: ev });
    store.logEvent(G.roundNo, 'vip', null, null, txt);
  }
  broadcast({ t: 'vip', ...vipPayload() });
}

// ---------------- 라운드 시작 ----------------
function spawnForPlayers() {
  const pts = spawnPoints(12);
  const used = new Set();
  for (const pl of G.players.values()) {
    let best = 0, bestD = -1;
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      let minD = 1e9;
      for (const o of G.players.values()) {
        if (o === pl) continue;
        const d = Math.hypot(o.x - pts[i].x, o.z - pts[i].z);
        if (d < minD) minD = d;
      }
      if (minD > bestD) { bestD = minD; best = i; }
    }
    used.add(best);
    pl.x = pts[best].x; pl.z = pts[best].z; pl.y = 0; pl.vy = 0; pl.grounded = true;
    pl.yaw = pts[best].yaw; pl.moving = false;
  }
}

function newRound(seed = null) {
  G.roundNo += 1;
  G.seed = seed != null ? seed >>> 0 : ((Math.random() * 0xffffffff) >>> 0);
  const t0 = Date.now();
  const layout = generateLayout(G.seed);
  const positions = layout.positions;
  G.target = layout.target;
  G.swapId = layout.swapId;
  G.packedPositions = packPositions(positions);
  G.paddings = layout.paddings.map((d, i) => ({
    id: d.id, code: d.code, traits: d.traits, real: d.real, kind: d.kind,
    state: 'pile', heldBy: null,
    x: positions[i].x, y: positions[i].y, z: positions[i].z,
    yaw: positions[i].yaw, lie: positions[i].lie, roll: positions[i].roll,
    vx: 0, vy: 0, vz: 0, asleep: true, origin: null,
  }));
  G.padById = new Map(G.paddings.map((p) => [p.id, p]));
  G.sim = new PileSim(G.paddings);
  G.sim.rebuildGrid();
  G.phase = 'playing';
  G.phaseEndsAt = 0;
  G.roundStartedAt = Date.now();
  G.result = null;
  G.pendingPadDelta.clear();

  for (const pl of G.players.values()) {
    pl.heldId = null; pl.jailed = false; pl.jailSlot = 0; pl.pose = null; pl.vy = 0; pl.grounded = true;
  }
  spawnForPlayers();

  const ev = pushHistory('round', `라운드 #${G.roundNo} 시작! 강당에 패딩 ${PILE.count}개가 실제 물리로 새로 쌓였습니다.`);
  broadcast({ t: 'round', round: roundPayload(), players: playersPayload(), vip: vipPayload(), event: ev });
  store.createRound(G.roundNo, G.seed, G.target);
  console.log(`[round] #${G.roundNo} seed=${G.seed} built=${Date.now() - t0}ms real=${layout.realIdx} swap=${layout.swapId} target=${JSON.stringify(G.target)}`);
}

// ---------------- 패딩 물리(서버 권위) ----------------
function wakeAbovePad(pad, radius = 1.35, height = 3.4) {
  G.sim.rebuildGrid();
  return G.sim.wakeNear(pad.x, pad.y, pad.z, radius, pad.y - 0.15, height);
}

function hardLandPush(pl) {
  const nb = G.sim.neighbors(pl.x, pl.z, 1.15, []);
  for (const q of nb) {
    if (q.state !== 'pile') continue;
    const dx = q.x - pl.x, dz = q.z - pl.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.05) continue;
    if (Math.abs(q.y - pl.y) > 1.0) continue;
    const k = (1.05 - d) * 1.9;
    if (d > 1e-3) { q.vx += (dx / d) * k; q.vz += (dz / d) * k; }
    G.sim.wake(q);
  }
}

// 플레이어가 지나가며 패딩을 툭 치면 밀려나고, 뛰어내리면 주변 패딩이 흩어짐
function pushPadsByPlayers() {
  if (!G.sim) return;
  for (const pl of G.players.values()) {
    if (pl.jailed || pl.pose) continue;
    if (!pl.moving && pl.grounded) continue; // 가만히 서 있으면 밀지 않음
    G.sim.rebuildGrid();
    const nb = G.sim.neighbors(pl.x, pl.z, PAD.r + 0.5, []);
    const minD = PAD.r + 0.20;
    for (const q of nb) {
      if (q.state !== 'pile') continue;
      const qTop = q.y + PAD.th, qBot = q.y - PAD.th;
      if (qTop <= pl.y + 0.06 || qBot >= pl.y + 1.5) continue;
      let dx = q.x - pl.x, dz = q.z - pl.z;
      let d = Math.hypot(dx, dz);
      if (d >= minD) continue;
      let ux, uz;
      if (d > 1e-3) { ux = dx / d; uz = dz / d; }
      else { const a = Math.random() * Math.PI * 2; ux = Math.cos(a); uz = Math.sin(a); }
      const overlap = minD - d;
      q.x += ux * overlap * 0.55; q.z += uz * overlap * 0.55;
      const impulse = pl.moving ? 1.55 : 0.9;
      q.vx += ux * impulse; q.vz += uz * impulse;
      G.sim.wake(q);
      G.sim.changed.add(q.id);
    }
  }
}

// ---------------- 플레이어 물리(점프·지면·감옥/데크) ----------------
function tickPlayers(dt) {
  const pads = G.paddings;
  for (const pl of G.players.values()) {
    if (pl.pose) { pl.y = VIP.floorY; pl.vy = 0; pl.grounded = true; pl.moving = false; continue; }
    const base = groundBaseAt(pl.x, pl.z);
    if (pl.grounded) {
      const gh = Math.max(base, surfaceBelow(pads, pl.x, pl.z, pl.y + PLAYER.stepUp));
      if (gh > pl.y + 0.001) pl.y = gh;
      else if (pl.y - gh > 0.38) { pl.grounded = false; pl.vy = 0; }
      else pl.y = gh;
    }
    if (!pl.grounded) {
      pl.vy -= PLAYER.gravity * dt;
      pl.y += pl.vy * dt;
      const land = Math.max(base, surfaceBelow(pads, pl.x, pl.z, pl.y + 0.34));
      if (pl.vy <= 0 && pl.y <= land) {
        if (pl.vy < -3.4) hardLandPush(pl);
        pl.y = land; pl.vy = 0; pl.grounded = true;
      }
      if (pl.y > 7.0) { pl.y = 7.0; if (pl.vy > 0) pl.vy = 0; }
    }
  }
}

// 플레이어 위치 갱신
const HALL_MARGIN = 0.5;
function applyMove(pl, msg) {
  const now = Date.now();
  const dt = Math.min(0.4, Math.max(0.02, (now - (pl.lastMoveAt || now)) / 1000));
  pl.lastMoveAt = now;
  if (pl.pose) { pl.moving = false; return; }
  let x = Number(msg.x), z = Number(msg.z), yaw = Number(msg.yaw);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  if (!Number.isFinite(yaw)) yaw = pl.yaw;
  const maxStep = PLAYER.speed * dt * 1.65 + 0.32;
  const dx = x - pl.x, dz = z - pl.z;
  const step = Math.hypot(dx, dz);
  if (step > maxStep) { x = pl.x + (dx / step) * maxStep; z = pl.z + (dz / step) * maxStep; }

  const vipOk = isVipName(pl.name) && !pl.jailed;
  // 클라이언트와 100% 같은 규칙으로 벽/감옥/VIP 처리 (축별 슬라이딩)
  const res = resolveMove(pl.x, pl.z, x, z, { jailed: pl.jailed, vipAllowed: vipOk });
  x = res.x; z = res.z;

  // VIP 문 앞에서 권한 없는 사람이 들어가려 하면 안내
  if (!pl.jailed && !vipOk && (x !== msg.x || z !== msg.z)) {
    // 새 목표가 VIP 안이었는지 확인 (안내 스팸 방지: 1.5초에 한 번)
    const tx = Number(msg.x), tz = Number(msg.z);
    if (insideVip(tx, tz, PLAYER.radius + 0.1) && now - (pl.lastVipNotice || 0) > 1500) {
      pl.lastVipNotice = now;
      const lt = G.vip.leaders.length ? G.vip.leaders.join(', ') : '아직 없음';
      notice(pl, `최다 패딩 발견자(현재 1등: ${lt} · ${G.vip.maxWins}회) 전용 VIP 공간입니다.`);
    }
  }

  // 패딩 산더미 위 이동: 걸어서 오를 수 있는 단차까지만, 공중에서는 점프로 올라탈 수 있음
  if (!pl.jailed) {
    const can = (tx, tz) => !moveBlockedAt(G.paddings, tx, tz, pl.y, pl.grounded);
    if (!can(x, z)) {
      if (can(x, pl.z)) z = pl.z;
      else if (can(pl.x, z)) x = pl.x;
      else { x = pl.x; z = pl.z; }
    }
  }
  pl.x = x; pl.z = z;
  pl.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  pl.moving = !!msg.moving;
}

function actionJump(pl) {
  const now = Date.now();
  if (pl.pose || !pl.grounded) return;
  if (now - (pl.lastJumpAt || 0) < 110) return;
  pl.lastJumpAt = now;
  pl.vy = PLAYER.jumpVel;
  pl.grounded = false;
}

// ---------------- 게임 액션 ----------------
function notice(pl, text, kind = 'warn') { wsSend(pl.ws, { t: 'notice', kind, text }); }

function standingOnPad(pl, pad) {
  // 패딩 위에 올라서 있으면 그 패딩은 집을 수 없음
  const bh = pad.y + PAD.th;
  return Math.abs(pl.y - bh) < 0.14 && Math.hypot(pad.x - pl.x, pad.z - pl.z) < PAD.r;
}

function actionPick(pl, id) {
  if (G.phase !== 'playing') return notice(pl, '라운드가 끝났습니다. 잠시 후 새 라운드가 시작됩니다.');
  if (pl.jailed) return notice(pl, '감옥에 갇혀 있는 동안에는 패딩을 집을 수 없습니다.');
  if (pl.pose) return notice(pl, '먼저 침대/소파에서 일어나 주세요.');
  if (pl.heldId != null) return notice(pl, '이미 패딩을 들고 있습니다.');
  const pad = G.padById.get(Number(id));
  if (!pad) return notice(pl, '없는 패딩입니다.');
  if (pad.state === 'held') return notice(pl, '다른 사람이 이미 들고 있는 패딩입니다.');
  if (pad.state !== 'pile') return notice(pl, '이미 버려진 패딩입니다.');
  if (!canReachPad(pl.x, pl.y, pl.z, pad)) return notice(pl, '조금 더 가까이 다가가야 닿을 수 있습니다.');
  if (isPadCovered(G.paddings, pad)) return notice(pl, '그 패딩은 다른 패딩 아래에 묻혀 있어 꺼낼 수 없습니다. 위 패딩을 먼저 치워 보세요.');
  if (standingOnPad(pl, pad)) return notice(pl, '밟고 서 있는 패딩은 집을 수 없습니다.');

  pad.origin = { x: pad.x, y: pad.y, z: pad.z, yaw: pad.yaw, lie: pad.lie, roll: pad.roll };
  pad.state = 'held';
  pad.heldBy = pl.id;
  pad.vx = pad.vy = pad.vz = 0; pad.asleep = true;
  G.sim.awake.delete(pad.id);
  pl.heldId = pad.id;
  markPadDelta(pad);

  // 빠진 자리 위 패딩들이 실제 중력으로 와르르 내려옴
  wakeAbovePad(pad);

  const ev = pushHistory('pick', `${pl.name}님이 패딩 하나를 집어 살펴보고 있습니다.`, pl);
  broadcast({ t: 'pad', id: pad.id, state: 'held', by: pl.id });
  broadcast({ t: 'event', event: ev });
  wsSend(pl.ws, { t: 'holding', id: pad.id, traits: pad.traits, code: pad.code });
}

function actionDiscard(pl, id) {
  if (G.phase !== 'playing') return;
  const pad = G.padById.get(Number(id));
  if (!pad || pl.heldId !== pad.id || pad.state !== 'held' || pad.heldBy !== pl.id) return notice(pl, '들고 있는 패딩이 아닙니다.');
  const wasReal = pad.real;
  const pos = { x: r2(pad.x), y: r2(pad.y), z: r2(pad.z) };
  pad.state = 'removed';
  pad.heldBy = null;
  pl.heldId = null;
  markPadDelta(pad);
  wakeAbovePad(pad);
  broadcast({ t: 'pad', id: pad.id, state: 'removed', by: pl.id, pos, fx: 'puff', reason: 'discard' });

  if (wasReal) {
    finishRound('fail', pl, `진짜 패딩이 버려졌습니다! 전체 실패!`).catch((e) => console.warn('finishRound', e.message));
  } else {
    const left = remainingCount();
    const ev = pushHistory('discard', `${pl.name}님이 패딩을 "펑" 하고 버렸습니다. (남은 패딩 ${left}개)`, pl);
    broadcast({ t: 'event', event: ev });
    store.logEvent(G.roundNo, 'discard', pl.name, pad.code, ev.text);
  }
  wsSend(pl.ws, { t: 'released', id: pad.id, chosen: wasReal ? 'discard-real' : 'discarded' });
}

function actionChoose(pl, id) {
  if (G.phase !== 'playing') return;
  const pad = G.padById.get(Number(id));
  if (!pad || pl.heldId !== pad.id || pad.state !== 'held' || pad.heldBy !== pl.id) return notice(pl, '들고 있는 패딩이 아닙니다.');
  const pos = { x: r2(pad.x), y: r2(pad.y), z: r2(pad.z) };
  pad.state = 'removed'; pad.heldBy = null; pl.heldId = null;
  markPadDelta(pad);
  wakeAbovePad(pad);
  broadcast({ t: 'pad', id: pad.id, state: 'removed', by: pl.id, pos, fx: 'puff', reason: 'choose' });
  if (pad.real) {
    wsSend(pl.ws, { t: 'released', id: pad.id, chosen: 'real' });
    finishRound('win', pl, `${pl.name}님이 동현의 패딩을 찾았습니다!`).catch((e) => console.warn('finishRound', e.message));
  } else {
    // 가짜 선택 → 감옥행
    const taken = new Set([...G.players.values()].filter((p) => p.jailed && p !== pl).map((p) => p.jailSlot || 0));
    let slot = 0; while (taken.has(slot)) slot++;
    pl.jailed = true; pl.jailSlot = slot; pl.pose = null;
    const spot = jailSpot(slot);
    pl.x = spot.x; pl.z = spot.z; pl.y = 0; pl.vy = 0; pl.grounded = true; pl.yaw = -Math.PI / 2; pl.moving = false;

    const left = remainingCount();
    const ev = pushHistory('jail', `${pl.name}님이 가짜 패딩을 선택했습니다! 감옥에 갇혔습니다. (남은 패딩 ${left}개)`, pl);
    broadcast({ t: 'event', event: ev });
    broadcast({ t: 'jailed', id: pl.id, slot });
    wsSend(pl.ws, { t: 'released', id: pad.id, chosen: 'fake' });
    wsSend(pl.ws, { t: 'youJailed', message: `${pl.name}님, 가짜 패딩을 선택해 감옥에 갇혔습니다. 다음 라운드까지 나올 수 없습니다.` });
    store.logEvent(G.roundNo, 'jail', pl.name, pad.code, ev.text);
  }
}

async function finishRound(type, actor, message) {
  G.phase = type === 'win' ? 'won' : 'failed';
  const now = Date.now();
  G.phaseEndsAt = now + ROUND_END_CEREMONY_MS;
  G.result = {
    type: type === 'win' ? 'win' : 'fail', message,
    byId: actor.id, byName: actor.name, byColorIdx: actor.colorIdx,
    at: now, endsAt: G.phaseEndsAt, roundNo: G.roundNo,
  };
  const ev = pushHistory(type === 'win' ? 'win' : 'fail', message, actor);
  broadcast({ t: 'result', result: G.result, event: ev });
  const durationMs = now - G.roundStartedAt;
  store.finishRound(G.roundNo, {
    result: type === 'win' ? 'win' : 'fail',
    winnerName: type === 'win' ? actor.name : null,
    failedBy: type === 'fail' ? actor.name : null,
    endedBy: actor.name,
    paddingsLeft: remainingCount(),
    durationMs,
  });
  if (type === 'win') {
    await store.addHallOfFame(actor.name, G.roundNo, durationMs);
    await refreshVip('win');
  }
  store.logEvent(G.roundNo, type, actor.name, null, message);
  console.log(`[round] #${G.roundNo} ${type} by ${actor.name} (${Math.round(durationMs / 1000)}s)`);
}

// ---------------- VIP 침대/소파 포즈 ----------------
function actionPose(pl, pose) {
  if (G.phase !== 'playing') return notice(pl, '라운드가 끝났습니다.');
  if (pl.jailed) return notice(pl, '감옥에서는 쉴 수 없습니다.');
  if (pl.heldId != null) return notice(pl, '패딩을 든 채로는 쉴 수 없습니다. 먼저 패딩을 정리해 주세요.');
  if (pose == null) {
    if (!pl.pose) return;
    const old = pl.pose;
    const spot = VIP_STAND[old] || VIP_STAND.bed;
    pl.pose = null;
    pl.x = spot.x; pl.z = spot.z; pl.y = VIP.floorY; pl.vy = 0; pl.grounded = true;
    wsSend(pl.ws, { t: 'poseSet', pose: null });
    return;
  }
  if (!isVipPlayer(pl)) {
    const lt = G.vip.leaders.length ? G.vip.leaders.join(', ') : '없음';
    return notice(pl, `최다 패딩 발견자(현재 1등: ${lt} · ${G.vip.maxWins}회) 전용 VIP 공간입니다.`);
  }
  if (!insideVip(pl.x, pl.z, 0.25)) return notice(pl, 'VIP 룸 안에서만 이용할 수 있습니다.');
  let target;
  if (pose === 'bed') {
    const b = VIP.bed;
    if (Math.hypot(pl.x - b.x, pl.z - b.z) > 2.3) return notice(pl, '침대에 더 가까이 가야 합니다.');
    target = { x: b.x, z: b.z + 0.32 };
  } else if (pose === 'sofa') {
    const s = VIP.sofa;
    if (Math.hypot(pl.x - s.x, pl.z - s.z) > 2.2) return notice(pl, '소파에 더 가까이 가야 합니다.');
    target = { x: s.x, z: s.z + 0.08 };
  } else return;
  pl.pose = pose;
  pl.x = target.x; pl.z = target.z; pl.y = VIP.floorY; pl.vy = 0; pl.grounded = true; pl.moving = false;
  wsSend(pl.ws, { t: 'poseSet', pose });
}

// ---------------- WebSocket ----------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function sanitizeName(raw) {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  if (!s) s = '익명';
  if ([...s].length > PLAYER.maxName) s = [...s].slice(0, PLAYER.maxName).join('');
  return s;
}

function uniqueName(base) {
  const names = new Set([...G.players.values()].map((p) => p.name));
  if (!names.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const cand = `${base}${i}`;
    if (!names.has(cand)) return cand;
  }
  return base + Math.floor(Math.random() * 1000);
}

function pickColorIdx() {
  const counts = new Array(PLAYER_COLORS.length).fill(0);
  for (const pl of G.players.values()) counts[pl.colorIdx]++;
  let best = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] < counts[best]) best = i;
  return best;
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let pl = null;

  ws.on('message', (buf) => {
    let msg; try { msg = JSON.parse(buf.toString()); } catch (_) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'join') {
      if (pl) return;
      const name = uniqueName(sanitizeName(msg.name));
      const id = G.nextPlayerId++;
      const colorIdx = pickColorIdx();
      const pts = spawnPoints(12);
      let best = 0, bestD = -1;
      for (let i = 0; i < pts.length; i++) {
        let minD = 1e9;
        for (const o of G.players.values()) minD = Math.min(minD, Math.hypot(o.x - pts[i].x, o.z - pts[i].z));
        if (minD > bestD) { bestD = minD; best = i; }
      }
      pl = {
        id, name, colorIdx, ws,
        x: pts[best].x, z: pts[best].z, y: 0, vy: 0, grounded: true, yaw: pts[best].yaw, moving: false,
        jailed: false, jailSlot: 0, heldId: null, pose: null,
        joinedAt: Date.now(), lastMoveAt: 0, lastChatAt: 0, lastActionAt: 0, lastJumpAt: 0, lastVipNotice: 0,
      };
      G.players.set(id, pl);

      wsSend(ws, {
        t: 'welcome', selfId: id, version: VERSION,
        player: { name, colorIdx },
        round: roundPayload(),
        players: playersPayload(),
        padStates: padStatesPayload(),
        vip: vipPayload(),
        events: G.history.slice(-30),
        config: { playersOnline: G.players.size, jumpVel: PLAYER.jumpVel, gravity: PLAYER.gravity, stepUp: PLAYER.stepUp },
      });
      broadcast({ t: 'pjoin', id, name, colorIdx }, id);
      const ev = pushHistory('join', `${name}님이 입장했습니다.`, pl);
      broadcast({ t: 'event', event: ev }, id);
      return;
    }

    if (!pl) return;

    if (msg.t === 'move') { applyMove(pl, msg); return; }
    if (msg.t === 'jump') { actionJump(pl); return; }
    if (msg.t === 'pose') { actionPose(pl, msg.pose ?? null); return; }
    if (msg.t === 'ping') { wsSend(ws, { t: 'pong', c: msg.c, now: Date.now() }); return; }
    if (msg.t === 'chat') {
      const now = Date.now();
      if (now - pl.lastChatAt < 500) return;
      let text = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
      if (!text) return;
      if ([...text].length > 120) text = [...text].slice(0, 120).join('');
      pl.lastChatAt = now;
      const ev = pushHistory('chat', text, pl);
      broadcast({ t: 'event', event: ev });
      return;
    }
    if (msg.t === 'pick' || msg.t === 'choose' || msg.t === 'discard') {
      const now = Date.now();
      if (now - pl.lastActionAt < 130) { notice(pl, '너무 빠른 입력입니다. 잠시 후 다시 시도해 주세요.'); return; }
      pl.lastActionAt = now;
      if (msg.t === 'pick') actionPick(pl, msg.id);
      else if (msg.t === 'choose') actionChoose(pl, msg.id);
      else actionDiscard(pl, msg.id);
      return;
    }
  });

  ws.on('close', () => {
    if (!pl) return;
    G.players.delete(pl.id);
    if (pl.heldId != null) {
      const pad = G.padById.get(pl.heldId);
      if (pad && pad.state === 'held' && pad.heldBy === pl.id) {
        pad.state = 'pile'; pad.heldBy = null;
        if (pad.origin) {
          pad.x = pad.origin.x; pad.y = pad.origin.y; pad.z = pad.origin.z;
          pad.yaw = pad.origin.yaw; pad.lie = pad.origin.lie; pad.roll = pad.origin.roll;
        }
        pad.vx = pad.vy = pad.vz = 0; pad.asleep = false;
        G.sim.wake(pad);
        markPadDelta(pad);
        broadcast({ t: 'pad', id: pad.id, state: 'pile', pos: { x: r2(pad.x), y: r2(pad.y), z: r2(pad.z), yaw: r3(pad.yaw), lie: r3(pad.lie), roll: r3(pad.roll) } });
      }
      pl.heldId = null;
    }
    broadcast({ t: 'pleave', id: pl.id });
    const ev = pushHistory('leave', `${pl.name}님이 나갔습니다.`, pl);
    broadcast({ t: 'event', event: ev });
  });
  ws.on('error', () => {});
});

// ---------------- 게임 루프 (20Hz) ----------------
let lastTick = Date.now();
let loopBusy = false;
setInterval(() => {
  if (loopBusy) return;
  loopBusy = true;
  try {
    const now = Date.now();
    const dt = Math.min(0.1, (now - lastTick) / 1000) || TICK_MS / 1000;
    lastTick = now;
    G.tickCount++;

    if (G.phase !== 'playing' && now >= G.phaseEndsAt) newRound();

    // 플레이어 물리(점프·지면)
    tickPlayers(dt);
    // 플레이어 → 패딩 밀침
    pushPadsByPlayers();
    // 패딩 물리 (2 서브스텝)
    if (G.sim && G.sim.awake.size > 0) {
      G.sim.step(dt / 2);
      G.sim.step(dt / 2);
      for (const id of G.sim.changed) {
        const p = G.padById.get(id);
        if (p) markPadDelta(p);
      }
    }
    // 변경된 패딩만 델타 브로드캐스트
    if (G.pendingPadDelta.size > 0) {
      broadcast({ t: 'pd', p: [...G.pendingPadDelta.values()] });
      G.pendingPadDelta.clear();
    }

    // 플레이어 스냅샷 (20Hz)
    if (G.players.size > 0) {
      const arr = [];
      for (const pl of G.players.values()) {
        let flags = 0;
        if (pl.moving) flags |= 1;
        if (pl.jailed) flags |= 2;
        if (pl.heldId != null) flags |= 4;
        if (isVipPlayer(pl)) flags |= 8;
        if (pl.grounded) flags |= 16;
        const pose = pl.pose === 'bed' ? 1 : pl.pose === 'sofa' ? 2 : 0;
        arr.push([pl.id, r2(pl.x), r2(pl.y), r2(pl.z), r3(pl.yaw), flags, pose]);
      }
      broadcast({ t: 'ps', p: arr });
    }
  } finally {
    loopBusy = false;
  }
}, TICK_MS);

// WebSocket 하트비트
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  }
}, 30000);

// ---------------- HTTP API ----------------
app.get('/api/health', async (req, res) => {
  const ping = await store.ping();
  let jailed = 0;
  for (const pl of G.players.values()) if (pl.jailed) jailed++;
  res.json({
    ok: true, version: VERSION, name: '동현의 패딩 찾기',
    db: { driver: store.driver, ok: ping >= 0, pingMs: ping },
    online: G.players.size, jailed, paddingsLeft: remainingCount(), held: heldCount(),
    awakePads: G.sim ? G.sim.awake.size : 0,
    round: { no: G.roundNo, phase: G.phase, startedAt: G.roundStartedAt, endsAt: G.phaseEndsAt, seed: G.seed },
    vip: vipPayload(),
    uptimeSec: Math.round((Date.now() - G.startedAt) / 1000),
  });
});

app.get('/api/stats', async (req, res) => {
  const stats = await store.getStats();
  let jailed = 0;
  for (const pl of G.players.values()) if (pl.jailed) jailed++;
  res.json({
    ok: true, ...stats,
    vip: vipPayload(),
    live: { online: G.players.size, jailed, paddingsLeft: remainingCount(), roundNo: G.roundNo, phase: G.phase },
  });
});

app.get('/api/rounds', async (req, res) => {
  const stats = await store.getStats();
  res.json({ ok: true, current: { no: G.roundNo, phase: G.phase, startedAt: G.roundStartedAt, paddingsLeft: remainingCount() }, recent: stats.recentRounds });
});

app.get('/api/hall-of-fame', async (req, res) => {
  const stats = await store.getStats();
  res.json({ ok: true, hallOfFame: stats.hallOfFame, vip: vipPayload() });
});

app.get('/api/vip', (req, res) => {
  res.json({ ok: true, ...vipPayload() });
});

app.get('/api/events', (req, res) => {
  res.json({ ok: true, events: G.history.slice(-30), roundNo: G.roundNo });
});

app.use((req, res) => { res.status(404).json({ ok: false, error: 'not_found' }); });

// ---------------- 부팅 ----------------
const lastNo = await store.getLastRoundNo().catch(() => 0);
G.roundNo = lastNo;
await refreshVip('');
newRound();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[donghyun-padding-game] listening on :${PORT} v${VERSION} db=${store.driver} vip=${JSON.stringify(G.vip.leaders)}`);
});

process.on('SIGTERM', async () => { try { await store.close(); } catch (_) {} process.exit(0); });
process.on('SIGINT', async () => { try { await store.close(); } catch (_) {} process.exit(0); });
