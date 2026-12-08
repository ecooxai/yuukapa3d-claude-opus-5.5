// Entry: renderer (WebGPU preferred, WebGL only on explicit user choice), scene, camera controls, modes, test hooks.
import * as THREE from 'three/webgpu';
import { vec3, mix, screenUV, smoothstep, float, uniform, uv, length, vec2 } from 'three/tsl';
import { loadCharacter } from './char.js';
import { Rig } from './rig.js';
import { U } from './toon.js';
import { BUILD } from './build.js';

const MODEL_NAME = 'Claude Opus 5.5';
const qs = new URLSearchParams(location.search);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('yk3d.' + k); localStorage.setItem('yk3d.' + k, v); } catch { return null; } };
export const PRESETS = {
  default: [900, 1200], '480': [854, 480], '1280': [1280, 720], '1080': [1920, 1080], '2k': [2560, 1440], '4k': [3840, 2160],
};
const settings = {
  backend: qs.get('backend') || store('backend') || 'webgpu',
  preset: qs.get('res') || store('res') || 'default',
  orient: qs.get('orient') || store('orient') || 'portrait',
  mode: qs.get('mode') || 'walk',
  manual: qs.has('manual'),
  ui: !qs.has('noui'),
};
function renderSize() {
  if (/^\d+x\d+$/.test(settings.preset)) return settings.preset.split('x').map(Number);
  let [w, h] = PRESETS[settings.preset] || PRESETS.default;
  if (settings.preset === 'default') return [w, h];
  if ((settings.orient === 'portrait') !== (h > w)) [w, h] = [h, w];
  return [w, h];
}

const $ = (s) => document.querySelector(s);
const canvas = $('#view');
let renderer, scene, camera, ch, rig, light, label, ctrl;
const clock = { last: performance.now() };

function prompt(msg, actions) {
  const el = $('#prompt'); el.hidden = false; el.querySelector('.msg').textContent = msg;
  const box = el.querySelector('.act'); box.innerHTML = '';
  for (const [txt, fn] of actions) { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; box.appendChild(b); }
}
function switchBackend(b) { store('backend', b); const u = new URL(location.href); u.searchParams.set('backend', b); location.href = u.toString(); }

async function makeRenderer() {
  const wantGPU = settings.backend === 'webgpu';
  if (wantGPU && !navigator.gpu) throw new Error('navigator.gpu is not available in this browser');
  if (wantGPU) { const ad = await navigator.gpu.requestAdapter(); if (!ad) throw new Error('No WebGPU adapter found'); }
  const r = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: !wantGPU, alpha: false });
  await r.init();
  if (wantGPU && !r.backend.isWebGPUBackend) throw new Error('WebGPU backend failed to initialise');
  return r;
}

function applySize() {
  const [w, h] = renderSize();
  renderer.setPixelRatio(1); renderer.setSize(w, h, false);
  const half = window.innerWidth < 900;
  canvas.style.width = (half ? w / 2 : w) + 'px'; canvas.style.height = (half ? h / 2 : h) + 'px';
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ orbit controller (homemade)
class Orbit {
  constructor(cam, el) {
    this.cam = cam; this.target = new THREE.Vector3(0, 0.86, 0); this.yaw = 0.0; this.pitch = 0.05; this.dist = 3.9; this.pan = new THREE.Vector3();
    this.auto = 0; let drag = null;
    el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, b: e.button }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.b === 0 && !e.shiftKey) { this.yaw -= dx * 0.008; this.pitch = Math.min(1.3, Math.max(-0.5, this.pitch + dy * 0.006)); }
      else { const r = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), u = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1); this.pan.addScaledVector(r, -dx * this.dist * 0.0012).addScaledVector(u, dy * this.dist * 0.0012); }
    });
    el.addEventListener('pointerup', () => { drag = null; });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = Math.min(12, Math.max(0.6, this.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
  }
  update(dt, follow) {
    this.yaw += this.auto * dt;
    const t = this.target.clone().add(this.pan); if (follow) t.add(follow);
    const cp = Math.cos(this.pitch);
    this.cam.position.set(t.x + this.dist * cp * Math.sin(this.yaw), t.y + this.dist * Math.sin(this.pitch), t.z + this.dist * cp * Math.cos(this.yaw));
    this.cam.lookAt(t);
  }
}

// ------------------------------------------------------------------ label above the head
function makeLabel(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const g = c.getContext('2d');
  g.font = '600 92px "Segoe UI", "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = 'rgba(40,60,110,0.85)'; g.strokeText(text, 512, 84);
  g.fillStyle = '#ffffff'; g.fillText(text, 512, 84);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteNodeMaterial({ map: t, transparent: true, depthWrite: false });
  const s = new THREE.Sprite(m); s.scale.set(0.62, 0.62 * 160 / 1024, 1); s.renderOrder = 10; return s;
}

// ------------------------------------------------------------------ walk path
const PATH_R = 2.4;
function pathAt(s) { // s = distance travelled
  const a = s / PATH_R; return { pos: new THREE.Vector3(PATH_R * Math.sin(a), 0, PATH_R * Math.cos(a) - PATH_R), yaw: a + Math.PI / 2 };
}
let travelled = 0;

const VIEWS = { front: [0, 0.04], left: [Math.PI / 2, 0.04], right: [-Math.PI / 2, 0.04], back: [Math.PI, 0.04], q34: [0.6, 0.1], q34r: [-0.6, 0.1], top: [0.3, 0.6], face: [0, 0.02] };
function setView(name) {
  const v = VIEWS[name] || VIEWS.front; ctrl.yaw = v[0] + (settings.mode === 'walk' ? ch.root.rotation.y : 0); ctrl.pitch = v[1]; ctrl.pan.set(0, 0, 0);
  if (name === 'face') { ctrl.dist = 1.0; ctrl.target.set(0, 1.43, 0); } else { ctrl.dist = 3.9; ctrl.target.set(0, 0.84, 0); }
}
function setMode(m) {
  settings.mode = m; rig.walking = m !== 'pose';
  if (m !== 'walk') { ch.root.position.set(0, 0, 0); ch.root.rotation.set(0, 0, 0); }
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  hairReset = true;
}
let hairReset = true;

function tick(dt) {
  if (settings.mode === 'walk') {
    travelled += dt * rig.speed * rig.walkW; const p = pathAt(travelled);
    ch.root.position.copy(p.pos); ch.root.rotation.y = p.yaw;
  }
  ch.root.updateMatrixWorld(true);
  rig.update(dt);
  ch.root.updateMatrixWorld(true);
  if (hairReset) { ch.hair.sim.reset(ch.root); hairReset = false; } else ch.hair.sim.step(dt, ch.root);
  ch.root.updateMatrixWorld(true);
  const hp = ch.bones.head.localToWorld(new THREE.Vector3(0, 0.375, -0.03));
  label.position.copy(hp);
  const follow = settings.mode === 'walk' ? ch.root.position.clone() : null;
  if (follow) { const dy = ch.root.rotation.y - (ctrl._lastYaw ?? ch.root.rotation.y); ctrl.yaw += dy; ctrl._lastYaw = ch.root.rotation.y; }
  ctrl.update(dt, follow);
  const c = follow || new THREE.Vector3();
  light.position.copy(c).addScaledVector(U.lightDir.value, 6); light.target.position.copy(c); light.target.updateMatrixWorld();
}
function frame() {
  const now = performance.now(); const dt = Math.min((now - clock.last) / 1000, 0.05); clock.last = now;
  tick(dt); renderer.render(scene, camera); fps(dt);
}
let fpsAcc = 0, fpsN = 0;
function fps(dt) { fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { const el = $('#fps'); if (el) el.textContent = `${(fpsN / fpsAcc).toFixed(0)} fps`; fpsAcc = 0; fpsN = 0; } }

function buildUI() {
  $('#badge').textContent = `iteration ${BUILD.iter} · score ${BUILD.score}/100`;
  const be = $('#backend'), rs = $('#res'), or = $('#orient');
  be.value = settings.backend; rs.value = /x/.test(settings.preset) ? 'default' : settings.preset; or.value = settings.orient;
  be.onchange = () => switchBackend(be.value);
  rs.onchange = () => { settings.preset = rs.value; store('res', rs.value); applySize(); };
  or.onchange = () => { settings.orient = or.value; store('orient', or.value); applySize(); };
  document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $('#spin').onclick = (e) => { ctrl.auto = ctrl.auto ? 0 : 0.5; e.target.classList.toggle('on', !!ctrl.auto); };
  $('#toggle').onclick = () => $('#panel').classList.toggle('closed');
  $('#backendName').textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  if (!settings.ui) document.body.classList.add('noui');
  window.addEventListener('resize', applySize);
}

async function main() {
  try { renderer = await makeRenderer(); }
  catch (e) {
    console.error(e);
    prompt(`WebGPU could not start (${e.message}). Rendering is paused — switch to the WebGL 2 backend?`, [['Switch to WebGL', () => switchBackend('webgl')], ['Retry WebGPU', () => location.reload()]]);
    window.__error = String(e.message); return;
  }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  // light blue backdrop with a soft vertical gradient and vignette
  const top = new THREE.Color('#a9dcf6'), bot = new THREE.Color('#e3f5fd');
  const vig = length(screenUV.sub(vec2(0.5, 0.55))).mul(0.18);
  scene.backgroundNode = mix(vec3(bot.r, bot.g, bot.b), vec3(top.r, top.g, top.b), smoothstep(0.0, 1.0, screenUV.y.oneMinus())).sub(vig);
  camera = new THREE.PerspectiveCamera(28, 0.75, 0.05, 60);
  light = new THREE.DirectionalLight(0xffffff, 1); light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048); const sc = light.shadow.camera; sc.left = -1.3; sc.right = 1.3; sc.top = 1.3; sc.bottom = -1.3; sc.near = 1; sc.far = 14;
  light.shadow.bias = -0.0008; light.shadow.normalBias = 0.01; light.shadow.radius = 4;
  scene.add(light, light.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowNodeMaterial({ color: new THREE.Color('#4f79a8'), opacity: 0.32 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // faint floor disc to ground the character
  const discM = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  discM.colorNode = vec3(0.55, 0.75, 0.9); discM.opacityNode = smoothstep(0.5, 0.2, length(uv().sub(0.5))).mul(0.25);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), discM); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.001;

  ch = await loadCharacter('./assets/');
  scene.add(ch.root); ch.root.add(disc);
  rig = new Rig(ch);
  label = makeLabel(MODEL_NAME); scene.add(label);
  ctrl = new Orbit(camera, canvas);
  applySize(); buildUI(); setMode(settings.mode); setView(qs.get('view') || 'front');
  if (settings.mode === 'walk') { tick(0); ctrl._lastYaw = ch.root.rotation.y; setView(qs.get('view') || 'q34'); }

  // ---- test hooks
  window.__setView = (n, o = {}) => { setView(n); if (o.dist) ctrl.dist = o.dist; if (o.y) ctrl.target.y = o.y; if (o.yaw !== undefined) ctrl.yaw = o.yaw; if (o.pitch !== undefined) ctrl.pitch = o.pitch; };
  window.__mode = setMode;
  window.__pose = (phase) => { setMode('pose'); rig.posePhase = phase; rig.phase = phase; rig.walkW = 0; rig.blinkT = 1e9; rig.blinkV = 0; };
  window.__phase = (phase) => { rig.phase = phase; };
  window.__step = (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) tick(dt); };
  window.__render = () => { renderer.render(scene, camera); return true; };
  window.__info = () => ({ backend: renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl', size: renderSize(), tris: renderer.info.render.triangles, calls: renderer.info.render.drawCalls });
  window.__three = { THREE, scene, camera, ch, rig, renderer };
  if (!settings.manual) renderer.setAnimationLoop(frame);
  else { tick(0); renderer.render(scene, camera); }
  window.__ready = true;
}
main();
