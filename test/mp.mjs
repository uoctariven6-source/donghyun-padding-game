// 멀티플레이 통합 테스트: 실제 서버(Express+ws) + WebSocket 다중 클라이언트
// 흐름: 입장 → 동기화 → 집기 잠금 → 가짜 선택=감옥 → 감옥 이동제한 → 진짜 버리기=전체 실패 → 새 라운드
//       → 진짜 선택=승리 → 새 라운드 → 연결 끊김 시 패딩 원위치 → 채팅/이벤트/통계
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { generateLayout, PILE, JAIL, PLAYER, insideJail, spawnPoints, HALL } from '../public/js/gameShared.js';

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
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let srvLog = '';
srv.stdout.on('data', (d) => { srvLog += d; });
srv.stderr.on('data', (d) => { srvLog += d; });
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(150); }

class Client {
  constructor(tag) {
    this.tag = tag; this.msgs = []; this.events = []; this.ws = null; this.state = {};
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
        if (m.t === 'welcome') this.state.selfId = m.selfId;
        if (m.t === 'ps') {
          for (const [id, x, z, yaw, flags] of m.p) if (id === this.state.selfId) this.state.pos = { x, z, yaw, flags };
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
    this.state.round = w.round;
    return w;
  }
  async waitFor(pred, timeout = 8000, from = null) {
    const t0 = Date.now();
    let idx = from == null ? 0 : from;
    for (;;) {
      for (; idx < this.msgs.length; idx++) {
        if (pred(this.msgs[idx])) return this.msgs[idx];
      }
      if (Date.now() - t0 > timeout) throw new Error(`${this.tag}: waitFor timeout`);
      await sleep(15);
    }
  }
  clear() { this.msgs = []; }
  async walkTo(x, z, timeout = 12000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const cur = this.state.pos || { x: 0, z: 0 };
      const dx = x - cur.x, dz = z - cur.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.09) return true;
      const step = Math.min(0.32, d);
      let nx = cur.x + (dx / d) * step, nz = cur.z + (dz / d) * step;
      // 산더미 원 안으로 들어가야 하면 원 둘레를 따라 목표 각도 쪽으로 우회
      const rc = Math.hypot(nx - PILE.x, nz - PILE.z);
      if (rc < PILE.blockRadius + 0.03) {
        const ca = Math.atan2(cur.z - PILE.z, cur.x - PILE.x);
        const ta = Math.atan2(z - PILE.z, x - PILE.x);
        let da = ta - ca;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const rr = PILE.blockRadius + 0.06;
        const dAng = Math.sign(da) * Math.min(0.045, Math.abs(da));
        nx = PILE.x + Math.cos(ca + dAng) * rr;
        nz = PILE.z + Math.sin(ca + dAng) * rr;
      }
      this.send({ t: 'move', x: nx, z: nz, yaw: 0, moving: true });
      await sleep(32);
    }
    return false;
  }
  pos() { return this.state.pos || { x: 0, z: 0 }; }
}

function outerStand(layout, idx) {
  const pos = layout.positions[idx];
  const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z) || 1;
  const ux = (pos.x - PILE.x) / r, uz = (pos.z - PILE.z) / r;
  return { x: PILE.x + ux * (PILE.blockRadius + 0.03), z: PILE.z + uz * (PILE.blockRadius + 0.03), pad: pos, idx };
}
function pickableFake(layout, exclude = []) {
  // 바깥쪽에 있고 묻히지 않은 검은색 낚시 패딩 하나
  for (let i = 0; i < layout.paddings.length; i++) {
    const p = layout.paddings[i];
    if (p.real || exclude.includes(i)) continue;
    const pos = layout.positions[i];
    const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z);
    if (r < PILE.radius * 0.72 || pos.y > 1.7) continue;
    let covered = false;
    for (let j = 0; j < layout.positions.length; j++) {
      if (j === i) continue;
      if (layout.positions[j].y <= pos.y + 0.34) continue;
      const dx = layout.positions[j].x - pos.x, dz = layout.positions[j].z - pos.z;
      if (dx * dx + dz * dz < 0.58 * 0.58) { covered = true; break; }
    }
    if (covered) continue;
    const st = outerStand(layout, i);
    const d = Math.hypot(pos.x - st.x, pos.y - 1.45, pos.z - st.z);
    if (d <= PLAYER.reach) return { ...st, traits: p.traits };
  }
  return null;
}

const A = new Client('A'), B = new Client('B'), C = new Client('C');

try {
  // 1) 입장 & 환영 데이터
  const wA = await A.join('승훈');
  check('welcome: 500개 상태·진행 중 라운드·시드·진짜 특징 수신', wA.round.no >= 1 && wA.round.phase === 'playing' && typeof wA.round.seed === 'number' && wA.round.targetTraits.color === 'black' && wA.padStates.removed.length === 0);
  const wB = await B.join('친구');
  check('2인 입장: 접속자 동기화(pjoin 이벤트)', (await A.waitFor((m) => m.t === 'pjoin' && m.name === '친구')).id === wB.selfId);
  await sleep(120);
  const health0 = await (await fetch(BASE + '/api/health')).json();
  check('health: online=2 · paddingsLeft=500 · db=memory', health0.online === 2 && health0.paddingsLeft === 500 && health0.db.driver === 'memory');

  let seed = wA.round.seed;
  let layout = generateLayout(seed);
  check('시드로 500개 생성: 서버와 동일(진짜 1개)', layout.paddings.filter((p) => p.real).length === 1 && layout.paddings.length === 500);

  // 2) 이동 동기화 + 속도 제한
  const realIdx = layout.paddings.findIndex((p) => p.real);
  const realStand = outerStand(layout, realIdx);
  // 순간이동 시도(치트) → 서버가 걸러냄
  A.send({ t: 'move', x: realStand.x, z: realStand.z, yaw: 0, moving: true });
  await sleep(80);
  const pA = A.pos();
  check('속도 제한: 한 번의 move로 멀리 순간이동 불가', Math.hypot(pA.x - realStand.x, pA.z - realStand.z) > 1.0, `pos=${pA.x.toFixed(2)},${pA.z.toFixed(2)}`);

  const fake = pickableFake(layout);
  check('집을 수 있는 가짜 패딩 후보 존재(바깥쪽 표면)', !!fake);
  check('A 걷기: 가짜 패딩 앞까지 이동', await A.walkTo(fake.x, fake.z), JSON.stringify(A.pos()));
  await sleep(100);
  // B도 같은 곳 근처로 (동기화 확인)
  B.send({ t: 'move', x: A.pos().x + 0.8, z: A.pos().z, yaw: 0, moving: false });

  // 3) 집기 + 동시 집기 잠금
  A.clear(); B.clear();
  A.send({ t: 'pick', id: fake.idx });
  const holding = await A.waitFor((m) => m.t === 'holding');
  check('A 집기 성공: holding 수신 (id 일치)', holding.id === fake.idx);
  await sleep(100);
  check('B에게 pad held 이벤트 동기화', B.msgs.some((m) => m.t === 'pad' && m.id === fake.idx && m.state === 'held' && m.by === wA.selfId));
  B.clear(); A.clear();
  B.send({ t: 'pick', id: fake.idx });
  const lockMsg = await B.waitFor((m) => m.t === 'notice' || m.t === 'holding', 2000);
  check('동시 집기 잠금: B는 이미 들려 있는 패딩을 집을 수 없음', lockMsg.t === 'notice');
  // A가 들고 있는 동안 남은 개수는 500 (held는 pile 아님) → health paddingsLeft 499? state==='pile' 기준이므로 499
  const h1 = await (await fetch(BASE + '/api/health')).json();
  check('health: 집힌 패딩은 산더미 개수에서 제외(499)', h1.paddingsLeft === 499 && h1.held === 1);

  // 4) 가짜 선택 → 감옥
  await sleep(260);
  A.clear();
  A.send({ t: 'choose', id: fake.idx });
  const youJ = await A.waitFor((m) => m.t === 'youJailed');
  check('가짜 선택 → 본인에게 감옥 안내(youJailed)', /감옥/.test(youJ.message));
  const jailEvt = await B.waitFor((m) => m.t === 'event' && m.event.kind === 'jail');
  check('전체 공지: 가짜 선택 감옥 이벤트', /감옥에 갇혔습니다/.test(jailEvt.event.text), jailEvt.event.text);
  await sleep(150);
  const pJ = A.pos();
  check('감옥 안으로 텔레포트됨', insideJail(pJ.x, pJ.z) && (pJ.flags & 2) !== 0, JSON.stringify(pJ));
  check('감옥에 갇힌 사람 수 = 1', (await (await fetch(BASE + '/api/health')).json()).jailed === 1);
  // 감옥 밖으로 이동 시도 → 감옥 내부로 제한
  for (let i = 0; i < 20; i++) { A.send({ t: 'move', x: 5, z: 5, yaw: 0, moving: true }); await sleep(30); }
  const pJ2 = A.pos();
  check('감옥 이동 제한: 밖으로 못 나감', insideJail(pJ2.x, pJ2.z), JSON.stringify(pJ2));
  // 감옥에서 집기 불가
  A.clear();
  A.send({ t: 'pick', id: realIdx });
  const jailPick = await A.waitFor((m) => m.t === 'notice', 2000);
  check('감옥에서는 패딩을 집을 수 없음', /감옥/.test(jailPick.text));
  // 감옥에서 채팅 가능
  A.clear(); B.clear();
  A.send({ t: 'chat', text: '여기서 응원할게' });
  const chat = await B.waitFor((m) => m.t === 'event' && m.event.kind === 'chat');
  check('감옥에서도 채팅 브로드캐스트', chat.event.text === '여기서 응원할게' && chat.event.name === '승훈');

  // 5) B가 진짜 패딩을 버리면 → 전체 실패
  B.clear();
  check('B 걷기: 진짜 패딩 앞까지 이동', await B.walkTo(realStand.x, realStand.z));
  await sleep(100);
  B.send({ t: 'pick', id: realIdx });
  const holdReal = await B.waitFor((m) => m.t === 'holding');
  check('B 진짜 패딩 집기 성공', holdReal.id === realIdx && holdReal.traits.color === 'black');
  await sleep(260);
  B.clear(); A.clear();
  B.send({ t: 'discard', id: realIdx });
  const failRes = await B.waitFor((m) => m.t === 'result');
  check('진짜 버리기 → 전체 실패 결과', failRes.result.type === 'fail' && /진짜 패딩이 버려졌습니다/.test(failRes.result.message), failRes.result.message);
  const failEvtA = await A.waitFor((m) => m.t === 'result' && m.result.type === 'fail');
  check('전체 실패 결과가 A에게도 전달', failEvtA.result.type === 'fail' && failEvtA.event.kind === 'fail');
  const hFail = await (await fetch(BASE + '/api/health')).json();
  check('실패 라운드 phase=failed', hFail.round.phase === 'failed');

  // 6) 5초 뒤 새 라운드(처음부터: 500개 새로, 감옥 풀림)
  A.clear(); B.clear();
  const round2 = await A.waitFor((m) => m.t === 'round', 9000);
  check('5초 뒤 새 라운드 시작(#증가, 새 시드)', round2.round.no === wA.round.no + 1 && round2.round.seed !== seed && round2.round.phase === 'playing');
  const jailCleared = round2.players.find((p) => p.id === wA.selfId);
  check('새 라운드에서 감옥 풀림', jailCleared && jailCleared.jailed === false);
  await sleep(200);
  const h2 = await (await fetch(BASE + '/api/health')).json();
  check('새 라운드: 남은 패딩 500개 · 감옥 0명', h2.paddingsLeft === 500 && h2.jailed === 0 && h2.round.no === round2.round.no);

  // 7) 새 라운드에서 진짜 선택 → 승리
  seed = round2.round.seed;
  layout = generateLayout(seed);
  const realIdx2 = layout.paddings.findIndex((p) => p.real);
  const realStand2 = outerStand(layout, realIdx2);
  await B.walkTo(realStand2.x, realStand2.z);
  await sleep(100);
  B.clear();
  B.send({ t: 'pick', id: realIdx2 });
  const holdReal2 = await B.waitFor((m) => m.t === 'holding');
  check('라운드2: B 진짜 패딩 집기', holdReal2.id === realIdx2);
  await sleep(260);
  B.clear(); A.clear();
  B.send({ t: 'choose', id: realIdx2 });
  const winRes = await B.waitFor((m) => m.t === 'result');
  check('진짜 선택 → 전체 승리', winRes.result.type === 'win' && /찾았습니다/.test(winRes.result.message), winRes.result.message);
  const winEvtA = await A.waitFor((m) => m.t === 'result' && m.result.type === 'win');
  check('승리 결과가 A에게도 전달', /찾았습니다/.test(winEvtA.result.message));
  const stats1 = await (await fetch(BASE + '/api/stats')).json();
check('전적 DB 기록: 승리 1 · 실패 1 · 명예의 전당 1명(친구)', stats1.totalWins === 1 && stats1.totalFails === 1 && stats1.hallOfFame.length === 1 && stats1.hallOfFame[0]?.playerName === '친구', JSON.stringify(stats1));

  // 8) 5초 뒤 라운드3 → 연결 끊김 시 패딩 원위치
  A.clear();
  const round3 = await A.waitFor((m) => m.t === 'round', 9000);
  check('라운드3 시작', round3.round.no === round2.round.no + 1);
  seed = round3.round.seed;
  layout = generateLayout(seed);
  const fake3 = pickableFake(layout);
  check('라운드3: 가짜 패딩 후보', !!fake3);
  await C.join('잠깐');
  await C.walkTo(fake3.x, fake3.z);
  await sleep(100);
  C.clear(); A.clear();
  C.send({ t: 'pick', id: fake3.idx });
  await C.waitFor((m) => m.t === 'holding');
  await sleep(100);
  const hC = await (await fetch(BASE + '/api/health')).json();
  check('C가 들고 있는 동안 남은 패딩 499', hC.paddingsLeft === 499 && hC.held === 1);
  C.ws.close();
  const restored = await A.waitFor((m) => m.t === 'pad' && m.id === fake3.idx && m.state === 'pile', 4000);
  check('들고 있던 채 연결 끊김 → 패딩 원위치 복구 이벤트', !!restored.pos && Math.abs(restored.pos.x - fake3.pad.x) < 0.01);
  await sleep(150);
  const hC2 = await (await fetch(BASE + '/api/health')).json();
  check('남은 패딩 500으로 복구 · 접속 2명', hC2.paddingsLeft === 500 && hC2.held === 0 && hC2.online === 2);

  // 9) 서버 재시작 없이도 라운드 로그/이벤트 API
  const stats2 = await (await fetch(BASE + '/api/stats')).json();
  check('stats: 최근 라운드에 win/fail 기록', stats2.recentRounds.some((r) => r.result === 'win') && stats2.recentRounds.some((r) => r.result === 'fail'));
  check('hall-of-fame API', (await (await fetch(BASE + '/api/hall-of-fame')).json()).hallOfFame.length === 1);
  const evApi = await (await fetch(BASE + '/api/events')).json();
  check('events API: 이벤트 로그 존재', evApi.events.length > 3);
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
if (fail) { console.error('--- server log ---\n' + srvLog.slice(-3000)); }
process.exit(fail ? 1 : 0);
