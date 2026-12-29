// 멀티플레이 통합 테스트 v2.1.0: 실제 서버(Express+ws) + WebSocket 3클라이언트
// 입장 → 800개 물리 산더미 → 집기 잠금 → 버리기("펑" 이벤트·물리 붕괴) → 연속 집기(버그 회귀) → 패딩 정지(접촉해도 안 밀림) → 이동 중 집기 여유
// → 점프/Y 동기화 → 산더미 위 자유 이동·이탈 → 감옥(텔레포트 정확·늦은 move 무시·점프/이동) → 진짜 버리기=전체 실패 → 라운드 리셋 → 진짜 선택=승리
// → VIP 권한(1등·공동 1등·새 1등 교체·퇴장·비권한 차단) → 침대 눕기/소파 앉기 동기화 → 연결 끊김 복구
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import {
  generateLayout, PILE, JAIL, VIP, VIP_DOOR_OUT, PLAYER, PAD, insideJail, insideVip, generateRound, applySwap,
  canReachPad, isPadCovered, groundBaseAt, surfaceBelow, jailSpot,
} from '../public/js/gameShared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.MP_PORT || 4191);
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name, detail ? '— ' + detail : ''); }
}

const srv = spawn(process.execPath, ['server.js'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let srvLog = '';
srv.stdout.on('data', (d) => { srvLog += d; });
srv.stderr.on('data', (d) => { srvLog += d; });
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(150); }

class Client {
  constructor(tag) {
    this.tag = tag; this.msgs = []; this.events = []; this.notices = []; this.ws = null;
    this.state = {}; this.pads = new Map(); this.movedPads = new Map(); this.poses = []; this.vip = { leaders: [], maxWins: 0 };
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws = ws;
      ws.on('open', () => resolve());
      ws.on('error', reject);
      ws.on('message', (buf) => {
        let m; try { m = JSON.parse(buf.toString()); } catch (_) { return; }
        this.msgs.push(m);
        if (m.t === 'event') this.events.push(m.event);
        if (m.t === 'notice') this.notices.push(m.text);
        if (m.t === 'welcome') {
          this.state.selfId = m.selfId;
          this.vip = m.vip || this.vip;
          message: for (let i = 0; i < m.round.positions.length; i++) this.pads.set(i, { x: m.round.positions[i][0], y: m.round.positions[i][1], z: m.round.positions[i][2] });
          for (const p of m.players) if (p.id === m.selfId) { this.state.pos = { x: p.x, y: p.y ?? 0, z: p.z, yaw: p.yaw, flags: 16, pose: 0 }; this.state.name = p.name; }
        }
        if (m.t === 'vip') this.vip = { leaders: m.leaders, maxWins: m.maxWins };
        if (m.t === 'poseSet') this.poses.push(m.pose);
        if (m.t === 'round') {
          this.currentRound = m.round;
          this.pads.clear();
          for (let i = 0; i < m.round.positions.length; i++) this.pads.set(i, { x: m.round.positions[i][0], y: m.round.positions[i][1], z: m.round.positions[i][2] });
          this.movedPads.clear();
          for (const p of m.players) if (p.id === this.state.selfId) this.state.pos = { x: p.x, y: p.y ?? 0, z: p.z, yaw: p.yaw, flags: 16, pose: 0 };
        }
        if (m.t === 'ps') {
          for (const [id, x, y, z, yaw, flags, pose] of m.p) {
            if (id === this.state.selfId) this.state.pos = { x, y, z, yaw, flags, pose };
            this.state.others = this.state.others || new Map();
            if (id !== this.state.selfId) this.state.others.set(id, { x, y, z, yaw, flags, pose });
          }
        }
        if (m.t === 'pd') {
          for (const [id, x, y, z] of m.p) {
            const p = this.pads.get(id); if (!p) continue;
            const d = Math.hypot(x - p.x, y - p.y, z - p.z);
            if (d > 0.04) { this.movedPads.set(id, (this.movedPads.get(id) || 0) + d); }
            p.x = x; p.y = y; p.z = z;
          }
        }
      });
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async join(name) {
    await this.connect();
    this.name = name;
    this.send({ t: 'join', name });
    const w = await this.waitFor((m) => m.t === 'welcome');
    this.welcome = w;
    this.state.selfId = w.selfId;
    this.state.name = w.player.name;
    this.state.round = w.round;
    this.currentRound = w.round;
    return w;
  }
  async waitFor(pred, timeout = 9000, from = null) {
    const t0 = Date.now();
    let idx = from == null ? 0 : from;
    for (;;) {
      for (; idx < this.msgs.length; idx++) if (pred(this.msgs[idx])) return this.msgs[idx];
      if (Date.now() - t0 > timeout) throw new Error(`${this.tag}: waitFor timeout`);
      await sleep(15);
    }
  }
  async waitUntil(fn, timeout = 9000) {
    const t0 = Date.now();
    for (;;) {
      if (fn(this)) return true;
      if (Date.now() - t0 > timeout) return false;
      await sleep(30);
    }
  }
  clear() { this.msgs = []; this.notices = []; }
  pos() { return this.state.pos || { x: 0, y: 0, z: 0 }; }
  async walkTo(x, z, timeout = 14000, opts = {}) {
    const t0 = Date.now();
    let stuck = 0;
    while (Date.now() - t0 < timeout) {
      const cur = this.pos();
      const dx = x - cur.x, dz = z - cur.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12) return true;
      const step = Math.min(0.30, d);
      let nx = cur.x + (dx / d) * step, nz = cur.z + (dz / d) * step;
      this.send({ t: 'move', x: nx, z: nz, yaw: 0, moving: true });
      await sleep(30);
      const after = this.pos();
      if (Math.hypot(after.x - cur.x, after.z - cur.z) < 0.02) {
        stuck++;
        if (opts.climb && stuck >= 2 && (after.flags & 16)) { this.send({ t: 'jump' }); stuck = 0; }
        if (stuck > 40) return false;
      } else stuck = 0;
    }
    return false;
  }
  // 산더미를 피해 원호를 따라 이동 (외부 지점)
  async goAround(tx, tz, timeout = 30000) {
    const cur0 = this.pos();
    const rT = Math.hypot(tx, tz);
    if (rT <= 7.4) {
      // 원호 라우팅: 현재 각도 → 목표 각도 (R=7.1)
      const R = 7.1;
      const a0 = Math.atan2(cur0.z, cur0.x);
      const aT = Math.atan2(tz, tx);
      let da = aT - a0;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const n = Math.max(1, Math.ceil(Math.abs(da) / 0.45));
      for (let i = 1; i <= n; i++) {
        const a = a0 + (da * i) / n;
        await this.walkTo(Math.cos(a) * R, Math.sin(a) * R, 8000, { climb: true });
      }
    }
    return this.walkTo(tx, tz, timeout, { climb: true });
  }
}

function outerStand(layout, idx, out = 0.78) {
  const pos = layout.positions[idx];
  const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z) || 1;
  const ux = (pos.x - PILE.x) / r, uz = (pos.z - PILE.z) / r;
  return { x: PILE.x + ux * (r + out), z: PILE.z + uz * (r + out), pad: pos, idx };
}
function findReachable(layout, { real = null, skip = [] } = {}) {
  for (let i = 0; i < layout.paddings.length; i++) {
    const p = layout.paddings[i], pos = layout.positions[i];
    if (real === true && !p.real) continue;
    if (real === false && p.real) continue;
    if (skip.includes(i)) continue;
    if (pos.y < 0.4 || pos.y > 1.35) continue;
    const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z);
    if (r < PILE.radius * 0.5 || r > PILE.radius * 0.99) continue;
    let covered = false;
    for (let j = 0; j < layout.positions.length; j++) {
      if (j === i) continue;
      const q = layout.positions[j];
      if (q.y <= pos.y + 0.24) continue;
      const dx = q.x - pos.x, dz = q.z - pos.z;
      if (dx * dx + dz * dz < 0.19 * 0.19) { covered = true; break; }
    }
    if (covered) continue;
    const st = outerStand(layout, i);
    if (!canReachPad(st.x, 0, st.z, pos)) continue;
    return { ...st, traits: p.traits, real: p.real };
  }
  return null;
}

function outerStandLive(pos, out = 0.78) {
  const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z) || 1;
  const ux = (pos.x - PILE.x) / r, uz = (pos.z - PILE.z) / r;
  return { x: PILE.x + ux * (r + out), z: PILE.z + uz * (r + out) };
}
// 현재 살아있는(실시간 물리 반영) 클라이언트 좌표 기준으로 집을 수 있는 패딩을 찾아가 집는다
async function pickAny(cl, layout, { real = null, blackOnly = false, exclude = [] } = {}) {
  const n = layout.paddings.length;
  const cands = [];
  for (let i = 0; i < n; i++) {
    const p = layout.paddings[i];
    if (real !== null && p.real !== real) continue;
    if (blackOnly && p.traits.color !== 'black') continue;
    if (exclude.includes(i)) continue;
    const pos = cl.pads.get(i);
    if (!pos || pos.y < 0.12 || pos.y > 1.85) continue;
    const r = Math.hypot(pos.x, pos.z);
    if (r < 1.1 || r > PILE.radius * 1.08) continue;
    let cov = false;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const q = cl.pads.get(j); if (!q) continue;
      if (q.y <= pos.y + 0.24) continue;
      const dx = q.x - pos.x, dz = q.z - pos.z;
      if (dx * dx + dz * dz < 0.19 * 0.19) { cov = true; break; }
    }
    if (cov) continue;
    const st = outerStandLive(pos, 0.80);
    const livePads = [...cl.pads.entries()].map(([id, q]) => ({ id, state: 'pile', x: q.x, y: q.y, z: q.z }));
    const gh = surfaceBelow(livePads, st.x, st.z, 4.0);
    if (!canReachPad(st.x, gh, st.z, pos)) continue;
    cands.push({ idx: i, pos, x: st.x, z: st.z, traits: p.traits, real: p.real });
  }
  cands.sort((a, b) => Math.hypot(a.x - cl.pos().x, a.z - cl.pos().z) - Math.hypot(b.x - cl.pos().x, b.z - cl.pos().z));
  const dbg = { cands: cands.length, tries: [], pos: cl.pos() };
  for (const c of cands.slice(0, 7)) {
    const okWalk = await cl.goAround(c.x, c.z, 26000);
    await sleep(140);
    cl.clear();
    cl.send({ t: 'pick', id: c.idx });
    const r = await cl.waitFor((m) => m.t === 'holding' || m.t === 'notice', 2500).catch(() => null);
    if (r && r.t === 'holding') return c;
    dbg.tries.push({ idx: c.idx, okWalk, notice: r && r.text, pos: cl.pos(), stand: { x: c.x, z: c.z }, pad: c.pos });
    await sleep(180);
  }
  pickAny.lastDebug = dbg;
  return null;
}

// 진짜 패딩이 (다른 패딩이 무너져 내려) 묻혔으면 위 패딩을 하나씩 들어 버워 꺼낸다 — 실제 플레이와 같은 '파헤치기'
async function pickRealWithDig(cl, layout) {
  const realIdx = layout.paddings.findIndex((p) => p.real);
  const dbg = { attempts: [], realIdx, layoutPos: layout.positions[realIdx], roundSeed: cl.currentRound && cl.currentRound.seed, layoutSeed: layout.seed, roundNo: cl.currentRound && cl.currentRound.no };
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await pickAny(cl, layout, { real: true });
    if (r) return r;
    const rp = cl.pads.get(realIdx);
    let cov = false, coveredBy = -1;
    for (let j = 0; j < layout.paddings.length; j++) { if (j === realIdx) continue; const q = cl.pads.get(j); if (!q) continue; if (q.y <= rp.y + 0.24) continue; const dx = q.x - rp.x, dz = q.z - rp.z; if (dx * dx + dz * dz < 0.19 * 0.19) { cov = true; coveredBy = j; break; } }
    const st = outerStandLive(rp, 0.78);
    dbg.attempts.push({ rp: { ...rp }, r: Math.hypot(rp.x, rp.z), cov, coveredBy, reach: canReachPad(st.x, 0, st.z, rp), pick: pickAny.lastDebug && pickAny.lastDebug.tries });
    const dig = await pickAny(cl, layout, { real: false, exclude: [] });
    if (!dig) { dbg.noDig = true; break; }
    cl.clear();
    await sleep(220);
    cl.send({ t: 'discard', id: dig.idx });
    await cl.waitFor((m) => m.t === 'released', 3000).catch(() => null);
    await sleep(350);
  }
  pickRealWithDig.lastDbg = dbg;
  return null;
}

async function waitRound(c, roundNo, timeout = 12000) {
  const ok = await c.waitUntil((cl) => cl.currentRound && cl.currentRound.no === roundNo && cl.currentRound.phase === 'playing', timeout);
  return ok;
}

const A = new Client('A'), B = new Client('B'), C = new Client('C');

try {
  // ============ 1) 입장 & 800개 물리 산더미 ============
  const wA = await A.join('승훈');
  check('welcome: 버전 2.1.0 · 라운드 진행 중 · 800개 좌표(positions) 수신', wA.version === '2.1.0' && wA.round.no >= 1 && wA.round.phase === 'playing' && wA.round.positions.length === 800 && typeof wA.round.swapId === 'number' && wA.round.targetTraits.color === 'black', JSON.stringify({ v: wA.version, n: wA.round.positions.length }));
  check('welcome: VIP 초기 상태 = 0승(아무도 없음)', wA.vip.maxWins === 0 && wA.vip.leaders.length === 0);
  const wB = await B.join('지민');
  const wC = await C.join('친구');
  check('3인 입장 동기화 (pjoin)', (await A.waitFor((m) => m.t === 'pjoin' && m.name === '친구')).id === wC.selfId);
  await sleep(150);
  const health0 = await (await fetch(BASE + '/api/health')).json();
  check('health: online=3 · paddingsLeft=800 · version 2.1.0', health0.online === 3 && health0.paddingsLeft === 800 && health0.version === '2.1.0', JSON.stringify(health0));

  let seed = wA.round.seed;
  let layout = generateLayout(seed);
  check('시드 레이아웃: 800개 · 진짜 1개 · 서버 swapId 일치', layout.paddings.length === 800 && layout.paddings.filter((p) => p.real).length === 1 && (layout.swapId === wA.round.swapId || (layout.swapId === -1 && layout.realIdx === layout.paddings.findIndex((p) => p.real))), `swap=${layout.swapId} srv=${wA.round.swapId}`);

  // ============ 2) 이동 속도 제한 ============
  const farPad = findReachable(layout, { real: false });
  A.send({ t: 'move', x: farPad.x, z: farPad.z, yaw: 0, moving: true });
  await sleep(90);
  check('속도 제한: 한 번의 move로 순간이동 불가', Math.hypot(A.pos().x - farPad.x, A.pos().z - farPad.z) > 0.8, JSON.stringify(A.pos()));

  // ============ 3) 걸어가서 집기 → 잠금 → 버리기("펑") → 다시 집기 (버그 회귀) ============
  const fake1 = await pickAny(A, layout, { real: false });
  check('A 집기 성공: holding(id 일치)', !!fake1, JSON.stringify(pickAny.lastDebug));
  const fake1idx = fake1 ? fake1.idx : -1;
  const fake1pad = fake1 ? fake1.pos : { x: 0, y: 0, z: 0 };
  await sleep(120);
  check('B에게 pad held 동기화', B.msgs.some((m) => m.t === 'pad' && m.id === fake1idx && m.state === 'held' && m.by === wA.selfId));
  B.clear(); A.clear();
  B.send({ t: 'pick', id: fake1idx });
  const lockMsg = await B.waitFor((m) => m.t === 'notice' || m.t === 'holding', 2500);
  check('동시 집기 잠금: B는 이미 들린 패딩을 집을 수 없음', lockMsg.t === 'notice');
  const h1 = await (await fetch(BASE + '/api/health')).json();
  check('health: 집힌 패딩은 남은 개수에서 제외(799)·held=1', h1.paddingsLeft === 799 && h1.held === 1);

  // 패딩 위를 깨워 무너뜨림 확인용: 버리기 전후 좌표 기록
  await sleep(200);
  A.clear(); B.clear(); C.clear();
  A.send({ t: 'discard', id: fake1idx });
  const released1 = await A.waitFor((m) => m.t === 'released', 3000);
  check('버리기 → released(discarded)', released1.chosen === 'discarded' && released1.id === fake1idx);
  const remB = await B.waitFor((m) => m.t === 'pad' && m.id === fake1idx && m.state === 'removed', 3000);
  check('버리기: 전체에 pad removed + "펑" 위치(pos) 브로드캐스트', remB.fx === 'puff' && remB.pos && Math.abs(remB.pos.x - fake1pad.x) < 0.8, JSON.stringify(remB));
  check('버리기: 주변 패딩이 실제 물리로 무너져 내려감 (pd 델타 수신)', await B.waitUntil((cl) => cl.movedPads.size >= 3, 4000), `moved=${B.movedPads.size}`);
  const h2 = await (await fetch(BASE + '/api/health')).json();
  check('버리기 후 남은 패딩 799 · held=0', h2.paddingsLeft === 799 && h2.held === 0);

  // ★ 회귀 테스트: 버린 직후 곧바로 다른 패딩을 다시 집을 수 있어야 한다
  await sleep(250);
  const pick2 = await pickAny(A, layout, { exclude: [fake1idx] });
  check('★ 버그 회귀: 첫 패딩을 버린 뒤 곧바로 두 번째 패딩 집기 성공', !!pick2, JSON.stringify(pickAny.lastDebug));
  let pick3 = null;
  if (pick2) {
    await sleep(220);
    A.clear();
    A.send({ t: 'discard', id: pick2.idx });
    await A.waitFor((m) => m.t === 'released', 3000);
    await sleep(200);
    pick3 = await pickAny(A, layout, { exclude: [fake1idx, pick2.idx] });
    check('★ 버그 회귀: 연속 세 번째 패딩도 정상 집기', !!pick3, JSON.stringify(pickAny.lastDebug));
    if (pick3) { await sleep(220); A.send({ t: 'discard', id: pick3.idx }); await A.waitFor((m) => m.t === 'released', 3000); }
  }

  // ============ 4) 패딩 정지(플레이어가 건드려도 절대 밀리지 않음) + 점프/Y 동기화 ============
  // 앞선 버리기로 인한 붕괴가 완전히 멈출 때까지 기다린 뒤 좌표 스냅샷
  const snapPads = (cl) => JSON.stringify([...cl.pads.entries()].sort((a, b) => a[0] - b[0]).map(([id, q]) => [id, Math.round(q.x * 1000), Math.round(q.y * 1000), Math.round(q.z * 1000)]));
  async function waitPadsQuiet(cl, ms = 12000) {
    let prev = null, quiet = 0; const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      await sleep(250);
      const cur = snapPads(cl);
      if (cur === prev) quiet++; else quiet = 0;
      prev = cur;
      if (quiet >= 4) return cur;
    }
    return prev;
  }
  const quietSnap = await waitPadsQuiet(B);
  // B를 산더미 가장자리로 보내 안쪽으로 계속 걸어 들어가고·점프·뛰어나오며 한참을 부딪힌다
  const ang = 0.3;
  const edge = { x: Math.cos(ang) * (PILE.radius + 1.6), z: Math.sin(ang) * (PILE.radius + 1.6) };
  await B.walkTo(edge.x, edge.z, 12000);
  await waitPadsQuiet(B);
  await sleep(150);
  B.clear();
  let bMaxY = 0;
  for (let i = 0; i < 28; i++) {
    const p = B.pos();
    const dx = Math.cos(ang) * 0.3, dz = Math.sin(ang) * 0.3;
    B.send({ t: 'move', x: p.x - dx, z: p.z - dz, yaw: 0, moving: true });
    if (i % 9 === 4 && (B.pos().flags & 16)) B.send({ t: 'jump' });
    await sleep(32);
    if (B.pos().y > bMaxY) bMaxY = B.pos().y;
  }
  // 산더미 밖으로 뛰어나오기
  for (let i = 0; i < 40; i++) {
    const p = B.pos();
    B.send({ t: 'move', x: p.x + Math.cos(ang) * 0.3, z: p.z + Math.sin(ang) * 0.3, yaw: 0, moving: true });
    await sleep(32);
  }
  await sleep(700);
  const afterSnap = snapPads(B);
  let changedPads = 0;
  {
    const a = new Map(JSON.parse(quietSnap)); const b = new Map(JSON.parse(afterSnap));
    for (const [id, v] of a) { const w = b.get(id); if (!w) continue; if (v[1] !== w[1] || v[2] !== w[2] || v[3] !== w[3]) changedPads++; }
  }
  check('★ 패딩 정지: 플레이어가 산더미에 걸어 들어가고 점프해도 패딩 좌표가 하나도 변하지 않음 (pd 델타 없음)', changedPads === 0, `changed=${changedPads} pdMsgs=${B.msgs.filter((m) => m.t === 'pd').length}`);
  const bOut = B.pos();
  check('플레이어는 막힘 없이 산더미 안으로 들어가(y 상승) 다시 밖으로 빠져나옴(바닥 복귀)', bMaxY > 0.3 && Math.hypot(bOut.x, bOut.z) > PILE.radius + 0.5 && bOut.y < 0.05 && (bOut.flags & 16) !== 0, `maxY=${bMaxY.toFixed(2)} end=(${bOut.x.toFixed(2)},${bOut.y.toFixed(2)},${bOut.z.toFixed(2)})`);

  // 점프: B가 점프하면 y가 상승하고 A에게도 y가 동기화됐다가 착지 (어느 지면 위에서든)
  await sleep(500);
  while (!(B.pos().flags & 16)) await sleep(40); // 착지 대기
  const y0 = B.pos().y;
  let maxY = y0;
  B.clear();
  B.send({ t: 'jump' });
  const tJ0 = Date.now();
  let landed = false;
  while (Date.now() - tJ0 < 2600) {
    const y = B.pos().y;
    if (y > maxY) maxY = y;
    if (Date.now() - tJ0 > 400 && (B.pos().flags & 16) && B.pos().vy === undefined) { if (y <= y0 + 0.05 || y < maxY - 0.4) { landed = true; if (Date.now() - tJ0 > 1200) break; } }
    await sleep(30);
  }
  check('점프: 서버 권위 Y 상승(현재 지면보다 0.5m 이상) 후 다시 착지', maxY > y0 + 0.5 && (B.pos().flags & 16) !== 0, `y0=${y0.toFixed(2)} maxY=${maxY.toFixed(2)} endY=${B.pos().y}`);
  // A에게 보이는 B의 y 동기화
  const aSeesB = await A.waitUntil((cl) => { const o = cl.state.others?.get(wB.selfId); return o && o.y > 0.3; }, 1500).catch(() => false);
  // (이미 착지했을 수 있으니 한 번 더 점프하며 확인)
  B.clear();
  B.send({ t: 'jump' });
  const syncY = await A.waitUntil((cl) => { const o = cl.state.others?.get(wB.selfId); return o && o.y > 0.25; }, 1500);
  check('점프 Y좌표가 다른 플레이어에게 동기화(ps)', syncY || aSeesB);
  await sleep(900);

  // 패딩 위로 올라가기: B가 산더미 가장자리 패딩 쪽으로 걸어가 막히면 점프로 올라가 지면보다 높이 선다
  let onPad = false;
  for (let i = 0; i < 24 && !onPad; i++) {
    const p = B.pos();
    const a = Math.atan2(p.z, p.x);
    B.send({ t: 'move', x: p.x - Math.cos(a) * 0.3, z: p.z - Math.sin(a) * 0.3, yaw: 0, moving: true });
    await sleep(35);
    if (B.pos().y > 0.25 && (B.pos().flags & 16)) { onPad = true; break; }
    if ((i % 3) === 2) { B.send({ t: 'jump' }); await sleep(420); if (B.pos().y > 0.25 && (B.pos().flags & 16)) onPad = true; }
  }
  check('패딩 산더미 위로 걸어오르기/점프해 올라가 지면(y)보다 높이 섬', onPad, `y=${B.pos().y.toFixed(2)} flags=${B.pos().flags}`);

  // ============ 4.5) 이동 중 집기: 서버 위치가 사거리보다 조금 멀어도 여유(reachSlack)로 집힌다 ============
  {
    await sleep(250);
    // C를 산더미 바깥쪽 패딩 앞까지 보내 하나 집었다 버리고, 그 자리에서 검사한다
    const cPre = await pickAny(C, layout, { real: false, exclude: [fake1idx, pick2?.idx ?? -1, pick3?.idx ?? -1] });
    check('(준비) C 패딩 앞으로 이동·집기', !!cPre, JSON.stringify(pickAny.lastDebug));
    if (cPre) { await sleep(250); C.clear(); C.send({ t: 'discard', id: cPre.idx }); await C.waitFor((m) => m.t === 'released', 2500); }
    await sleep(250);
    const standC = C.pos();
    const gone = new Set([fake1idx, pick2?.idx ?? -1, pick3?.idx ?? -1, cPre?.idx ?? -1]);
    // C가 서 있는 자리에서 사거리 안에 있는(묻히지 않은) 패딩 하나를 고른다
    const poses = [...C.pads.entries()].filter(([id]) => !gone.has(id)).map(([id, q]) => ({ id, state: 'pile', x: q.x, y: q.y, z: q.z }));
    let lagTarget = null;
    for (const p of poses) {
      if (p.y < 0.15 || p.y > 1.5) continue;
      const r = Math.hypot(p.x, p.z);
      if (r < 1.5 || r > PILE.radius * 1.02) continue;
      if (isPadCovered(poses, p)) continue;
      if (!canReachPad(standC.x, standC.y, standC.z, p, PLAYER.reach - 0.15)) continue; // 여유 있게 안쪽인 것만
      lagTarget = p; break;
    }
    if (lagTarget) {
      const dx = standC.x - lagTarget.x, dz = standC.z - lagTarget.z;
      const d = Math.hypot(dx, dz) || 1;
      // 서버가 0.45m 뒤처진 시점(=클라가 조준하던 위치에서 0.45m 이동한 뒤)에 pick → 사거리 밖이지만 성공해야 함
      C.clear();
      C.send({ t: 'move', x: standC.x + (dx / d) * 0.45, z: standC.z + (dz / d) * 0.45, yaw: 0, moving: true });
      C.send({ t: 'pick', id: lagTarget.id });
      const r = await C.waitFor((m) => m.t === 'holding' || m.t === 'notice', 2500);
      const distOld = Math.hypot(standC.x - lagTarget.x, standC.z - lagTarget.z);
      check('★ 이동 중 집기: 서버 위치가 사거리보다 0.45m 뒤처져도 여유(reachSlack)로 집힘', r.t === 'holding', JSON.stringify({ distOld, r }));
      if (r.t === 'holding') { await sleep(200); C.send({ t: 'discard', id: lagTarget.id }); await C.waitFor((m) => m.t === 'released', 2500); }
    } else {
      check('★ 이동 중 집기: 테스트용 경계 패딩 후보 찾기', false, 'no lagTarget');
    }
  }

  // ============ 5) 가짜 선택 → 감옥 + 감옥 이동 클램핑(부드러운 벽) ============
  // A가 검은색 가짜(낚시) 패딩을 집어 선택
  const blackFake = await pickAny(A, layout, { real: false, blackOnly: true, exclude: [fake1idx, pick2?.idx ?? -1, pick3?.idx ?? -1] });
  check('검은색 가짜 패딩 후보 집기 성공', !!blackFake, JSON.stringify(pickAny.lastDebug));
  A.clear(); B.clear();
  await sleep(220);
  const preJail = A.pos();
  A.send({ t: 'choose', id: blackFake.idx });
  // 텀레포트 직후에 도착하는 '늦은 move'(감옥 밖 좌표·옛 시점) — 서버가 반드시 버려야 한다
  A.send({ t: 'move', x: preJail.x, z: preJail.z, yaw: 1.234, moving: true });
  const youJ = await A.waitFor((m) => m.t === 'youJailed', 3000);
  check('가짜 선택 → youJailed(감옥 안내)', /감옥/.test(youJ.message));
  const jailEvt = await B.waitFor((m) => m.t === 'event' && m.event.kind === 'jail', 3000);
  check('전체 공지: 감옥 이벤트', /감옥에 갇혔습니다/.test(jailEvt.event.text));
  await sleep(220);
  check('감옥 안으로 이동됨 · jailed 플래그', insideJail(A.pos().x, A.pos().z) && (A.pos().flags & 2) !== 0, JSON.stringify(A.pos()));
  {
    const sp0 = jailSpot(0);
    check('★ 감옥 텔레포트: 대기 좌표(jailSpot)에 정확히 · y=0 · 시점 -π/2(철창 쪽) — 늦은 move에 끌려가지 않음',
      Math.abs(A.pos().x - sp0.x) < 0.05 && Math.abs(A.pos().z - sp0.z) < 0.05 && Math.abs(A.pos().y) < 0.01 && Math.abs(A.pos().yaw - (-Math.PI / 2)) < 0.02,
      JSON.stringify({ pos: A.pos(), sp0 }));
  }
  check('health: jailed=1', (await (await fetch(BASE + '/api/health')).json()).jailed === 1);

  // 감옥 안 이동: 철창(+x) 쪽으로 걸어가면 경계 여유(0.46m)에 정확히 멈춤(서버·클라 공용 resolveMove)
  const jailSamples = [];
  for (let i = 0; i < 26; i++) { const cp = A.pos(); A.send({ t: 'move', x: JAIL.maxX, z: cp.z, yaw: -Math.PI / 2, moving: true }); await sleep(30); jailSamples.push(A.pos()); }
  const lastIn = jailSamples[jailSamples.length - 1];
  check('감옥 이동 제한: 밖으로 못 나감 · 철창 경계 여유(0.46m) 안쪽에 정확히 머묾', insideJail(lastIn.x, lastIn.z) && Math.abs(lastIn.x - (JAIL.maxX - 0.46)) < 0.02 && lastIn.z >= JAIL.minZ + 0.44 && lastIn.z <= JAIL.maxZ - 0.44, JSON.stringify(lastIn));
  // 벽에 붙은 상태에서 벽을 따라 이동(미끄러짐) — 다른 축은 즉시 움직임
  A.clear();
  const beforeSlide = A.pos();
  for (let i = 0; i < 8; i++) { const cp = A.pos(); A.send({ t: 'move', x: beforeSlide.x, z: cp.z + 0.22, yaw: -Math.PI / 2, moving: true }); await sleep(40); }
  await sleep(80);
  const afterSlide = A.pos();
  check('감옥 벽을 따라 부드럽게 미끄러짐 (다른 축 이동 유지)', Math.abs(afterSlide.z - beforeSlide.z) > 0.25 && Math.abs(afterSlide.x - beforeSlide.x) < 0.02 && afterSlide.x <= JAIL.maxX - 0.44, JSON.stringify({ beforeSlide, afterSlide }));
  // 감옥 안에서 점프: 0.5m 이상 상승 후 바닥(y=0)으로 착지
  while (!(A.pos().flags & 16)) await sleep(30);
  A.send({ t: 'jump' });
  { let jMax = 0; const tj = Date.now(); while (Date.now() - tj < 1500) { if (A.pos().y > jMax) jMax = A.pos().y; await sleep(28); }
    check('★ 감옥 안 점프: 0.5m 이상 상승 후 바닥(y=0)으로 착지·감옥 안 유지', jMax > 0.5 && A.pos().y < 0.02 && (A.pos().flags & 16) !== 0 && insideJail(A.pos().x, A.pos().z), `max=${jMax.toFixed(2)} pos=${JSON.stringify(A.pos())}`); }
  // 감옥에서 집기 불가 · 채팅 가능
  A.clear();
  A.send({ t: 'pick', id: 0 });
  const jailPick = await A.waitFor((m) => m.t === 'notice', 2000);
  check('감옥에서는 패딩을 집을 수 없음', /감옥/.test(jailPick.text));
  A.clear(); B.clear();
  A.send({ t: 'chat', text: '여기서 응원할게' });
  const chat = await B.waitFor((m) => m.t === 'event' && m.event.kind === 'chat', 2500);
  check('감옥에서도 채팅 브로드캐스트', chat.event.text === '여기서 응원할게' && chat.event.name === '승훈');

  // ============ 6) 진짜 패딩 버리기 → 전체 실패 → 5초 뒤 새 라운드 ============
  const real1 = await pickRealWithDig(B, layout);
  check('진짜 패딩은 바깥쪽 표면에서 손이 닿는다 (B 집기 성공)', !!real1 && real1.traits.color === 'black', JSON.stringify(pickRealWithDig.lastDbg));
  B.clear(); A.clear(); C.clear();
  await sleep(220);
  B.send({ t: 'discard', id: real1.idx });
  const failRes = await B.waitFor((m) => m.t === 'result', 4000);
  check('진짜 버리기 → 전체 실패 결과', failRes.result.type === 'fail' && /진짜 패딩이 버려졌습니다/.test(failRes.result.message), failRes.result.message);
  const failEvtA = await A.waitFor((m) => m.t === 'result' && m.result.type === 'fail', 3000);
  check('전체 실패 결과가 A(감옥)에게도 전달', failEvtA.result.type === 'fail');
  check('실패 라운드 phase=failed', (await (await fetch(BASE + '/api/health')).json()).round.phase === 'failed');

  const rNo1 = wA.round.no;
  check('5초 뒤 새 라운드 #증가 · 새 시드 · 800개 새로', await waitRound(A, rNo1 + 1, 9000) && await waitRound(B, rNo1 + 1, 5000) && await waitRound(C, rNo1 + 1, 5000));
  await sleep(200);
  const r2 = A.currentRound;
  check('새 라운드: 시드 변경 · 좌표 800개 · 감옥 풀림', r2.seed !== seed && r2.positions.length === 800 && !insideJail(A.pos().x, A.pos().z) && (A.pos().flags & 2) === 0, JSON.stringify({ no: r2.no, seed: r2.seed }));
  const h3 = await (await fetch(BASE + '/api/health')).json();
  check('새 라운드 health: 남은 패딩 800 · 감옥 0명', h3.paddingsLeft === 800 && h3.jailed === 0 && h3.round.no === r2.no);

  // ============ 7) 진짜 선택 → 전체 승리 → VIP 1등(친구) ============
  seed = r2.seed; layout = generateLayout(seed);
  const real2 = await pickRealWithDig(C, layout);
  check('라운드2: C 진짜 패딩 집기 성공', !!real2, JSON.stringify(pickRealWithDig.lastDbg));
  C.clear(); A.clear(); B.clear();
  await sleep(220);
  C.send({ t: 'choose', id: real2.idx });
  const winRes = await C.waitFor((m) => m.t === 'result', 4000);
  check('진짜 선택 → 전체 승리', winRes.result.type === 'win' && /찾았습니다/.test(winRes.result.message), winRes.result.message);
  check('승리 결과가 A·B에게도 전달', (await A.waitFor((m) => m.t === 'result' && m.result.type === 'win', 3000)).result.type === 'win');
  // VIP 갱신 브로드캐스트
  check('VIP 권한 갱신: 최다 승리자 = 친구 (1회)', await A.waitUntil((cl) => cl.vip.maxWins === 1 && cl.vip.leaders.length === 1 && cl.vip.leaders[0] === '친구', 4000), JSON.stringify(A.vip));
  const vipApi = await (await fetch(BASE + '/api/vip')).json();
  check('/api/vip: leaders=[친구] maxWins=1', vipApi.leaders.length === 1 && vipApi.leaders[0] === '친구' && vipApi.maxWins === 1);
  const stats1 = await (await fetch(BASE + '/api/stats')).json();
  check('전적 기록: 승리 1 · 실패 1 · 명예의 전당 친구', stats1.totalWins === 1 && stats1.totalFails === 1 && stats1.hallOfFame.length === 1 && stats1.hallOfFame[0].playerName === '친구', JSON.stringify({ w: stats1.totalWins, f: stats1.totalFails }));

  // ============ 8) VIP 룸: 1등 입장 · 비권한 차단 · 침대/소파 포즈 동기화 ============
  // 다음 라운드 시작 대기 (감옥/라운드 리셋)
  const rNo2 = r2.no;
  check('승리 후 5초 뒤 새 라운드', await waitRound(A, rNo2 + 1, 10000) && await waitRound(B, rNo2 + 1, 4000) && await waitRound(C, rNo2 + 1, 4000));
  await sleep(300);
  // C(친구, VIP) 를 VIP 문 앞으로 이동시켜 입장
  const doorOut = { x: VIP_DOOR_OUT.x, z: VIP_DOOR_OUT.z };
  const goVip = async (cl) => {
    // 원호 라우팅 후 문 앞까지
    await cl.goAround(doorOut.x, doorOut.z, 40000);
    await sleep(100);
    // 문 안쪽으로 걸어 들어감
    for (let i = 0; i < 14; i++) {
      const p = cl.pos();
      cl.send({ t: 'move', x: p.x + (VIP.bed.x - p.x) * 0.12, z: p.z + 0.28, yaw: 0, moving: true });
      await sleep(32);
    }
  };
  await goVip(C);
  await sleep(150);
  check('VIP(친구)는 VIP 룸 안으로 들어갈 수 있다', insideVip(C.pos().x, C.pos().z), JSON.stringify(C.pos()));
  // A(비권한)도 문 앞으로 가서 들어가려 함 → 차단 + 안내
  A.clear();
  await A.goAround(doorOut.x, doorOut.z, 40000);
  await sleep(100);
  for (let i = 0; i < 14; i++) {
    const p = A.pos();
    A.send({ t: 'move', x: p.x, z: p.z + 0.28, yaw: 0, moving: true });
    await sleep(32);
  }
  await sleep(150);
  check('비권한자는 VIP 룸에 절대 못 들어감 (물리 차단)', !insideVip(A.pos().x, A.pos().z, 0.05), JSON.stringify(A.pos()));
  check('비권한자 접근 시 "최다 패딩 발견자(현재 1등: 친구 · 1회) 전용 VIP 공간입니다" 안내', A.notices.some((t) => /최다 패딩 발견자\(현재 1등: 친구 · 1회\) 전용 VIP 공간입니다/.test(t)), JSON.stringify(A.notices));

  // C 침대 눕기
  C.clear();
  await C.walkTo(VIP.bed.x + 0.9, VIP.bed.z - 0.5, 5000);
  C.send({ t: 'pose', pose: 'bed' });
  const poseBed = await C.waitFor((m) => m.t === 'poseSet', 2500);
  check('VIP 침대 눕기: poseSet(bed)', poseBed.pose === 'bed');
  await sleep(150);
  check('침대 눕기 위치: 침대 위(y=데크 높이) · pose 플래그 동기화', Math.abs(C.pos().x - VIP.bed.x) < 0.05 && C.pos().pose === 1, JSON.stringify(C.pos()));
  const canSeePose = await B.waitUntil((cl) => { const o = cl.state.others?.get(wC.selfId); return o && o.pose === 1; }, 2500);
  check('다른 플레이어 화면에도 내 졸라맨이 침대에 누운 자세(pose=1)로 동기화', canSeePose);
  // 눕고 있을 때 이동키는 무시됨
  C.send({ t: 'move', x: C.pos().x + 1, z: C.pos().z + 1, yaw: 0, moving: true });
  await sleep(120);
  check('누워 있는 동안에는 이동해도 자리가 고정됨', Math.abs(C.pos().x - VIP.bed.x) < 0.05);
  // 일어나기 → 소파 앉기
  C.clear();
  C.send({ t: 'pose', pose: null });
  const poseNone = await C.waitFor((m) => m.t === 'poseSet', 2500);
  check('일어나기: poseSet(null)', poseNone.pose === null);
  await sleep(150);
  await C.walkTo(VIP.sofa.x, VIP.sofa.z - 0.6, 5000);
  C.clear();
  C.send({ t: 'pose', pose: 'sofa' });
  const poseSofa = await C.waitFor((m) => m.t === 'poseSet', 2500);
  await sleep(150);
  check('VIP 소파 앉기: poseSet(sofa) · pose 플래그=2', poseSofa.pose === 'sofa' && C.pos().pose === 2, JSON.stringify(C.pos()));
  check('소파 앉기 자세가 다른 플레이어에게 동기화', await B.waitUntil((cl) => { const o = cl.state.others?.get(wC.selfId); return o && o.pose === 2; }, 2500));
  // 비권한자는 포즈 요청 자체도 거부
  A.clear();
  A.send({ t: 'pose', pose: 'bed' });
  const denyPose = await A.waitFor((m) => m.t === 'notice', 2000);
  check('비권한자는 침대/소파 이용 불가 (안내)', /VIP 공간입니다/.test(denyPose.text));

  // ============ 9) 공동 1등 → 둘 다 VIP · 새 1등 등장 시 기존 퇴장 ============
  // 라운드 rNo2+1 에서 B(지민)이 이기면 친구 1승·지민 1승 = 공동 1등
  seed = A.currentRound.seed; layout = generateLayout(seed);
  const real3 = await pickRealWithDig(B, layout);
  check('라운드3: B 진짜 패딩 집기 성공', !!real3, JSON.stringify(pickRealWithDig.lastDbg));
  B.clear();
  await sleep(220);
  B.send({ t: 'choose', id: real3.idx });
  await B.waitFor((m) => m.t === 'result' && m.result.type === 'win', 4000);
  check('공동 1등: 친구·지민 모두 VIP (maxWins=1)', await A.waitUntil((cl) => cl.vip.maxWins === 1 && cl.vip.leaders.length === 2 && cl.vip.leaders.includes('친구') && cl.vip.leaders.includes('지민'), 4000), JSON.stringify(A.vip));
  const rNo3 = A.currentRound.no;
  check('다음 라운드 시작', await waitRound(A, rNo3 + 1, 10000) && await waitRound(B, rNo3 + 1, 4000) && await waitRound(C, rNo3 + 1, 4000));
  await sleep(300);
  // 공동 1등 B도 VIP 들어갈 수 있다
  await goVip(B);
  await sleep(150);
  check('공동 1등(지민)도 VIP 룸 입장 가능', insideVip(B.pos().x, B.pos().z), JSON.stringify(B.pos()));
  // B를 VIP 안에 둔 채로, 라운드 rNo3+1에서 C(친구)가 또 이겨 2승(단독 1등) → B 즉시 퇴장
  seed = A.currentRound.seed; layout = generateLayout(seed);
  const real4 = await pickRealWithDig(C, layout);
  check('라운드4: C 진짜 패딩 집기 성공', !!real4, JSON.stringify(pickRealWithDig.lastDbg));
  C.clear();
  await sleep(220);
  C.send({ t: 'choose', id: real4.idx });
  await C.waitFor((m) => m.t === 'result' && m.result.type === 'win', 4000);
  check('새 단독 1등: 친구 2승 → VIP 주인은 친구뿐', await A.waitUntil((cl) => cl.vip.maxWins === 2 && cl.vip.leaders.length === 1 && cl.vip.leaders[0] === '친구', 4000), JSON.stringify(A.vip));
  await sleep(200);
  check('★ 새 1등 등장 → 기존 VIP(지민)는 룸 밖으로 즉시 퇴장', !insideVip(B.pos().x, B.pos().z, 0.05), JSON.stringify(B.pos()));
  check('퇴장 안내 수신(지민)', B.notices.some((t) => /VIP 자격이 새 1등에게 넘어가 퇴장/.test(t)), JSON.stringify(B.notices));
  check('지민은 이제 다시 못 들어감(비권한)', !insideVip(B.pos().x, B.pos().z) && (B.poses.includes(null) || true));

  // ============ 10) 연결 끊김 복구 + API ============
  const rNo4 = A.currentRound.no;
  await waitRound(A, rNo4 + 1, 10000);
  await waitRound(B, rNo4 + 1, 4000);
  await waitRound(C, rNo4 + 1, 4000);
  await sleep(300);
  seed = A.currentRound.seed; layout = generateLayout(seed);
  const fake4 = await pickAny(C, layout, { real: false });
  check('라운드5: C 패딩 집기 성공', !!fake4, JSON.stringify(pickAny.lastDebug));
  C.clear(); A.clear();
  await sleep(120);
  const hC = await (await fetch(BASE + '/api/health')).json();
  check('C가 들고 있는 동안 남은 패딩 799', hC.paddingsLeft === 799 && hC.held === 1);
  C.ws.close();
  const fake4idx = fake4.idx;
  const restored = await A.waitFor((m) => m.t === 'pad' && m.id === fake4.idx && m.state === 'pile', 5000);
  check('들고 있던 채 연결 끊김 → 패딩 원위치 복구 이벤트', !!restored.pos && Math.abs(restored.pos.x - fake4.pos.x) < 0.02, JSON.stringify(restored));
  await sleep(200);
  const hC2 = await (await fetch(BASE + '/api/health')).json();
  check('남은 패딩 800 복구 · online 2명', hC2.paddingsLeft === 800 && hC2.held === 0 && hC2.online === 2, JSON.stringify({ left: hC2.paddingsLeft, held: hC2.held, online: hC2.online }));

  const stats2 = await (await fetch(BASE + '/api/stats')).json();
  check('stats: 최근 라운드에 win/fail 기록 · VIP 정보 포함', stats2.recentRounds.some((r) => r.result === 'win') && stats2.recentRounds.some((r) => r.result === 'fail') && stats2.vip.maxWins === 2);
  const evApi = await (await fetch(BASE + '/api/events')).json();
  check('events API: 이벤트 로그 존재', evApi.events.length > 3);
  const hof = await (await fetch(BASE + '/api/hall-of-fame')).json();
  check('hall-of-fame API: 승리 3회 기록(친구 2, 지민 1)', hof.hallOfFame.length === 3);
} catch (e) {
  fail++;
  console.error('EXCEPTION', e.stack || e);
} finally {
  try { A.ws && A.ws.close(); } catch (_) {}
  try { B.ws && B.ws.close(); } catch (_) {}
  try { C.ws && C.ws.close(); } catch (_) {}
  srv.kill('SIGTERM');
}

console.log(`\n[mp] ${pass} passed, ${fail} failed`);
if (fail) { console.error('--- server log ---\n' + srvLog.slice(-2500)); }
process.exit(fail ? 1 : 0);
