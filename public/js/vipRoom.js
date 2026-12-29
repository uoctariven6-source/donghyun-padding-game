// vipRoom.js — 감옥 바로 옆 고급 VIP 룸 (최다 패딩 발견자 전용)
// 큰 통유리 창문(강당·패딩 산더미 전망) + 고급 침대(프레임·매트리스·이불·베개 2개) + 벨벳 소파 + 카펫 + 스탠드 조명 + VIP 명패/자동문
import * as THREE from '../vendor/three.module.min.js';
import { VIP, JAIL } from './gameShared.js';

const FY = VIP.floorY;          // 데크 바닥 높이 0.36
const H = VIP.wallHeight;       // 3.4
const X0 = VIP.minX, X1 = VIP.maxX, Z0 = VIP.minZ, Z1 = VIP.maxZ;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function woodTexture(base = '#3a2a1c', dark = '#1f150d') {
  return canvasTex(512, 512, (ctx) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const y = Math.random() * 512;
      ctx.strokeStyle = `rgba(20,10,4,${0.05 + Math.random() * 0.12})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath(); ctx.moveTo(0, y);
      ctx.bezierCurveTo(170, y + (Math.random() - 0.5) * 16, 340, y + (Math.random() - 0.5) * 16, 512, y);
      ctx.stroke();
    }
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = dark; ctx.fillRect(x, 0, 3, 512);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (let i = 0; i < 20; i++) ctx.fillRect(Math.random() * 512, Math.random() * 512, 60, 1.5);
  });
}

function panelTexture() {
  // 고급 벽 패널(짙은 월넛 + 골드 라인)
  return canvasTex(512, 512, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#443327'); g.addColorStop(0.5, '#372920'); g.addColorStop(1, '#2a1f18');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + Math.random() * 0.1})`;
      ctx.lineWidth = 1;
      const y = Math.random() * 512;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y + (Math.random() - 0.5) * 10); ctx.stroke();
    }
    // 세로 패널 홈 + 금장 테두리
    for (const x of [0, 170, 342, 512]) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - 2, 0, 4, 512);
      ctx.fillStyle = 'rgba(212,175,95,0.35)'; ctx.fillRect(x + 3, 0, 1.5, 512);
    }
    ctx.strokeStyle = 'rgba(212,175,95,0.45)'; ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, 496, 496);
  });
}

function carpetTexture() {
  return canvasTex(512, 512, (ctx) => {
    ctx.fillStyle = '#4a1a22'; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(212,175,95,0.75)'; ctx.lineWidth = 10; ctx.strokeRect(18, 18, 476, 476);
    ctx.strokeStyle = 'rgba(212,175,95,0.4)'; ctx.lineWidth = 4; ctx.strokeRect(38, 38, 436, 436);
    // 가운데 다이아 문양
    ctx.save(); ctx.translate(256, 256); ctx.rotate(Math.PI / 4);
    for (const s of [150, 105, 60]) {
      ctx.strokeStyle = 'rgba(212,175,95,0.5)'; ctx.lineWidth = 6; ctx.strokeRect(-s / 2, -s / 2, s, s);
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 2000; i++) ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  });
}

function quiltTexture(colorA = '#1d2a4a', colorB = '#2a3c66') {
  return canvasTex(512, 512, (ctx) => {
    ctx.fillStyle = colorA; ctx.fillRect(0, 0, 512, 512);
    // 퀼팅 다이아몬드 패턴
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 3;
    for (let i = -512; i < 1024; i += 46) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i, 512); ctx.lineTo(i + 512, 0); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.5;
    for (let i = -512; i < 1024; i += 46) {
      ctx.beginPath(); ctx.moveTo(i + 2, 0); ctx.lineTo(i + 514, 512); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let i = 0; i < 14; i++) ctx.fillRect(Math.random() * 512, Math.random() * 512, 90 + Math.random() * 80, 12);
  });
}

export function buildVipRoom(scene) {
  const group = new THREE.Group();
  group.name = 'vipRoom';
  scene.add(group);

  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a24e, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.4 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.4, metalness: 0.7 });
  const wallTex = panelTexture();
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.62, metalness: 0.06, envMapIntensity: 0.7 });
  const woodTex = woodTexture();
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.42, metalness: 0.06, envMapIntensity: 0.9 });
  const floorMat = new THREE.MeshStandardMaterial({ map: woodTexture('#6a4c30', '#33220f'), roughness: 0.34, metalness: 0.08, envMapIntensity: 1.1 });
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.9 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8ecff, transparent: true, opacity: 0.10, roughness: 0.04, metalness: 0.0,
    side: THREE.DoubleSide, envMapIntensity: 1.6, depthWrite: false,
  });

  const W = X1 - X0, D = Z1 - Z0;
  const cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;

  // ---- 데크 바닥 ----
  const deck = new THREE.Mesh(new THREE.BoxGeometry(W, FY, D), floorMat);
  deck.position.set(cx, FY / 2, cz);
  group.add(deck);
  // 데크 앞 계단(문 앞)
  for (let i = 0; i < 2; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(VIP.doorHalf * 2 + 0.5, FY / 2, 0.32), woodMat);
    step.position.set(VIP.doorX, (FY / 2) * (i + 1) / 2 - FY / 4 + (i === 0 ? FY / 4 : 0), Z0 - 0.2 - (1 - i) * 0.32);
    // i=0: 낮은 단(0.18), i=1: 높은 단(0.36)
    step.position.y = (FY / 2) * (i === 0 ? 1 : 2) / 2;
    step.position.z = Z0 - 0.5 + i * 0.32;
    group.add(step);
  }
  // 입구 옆 데크 테두리(골드 라인)
  const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.05, 0.06), gold);
  trim.position.set(cx, FY - 0.02, Z0); group.add(trim);

  // ---- 벽 ----
  const wallT = 0.12;
  const addWall = (w, h, d, x, y, z, mat = wallMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); group.add(m); return m;
  };
  // 서쪽 벽 (감옥과 맞닿은 쪽)
  addWall(wallT, H, D, X0, FY + H / 2, cz);
  // 남쪽 벽
  addWall(W, H, wallT, cx, FY + H / 2, Z1);
  // 동쪽 벽
  addWall(wallT, H, D, X1, FY + H / 2, cz);
  // 벽 하단/상단 골드 몰딩
  for (const [w, d, x, z] of [[wallT + 0.03, D + 0.03, X0, cz], [W, wallT + 0.03, cx, Z1], [wallT + 0.03, D, X1, cz]]) {
    const baseM = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), darkMetal);
    baseM.position.set(x, FY + 0.05, z); group.add(baseM);
    const topM = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.05, d + 0.02), gold);
    topM.position.set(x, FY + H - 0.05, z); group.add(topM);
  }
  // 천장
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(W, 0.1, D), ceilMat);
  ceil.position.set(cx, FY + H + 0.05, cz); group.add(ceil);
  // 천장 코브 조명(따뜻한 발광 스트립)
  const coveMat = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffdf9e, emissiveIntensity: 2.6, roughness: 0.5 });
  for (const x of [X0 + 0.35, X1 - 0.35]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, D - 0.7), coveMat);
    strip.position.set(x, FY + H - 0.06, cz); group.add(strip);
  }
  const coveBack = new THREE.Mesh(new THREE.BoxGeometry(W - 0.7, 0.05, 0.08), coveMat);
  coveBack.position.set(cx, FY + H - 0.06, Z1 - 0.35); group.add(coveBack);

  // ---- 북쪽 통유리 창문 벽 (강당·패딩 산더미 전망) ----
  const sillH = 0.5, headH = 0.28;
  const sill = addWall(W, sillH, 0.16, cx, FY + sillH / 2, Z0, woodMat);
  const head = addWall(W, headH, 0.18, cx, FY + H - headH / 2, Z0, wallMat);
  const glassY0 = FY + sillH, glassY1 = FY + H - headH;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, glassY1 - glassY0), glassMat);
  glass.position.set(cx, (glassY0 + glassY1) / 2, Z0 - 0.02);
  glass.renderOrder = 3;
  group.add(glass);
  // 창틀(검은 금속) + 세로 멀리언
  const frameT = 0.07;
  for (const [x, y, w, h] of [
    [cx, glassY0, W, frameT], [cx, glassY1, W, frameT],
    [X0 + 0.1, (glassY0 + glassY1) / 2, frameT, glassY1 - glassY0],
    [X1 - 0.1, (glassY0 + glassY1) / 2, frameT, glassY1 - glassY0],
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), darkMetal);
    bar.position.set(x, y, Z0 - 0.02); group.add(bar);
  }
  // 문 옆 멀리언(도어 좌측)
  const doorLeft = VIP.doorX - VIP.doorHalf;
  for (const mx of [doorLeft - 0.04, -5.35]) {
    const mul = new THREE.Mesh(new THREE.BoxGeometry(0.06, glassY1 - glassY0, 0.09), darkMetal);
    mul.position.set(mx, (glassY0 + glassY1) / 2, Z0 - 0.02); group.add(mul);
  }

  // ---- 자동 유리 도어(권한자 접근 시 양옆으로 열림) ----
  const doorGroup = new THREE.Group();
  const panelW = VIP.doorHalf * 2 / 2;   // 문짝 2개(양쪽 슬라이드)
  const doorH = glassY1 - glassY0;
  const doorPanels = [];
  for (const s of [-1, 1]) {
    const pg = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(panelW - 0.02, doorH - 0.04, 0.035), glassMat);
    pane.renderOrder = 4;
    pg.add(pane);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(panelW, 0.05, 0.05), gold); fr.position.y = doorH / 2 - 0.025; pg.add(fr);
    const fr2 = fr.clone(); fr2.position.y = -doorH / 2 + 0.025; pg.add(fr2);
    const frV = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorH, 0.05), gold); frV.position.x = s * (panelW / 2 - 0.02); pg.add(frV);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8), gold);
    handle.position.set(s * 0.07, 0.02, 0.05); pg.add(handle);
    pg.position.set(VIP.doorX + s * (panelW / 2), (glassY0 + glassY1) / 2, Z0 - 0.02);
    pg.userData.baseX = pg.position.x;
    pg.userData.dir = s;
    doorGroup.add(pg);
    doorPanels.push(pg);
  }
  group.add(doorGroup);

  // 비권한자 차단 안내용 반투명 배리어(접근 시 붉게 빛남)
  const barrierMat = new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false });
  const barrier = new THREE.Mesh(new THREE.PlaneGeometry(VIP.doorHalf * 2 + 0.1, doorH), barrierMat);
  barrier.position.set(VIP.doorX, (glassY0 + glassY1) / 2, Z0 - 0.08);
  barrier.renderOrder = 5;
  group.add(barrier);

  // ---- VIP 명패(문 위) — 텍스처는 setSign 으로 갱신 ----
  const signCanvas = document.createElement('canvas'); signCanvas.width = 1024; signCanvas.height = 256;
  const signTex = new THREE.CanvasTexture(signCanvas); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 8;
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.5 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), signMat);
  sign.position.set(VIP.doorX - 0.2, FY + H - 0.02 + 0.02, Z0 - 0.11);
  sign.position.y = FY + H - 0.16;
  sign.rotation.y = Math.PI; // 강당(북쪽)에서 보이도록
  group.add(sign);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(3.72, 1.0, 0.06), darkMetal);
  signBack.position.set(sign.position.x, sign.position.y, Z0 - 0.05);
  group.add(signBack);
  // 자수정 크라운 엠블럼(명패 옆)
  const crownMat = gold;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.14, 5), crownMat);
  crown.position.set(VIP.doorX - 2.25, FY + H - 0.16, Z0 - 0.15);
  crown.rotation.x = Math.PI / 2;
  group.add(crown);

  function setSign(vip, players) {
    const ctx = signCanvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 1024, 256);
    g.addColorStop(0, '#17130c'); g.addColorStop(0.5, '#2a2114'); g.addColorStop(1, '#17130c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#d4af5f'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, 1008, 240);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5d98a';
    ctx.font = 'bold 66px "Pretendard","Noto Sans KR",sans-serif';
    ctx.fillText('VIP  LOUNGE', 512, 82);
    ctx.font = 'bold 40px "Pretendard","Noto Sans KR",sans-serif';
    let sub;
    if (vip && vip.leaders && vip.leaders.length) {
      const names = vip.leaders.join(', ');
      sub = `최다 패딩 발견자 전용 · ${names} (${vip.maxWins}회)`;
      // 현재 VIP가 접속 중이면 안내
      if (players && players.size) {
        const online = vip.leaders.filter((n) => [...players.values()].some((p) => p.name === n));
        if (online.length) sub = `현재 입장 가능: ${online.join(', ')} (${vip.maxWins}회)`;
      }
    } else {
      sub = '아직 주인 없음 — 최다 패딩 발견자가 들어옵니다';
    }
    ctx.fillStyle = '#e9e2cf';
    ctx.font = 'bold 34px "Pretendard","Noto Sans KR",sans-serif';
    ctx.fillText(sub, 512, 178);
    signTex.needsUpdate = true;
  }
  setSign({ leaders: [], maxWins: 0 }, null);

  // ---- 카펫 ----
  const carpetTex = carpetTexture();
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 4.1), new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 0.95 }));
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(-4.7, FY + 0.012, 16.75);
  group.add(carpet);

  // ---- 고급 침대 (프레임·매트리스·구김 이불·베개 2개) ----
  const bed = VIP.bed; // {x:-5.7, z:17.0, w:1.55, l:2.1, topY:0.92}
  const bedGroup = new THREE.Group();
  const bw = bed.w, bl = bed.l;
  // 프레임(월넛) + 다리 + 헤드보드(남쪽 끝 z+)
  const frame = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.1, 0.26, bl + 0.06), woodMat);
  frame.position.set(bed.x, FY + 0.2, bed.z); bedGroup.add(frame);
  const headBoard = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.16, 1.05, 0.1), new THREE.MeshStandardMaterial({ map: woodTexture('#3c2a1b'), roughness: 0.42, metalness: 0.05 }));
  headBoard.position.set(bed.x, FY + 0.62, bed.z + bl / 2 + 0.03); bedGroup.add(headBoard);
  const hbTrim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.2, 0.05, 0.12), gold);
  hbTrim.position.set(bed.x, FY + 1.16, bed.z + bl / 2 + 0.03); bedGroup.add(hbTrim);
  const footBoard = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.1, 0.32, 0.07), woodMat);
  footBoard.position.set(bed.x, FY + 0.3, bed.z - bl / 2 - 0.04); bedGroup.add(footBoard);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.14, 8), gold);
    leg.position.set(bed.x + sx * (bw / 2 - 0.06), FY + 0.07, bed.z + sz * (bl / 2 - 0.08));
    bedGroup.add(leg);
  }
  // 매트리스(둥근 사각: 둥근 모서리 느낌을 위해 상단 캡슐형 박스 + 시트)
  const mattressMat = new THREE.MeshStandardMaterial({ color: 0xece7dc, roughness: 0.88 });
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.26, bl - 0.04), mattressMat);
  mattress.position.set(bed.x, FY + 0.45, bed.z); bedGroup.add(mattress);
  const mattressTop = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.06, 0.08, bl - 0.1), new THREE.MeshStandardMaterial({ color: 0xf4f0e7, roughness: 0.9 }));
  mattressTop.position.set(bed.x, FY + 0.585, bed.z); bedGroup.add(mattressTop);
  // 구김이 있는 퀼팅 이불(남쪽 베개 쪽을 살짝 접어 올린 형태)
  const quiltTex = quiltTexture('#3d5590', '#5270b4');
  const quiltMat = new THREE.MeshStandardMaterial({ map: quiltTex, roughness: 0.82, metalness: 0.02 });
  const quiltH = 0.09;
  const quilt = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.06, quiltH, bl * 0.66), quiltMat);
  quilt.position.set(bed.x, FY + 0.62, bed.z - bl * 0.16); bedGroup.add(quilt);
  // 이불 주름(구겨진 물결: 정점을 흔든 Plane을 덮어씌움)
  {
    const g = new THREE.PlaneGeometry(bw + 0.1, bl * 0.68, 16, 16);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i);
      const fold = Math.sin(x * 7.3 + y * 4.1) * 0.022 + Math.sin(y * 8.7 - x * 2.2) * 0.018;
      pa.setZ(i, fold + (Math.abs(x) > bw * 0.52 ? -0.07 : 0));
    }
    g.computeVertexNormals();
    const cloth = new THREE.Mesh(g, quiltMat);
    cloth.rotation.x = -Math.PI / 2;
    cloth.position.set(bed.x, FY + 0.665, bed.z - bl * 0.16);
    bedGroup.add(cloth);
  }
  // 접어 올린 이불 상단 커프스(흰 시트가 살짝 보이게)
  const sheetFold = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.04, 0.05, 0.24), new THREE.MeshStandardMaterial({ color: 0xf1ede3, roughness: 0.9 }));
  sheetFold.position.set(bed.x, FY + 0.635, bed.z + bl * 0.155); bedGroup.add(sheetFold);
  // 베개 2개(푹신한 둥근 사각)
  for (const s of [-1, 1]) {
    const pg = new THREE.SphereGeometry(0.28, 14, 10);
    pg.scale(1.0, 0.36, 0.62);
    const pil = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.92 }));
    pil.position.set(bed.x + s * 0.37, FY + 0.68, bed.z + bl * 0.335);
    pil.rotation.y = s * 0.09;
    bedGroup.add(pil);
  }
  // 발치 패브릭 러너(골드 자수띠)
  const runner = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.08, 0.025, 0.5), new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.85 }));
  runner.position.set(bed.x, FY + 0.672, bed.z - bl * 0.36); bedGroup.add(runner);
  const runnerStripe = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.09, 0.028, 0.06), new THREE.MeshStandardMaterial({ color: 0xd4af5f, roughness: 0.6, metalness: 0.3 }));
  runnerStripe.position.set(bed.x, FY + 0.673, bed.z - bl * 0.36); bedGroup.add(runnerStripe);
  group.add(bedGroup);

  // ---- 고급 벨벳 소파 (등받이 남쪽 z+ → 창문/강당을 바라보는 방향) ----
  const sofa = VIP.sofa; // {x:-2.95, z:17.5, w:1.95, d:0.95}
  const sofaGroup = new THREE.Group();
  const velvetMat = new THREE.MeshStandardMaterial({ color: 0x1f5a4c, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.6 });
  const velvetDark = new THREE.MeshStandardMaterial({ color: 0x17453b, roughness: 0.9 });
  const sw = sofa.w, sd = sofa.d;
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.3, sd), velvetDark);
  sofaBase.position.set(sofa.x, FY + 0.3, sofa.z); sofaGroup.add(sofaBase);
  // 좌석 쿠션 3개
  const cushionW = (sw - 0.5) / 3;
  for (let i = 0; i < 3; i++) {
    const c = new THREE.BoxGeometry(cushionW - 0.03, 0.2, sd - 0.22);
    // 둥글게: 스케일된 구를 겹치듯 — 박스 + 상단 돔
    const cush = new THREE.Mesh(c, velvetMat);
    cush.position.set(sofa.x - (sw - 0.5) / 2 + cushionW / 2 + i * cushionW, FY + 0.51, sofa.z - 0.02);
    sofaGroup.add(cush);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), velvetMat);
    dome.scale.set(1.45, 0.4, 1.7);
    dome.position.set(cush.position.x, FY + 0.57, sofa.z - 0.02);
    sofaGroup.add(dome);
  }
  // 등받이(높은 쿠션 3개)
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(cushionW - 0.02, 0.62, 0.24), velvetMat);
    b.position.set(sofa.x - (sw - 0.5) / 2 + cushionW / 2 + i * cushionW, FY + 0.82, sofa.z + sd / 2 - 0.14);
    b.rotation.x = -0.12;
    sofaGroup.add(b);
  }
  // 팔걸이
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, sd + 0.02), velvetDark);
    arm.position.set(sofa.x + s * (sw / 2 - 0.1), FY + 0.58, sofa.z); sofaGroup.add(arm);
    const armTop = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, sd + 0.02, 10, 1, false, 0, Math.PI), velvetMat);
    armTop.rotation.z = Math.PI / 2; armTop.rotation.y = Math.PI / 2;
    armTop.position.set(sofa.x + s * (sw / 2 - 0.1), FY + 0.86, sofa.z); sofaGroup.add(armTop);
  }
  // 장식 쿠션 2개
  for (const [sx, col] of [[-0.62, 0xd4af5f], [0.6, 0x8a2432]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.14), new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 }));
    p.position.set(sofa.x + sx, FY + 0.82, sofa.z + 0.22); p.rotation.x = -0.32; p.rotation.z = sx * 0.25;
    sofaGroup.add(p);
  }
  // 소파 다리(골드)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.15, 8), gold);
    leg.position.set(sofa.x + sx * (sw / 2 - 0.12), FY + 0.075, sofa.z + sz * (sd / 2 - 0.1));
    sofaGroup.add(leg);
  }
  group.add(sofaGroup);

  // ---- 협탁 + 스탠드 조명 ----
  const tableG = new THREE.Group();
  const tTop = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.045, 18), new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.28, metalness: 0.1 }));
  tTop.position.set(-3.95, FY + 0.5, 18.25); tableG.add(tTop);
  const tPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.48, 8), gold);
  tPole.position.set(-3.95, FY + 0.25, 18.25); tableG.add(tPole);
  const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 14), gold);
  tBase.position.set(-3.95, FY + 0.015, 18.25); tableG.add(tBase);
  // 책 한 권 소품
  const book = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.28), new THREE.MeshStandardMaterial({ color: 0x8a2432, roughness: 0.7 }));
  book.position.set(-3.95, FY + 0.54, 18.25); book.rotation.y = 0.3; tableG.add(book);
  group.add(tableG);

  // 스탠드 조명(남서쪽 코너)
  const lampG = new THREE.Group();
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 14), gold);
  lampBase.position.set(-6.85, FY + 0.03, 19.1); lampG.add(lampBase);
  const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.65, 8), gold);
  lampPole.position.set(-6.85, FY + 0.85, 19.1); lampG.add(lampPole);
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0xffe9c4, emissive: 0xffd28a, emissiveIntensity: 2.2, roughness: 0.7, side: THREE.DoubleSide });
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.36, 16, 1, true), shadeMat);
  shade.position.set(-6.85, FY + 1.78, 19.1); lampG.add(shade);
  group.add(lampG);
  // VIP 룸 따뜻한 포인트 라이트 1개(성능 고려)
  const vipLight = new THREE.PointLight(0xfff0dc, 105, 13, 1.5);
  vipLight.position.set(-4.6, FY + 2.75, 16.5);
  group.add(vipLight);

  // 벽걸이 골드 프레임 아트(서쪽 벽)
  const artTex = canvasTex(256, 320, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 320);
    g.addColorStop(0, '#1a2740'); g.addColorStop(1, '#0f1726');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = '#d4af5f';
    ctx.beginPath(); ctx.arc(128, 120, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a2740'; ctx.beginPath(); ctx.arc(140, 110, 38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e9e2cf'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PADDING', 128, 232); ctx.fillText('CLUB', 128, 266);
  });
  const art = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.9), new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.6 }));
  art.position.set(X0 + 0.09, FY + 1.95, 15.7); art.rotation.y = Math.PI / 2; group.add(art);
  const artFrame = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.0, 0.82), gold);
  artFrame.position.set(X0 + 0.075, FY + 1.95, 15.7); group.add(artFrame);

  // ---- 헬퍼: 도어 애니메이션 & 상태 ----
  let doorOpen = 0;
  function updateDoor(dt, openTarget, deniedPulse) {
    const k = 1 - Math.exp(-dt * 6);
    doorOpen += (openTarget - doorOpen) * k;
    for (const pg of doorPanels) {
      pg.position.x = pg.userData.baseX + pg.userData.dir * doorOpen * (panelW - 0.06);
    }
    if (deniedPulse != null) {
      barrierMat.opacity = deniedPulse * 0.34 + Math.sin(performance.now() * 0.006) * 0.04 * deniedPulse;
    }
  }

  return { group, glassMat, doorPanels, doorGroup, barrier, barrierMat, sign, setSign, bedGroup, sofaGroup, lampG, vipLight, updateDoor };
}
