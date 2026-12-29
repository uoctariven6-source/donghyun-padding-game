// E2E 테스트 (Playwright): 데스크톱 1440×900 + 모바일 390×844 2인 동시 접속
// 입장 → 졸라맨 동기화 → 패딩 집기 → 360° 비교 + 참고 사진 표시 → 가짜 선택=감옥(이동 제한) →
// 진짜 버리기=전체 실패 → 새 라운드 리셋 → 진짜 선택=전체 승리 → 새 라운드 → 모바일 조이스틱/채팅
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { generateLayout, PILE, PLAYER, JAIL, insideJail } from '../public/js/gameShared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = process.env.PW_CORE || '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = process.env.PW_EXE || '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);

const PORT = Number(process.env.E2E_PORT || (4400 + Math.floor(Math.random() * 300)));
const BASE = process.env.E2E_BASE || `http://127.0.0.1:${PORT}`;
const OUT = process.env.E2E_OUT || '/workspace/downloads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TAG = process.env.E2E_TAG || 'pad-e2e';

let pass = 0, fail = 0;
const errors = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name, detail ? '— ' + String(detail).slice(0, 300) : ''); }
}

let srv = null;
if (!process.env.E2E_BASE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => { if (process.env.E2E_VERBOSE) process.stdout.write('[srv] ' + d); });
  srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
}

function pickableList(seed, kind) {
  const L = generateLayout(seed);
  const out = [];
  for (let i = 0; i < L.paddings.length; i++) {
    const p = L.paddings[i], pos = L.positions[i];
    if (kind === 'real' ? !p.real : p.real) continue;
    if (kind === 'fake' && p.traits.color !== 'black') continue;
    const r = Math.hypot(pos.x - PILE.x, pos.z - PILE.z);
    if (r < PILE.radius * 0.66 || pos.y > 1.75) continue;
    let covered = false;
    for (let j = 0; j < L.positions.length; j++) {
      if (j === i) continue;
      if (L.positions[j].y <= pos.y + 0.34) continue;
      const dx = L.positions[j].x - pos.x, dz = L.positions[j].z - pos.z;
      if (dx * dx + dz * dz < 0.58 * 0.58) { covered = true; break; }
    }
    if (covered) continue;
    const r0 = Math.hypot(pos.x, pos.z) || 1;
    const sx = PILE.x + (pos.x / r0) * (PILE.blockRadius + 0.03), sz = PILE.z + (pos.z / r0) * (PILE.blockRadius + 0.03);
    const d = Math.hypot(pos.x - sx, pos.y - 1.45, pos.z - sz);
    if (d <= PLAYER.reach) out.push({ idx: i, traits: p.traits, sx, sz, pad: pos, dist: d });
  }
  return { L, out };
}
function nearest(list, x, z) {
  return list.slice().sort((a, b) => Math.hypot(a.sx - x, a.sz - z) - Math.hypot(b.sx - x, b.sz - z))[0];
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const shots = [];
async function mkPage(viewport, opts = {}) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push('console: ' + m.text()); console.log('CONSOLE.ERR', m.text().slice(0, 200)); } });
  page.on('dialog', (d) => d.dismiss());
  return page;
}
const st = (page) => page.evaluate(() => window.__PADGAME__.api.state());
async function waitState(page, fn, timeout = 120000, label = '') {
  const t0 = Date.now();
  for (;;) {
    const s = await st(page).catch(() => null);
    if (s && fn(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error(`waitState timeout ${label}`);
    await sleep(120);
  }
}
async function shot(page, name) {
  const p = `${OUT}/${TAG}-${name}.png`;
  await page.screenshot({ path: p, timeout: 60000 });
  shots.push(p);
  return p;
}

let mobile, desktop;
try {
  // ---------- 1. 모바일 입장 ----------
  mobile = await mkPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await mobile.goto(`${BASE}/?name=${encodeURIComponent('지민')}&autostart=1&fast=1`, { waitUntil: 'domcontentloaded' });
  let ms = await waitState(mobile, (s) => s.seed && s.meshes >= 150 && s.pads === 500, 120000, 'mobile world');
  check('모바일 입장: 라운드 진행 중 · 패딩 500 · 메쉬 생성', ms.phase === 'playing' && ms.pads === 500 && ms.meshes >= 150, JSON.stringify(ms));
  check('모바일 터치 UI: 조이스틱 표시', await mobile.locator('#joystick').isVisible());
  check('모바일 터치 UI: 집기 버튼 표시', await mobile.locator('#btn-grab').isVisible());
  check('모바일 HUD: 접속 1 · 남은 패딩 500', (await mobile.locator('#stat-online').textContent()) === '1' && (await mobile.locator('#stat-left').textContent()) === '500');

  // ---------- 2. 데스크톱 입장 ----------
  desktop = await mkPage({ width: 1440, height: 900 });
  await desktop.goto(`${BASE}/?name=${encodeURIComponent('승훈')}&autostart=1&fast=1`, { waitUntil: 'domcontentloaded' });
  let ds = await waitState(desktop, (s) => s.meshes >= 150 && s.online === 2, 120000, 'desktop world');
  await sleep(300);
  ms = await st(mobile);
  check('2인 동시 접속 동기화: 양쪽 모두 접속 2명', ds.online === 2 && ms.online === 2);
  check('다른 플레이어 졸라맨 생성됨', ds.players.length === 1 && ds.players[0].name === '지민', JSON.stringify(ds.players));
  await sleep(300);
  const hud = { online: await desktop.locator('#stat-online').textContent(), left: await desktop.locator('#stat-left').textContent(), jail: await desktop.locator('#stat-jail').textContent() };
  check('HUD 통계: 접속 2 · 남은 패딩 500 · 감옥 0', hud.online === '2' && hud.left === '500' && hud.jail === '0', JSON.stringify(hud));
  check('입장 후 입장 화면 숨김 · HUD 표시', await desktop.evaluate(() => document.getElementById('screen-join').classList.contains('hidden') && !document.getElementById('hud').classList.contains('hidden')));

  // ---------- 3. 졸라맨이 보이는 강당 화면 ----------
  const seed1 = ds.seed;
  // 모바일 플레이어를 데스크톱 카메라 정면 3.2m 앞으로 이동
  const dYaw = ds.self.yaw;
  const fx = -Math.sin(dYaw), fz = -Math.cos(dYaw);
  let mx = ds.self.x + fx * 3.4, mz = ds.self.z + fz * 3.4;
  // 유효한 위치로 보정
  const rr = Math.hypot(mx, mz);
  if (rr < PILE.blockRadius + 0.5) { mx *= (PILE.blockRadius + 0.8) / rr; mz *= (PILE.blockRadius + 0.8) / rr; }
  mx = Math.max(-13, Math.min(13, mx)); mz = Math.max(-21, Math.min(21, mz));
  await mobile.evaluate(({ x, z }) => window.__PADGAME__.api.walkTo(x, z), { x: mx, z: mz });
  await desktop.evaluate(({ x, z }) => {
    const S = window.__PADGAME__.S;
    const dx = x - S.self.x, dz = z - S.self.z;
    S.self.yaw = Math.atan2(-dx, -dz); S.self.pitch = -0.06;
  }, { x: mx, z: mz });
  await sleep(900);
  await shot(desktop, 'hall');
  await shot(mobile, 'mobile-hall');

  // ---------- 4. 데스크톱: 가짜 패딩 집기 → 비교 화면 ----------
  const fake = nearest(pickableList(seed1, 'fake').out, ds.self.x, ds.self.z);
  check('집을 수 있는 검은색 낚시 패딩 존재', !!fake);
  await desktop.evaluate(({ x, z }) => window.__PADGAME__.api.walkTo(x, z), { x: fake.sx, z: fake.sz });
  await desktop.evaluate(({ id }) => window.__PADGAME__.api.lookAtPad(id), { id: fake.idx });
  await sleep(300);
  await desktop.evaluate(({ id }) => window.__PADGAME__.api.pick(id), { id: fake.idx });
  await waitState(desktop, (s) => s.inspectOpen && s.self.heldId === fake.idx, 20000, 'inspect open');
  check('패딩 집기: 검사 오버레이 열림 · 서버 잠금(내가 든 상태)', true);
  check('HUD 남은 패딩 499 (집힌 패딩 제외)', (await desktop.locator('#stat-left').textContent()) === '499');
  await desktop.waitForFunction(() => window.__PADGAME__.api.state().refLoaded, null, { timeout: 90000 });
  await sleep(500);
  const refInfo = await desktop.evaluate(() => { const img = document.getElementById('ref-photo'); return { w: img.naturalWidth, h: img.naturalHeight, src: (img.src || '').slice(0, 22), visible: !!img.getClientRects().length }; });
  check('참고 사진(동현의 패딩 오프스크린 3D 렌더) 표시됨', refInfo.w > 300 && refInfo.h > 300 && refInfo.src.startsWith('data:image/png') && refInfo.visible, JSON.stringify(refInfo));
  check('비교 화면: 내가 든 패딩 캔버스 + 선택/버리기 버튼 표시', await desktop.locator('#inspect-canvas').isVisible() && await desktop.locator('#btn-choose').isVisible() && await desktop.locator('#btn-discard').isVisible());
  // 드래그로 360° 회전
  const yaw0 = await desktop.evaluate(() => window.__PADGAME__.S.inspect.yaw);
  const ib = await desktop.locator('#inspect-canvas').boundingBox();
  await desktop.mouse.move(ib.x + ib.width * 0.5, ib.y + ib.height * 0.5);
  await desktop.mouse.down();
  await desktop.mouse.move(ib.x + ib.width * 0.75, ib.y + ib.height * 0.48, { steps: 8 });
  await desktop.mouse.up();
  const yaw1 = await desktop.evaluate(() => window.__PADGAME__.S.inspect.yaw);
  check('검사 화면: 드래그로 패딩 360° 회전', Math.abs(yaw1 - yaw0) > 0.3, `${yaw0.toFixed(2)} → ${yaw1.toFixed(2)}`);
  await shot(desktop, 'compare');

  // 모바일에서도 데스크톱이 패딩을 들고 있는 상태 동기화 확인(남은 499)
  await sleep(300);
  check('모바일에도 남은 패딩 499 동기화', (await mobile.locator('#stat-left').textContent()) === '499');

  // ---------- 5. 가짜 선택 → 감옥 ----------
  await sleep(250);
  await desktop.click('#btn-choose');
  await waitState(desktop, (s) => s.self.jailed === true, 8000, 'jailed');
  check('가짜 패딩 선택 → 감옥에 갇힘', true);
  check('감옥 안내 배너 표시', await desktop.locator('#jail-notice').isVisible());
  const logTxt = await desktop.locator('#log-list').innerText();
  check('로그에 감옥 공지("가짜 패딩을 선택했습니다")', /가짜 패딩을 선택했습니다/.test(logTxt), logTxt.slice(-120));
  const mobileLog = await mobile.locator('#log-list').innerText();
  check('모바일에도 감옥 공지 동기화', /감옥에 갇혔습니다/.test(mobileLog));
  check('HUD 감옥 1명', (await desktop.locator('#stat-jail').textContent()) === '1');
  // 감옥 안에서 이동 시도 → 감옥 밖으로 못 나감
  await desktop.keyboard.down('KeyW');
  await sleep(900);
  await desktop.keyboard.up('KeyW');
  await sleep(200);
  ds = await st(desktop);
  check('감옥 이동 제한: WASD로도 감옥 밖으로 못 나감', ds.self.jailed && insideJail(ds.self.x, ds.self.z), JSON.stringify(ds.self));
  // 감옥 안에서 채팅 가능
  await desktop.fill('#chat-input', '감옥에서 응원한다');
  await desktop.press('#chat-input', 'Enter');
  await sleep(500);
  ms = await st(mobile);
  const mlog2 = await mobile.locator('#log-list').innerText();
  check('감옥에서 채팅 전송 → 모바일 로그에 표시', mlog2.includes('감옥에서 응원한다'), mlog2.slice(-100));
  await sleep(400);
  await shot(desktop, 'jail');

  // ---------- 6. 모바일: 진짜 패딩 집기 → 버리기 = 전체 실패 ----------
  const real1 = pickableList(seed1, 'real').out[0];
  check('진짜 패딩은 바깥쪽 표면에 있어 손이 닿음', !!real1);
  await mobile.evaluate(({ x, z }) => window.__PADGAME__.api.walkTo(x, z), { x: real1.sx, z: real1.sz });
  await mobile.evaluate(({ id }) => window.__PADGAME__.api.lookAtPad(id), { id: real1.idx });
  await sleep(250);
  await mobile.evaluate(({ id }) => window.__PADGAME__.api.pick(id), { id: real1.idx });
  await waitState(mobile, (s) => s.inspectOpen && s.self.heldId === real1.idx, 20000, 'mobile inspect');
  await mobile.waitForFunction(() => window.__PADGAME__.api.state().refLoaded, null, { timeout: 90000 });
  await sleep(400);
  check('모바일 비교 화면: 버튼이 뷰포트 안에 표시', await mobile.locator('#btn-choose').isVisible() && await mobile.locator('#btn-discard').isVisible());
  const mb = await mobile.locator('#btn-choose').boundingBox();
  check('모바일 비교 화면 레이아웃이 390×844 안에 들어옴', mb && mb.y + mb.height <= 844 && mb.x >= 0 && mb.x + mb.width <= 390, JSON.stringify(mb));
  await shot(mobile, 'mobile-compare');
  await sleep(250);
  await mobile.click('#btn-discard');
  await waitState(mobile, (s) => s.phase === 'failed', 8000, 'fail phase');
  const failTitle = await mobile.locator('#result-title').textContent();
  check('진짜 버리기 → 전체 실패 결과 표시', /진짜 패딩이 버려졌습니다/.test(failTitle), failTitle);
  await sleep(500);
  const dRes = await desktop.waitForFunction(() => !document.getElementById('result-overlay').classList.contains('hidden'), null, { timeout: 12000 }).then(() => true).catch(() => false);
  check('전체 실패 결과가 데스크톱(감옥 안)에도 표시', dRes);
  await shot(mobile, 'mobile-fail');
  await shot(desktop, 'desktop-fail');

  // ---------- 7. 5초 뒤 새 라운드(처음부터 리셋) ----------
  const roundBefore = ds.roundNo;
  ds = await waitState(desktop, (s) => s.roundNo === roundBefore + 1 && s.phase === 'playing' && s.meshes >= 150, 20000, 'round 2');
  ms = await waitState(mobile, (s) => s.roundNo === roundBefore + 1 && s.phase === 'playing' && s.meshes >= 150, 20000, 'round 2 mobile');
  check('5초 뒤 새 라운드 시작: 라운드 증가 · 남은 패딩 500', ms.roundNo === roundBefore + 1 && (await mobile.locator('#stat-left').textContent()) === '500');
  check('새 라운드에서 감옥 해제 · 감옥 안내 숨김', ds.self.jailed === false && !(await desktop.locator('#jail-notice').isVisible()));
  check('새 라운드에서 시드 변경', ds.seed !== seed1);
  await sleep(400);

  // ---------- 8. 라운드 2: 모바일이 진짜 선택 → 승리 ----------
  const real2 = pickableList(ds.seed, 'real').out[0];
  await mobile.evaluate(({ x, z }) => window.__PADGAME__.api.walkTo(x, z), { x: real2.sx, z: real2.sz });
  await mobile.evaluate(({ id }) => window.__PADGAME__.api.lookAtPad(id), { id: real2.idx });
  await sleep(250);
  await mobile.evaluate(({ id }) => window.__PADGAME__.api.pick(id), { id: real2.idx });
  await waitState(mobile, (s) => s.inspectOpen && s.self.heldId === real2.idx, 20000, 'mobile inspect 2');
  await mobile.waitForFunction(() => window.__PADGAME__.api.state().refLoaded, null, { timeout: 90000 });
  await sleep(300);
  await mobile.click('#btn-choose');
  ms = await waitState(mobile, (s) => s.phase === 'won', 8000, 'win phase');
  const winTitle = await mobile.locator('#result-title').textContent();
  check('진짜 선택 → 전체 승리 "지민님이 동현의 패딩을 찾았습니다!"', /지민님이 동현의 패딩을 찾았습니다/.test(winTitle), winTitle);
  check('데스크톱에도 승리 결과 표시', await desktop.waitForFunction(() => !document.getElementById('result-overlay').classList.contains('hidden') && /찾았습니다/.test(document.getElementById('result-title').textContent), null, { timeout: 12000 }).then(() => true).catch(() => false));
  await sleep(500);
  await shot(mobile, 'mobile-win');
  await shot(desktop, 'desktop-win');

  // 라운드 3 시작 대기
  ds = await waitState(desktop, (s) => s.roundNo === roundBefore + 2 && s.phase === 'playing' && s.meshes >= 150, 20000, 'round 3');
  check('승리 후 5초 뒤 새 라운드 시작', ds.roundNo === roundBefore + 2);

  // ---------- 9. 모바일 조이스틱 · 집기 버튼 동작 ----------
  const p0 = (await st(mobile)).self;
  await mobile.evaluate(() => {
    const zone = document.getElementById('joystick');
    const r = document.getElementById('joy-base').getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, x, y) => zone.dispatchEvent(new PointerEvent(type, { pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    ev('pointerdown', cx, cy);
    ev('pointermove', cx, cy - 40);
  });
  await sleep(1100);
  const joy = await mobile.evaluate(() => ({ x: window.__PADGAME__.S.joy.x, y: window.__PADGAME__.S.joy.y }));
  await mobile.evaluate(() => {
    const zone = document.getElementById('joystick');
    const r = document.getElementById('joy-base').getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    zone.dispatchEvent(new PointerEvent('pointerup', { pointerId: 77, pointerType: 'touch', clientX: cx, clientY: cy - 40, bubbles: true }));
  });
  const p1 = (await st(mobile)).self;
  check('모바일 가상 조이스틱: 입력 → 앞으로 이동', joy.y < -0.5 && Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.3, `joy=${JSON.stringify(joy)} moved=${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)}`);

  // ---------- 10. 서버 API/로그 ----------
  const health = await (await fetch(BASE + '/api/health')).json();
  check('health API: online 2 · db ok', health.online === 2 && health.db.ok === true);
  const stats = await (await fetch(BASE + '/api/stats')).json();
  check('stats API: 승리 1 · 실패 1 · 명예의 전당 1명(지민)', stats.totalWins >= 1 && stats.totalFails >= 1 && stats.hallOfFame.some((h) => h.playerName === '지민'), JSON.stringify(stats.hallOfFame));

  check('콘솔/페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.error('EXCEPTION', e.stack || e);
  try { if (desktop) await shot(desktop, 'debug-desktop'); } catch (_) {}
  try { if (mobile) await shot(mobile, 'debug-mobile'); } catch (_) {}
} finally {
  await browser.close().catch(() => {});
  if (srv) srv.kill('SIGTERM');
}

console.log('\nshots:', shots.join(', '));
console.log(`\n[e2e] ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
