// effects.js — 패딩 "펑!" 폭발 파티클(천 조각·연기·충격파 링·섬광) + Web Audio "펑" 효과음
import * as THREE from '../vendor/three.module.min.js';

function softCircleTexture(inner = 'rgba(255,255,255,0.9)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner); g.addColorStop(0.55, 'rgba(255,255,255,0.35)'); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class PuffSystem {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.smokeTex = softCircleTexture();
    this.scrapGeo = new THREE.PlaneGeometry(0.13, 0.19);
    this.scrapMats = new Map();
    this.smokePool = [];
    this.ringGeo = new THREE.RingGeometry(0.34, 0.46, 36);
    this.ringPool = [];
    this.flashPool = [];
    this.audioCtx = null;
    this.spawnCount = 0;
  }

  scrapMat(hex) {
    let m = this.scrapMats.get(hex);
    if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), side: THREE.DoubleSide }); this.scrapMats.set(hex, m); }
    return m;
  }

  spawn(pos, colorHex = '#2a2f3a') {
    this.spawnCount++;
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    // 1) 천 조각 18개: 사방으로 튀어나가 중력으로 떨어지며 회전
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(this.scrapGeo, this.scrapMat(colorHex));
      mesh.position.copy(p);
      const a = Math.random() * Math.PI * 2;
      const up = 1.4 + Math.random() * 3.0;
      const sp = 0.9 + Math.random() * 2.2;
      const vel = new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp);
      const rot = new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
      const s = 0.7 + Math.random() * 0.9;
      mesh.scale.setScalar(s);
      this.scene.add(mesh);
      this.active.push({ kind: 'scrap', mesh, vel, rot, life: 0, max: 0.75 + Math.random() * 0.35, scale: s });
    }
    // 2) 연기 퍼프 12개
    for (let i = 0; i < 9; i++) {
      let sp = this.smokePool.pop();
      if (!sp) {
        const mat = new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0.7, color: 0xcfd3da });
        sp = new THREE.Sprite(mat);
        sp.renderOrder = 30;
      }
      sp.material.opacity = 0.5;
      sp.material.color.setHex(i % 3 === 0 ? 0xfff2d0 : 0xd6dae2);
      sp.visible = true;
      sp.position.copy(p);
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25;
      sp.position.x += Math.cos(a) * r; sp.position.y += (Math.random() - 0.3) * 0.2; sp.position.z += Math.sin(a) * r;
      sp.scale.setScalar(0.28 + Math.random() * 0.2);
      this.scene.add(sp);
      this.active.push({
        kind: 'smoke', mesh: sp, life: 0, max: 0.65 + Math.random() * 0.35,
        vel: new THREE.Vector3(Math.cos(a) * (0.5 + Math.random() * 1.0), 0.5 + Math.random() * 0.9, Math.sin(a) * (0.5 + Math.random() * 1.0)),
        grow: 1.0 + Math.random() * 0.9,
      });
    }
    // 3) 충격파 링(수평) 1~2개
    for (let i = 0; i < 2; i++) {
      let ring = this.ringPool.pop();
      if (!ring) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        ring = new THREE.Mesh(this.ringGeo, mat);
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 25;
      }
      ring.material.opacity = 0.62;
      ring.position.copy(p);
      ring.rotation.set(i === 0 ? -Math.PI / 2 : 0, 0, 0);
      ring.scale.setScalar(0.35);
      ring.visible = true;
      this.scene.add(ring);
      this.active.push({ kind: 'ring', mesh: ring, life: 0, max: 0.4, startScale: 0.3, endScale: i === 0 ? 1.45 : 1.9, axis: i === 0 ? 'h' : 'v' });
    }
    // 4) 섬광 스프라이트
    let flash = this.flashPool.pop();
    if (!flash) {
      const mat = new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 1, color: 0xfff0c0, blending: THREE.AdditiveBlending });
      flash = new THREE.Sprite(mat);
      flash.renderOrder = 26;
    }
    flash.material.opacity = 0.7;
    flash.position.copy(p);
    flash.scale.setScalar(0.6);
    flash.visible = true;
    this.scene.add(flash);
    this.active.push({ kind: 'flash', mesh: flash, life: 0, max: 0.22 });
  }

  update(dt) {
    if (!this.active.length) return;
    const next = [];
    for (const a of this.active) {
      a.life += dt;
      const k = a.life / a.max;
      if (k >= 1) { this.recycle(a); continue; }
      if (a.kind === 'scrap') {
        a.vel.y -= 9.5 * dt;
        a.vel.x *= 0.985; a.vel.z *= 0.985;
        a.mesh.position.x += a.vel.x * dt;
        a.mesh.position.y += a.vel.y * dt;
        a.mesh.position.z += a.vel.z * dt;
        if (a.mesh.position.y < 0.03) { a.mesh.position.y = 0.03; a.vel.y = Math.abs(a.vel.y) * 0.25; a.vel.x *= 0.6; a.vel.z *= 0.6; }
        a.mesh.rotation.x += a.rot.x * dt; a.mesh.rotation.y += a.rot.y * dt; a.mesh.rotation.z += a.rot.z * dt;
        const sc = a.scale * (1 - Math.pow(k, 4));
        a.mesh.scale.setScalar(Math.max(0.001, sc));
      } else if (a.kind === 'smoke') {
        a.mesh.position.x += a.vel.x * dt;
        a.mesh.position.y += a.vel.y * dt;
        a.mesh.position.z += a.vel.z * dt;
        a.vel.multiplyScalar(1 - dt * 2.4);
        a.mesh.scale.setScalar(0.26 + k * a.grow * 0.95);
        a.mesh.material.opacity = 0.5 * (1 - k) * (0.4 + 0.6 * (1 - k));
      } else if (a.kind === 'ring') {
        const s = a.startScale + (a.endScale - a.startScale) * (1 - Math.pow(1 - k, 2.2));
        a.mesh.scale.setScalar(s);
        a.mesh.material.opacity = 0.62 * (1 - k);
      } else if (a.kind === 'flash') {
        a.mesh.scale.setScalar(0.45 + k * 0.85);
        a.mesh.material.opacity = 0.7 * (1 - k);
      }
      next.push(a);
    }
    this.active = next;
  }

  recycle(a) {
    this.scene.remove(a.mesh);
    a.mesh.visible = false;
    if (a.kind === 'smoke') this.smokePool.push(a.mesh);
    else if (a.kind === 'ring') this.ringPool.push(a.mesh);
    else if (a.kind === 'flash') this.flashPool.push(a.mesh);
  }

  activeCount() { return this.active.length; }

  // ---------- Web Audio "펑" 효과음 ----------
  ensureAudio() {
    if (this.audioCtx) return this.audioCtx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { this.audioCtx = new AC(); } catch (_) { this.audioCtx = null; }
    return this.audioCtx;
  }
  playPuff() {
    const ctx = this.ensureAudio();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      const t = ctx.currentTime;
      // 노이즈 버스트(밴드패스 스윕 1800→180Hz) — "펑!"
      const dur = 0.38;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const env = Math.pow(1 - i / data.length, 1.6);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(1900, t); bp.frequency.exponentialRampToValueAtTime(180, t + 0.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(t);
      // 저음 "움퍽" (사인 파 90→42Hz)
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(95, t); osc.frequency.exponentialRampToValueAtTime(42, t + 0.22);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(og).connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.28);
    } catch (_) {}
  }
}
