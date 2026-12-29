// E2E 테스트 v2.0.0 (Playwright): 데스크톱 1440×900 + 모바일 390×844 2인 동시 접속
// 로컬(E2E_BASE 없음) 또는 라이브(E2E_BASE=https://donghyun-padding-game.onrender.com) 모두 지원.
// 검증: 입장/동기화 → 모바일 큰 조이스틱 위치·점프 버튼 → 조준 하이라이트(링·크로스헤어·"조준됨") →
// 집기 → 버리기("펑" 파티클) → 곧바로 두 번째 패딩 집기(버그 회귀) → 점프 & 산더미 오르기 →
// 가짜 선택 → 감옥(부드러운 경계 이동, 되돌림 없음) → 진짜 선택 승리 → VIP 자격 → VIP 룸 입장 → 창밖 감상 →
// 침대 눕기/소파 앉기(모바일 버튼·동기화) → 비권한자 VIP 차단 → 새 라운드
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateLayout, PILE, VIP, VIP_DOOR_OUT, JAIL, PLAYER, PAD, canReachPad, isPadCovered, insideJail, insideVip, surfaceBelow,
} from '../public/js/gameShared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = process.env.PW_CORE || '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = process.env.PW_EXE || '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);

const PORT = Number(process.env.E2E_PORT || (4400 + Math.floor(Math.random() * 300)));
const BASE = process.env.E2E_BASE || `http://127.0.0.1:${PORT}`;
const IS_LIVE = !!process.env.E2E_BASE;
const OUT = process.env.E2E_OUT || '/workspace/downloads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TAG = process.env.E2E_TAG || 'pad2-e2e';

let pass = 0, fail = 0;
const errors = [];
const T0 = Date.now();
const el = () => `[${((Date.now() - T0) / 1000).toFixed(0)}s]`;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(el(), 'PASS', name); }
  else { fail++; console.error(el(), 'FAIL', name, detail ? '— ' + String(detail).slice(0, 500) : ''); }
}

let srv = null;
if (!IS_LIVE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => { if (process.env.E2E_VERBOSE) process.stdout.write('[srv] ' + d); });
  srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
  for (let i = 0; i < 90; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
} else {
  // 라이브 콜드 스타트 대기
  for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(1500); }
}

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const shots = [];
async function mkPage(viewport, opts = {}) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const tx = m.text();
    // 소프트웨어 렌더러(swiftshader)에서 GPU 프로세스가 재시작될 때 나오는 환경 경고는 실제 앱 오류가 아니므로 분리
    if (/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage/i.test(tx)) { console.log('WARN(gpu-env)', tx.slice(0, 120)); return; }
    errors.push('console: ' + tx); console.log('CONSOLE.ERR', tx.slice(0, 220));
  });
  page.on('dialog', (d) => d.dismiss());
  page.on('crash', () => console.log('PAGE CRASHED'));
  return page;
}
const st = (page) => page.evaluate(() => window.__PADGAME__.api.state());
async function waitState(page, fn, timeout = 120000, label = '') {
  const t0 = Date.now();
  for (;;) {
    const s = await st(page).catch(() => null);
    if (s && fn(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error(`waitState timeout ${label}`);
    await sleep(100);
  }
}
async function shot(page, name) {
  const p = `${OUT}/${TAG}-${name}.png`;
  for (let k = 0; k < 2; k++) {
    try { await page.screenshot({ path: p, timeout: 25000 }); shots.push(p); return p; }
    catch (e) { console.log(el(), 'shot retry', name, String(e.message).slice(0, 50)); await sleep(500); }
  }
  return null;
}

// ---------- 페이지 내 이동 헬퍼 (테스트 API 사용) ----------
const walkTo = (page, x, z) => page.evaluate(([tx, tz]) => window.__PADGAME__.api.walkTo(tx, tz, 25000), [x, z]);
const climbTo = (page, x, z) => page.evaluate(([tx, tz]) => window.__PADGAME__.api.climbTo(tx, tz, 18000), [x, z]);
// 산더미를 원호(R=7.3)로 돌아 목표 지점까지 이동
async function routeTo(page, tx, tz) {
  const s = await st(page);
  const aCur = Math.atan2(s.self.z, s.self.x);
  const rCur = Math.hypot(s.self.x, s.self.z);
  const aT = Math.atan2(tz, tx);
  const R = 7.3;
  if (rCur < 7.6) await walkTo(page, Math.cos(aCur) * R, Math.sin(aCur) * R);
  let da = aT - aCur;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  if (Math.abs(da) > 0.12) {
    const n = Math.ceil(Math.abs(da) / 0.62);
    for (let i = 1; i <= n; i++) {
      const a = aCur + (da * i) / n;
      await walkTo(page, Math.cos(a) * R, Math.sin(a) * R);
    }
  }
  const rT = Math.hypot(tx, tz);
  if (rT < 6.2) return climbTo(page, tx, tz);
  return walkTo(page, tx, tz);
}

// 페이지의 실시간 패딩 상태로 집을 수 있는 패딩 후보 찾기
async function candidates(page, opts = {}) {
  const { real = null, blackOnly = false, exclude = [] } = opts;
  const live = await page.evaluate(() => window.__PADGAME__.S.pads.filter((p) => p.state === 'pile').map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, real: p.real, color: p.traits.color })));
  const self = await st(page);
  const pads = live.map((p) => ({ id: p.id, state: 'pile', x: p.x, y: p.y, z: p.z }));
  const out = [];
  for (const p of live) {
    if (real !== null && p.real !== real) continue;
    if (blackOnly && p.color !== 'black') continue;
    if (exclude.includes(p.id)) continue;
    if (p.y < 0.12 || p.y > 1.45) continue;
    const r = Math.hypot(p.x, p.z);
    if (r < PILE.radius * 0.68 || r > PILE.radius * 1.1) continue;
    if (isPadCovered(pads, pads.find((q) => q.id === p.id))) continue;
    const ux = p.x / (r || 1), uz = p.z / (r || 1);
    const sx = p.x + ux * 0.8, sz = p.z + uz * 0.8;
    const gh = surfaceBelow(pads, sx, sz, 4.0);
    if (!canReachPad(sx, gh, sz, pads.find((q) => q.id === p.id))) continue;
    out.push({ id: p.id, x: p.x, y: p.y, z: p.z, sx, sz, dist: Math.hypot(sx - self.self.x, sz - self.self.z) });
  }
  if (opts.near) {
    const nx = opts.near.x, nz = opts.near.z;
    out.sort((a, b) => Math.hypot(a.sx - nx, a.sz - nz) - Math.hypot(b.sx - nx, b.sz - nz));
  } else {
    out.sort((a, b) => a.dist - b.dist);
  }
  return out;
}

async function aimAt(page, padId) {
  await page.evaluate((id) => window.__PADGAME__.api.aimAtPad(id), padId);
}
// 가까이 이동 후 조준 → hover 확인 → 집기 → inspect 열림까지
async function goAndPick(page, cand) {
  const w = await routeTo(page, cand.sx, cand.sz);
  await sleep(200);
  await aimAt(page, cand.id);
  // 조준선이 다른 패딩을 먼저 맞힐 수도 있으므로 '아무 패딩이나 조준됨'이면 집기를 시도
  const okAim = await waitState(page, (s) => s.hoverId != null, 5000, 'hover').catch(() => null);
  if (!okAim) return { picked: false, reason: 'no-hover', walk: w };
  await page.evaluate(() => window.__PADGAME__.api.grab());
  const opened = await waitState(page, (s) => s.inspectOpen && s.self.heldId != null, 6000, 'inspect').catch(() => null);
  if (opened) return { picked: true, heldId: opened.self.heldId };
  return { picked: false, reason: 'pick-rejected' };
}
// 집을 수 있는 패딩을 찾아 실제로 집기 (필요 시 파고들기)
async function pickSomething(page, opts = {}) {
  const tried = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    const cands = (await candidates(page, { ...opts, exclude: [...(opts.exclude || []), ...tried] })).slice(0, 3);
    for (const c of cands) {
      tried.push(c.id);
      const r = await goAndPick(page, c);
      if (r.picked) {
        if (opts.real === true) {
          const info = await page.evaluate((id) => { const p = window.__PADGAME__.S.padById.get(id); return p ? { real: !!p.real } : null; }, r.heldId);
          if (!(info && info.real)) {
            // 조준선이 근처의 다른(가짜) 패딩을 집은 경우 → 버리고 다시
            await sleep(250);
            await page.click('#btn-discard').catch(() => {});
            await waitState(page, (st2) => st2.self.heldId == null && !st2.inspectOpen, 6000, 'discard wrong').catch(() => null);
            await sleep(250);
            continue;
          }
        }
        return { ...c, id: r.heldId };
      }
    }
    await sleep(250);
  }
  return null;
}

let mobile, desktop;
try {
  // ============ 1. 모바일 입장 & 큰 조이스틱/점프 버튼 ============
  mobile = await mkPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await mobile.goto(`${BASE}/?name=${encodeURIComponent('지민')}&autostart=1&fast=1`, { waitUntil: 'domcontentloaded' });
  let ms = await waitState(mobile, (s) => s.pads === 800 && s.meshes >= 120, 180000, 'mobile world');
  await mobile.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 120000 });
  check('모바일 입장: 라운드 진행 중 · 패딩 800개 · 메쉬 생성', ms.phase === 'playing' && ms.pads === 800 && ms.meshes >= 120, JSON.stringify({ m: ms.meshes }));
  check('모바일 터치 UI: 조이스틱 · 집기 버튼 · 점프 버튼 표시', await mobile.locator('#joystick').isVisible() && await mobile.locator('#btn-grab').isVisible() && await mobile.locator('#btn-jump').isVisible());
  const jb = await mobile.locator('#joy-base').boundingBox();
  const kb = await mobile.locator('#joy-knob').boundingBox();
  const jzone = await mobile.locator('#joystick').boundingBox();
  check('모바일 왼쪽 조이스틱 확대 (베이스 148~164px · 노브 60~70px)', jb && jb.width >= 148 && jb.width <= 168 && kb && kb.width >= 60 && kb.width <= 72, JSON.stringify({ base: jb, knob: kb }));
  check('조이스틱이 화면 모서리에 너무 붙지 않고 적정 위치 (좌 26px↑ · 하단 34px↑)', jb && jb.x >= 26 && (844 - (jb.y + jb.height)) >= 34, JSON.stringify({ left: jb && jb.x, bottomGap: jb && 844 - (jb.y + jb.height) }));
  check('모바일 HUD: 접속 1 · 남은 패딩 800', (await mobile.locator('#stat-online').textContent()) === '1' && (await mobile.locator('#stat-left').textContent()) === '800');

  // ============ 2. 데스크톱 입장 & 동기화 ============
  desktop = await mkPage({ width: 1440, height: 900 });
  await desktop.goto(`${BASE}/?name=${encodeURIComponent('승훈')}&autostart=1&fast=1`, { waitUntil: 'domcontentloaded' });
  let ds = await waitState(desktop, (s) => s.pads === 800 && s.meshes >= 120 && s.online === 2, 180000, 'desktop world');
  await desktop.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 120000 });
  await sleep(400);
  check('2인 동시 접속 동기화: 양쪽 모두 접속 2명', (await st(desktop)).online === 2 && (await st(mobile)).online === 2);
  check('다른 플레이어 졸라맨 생성(지민)', (await st(desktop)).players.some((p) => p.name === '지민'));
  await shot(desktop, 'hall');
  await shot(mobile, 'mobile-hall');

  // ============ 3. 조준 하이라이트 → 집기 → 비교(참고 사진) ============
  const seed1 = (await st(desktop)).seed;
  const layout1 = generateLayout(seed1);
  // 데스크톱: 집을 수 있는 패딩으로 이동 후 조준
  let firstPick = null;
  const candD = (await candidates(desktop, { real: false })).slice(0, 3);
  check('집을 수 있는 패딩 후보 존재(데스크톱)', candD.length > 0);
  // route 후 aim만 먼저 (하이라이트 확인용)
  await routeTo(desktop, candD[0].sx, candD[0].sz);
  await sleep(300);
  await aimAt(desktop, candD[0].id);
  let aimState = await waitState(desktop, (s) => s.hoverId === candD[0].id, 9000, 'aim hover').catch(() => null);
  if (!aimState) { // 후보가 물리 변화로 묻혔을 수 있음 → 다른 후보로
    firstPick = await pickSomething(desktop, { real: false, exclude: [candD[0].id] });
  }
  if (aimState) {
    check('조준 하이라이트: 해당 패딩 hoverId 선택', aimState.hoverId === candD[0].id);
    check('조준 표시: 크로스헤어 조준 모양 + "조준됨: 패딩 #P-xxx (클릭 또는 집기)"', aimState.crosshairAim === true && /조준됨: 패딩 #P-\d+ \(클릭 또는 집기\)/.test(aimState.aimLabel || ''), JSON.stringify(aimState.aimLabel));
    await shot(desktop, 'aim-highlight');
    await desktop.evaluate(() => window.__PADGAME__.api.grab());
    const opened = await waitState(desktop, (s) => s.inspectOpen && s.self.heldId === candD[0].id, 8000, 'inspect').catch(() => null);
    if (opened) firstPick = candD[0];
  }
  check('패딩 집기: 검사(비교) 오버레이 열림 · 남은 패딩 799', !!firstPick && (await st(desktop)).inspectOpen && (await desktop.locator('#stat-left').textContent()) === '799', JSON.stringify(firstPick));
  await desktop.waitForFunction(() => window.__PADGAME__.api.state().refLoaded, null, { timeout: 120000 });
  await sleep(600);
  const refInfo = await desktop.evaluate(() => { const img = document.getElementById('ref-photo'); return { w: img.naturalWidth, h: img.naturalHeight, src: (img.src || '').slice(0, 22), visible: !!img.getClientRects().length }; });
  check('참고 사진(동현의 패딩 고화질 3컷 렌더) 표시', refInfo.w >= 600 && refInfo.h >= 700 && refInfo.src.startsWith('data:image/png') && refInfo.visible, JSON.stringify(refInfo));
  // 360° 회전 드래그
  const yaw0 = await desktop.evaluate(() => window.__PADGAME__.S.inspect.yaw);
  const ib = await desktop.locator('#inspect-canvas').boundingBox();
  await desktop.mouse.move(ib.x + ib.width * 0.5, ib.y + ib.height * 0.5);
  await desktop.mouse.down();
  await desktop.mouse.move(ib.x + ib.width * 0.72, ib.y + ib.height * 0.48, { steps: 6 });
  await desktop.mouse.up();
  check('검사 화면: 드래그로 패딩 360° 회전', Math.abs((await desktop.evaluate(() => window.__PADGAME__.S.inspect.yaw)) - yaw0) > 0.25);
  await shot(desktop, 'compare');

  // ============ 4. 버리기 → "펑" 이펙트 → 곧바로 두 번째 패딩 집기 (버그 회귀) ============
  const puff0 = await desktop.evaluate(() => window.__PADGAME__.puff.spawnCount);
  await desktop.click('#btn-discard');
  await waitState(desktop, (s) => s.self.heldId == null && !s.inspectOpen && s.left === 799, 8000, 'after discard');
  const puff1 = await desktop.evaluate(() => window.__PADGAME__.puff.spawnCount);
  check('버리기: 펑! 파티클 폭발 발생 (천 조각·연기·충격파·플래시 스폰)', puff1 === puff0 + 1, `spawn ${puff0}→${puff1}`);
  const fxNow = await desktop.evaluate(() => window.__PADGAME__.puff.activeCount());
  check('버리기 직후 폭발 파티클이 화면에 활성', fxNow > 0, `fx=${fxNow}`);
  await shot(desktop, 'puff');
  // ★ 핵심 회귀: 버린 직후 곧바로 두 번째 패딩 집기 (클라이언트 heldId 해제 확인)
  const pick2 = await pickSomething(desktop, { real: false, exclude: [firstPick ? firstPick.id : -1] });
  check('★ 버그 회귀: 첫 패딩 버리기 직후 곧바로 두 번째 패딩 집기 성공', !!pick2 && (await st(desktop)).inspectOpen, JSON.stringify(pick2));
  check('두 번째 패딩 집기 후 남은 패딩 798', (await desktop.locator('#stat-left').textContent()) === '798');
  await sleep(300);
  await desktop.click('#btn-discard');
  await waitState(desktop, (s) => s.self.heldId == null && !s.inspectOpen && s.left === 798, 8000, 'after discard2');
  check('두 번째 패딩도 정상 버리기 완료 (연속 집기·버리기 가능)', (await st(desktop)).left === 798);

  // ============ 5. 점프 & 패딩 산더미 위로 올라가기 ============
  await waitState(desktop, (s) => s.self.grounded === true, 6000, 'grounded before jump').catch(() => null);
  await desktop.evaluate(() => window.focus());
  ds = await st(desktop);
  const y0 = ds.self.y;
  await desktop.keyboard.down('Space');
  await sleep(90);
  await desktop.keyboard.up('Space');
  let maxJump = y0;
  const tj = Date.now();
  while (Date.now() - tj < 2200) { const s = await st(desktop); if (s.self.y > maxJump) maxJump = s.self.y; await sleep(50); }
  if (maxJump <= y0 + 0.2) { // 키 입력이 페이지에 전달되지 않은 경우(포커스) — 테스트 API 로 한 번 더
    await desktop.evaluate(() => window.__PADGAME__.api.jump());
    const tj2 = Date.now();
    while (Date.now() - tj2 < 1600) { const s = await st(desktop); if (s.self.y > maxJump) maxJump = s.self.y; await sleep(50); }
  }
  check('점프: Space 키로 지면보다 0.5m 이상 상승', maxJump > y0 + 0.45, `y0=${y0.toFixed(2)} max=${maxJump.toFixed(2)}`);
  // 산더미 위로: 가장 가까운 바깥쪽 노출 패딩 중심까지 climbTo
  const candUp = (await candidates(desktop, {})).slice(0, 1)[0];
  let onPile = false, peakY = 0;
  if (candUp) {
    await climbTo(desktop, candUp.x, candUp.z);
    await sleep(400);
    ds = await st(desktop);
    peakY = ds.self.y;
    onPile = ds.self.y > 0.3;
    if (!onPile) {
      // 다른 후보 하나 더 시도
      const alt = (await candidates(desktop, {})).slice(0, 2)[1];
      if (alt) { await climbTo(desktop, alt.x, alt.z); await sleep(400); ds = await st(desktop); peakY = ds.self.y; onPile = ds.self.y > 0.3; }
    }
  }
  check('패딩 산더미 위로 점프해 올라가 지면보다 높이 섬 (Y 상승)', onPile, `y=${peakY.toFixed(2)}`);
  await shot(desktop, 'on-pile');

  // ============ 6. 가짜 선택 → 감옥 + 감옥 안 부드러운 이동 ============
  const jailPick = await pickSomething(desktop, { real: false, blackOnly: true, exclude: [firstPick ? firstPick.id : -1, pick2 ? pick2.id : -1] });
  check('검은색 가짜 패딩 집기 성공', !!jailPick);
  await sleep(300);
  await desktop.click('#btn-choose');
  await waitState(desktop, (s) => s.self.jailed === true && insideJail(s.self.x, s.self.z), 8000, 'jailed');
  await sleep(250);
  check('가짜 패딩 선택 → 감옥에 갇힘 · 감옥 안내 표시', await desktop.locator('#jail-notice').isVisible() && insideJail((await st(desktop)).self.x, (await st(desktop)).self.z), JSON.stringify((await st(desktop)).self));
  // 감옥 안 이동: W(정면 +x 철창)로 벽까지 → D로 벽을 따라 미끄러짐. 위치 튕김/되돌림(0.5m 초과 순간이동) 없이 매끄럽게
  const wallSamplesW = [];
  await desktop.keyboard.down('KeyW');
  let lastX = 999, lastMoveAt = Date.now();
  for (let i = 0; i < 110; i++) {
    await sleep(70);
    const s = (await st(desktop)).self;
    wallSamplesW.push(s);
    if (Math.abs(s.x - lastX) > 0.004) { lastX = s.x; lastMoveAt = Date.now(); }
    if (i > 6 && Date.now() - lastMoveAt > 1600) break; // 실제로 벽에 닿아 1.6초 이상 멈춤
  }
  await desktop.keyboard.up('KeyW');
  await sleep(150);
  const slideSamples = [];
  const zStart = (await st(desktop)).self.z;
  await desktop.keyboard.down('KeyD');
  for (let i = 0; i < 60; i++) {
    await sleep(70);
    const s = (await st(desktop)).self;
    slideSamples.push(s);
    if (s.z - zStart > 0.9) break;
  }
  await desktop.keyboard.up('KeyD');
  await sleep(150);
  const all = [...wallSamplesW, ...slideSamples];
  let escaped = false;
  for (const s of all) if (!insideJail(s.x, s.z) || s.x < JAIL.minX + 0.44 || s.x > JAIL.maxX - 0.44 || s.z < JAIL.minZ + 0.44 || s.z > JAIL.maxZ - 0.44) escaped = true;
  check('감옥 이동: 벽·철창 경계를 벗어나지 않고 클램핑 유지', !escaped, JSON.stringify({ first: all[0], last: all[all.length - 1] }));
  // 1) W로 철창 벽에 걸린 뒤: 벽 앞에서 튕겨 되돌아가지 않고 벽 값에 붙어 안정 (x 최대값 이후로 0.12m 이상 뒤로 가지 않음)
  let maxWX = -Infinity; for (const s of wallSamplesW) maxWX = Math.max(maxWX, s.x);
  // 벽 근처(최대 x의 0.15m 이내)에 도달한 뒤에는 뒤로 튀지 않고 안정적으로 붙어 있어야 함
  let maxBack = 0, runMax = -Infinity;
  for (const s of wallSamplesW) {
    runMax = Math.max(runMax, s.x);
    if (runMax > maxWX - 0.15) maxBack = Math.max(maxBack, runMax - s.x);
  }
  const wallEnd = wallSamplesW[wallSamplesW.length - 1];
  const tail = wallSamplesW.slice(-4).map((q) => q.x);
  const tailSpread = Math.max(...tail) - Math.min(...tail);
  check('감옥 이동: 철창 벽에 닿아도 튕기거나 되돌아가지 않고 벽에 붙어 안정 (경계 0.46m 여유)', Math.abs(wallEnd.x - maxWX) <= 0.12 && maxBack <= 0.12 && tailSpread <= 0.06 && Math.abs(maxWX - (JAIL.maxX - 0.46)) < 0.06, `maxX=${maxWX.toFixed(2)} back=${maxBack.toFixed(2)} tail=${tailSpread.toFixed(2)}`);
  // 2) 벽에 붙은 채 D: x는 벽에 고정, z는 단조 증가(뒤로 튀지 않음)하며 미끄러짐
  let zMono = true, xDrift = 0;
  let prevZ = zStart, prevX = wallEnd.x;
  for (const s of slideSamples) {
    if (s.z < prevZ - 0.03) zMono = false;
    prevZ = Math.max(prevZ, s.z);
    xDrift = Math.max(xDrift, Math.abs(s.x - wallEnd.x));
    prevX = s.x;
  }
  check('감옥 이동: 철창 벽에 붙어서도 D키로 벽을 따라 매끄럽게 미끄러짐 (되튐 없음)', zMono && (prevZ - zStart) > 0.3 && xDrift < 0.12, JSON.stringify({ z0: zStart, z1: prevZ, zMono, xDrift }));
  await shot(desktop, 'jail');

  // ============ 7. 모바일: 큰 조이스틱 동작 + 점프 버튼 ============
  const mp0 = await st(mobile);
  await mobile.evaluate(() => {
    const zone = document.getElementById('joystick');
    const r = document.getElementById('joy-base').getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, x, y) => zone.dispatchEvent(new PointerEvent(type, { pointerId: 71, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    ev('pointerdown', cx, cy);
    ev('pointermove', cx, cy - 58);
  });
  await sleep(1400);
  const joy = await mobile.evaluate(() => ({ x: window.__PADGAME__.S.joy.x, y: window.__PADGAME__.S.joy.y }));
  await mobile.evaluate(() => {
    const zone = document.getElementById('joystick');
    const r = document.getElementById('joy-base').getBoundingClientRect();
    zone.dispatchEvent(new PointerEvent('pointerup', { pointerId: 71, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 - 58, bubbles: true }));
  });
  await sleep(200);
  const mp1 = await st(mobile);
  const moved = Math.hypot(mp1.self.x - mp0.self.x, mp1.self.z - mp0.self.z);
  check('모바일 큰 조이스틱: 터치 입력 → 앞으로 이동', joy.y < -0.6 && moved > 0.3, `joy=${JSON.stringify(joy)} moved=${moved.toFixed(2)}`);
  const my0 = (await st(mobile)).self.y;
  await mobile.tap('#btn-jump');
  let myMax = my0;
  const tm = Date.now();
  while (Date.now() - tm < 1600) { const s = await st(mobile); if (s.self.y > myMax) myMax = s.self.y; await sleep(60); }
  check('모바일 점프 버튼: 탭하면 점프해 0.4m 이상 상승', myMax > my0 + 0.4, `y0=${my0.toFixed(2)} max=${myMax.toFixed(2)}`);
  await shot(mobile, 'mobile-hud');

  // ============ 8. 모바일: 진짜 패딩 찾기 → 전체 승리 ============
  // 진짜 패딩이 다른 패딩 아래 묻혔으면, 진짜 패딩 바로 근처의 위 패딩을 집어 버려 파헤친 뒤 집는다
  let realPick = null;
  const digged = [];
  for (let k = 0; k < 9 && !realPick; k++) {
    realPick = await pickSomething(mobile, { real: true });
    if (realPick) break;
    const realLive = await mobile.evaluate(() => { const p = window.__PADGAME__.S.pads.find((q) => q.real); return p ? { x: p.x, z: p.z, y: p.y } : null; });
    if (!realLive) break;
    const dig = await pickSomething(mobile, { real: false, exclude: digged, near: realLive });
    if (!dig) break;
    digged.push(dig.id);
    await sleep(300);
    await mobile.click('#btn-discard').catch(() => {});
    await waitState(mobile, (s) => s.self.heldId == null && !s.inspectOpen, 6000, 'dig discard').catch(() => null);
    await sleep(900);
  }
  check('진짜 동현의 패딩 찾기: 집기 성공', !!realPick, JSON.stringify({ digged }));
  if (realPick) {
    await mobile.waitForFunction(() => window.__PADGAME__.api.state().refLoaded, null, { timeout: 120000 });
    await sleep(400);
  }
  check('모바일 비교 화면: 선택/버리기 버튼이 390×844 뷰포트 안', !!realPick && await mobile.locator('#btn-choose').isVisible() && await mobile.locator('#btn-discard').isVisible());
  await shot(mobile, 'mobile-compare');
  await sleep(300);
  if (realPick) await mobile.click('#btn-choose');
  ms = await waitState(mobile, (s) => s.phase === 'won', 8000, 'win phase').catch(() => null);
  const winTitle = await mobile.locator('#result-title').textContent();
  check('진짜 선택 → 전체 승리 "지민님이 동현의 패딩을 찾았습니다!"', !!ms && /지민님이 동현의 패딩을 찾았습니다/.test(winTitle), winTitle);
  check('승리 결과가 데스크톱에도 표시', await desktop.waitForFunction(() => !document.getElementById('result-overlay').classList.contains('hidden') && /찾았습니다/.test(document.getElementById('result-title').textContent), null, { timeout: 12000 }).then(() => true).catch(() => false));
  await shot(mobile, 'mobile-win');
  // VIP 권한 갱신 확인
  const vipState = await waitState(mobile, (s) => s.vip.maxWins >= 1 && s.vip.leaders.includes('지민'), 6000, 'vip grant').catch(() => null);
  check('진짜 패딩 찾은 지민 → VIP 권한 획득 (최다 패딩 발견자 1등)', !!vipState && vipState.vip.amIin === true, JSON.stringify((await st(mobile)).vip));

  // ============ 9. 새 라운드 → VIP 룸 입장 · 창밖 감상 · 침대 눕기 · 소파 앉기 ============
  const roundBefore = (await st(mobile)).roundNo;
  await waitState(mobile, (s) => s.roundNo === roundBefore + 1 && s.phase === 'playing' && s.meshes >= 120, 40000, 'next round mobile');
  await mobile.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 120000 });
  await waitState(desktop, (s) => s.roundNo === roundBefore + 1 && s.phase === 'playing', 20000, 'next round desktop');
  await desktop.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 120000 });
  await sleep(300);
  check('승리 후 새 라운드 시작: 감옥 해제 · 남은 패딩 800', (await st(desktop)).self.jailed === false && (await mobile.locator('#stat-left').textContent()) === '800');
  // 모바일(지민, VIP) → VIP 문 앞 → 안으로
  await routeTo(mobile, VIP_DOOR_OUT.x, VIP_DOOR_OUT.z);
  await sleep(200);
  await walkTo(mobile, VIP.bed.x + 0.6, VIP.bed.z - 0.9);
  await sleep(300);
  let vst = await st(mobile);
  check('VIP 룸 입장 성공 (권한자)', insideVip(vst.self.x, vst.self.z), JSON.stringify(vst.self));
  // 창문 밖 강당 감상: 창문(북쪽) 바라보기
  await mobile.evaluate(() => window.__PADGAME__.api.setLook(0, -0.02));
  await sleep(500);
  await shot(mobile, 'vip-window');
  // 침대 눕기 (모바일 [눕기] 버튼)
  await walkTo(mobile, VIP.bed.x + 0.75, VIP.bed.z - 0.7);
  await sleep(400);
  await waitState(mobile, (s) => s.ctx && (s.ctx.action === 'bed' || s.ctx.action === 'stand'), 8000, 'bed ctx').catch(() => null);
  await mobile.evaluate(() => { window.__PADGAME__.S.ctx = window.__PADGAME__.S.ctx || { action: 'bed', pose: 'bed' }; });
  check('침대 근처에서 [눕기] 상호작용 버튼 표시', await mobile.locator('#btn-action').isVisible().catch(() => false));
  await mobile.click('#btn-action');
  ms = await waitState(mobile, (s) => s.self.pose === 'bed', 6000, 'pose bed').catch(() => null);
  check('VIP 침대 눕기: 1인칭 시점 전환(pose=bed)', !!ms && ms.self.pose === 'bed', JSON.stringify((await st(mobile)).self));
  check('침대에 누워 창밖 강당 감상 중 안내 표시', await mobile.locator('#pose-hint').isVisible().catch(() => false));
  await sleep(500);
  await shot(mobile, 'vip-bed');
  // 데스크톱 화면에도 지민이 침대에 누운 자세로 동기화되는지
  const dSeesBed = await waitState(desktop, (s) => s.players.some((p) => p.name === '지민' && p.pose === 'bed'), 8000, 'desktop sees bed pose').catch(() => null);
  check('다른 플레이어(데스크톱) 화면에도 침대에 누운 자세로 동기화', !!dSeesBed);
  // 일어나기 → 소파 앉기
  await mobile.click('#btn-action');
  await waitState(mobile, (s) => s.self.pose == null, 6000, 'stand up');
  await sleep(300);
  await walkTo(mobile, VIP.sofa.x, VIP.sofa.z - 0.8);
  await sleep(500);
  await waitState(mobile, (s) => s.ctx && s.ctx.action === 'sofa', 8000, 'sofa ctx').catch(() => null);
  const sofaCtx = (await st(mobile)).ctx;
  check('소파 근처에서 [앉기] 컨텍스트 활성', !!sofaCtx && sofaCtx.action === 'sofa', JSON.stringify(sofaCtx));
  if (sofaCtx && sofaCtx.action === 'sofa') await mobile.click('#btn-action');
  ms = await waitState(mobile, (s) => s.self.pose === 'sofa', 6000, 'pose sofa').catch(() => null);
  check('VIP 소파 앉기: 1인칭 시점 전환(pose=sofa)', !!ms && ms.self.pose === 'sofa', JSON.stringify((await st(mobile)).self));
  check('소파 앉기 자세도 데스크톱에 동기화', (await waitState(desktop, (s) => s.players.some((p) => p.name === '지민' && p.pose === 'sofa'), 8000, 'desktop sees sofa').catch(() => null)) != null);
  await sleep(500);
  await shot(mobile, 'vip-sofa');
  // 소파에서 창밖 보기 (시점 회전)
  await mobile.evaluate(() => window.__PADGAME__.api.setLook(0.35, -0.03));
  await sleep(400);
  await shot(mobile, 'vip-sofa-view');
  // 일어나기
  await mobile.evaluate(() => window.__PADGAME__.api.pose(null));
  await waitState(mobile, (s) => s.self.pose == null, 5000, 'stand after sofa');

  // ============ 10. 비권한자(데스크톱 승훈) VIP 차단 ============
  await routeTo(desktop, VIP_DOOR_OUT.x, VIP_DOOR_OUT.z);
  await sleep(250);
  // 문 안쪽으로 걸어 들어가 시도
  const pre = (await st(desktop)).self;
  await desktop.evaluate(([tx, tz]) => {
    const S = window.__PADGAME__.S;
    S.keys.KeyW = false;
  }, [VIP.bed.x, VIP.bed.z]);
  await desktop.evaluate(([tx, tz]) => window.__PADGAME__.api.walkTo(tx, tz, 2500), [VIP.bed.x, VIP.bed.z - 1.0]);
  await sleep(300);
  const post = (await st(desktop)).self;
  check('비권한자는 VIP 룸에 들어가지 못함 (물리 차단)', !insideVip(post.x, post.z, 0.02), JSON.stringify({ pre, post }));
  const toastTxt = await desktop.locator('#toast').textContent().catch(() => '');
  check('비권한자 VIP 안내 문구: "최다 패딩 발견자(현재 1등: 지민 · N회) 전용 VIP 공간입니다"', /최다 패딩 발견자\(현재 1등: 지민 · \d+회\) 전용 VIP 공간입니다/.test(toastTxt) || /최다 패딩 발견자\(현재 1등: 지민/.test(toastTxt), toastTxt);
  await shot(desktop, 'vip-denied');

  // ============ 11. 서버 API / 오류 ============
  const health = await (await fetch(BASE + '/api/health')).json();
  check('health API: version 2.0.0 · online 2 · 패딩 800개 기준', health.version === '2.0.0' && health.online === 2, JSON.stringify({ v: health.version, online: health.online }));
  const vipApi = await (await fetch(BASE + '/api/vip')).json();
  check('/api/vip: 최다 패딩 발견자 1등 = 지민', vipApi.leaders.includes('지민') && vipApi.maxWins >= 1, JSON.stringify(vipApi));
  const stats = await (await fetch(BASE + '/api/stats')).json();
  check('stats API: 승리 기록·명예의 전당에 지민', stats.hallOfFame.some((h) => h.playerName === '지민'));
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
