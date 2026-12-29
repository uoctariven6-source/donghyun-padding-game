// 《동현의 패딩 찾기》 — Express + ws 실시간 멀티플레이 서버 (권위형 게임 상태 + 산더미 물리)
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  VERSION, HALL, JAIL, PILE, PLAYER, PLAYER_COLORS,
  generateLayout, spawnPoints, jailSpot, insideJail, clamp,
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
  paddings: [],       // [{ id, code, traits, real, kind, state, heldBy, x,y,z,yaw,lie,roll, vx,vy,vz, awake, origin }]
  padById: new Map(),
  phase: 'playing',   // playing | won | failed
  phaseEndsAt: 0,
  roundStartedAt: 0,
  result: null,
  players: new Map(), // id -> player
  nextPlayerId: 1,
  awake: new Set(),
  pendingPadDelta: new Map(),
  history: [],        // 최근 이벤트/채팅 (최대 40)
  historySeq: 1,
  tickCount: 0,
  startedAt: Date.now(),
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

function roundPayload() {
  return {
    no: G.roundNo, seed: G.seed, targetTraits: G.target, phase: G.phase,
    startedAt: G.roundStartedAt, endsAt: G.phaseEndsAt, result: G.result,
  };
}

function playersPayload() {
  const arr = [];
  for (const pl of G.players.values()) {
    arr.push({ id: pl.id, name: pl.name, colorIdx: pl.colorIdx, x: pl.x, z: pl.z, yaw: pl.yaw, jailed: pl.jailed, held: pl.heldId != null });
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
  G.pendingPadDelta.set(p.id, [p.id, Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.z * 100) / 100,
    Math.round(p.yaw * 1000) / 1000, Math.round(p.lie * 1000) / 1000, Math.round(p.roll * 1000) / 1000]);
}

// ---------------- 라운드 시작 ----------------
function spawnForPlayers() {
  const pts = spawnPoints(12);
  const used = new Set();
  for (const pl of G.players.values()) {
    // 가장 한산한 스폰 지점 선택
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
    pl.x = pts[best].x; pl.z = pts[best].z; pl.yaw = pts[best].yaw;
  }
}

function newRound(seed = null) {
  G.roundNo += 1;
  G.seed = seed != null ? seed >>> 0 : ((Math.random() * 0xffffffff) >>> 0);
  const layout = generateLayout(G.seed);
  const positions = layout.positions;
  G.target = layout.target;
  G.paddings = layout.paddings.map((d, i) => ({
    id: d.id, code: d.code, traits: d.traits, real: d.real, kind: d.kind,
    state: 'pile', heldBy: null,
    x: positions[i].x, y: positions[i].y, z: positions[i].z,
    yaw: positions[i].yaw, lie: positions[i].lie, roll: positions[i].roll,
    vx: 0, vy: 0, vz: 0, awake: false, origin: null,
  }));
  G.padById = new Map(G.paddings.map((p) => [p.id, p]));
  G.phase = 'playing';
  G.phaseEndsAt = 0;
  G.roundStartedAt = Date.now();
  G.result = null;
  G.awake.clear();
  G.pendingPadDelta.clear();

  // 플레이어 석방 + 홀딩 해제 + 스폰 재배치
  for (const pl of G.players.values()) { pl.heldId = null; pl.jailed = false; pl.jailSlot = 0; }
  spawnForPlayers();

  const ev = pushHistory('round', `라운드 #${G.roundNo} 시작! 강당에 패딩 500개가 새로 쌓였습니다.`);
  broadcast({ t: 'round', round: roundPayload(), players: playersPayload(), event: ev });
  store.createRound(G.roundNo, G.seed, G.target);
  console.log(`[round] #${G.roundNo} seed=${G.seed} target=${JSON.stringify(G.target)}`);
}

// ---------------- 산더미 물리 ----------------
function wakePad(p) {
  if (p.state !== 'pile') return;
  if (!p.awake) { p.awake = true; G.awake.add(p.id); }
  if (p.vy > 0) p.vy = 0;
}

// 패딩이 빠진 자리 위의 열(기둥)을 깨워 미끄러져 내려오게 함
function wakeColumnAbove(x, y, z, radius = 0.8, height = 2.7) {
  const r2 = radius * radius;
  for (const q of G.paddings) {
    if (q.state !== 'pile') continue;
    const dx = q.x - x, dz = q.z - z;
    if (dx * dx + dz * dz < r2 && q.y > y + 0.04 && q.y < y + height) wakePad(q);
  }
}

function isCovered(p) {
  for (const q of G.paddings) {
    if (q === p || q.state !== 'pile') continue;
    const dx = q.x - p.x, dz = q.z - p.z;
    if (dx * dx + dz * dz < 0.58 * 0.58 && q.y > p.y + 0.34) return true;
  }
  return false;
}

function simulatePile(dt) {
  if (G.awake.size === 0) return;
  const ids = [...G.awake];
  const half = PLAYER.halfThick;
  for (const id of ids) {
    const p = G.padById.get(id);
    if (!p || p.state !== 'pile') { G.awake.delete(id); continue; }
    p.vy -= 16 * dt;
    let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;

    // 지지면 탐색: 현재보다 아래에 있는 패딩 중 수평거리 < 0.60 인 것의 윗면 최댓값
    let restY = half;
    let support = null;
    for (let j = 0; j < G.paddings.length; j++) {
      const q = G.paddings[j];
      if (q === p || q.state !== 'pile') continue;
      if (q.y > p.y + 0.06) continue;
      const dx = nx - q.x, dz = nz - q.z;
      if (dx * dx + dz * dz > 0.6 * 0.6) continue;
      const top = q.y + 0.315;
      if (top > restY) { restY = top; support = q; }
    }

    // 경사면 미끄러짐: 지지 패딩 중심에서 바깥쪽으로
    if (support) {
      const dx = nx - support.x, dz = nz - support.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.02) { p.vx += (dx / d) * 1.5 * dt; p.vz += (dz / d) * 1.5 * dt; }
    } else if (ny > half + 0.15) {
      // 지지대 없이 공중/높은 곳이면 산 중앙에서 바깥쪽으로 흘러내림
      const rc = Math.hypot(nx - PILE.x, nz - PILE.z);
      if (rc > 0.15) { p.vx += ((nx - PILE.x) / rc) * 0.8 * dt; p.vz += ((nz - PILE.z) / rc) * 0.8 * dt; }
    }

    // 마찰
    p.vx *= 0.86; p.vz *= 0.86;

    // 바닥/지지면 충돌
    let settled = false;
    if (ny <= restY) {
      const impact = -p.vy;
      ny = restY;
      p.vy = impact > 1.5 ? impact * 0.16 : 0;
      if (impact > 1.0) {
        const a = Math.random() * Math.PI * 2;
        p.vx += Math.cos(a) * impact * 0.11;
        p.vz += Math.sin(a) * impact * 0.11;
        p.roll += (Math.random() - 0.5) * 0.35;
      }
      const hs = Math.hypot(p.vx, p.vz);
      const grounded = restY <= half + 0.03 || support !== null;
      if (grounded && hs < 0.24 && Math.abs(p.vy) < 0.5) {
        p.vx = 0; p.vz = 0; p.vy = 0; p.y = restY;
        p.awake = false; G.awake.delete(id);
        settled = true;
      }
    }

    // 회전(구르기) 및 경계 제한
    const hs2 = Math.hypot(p.vx, p.vz);
    if (!settled && hs2 > 0.03) p.roll += hs2 * dt * 2.4;
    nx = clamp(nx, HALL.minX + 0.7, HALL.maxX - 0.7);
    nz = clamp(nz, HALL.minZ + 0.7, HALL.maxZ - 0.7);
    // 감옥 영역으로는 굴러 들어가지 않게
    if (nx > JAIL.minX - 0.4 && nx < JAIL.maxX + 0.4 && nz > JAIL.minZ - 0.4 && nz < JAIL.maxZ + 0.4) {
      nx = p.x; nz = p.z; p.vx *= -0.2; p.vz *= -0.2;
    }
    // 산 정상 한계(너무 멀리 굴러가면 멈춤)
    const rc2 = Math.hypot(nx - PILE.x, nz - PILE.z);
    if (rc2 > PILE.radius + 2.4) {
      const k = (PILE.radius + 2.4) / rc2;
      nx = PILE.x + (nx - PILE.x) * k; nz = PILE.z + (nz - PILE.z) * k;
      p.vx *= 0.3; p.vz *= 0.3;
    }

    const moved = Math.abs(nx - p.x) > 0.0005 || Math.abs(ny - p.y) > 0.0005 || Math.abs(nz - p.z) > 0.0005 || !settled;
    p.x = nx; p.y = ny; p.z = nz;
    if (moved) markPadDelta(p);
  }
}

// 플레이어가 산더미 가장자리 패딩을 밟거나 밀면 살짝 밀려남
function pushPadsByPlayers() {
  for (const pl of G.players.values()) {
    if (pl.jailed) continue;
    for (let j = 0; j < G.paddings.length; j++) {
      const q = G.paddings[j];
      if (q.state !== 'pile' || q.y > 1.7) continue;
      const dx = q.x - pl.x, dz = q.z - pl.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.72 * 0.72 || d2 < 1e-4) continue;
      const d = Math.sqrt(d2);
      const overlap = 0.72 - d;
      const push = overlap * 0.9;
      q.vx += (dx / d) * push; q.vz += (dz / d) * push;
      wakePad(q);
      markPadDelta(q);
    }
  }
}

// ---------------- 플레이어 위치 ----------------
const HALL_MARGIN = 0.5;
function applyMove(pl, msg) {
  const now = Date.now();
  const dt = Math.min(0.4, Math.max(0.02, (now - (pl.lastMoveAt || now)) / 1000));
  pl.lastMoveAt = now;
  let x = Number(msg.x), z = Number(msg.z), yaw = Number(msg.yaw);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  if (!Number.isFinite(yaw)) yaw = pl.yaw;
  const maxStep = PLAYER.speed * dt * 1.65 + 0.25;
  const dx = x - pl.x, dz = z - pl.z;
  const step = Math.hypot(dx, dz);
  if (step > maxStep) { x = pl.x + (dx / step) * maxStep; z = pl.z + (dz / step) * maxStep; }

  if (pl.jailed) {
    x = clamp(x, JAIL.minX + 0.42, JAIL.maxX - 0.42);
    z = clamp(z, JAIL.minZ + 0.42, JAIL.maxZ - 0.42);
  } else {
    x = clamp(x, HALL.minX + HALL_MARGIN, HALL.maxX - HALL_MARGIN);
    z = clamp(z, HALL.minZ + HALL_MARGIN, HALL.maxZ - HALL_MARGIN);
    // 감옥 철창 안으로는 못 들어감
    if (x > JAIL.minX - 0.45 && x < JAIL.maxX + 0.45 && z > JAIL.minZ - 0.45 && z < JAIL.maxZ + 0.45) {
      x = pl.x; z = pl.z;
    }
    // 패딩 산더미 속으로는 못 들어감 (원 밖으로 밀어냄)
    const rx = x - PILE.x, rz = z - PILE.z;
    const rd = Math.hypot(rx, rz);
    if (rd < PILE.blockRadius) {
      if (rd < 0.01) { x = PILE.x + PILE.blockRadius; z = PILE.z; }
      else { x = PILE.x + (rx / rd) * PILE.blockRadius; z = PILE.z + (rz / rd) * PILE.blockRadius; }
    }
  }
  pl.x = x; pl.z = z;
  pl.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  pl.moving = !!msg.moving;
}

// ---------------- 게임 액션 ----------------
function notice(pl, text, kind = 'warn') { wsSend(pl.ws, { t: 'notice', kind, text }); }

function actionPick(pl, id) {
  if (G.phase !== 'playing') return notice(pl, '라운드가 끝났습니다. 잠시 후 새 라운드가 시작됩니다.');
  if (pl.jailed) return notice(pl, '감옥에 갇혀 있는 동안에는 패딩을 집을 수 없습니다.');
  if (pl.heldId != null) return notice(pl, '이미 패딩을 들고 있습니다.');
  const pad = G.padById.get(Number(id));
  if (!pad) return notice(pl, '없는 패딩입니다.');
  if (pad.state === 'held') return notice(pl, '다른 사람이 이미 들고 있는 패딩입니다.');
  if (pad.state !== 'pile') return notice(pl, '이미 버려진 패딩입니다.');
  const d = Math.hypot(pad.x - pl.x, pad.y - 1.45, pad.z - pl.z);
  if (d > PLAYER.reach + 0.3) return notice(pl, '조금 더 가까이 다가가야 닿을 수 있습니다.');
  if (isCovered(pad)) return notice(pl, '그 패딩은 다른 패딩 아래에 묻혀 있어 꺼낼 수 없습니다.');

  pad.origin = { x: pad.x, y: pad.y, z: pad.z, yaw: pad.yaw, lie: pad.lie, roll: pad.roll };
  pad.state = 'held';
  pad.heldBy = pl.id;
  pad.vx = pad.vy = pad.vz = 0; pad.awake = false;
  G.awake.delete(pad.id);
  pl.heldId = pad.id;
  markPadDelta(pad);

  // 빠진 자리 위 패딩들이 미끄러져 내려옴
  wakeColumnAbove(pad.origin.x, pad.origin.y, pad.origin.z);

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
  pad.state = 'removed';
  pad.heldBy = null;
  pl.heldId = null;
  markPadDelta(pad);
  wakeColumnAbove(pad.x, pad.y, pad.z);
  broadcast({ t: 'pad', id: pad.id, state: 'removed', by: pl.id });

  if (wasReal) {
    finishRound('fail', pl, `진짜 패딩이 버려졌습니다! 전체 실패!`);
  } else {
    const left = remainingCount();
    const ev = pushHistory('discard', `${pl.name}님이 패딩을 버렸습니다. (남은 패딩 ${left}개)`, pl);
    broadcast({ t: 'event', event: ev });
    store.logEvent(G.roundNo, 'discard', pl.name, pad.code, ev.text);
  }
  wsSend(pl.ws, { t: 'released', id: pad.id, chosen: wasReal ? 'discard-real' : 'discarded' });
}

function actionChoose(pl, id) {
  if (G.phase !== 'playing') return;
  const pad = G.padById.get(Number(id));
  if (!pad || pl.heldId !== pad.id || pad.state !== 'held' || pad.heldBy !== pl.id) return notice(pl, '들고 있는 패딩이 아닙니다.');
  if (pad.real) {
    pad.state = 'removed'; pad.heldBy = null; pl.heldId = null;
    markPadDelta(pad);
    wakeColumnAbove(pad.x, pad.y, pad.z);
    broadcast({ t: 'pad', id: pad.id, state: 'removed', by: pl.id });
    wsSend(pl.ws, { t: 'released', id: pad.id, chosen: 'real' });
    finishRound('win', pl, `${pl.name}님이 동현의 패딩을 찾았습니다!`);
  } else {
    // 가짜 선택 → 감옥행
    pad.state = 'removed'; pad.heldBy = null; pl.heldId = null;
    markPadDelta(pad);
    wakeColumnAbove(pad.x, pad.y, pad.z);
    broadcast({ t: 'pad', id: pad.id, state: 'removed', by: pl.id });

    // 감옥 빈 자리 배정
    const taken = new Set([...G.players.values()].filter((p) => p.jailed && p !== pl).map((p) => p.jailSlot || 0));
    let slot = 0; while (taken.has(slot)) slot++;
    pl.jailed = true; pl.jailSlot = slot;
    const spot = jailSpot(slot);
    pl.x = spot.x; pl.z = spot.z; pl.yaw = -Math.PI / 2; pl.moving = false; // 철창 밖(+X)을 바라봄

    const left = remainingCount();
    const ev = pushHistory('jail', `${pl.name}님이 가짜 패딩을 선택했습니다! 감옥에 갇혔습니다. (남은 패딩 ${left}개)`, pl);
    broadcast({ t: 'event', event: ev });
    broadcast({ t: 'jailed', id: pl.id, slot });
    wsSend(pl.ws, { t: 'released', id: pad.id, chosen: 'fake' });
    wsSend(pl.ws, { t: 'youJailed', message: `${pl.name}님, 가짜 패딩을 선택해 감옥에 갇혔습니다. 다음 라운드까지 나올 수 없습니다.` });
    store.logEvent(G.roundNo, 'jail', pl.name, pad.code, ev.text);
  }
}

function finishRound(type, actor, message) {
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
  if (type === 'win') store.addHallOfFame(actor.name, G.roundNo, durationMs);
  store.logEvent(G.roundNo, type, actor.name, null, message);
  console.log(`[round] #${G.roundNo} ${type} by ${actor.name} (${Math.round(durationMs / 1000)}s)`);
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
      // 스폰: 비어 있는 스폰 지점
      const pts = spawnPoints(12);
      let best = 0, bestD = -1;
      for (let i = 0; i < pts.length; i++) {
        let minD = 1e9;
        for (const o of G.players.values()) minD = Math.min(minD, Math.hypot(o.x - pts[i].x, o.z - pts[i].z));
        if (minD > bestD) { bestD = minD; best = i; }
      }
      pl = {
        id, name, colorIdx, ws,
        x: pts[best].x, z: pts[best].z, yaw: pts[best].yaw, moving: false,
        jailed: false, jailSlot: 0, heldId: null,
        joinedAt: Date.now(), lastMoveAt: 0, lastChatAt: 0, lastActionAt: 0,
      };
      G.players.set(id, pl);

      wsSend(ws, {
        t: 'welcome', selfId: id, version: VERSION,
        player: { name, colorIdx },
        round: roundPayload(),
        players: playersPayload(),
        padStates: padStatesPayload(),
        events: G.history.slice(-30),
        config: { playersOnline: G.players.size },
      });
      broadcast({ t: 'pjoin', id, name, colorIdx }, id);
      const ev = pushHistory('join', `${name}님이 입장했습니다.`, pl);
      broadcast({ t: 'event', event: ev }, id);
      return;
    }

    if (!pl) return;

    if (msg.t === 'move') { applyMove(pl, msg); return; }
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
      if (now - pl.lastActionAt < 180) { notice(pl, '너무 빠른 입력입니다. 잠시 후 다시 시도해 주세요.'); return; }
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
    // 들고 있던 패딩은 원위치로
    if (pl.heldId != null) {
      const pad = G.padById.get(pl.heldId);
      if (pad && pad.state === 'held' && pad.heldBy === pl.id) {
        pad.state = 'pile'; pad.heldBy = null;
        if (pad.origin) { pad.x = pad.origin.x; pad.y = pad.origin.y; pad.z = pad.origin.z; pad.yaw = pad.origin.yaw; pad.lie = pad.origin.lie; pad.roll = pad.origin.roll; }
        pad.vx = pad.vy = pad.vz = 0;
        markPadDelta(pad);
        broadcast({ t: 'pad', id: pad.id, state: 'pile', pos: { x: pad.x, y: pad.y, z: pad.z, yaw: pad.yaw, lie: pad.lie, roll: pad.roll } });
      }
      pl.heldId = null;
    }
    broadcast({ t: 'pleave', id: pl.id });
    const ev = pushHistory('leave', `${pl.name}님이 나갔습니다.`, pl);
    broadcast({ t: 'event', event: ev });
  });
  ws.on('error', () => {});
});

// ---------------- 게임 루프 ----------------
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000) || TICK_MS / 1000;
  lastTick = now;
  G.tickCount++;

  if (G.phase !== 'playing' && now >= G.phaseEndsAt) newRound();

  simulatePile(dt);
  if (G.tickCount % 2 === 0) pushPadsByPlayers();

  // 플레이어 스냅샷 (20Hz)
  if (G.players.size > 0) {
    const arr = [];
    for (const pl of G.players.values()) {
      let flags = 0;
      if (pl.moving) flags |= 1;
      if (pl.jailed) flags |= 2;
      if (pl.heldId != null) flags |= 4;
      arr.push([pl.id, Math.round(pl.x * 100) / 100, Math.round(pl.z * 100) / 100, Math.round(pl.yaw * 1000) / 1000, flags]);
    }
    broadcast({ t: 'ps', p: arr });
  }
  // 패딩 위치 델타 (10Hz)
  if (G.tickCount % 2 === 0 && G.pendingPadDelta.size > 0) {
    broadcast({ t: 'pd', p: [...G.pendingPadDelta.values()] });
    G.pendingPadDelta.clear();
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
    round: { no: G.roundNo, phase: G.phase, startedAt: G.roundStartedAt, endsAt: G.phaseEndsAt },
    uptimeSec: Math.round((Date.now() - G.startedAt) / 1000),
  });
});

app.get('/api/stats', async (req, res) => {
  const stats = await store.getStats();
  let jailed = 0;
  for (const pl of G.players.values()) if (pl.jailed) jailed++;
  res.json({
    ok: true, ...stats,
    live: { online: G.players.size, jailed, paddingsLeft: remainingCount(), roundNo: G.roundNo, phase: G.phase },
  });
});

app.get('/api/rounds', async (req, res) => {
  const stats = await store.getStats();
  res.json({ ok: true, current: { no: G.roundNo, phase: G.phase, startedAt: G.roundStartedAt, paddingsLeft: remainingCount() }, recent: stats.recentRounds });
});

app.get('/api/hall-of-fame', async (req, res) => {
  const stats = await store.getStats();
  res.json({ ok: true, hallOfFame: stats.hallOfFame });
});

app.get('/api/events', (req, res) => {
  res.json({ ok: true, events: G.history.slice(-30), roundNo: G.roundNo });
});

app.use((req, res) => { res.status(404).json({ ok: false, error: 'not_found' }); });

// ---------------- 부팅 ----------------
const lastNo = await store.getLastRoundNo().catch(() => 0);
G.roundNo = lastNo;
newRound();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[donghyun-padding-game] listening on :${PORT} v${VERSION} db=${store.driver}`);
});

process.on('SIGTERM', async () => { try { await store.close(); } catch (_) {} process.exit(0); });
process.on('SIGINT', async () => { try { await store.close(); } catch (_) {} process.exit(0); });
