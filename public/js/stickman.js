// stickman.js — 다른 플레이어용 입체 3D 졸라맨 (구형 머리 + 원통형 목/몸통/팔/다리 관절 + 걷기 애니메이션 + 닉네임 빌보드)
import * as THREE from '../vendor/three.module.min.js';

function lighten(hex, k) {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(0xffffff), k);
  return c;
}
function darken(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(1 - k);
  return c;
}

function makeNameSprite(name, colorHex) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.font = 'bold 52px "Pretendard","Noto Sans KR",sans-serif';
  const tw = Math.min(480, ctx.measureText(name).width + 56);
  const x = (512 - tw) / 2;
  ctx.fillStyle = 'rgba(10,12,18,0.82)';
  ctx.beginPath();
  ctx.roundRect(x, 22, tw, 84, 18);
  ctx.fill();
  ctx.strokeStyle = colorHex; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.roundRect(x, 22, tw, 84, 18); ctx.stroke();
  // 작은 삼각형 꼬리
  ctx.fillStyle = 'rgba(10,12,18,0.82)';
  ctx.beginPath(); ctx.moveTo(240, 106); ctx.lineTo(256, 124); ctx.lineTo(272, 106); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.25, 0.3125, 1);
  sprite.renderOrder = 50;
  return sprite;
}

export function createStickman(colorHex, name) {
  const g = new THREE.Group();
  const matBody = new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), roughness: 0.62, metalness: 0.08 });
  const matHead = new THREE.MeshStandardMaterial({ color: lighten(colorHex, 0.42), roughness: 0.5 });
  const matJoint = new THREE.MeshStandardMaterial({ color: darken(colorHex, 0.35), roughness: 0.5 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.7 });

  // 몸통(원통) + 골반 + 목 + 머리(구)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.115, 0.56, 14), matBody);
  torso.position.y = 1.12;
  // 둥근 어깨(캡슐 느낌 구)
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 10), matBody);
  shoulders.position.y = 1.39; shoulders.scale.set(1.05, 0.55, 0.8);
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), matBody);
  pelvis.position.y = 0.85; pelvis.scale.set(1.05, 0.75, 0.85);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.12, 10), matJoint);
  neck.position.y = 1.52;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 20, 16), matHead);
  head.position.y = 1.71;
  g.add(torso, shoulders, pelvis, neck, head);

  // 눈(간단한 점) — 앞쪽(+Z)을 향함
  const eyeGeo = new THREE.SphereGeometry(0.026, 8, 6);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.3 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(0.06, 1.74, 0.15);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(-0.06, 1.74, 0.15);
  g.add(eyeL, eyeR);

  // 팔: 어깨 피벗(그룹) → 위팔 원통 → 팔꿈치 구 → 아래팔 그룹 → 아래팔 원통 → 손 구
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.19, 1.36, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.3, 10), matBody);
    upper.position.y = -0.15;
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), matJoint);
    elbow.position.y = -0.3;
    const fore = new THREE.Group();
    fore.position.y = -0.3;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.28, 10), matBody);
    lower.position.y = -0.14;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), matHead);
    hand.position.y = -0.3;
    fore.add(lower, hand);
    pivot.add(upper, elbow, fore);
    return { pivot, fore };
  }
  const armL = makeArm(1), armR = makeArm(-1);
  g.add(armL.pivot, armR.pivot);

  // 다리: 엉덩이 피벗(그룹) → 허벅지 → 무릎 구 → 정강이 그룹 → 정강이 → 발
  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.085, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.052, 0.34, 10), matBody);
    thigh.position.y = -0.17;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), matJoint);
    knee.position.y = -0.34;
    const shin = new THREE.Group();
    shin.position.y = -0.34;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.36, 10), matBody);
    lower.position.y = -0.18;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.22), matDark);
    foot.position.set(0, -0.375, 0.065);
    shin.add(lower, foot);
    pivot.add(thigh, knee, shin);
    return { pivot, shin };
  }
  const legL = makeLeg(1), legR = makeLeg(-1);
  g.add(legL.pivot, legR.pivot);

  // 발밑 그림자
  const sc = document.createElement('canvas'); sc.width = 64; sc.height = 64;
  const sctx = sc.getContext('2d');
  const gr = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = gr; sctx.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 1.0; // group y=0 기준 → 발밑(0.02)
  shadow.position.y = 0.02;
  g.add(shadow);

  // 닉네임 빌보드
  const nameSprite = makeNameSprite(name, colorHex);
  nameSprite.position.y = 2.08;
  g.add(nameSprite);

  const st = { phase: Math.random() * Math.PI * 2, speed: 0, bob: 0 };
  g.userData.stick = { head, torso, armL, armR, legL, legR, nameSprite };

  g.userData.updateStick = (dt, movingSpeed) => {
    const target = Math.min(1, movingSpeed / 3.2);
    st.speed += (target - st.speed) * Math.min(1, dt * 10);
    if (st.speed > 0.02) st.phase += dt * (4.5 + st.speed * 4.2);
    const sw = Math.sin(st.phase) * st.speed * 0.85;
    const sw2 = Math.cos(st.phase) * st.speed * 0.85;
    armL.pivot.rotation.x = sw;
    armR.pivot.rotation.x = -sw;
    armL.pivot.rotation.z = 0.12 + st.speed * 0.08;
    armR.pivot.rotation.z = -0.12 - st.speed * 0.08;
    armL.fore.rotation.x = -0.25 - Math.max(0, -sw) * 0.5;
    armR.fore.rotation.x = -0.25 - Math.max(0, sw) * 0.5;
    legL.pivot.rotation.x = -sw * 0.95;
    legR.pivot.rotation.x = sw * 0.95;
    legL.shin.rotation.x = Math.max(0, sw2) * 0.9;
    legR.shin.rotation.x = Math.max(0, -sw2) * 0.9;
    // 걷기 바운스 + 대기 시 미세한 숨쉬기
    st.bob += dt * (2 + st.speed * 10);
    const bounce = Math.abs(Math.sin(st.phase)) * 0.045 * st.speed + Math.sin(st.bob * 0.8) * 0.008;
    g.position.y = g.userData.baseY ? g.userData.baseY + bounce : bounce;
    torso.rotation.x = st.speed * 0.06;
    head.rotation.x = Math.sin(st.bob * 0.5) * 0.03;
    // 닉네임은 항상 정면(빌보드) + 살짝 위아래
    nameSprite.position.y = 2.08 + Math.sin(st.bob * 0.8) * 0.012;
  };

  g.userData.setName = (name, colorHex) => {
    const old = nameSprite;
    const ns = makeNameSprite(name, colorHex);
    ns.position.copy(old.position);
    g.remove(old);
    old.material.map.dispose(); old.material.dispose();
    g.add(ns);
    g.userData.stick.nameSprite = ns;
  };

  return g;
}
