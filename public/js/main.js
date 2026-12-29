// main.js v2.0.0 — 《동현의 패딩 찾기》 클라이언트
// Three.js 1인칭 렌더러 + 실제 물리 패딩 산더미 + 점프/등반 + 조준 하이라이트 + "펑" 이펙트 + VIP 라운지(침대/소파) + WebSocket 동기화
import * as THREE from '../vendor/three.module.min.js';
import {
  VERSION, HALL, JAIL, VIP, VIP_STAND, PILE, PAD, PLAYER, PLAYER_COLORS,
  generateRound, LENGTHS, clamp, insideJail, insideVip, resolveMove, moveBlockedAt,
  surfaceBelow, highestTopAt, groundBaseAt, canReachPad, isPadCovered, applySwap, PileSim,
} from './gameShared.js';
import { buildPaddingMesh, createPaddingMaterial, createFabricMaterial, createHighlightMaterial, renderReferencePhoto } from './paddingModel.js';
import { buildArena, buildEnvironment } from './arena.js';
import { buildVipRoom } from './vipRoom.js';
import { createStickman } from './stickman.js';
import { PuffSystem } from './effects.js';
import { icon, mountIcons } from './icons.js';

const $ = (id) => document.getElementById(id);
const urlParams = new URLSearchParams(location.search);
const IS_TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
if (IS_TOUCH) document.body.classList.add('touch');
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

mountIcons();

// ---------------- 상태 ----------------
const S = {
  ws: null, selfId: null, name: '', colorIdx: 0,
  round: null,
  pads: [], padById: new Map(), meshList: [],
  players: new Map(),
  self: { x: 0, y: 0, z: 8, vy: 0, yaw: 0, pitch: 0, grounded: true, jailed: false, heldId: null, pose: null, moving: false },
  look: { yaw: 0, pitch: 0 },   // 침대/소파에 누워있을 때 시선
  vip: { leaders: [], maxWins: 0, counts: {} },
  hoverId: null,
  ctx: null,                    // 현재 상호작용 컨텍스트(눕기/앉기/일어나기)
  inspect: { open: false, padId: null, yaw: 0, pitch: 0, dragging: false, buttonsLocked: false },
  refUrl: null, refSeed: null, refPending: false,
  pointerLocked: false,
  mouseNDC: { x: 0, y: 0, inside: false },
  keys: {},
  joy: { active: false, id: null, x: 0, y: 0 },
  worldReady: false, joined: false,
  resultShownAt: 0,
  bobPhase: 0,
  frameCount: 0,
  fxActive: 0,
  lastVipToast: 0,
};

// ---------------- Three.js 기본 ----------------
const FAST = urlParams.get('fast') === '1'; // 저사양/헤드리스 테스트 모드
const LOD = urlParams.get('lod') || (FAST ? 'low' : 'high');
const PR = Number(urlParams.get('pr')) || (FAST ? 0.32 : Math.min(window.devicePixelRatio || 1, 2));
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !FAST, powerPreference: 'high-performance' });
renderer.setPixelRatio(PR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e14);
scene.fog = new THREE.Fog(0x0b0e14, 42, 72);
scene.environment = buildEnvironment(renderer);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

const arena = buildArena(scene, renderer);
const vipRoom = buildVipRoom(scene);
// fast(헤드리스 테스트) 모드에서는 가벼운 Lambert 재질로 렌더 부담을 크게 줄인다 (소프트웨어 렌더러 안정화)
const padMaterial = FAST ? new THREE.MeshLambertMaterial({ vertexColors: true }) : createPaddingMaterial();
const padHoverMat = FAST ? new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(0xffa31a), emissiveIntensity: 0.42 }) : createHighlightMaterial();
const padGroup = new THREE.Group();
padGroup.name = 'paddings';
scene.add(padGroup);
const puff = new PuffSystem(scene);

// 조준 강조 링(패딩 둘레에 금색 링 + 바깥 펄스 링)
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd35a, transparent: true, opacity: 0.95, depthTest: false });
const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.032, 8, 40), ringMat);
ringMesh.rotation.x = Math.PI / 2;
ringMesh.visible = false;
ringMesh.renderOrder = 20;
scene.add(ringMesh);
const ringMat2 = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.75, depthTest: false, blending: THREE.AdditiveBlending });
const ringMesh2 = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.016, 6, 40), ringMat2);
ringMesh2.rotation.x = Math.PI / 2;
ringMesh2.visible = false;
ringMesh2.renderOrder = 21;
scene.add(ringMesh2);
// 조준된 패딩 위 "다이아몬드" 표식(위에서도 잘 보이게)
const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffe07a, transparent: true, opacity: 0.9, depthTest: false });
const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), beaconMat);
beacon.visible = false;
beacon.renderOrder = 22;
scene.add(beacon);

// ---------------- 검사(비교) 렌더러 ----------------
let inspectRenderer = null, inspectScene = null, inspectCamera = null, inspectMesh = null;
const inspectMat = createFabricMaterial();
function initInspectRenderer() {
  if (inspectRenderer) return;
  inspectRenderer = new THREE.WebGLRenderer({ canvas: $('inspect-canvas'), antialias: !FAST, alpha: true });
  inspectRenderer.setPixelRatio(FAST ? 0.7 : Math.min(window.devicePixelRatio || 1, 2));
  inspectRenderer.outputColorSpace = THREE.SRGBColorSpace;
  inspectRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  inspectRenderer.toneMappingExposure = 1.1;
  inspectScene = new THREE.Scene();
  inspectScene.add(new THREE.HemisphereLight(0xffffff, 0x5a6070, 1.5));
  const k = new THREE.DirectionalLight(0xfff3e0, 2.8); k.position.set(2.5, 3.2, 4); inspectScene.add(k);
  const r = new THREE.DirectionalLight(0x9fc4ff, 2.0); r.position.set(-3.2, 2.2, -3); inspectScene.add(r);
  const f = new THREE.DirectionalLight(0xffffff, 1.1); f.position.set(-2, 1, 3); inspectScene.add(f);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 40), new THREE.MeshStandardMaterial({ color: 0x293140, roughness: 0.85 }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = -1.0; inspectScene.add(disc);
  inspectCamera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
}
function resizeInspect() {
  if (!inspectRenderer) return;
  const c = $('inspect-canvas');
  const w = c.clientWidth || 400, h = c.clientHeight || 300;
  inspectRenderer.setSize(w, h, false);
  inspectCamera.aspect = w / h;
  inspectCamera.updateProjectionMatrix();
}

// ---------------- 로딩 UI ----------------
function setLoading(text, frac) {
  $('loading').classList.remove('hidden');
  $('loading-text').textContent = text;
  $('loading-fill').style.width = Math.round(clamp(frac, 0, 1) * 100) + '%';
}
function hideLoading() { $('loading').classList.add('hidden'); }

// ---------------- 라운드 월드(패딩 800개) ----------------
function computeExposed(pads, fast = false) {
  // 바로 위에 다른 패딩이 얹혀 중심을 덮고 있으면 숨김 (서버 집기 판정과 동일 기준)
  // fast(테스트) 모드에서는 더 엄격히 걸러 메쉬 수를 줄여 렌더 부담을 낮춘다.
  const tolY = fast ? 0.18 : 0.24;
  const rad = fast ? 0.34 : 0.19;
  const r2v = rad * rad;
  const n = pads.length;
  const exposed = new Array(n).fill(true);
  for (let i = 0; i < n; i++) {
    const p = pads[i];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const q = pads[j];
      if (q.y <= p.y + tolY) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (dx * dx + dz * dz < r2v) { exposed[i] = false; break; }
    }
  }
  return exposed;
}

function disposePadMesh(pad) {
  if (!pad.mesh) return;
  if (S.hoverId === pad.id) setHover(null);
  padGroup.remove(pad.mesh);
  pad.mesh.geometry.dispose();
  const k = S.meshList.indexOf(pad.mesh);
  if (k >= 0) S.meshList.splice(k, 1);
  pad.mesh = null;
}

function setPadTransform(pad) {
  if (!pad.mesh) return;
  pad.mesh.position.set(pad.x, pad.y, pad.z);
  pad.mesh.rotation.set(pad.lie, pad.yaw, pad.roll, 'YXZ');
}

function buildPadMesh(pad) {
  if (pad.mesh) return;
  const mesh = buildPaddingMesh(pad.traits, padMaterial, { lod: LOD });
  mesh.userData.padId = pad.id;
  mesh.rotation.order = 'YXZ';
  padGroup.add(mesh);
  pad.mesh = mesh;
  S.meshList.push(mesh);
  setPadTransform(pad);
  const s = pad.squash || 0;
  mesh.scale.set(1 + 0.08 * s, 1 + 0.05 * s, 1 - 0.26 * s);
  if (pad.state !== 'pile') mesh.visible = false;
}

function refreshExposureAround(x, z, radius = 1.0) {
  // 패딩이 제거/이동하면 주변의 가려져 있던 패딩이 드러날 수 있음 → 메쉬 생성
  const r2v = radius * radius;
  for (const p of S.pads) {
    if (p.mesh || p.state !== 'pile') continue;
    const dx = p.x - x, dz = p.z - z;
    if (dx * dx + dz * dz > r2v) continue;
    if (!isPadCovered(S.pads, p)) buildPadMesh(p);
  }
}

function applyPadStates(padStates) {
  if (!padStates) return;
  for (const id of padStates.removed || []) {
    const p = S.padById.get(id);
    if (p) { p.state = 'removed'; disposePadMesh(p); }
  }
  for (const h of padStates.held || []) {
    const p = S.padById.get(h.id);
    if (p) { p.state = 'held'; p.heldBy = h.by; if (p.mesh) p.mesh.visible = false; }
  }
}

async function buildRoundWorld(round, padStates = null, showLoading = true) {
  S.worldReady = false;
  if (showLoading) setLoading('패딩 산더미 준비 중…', 0.02);
  await nextFrame();
  for (const p of S.pads) disposePadMesh(p);
  S.pads = []; S.padById.clear(); S.meshList = [];
  S.hoverId = null; ringMesh.visible = false; ringMesh2.visible = false; beacon.visible = false;

  // 특징: 시드로 생성 + 서버가 알려준 swapId 반영 (서버와 100% 동일)
  const r = generateRound(round.seed);
  const realIdx = r.paddings.findIndex((p) => p.real);
  applySwap(r.paddings, round.swapId, realIdx);
  const positions = round.positions || [];
  S.pads = r.paddings.map((d, i) => {
    const q = positions[i] || [0, 0.17, 0, 0, -Math.PI / 2, 0];
    return {
      id: d.id, code: d.code, traits: d.traits, real: d.real,
      state: 'pile', heldBy: null,
      x: q[0], y: q[1], z: q[2], yaw: q[3], lie: q[4], roll: q[5],
      mesh: null, squash: 0,
    };
  });
  S.padById = new Map(S.pads.map((p) => [p.id, p]));
  const exposed = computeExposed(S.pads, FAST && LOD === 'low');
  applyPadStates(padStates);
  updateStats();

  const toBuild = S.pads.filter((p, i) => exposed[i] && p.state === 'pile');
  for (let i = 0; i < toBuild.length; i++) {
    buildPadMesh(toBuild[i]);
    if (i % 36 === 35 || i === toBuild.length - 1) {
      if (showLoading) setLoading(`패딩 산더미 준비 중… ${i + 1}/${toBuild.length}`, 0.05 + 0.9 * (i + 1) / Math.max(1, toBuild.length));
      await nextFrame();
    }
  }
  S.worldReady = true;
  if (showLoading) hideLoading();
  updateStats();
  scheduleRefPhoto(round);
}

// ---------------- 참고 사진 ----------------
function scheduleRefPhoto(round) {
  if (!round || S.refSeed === round.seed && S.refUrl) return;
  if (S.refPending && S.refSeed === round.seed) return;
  S.refPending = true;
  S.refSeed = round.seed;
  S.refUrl = null;
  $('ref-loading').classList.remove('hidden');
  $('ref-photo').removeAttribute('src');
  setTimeout(() => {
    try {
      const url = renderReferencePhoto(round.targetTraits);
      if (S.refSeed === round.seed) {
        S.refUrl = url;
        if (url) {
          const img = $('ref-photo');
          img.onload = () => $('ref-loading').classList.add('hidden');
          img.src = url;
          if (img.complete) $('ref-loading').classList.add('hidden');
        } else {
          $('ref-loading').textContent = '참고 사진을 만들 수 없습니다.';
        }
      }
    } catch (e) { console.warn('ref photo failed', e); }
    S.refPending = false;
  }, 40);
}

// ---------------- VIP 권한 헬퍼 ----------------
function isVipName(name) { return S.vip.leaders.includes(name); }
function isVipMe() { return !S.self.jailed && isVipName(S.name); }
function vipText() {
  if (!S.vip.leaders.length) return '아직 없음';
  return `${S.vip.leaders.join(', ')} · ${S.vip.maxWins}회`;
}
function refreshVipVisuals() {
  vipRoom.setSign(S.vip, S.players);
  const el = $('stat-vip');
  if (el) el.textContent = S.vip.leaders.length ? `${S.vip.leaders.join(', ')} (${S.vip.maxWins})` : '없음';
}

// ---------------- WebSocket ----------------
function send(obj) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(obj));
}

function connect(name) {
  if (S.ws && (S.ws.readyState === 0 || S.ws.readyState === 1)) { try { S.ws.close(); } catch (_) {} }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  S.ws = ws;
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', name })); };
  ws.onmessage = (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
    handleMessage(msg);
  };
  ws.onclose = () => {
    if (S.joined) {
      showToast('연결이 끊어졌습니다. 다시 연결 중…');
      setTimeout(() => { if (S.ws === ws) connect(S.name); }, 1800);
    }
  };
  ws.onerror = () => {};
}

function applySelfSnapshot(p) {
  S.self.x = p.x; S.self.y = p.y ?? 0; S.self.z = p.z; S.self.yaw = p.yaw; S.self.pitch = 0;
  S.self.vy = 0; S.self.grounded = true;
  S.self.jailed = !!p.jailed; S.self.heldId = null; S.self.pose = p.pose || null;
  S.look.yaw = 0; S.look.pitch = 0;
}

async function handleMessage(msg) {
  switch (msg.t) {
    case 'welcome': {
      S.selfId = msg.selfId;
      S.name = msg.player.name;
      S.colorIdx = msg.player.colorIdx;
      S.joined = true;
      S.round = msg.round;
      if (msg.vip) S.vip = msg.vip;
      S.players.clear();
      for (const p of msg.players) {
        if (p.id === S.selfId) applySelfSnapshot(p);
        else addRemotePlayer(p);
      }
      $('screen-join').classList.add('hidden');
      $('hud').classList.remove('hidden');
      updateRoundUI();
      refreshVipVisuals();
      S.events = msg.events || [];
      renderLogAll();
      await buildRoundWorld(msg.round, msg.padStates, true);
      updateStats();
      break;
    }
    case 'round': {
      S.round = msg.round;
      if (msg.vip) S.vip = msg.vip;
      closeInspect(true);
      hideResult();
      $('jail-notice').classList.add('hidden');
      $('pose-hint').classList.add('hidden');
      S.self.heldId = null;
      S.self.jailed = false;
      S.jailTeleport = false;
      S.self.pose = null;
      S.look.yaw = 0; S.look.pitch = 0;
      S.self.vy = 0; S.self.grounded = true;
      for (const p of msg.players) {
        if (p.id === S.selfId) { S.self.x = p.x; S.self.y = p.y ?? 0; S.self.z = p.z; S.self.yaw = p.yaw; S.self.pitch = 0; }
        else {
          const rp = S.players.get(p.id);
          if (rp) { rp.tx = p.x; rp.ty = p.y ?? 0; rp.tz = p.z; rp.tyaw = p.yaw; rp.flags = 0; rp.jailed = false; rp.pose = null; rp.tpose = 0; }
          else addRemotePlayer(p);
        }
      }
      updateRoundUI();
      refreshVipVisuals();
      if (msg.event) addEventToLog(msg.event);
      showBanner(`라운드 #${S.round.no} 시작! 강당에 패딩 800개가 실제 물리로 새로 쌓였습니다.`, 'round');
      await buildRoundWorld(msg.round, null, true);
      break;
    }
    case 'vip': {
      const wasVip = isVipMe();
      S.vip = { leaders: msg.leaders || [], maxWins: msg.maxWins || 0, counts: msg.counts || {} };
      refreshVipVisuals();
      const nowVip = isVipMe();
      if (nowVip && !wasVip && S.joined) {
        showBanner(`VIP 라운지 이용 자격을 얻었습니다! (${S.vip.maxWins}회 승리) 감옥 옆 VIP 룸으로 오세요.`, 'win', 4200);
      }
      updateStats();
      break;
    }
    case 'pjoin': {
      if (msg.id !== S.selfId) addRemotePlayer({ id: msg.id, name: msg.name, colorIdx: msg.colorIdx, x: 0, y: 0, z: PILE.radius + 2.6, yaw: 0 });
      refreshVipVisuals();
      break;
    }
    case 'pleave': {
      const rp = S.players.get(msg.id);
      if (rp) { scene.remove(rp.mesh); S.players.delete(msg.id); }
      refreshVipVisuals();
      updateStats();
      break;
    }
    case 'ps': {
      for (const [id, x, y, z, yaw, flags, pose] of msg.p) {
        if (id === S.selfId) {
          S.self.jailed = !!(flags & 2);
          const posed = S.self.pose != null;
          if (S.self.jailed) {
            // 감옥에 갇히면 서버 좌표(감옥 안)로 스냅 (텔레포트 직후 1회는 반드시 스냅)
            if (S.jailTeleport || Math.hypot(x - S.self.x, z - S.self.z) > 0.8 || Math.abs(y - S.self.y) > 0.5) {
              S.self.x = x; S.self.y = y; S.self.z = z; S.self.yaw = yaw; S.self.vy = 0; S.self.grounded = true;
              S.jailTeleport = false;
              S.self.pitch = 0;
            }
          } else if (!posed) {
            // 서버와 큰 차이가 나면 보정 (일상 이동은 클라이언트 예측 우선)
            const d = Math.hypot(x - S.self.x, z - S.self.z);
            if (d > 1.6) { S.self.x = x; S.self.z = z; }
            if (Math.abs(y - S.self.y) > 0.9) { S.self.y = y; S.self.vy = 0; S.self.grounded = !!(flags & 16); }
          }
          continue;
        }
        const rp = S.players.get(id);
        if (!rp) continue;
        rp.tx = x; rp.ty = y; rp.tz = z; rp.tyaw = yaw; rp.flags = flags; rp.tpose = pose || 0;
      }
      break;
    }
    case 'pd': {
      for (const [id, x, y, z, yaw, lie, roll] of msg.p) {
        const pad = S.padById.get(id);
        if (!pad || pad.state !== 'pile') continue;
        const movedFar = Math.hypot(x - pad.x, z - pad.z) > 0.05 || Math.abs(y - pad.y) > 0.05;
        pad.x = x; pad.y = y; pad.z = z; pad.yaw = yaw; pad.lie = lie; pad.roll = roll;
        if (!pad.mesh) {
          // 드러난 패딩이면 메쉬 생성
          if (!isPadCovered(S.pads, pad)) buildPadMesh(pad);
          else continue;
        }
        setPadTransform(pad);
        if (movedFar && Math.abs(y - pad.prevY) > 0.15) refreshExposureAround(x, z, 0.9);
        pad.prevY = y;
      }
      break;
    }
    case 'pad': {
      const pad = S.padById.get(msg.id);
      if (!pad) break;
      if (msg.state === 'held') {
        pad.state = 'held'; pad.heldBy = msg.by;
        if (pad.mesh) pad.mesh.visible = false;
        if (pad.id === S.hoverId) setHover(null);
        if (msg.by === S.selfId) { S.self.heldId = pad.id; openInspect(pad.id); }
        refreshExposureAround(pad.x, pad.z, 1.0);
      } else if (msg.state === 'removed') {
        // "펑!" 폭발 이펙트 (마지막 3D 위치에서)
        const pos = msg.pos || { x: pad.x, y: pad.y, z: pad.z };
        const col = pad.traits && pad.traits.color ? null : null;
        puff.spawn({ x: pos.x, y: Math.max(0.3, pos.y) + 0.1, z: pos.z }, colorForTraits(pad.traits));
        const dist = Math.hypot(pos.x - S.self.x, pos.z - S.self.z);
        if (dist < 26) puff.playPuff();
        refreshExposureAround(pos.x, pos.z, 1.1);
        pad.state = 'removed'; pad.heldBy = null;
        if (pad.id === S.hoverId) setHover(null);
        if (S.self.heldId === pad.id) S.self.heldId = null;
        disposePadMesh(pad);
      } else if (msg.state === 'pile') {
        pad.state = 'pile'; pad.heldBy = null;
        if (msg.pos) { pad.x = msg.pos.x; pad.y = msg.pos.y; pad.z = msg.pos.z; pad.yaw = msg.pos.yaw; pad.lie = msg.pos.lie; pad.roll = msg.pos.roll; }
        if (!pad.mesh) buildPadMesh(pad);
        if (pad.mesh) pad.mesh.visible = true;
        setPadTransform(pad);
      }
      updateStats();
      break;
    }
    case 'holding': {
      if (!S.inspect.open || S.inspect.padId !== msg.id) openInspect(msg.id);
      break;
    }
    case 'released': {
      // ★ 핵심 버그 수정: 버리기/선택 후 클라이언트의 heldId 를 반드시 해제 (다음 패딩 집기 가능)
      S.self.heldId = null;
      lockInspectButtons(false);
      closeInspect(true);
      break;
    }
    case 'poseSet': {
      S.self.pose = msg.pose || null;
      S.look.yaw = 0; S.look.pitch = 0;
      if (S.self.pose) {
        closeInspect(true);
        $('pose-hint').classList.remove('hidden');
        if (S.self.pose === 'bed') $('pose-hint').textContent = '🛏 침대에 누워 강당을 감상 중 — 일어나기: E / [일어나기]';
        else $('pose-hint').textContent = '🛋 소파에 앉아 강당을 감상 중 — 일어나기: E / [일어나기]';
      } else {
        $('pose-hint').classList.add('hidden');
      }
      break;
    }
    case 'youJailed': {
      S.self.jailed = true;
      S.jailTeleport = true; // 서버 좌표(감옥 안)가 도착할 때까지 이동 입력을 잠시 막아 튕김 방지
      S.self.heldId = null;
      S.self.pose = null;
      $('pose-hint').classList.add('hidden');
      closeInspect(true);
      $('jail-notice').classList.remove('hidden');
      updateStats();
      showBanner(msg.message, 'jail', 4200);
      break;
    }
    case 'jailed': {
      updateStats();
      break;
    }
    case 'result': {
      S.round.phase = msg.result.type === 'win' ? 'won' : 'failed';
      S.round.result = msg.result;
      S.round.endsAt = msg.result.endsAt;
      S.self.heldId = null; S.self.pose = null;
      $('pose-hint').classList.add('hidden');
      closeInspect(true);
      showResult(msg.result);
      updateRoundUI();
      if (msg.event) addEventToLog(msg.event);
      if (msg.result.type === 'win') showBanner(msg.result.message, 'win', 4500);
      else showBanner(msg.result.message, 'fail', 4500);
      break;
    }
    case 'event': {
      addEventToLog(msg.event);
      const ev = msg.event;
      if (ev.kind === 'jail') showBanner(ev.text, 'jail', 3600);
      else if (ev.kind === 'win') showBanner(ev.text, 'win', 3600);
      else if (ev.kind === 'fail') showBanner(ev.text, 'fail', 3600);
      else if (ev.kind === 'vip') showBanner(ev.text, 'win', 3800);
      break;
    }
    case 'notice': {
      showToast(msg.text);
      if (S.inspect.open && S.inspect.buttonsLocked) lockInspectButtons(false);
      break;
    }
    case 'pong': break;
  }
}

function colorForTraits(traits) {
  if (!traits) return '#2a2f3a';
  const map = {
    black: '#22242a', navy: '#1b2740', charcoal: '#3b3f45', khaki: '#7b7257', burgundy: '#6a1f2b',
    white: '#e8e4da', beige: '#d3c5a9', olive: '#4c5836', gray: '#8b9097', brown: '#5c3f2c', sky: '#7ea8cc', red: '#a52b25',
  };
  return map[traits.color] || '#2a2f3a';
}

function addRemotePlayer(p) {
  const color = (PLAYER_COLORS[p.colorIdx % PLAYER_COLORS.length] || PLAYER_COLORS[0]).hex;
  const mesh = createStickman(color, p.name);
  const y0 = p.y ?? 0;
  mesh.position.set(p.x, y0, p.z);
  mesh.userData.baseY = y0;
  mesh.rotation.y = (p.yaw || 0) + Math.PI;
  scene.add(mesh);
  const rp = {
    id: p.id, name: p.name, colorIdx: p.colorIdx, color,
    x: p.x, y: y0, z: p.z, yaw: p.yaw || 0, tx: p.x, ty: y0, tz: p.z, tyaw: p.yaw || 0,
    flags: 0, jailed: !!p.jailed, held: !!p.held, pose: null, tpose: p.pose === 'bed' ? 1 : p.pose === 'sofa' ? 2 : 0,
    mesh, speed: 0,
  };
  S.players.set(p.id, rp);
  updateStats();
}

// ---------------- 로그/배너/토스트 ----------------
function logItemEl(ev) {
  const d = document.createElement('div');
  d.className = `log-item kind-${ev.kind}`;
  if (ev.kind === 'chat') {
    const c = (PLAYER_COLORS[ev.colorIdx % PLAYER_COLORS.length] || PLAYER_COLORS[0]).hex;
    d.innerHTML = '<span class="log-dot"></span><div><span class="chat-name"></span><span class="chat-text"></span></div>';
    const nm = d.querySelector('.chat-name'); nm.textContent = (ev.name || '?') + ':'; nm.style.color = c;
    d.querySelector('.chat-text').textContent = ev.text;
  } else {
    d.innerHTML = '<span class="log-dot"></span><span class="log-text"></span>';
    d.querySelector('.log-text').textContent = ev.text;
  }
  return d;
}
const logEl = $('log-list');
function addEventToLog(ev) {
  if (!ev) return;
  const stick = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 60;
  const atBottom = stick || logEl.children.length < 2;
  logEl.appendChild(logItemEl(ev));
  while (logEl.children.length > 80) logEl.removeChild(logEl.firstChild);
  if (atBottom) logEl.scrollTop = logEl.scrollHeight;
}
function renderLogAll() {
  logEl.innerHTML = '';
  for (const ev of (S.events || []).slice(-30)) logEl.appendChild(logItemEl(ev));
  logEl.scrollTop = logEl.scrollHeight;
  S.events = [];
}

let bannerTimer = 0;
function showBanner(text, kind = '', ms = 3200) {
  const b = $('banner');
  const ic = kind === 'jail' || kind === 'fail' ? 'alert' : kind === 'win' ? 'crown' : kind === 'round' ? 'padding' : 'chat';
  b.innerHTML = `${icon(ic, 18)}<span></span>`;
  b.querySelector('span').textContent = text;
  b.className = 'kind-' + kind;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add('hidden'), ms);
}
let toastTimer = 0, lastToastText = '', lastToastAt = 0;
function showToast(text) {
  const now = performance.now();
  if (text === lastToastText && now - lastToastAt < 1200) return;
  lastToastText = text; lastToastAt = now;
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

function countLeft() {
  let n = 0;
  for (const p of S.pads) if (p.state === 'pile') n++;
  return n;
}
function updateStats() {
  $('stat-online').textContent = String(S.joined ? S.players.size + 1 : 0);
  $('stat-left').textContent = String(countLeft());
  let jailed = (S.joined && S.self.jailed) ? 1 : 0;
  for (const pl of S.players.values()) if (pl.flags & 2 || pl.jailed) jailed++;
  $('stat-jail').textContent = String(jailed);
  $('panel-round').textContent = S.round ? `라운드 #${S.round.no}` : '';
  const el = $('stat-vip');
  if (el) el.textContent = S.vip.leaders.length ? `${S.vip.leaders.join(', ')} (${S.vip.maxWins})` : '없음';
}
function updateRoundUI() {
  if (!S.round) return;
  $('round-no').textContent = '#' + S.round.no;
  const chip = $('round-phase');
  chip.className = 'phase-chip';
  if (S.round.phase === 'playing') chip.textContent = '진행 중';
  else if (S.round.phase === 'won') { chip.textContent = '승리!'; chip.classList.add('won'); }
  else { chip.textContent = '전체 실패'; chip.classList.add('failed'); }
  updateStats();
}

// ---------------- 결과 오버레이 ----------------
function showResult(result) {
  const box = document.querySelector('.result-box');
  box.className = 'result-box ' + (result.type === 'win' ? 'won' : 'failed');
  $('result-overlay').classList.remove('hidden');
  $('result-icon').innerHTML = icon(result.type === 'win' ? 'crown' : 'alert', 34);
  $('result-kicker').textContent = `ROUND #${result.roundNo} — ${result.type === 'win' ? '전체 승리' : '전체 실패'}`;
  $('result-title').textContent = result.type === 'win' ? (result.message || '동현의 패딩을 찾았습니다!') : '진짜 패딩이 버려졌습니다!';
  $('result-sub').textContent = result.type === 'win'
    ? '진짜 동현의 패딩을 찾아냈습니다! 곧 새 라운드가 시작됩니다.'
    : `${result.byName}님이 진짜 동현의 패딩을 버렸습니다. 모두 처음부터 다시 시작합니다.`;
  S.resultEndsAt = result.endsAt;
  S.resultShownAt = Date.now();
}
function hideResult() { $('result-overlay').classList.add('hidden'); }

// ---------------- 검사(비교) 오버레이 ----------------
function openInspect(id) {
  const pad = S.padById.get(id);
  if (!pad) return;
  initInspectRenderer();
  if (inspectMesh) { inspectScene.remove(inspectMesh); inspectMesh.geometry.dispose(); inspectMesh = null; }
  inspectMesh = buildPaddingMesh(pad.traits, inspectMat);
  inspectScene.add(inspectMesh);
  S.inspect.open = true;
  S.inspect.padId = id;
  S.inspect.yaw = 0; S.inspect.pitch = 0;
  const H = (LENGTHS[pad.traits.length] || LENGTHS.mid).height;
  const dist = (H * 0.66 + 0.16) / Math.tan((30 / 2) * Math.PI / 180);
  inspectCamera.position.set(0, 0.08, dist);
  inspectCamera.lookAt(0, 0.0, 0);
  $('inspect-code').textContent = pad.code;
  $('inspect').classList.remove('hidden');
  $('crosshair').classList.add('hidden');
  $('prompt').classList.add('hidden');
  $('aim-label').classList.add('hidden');
  setHover(null);
  lockInspectButtons(false);
  if (S.round && !S.refUrl) scheduleRefPhoto(S.round);
  resizeInspect();
  $('side-panel').classList.remove('open');
}
function closeInspect(silent = false) {
  if (!S.inspect.open && silent) { $('inspect').classList.add('hidden'); return; }
  S.inspect.open = false;
  S.inspect.padId = null;
  S.inspect.dragging = false;
  $('inspect').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
}
function lockInspectButtons(locked) {
  S.inspect.buttonsLocked = locked;
  $('btn-choose').disabled = locked;
  $('btn-discard').disabled = locked;
}

$('btn-choose').addEventListener('click', () => {
  if (!S.inspect.open || S.inspect.buttonsLocked) return;
  lockInspectButtons(true);
  send({ t: 'choose', id: S.inspect.padId });
});
$('btn-discard').addEventListener('click', () => {
  if (!S.inspect.open || S.inspect.buttonsLocked) return;
  lockInspectButtons(true);
  send({ t: 'discard', id: S.inspect.padId });
});

// 검사 캔버스 드래그 회전
(function bindInspectDrag() {
  const c = $('inspect-canvas');
  let last = null;
  c.addEventListener('pointerdown', (e) => {
    if (!S.inspect.open) return;
    S.inspect.dragging = true; last = { x: e.clientX, y: e.clientY };
    try { c.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });
  c.addEventListener('pointermove', (e) => {
    if (!S.inspect.dragging || !last) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    S.inspect.yaw += dx * 0.011;
    S.inspect.pitch = clamp(S.inspect.pitch + dy * 0.008, -1.25, 1.25);
  });
  const end = () => { S.inspect.dragging = false; last = null; };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
})();

// ---------------- 입력: 데스크톱 ----------------
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.code === 'Escape') document.activeElement.blur();
    return;
  }
  if (e.code === 'Space') e.preventDefault();
  S.keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Space') requestJump();
  if (e.code === 'KeyF' || e.code === 'KeyE') { e.preventDefault(); tryGrab(); }
  if (e.code === 'KeyL') togglePointerLock();
});
window.addEventListener('keyup', (e) => { S.keys[e.code] = false; });
window.addEventListener('blur', () => { S.keys = {}; });
// 첫 사용자 제스처에 오디오 준비
window.addEventListener('pointerdown', () => { puff.ensureAudio(); }, { once: false });

function togglePointerLock() {
  if (IS_TOUCH) return;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  else if (canvas.requestPointerLock) { try { canvas.requestPointerLock(); } catch (_) {} }
}
document.addEventListener('pointerlockchange', () => {
  S.pointerLocked = document.pointerLockElement === canvas;
  $('btn-pointer').classList.toggle('active', S.pointerLocked);
});
$('btn-pointer').addEventListener('click', togglePointerLock);

// 캔버스 포인터: 드래그 시점 + 클릭/탭 집기
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (!S.joined) return;
  if (S.inspect.open) return;
  if (e.target !== canvas) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: 0, type: e.pointerType };
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    S.mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    S.mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    S.mouseNDC.inside = true;
  }
  if (S.pointerLocked) {
    if (!S.inspect.open) {
      if (S.self.pose) {
        S.look.yaw = clamp(S.look.yaw - (e.movementX || 0) * 0.0022, -0.95, 0.95);
        S.look.pitch = clamp(S.look.pitch - (e.movementY || 0) * 0.0022, -0.55, 0.45);
      } else {
        S.self.yaw -= (e.movementX || 0) * 0.0022;
        S.self.pitch = clamp(S.self.pitch - (e.movementY || 0) * 0.0022, -1.35, 1.35);
      }
    }
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (!S.inspect.open) {
    const sens = e.pointerType === 'mouse' ? 0.0026 : 0.0042;
    if (S.self.pose) {
      S.look.yaw = clamp(S.look.yaw - dx * sens * 1.1, -0.95, 0.95);
      S.look.pitch = clamp(S.look.pitch - dy * sens * 1.1, -0.55, 0.45);
    } else {
      S.self.yaw -= dx * sens;
      S.self.pitch = clamp(S.self.pitch - dy * sens, -1.35, 1.35);
    }
  }
});
function endDrag(e) {
  if (S.pointerLocked) { if (e && e.button === 0) tryGrab(); return; }
  if (!drag || !e || e.pointerId !== drag.id) return;
  const dur = performance.now() - drag.t;
  const isClick = drag.moved < 12 && dur < 480;
  drag = null;
  if (e.type === 'pointercancel' || S.inspect.open) return;
  if (!isClick) return;
  if (S.self.pose) { doPose(null); return; }
  const ndc = { x: (e.clientX / window.innerWidth) * 2 - 1, y: -(e.clientY / window.innerHeight) * 2 + 1 };
  const pad = findAimPad(ndc.x, ndc.y);
  if (pad) { requestPick(pad.id); return; }
  if (e.pointerType === 'mouse') {
    // 마우스 클릭이 패딩이 아니면: 가까운 침대/소파 상호작용
    if (S.ctx && S.ctx.action !== 'stand') doPose(S.ctx.pose);
  } else {
    // 모바일 탭: 중앙 조준(패딩) 또는 상호작용
    const cp = findAimPad(0, 0);
    if (cp) requestPick(cp.id);
    else if (S.ctx && S.ctx.action !== 'stand') doPose(S.ctx.pose);
  }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') S.mouseNDC.inside = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- 모바일 조이스틱 / 버튼 ----------------
(function bindJoystick() {
  const zone = $('joystick');
  const base = $('joy-base');
  const knob = $('joy-knob');
  let R = 62;
  let id = null, cx = 0, cy = 0;
  const reset = () => { id = null; S.joy.active = false; S.joy.x = 0; S.joy.y = 0; knob.style.transform = 'translate(0,0)'; };
  zone.addEventListener('pointerdown', (e) => {
    if (id != null) return;
    const r = base.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    R = Math.max(40, r.width / 2 - 32);
    id = e.pointerId; S.joy.active = true;
    try { zone.setPointerCapture(e.pointerId); } catch (_) {}
    moveJoy(e);
    e.preventDefault(); e.stopPropagation();
  });
  const moveJoy = (e) => {
    if (id == null || e.pointerId !== id) return;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    S.joy.x = dx / R; S.joy.y = dy / R;
  };
  zone.addEventListener('pointermove', (e) => { moveJoy(e); e.preventDefault(); });
  zone.addEventListener('pointerup', (e) => { if (e.pointerId === id) reset(); });
  zone.addEventListener('pointercancel', (e) => { if (e.pointerId === id) reset(); });
})();
$('btn-grab').addEventListener('click', (e) => { e.preventDefault(); tryGrab(); });
$('btn-jump').addEventListener('click', (e) => { e.preventDefault(); requestJump(); });
$('btn-action').addEventListener('click', (e) => {
  e.preventDefault();
  if (!S.ctx) return;
  doPose(S.ctx.action === 'stand' ? null : S.ctx.pose);
});

// ---------------- 조준(레이캐스트 + 화면 근접 스냅) ----------------
const raycaster = new THREE.Raycaster();
const _v = new THREE.Vector3();
function aimNdc() {
  if (IS_TOUCH || S.pointerLocked) return { x: 0, y: 0 };
  if (S.mouseNDC.inside) return { x: S.mouseNDC.x, y: S.mouseNDC.y };
  return { x: 0, y: 0 };
}
function findAimPad(ndcX, ndcY) {
  const self = S.self;
  if (!S.pads.length) return null;
  const chestY = self.y + 1.15;
  const cand = [];
  for (const pad of S.pads) {
    if (pad.state !== 'pile') continue;
    const dx = pad.x - self.x, dz = pad.z - self.z;
    const hd = Math.max(0, Math.hypot(dx, dz) - PAD.r * 0.7);
    const vd = Math.max(0, Math.abs(pad.y - chestY) - 0.45);
    if (Math.hypot(hd, vd) > PLAYER.reach + 0.4) continue;
    cand.push(pad);
  }
  if (!cand.length) return null;
  // 1) 정확한 레이캐스트 (조준선이 실제로 패딩 메쉬를 맞히면 즉시 선택)
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const meshes = [];
  for (const p of cand) if (p.mesh && p.mesh.visible) meshes.push(p.mesh);
  const hits = meshes.length ? raycaster.intersectObjects(meshes, false) : [];
  for (const h of hits) {
    const p = S.padById.get(h.object.userData.padId);
    if (p && p.state === 'pile' && canReachPad(self.x, self.y, self.z, p)) return p;
  }
  // 2) 화면상 근접 스냅: 패딩 중심이 조준점 근처에 있으면 보정 선택 (움직이거나 쌓인 패딩도 쉽게 집히게)
  const maxDist = IS_TOUCH ? 0.14 : 0.11;
  let best = null, bestScore = 1e9;
  for (const p of cand) {
    if (isPadCovered(S.pads, p)) continue;
    _v.set(p.x, p.y, p.z).project(camera);
    if (_v.z < -1 || _v.z > 1) continue;
    const ddx = _v.x - ndcX, ddy = _v.y - ndcY;
    const dist = Math.hypot(ddx, ddy);
    if (dist > maxDist) continue;
    if (!canReachPad(self.x, self.y, self.z, p)) continue;
    const world = Math.hypot(p.x - self.x, p.y - chestY, p.z - self.z);
    const score = dist * 14 + world * 0.22;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  return best;
}

function setHover(id) {
  if (S.hoverId === id) return;
  const old = S.hoverId != null ? S.padById.get(S.hoverId) : null;
  if (old && old.mesh) old.mesh.material = padMaterial;
  S.hoverId = id;
  const np = id != null ? S.padById.get(id) : null;
  if (np && np.mesh) np.mesh.material = padHoverMat;
}

// 침대/소파 상호작용 컨텍스트 (VIP 전용)
function computePoseContext() {
  if (!S.joined || S.self.jailed || !S.round || S.round.phase !== 'playing') return null;
  if (S.self.pose) return { action: 'stand', pose: null, label: '일어나기', icon: 'jump' };
  if (!isVipMe()) return null;
  if (!insideVip(S.self.x, S.self.z, 0.3)) return null;
  const b = VIP.bed, s = VIP.sofa;
  const dB = Math.hypot(S.self.x - b.x, S.self.z - b.z);
  const dS = Math.hypot(S.self.x - s.x, S.self.z - s.z);
  // 바라보는 방향과 가까운 쪽 우선
  const fx = -Math.sin(S.self.yaw), fz = -Math.cos(S.self.yaw);
  const aimB = (fx * (b.x - S.self.x) + fz * (b.z - S.self.z)) / Math.max(0.3, dB);
  const aimS = (fx * (s.x - S.self.x) + fz * (s.z - S.self.z)) / Math.max(0.3, dS);
  const okB = dB < 2.4, okS = dS < 2.3;
  if (okB && (!okS || aimB >= aimS)) return { action: 'bed', pose: 'bed', label: '눕기', icon: 'bed' };
  if (okS) return { action: 'sofa', pose: 'sofa', label: '앉기', icon: 'sofa' };
  return null;
}

function tryGrab() {
  if (!S.joined || S.inspect.open) return;
  if (S.self.pose) { doPose(null); return; }
  if (!S.round || S.round.phase !== 'playing') return;
  if (S.self.jailed) { showToast('감옥에 갇혀 있는 동안에는 패딩을 집을 수 없습니다.'); return; }
  if (S.self.heldId != null) return;
  const ndc = IS_TOUCH ? { x: 0, y: 0 } : aimNdc();
  const pad = findAimPad(ndc.x, ndc.y);
  if (pad) { requestPick(pad.id); return; }
  if (S.ctx && S.ctx.action !== 'stand') { doPose(S.ctx.pose); return; }
  showToast('조준된 패딩이 없습니다. 패딩을 바라보고 눌러주세요.');
}
function requestPick(id) {
  if (!S.round || S.round.phase !== 'playing') return;
  if (S.self.jailed) { showToast('감옥에 갇혀 있는 동안에는 패딩을 집을 수 없습니다.'); return; }
  if (S.self.pose) return;
  if (S.self.heldId != null) return;
  send({ t: 'pick', id });
}
function requestJump() {
  if (!S.joined || S.inspect.open || S.self.pose || S.self.jailed) return;
  if (!S.self.grounded) return;
  S.self.vy = PLAYER.jumpVel;
  S.self.grounded = false;
  send({ t: 'jump' });
}
function doPose(pose) {
  if (!S.joined) return;
  send({ t: 'pose', pose });
}

// ---------------- 채팅 ----------------
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;
  send({ t: 'chat', text });
  input.value = '';
});
$('btn-panel').addEventListener('click', () => { $('side-panel').classList.toggle('open'); });

// ---------------- 입장 폼 ----------------
$('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('nickname').value.trim();
  const name = raw || '익명';
  $('join-form').querySelector('button').disabled = true;
  connect(name);
});
if (urlParams.get('name')) $('nickname').value = urlParams.get('name').slice(0, 12);

// ---------------- 이동/물리 (서버와 동일 규칙) ----------------
let vipBlockToastAt = 0;
function stepSelfHorizontal(nx, nz) {
  const self = S.self;
  const vipOk = isVipMe();
  const res = resolveMove(self.x, self.z, nx, nz, { jailed: self.jailed, vipAllowed: vipOk });
  // VIP 차단 안내
  if (!self.jailed && !vipOk && insideVip(nx, nz, 0.4)) {
    const now = performance.now();
    if (now - vipBlockToastAt > 1800) {
      vipBlockToastAt = now;
      showToast(`최다 패딩 발견자(현재 1등: ${S.vip.leaders.length ? S.vip.leaders.join(', ') : '없음'} · ${S.vip.maxWins}회) 전용 VIP 공간입니다.`);
    }
  }
  let x = res.x, z = res.z;
  // 패딩 단차/벽 (걸어서는 stepUp 까지, 공중에서는 점프로 올라탈 수 있게)
  if (!self.jailed) {
    const can = (tx, tz) => !moveBlockedAt(S.pads, tx, tz, self.y, self.grounded);
    if (!can(x, z)) {
      if (can(x, self.z)) z = self.z;
      else if (can(self.x, z)) x = self.x;
      else { x = self.x; z = self.z; }
    }
  }
  self.x = x; self.z = z;
}

function updateSelfVertical(dt) {
  const self = S.self;
  const pads = S.pads;
  const base = groundBaseAt(self.x, self.z);
  if (self.grounded) {
    const gh = Math.max(base, surfaceBelow(pads, self.x, self.z, self.y + PLAYER.stepUp));
    if (gh > self.y + 0.001) self.y = gh;
    else if (self.y - gh > 0.38) { self.grounded = false; self.vy = 0; }
    else self.y = gh;
  }
  if (!self.grounded) {
    self.vy -= PLAYER.gravity * dt;
    self.y += self.vy * dt;
    const land = Math.max(base, surfaceBelow(pads, self.x, self.z, self.y + 0.34));
    if (self.vy <= 0 && self.y <= land) { self.y = land; self.vy = 0; self.grounded = true; }
    if (self.y > 7.0) { self.y = 7.0; if (self.vy > 0) self.vy = 0; }
  }
}

let moveAccum = 0;
function updateSelfMovement(dt) {
  const self = S.self;
  let f = 0, r = 0;
  if (!S.inspect.open && S.joined && !self.pose && !S.jailTeleport) {
    const k = S.keys;
    if (k.KeyW || k.ArrowUp) f += 1;
    if (k.KeyS || k.ArrowDown) f -= 1;
    if (k.KeyD || k.ArrowRight) r += 1;
    if (k.KeyA || k.ArrowLeft) r -= 1;
    if (S.joy.active) { f += -S.joy.y; r += S.joy.x; }
  }
  f = clamp(f, -1, 1); r = clamp(r, -1, 1);
  const mag = Math.hypot(f, r);
  let moving = false;
  if (mag > 0.08) {
    const nf = f / Math.max(1, mag), nr = r / Math.max(1, mag);
    const sy = Math.sin(self.yaw), cy = Math.cos(self.yaw);
    const fx = -sy, fz = -cy, rx = cy, rz = -sy;
    const vx = fx * nf + rx * nr, vz = fz * nf + rz * nr;
    const step = PLAYER.speed * dt * Math.min(1, mag);
    const ox = self.x, oz = self.z;
    stepSelfHorizontal(self.x + vx * step, self.z + vz * step);
    if (Math.abs(self.x - ox) > 1e-5 || Math.abs(self.z - oz) > 1e-5) moving = true;
  }
  self.moving = moving && !self.pose;
  if (!self.pose) updateSelfVertical(dt);
  moveAccum += dt;
  if (moveAccum >= 0.05 && S.joined) {
    moveAccum = 0;
    if (self.pose) send({ t: 'move', x: r2(self.x), z: r2(self.z), yaw: r3(self.yaw), moving: false });
    else send({ t: 'move', x: r3(self.x), z: r3(self.z), yaw: r3(self.yaw), moving: self.moving });
  }
  const spd = moving ? Math.min(1, mag) : 0;
  S.bobPhase += dt * (7.5 + spd * 2.5) * (spd > 0 ? 1 : 0);
  return spd;
}

// ---------------- 프레임 루프 ----------------
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.30, (now - lastT) / 1000 || 0.016);
  lastT = now;
  const dt = Math.min(0.06, rawDt);
  S.frameCount++;

  // ---- 내 이동/물리 (느린 렌더러에서도 실시간에 가깝게: 서브스텝으로 나눠 적분) ----
  let spd = 0;
  if (S.joined) {
    const steps = Math.max(1, Math.min(8, Math.ceil(rawDt / 0.045)));
    const sdt = rawDt / steps;
    for (let i = 0; i < steps; i++) spd = updateSelfMovement(sdt);
  }
  // ---- 내 카메라 ----
  if (S.joined) {
    const self = S.self;
    if (self.pose === 'bed') {
      const b = VIP.bed;
      camera.position.set(b.x + Math.sin(S.look.yaw) * 0.10, b.topY + 0.44, b.z + 0.60);
      camera.rotation.y = S.look.yaw;
      camera.rotation.x = -0.07 + S.look.pitch;
    } else if (self.pose === 'sofa') {
      const s = VIP.sofa;
      camera.position.set(s.x, VIP.floorY + 1.20, s.z + 0.08);
      camera.rotation.y = S.look.yaw;
      camera.rotation.x = -0.05 + S.look.pitch;
    } else {
      const eyeY = self.y + PLAYER.eye + Math.sin(S.bobPhase) * 0.035 * spd;
      camera.position.set(self.x, eyeY, self.z);
      camera.rotation.y = self.yaw;
      camera.rotation.x = self.pitch;
    }
  } else {
    const t = now / 1000;
    const a = Math.sin(t * 0.08) * 0.5;
    camera.position.set(PILE.x + Math.sin(a) * 11.5, 5.0, PILE.z + Math.cos(a) * 11.5);
    camera.rotation.y = a; camera.rotation.x = -0.24;
  }

  // ---- 원격 플레이어 ----
  for (const rp of S.players.values()) {
    const k = 1 - Math.exp(-dt * 14);
    const px = rp.x, py = rp.y, pz = rp.z;
    rp.x += (rp.tx - rp.x) * k;
    rp.y += (rp.ty - rp.y) * k;
    rp.z += (rp.tz - rp.z) * k;
    let dy = rp.tyaw - rp.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    rp.yaw += dy * k;
    const inst = Math.hypot(rp.x - px, rp.z - pz) / Math.max(0.001, dt);
    rp.speed += (inst - rp.speed) * Math.min(1, dt * 8);
    rp.jailed = !!(rp.flags & 2);
    rp.held = !!(rp.flags & 4);
    const poseName = rp.tpose === 1 ? 'bed' : rp.tpose === 2 ? 'sofa' : null;
    if (rp.pose !== poseName) { rp.pose = poseName; if (rp.mesh.userData.setPose) rp.mesh.userData.setPose(poseName); }
    if (!poseName) {
      rp.mesh.position.x = rp.x;
      rp.mesh.position.z = rp.z;
      rp.mesh.userData.baseY = rp.y;
      rp.mesh.rotation.y = rp.yaw + Math.PI;
    }
    if (rp.mesh.userData.updateStick) rp.mesh.userData.updateStick(dt, rp.speed, { air: !(rp.flags & 16) });
  }

  // ---- 조준/하이라이트/상호작용 프롬프트 ----
  updateAimUI(now);

  // ---- VIP 자동문 & 배리어 ----
  {
    let openTarget = 0;
    const nearDoor = (x, z) => Math.hypot(x - VIP.doorX, z - VIP.doorZ) < 2.6 && !insideVip(x, z, 0.1);
    if (S.joined && isVipMe() && nearDoor(S.self.x, S.self.z)) openTarget = 1;
    for (const rp of S.players.values()) {
      if ((rp.flags & 2) === 0 && (rp.flags & 8) && nearDoor(rp.x, rp.z)) openTarget = 1;
    }
    const denied = (S.joined && !isVipMe() && nearDoor(S.self.x, S.self.z)) ? 1 : 0;
    vipRoom.updateDoor(dt, openTarget, denied);
  }

  // ---- 눌림(찌그러짐) 스케일: 플레이어가 패딩을 밟거나 가까이 가면 눌림 ----
  if (S.worldReady) updateSquash(dt);

  // ---- 폭발 이펙트 ----
  puff.update(dt);
  S.fxActive = puff.activeCount();

  // ---- 검사 오버레이 렌더 ----
  if (S.inspect.open && inspectRenderer && inspectMesh) {
    const w = $('inspect-canvas').clientWidth, h = $('inspect-canvas').clientHeight;
    if (w > 0 && h > 0 && (inspectRenderer.domElement.width !== Math.round(w * inspectRenderer.getPixelRatio()) || inspectRenderer.domElement.height !== Math.round(h * inspectRenderer.getPixelRatio()))) resizeInspect();
    inspectMesh.rotation.y = S.inspect.yaw;
    inspectMesh.rotation.x = S.inspect.pitch;
    inspectRenderer.render(inspectScene, inspectCamera);
  }

  if (S.frameCount % 45 === 0 && S.joined) updateStats();

  if (S.resultEndsAt) {
    const left = Math.max(0, Math.ceil((S.resultEndsAt - Date.now()) / 1000));
    const el = $('result-countdown');
    if (el && el.textContent !== String(left)) el.textContent = String(left);
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// ---------------- 조준 UI 업데이트 ----------------
function updateAimUI(now) {
  const self = S.self;
  const active = S.joined && S.round && S.round.phase === 'playing' && !S.inspect.open && !self.jailed && self.heldId == null && !self.pose;
  let pad = null;
  if (active) {
    const ndc = aimNdc();
    pad = findAimPad(ndc.x, ndc.y);
  }
  setHover(pad ? pad.id : null);
  const ctx = computePoseContext();
  S.ctx = ctx;
  const cross = $('crosshair');
  const aimEl = $('aim-label');
  const promptEl = $('prompt');
  const actionBtn = $('btn-action');

  if (pad) {
    const py = pad.y + 0.05;
    ringMesh.visible = true; ringMesh2.visible = true; beacon.visible = true;
    ringMesh.position.set(pad.x, py, pad.z);
    ringMesh2.position.set(pad.x, py, pad.z);
    const pulse = 1 + Math.sin(now * 0.006) * 0.07;
    ringMesh.scale.setScalar(pulse);
    ringMesh2.scale.setScalar(1.02 + Math.sin(now * 0.004 + 1) * 0.12);
    beacon.position.set(pad.x, pad.y + 0.5 + Math.sin(now * 0.004) * 0.06, pad.z);
    beacon.rotation.y = now * 0.002;
    cross.classList.add('aim');
    aimEl.classList.remove('hidden');
    aimEl.innerHTML = `${icon('target', 17)}<span>조준됨: 패딩 <b>#${pad.code}</b> <small>(클릭 또는 집기)</small></span>`;
    promptEl.classList.add('hidden');
    actionBtn.classList.add('hidden');
  } else {
    ringMesh.visible = false; ringMesh2.visible = false; beacon.visible = false;
    cross.classList.remove('aim');
    aimEl.classList.add('hidden');
    if (ctx) {
      promptEl.classList.remove('hidden');
      const keyTxt = IS_TOUCH ? '' : 'E / 클릭 — ';
      if (ctx.action === 'stand') {
        promptEl.innerHTML = `${icon('jump', 16)}<span>${keyTxt}일어나기</span>`;
      } else {
        promptEl.innerHTML = `${icon(ctx.icon, 16)}<span>${keyTxt}${ctx.label} (VIP 전용 휴식)</span>`;
      }
      actionBtn.classList.remove('hidden');
      $('btn-action-ico').innerHTML = icon(ctx.icon, 16);
      $('btn-action-label').textContent = ctx.label;
    } else {
      promptEl.classList.add('hidden');
      actionBtn.classList.add('hidden');
    }
  }
}

// ---------------- 눌림 스케일 (밟히거나 가까이 가면 패딩이 눌림) ----------------
function updateSquash(dt) {
  const players = [{ x: S.self.x, y: S.self.y, z: S.self.z, w: 1.0 }];
  for (const rp of S.players.values()) players.push({ x: rp.x, y: rp.y, z: rp.z, w: 0.9 });
  const R = 0.95;
  for (const pad of S.pads) {
    if (pad.state !== 'pile' || !pad.mesh) continue;
    let s = 0;
    for (const pl of players) {
      const dx = pad.x - pl.x, dz = pad.z - pl.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R * R) continue;
      const dy = pad.y - pl.y;
      if (dy > 1.6 || dy < -0.45) continue;
      let v = 1 - Math.sqrt(d2) / R;
      // 밟고 있으면(발이 패딩 윗면 근처) 더 눌림
      if (Math.abs(dy) < 0.25) v = Math.max(v, 0.85);
      if (v > s) s = v;
    }
    pad.squash += (s - pad.squash) * Math.min(1, dt * 10);
    if (pad.squash < 0.004) pad.squash = 0;
    const q = pad.squash;
    pad.mesh.scale.set(1 + 0.08 * q, 1 + 0.05 * q, 1 - 0.26 * q);
  }
}

// ---------------- 리사이즈 ----------------
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (S.inspect.open) resizeInspect();
}
window.addEventListener('resize', onResize);

// ---------------- 초기 배경(입장 화면 뒤 3D 강당 + 데모 산더미) ----------------
(async function boot() {
  if (urlParams.get('autostart') === '1' && urlParams.get('name')) {
    $('loading').classList.add('hidden');
    $('screen-join').classList.remove('hidden');
    $('join-form').dispatchEvent(new Event('submit', { cancelable: true }));
    return;
  }
  // 입장 화면 뒤 배경: 기본 시드 산더미를 미리 보여줌 (서버 없이도)
  const demoSeed = 20260116;
  try {
    const demoR = generateRound(demoSeed);
    const r = generateRound(demoSeed);
    const realIdx = r.paddings.findIndex((p) => p.real);
    const layoutPads = r.paddings;
    // 데모는 클라이언트에서 직접 물리를 돌려 미리 쌓음
    const { buildPile, packPositions } = await import('./gameShared.js');
    const pos = buildPile(demoSeed);
    S.round = null;
    await buildRoundWorld({ seed: demoSeed, swapId: -1, positions: packPositions(pos), targetTraits: r.target }, null, true);
    S.refUrl = null; S.refSeed = null;
  } catch (e) { console.warn('demo world failed', e); }
  $('loading').classList.add('hidden');
  $('screen-join').classList.remove('hidden');
  refreshVipVisuals();
})();

// ---------------- 테스트/디버그 API ----------------
window.__PADGAME__ = {
  S,
  send,
  puff,
  THREE,
  get inspectMesh() { return inspectMesh; },
  get inspectScene() { return inspectScene; },
  get camera() { return camera; },
  get renderer() { return renderer; },
  api: {
    pick: (id) => send({ t: 'pick', id }),
    choose: (id) => send({ t: 'choose', id }),
    discard: (id) => send({ t: 'discard', id }),
    chat: (text) => { send({ t: 'chat', text }); },
    jump: () => requestJump(),
    pose: (p) => doPose(p),
    grab: () => tryGrab(),
    setLook: (yaw, pitch) => { if (S.self.pose) { S.look.yaw = yaw; if (pitch != null) S.look.pitch = pitch; } else { S.self.yaw = yaw; if (pitch != null) S.self.pitch = pitch; } },
    walkTo: (x, z, timeoutMs = 12000) => new Promise((resolve) => {
      const t0 = performance.now();
      const timer = setInterval(() => {
        if (S.self.pose) { clearInterval(timer); resolve(false); return; }
        const dx = x - S.self.x, dz = z - S.self.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.09) { clearInterval(timer); S.self.moving = false; resolve(true); return; }
        if (performance.now() - t0 > timeoutMs) { clearInterval(timer); resolve(false); return; }
        const step = Math.min(0.22, d);
        const nx = S.self.x + (dx / d) * step, nz = S.self.z + (dz / d) * step;
        stepSelfHorizontal(nx, nz);
        S.self.moving = true;
        send({ t: 'move', x: r3(S.self.x), z: r3(S.self.z), yaw: r3(S.self.yaw), moving: true });
      }, 33);
    }),
    // 산더미 위를 점프하며 목표 지점까지 올라가는 테스트용 자동 도약
    climbTo: (x, z, timeoutMs = 15000) => new Promise((resolve) => {
      const t0 = performance.now();
      let lastJump = 0;
      const timer = setInterval(() => {
        if (S.self.pose) { clearInterval(timer); resolve(false); return; }
        const dx = x - S.self.x, dz = z - S.self.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) { clearInterval(timer); S.self.moving = false; resolve(true); return; }
        if (performance.now() - t0 > timeoutMs) { clearInterval(timer); resolve(false); return; }
        const step = Math.min(0.17, d);
        const ox = S.self.x, oz = S.self.z;
        stepSelfHorizontal(S.self.x + (dx / d) * step, S.self.z + (dz / d) * step);
        const blocked = Math.abs(S.self.x - ox) < 1e-4 && Math.abs(S.self.z - oz) < 1e-4;
        S.self.moving = true;
        send({ t: 'move', x: r3(S.self.x), z: r3(S.self.z), yaw: r3(S.self.yaw), moving: true });
        if ((blocked || S.self.y < surfaceBelow(S.pads, S.self.x, S.self.z, S.self.y + 0.9) - 0.05) && S.self.grounded && performance.now() - lastJump > 450) {
          lastJump = performance.now();
          requestJump();
        }
      }, 33);
    }),
    lookAtPad: (padId) => {
      const pad = S.padById.get(padId);
      if (!pad) return false;
      const dx = pad.x - S.self.x, dz = pad.z - S.self.z;
      S.self.yaw = Math.atan2(-dx, -dz);
      const horiz = Math.hypot(dx, dz);
      S.self.pitch = Math.atan2(pad.y - (S.self.y + PLAYER.eye), horiz);
      return true;
    },
    aimAtPad: (padId) => {
      // 화면 좌표 투영으로 마우스 NDC 조준 (테스트용)
      const pad = S.padById.get(padId);
      if (!pad) return false;
      if (S.self.pose) return false;
      const dx = pad.x - S.self.x, dz = pad.z - S.self.z;
      S.self.yaw = Math.atan2(-dx, -dz);
      const horiz = Math.hypot(dx, dz);
      S.self.pitch = Math.atan2(pad.y - (S.self.y + PLAYER.eye), horiz);
      return true;
    },
    state: () => ({
      selfId: S.selfId, name: S.name, roundNo: S.round?.no, seed: S.round?.seed, phase: S.round?.phase,
      self: { x: S.self.x, y: S.self.y, z: S.self.z, vy: S.self.vy, yaw: S.self.yaw, pitch: S.self.pitch, jailed: S.self.jailed, heldId: S.self.heldId, pose: S.self.pose, grounded: S.self.grounded },
      online: S.players.size + (S.joined ? 1 : 0), left: countLeft(),
      inspectOpen: S.inspect.open, inspectPadId: S.inspect.padId, hoverId: S.hoverId,
      aimLabel: document.getElementById('aim-label').classList.contains('hidden') ? null : document.getElementById('aim-label').textContent,
      crosshairAim: document.getElementById('crosshair').classList.contains('aim'),
      refLoaded: !!S.refUrl, pads: S.pads.length, meshes: S.meshList.length,
      vip: { leaders: S.vip.leaders.slice(), maxWins: S.vip.maxWins, amIin: isVipMe() },
      fxActive: S.fxActive, puffSpawns: puff.spawnCount,
      ctx: S.ctx ? { action: S.ctx.action, pose: S.ctx.pose } : null,
      players: [...S.players.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, jailed: p.jailed, held: p.held, pose: p.pose, flags: p.flags })),
    }),
  },
};
