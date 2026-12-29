// arena.js — 아주 큰 체육관/강당 3D 배경 (마룻바닥·트러스 천장·무대·농구 골대·창문 벽·출입문·철창 감옥)
import * as THREE from '../vendor/three.module.min.js';
import { HALL, JAIL } from './gameShared.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function texFromCanvas(c, { repeatX = 1, repeatY = 1, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = aniso;
  return t;
}

// ---------- 프로시저럴 텍스처 ----------
function makeFloorTextures(aniso) {
  const S = 1024;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  // 마룻바닥 (세로 방향 플랭크)
  ctx.fillStyle = '#b07a3d'; ctx.fillRect(0, 0, S, S);
  const plankW = 46;
  for (let x = 0; x < S; x += plankW) {
    const tone = 150 + Math.floor(Math.random() * 42);
    ctx.fillStyle = `rgb(${tone + 26},${Math.floor(tone * 0.72)},${Math.floor(tone * 0.4)})`;
    ctx.fillRect(x, 0, plankW - 2, S);
    // 결(grain)
    for (let k = 0; k < 26; k++) {
      const gx = x + 4 + Math.random() * (plankW - 8);
      ctx.strokeStyle = `rgba(70,42,18,${0.05 + Math.random() * 0.09})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx + (Math.random() - 0.5) * 8, S); ctx.stroke();
    }
    // 플랭크 이음
    ctx.fillStyle = 'rgba(30,18,8,0.55)';
    ctx.fillRect(x - 1, 0, 2, S);
    for (let y = (x * 7) % 180; y < S; y += 180 + (x % 3) * 20) ctx.fillRect(x, y, plankW, 2);
  }
  // 코트 라인 (배드민턴/농구 코트)
  ctx.strokeStyle = 'rgba(245,240,230,0.85)'; ctx.lineWidth = 6;
  ctx.strokeRect(46, 46, S - 92, S - 92);
  ctx.beginPath(); ctx.moveTo(46, S / 2); ctx.lineTo(S - 46, S / 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 130, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 24, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeRect(S / 2 - 150, 46, 300, 190);
  ctx.strokeRect(S / 2 - 150, S - 46 - 190, 300, 190);
  const map = texFromCanvas(c, { aniso });

  // 러프니스 맵(플랭크 광택 변화)
  const rc = makeCanvas(256, 256), rctx = rc.getContext('2d');
  rctx.fillStyle = '#5a5a5a'; rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    rctx.fillStyle = `rgba(${90 + Math.random() * 80},${90 + Math.random() * 80},${90 + Math.random() * 80},0.25)`;
    rctx.fillRect(Math.random() * 256, Math.random() * 256, 14, 2);
  }
  const rough = texFromCanvas(rc, { srgb: false, aniso });
  return { map, rough };
}

function makeWallTexture(lenM, heightM, { windows = true, doors = false, wainscot = true, title = '' } = {}) {
  const W = 1024, H = 512;
  const c = makeCanvas(W, H), ctx = c.getContext('2d');
  const e = makeCanvas(W, H), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  // 상부 회벽
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3b4048'); g.addColorStop(1, '#2a2e35');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 패널 라인
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 3;
  for (let x = 0; x <= W; x += W / 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H * 0.72); ctx.stroke(); }
  // 하부 우드 패널 (약 2.2m)
  const wainH = Math.round(H * 0.26);
  if (wainscot) {
    const wg = ctx.createLinearGradient(0, H - wainH, 0, H);
    wg.addColorStop(0, '#7a5530'); wg.addColorStop(1, '#573a1f');
    ctx.fillStyle = wg; ctx.fillRect(0, H - wainH, W, wainH);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, H - wainH, W, 6);
    for (let x = 0; x < W; x += W / 16) { ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x, H - wainH, 3, wainH); }
  }
  // 아주 큰 창문들 (밤하늘/조명 빛)
  if (windows) {
    const n = Math.max(4, Math.round(lenM / 5.2));
    const ww = (W / n) * 0.62, wh = H * 0.34;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.19) * (W / n);
      const y = H * 0.1;
      const grd = ctx.createLinearGradient(x, y, x, y + wh);
      grd.addColorStop(0, '#cfe3ff'); grd.addColorStop(1, '#8fb6e8');
      ctx.fillStyle = grd; ctx.fillRect(x, y, ww, wh);
      // 창틀
      ctx.strokeStyle = '#1d2128'; ctx.lineWidth = 8; ctx.strokeRect(x, y, ww, wh);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x + ww / 2, y); ctx.lineTo(x + ww / 2, y + wh); ctx.stroke();
      for (let k = 1; k < 3; k++) { ctx.beginPath(); ctx.moveTo(x, y + (wh * k) / 3); ctx.lineTo(x + ww, y + (wh * k) / 3); ctx.stroke(); }
      // 창 밖 빛 번짐
      ectx.fillStyle = '#bcd6ff'; ectx.fillRect(x + 4, y + 4, ww - 8, wh - 8);
      ectx.fillStyle = '#000';
      ectx.fillRect(x + ww / 2 - 2, y, 4, wh);
      for (let k = 1; k < 3; k++) ectx.fillRect(x, y + (wh * k) / 3 - 2, ww, 4);
    }
  }
  // 출입문
  if (doors) {
    const dw = W * 0.13, dh = H * 0.44, dy = H - dh - H * 0.02;
    for (const dx of [W * 0.12, W * 0.72]) {
      ctx.fillStyle = '#2c2118'; ctx.fillRect(dx - 10, dy - 10, dw + 20, dh + 10);
      ctx.fillStyle = '#4a3524'; ctx.fillRect(dx, dy, dw, dh);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(dx + dw / 2 - 2, dy, 4, dh);
      ctx.fillStyle = '#c9ced6'; ctx.fillRect(dx + dw / 2 - 20, dy + dh * 0.52, 12, 4); ctx.fillRect(dx + dw / 2 + 8, dy + dh * 0.52, 12, 4);
    }
  }
  if (title) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(title, 30, H * 0.075);
  }
  return { map: texFromCanvas(c, { aniso: 8 }), emissiveMap: texFromCanvas(e, { aniso: 4 }) };
}

function makeTextTexture(text, { w = 1024, h = 256, bg = '#16213a', fg = '#ffffff', sub = '', accent = '#f2c14a' } = {}) {
  const c = makeCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = accent; ctx.lineWidth = 8; ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.floor(h * (sub ? 0.42 : 0.5))}px "Pretendard","Noto Sans KR",sans-serif`;
  ctx.fillText(text, w / 2, sub ? h * 0.4 : h / 2);
  if (sub) {
    ctx.fillStyle = accent;
    ctx.font = `bold ${Math.floor(h * 0.2)}px sans-serif`;
    ctx.fillText(sub, w / 2, h * 0.76);
  }
  return texFromCanvas(c, { aniso: 4 });
}

function makeCurtainTexture() {
  const c = makeCanvas(512, 512), ctx = c.getContext('2d');
  for (let x = 0; x < 512; x += 4) {
    const s = Math.sin((x / 512) * Math.PI * 14);
    const r = 120 + s * 44, g = 18 + s * 10, b = 26 + s * 12;
    ctx.fillStyle = `rgb(${Math.max(0, r)},${Math.max(0, g)},${Math.max(0, b)})`;
    ctx.fillRect(x, 0, 4, 512);
  }
  const grd = ctx.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, 'rgba(0,0,0,0.45)'); grd.addColorStop(0.3, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, 512, 512);
  return texFromCanvas(c, { aniso: 4 });
}

// ---------- 강당 조립 ----------
export function buildArena(scene, renderer) {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const group = new THREE.Group();
  group.name = 'arena';
  scene.add(group);

  const W = HALL.maxX - HALL.minX; // 28
  const D = HALL.maxZ - HALL.minZ; // 44
  const H = HALL.height;           // 11

  // 마룻바닥
  const floorTex = makeFloorTextures(Math.min(8, aniso));
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map, roughnessMap: floorTex.rough, roughness: 0.34, metalness: 0.14, envMapIntensity: 1.15,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0);
  group.add(floor);

  // 천장
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.95 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, H, 0);
  group.add(ceil);

  // 벽 4면 (안쪽을 향하는 평면 + 창문 발광)
  const wallMat = (len, opts) => {
    const t = makeWallTexture(len, H, opts);
    return new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.15,
      roughness: 0.86, metalness: 0.02,
    });
  };
  const northMat = wallMat(W, { windows: false, title: '' });
  const wallN = new THREE.Mesh(new THREE.PlaneGeometry(W, H), northMat);
  wallN.position.set(0, H / 2, HALL.minZ);
  wallN.rotation.y = 0;
  group.add(wallN);

  const southMat = wallMat(W, { windows: true, doors: true });
  const wallS = new THREE.Mesh(new THREE.PlaneGeometry(W, H), southMat);
  wallS.position.set(0, H / 2, HALL.maxZ);
  wallS.rotation.y = Math.PI;
  group.add(wallS);

  const eastMat = wallMat(D, { windows: true });
  const wallE = new THREE.Mesh(new THREE.PlaneGeometry(D, H), eastMat);
  wallE.position.set(HALL.maxX, H / 2, 0);
  wallE.rotation.y = -Math.PI / 2;
  group.add(wallE);

  const westMat = wallMat(D, { windows: true });
  const wallW = new THREE.Mesh(new THREE.PlaneGeometry(D, H), westMat);
  wallW.position.set(HALL.minX, H / 2, 0);
  wallW.rotation.y = Math.PI / 2;
  group.add(wallW);

  // 벽 받침 검은 띠
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.8 });
  for (const [x, z, w, d] of [[0, HALL.minZ + 0.05, W, 0.1], [0, HALL.maxZ - 0.05, W, 0.1], [HALL.minX + 0.05, 0, 0.1, D], [HALL.maxX - 0.05, 0, 0.1, D]]) {
    const sk = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, d), skirtMat);
    sk.position.set(x, 0.16, z); group.add(sk);
  }

  // 강철 트러스 (천장 보)
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.45, metalness: 0.75, envMapIntensity: 1 });
  const trussZ = [-18, -12, -6, 0, 6, 12, 18];
  for (const z of trussZ) {
    const t = new THREE.Group();
    const bot = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.16, 0.16), steel); bot.position.y = 9.1;
    const top = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.16, 0.16), steel); top.position.y = 10.5;
    t.add(bot, top);
    for (let i = 0; i < 18; i++) {
      const x0 = -W / 2 + 0.7 + i * ((W - 1.4) / 18);
      const diag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.7), steel);
      diag.position.set(x0 + (W - 1.4) / 36, 9.8, 0);
      diag.rotation.z = i % 2 ? 0.72 : -0.72;
      t.add(diag);
      const vert = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.08), steel);
      vert.position.set(x0, 9.8, 0);
      t.add(vert);
    }
    t.position.z = z;
    group.add(t);
  }

  // 천장 조명등 (발광 패널 + 실제 광원은 별도)
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 2.4, roughness: 0.4 });
  const lampPositions = [[0, -8], [0, 0], [0, 8], [-6.5, -4], [6.5, -4], [-6.5, 8], [6.5, 8], [0, -17], [0, 17]];
  for (const [lx, lz] of lampPositions) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.7), lampMat);
    panel.position.set(lx, 8.75, lz);
    group.add(panel);
    const rod1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 6), steel); rod1.position.set(lx - 1.3, 8.95, lz);
    const rod2 = rod1.clone(); rod2.position.x = lx + 1.3;
    group.add(rod1, rod2);
  }

  // ---------- 무대 (북쪽 끝) ----------
  const stage = new THREE.Group();
  const stageMat = new THREE.MeshStandardMaterial({ color: 0x4f3a24, roughness: 0.6, metalness: 0.05 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(17, 0.85, 5.6), stageMat);
  deck.position.set(0, 0.425, -19.1);
  stage.add(deck);
  const stageEdge = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.1, 0.16), new THREE.MeshStandardMaterial({ color: 0xc9a24e, roughness: 0.35, metalness: 0.5 }));
  stageEdge.position.set(0, 0.85, -16.28);
  stage.add(stageEdge);
  // 계단
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.21, 0.42), stageMat);
    step.position.set(-6.2, 0.105 + i * 0.21, -15.6 - 0.0 - (3 - i) * 0.0 - 0.0);
    step.position.z = -15.15 - i * 0.42; step.position.y = 0.8 - i * 0.2;
    stage.add(step);
  }
  // 붉은 커튼 배경
  const curtainMat = new THREE.MeshStandardMaterial({ map: makeCurtainTexture(), roughness: 0.85 });
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(17, 9.4), curtainMat);
  curtain.position.set(0, 5.4, -21.85);
  stage.add(curtain);
  // 커튼 양옆 장식
  const curtainSideL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9.4, 0.4), new THREE.MeshStandardMaterial({ color: 0x5d1420, roughness: 0.85 }));
  curtainSideL.position.set(-8.6, 5.4, -21.5);
  const curtainSideR = curtainSideL.clone(); curtainSideR.position.x = 8.6;
  stage.add(curtainSideL, curtainSideR);
  // 무대 위 현수막
  const bannerTex = makeTextTexture('동현의 패딩 찾기', { sub: 'PICKLE HIGH SCHOOL GYMNASIUM', bg: '#13213c' });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.6), new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.8, emissive: 0x1b2c4d, emissiveIntensity: 0.55 }));
  banner.position.set(0, 7.9, -17.2);
  stage.add(banner);
  const bannerRod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 11.4, 8), steel);
  bannerRod.rotation.z = Math.PI / 2; bannerRod.position.set(0, 9.2, -17.2);
  stage.add(bannerRod);
  // 단상 연단
  const lectern = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.15, 0.7), new THREE.MeshStandardMaterial({ color: 0x3d2b1a, roughness: 0.55 }));
  lectern.position.set(-3.6, 1.43, -16.9);
  stage.add(lectern);
  const lecternTop = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.08, 0.85), new THREE.MeshStandardMaterial({ color: 0xc9a24e, roughness: 0.4, metalness: 0.4 }));
  lecternTop.position.set(-3.6, 2.02, -16.9); lecternTop.rotation.x = 0.18;
  stage.add(lecternTop);
  group.add(stage);

  // 무대 조명 스포트라이트 (성능을 위해 1개만)
  const stageSpot = new THREE.SpotLight(0xffe0b0, 220, 32, 0.62, 0.6, 1.5);
  stageSpot.position.set(0, 8.4, -13.5);
  stageSpot.target.position.set(0, 1, -19.5);
  group.add(stageSpot, stageSpot.target);

  // ---------- 농구 골대 2개 ----------
  function makeHoop(sideX) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 12), steel);
    pole.position.set(sideX * 13.1, 1.8, 8.5);
    g.add(pole);
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 1.2), steel);
    base.position.set(sideX * 13.1, 0.09, 8.5); g.add(base);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), steel);
    arm.position.set(sideX * 12.35, 3.35, 8.5); g.add(arm);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 1.8), new THREE.MeshStandardMaterial({ color: 0xf4f6f8, transparent: true, opacity: 0.82, roughness: 0.2 }));
    board.position.set(sideX * 11.7, 3.25, 8.5); g.add(board);
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.11, 1.86), new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.5 }));
    boardFrame.position.set(sideX * 11.72, 3.25, 8.5); g.add(boardFrame);
    const innerSq = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.42, 0.6), new THREE.MeshStandardMaterial({ color: 0xd93a2f, roughness: 0.4 }));
    innerSq.position.set(sideX * 11.665, 3.0, 8.5); g.add(innerSq);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 8, 24), new THREE.MeshStandardMaterial({ color: 0xe2552a, roughness: 0.45, metalness: 0.4 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(sideX * 11.33, 3.05, 8.5); g.add(rim);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.42, 12, 3, true), new THREE.MeshBasicMaterial({ color: 0xf0f0f0, wireframe: true, transparent: true, opacity: 0.75 }));
    net.position.set(sideX * 11.33, 2.83, 8.5); g.add(net);
    return g;
  }
  group.add(makeHoop(1), makeHoop(-1));

  // ---------- 벽면 배너/명판 ----------
  const bannerSide = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.8), new THREE.MeshStandardMaterial({
    map: makeTextTexture('피클고등학교 체육관', { w: 1024, h: 200, bg: '#10203a', accent: '#7fb0ff' }), roughness: 0.8,
  }));
  bannerSide.position.set(HALL.maxX - 0.06, 6.0, -6);
  bannerSide.rotation.y = -Math.PI / 2;
  group.add(bannerSide);
  const bannerSide2 = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.8), new THREE.MeshStandardMaterial({
    map: makeTextTexture('제 1회 패딩 찾기 대회', { w: 1024, h: 200, bg: '#1f1626', accent: '#f2c14a' }), roughness: 0.8,
  }));
  bannerSide2.position.set(HALL.minX + 0.06, 6.0, -6);
  bannerSide2.rotation.y = Math.PI / 2;
  group.add(bannerSide2);

  // 출입문 3D 문틀 (남쪽 벽 안쪽)
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5, metalness: 0.3 });
  const exitMat = new THREE.MeshStandardMaterial({ color: 0x0c3216, emissive: 0x35e06a, emissiveIntensity: 1.8 });
  for (const dx of [-9.8, 9.8]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.7, 0.18), frameMat);
    frame.position.set(dx, 1.35, HALL.maxZ - 0.1); group.add(frame);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.45, 0.12), doorMat);
    door.position.set(dx, 1.26, HALL.maxZ - 0.16); group.add(door);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.45, 0.14), frameMat);
    seam.position.set(dx, 1.26, HALL.maxZ - 0.17); group.add(seam);
    const exit = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.26, 0.08), exitMat);
    exit.position.set(dx, 3.05, HALL.maxZ - 0.2); group.add(exit);
  }

  // ---------- 철창 감옥 (강당 한쪽) ----------
  const jail = new THREE.Group();
  jail.name = 'jail';
  const barMat = new THREE.MeshStandardMaterial({ color: 0x878e97, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.3 });
  const jminX = JAIL.minX, jmaxX = JAIL.maxX, jminZ = JAIL.minZ, jmaxZ = JAIL.maxZ, jh = JAIL.height;
  const barGeo = new THREE.CylinderGeometry(0.034, 0.034, jh, 8);
  const barTransforms = [];
  const barGap = 0.29;
  // 앞면 (x = jmaxX) / 뒷면 (x = jminX): z 따라
  for (const bx of [jminX, jmaxX]) {
    for (let z = jminZ; z <= jmaxZ + 0.001; z += barGap) barTransforms.push([bx, jh / 2, z]);
  }
  // 양옆면 (z = jminZ / jmaxZ): x 따라
  for (const bz of [jminZ, jmaxZ]) {
    for (let x = jminX; x <= jmaxX + 0.001; x += barGap) barTransforms.push([x, jh / 2, bz]);
  }
  const barMesh = new THREE.InstancedMesh(barGeo, barMat, barTransforms.length);
  const dummy = new THREE.Object3D();
  barTransforms.forEach((t, i) => { dummy.position.set(t[0], t[1], t[2]); dummy.updateMatrix(); barMesh.setMatrixAt(i, dummy.matrix); });
  barMesh.instanceMatrix.needsUpdate = true;
  jail.add(barMesh);
  // 가로 레일 (상/중/하)
  for (const ry of [0.14, 1.5, jh - 0.1]) {
    for (const bx of [jminX, jmaxX]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, jmaxZ - jminZ + 0.1), barMat);
      rail.position.set(bx, ry, (jminZ + jmaxZ) / 2); jail.add(rail);
    }
    for (const bz of [jminZ, jmaxZ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(jmaxX - jminX + 0.1, 0.09, 0.09), barMat);
      rail.position.set((jminX + jmaxX) / 2, ry, bz); jail.add(rail);
    }
  }
  // 모서리 기둥
  for (const cx of [jminX, jmaxX]) for (const cz of [jminZ, jmaxZ]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, jh + 0.15, 0.16), barMat);
    post.position.set(cx, (jh + 0.15) / 2, cz); jail.add(post);
  }
  // 감옥 바닥
  const jailFloor = new THREE.Mesh(new THREE.BoxGeometry(jmaxX - jminX, 0.08, jmaxZ - jminZ), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.9 }));
  jailFloor.position.set((jminX + jmaxX) / 2, 0.04, (jminZ + jmaxZ) / 2);
  jail.add(jailFloor);
  // 천장 격자
  const jailTop = new THREE.Mesh(new THREE.BoxGeometry(jmaxX - jminX + 0.1, 0.07, jmaxZ - jminZ + 0.1), barMat);
  jailTop.position.set((jminX + jmaxX) / 2, jh + 0.03, (jminZ + jmaxZ) / 2);
  jail.add(jailTop);
  // 감옥 문 (앞면 중앙) 프레임
  const doorZ = 15.75;
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0x5b626b, roughness: 0.35, metalness: 0.85 });
  for (const dz of [doorZ - 0.62, doorZ + 0.62]) {
    const df = new THREE.Mesh(new THREE.BoxGeometry(0.11, jh, 0.11), doorFrameMat);
    df.position.set(jmaxX, jh / 2, dz); jail.add(df);
  }
  const lockBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.2), new THREE.MeshStandardMaterial({ color: 0xc9a24e, roughness: 0.3, metalness: 0.85 }));
  lockBox.position.set(jmaxX + 0.02, 1.25, doorZ + 0.58); jail.add(lockBox);
  // 감옥 간판
  const jailSign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.62), new THREE.MeshStandardMaterial({
    map: makeTextTexture('감 옥  ·  JAIL', { w: 1024, h: 240, bg: '#5c1218', fg: '#ffffff', accent: '#f2c14a' }),
    emissive: 0x3a0a0e, emissiveIntensity: 0.7, roughness: 0.6,
  }));
  jailSign.position.set(jmaxX + 0.08, jh + 0.62, (jminZ + jmaxZ) / 2);
  jailSign.rotation.y = Math.PI / 2;
  jail.add(jailSign);
  const signPost = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 2.7), frameMat);
  signPost.position.set(jmaxX, jh + 0.28, (jminZ + jmaxZ) / 2);
  jail.add(signPost);
  // 감옥 위 조명 (발광 등만 — 실제 광원은 성능을 위해 생략하고 창발광/헴스피어로 채움)
  const jailLampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lampMat);
  jailLampMesh.position.set((jminX + jmaxX) / 2, jh - 0.12, (jminZ + jmaxZ) / 2);
  jail.add(jailLampMesh);
  group.add(jail);

  // ---------- 조명 (모바일 성능을 위해 최소 구성: 헴스피어 + 키 디렉셔널 + 산더미 스포트 + 사이드 스포트 2개) ----------
  const hemi = new THREE.HemisphereLight(0xe6edff, 0x463c2e, 1.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff1dc, 1.55);
  key.position.set(6, 14, 8);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x9fbfff, 0.55);
  fill.position.set(-8, 10, -10);
  scene.add(fill);
  const pileSpot = new THREE.SpotLight(0xfff4e0, 340, 28, 0.78, 0.55, 1.3);
  pileSpot.position.set(0, 9.2, 0.01);
  pileSpot.target.position.set(0, 0, 0);
  scene.add(pileSpot, pileSpot.target);
  const sideSpots = [];
  for (const [sx, sz, color] of [[-9, 2, 0xffe9c8], [9, -2, 0xcfe2ff]]) {
    const sp = new THREE.SpotLight(color, 130, 26, 0.7, 0.7, 1.5);
    sp.position.set(sx, 9.0, sz);
    sp.target.position.set(sx * 0.6, 0, sz * 0.6);
    scene.add(sp, sp.target);
    sideSpots.push(sp);
  }
  // 산더미 바닥 접지 그림자 (원형 그라디언트)
  const shC = makeCanvas(256, 256), shx = shC.getContext('2d');
  const gr = shx.createRadialGradient(128, 128, 20, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.7, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  shx.fillStyle = gr; shx.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(shC);
  const pileShadow = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 15.5), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  pileShadow.rotation.x = -Math.PI / 2;
  pileShadow.position.set(0, 0.012, 0);
  group.add(pileShadow);

  return { group, hemi, key, fill, pileSpot, sideSpots, pileShadow, shadowTex };
}

// 캐릭터 발밑 그림자용 텍스처
export function makeBlobShadowTexture() {
  const c = makeCanvas(128, 128), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(0.7, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

// 반사/금속 광택용 환경맵
export function buildEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(20, 16, 12);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x39404d, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));
  const lightBoxes = [
    [0, 9, 0, 0xfff4e0, 16], [0, 9, -8, 0xfff4e0, 10], [0, 9, 8, 0xfff4e0, 10],
    [-10, 4, 0, 0x8fb4ff, 6], [10, 4, 0, 0x8fb4ff, 6],
  ];
  for (const [x, y, z, color, s] of lightBoxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, 0.4, s * 0.35), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    envScene.add(m);
  }
  const floorM = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x5a4630 }));
  floorM.rotation.x = -Math.PI / 2; floorM.position.y = -6;
  envScene.add(floorM);
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  skyGeo.dispose(); skyMat.dispose();
  return rt.texture;
}
