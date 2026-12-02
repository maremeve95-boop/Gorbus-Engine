// GE 3.4.0 — Gorbus Player: standalone runtime for exported native 2D/3D projects (no editor UI).
// Reuses the same engines as the editor: Three.js (render), Rapier (physics), luau-web (scripts).
// STATUS: written against the editor's real scene format, but it has NOT been executed in the delivery environment
// (three/rapier/luau-web could not be installed there). Run `npm run test:player` after `npm install && npm run build`.
// Supported Gorbus.* subset is listed in SUPPORTED_API; any other call logs a clear "not supported" message.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const PLAYER_VERSION = '3.4.0';
export const SUPPORTED_API = ['log', 'getTime', 'getPosition', 'setPosition', 'move', 'setScale', 'setColor', 'setVelocity', 'setHorizontalVelocity', 'applyImpulse', 'getSceneObjectCount', 'isKeyDown', 'isKeyJustPressed', 'destroyObject', 'setObjectVisible', 'setCameraPosition', 'showGameMessage'];
const DOCUMENTED = ['clearGameHUD', 'controlCharacter', 'createEntity', 'createObject', 'find', 'firstPersonStart', 'firstPersonStop', 'firstPersonUpdate', 'getMouseDelta', 'getObjectPosition', 'getObjectRotation', 'getObjectScale', 'getPerformanceStatsJSON', 'getSpawnPosition', 'hasRigidbody', 'htmlIsRunning', 'htmlPollEventsJSON', 'htmlSend', 'isMouseButtonDown', 'isMouseButtonJustPressed', 'lockMouse', 'raycast', 'setCameraMode', 'setGameHUD', 'setKeyframe', 'setMoverSpeed', 'setProfilerVisible', 'showWebPreview'];

const $ = (id) => document.getElementById(id);
const base = (window.GORBUS_PLAYER_CONFIG?.base) || './';
const fail = (message, detail) => { const boot = $('gorbus-player-boot'); if (boot) { boot.hidden = false; boot.innerHTML = ''; const box = document.createElement('div'); box.style.cssText = 'max-width:520px;padding:20px'; const h = document.createElement('strong'); h.textContent = 'No se pudo iniciar el juego'; const p = document.createElement('p'); p.textContent = message; box.append(h, p); if (detail) { const c = document.createElement('code'); c.textContent = String(detail); c.style.cssText = 'display:block;opacity:.7;font-size:11px;word-break:break-word'; box.append(c); } boot.append(box); } console.error('[Gorbus Player]', message, detail || ''); };

function checkSupport() {
  const c = document.createElement('canvas'); if (!(c.getContext('webgl2') || c.getContext('webgl'))) throw new Error('Este dispositivo o navegador no admite WebGL, necesario para ejecutar el juego.');
  if (typeof WebAssembly !== 'object') throw new Error('Este dispositivo o navegador no admite WebAssembly, necesario para la física y los scripts.');
}
const getJSON = async (url) => { const r = await fetch(new URL(url, document.baseURI)); if (!r.ok) throw new Error(`No se pudo cargar ${url} (HTTP ${r.status}).`); return r.json(); };
const getText = async (url) => { const r = await fetch(new URL(url, document.baseURI)); if (!r.ok) throw new Error(`No se pudo cargar ${url} (HTTP ${r.status}).`); return r.text(); };

async function main() {
  checkSupport();
  const cfg = window.GORBUS_PLAYER_CONFIG || { project: './game/project.json' };
  const project = await getJSON(cfg.project); const gameBase = new URL('.', new URL(cfg.project, document.baseURI)).href;
  const scene3 = await getJSON(gameBase + project.scene);
  const scripts = {}; await Promise.all((project.scripts || []).map(async (p) => { scripts[p] = await getText(gameBase + 'scripts/' + p); }));
  const is2d = project.mode === '2d';
  const root = $('gorbus-player-root'); const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; root.append(renderer.domElement); renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x87b6e6); scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1)); const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(8, 14, 6); scene.add(sun);
  let camera; const aspect = () => innerWidth / Math.max(1, innerHeight);
  if (is2d) { camera = new THREE.OrthographicCamera(-8 * aspect(), 8 * aspect(), 8, -8, 0.1, 200); camera.position.set(0, 0, 30); } else { camera = new THREE.PerspectiveCamera(60, aspect(), 0.1, 1000); camera.position.set(0, 6, 12); camera.lookAt(0, 1, 0); }
  const resize = () => { renderer.setSize(innerWidth, innerHeight, false); if (is2d) { camera.left = -8 * aspect(); camera.right = 8 * aspect(); camera.top = 8; camera.bottom = -8; } else camera.aspect = aspect(); camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); addEventListener('orientationchange', resize); resize();

  // ---- scene objects
  const byName = new Map(); const bodies = new Map(); const gltf = new GLTFLoader();
  const geometry = { CUBE: () => new THREE.BoxGeometry(1, 1, 1), SPHERE: () => new THREE.SphereGeometry(0.5, 24, 16), CAPSULE: () => new THREE.CapsuleGeometry(0.5, 1, 8, 16) };
  for (const o of scene3.objects) {
    let node;
    if (o.type === 'POINT LIGHT') { node = new THREE.PointLight(new THREE.Color(o.color || '#ffffff'), 30, 30); }
    else if (o.kind === 'MODEL' && o.modelUrl) { node = new THREE.Group(); try { const g = await gltf.loadAsync(new URL(o.modelUrl, gameBase).href); node.add(g.scene); } catch (e) { throw new Error(`No se pudo cargar el modelo «${o.name}» (${o.modelUrl}).`); } }
    else if (geometry[o.type]) node = new THREE.Mesh(geometry[o.type](), new THREE.MeshStandardMaterial({ color: new THREE.Color(o.color || '#8b78ff'), roughness: o.roughness ?? 0.55, metalness: 0.08 }));
    else node = new THREE.Group();
    node.name = o.name; node.position.fromArray(o.position || [0, 0, 0]); node.rotation.set(...(o.rotation || [0, 0, 0])); node.scale.fromArray(o.scale || [1, 1, 1]); node.visible = o.visible !== false; node.userData.def = o; scene.add(node); byName.set(o.name, node);
  }
  // ---- physics (Rapier)
  const RAPIER = (await import('@dimforge/rapier3d-compat')).default; await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  for (const [name, node] of byName) {
    const p = node.userData.def.physics; if (!p) continue;
    const desc = (p.type === 'dynamic' ? RAPIER.RigidBodyDesc.dynamic() : p.type === 'kinematic' ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.fixed()).setTranslation(node.position.x, node.position.y, node.position.z).setRotation({ x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w });
    const body = world.createRigidBody(desc); const s = node.scale; const t = node.userData.def.type;
    let col = t === 'SPHERE' ? RAPIER.ColliderDesc.ball(0.5 * s.x) : t === 'CAPSULE' ? RAPIER.ColliderDesc.capsule(0.5 * s.y, 0.5 * s.x) : RAPIER.ColliderDesc.cuboid(0.5 * s.x, 0.5 * s.y, 0.5 * s.z);
    col = col.setFriction(p.friction ?? 0.7).setRestitution(p.restitution ?? 0.15).setSensor(Boolean(p.isSensor)); world.createCollider(col, body); bodies.set(name, body);
  }
  // ---- input (keyboard + on-screen touch controls)
  const down = new Set(), pressed = new Set(); const keyName = (e) => (e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key);
  addEventListener('keydown', (e) => { const k = keyName(e); if (!down.has(k)) pressed.add(k); down.add(k); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault(); });
  addEventListener('keyup', (e) => down.delete(keyName(e))); addEventListener('blur', () => down.clear());
  if (project.settings?.touchControls !== false && matchMedia('(pointer:coarse)').matches) {
    const pad = document.createElement('div'); pad.style.cssText = 'position:fixed;left:max(14px,env(safe-area-inset-left));bottom:max(14px,env(safe-area-inset-bottom));display:grid;grid-template:repeat(3,52px)/repeat(3,52px);gap:6px;opacity:.65;z-index:5';
    const mk = (k, label, r, c) => { const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-label', k); b.style.cssText = `grid-area:${r}/${c};border:0;border-radius:12px;background:#ffffff33;color:#fff;font:700 18px system-ui;touch-action:none`; const on = (e) => { e.preventDefault(); if (!down.has(k)) pressed.add(k); down.add(k); }; const off = (e) => { e.preventDefault(); down.delete(k); }; b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off); pad.append(b); };
    mk('W', '▲', 1, 2); mk('A', '◀', 2, 1); mk('S', '▼', 3, 2); mk('D', '▶', 2, 3); document.body.append(pad);
    const jump = document.createElement('button'); jump.textContent = 'SALTO'; jump.style.cssText = 'position:fixed;right:max(18px,env(safe-area-inset-right));bottom:max(24px,env(safe-area-inset-bottom));width:86px;height:86px;border:0;border-radius:50%;background:#ffffff33;color:#fff;font:700 12px system-ui;opacity:.65;touch-action:none;z-index:5'; jump.addEventListener('pointerdown', (e) => { e.preventDefault(); pressed.add('Space'); down.add('Space'); }); jump.addEventListener('pointerup', () => down.delete('Space')); document.body.append(jump);
  }
  // ---- Luau bridge (subset of the editor's Gorbus API)
  const t0 = performance.now(); const log = (...a) => console.log('[Luau]', ...a);
  const get = (n) => byName.get(String(n)); const vec = (v) => ({ 1: v.x, 2: v.y, 3: v.z, x: v.x, y: v.y, z: v.z });
  const bridge = {
    log: (...a) => log(...a), getTime: () => (performance.now() - t0) / 1000, getSceneObjectCount: () => byName.size,
    getPosition: (n) => { const o = get(n); return o ? vec(o.position) : undefined; },
    setPosition: (n, x, y, z) => { const o = get(n); if (!o) return; o.position.set(x, y, z); bodies.get(String(n))?.setTranslation({ x, y, z }, true); },
    move: (n, dx, dy, dz) => { const o = get(n); if (o) bridge.setPosition(n, o.position.x + dx, o.position.y + dy, o.position.z + dz); },
    setScale: (n, x, y, z) => get(n)?.scale.set(x, y, z), setColor: (n, c) => { const m = get(n)?.material; if (m?.color) m.color.set(c); },
    setVelocity: (n, x, y, z) => bodies.get(String(n))?.setLinvel({ x, y, z }, true),
    setHorizontalVelocity: (n, x, z) => { const b = bodies.get(String(n)); if (b) b.setLinvel({ x, y: b.linvel().y, z }, true); },
    applyImpulse: (n, x, y, z) => bodies.get(String(n))?.applyImpulse({ x, y, z }, true),
    isKeyDown: (k) => down.has(String(k).length === 1 ? String(k).toUpperCase() : String(k)), isKeyJustPressed: (k) => pressed.has(String(k).length === 1 ? String(k).toUpperCase() : String(k)),
    destroyObject: (n) => { const o = get(n); if (!o) return; scene.remove(o); byName.delete(String(n)); const b = bodies.get(String(n)); if (b) { world.removeRigidBody(b); bodies.delete(String(n)); } },
    setObjectVisible: (n, v) => { const o = get(n); if (o) o.visible = Boolean(v); },
    setCameraPosition: (x, y, z, lx, ly, lz) => { camera.position.set(x, y, z); if (lx !== undefined) camera.lookAt(lx, ly, lz); },
    showGameMessage: (text) => { let m = $('gp-msg'); if (!m) { m = document.createElement('div'); m.id = 'gp-msg'; m.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:10px;background:#000a;color:#fff;font:600 14px system-ui;z-index:6'; document.body.append(m); } m.textContent = String(text); clearTimeout(m._t); m._t = setTimeout(() => m.remove(), 3000); },
  };
  for (const name of DOCUMENTED) bridge[name] = () => { console.error(`[Gorbus Player ${PLAYER_VERSION}] Gorbus.${name}() todavía no está soportada en el reproductor exportado.`); };
  // ---- scripts
  const { LuauState } = await import('luau-web'); const instances = [];
  const mkState = async (label, source, path) => { const st = await LuauState.createAsync({ Gorbus: bridge, print: (...v) => log(label, ...v.map(String)) }); const chunk = st.loadstring(source, path, true); if (typeof chunk !== 'function') throw new Error(`${path}: ${String(chunk || 'error de compilación Luau')}`); await chunk(); const fn = (n) => { const v = st.env?.global?.get?.(n); return typeof v === 'function' ? v : null; }; return { st, start: fn('onStart'), update: fn('onUpdate'), stop: fn('onStop') }; };
  if (scripts['main.luau']?.trim()) instances.push(await mkState('main', scripts['main.luau'], 'main.luau'));
  for (const [name, node] of byName) { const sp = node.userData.def.scriptPath; if (sp && scripts[sp]?.trim()) instances.push(await mkState(name, scripts[sp], sp)); }
  for (const i of instances) if (i.start) await i.start();
  // ---- loop: fixed physics step (stable) + variable render
  $('gorbus-player-boot')?.setAttribute('hidden', ''); if (project.settings?.fullscreen) addEventListener('pointerdown', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); }, { once: true });
  const STEP = 1 / 60; let acc = 0, last = performance.now();
  const frame = async (now) => {
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    while (acc >= STEP) { world.timestep = STEP; world.step(); acc -= STEP; for (const i of instances) if (i.update) { try { await i.update(STEP); } catch (e) { console.error('[Luau]', e); i.update = null; } } pressed.clear(); }
    for (const [name, body] of bodies) { const n = byName.get(name); if (!n) continue; const t = body.translation(), r = body.rotation(); if (body.bodyType() !== RAPIER.RigidBodyType.Fixed) { n.position.set(t.x, t.y, t.z); n.quaternion.set(r.x, r.y, r.z, r.w); } }
    renderer.render(scene, camera); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.GorbusPlayer = { version: PLAYER_VERSION, scene, camera, world, bodies, byName, bridge, SUPPORTED_API, ready: true };
}
main().catch((error) => fail(error?.message || String(error), error?.stack));
