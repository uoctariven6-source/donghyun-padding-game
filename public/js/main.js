// main.js — 《동현의 패딩 찾기》 클라이언트: Three.js 1인칭 렌더러 + WebSocket 동기화 + 검사/비교 UI
import * as THREE from '../vendor/three.module.min.js';
import {
  VERSION, HALL, JAIL, PILE, PLAYER, PLAYER_COLORS,
  generateRound, generateLayout, LENGTHS, clamp, insideJail,
} from './gameShared.js';
import { buildPaddingMesh, createPaddingMaterial, renderReferencePhoto } from './paddingModel.js';
import { buildArena, buildEnvironment } from './arena.js';
import { createStickman } from './stickman.js';
import { icon, mountIcons } from './icons.js';

const $ = (id) => document.getElementById(id);
const urlParams = new URLSearchParams(location.search);
const IS_TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
if (IS_TOUCH) document.body.classList.add('touch');
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

mountIcons();

// ---------------- 상태 ----------------
const S = {
  ws: null, selfId: null, name: '', colorIdx: 0,
  round: null,
  pads: [], padById: new Map(), meshList: [],
  players: new Map(),
  self: { x: 0, z: 8, yaw: 0, pitch: 0, jailed: false, heldId: null, moving: false },
  hoverId: null,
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
};

// ---------------- Three.js 기본 ----------------
const FAST = urlParams.get('fast') === '1'; // 저사양/헤드리스 테스트 모드
const PR = FAST ? 0.5 : Math.min(window.devicePixelRatio || 1, 2);
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !FAST, powerPreference: 'high-performance' });
renderer.setPixelRatio(PR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e14);
scene.fog = new THREE.Fog(0x0b0e14, 38, 64);
scene.environment = buildEnvironment(renderer);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 140);
camera.rotation.order = 'YXZ';
scene.add(camera);

const arena = buildArena(scene, renderer);
const padMaterial = createPaddingMaterial();
const padGroup = new THREE.Group();
padGroup.name = 'paddings';
scene.add(padGroup);

// 호버 강조 링
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd35a, transparent: true, opacity: 0.9, depthTest: false });
const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.028, 8, 36), ringMat);
ringMesh.rotation.x = Math.PI / 2;
ringMesh.visible = false;
ringMesh.renderOrder = 20;
scene.add(ringMesh);

// ---------------- 검사(비교) 렌더러 ----------------
let inspectRenderer = null, inspectScene = null, inspectCamera = null, inspectMesh = null;
const inspectMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.12 });
function initInspectRenderer() {
  if (inspectRenderer) return;
  inspectRenderer = new THREE.WebGLRenderer({ canvas: $('inspect-canvas'), antialias: !FAST, alpha: true });
  inspectRenderer.setPixelRatio(FAST ? 0.7 : Math.min(window.devicePixelRatio || 1, 2));
  inspectRenderer.outputColorSpace = THREE.SRGBColorSpace;
  inspectRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  inspectRenderer.toneMappingExposure = 1.08;
  inspectScene = new THREE.Scene();
  inspectScene.add(new THREE.HemisphereLight(0xffffff, 0x5a6070, 1.6));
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
// ---------------- 라운드 월드(패딩 500개) ----------------
function computeCovered(paddings, pos) {
  const n = paddings.length;
  const covered = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      if (pos[j].y <= pos[i].y + 0.34) continue;
      const dx = pos[j].x - pos[i].x, dz = pos[j].z - pos[i].z;
      if (dx * dx + dz * dz < 0.60 * 0.60) { covered[i] = true; break; }
    }
  }
  return covered;
}

function disposePadMesh(pad) {
  if (!pad.mesh) return;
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
  const mesh = buildPaddingMesh(pad.traits, padMaterial);
  mesh.userData.padId = pad.id;
  mesh.rotation.order = 'YXZ';
  padGroup.add(mesh);
  pad.mesh = mesh;
  S.meshList.push(mesh);
  setPadTransform(pad);
  const s = pad.squash || 0;
  mesh.scale.set(1 + 0.1 * s, 1 + 0.05 * s, 1 - 0.32 * s);
  if (pad.state !== 'pile') mesh.visible = false;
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
  S.hoverId = null; ringMesh.visible = false;

  const layout = generateLayout(round.seed);
  const pos = layout.positions;
  const covered = computeCovered(layout.paddings, pos);
  S.pads = layout.paddings.map((d, i) => ({
    id: d.id, code: d.code, traits: d.traits, real: d.real,
    state: 'pile', heldBy: null,
    x: pos[i].x, y: pos[i].y, z: pos[i].z, yaw: pos[i].yaw, lie: pos[i].lie, roll: pos[i].roll,
    mesh: null, squash: 0, targetSquash: 0, needMesh: !covered[i],
  }));
  S.padById = new Map(S.pads.map((p) => [p.id, p]));
  applyPadStates(padStates);
  updateStats();

  const toBuild = S.pads.filter((p) => p.needMesh && p.state === 'pile');
  for (let i = 0; i < toBuild.length; i++) {
    buildPadMesh(toBuild[i]);
    if (i % 90 === 89 || i === toBuild.length - 1) {
      if (showLoading) setLoading(`패딩 산더미 준비 중… ${i + 1}/${toBuild.length}`, (i + 1) / Math.max(1, toBuild.length));
      await nextFrame();
    }
  }
  S.worldReady = true;
  if (showLoading) hideLoading();
  updateStats();
  renderLogAll();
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
    } catch (e) {
      console.warn('ref photo failed', e);
    }
    S.refPending = false;
  }, 40);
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

async function handleMessage(msg) {
  switch (msg.t) {
    case 'welcome': {
      S.selfId = msg.selfId;
      S.name = msg.player.name;
      S.colorIdx = msg.player.colorIdx;
      S.joined = true;
      S.round = msg.round;
      S.players.clear();
      for (const p of msg.players) {
        if (p.id === S.selfId) {
          S.self.x = p.x; S.self.z = p.z; S.self.yaw = p.yaw; S.self.pitch = 0; S.self.jailed = !!p.jailed; S.self.heldId = null;
        } else {
          addRemotePlayer(p);
        }
      }
      $('screen-join').classList.add('hidden');
      $('hud').classList.remove('hidden');
      updateRoundUI();
      S.events = msg.events || [];
      renderLogAll();
      await buildRoundWorld(msg.round, msg.padStates, true);
      updateStats();
      break;
    }
    case 'round': {
      S.round = msg.round;
      closeInspect(true);
      hideResult();
      $('jail-notice').classList.add('hidden');
      S.self.heldId = null;
      S.self.jailed = false;
      for (const p of msg.players) {
        if (p.id === S.selfId) { S.self.x = p.x; S.self.z = p.z; S.self.yaw = p.yaw; S.self.pitch = 0; }
        else {
          const rp = S.players.get(p.id);
          if (rp) { rp.tx = p.x; rp.tz = p.z; rp.tyaw = p.yaw; rp.flags = 0; rp.jailed = false; }
          else addRemotePlayer(p);
        }
      }
      updateRoundUI();
      if (msg.event) addEventToLog(msg.event);
      showBanner(`라운드 #${S.round.no} 시작! 강당에 패딩 500개가 새로 쌓였습니다.`, 'round');
      await buildRoundWorld(msg.round, null, true);
      break;
    }
    case 'players_refresh': break;
    case 'pjoin': {
      if (msg.id !== S.selfId) addRemotePlayer({ id: msg.id, name: msg.name, colorIdx: msg.colorIdx, x: PILE.x, z: PILE.z + 7, yaw: 0 });
      break;
    }
    case 'pleave': {
      const rp = S.players.get(msg.id);
      if (rp) { scene.remove(rp.mesh); S.players.delete(msg.id); }
      updateStats();
      break;
    }
    case 'ps': {
      for (const [id, x, z, yaw, flags] of msg.p) {
        if (id === S.selfId) {
          S.self.jailed = !!(flags & 2);
          if (S.self.jailed) {
            // 감옥에 갇히면 서버 좌표로 스냅
            if (Math.hypot(x - S.self.x, z - S.self.z) > 0.8) { S.self.x = x; S.self.z = z; S.self.yaw = yaw; }
          } else if (Math.hypot(x - S.self.x, z - S.self.z) > 4) {
            S.self.x = x; S.self.z = z;
          }
          continue;
        }
        const rp = S.players.get(id);
        if (!rp) continue;
        rp.tx = x; rp.tz = z; rp.tyaw = yaw; rp.flags = flags;
      }
      break;
    }
    case 'pd': {
      for (const [id, x, y, z, yaw, lie, roll] of msg.p) {
        const pad = S.padById.get(id);
        if (!pad || pad.state !== 'pile') continue;
        pad.x = x; pad.y = y; pad.z = z; pad.yaw = yaw; pad.lie = lie; pad.roll = roll;
        if (!pad.mesh) buildPadMesh(pad);
        setPadTransform(pad);
      }
      break;
    }
    case 'pad': {
      const pad = S.padById.get(msg.id);
      if (!pad) break;
      if (msg.state === 'held') {
        pad.state = 'held'; pad.heldBy = msg.by;
        if (pad.mesh) pad.mesh.visible = false;
        if (pad.id === S.hoverId) S.hoverId = null;
        if (msg.by === S.selfId) { S.self.heldId = pad.id; openInspect(pad.id); }
      } else if (msg.state === 'removed') {
        pad.state = 'removed'; pad.heldBy = null;
        if (pad.id === S.hoverId) S.hoverId = null;
        disposePadMesh(pad);
      } else if (msg.state === 'pile') {
        pad.state = 'pile'; pad.heldBy = null;
        if (msg.pos) { Object.assign(pad, msg.pos); }
        if (!pad.mesh) buildPadMesh(pad);
        if (pad.mesh) pad.mesh.visible = true;
        setPadTransform(pad);
      }
      updateStats();
      break;
    }
    case 'holding': {
      // inspect는 'pad' 이벤트에서 열리지만, 안전하게 보장
      if (!S.inspect.open || S.inspect.padId !== msg.id) openInspect(msg.id);
      break;
    }
    case 'released': {
      closeInspect(true);
      break;
    }
    case 'youJailed': {
      S.self.jailed = true;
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

function addRemotePlayer(p) {
  const color = (PLAYER_COLORS[p.colorIdx % PLAYER_COLORS.length] || PLAYER_COLORS[0]).hex;
  const mesh = createStickman(color, p.name);
  mesh.position.set(p.x, 0, p.z);
  mesh.rotation.y = (p.yaw || 0) + Math.PI;
  scene.add(mesh);
  S.players.set(p.id, {
    id: p.id, name: p.name, colorIdx: p.colorIdx, color,
    x: p.x, z: p.z, yaw: p.yaw || 0, tx: p.x, tz: p.z, tyaw: p.yaw || 0,
    flags: 0, jailed: !!p.jailed, held: !!p.held, mesh, speed: 0,
  });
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
let toastTimer = 0;
function showToast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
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
  lockInspectButtons(false);
  if (S.round && !S.refUrl) scheduleRefPhoto(S.round);
  resizeInspect();
  // 모바일에서 사이드 패널 열려 있으면 닫기
  $('side-panel').classList.remove('open');
}
function closeInspect(silent = false) {
  if (!S.inspect.open && silent) { $('inspect').classList.add('hidden'); return; }
  S.inspect.open = false;
  S.inspect.padId = null;
  S.inspect.dragging = false;
  $('inspect').classList.add('hidden');
  $('crosshair').classList.remove('hidden');
  if (S.self && S.self.heldId == null) { /* nothing */ }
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
  S.keys[e.code] = true;
  if (e.code === 'KeyF' || e.code === 'KeyE') { e.preventDefault(); tryGrabCenter(); }
  if (e.code === 'KeyL') togglePointerLock();
});
window.addEventListener('keyup', (e) => { S.keys[e.code] = false; });
window.addEventListener('blur', () => { S.keys = {}; });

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
      S.self.yaw -= (e.movementX || 0) * 0.0022;
      S.self.pitch = clamp(S.self.pitch - (e.movementY || 0) * 0.0022, -1.35, 1.35);
    }
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (!S.inspect.open) {
    const sens = e.pointerType === 'mouse' ? 0.0026 : 0.0042;
    S.self.yaw -= dx * sens;
    S.self.pitch = clamp(S.self.pitch - dy * sens, -1.35, 1.35);
  }
});
function endDrag(e) {
  if (S.pointerLocked) { if (e && e.button === 0) tryGrabCenter(); return; }
  if (!drag || !e || e.pointerId !== drag.id) return;
  const dur = performance.now() - drag.t;
  const isClick = drag.moved < 9 && dur < 450;
  drag = null;
  if (e.type === 'pointercancel' || S.inspect.open) return;
  if (isClick) {
    if (e.pointerType === 'mouse') {
      const ndc = { x: (e.clientX / window.innerWidth) * 2 - 1, y: -(e.clientY / window.innerHeight) * 2 + 1 };
      const pad = rayPick(ndc.x, ndc.y);
      if (pad) requestPick(pad.id);
    } else {
      // 모바일 탭: 화면 중앙(조준점) 기준으로 집기
      tryGrabCenter();
    }
  }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') S.mouseNDC.inside = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- 모바일 조이스틱 ----------------
(function bindJoystick() {
  const zone = $('joystick');
  const base = $('joy-base');
  const knob = $('joy-knob');
  const R = 42;
  let id = null, cx = 0, cy = 0;
  const reset = () => { id = null; S.joy.active = false; S.joy.x = 0; S.joy.y = 0; knob.style.transform = 'translate(0,0)'; };
  zone.addEventListener('pointerdown', (e) => {
    if (id != null) return;
    const r = base.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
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
$('btn-grab').addEventListener('click', (e) => { e.preventDefault(); tryGrabCenter(); });

// ---------------- 무브/집기 ----------------
const raycaster = new THREE.Raycaster();
function rayPick(ndcX, ndcY) {
  if (!S.meshList.length) return null;
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const hits = raycaster.intersectObjects(S.meshList, false);
  for (const h of hits) {
    if (!h.object.visible) continue;
    const pad = S.padById.get(h.object.userData.padId);
    if (!pad || pad.state !== 'pile') continue;
    const d = Math.hypot(pad.x - S.self.x, pad.y - (PLAYER.eye - 0.15), pad.z - S.self.z);
    if (d <= PLAYER.reach + 0.35) return pad;
    return null; // 가장 가까운 패딩이 너무 멀면
  }
  return null;
}
function tryGrabCenter() {
  if (!S.joined || S.inspect.open || !S.round || S.round.phase !== 'playing' || S.self.jailed || S.self.heldId != null) return;
  const pad = rayPick(0, 0);
  if (pad) requestPick(pad.id);
  else showToast('화면 중앙에 가까운 패딩이 없습니다. 패딩을 바라보고 눌러주세요.');
}
function requestPick(id) {
  if (!S.round || S.round.phase !== 'playing') return;
  if (S.self.jailed) { showToast('감옥에 갇혀 있는 동안에는 패딩을 집을 수 없습니다.'); return; }
  if (S.self.heldId != null) return;
  send({ t: 'pick', id });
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
// URL ?name= 프리필
if (urlParams.get('name')) $('nickname').value = urlParams.get('name').slice(0, 12);

// ---------------- 이동/충돌 ----------------
function constrainSelf(nx, nz) {
  const self = S.self;
  if (self.jailed) {
    return { x: clamp(nx, JAIL.minX + 0.45, JAIL.maxX - 0.45), z: clamp(nz, JAIL.minZ + 0.45, JAIL.maxZ - 0.45) };
  }
  nx = clamp(nx, HALL.minX + 0.5, HALL.maxX - 0.5);
  nz = clamp(nz, HALL.minZ + 0.5, HALL.maxZ - 0.5);
  if (nx > JAIL.minX - 0.45 && nx < JAIL.maxX + 0.45 && nz > JAIL.minZ - 0.45 && nz < JAIL.maxZ + 0.45) {
    return { x: self.x, z: self.z };
  }
  const rx = nx - PILE.x, rz = nz - PILE.z;
  const rd = Math.hypot(rx, rz);
  if (rd < PILE.blockRadius) {
    if (rd < 0.01) return { x: PILE.x + PILE.blockRadius, z: PILE.z };
    return { x: PILE.x + (rx / rd) * PILE.blockRadius, z: PILE.z + (rz / rd) * PILE.blockRadius };
  }
  return { x: nx, z: nz };
}

let moveAccum = 0;
function updateSelfMovement(dt) {
  const self = S.self;
  let f = 0, r = 0;
  if (!S.inspect.open && S.joined) {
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
    // 전방 = (-sin yaw, -cos yaw), 오른쪽 = (cos yaw, -sin yaw)
    const fx = -sy, fz = -cy, rx = cy, rz = -sy;
    const vx = fx * nf + rx * nr, vz = fz * nf + rz * nr;
    const step = PLAYER.speed * dt * Math.min(1, mag);
    const c = constrainSelf(self.x + vx * step, self.z + vz * step);
    if (Math.abs(c.x - self.x) > 1e-5 || Math.abs(c.z - self.z) > 1e-5) moving = true;
    self.x = c.x; self.z = c.z;
  }
  self.moving = moving;
  moveAccum += dt;
  if (moveAccum >= 0.05 && S.joined) {
    moveAccum = 0;
    send({ t: 'move', x: Math.round(self.x * 1000) / 1000, z: Math.round(self.z * 1000) / 1000, yaw: Math.round(self.yaw * 1000) / 1000, moving });
  }
  // 헤드 밥
  const spd = moving ? Math.min(1, mag) : 0;
  S.bobPhase += dt * (7.5 + spd * 2.5) * (spd > 0 ? 1 : 0);
  return spd;
}

// ---------------- 프레임 루프 ----------------
let lastT = performance.now();
let hoverTick = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
  lastT = now;
  S.frameCount++;

  // ---- 내 이동 ----
  const spd = updateSelfMovement(dt);
  if (S.joined) {
    const eyeY = PLAYER.eye + Math.sin(S.bobPhase) * 0.035 * spd;
    camera.position.set(S.self.x, eyeY, S.self.z);
    camera.rotation.y = S.self.yaw;
    camera.rotation.x = S.self.pitch;
  } else {
    // 입장 화면 배경: 천천히 도는 시네마틱 카메라
    const t = now / 1000;
    const a = Math.sin(t * 0.08) * 0.5;
    camera.position.set(PILE.x + Math.sin(a) * 10.5, 4.6, PILE.z + Math.cos(a) * 10.5);
    camera.rotation.y = a; camera.rotation.x = -0.24;
  }

  // ---- 원격 플레이어 ----
  for (const rp of S.players.values()) {
    const k = 1 - Math.exp(-dt * 14);
    const px = rp.x, pz = rp.z;
    rp.x += (rp.tx - rp.x) * k;
    rp.z += (rp.tz - rp.z) * k;
    let dy = rp.tyaw - rp.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    rp.yaw += dy * k;
    const inst = Math.hypot(rp.x - px, rp.z - pz) / Math.max(0.001, dt);
    rp.speed += (inst - rp.speed) * Math.min(1, dt * 8);
    rp.jailed = !!(rp.flags & 2);
    rp.held = !!(rp.flags & 4);
    rp.mesh.position.x = rp.x;
    rp.mesh.position.z = rp.z;
    rp.mesh.rotation.y = rp.yaw + Math.PI;
    if (rp.mesh.userData.updateStick) rp.mesh.userData.updateStick(dt, rp.speed);
  }

  // ---- 눌림(찌그러짐) 스케일: 플레이어가 가까이 가면 패딩이 눌림 ----
  if (S.worldReady) updateSquash(dt);

  // ---- 호버 강조 ----
  if (S.joined && S.round && S.round.phase === 'playing' && !S.inspect.open && !S.self.jailed && S.self.heldId == null) {
    hoverTick++;
    if (hoverTick % 2 === 0) {
      const ndc = (IS_TOUCH || S.pointerLocked) ? { x: 0, y: 0 } : (S.mouseNDC.inside ? S.mouseNDC : { x: 0, y: 0 });
      const pad = rayPick(ndc.x, ndc.y);
      S.hoverId = pad ? pad.id : null;
    }
    const hp = S.hoverId != null ? S.padById.get(S.hoverId) : null;
    if (hp && hp.state === 'pile') {
      ringMesh.visible = true;
      ringMesh.position.set(hp.x, hp.y + 0.32, hp.z);
      const pulse = 1 + Math.sin(now * 0.006) * 0.08;
      ringMesh.scale.setScalar(pulse);
      $('crosshair').classList.add('hover');
      const pr = $('prompt');
      pr.classList.remove('hidden');
      pr.innerHTML = `${icon('target', 16)}<span>${IS_TOUCH ? '패딩을 탭하거나 [집기] 버튼 — 이 패딩 집기' : '클릭 또는 F — 이 패딩 집기'}</span>`;
    } else {
      ringMesh.visible = false;
      $('crosshair').classList.remove('hover');
      $('prompt').classList.add('hidden');
    }
  } else {
    ringMesh.visible = false;
    $('crosshair').classList.remove('hover');
    $('prompt').classList.add('hidden');
  }

  // ---- 검사 오버레이 렌더 ----
  if (S.inspect.open && inspectRenderer && inspectMesh) {
    const w = $('inspect-canvas').clientWidth, h = $('inspect-canvas').clientHeight;
    if (w > 0 && h > 0 && (inspectRenderer.domElement.width !== Math.round(w * inspectRenderer.getPixelRatio()) || inspectRenderer.domElement.height !== Math.round(h * inspectRenderer.getPixelRatio()))) resizeInspect();
    inspectMesh.rotation.y = S.inspect.yaw;
    inspectMesh.rotation.x = S.inspect.pitch;
    inspectRenderer.render(inspectScene, inspectCamera);
  }

  // ---- 통계 주기 갱신 (감옥/접속 인원 동기화) ----
  if (S.frameCount % 45 === 0 && S.joined) updateStats();

  // ---- 결과 카운트다운 ----
  if (S.resultEndsAt) {
    const left = Math.max(0, Math.ceil((S.resultEndsAt - Date.now()) / 1000));
    const el = $('result-countdown');
    if (el && el.textContent !== String(left)) el.textContent = String(left);
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// ---------------- 눌림 스케일 ----------------
const nearPadSet = new Set();
function updateSquash(dt) {
  const players = [{ x: S.self.x, z: S.self.z }];
  for (const rp of S.players.values()) players.push({ x: rp.x, z: rp.z });
  const R = 0.9;
  for (const pad of S.pads) {
    if (pad.state !== 'pile' || !pad.mesh) continue;
    if (pad.y > 1.9 && pad.y < -1) continue;
    let s = 0;
    if (pad.y < 1.75) {
      for (const pl of players) {
        const dx = pad.x - pl.x, dz = pad.z - pl.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < R * R) {
          const v = 1 - Math.sqrt(d2) / R;
          if (v > s) s = v;
        }
      }
    }
    pad.targetSquash = s;
    const cur = pad.squash;
    if (Math.abs(cur - s) > 0.004 || s === 0 && cur > 0) {
      pad.squash = cur + (s - cur) * Math.min(1, dt * 10);
      if (pad.squash < 0.004) pad.squash = 0;
      const q = pad.squash;
      pad.mesh.scale.set(1 + 0.1 * q, 1 + 0.05 * q, 1 - 0.32 * q);
    }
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
  // 테스트/자동입장: ?name=...&autostart=1 이면 데모 산더미를 건너뛰고 바로 입장
  if (urlParams.get('autostart') === '1' && urlParams.get('name')) {
    $('loading').classList.add('hidden');
    $('screen-join').classList.remove('hidden');
    $('join-form').dispatchEvent(new Event('submit', { cancelable: true }));
    return;
  }
  const demoSeed = 20260116;
  const demoRound = { no: 0, seed: demoSeed, targetTraits: generateRound(demoSeed).target, phase: 'playing' };
  S.round = null;
  await buildRoundWorld({ ...demoRound, seed: demoSeed }, null, true);
  // 데모 중에는 참고 사진 불필요
  S.refUrl = null; S.refSeed = null;
  $('loading').classList.add('hidden');
  $('screen-join').classList.remove('hidden');
})();

// ---------------- 테스트/디버그 API ----------------
window.__PADGAME__ = {
  S,
  send,
  api: {
    pick: (id) => send({ t: 'pick', id }),
    choose: (id) => send({ t: 'choose', id }),
    discard: (id) => send({ t: 'discard', id }),
    chat: (text) => { send({ t: 'chat', text }); },
    setLook: (yaw, pitch) => { S.self.yaw = yaw; if (pitch != null) S.self.pitch = pitch; },
    walkTo: (x, z, timeoutMs = 12000) => new Promise((resolve) => {
      const t0 = performance.now();
      const timer = setInterval(() => {
        const dx = x - S.self.x, dz = z - S.self.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.08) { clearInterval(timer); S.self.moving = false; resolve(true); return; }
        if (performance.now() - t0 > timeoutMs) { clearInterval(timer); resolve(false); return; }
        const step = Math.min(0.3, d);
        let nx = S.self.x + (dx / d) * step, nz = S.self.z + (dz / d) * step;
        // 산더미 원 안으로 들어가야 하면 원 둘레를 따라 목표 각도 쪽으로 우회
        if (Math.hypot(nx - PILE.x, nz - PILE.z) < PILE.blockRadius + 0.03) {
          const ca = Math.atan2(S.self.z - PILE.z, S.self.x - PILE.x);
          const ta = Math.atan2(z - PILE.z, x - PILE.x);
          let da = ta - ca;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          const rr = PILE.blockRadius + 0.06;
          const dAng = Math.sign(da || 1) * Math.min(0.045, Math.abs(da));
          nx = PILE.x + Math.cos(ca + dAng) * rr;
          nz = PILE.z + Math.sin(ca + dAng) * rr;
        }
        const c = constrainSelf(nx, nz);
        S.self.x = c.x; S.self.z = c.z; S.self.moving = true;
        send({ t: 'move', x: S.self.x, z: S.self.z, yaw: S.self.yaw, moving: true });
      }, 34);
    }),
    lookAtPad: (padId) => {
      const pad = S.padById.get(padId);
      if (!pad) return false;
      const dx = pad.x - S.self.x, dz = pad.z - S.self.z;
      S.self.yaw = Math.atan2(-dx, -dz);
      const horiz = Math.hypot(dx, dz);
      S.self.pitch = Math.atan2(pad.y - PLAYER.eye, horiz);
      return true;
    },
    state: () => ({
      selfId: S.selfId, name: S.name, roundNo: S.round?.no, seed: S.round?.seed, phase: S.round?.phase,
      self: { x: S.self.x, z: S.self.z, yaw: S.self.yaw, jailed: S.self.jailed, heldId: S.self.heldId },
      online: S.players.size + (S.joined ? 1 : 0), left: countLeft(),
      inspectOpen: S.inspect.open, inspectPadId: S.inspect.padId, hoverId: S.hoverId,
      refLoaded: !!S.refUrl, pads: S.pads.length, meshes: S.meshList.length,
      players: [...S.players.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, jailed: p.jailed, held: p.held })),
    }),
  },
};
