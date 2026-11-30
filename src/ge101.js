import './ge101.css';

const byId = id => document.getElementById(id);
const engine = window.GorbusEngine;
if (!engine) {
  console.error('GE 1.0.4: GorbusEngine core API is unavailable.');
} else {
  const { THREE } = engine;
  const state = {
    snap: false,
    snapStep: 1,
    history: [],
    future: [],
    restoring: false,
    maxHistory: 40,
    cameraMode: 'orbit',
    followTarget: null,
    cameraOffset: new THREE.Vector3(5, 3.2, 6),
    cameraYaw: 0,
    cameraPitch: -0.12,
    userOrbiting: false,
    pointerLocked: false,
    mouseDeltaX: 0,
    mouseDeltaY: 0,
    mouseLockRequested: false,
    pointerLockPrompt: null,
    prePlayCamera: null,
    gameCameraObject: null,
    transition: null,
    composer: null,
    bloom: null,
    postProcessingLoading: null,
    lastHistoryKey: ''
  };

  const svg = (name) => {
    const paths = {
      undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 0 14h-2"/>',
      redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9h-9a7 7 0 0 0 0 14h2"/>',
      snap: '<path d="M4 4h6v6H4zM14 14h6v6h-6z"/><path d="M14 4h6M17 4v6M4 14v6h6M4 17h6"/>',
      camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
      bloom: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M4.9 4.9l3.5 3.5m7.2 7.2 3.5 3.5m0-14.2-3.5 3.5m-7.2 7.2-3.5 3.5"/><circle cx="12" cy="12" r="3"/>',
      terrain: '<path d="m2 18 5-9 4 5 3-7 8 11H2Z"/><path d="M2 21h20"/>',
      trigger: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2"/><path d="M8 12h8m-4-4v8"/>',
      spawn: '<path d="M12 22s7-7 7-13a7 7 0 1 0-14 0c0 6 7 13 7 13Z"/><circle cx="12" cy="9" r="2.5"/>',
      mover: '<path d="M4 12h16m-5-5 5 5-5 5M8 5 3 12l5 7"/>',
      water: '<path d="M2 9c2-2 4-2 6 0s4 2 6 0 4-2 8 0M2 16c2-2 4-2 6 0s4 2 6 0 4-2 8 0"/>',
      coin: '<circle cx="12" cy="12" r="9"/><path d="M15 8.5c-.8-.8-1.8-1.2-3-1.2-1.7 0-3 1-3 2.4s1.1 2 3 2.4 3 1 3 2.4-1.3 2.4-3 2.4c-1.2 0-2.3-.4-3-1.2M12 5.5v13"/>',
      door: '<path d="M5 21V3h14v18M9 21V7l6-1v15"/><circle cx="13" cy="14" r=".7"/>',
      fall: '<path d="M12 3v13m-5-5 5 5 5-5M4 21h16"/>',
      terrain: '<path d="m2 18 5-9 4 5 3-7 8 11H2Z"/>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || paths.snap) + '</svg>';
  };

  function recordHistory(label = 'Cambio') {
    if (state.restoring || engine.isPlaying) return;
    const scene = engine.serializeScene();
    const key = JSON.stringify(scene);
    if (key === state.lastHistoryKey) return;
    state.history.push({ label, scene });
    if (state.history.length > state.maxHistory) state.history.shift();
    state.future.length = 0;
    state.lastHistoryKey = key;
    updateHistoryButtons();
  }

  function restoreHistory(stack, other, label) {
    if (engine.isPlaying || !stack.length) return;
    const current = engine.serializeScene();
    const entry = stack.pop();
    other.push({ label: 'Estado actual', scene: current });
    state.restoring = true;
    try {
      engine.loadSceneData(entry.scene);
      engine.markDirty();
      state.lastHistoryKey = JSON.stringify(engine.serializeScene());
      engine.log(label + ': ' + entry.label, 'success');
    } catch (error) {
      engine.log('No se pudo restaurar el historial: ' + (error?.message || error), 'error');
    } finally {
      state.restoring = false;
      updateHistoryButtons();
    }
  }

  function updateHistoryButtons() {
    const undo = document.querySelector('[data-ge101-action="undo"]');
    const redo = document.querySelector('[data-ge101-action="redo"]');
    if (undo) undo.disabled = !state.history.length || engine.isPlaying;
    if (redo) redo.disabled = !state.future.length || engine.isPlaying;
    if (undo) undo.title = state.history.length ? 'Deshacer: ' + state.history[state.history.length - 1].label : 'Nada que deshacer';
    if (redo) redo.title = state.future.length ? 'Rehacer' : 'Nada que rehacer';
  }

  function undo() { restoreHistory(state.history, state.future, 'Deshecho'); }
  function redo() { restoreHistory(state.future, state.history, 'Rehecho'); }

  function round(value, step) { return Math.round(value / step) * step; }
  function applySnap() {
    const obj = engine.selected;
    if (!obj || !state.snap || engine.isPlaying) return;
    const step = state.snapStep;
    if (engine.currentTool === 'rotate') {
      const angle = THREE.MathUtils.degToRad(15);
      obj.rotation.set(round(obj.rotation.x, angle), round(obj.rotation.y, angle), round(obj.rotation.z, angle));
    } else if (engine.currentTool === 'scale') {
      obj.scale.set(Math.max(.05, round(obj.scale.x, .1)), Math.max(.05, round(obj.scale.y, .1)), Math.max(.05, round(obj.scale.z, .1)));
    } else {
      obj.position.set(round(obj.position.x, step), round(obj.position.y, step), round(obj.position.z, step));
    }
    engine.updateBodyTransform(obj);
    engine.updateInspectorValues();
    engine.updateReadout();
  }

  function setSnapEnabled(enabled, announce = true) {
    state.snap = Boolean(enabled); state.snapStep = 1;
    document.querySelectorAll('[data-ge101-action="snap"], .ge101-tool-magnet').forEach(button => {
      button.classList.toggle('active', state.snap);
      button.setAttribute('aria-pressed', String(state.snap));
    });
    if (announce) engine.toast(state.snap ? 'Ajuste magnético activo · mover 1 m · rotar 15°' : 'Ajuste magnético desactivado');
  }
  function installToolMagnets() {
    document.querySelectorAll('.tool-btn[data-tool="translate"], .tool-btn[data-tool="scale"], .tool-btn[data-tool="rotate"]').forEach(tool => {
      if (tool.nextElementSibling?.classList.contains('ge101-tool-magnet')) return;
      const magnet=document.createElement('button');magnet.type='button';magnet.className='ge101-tool-magnet';magnet.title='Ajuste magnético para '+(tool.dataset.tool==='translate'?'mover':tool.dataset.tool==='scale'?'escalar':'rotar');magnet.setAttribute('aria-label',magnet.title);magnet.setAttribute('aria-pressed',String(state.snap));magnet.innerHTML=svg('snap');magnet.classList.toggle('active',state.snap);
      magnet.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();setSnapEnabled(!state.snap);});
      tool.insertAdjacentElement('afterend',magnet);
    });
  }
  function makeBox(name, position, size, color, components = [], physics = null, opacity = 1) {
    const material = new THREE.MeshStandardMaterial({
      color, roughness: .72, metalness: .03,
      transparent: opacity < 1, opacity,
      depthWrite: opacity >= 1,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    mesh.userData.gorbusType = 'CUBE';
    mesh.userData.components = ['Mesh Filter', 'Mesh Renderer', ...components];
    mesh.userData.physics = physics ? { ...physics } : null;
    return engine.addEditable(mesh, engine.uniqueName(name), 'MESH', { components: mesh.userData.components });
  }

  function createTerrain() {
    const segments = 92;
    const width = 22;
    const geometry = new THREE.PlaneGeometry(width, width, segments, segments);
    const positions = geometry.attributes.position;
    const colors = [];
    const color = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i) / width;
      const z = positions.getY(i) / width;
      const ridge = Math.sin(x * 13.2 + Math.cos(z * 8.5)) * Math.cos(z * 11.4 - x * 5.1);
      const detail = Math.sin(x * 35.0) * Math.cos(z * 29.0) * .045;
      const broad = Math.sin(x * 5.7 + z * 3.1) * .35 + Math.cos(z * 6.3 - x * 2.4) * .27;
      const height = .8 + Math.max(-.65, (ridge * .9 + broad + detail) * 1.05);
      positions.setZ(i, height);
      const altitude = THREE.MathUtils.clamp((height - .15) / 1.8, 0, 1);
      if (altitude < .23) color.set('#53634d');
      else if (altitude < .58) color.set('#75815a');
      else if (altitude < .79) color.set('#77776c');
      else color.set('#b8c1c6');
      const variation = .88 + .12 * Math.sin(i * .17);
      colors.push(color.r * variation, color.g * variation, color.b * variation);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96, metalness: 0, flatShading: false });
    const terrain = new THREE.Mesh(geometry, material);
    const island = new THREE.Group();
    island.position.y = -.02;
    island.add(terrain);
    const rock = new THREE.Mesh(
      new THREE.CylinderGeometry(7.2, 9.3, 2.5, 64, 3, false),
      new THREE.MeshStandardMaterial({ color: '#514b46', roughness: .98, metalness: 0, flatShading: true })
    );
    rock.position.y = -.85;
    island.add(rock);
    island.userData.gorbusType = 'TERRAIN';
    island.userData.components = ['Mesh Filter', 'Mesh Renderer', 'Terrain Surface', 'Box Collider'];
    island.userData.prefabType = 'terrain';
    island.userData.physics = { type: 'fixed', friction: .92, restitution: .02 };
    const obj = engine.addEditable(island, engine.uniqueName('Island Terrain'), 'MESH', { components: island.userData.components });
    engine.selectObject(obj);
    engine.focusSelection();
    engine.markDirty();
    engine.log('Terreno procedural creado con colisión de malla triangular Rapier.', 'success');
    return obj;
  }

  function createPrefab(type) {
    let obj;
    switch (type) {
      case 'trigger-zone':
        obj = makeBox('Trigger Zone', [0, 1, 0], [3, 2, 3], '#7b6cff', ['Trigger Zone', 'Box Collider'], { type: 'fixed', isSensor: true, friction: .5, restitution: 0 }, .17);
        obj.userData.prefabType = 'trigger-zone';
        break;
      case 'spawn-point': {
        const group = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.TorusGeometry(.62, .055, 10, 44), new THREE.MeshStandardMaterial({ color: '#40d6c3', emissive: '#0b665c', emissiveIntensity: .5, metalness: .35, roughness: .4 }));
        ring.rotation.x = Math.PI / 2; ring.position.y = .05; group.add(ring);
        const marker = new THREE.Mesh(new THREE.ConeGeometry(.22, .7, 18), new THREE.MeshStandardMaterial({ color: '#8ef3e2', emissive: '#1b746a', emissiveIntensity: .65 }));
        marker.position.y = .55; group.add(marker);
        group.userData.gorbusType = 'SPAWN POINT'; group.userData.components = ['Spawn Point']; group.userData.prefabType = 'spawn-point';
        obj = engine.addEditable(group, engine.uniqueName('Spawn Point'), 'EMPTY', { components: group.userData.components });
        break;
      }
      case 'kinematic-mover':
        obj = makeBox('Kinematic Mover', [0, .6, 0], [3, .35, 2], '#5b9fc7', ['Kinematic Mover', 'Box Collider'], { type: 'kinematic', friction: .85, restitution: .02 });
        obj.userData.prefabType = 'kinematic-mover';
        obj.userData.waypoints = [[0, .6, 0], [5, .6, 0]];
        obj.userData.moverSpeed = 2;
        obj.userData.moverIndex = 1;
        break;
      case 'water-volume':
        obj = makeBox('Water Volume', [0, 1, 0], [5, 2, 5], '#279bc9', ['Water Volume', 'Box Collider'], { type: 'fixed', isSensor: true, water: true, friction: .1, restitution: 0 }, .23);
        obj.userData.prefabType = 'water-volume';
        break;
      case 'coin':
        obj = new THREE.Mesh(new THREE.TorusGeometry(.32, .105, 14, 32), new THREE.MeshStandardMaterial({ color: '#f3c75d', metalness: .78, roughness: .25, emissive: '#5e3a05', emissiveIntensity: .24 }));
        obj.position.set(0, 1, 0); obj.rotation.x = Math.PI / 2;
        obj.userData.gorbusType = 'COIN'; obj.userData.components = ['Mesh Filter', 'Mesh Renderer', 'Collectible', 'Sphere Collider'];
        obj.userData.physics = { type: 'fixed', isSensor: true, friction: .1, restitution: 0 };
        obj.userData.prefabType = 'coin';
        obj = engine.addEditable(obj, engine.uniqueName('Coin'), 'MESH', { components: obj.userData.components });
        break;
      case 'button-door': {
        const button = makeBox('Button', [0, .18, 0], [1.2, .36, 1.2], '#cf9b4d', ['Button', 'Trigger Zone', 'Box Collider'], { type: 'fixed', isSensor: true, friction: .3, restitution: 0 });
        button.userData.prefabType = 'button';
        button.userData.doorName = 'Door';
        const door = makeBox('Door', [0, 2, -4], [2, 4, .4], '#8c97ac', ['Door', 'Box Collider'], { type: 'fixed', friction: .7, restitution: .02 });
        door.userData.prefabType = 'door';
        button.userData.doorUuid = door.uuid;
        engine.selectObject(button);
        return button;
      }
      case 'falling-platform':
        obj = makeBox('Falling Platform', [0, 1, 0], [3, .4, 3], '#b77953', ['Falling Platform', 'Box Collider'], { type: 'fixed', friction: .75, restitution: .02 });
        obj.userData.prefabType = 'falling-platform';
        break;
      case 'terrain': return createTerrain();
      default: return null;
    }
    engine.selectObject(obj);
    engine.markDirty();
    return obj;
  }

  function getFollowObject() {
    const selected = engine.selected;
    if (selected && selected.isObject3D && selected.userData.prefabType !== 'spawn-point') return selected;
    return engine.editable.find(obj => ['player', 'character'].includes((obj.name || '').toLowerCase())) || engine.editable.find(obj => obj.isMesh);
  }

  function setCameraMode(mode, duration = .45) {
    const target = getFollowObject();
    if (!['orbit', 'third-person', 'top-down', 'first-person', 'game'].includes(mode)) return false;
    if (mode === 'game') {
      state.cameraMode = 'game'; state.followTarget = null; state.transition = null; state.userOrbiting = false;
      engine.orbit.enabled = false; engine.camera.up.set(0, 1, 0);
      document.querySelectorAll('[data-ge101-camera]').forEach(button => button.classList.remove('active'));
      return true;
    }
    state.cameraMode = mode;
    state.followTarget = target || null;
    const focus = target ? target.position.clone() : engine.orbit.target.clone();
    const presets = {
      orbit: { position: focus.clone().add(new THREE.Vector3(7, 6, 9)), look: focus },
      'third-person': { position: focus.clone().add(state.cameraOffset), look: focus.clone().add(new THREE.Vector3(0, 1.1, 0)) },
      'top-down': { position: focus.clone().add(new THREE.Vector3(0, 25, .001)), look: focus },
      'first-person': { position: focus.clone().add(new THREE.Vector3(0, 1.55, 0)), look: focus.clone().add(new THREE.Vector3(0, 1.55, -4)) }
    };
    const destination = presets[mode];
    state.transition = {
      fromPosition: engine.camera.position.clone(), toPosition: destination.position,
      fromTarget: engine.orbit.target.clone(), toTarget: destination.look.clone(),
      elapsed: 0, duration: Math.max(.05, Number(duration) || .45)
    };
    engine.orbit.enabled = mode === 'orbit' || mode === 'third-person';
    engine.camera.up.set(0, 1, 0);
    engine.orbit.minPolarAngle = mode === 'top-down' ? .001 : .05;
    engine.orbit.maxPolarAngle = mode === 'top-down' ? .02 : Math.PI * .48;
    if (mode === 'first-person') {
      const direction = new THREE.Vector3().subVectors(destination.look, destination.position).normalize();
      state.cameraYaw = Math.atan2(direction.x, direction.z);
      state.cameraPitch = Math.asin(direction.y);
    }
    document.querySelectorAll('[data-ge101-camera]').forEach(button => button.classList.toggle('active', button.dataset.ge101Camera === mode));
    return true;
  }

  function transitionCamera(delta) {
    const t = state.transition;
    if (!t) return;
    t.elapsed += delta;
    const alpha = THREE.MathUtils.clamp(t.elapsed / t.duration, 0, 1);
    const eased = alpha * alpha * (3 - 2 * alpha);
    engine.camera.position.lerpVectors(t.fromPosition, t.toPosition, eased);
    engine.orbit.target.lerpVectors(t.fromTarget, t.toTarget, eased);
    engine.camera.lookAt(engine.orbit.target);
    if (alpha >= 1) {
      state.transition = null;
      if (state.cameraMode === 'cinematic') { state.cameraMode = 'orbit'; engine.orbit.enabled = true; }
    }
  }

  function updateMover(obj, dt) {
    const body = engine.physicsBodies.get(obj.uuid);
    const waypoints = obj.userData.waypoints;
    if (!body || !waypoints || waypoints.length < 2 || typeof body.setNextKinematicTranslation !== 'function') return;
    let index = Number(obj.userData.moverIndex || 0) % waypoints.length;
    const target = new THREE.Vector3(...waypoints[index]);
    const currentRapier = body.translation();
    const current = new THREE.Vector3(currentRapier.x, currentRapier.y, currentRapier.z);
    const offset = target.clone().sub(current);
    const distance = offset.length();
    const travel = Math.min(distance, Math.max(.01, Number(obj.userData.moverSpeed || 2)) * dt);
    const next = distance > .0001 ? current.clone().addScaledVector(offset, travel / distance) : target.clone();
    // Rapier derives the kinematic velocity from this next pose; contact friction carries riders naturally.
    body.setNextKinematicTranslation({ x: next.x, y: next.y, z: next.z });
    if (next.distanceTo(target) < .12) obj.userData.moverIndex = (index + 1) % waypoints.length;
  }

  function updatePrefabMotion(dt) {
    if (!engine.isPlaying || !engine.physicsWorld) return;
    for (const obj of engine.editable) {
      if (obj.userData.prefabType === 'kinematic-mover') updateMover(obj, dt);
      if (obj.userData.prefabType === 'trigger-zone' || obj.userData.prefabType === 'spawn-point') obj.visible = !engine.isPlaying;
      if (obj.userData.prefabType === 'coin' && obj.visible) obj.rotation.y += dt * 1.6;
    }
  }

  function handlePhysicsEvent(eventName, a, b, started) {
    const trigger = (a.userData.physics?.isSensor || ['trigger-zone', 'water-volume', 'button', 'coin'].includes(a.userData.prefabType)) ? a :
      ((b.userData.physics?.isSensor || ['trigger-zone', 'water-volume', 'button', 'coin'].includes(b.userData.prefabType)) ? b : null);
    const other = trigger === a ? b : (trigger === b ? a : null);
    if (started && trigger && other) {
      if (trigger.userData.prefabType === 'coin' && (engine.physicsBodies.get(other.uuid)?.isDynamic?.() || other.userData.physics?.type === 'dynamic')) {
        trigger.visible = false;
        const body = engine.physicsBodies.get(trigger.uuid);
        if (body && engine.physicsWorld) engine.physicsWorld.removeRigidBody(body);
        for (const [handle, owner] of engine.physicsColliderObjects || []) { if (owner === trigger) engine.physicsColliderObjects.delete(handle); }
        for (const [key, pair] of engine.activePhysicsPairs || []) { if (pair.a === trigger || pair.b === trigger) engine.activePhysicsPairs.delete(key); }
        engine.physicsBodies.delete(trigger.uuid);
        engine.log('Moneda recogida: ' + trigger.name, 'success');
      }
      if (trigger.userData.prefabType === 'button') {
        const door = engine.editable.find(item => item.uuid === trigger.userData.doorUuid || item.name === trigger.userData.doorName);
        if (door && !door.userData.isOpen) {
          door.userData.isOpen = true;
          door.position.y += 4.2;
          engine.updateBodyTransform(door);
          engine.log('Botón activado: puerta abierta.', 'success');
        }
      }
      if (trigger.userData.prefabType === 'falling-platform') {
        const body = engine.physicsBodies.get(trigger.uuid);
        if (body && window.GorbusEngine.RAPIER?.RigidBodyType?.Dynamic !== undefined) {
          body.setBodyType(window.GorbusEngine.RAPIER.RigidBodyType.Dynamic, true);
          trigger.userData.physics.type = 'dynamic';
        }
      }
    }
    if (started) {
      for (const candidate of [a, b]) {
        if (candidate?.userData.prefabType === 'falling-platform') {
          const other = candidate === a ? b : a;
          const otherBody = engine.physicsBodies.get(other?.uuid);
          const otherIsDynamic = Boolean(otherBody && (typeof otherBody.isDynamic === 'function' ? otherBody.isDynamic() : other.userData.physics?.type === 'dynamic'));
          const body = engine.physicsBodies.get(candidate.uuid);
          if (otherIsDynamic && body && engine.RAPIER?.RigidBodyType?.Dynamic !== undefined) {
            body.setBodyType(engine.RAPIER.RigidBodyType.Dynamic, true);
            body.wakeUp?.();
            candidate.userData.physics = { ...(candidate.userData.physics || {}), type: 'dynamic' };
          }
        }
      }
    }
    if (typeof engine.onPhysicsEvent === 'function') engine.onPhysicsEvent(eventName, a, b, started);
  }

  function cameraCollision(origin, destination, player) {
    const direction = new THREE.Vector3().subVectors(destination, origin);
    const distance = direction.length();
    if (distance < .01) return destination;
    direction.normalize();
    const cameraRay = new THREE.Raycaster(origin, direction, .05, distance);
    const obstacles = engine.editable.filter(obj => obj !== player && obj.visible && obj.userData.prefabType !== 'spawn-point');
    const hits = cameraRay.intersectObjects(obstacles, true);
    if (!hits.length) return destination;
    const hitDistance = Math.max(1.1, hits[0].distance - .22);
    return origin.clone().addScaledVector(direction, Math.min(distance, hitDistance));
  }

  function updateCamera(delta) {
    transitionCamera(delta);
    if (state.cameraMode === 'orbit' || state.cameraMode === 'cinematic' || state.cameraMode === 'game') return;
    const target = state.followTarget && engine.editable.includes(state.followTarget) ? state.followTarget : getFollowObject();
    if (!target) return;
    state.followTarget = target;
    const focus = target.position.clone();
    if (state.cameraMode === 'top-down') {
      const desired = focus.clone().add(new THREE.Vector3(0, 25, .001));
      engine.camera.position.lerp(desired, Math.min(1, delta * 7));
      engine.orbit.target.lerp(focus, Math.min(1, delta * 7));
      engine.camera.up.set(0, 0, -1);
      engine.camera.lookAt(engine.orbit.target);
      return;
    }
    if (state.cameraMode === 'third-person') {
      if (state.userOrbiting) return;
      const look = focus.clone().add(new THREE.Vector3(0, 1.15, 0));
      const desired = cameraCollision(look, focus.clone().add(state.cameraOffset), target);
      engine.camera.position.lerp(desired, Math.min(1, delta * 8));
      engine.orbit.target.lerp(look, Math.min(1, delta * 8));
      engine.camera.up.set(0, 1, 0);
      return;
    }
    if (state.cameraMode === 'first-person') {
      engine.orbit.enabled = false;
      const position = focus.clone().add(new THREE.Vector3(0, 1.55, 0));
      const direction = new THREE.Vector3(
        Math.sin(state.cameraYaw) * Math.cos(state.cameraPitch),
        Math.sin(state.cameraPitch),
        Math.cos(state.cameraYaw) * Math.cos(state.cameraPitch)
      );
      engine.camera.position.lerp(position, Math.min(1, delta * 12));
      engine.camera.lookAt(position.clone().add(direction));
    }
  }

  async function enableBloom(enabled) {
    if (!enabled) {
      if (state.composer) { state.composer.dispose(); state.composer = null; state.bloom = null; }
      engine.renderViewport = null;
      return;
    }
    if (state.postProcessingLoading) return state.postProcessingLoading;
    state.postProcessingLoading = (async () => {
      try {
        const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
          import('three/addons/postprocessing/EffectComposer.js'),
          import('three/addons/postprocessing/RenderPass.js'),
          import('three/addons/postprocessing/UnrealBloomPass.js'),
          import('three/addons/postprocessing/OutputPass.js')
        ]);
        state.composer = new EffectComposer(engine.renderer);
        state.composer.addPass(new RenderPass(engine.scene, engine.camera));
        state.bloom = new UnrealBloomPass(new THREE.Vector2(engine.viewport.clientWidth, engine.viewport.clientHeight), .42, .32, .86);
        state.composer.addPass(state.bloom);
        state.composer.addPass(new OutputPass());
        state.composer.setSize(engine.viewport.clientWidth, engine.viewport.clientHeight);
        engine.renderViewport = () => state.composer?.render();
        engine.log('Bloom activado. Para Chromebook se usa una intensidad moderada.', 'success');
      } catch (error) {
        engine.log('No se pudo activar Bloom: ' + (error?.message || error), 'error');
        document.querySelector('[data-ge101-action="bloom"]')?.classList.remove('active');
      } finally {
        state.postProcessingLoading = null;
      }
    })();
    return state.postProcessingLoading;
  }

  function resizePostProcessing() {
    if (state.composer && engine.viewport.clientWidth && engine.viewport.clientHeight) {
      state.composer.setSize(engine.viewport.clientWidth, engine.viewport.clientHeight);
    }
  }

  function makeButton(label, action, title, iconName) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ge101-action';
    button.dataset.ge101Action = action;
    button.title = title;
    button.innerHTML = svg(iconName) + '<span>' + label + '</span>';
    return button;
  }

  function addEditorControls() {
    const toolbar = document.querySelector('.toolbar');
    if (toolbar && !toolbar.querySelector('.ge101-edit-actions')) {
      const actions = document.createElement('div');
      actions.className = 'ge101-edit-actions';
      actions.append(
        makeButton('Deshacer', 'undo', 'Ctrl + Z', 'undo'),
        makeButton('Rehacer', 'redo', 'Ctrl + Y', 'redo'),
        makeButton('Snap', 'snap', 'Ajustar a cuadrícula', 'snap')
      );
      const play = toolbar.querySelector('.play-controls');
      toolbar.insertBefore(actions, play || toolbar.lastChild);
      actions.querySelector('[data-ge101-action="undo"]').addEventListener('click', undo);
      actions.querySelector('[data-ge101-action="redo"]').addEventListener('click', redo);
      actions.querySelector('[data-ge101-action="snap"]').addEventListener('click', () => setSnapEnabled(!state.snap));
    }

    const viewportTools = document.querySelector('.viewport-tools');
    if (viewportTools && !viewportTools.querySelector('.ge101-camera-tools')) {
      const cameras = document.createElement('div');
      cameras.className = 'ge101-camera-tools';
      cameras.innerHTML = '<button type="button" data-ge101-camera="orbit" class="active" title="Cámara libre">Libre</button>' +
        '<button type="button" data-ge101-camera="third-person" title="Tercera persona">3ª persona</button>' +
        '<button type="button" data-ge101-camera="top-down" title="Cenital">Cenital</button>' +
        '<button type="button" data-ge101-camera="first-person" title="Primera persona">1ª persona</button>';
      viewportTools.insertBefore(cameras, viewportTools.firstChild);
      cameras.querySelectorAll('button').forEach(button => button.addEventListener('click', () => setCameraMode(button.dataset.ge101Camera)));
    }

    if (toolbar && !toolbar.querySelector('[data-ge101-action="bloom"]')) {
      const button = makeButton('Bloom', 'bloom', 'Activar o desactivar Bloom', 'bloom');
      const view = toolbar.querySelector('#viewBtn');
      toolbar.insertBefore(button, view || null);
      button.addEventListener('click', () => {
        button.classList.toggle('active');
        enableBloom(button.classList.contains('active'));
      });
    }
  }

  function rearrangeWorkspace() {
    const workspace = document.querySelector('.workspace');
    const toolbox = document.querySelector('.toolbox-panel');
    const right = document.querySelector('.studio-right-panel');
    const explorer = document.querySelector('.explorer-pane');
    const project = byId('projectContent');
    if (!workspace || !toolbox || !right || !explorer || !project || workspace.dataset.ge101Layout === '1') return;

    const toolboxNodes = ['.toolbox-tabs', '.toolbox-search', '.toolbox-section-title', '.toolbox-grid', '.toolbox-empty'].map(selector => document.querySelector(selector)).filter(Boolean);
    const toolboxFoot = document.querySelector('.toolbox-foot');
    toolbox.replaceChildren(explorer);
    toolbox.classList.remove('toolbox-panel');
    toolbox.classList.add('ge101-hierarchy-panel');
    right.classList.add('ge101-inspector-panel');
    const heading = explorer.querySelector('.panel-heading strong');
    if (heading) heading.textContent = 'Hierarchy';

    const assetArea = document.createElement('section');
    assetArea.className = 'ge101-project-assets';
    assetArea.innerHTML = '<div class="ge101-assets-heading"><div><strong>Assets</strong><small>Objetos, prefabs y recursos del proyecto</small></div><span>GORBUS ENGINE</span></div>';
    toolboxNodes.forEach(node => assetArea.appendChild(node));
    const oldPreview = project.querySelector('.asset-inspector');
    if (oldPreview) oldPreview.hidden = true;
    const projectTree = project.querySelector('.project-tree');
    const projectActions = project.querySelector('.project-actions');
    if (projectTree) projectTree.classList.add('ge101-project-tree');
    project.appendChild(assetArea);
    if (projectActions) projectActions.classList.add('ge101-project-actions');
    if (toolboxFoot) toolboxFoot.remove();
    workspace.dataset.ge101Layout = '1';
    byId('sceneRootName').textContent = byId('projectName')?.textContent?.trim() || 'Scene';
  }

  function addPrefabToolbox() {
    const tabs = document.querySelector('.toolbox-tabs');
    const grid = byId('toolboxGrid');
    if (!tabs || !grid || grid.querySelector('[data-toolbox-prefab]')) return;
    const prefabsTab = document.createElement('button');
    prefabsTab.className = 'toolbox-tab';
    prefabsTab.dataset.toolboxFilter = 'prefabs';
    prefabsTab.textContent = 'Prefabs';
    tabs.appendChild(prefabsTab);
    const prefabs = [
      ['trigger-zone', 'Trigger Zone', 'trigger', 'Sensor'],
      ['spawn-point', 'Spawn Point', 'spawn', 'Start'],
      ['kinematic-mover', 'Kinematic Mover', 'mover', 'Mover'],
      ['water-volume', 'Water Volume', 'water', 'Fluid'],
      ['coin', 'Coin', 'coin', 'Collectible'],
      ['button-door', 'Button + Door', 'door', 'Interactivo'],
      ['falling-platform', 'Falling Platform', 'fall', 'Platform'],
      ['terrain', 'Terrain', 'terrain', 'Procedural']
    ];
    for (const [type, label, iconName, sub] of prefabs) {
      const button = document.createElement('button');
      button.className = 'toolbox-item';
      button.dataset.toolboxCategory = 'prefabs';
      button.dataset.toolboxLabel = label.toLowerCase();
      button.dataset.toolboxPrefab = type;
      button.innerHTML = '<span class="toolbox-preview ge101-prefab-preview">' + svg(iconName) + '</span><strong>' + label + '</strong><small>' + sub + '</small>';
      button.addEventListener('click', () => {
        recordHistory('Crear prefab');
        createPrefab(type);
      });
      grid.appendChild(button);
    }
    prefabsTab.addEventListener('click', () => {
      document.querySelectorAll('[data-toolbox-filter]').forEach(item => item.classList.toggle('active', item === prefabsTab));
      const search = byId('toolboxSearch');
      const query = search.value.trim().toLowerCase();
      let count = 0;
      document.querySelectorAll('.toolbox-item').forEach(item => {
        const show = item.dataset.toolboxCategory === 'prefabs' && (!query || item.dataset.toolboxLabel.includes(query));
        item.classList.toggle('hidden', !show); if (show) count++;
      });
      byId('toolboxItemCount').textContent = String(count);
      byId('toolboxEmpty').classList.toggle('hidden', count !== 0);
    });
  }

  function installAIEnhancement() {
    const suggestions = document.querySelector('.gorbus-ai-suggestions');
    if (!suggestions || suggestions.querySelector('[data-ge101-game-prompt]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.ge101GamePrompt = 'true';
    button.textContent = '✦ Construir juego completo';
    button.addEventListener('click', () => {
      const prompt = byId('gorbusAiPrompt');
      if (!prompt) return;
      prompt.value = 'Construye un prototipo de videojuego completo y jugable en GE 1.0.4. Antes de escribir, analiza la escena, los prefabs disponibles y main.luau. Entrega un plan breve y luego un main.luau completo con inicio, objetivo, controles, mecánicas, colisiones, feedback, victoria/derrota y reinicio. Usa exclusivamente la API real de Gorbus, incluyendo eventos de colisión y cámaras cuando proceda. No inventes APIs de Roblox ni sistemas ausentes. Mantén el alcance en un prototipo funcional, no pseudocódigo. Revisa sintaxis Luau y explica las limitaciones que deban probarse manualmente.';
      prompt.focus({ preventScroll: true });
    });
    suggestions.appendChild(button);
  }

  function ensurePointerLockPrompt() {
    if (state.pointerLockPrompt && state.pointerLockPrompt.isConnected) return state.pointerLockPrompt;
    const overlay = document.createElement('div'); overlay.className = 'ge101-pointer-lock-prompt'; overlay.hidden = true;
    const panel = document.createElement('div'); panel.className = 'ge101-pointer-lock-panel';
    const title = document.createElement('strong'); title.textContent = 'Capturar el ratón';
    const description = document.createElement('span'); description.textContent = 'Haz clic para permitir que la cámara del juego controle la mirada. Pulsa Esc para liberar el cursor.';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Capturar ratón';
    panel.append(title, description, button); overlay.appendChild(panel); document.body.appendChild(overlay); state.pointerLockPrompt = overlay;
    button.addEventListener('click', () => {
      try { const request = engine.renderer.domElement.requestPointerLock?.(); if (request && typeof request.catch === 'function') request.catch(() => { overlay.hidden = false; }); }
      catch (error) { overlay.hidden = false; engine.log('El navegador no ha permitido bloquear el ratón.', 'error'); }
    });
    return overlay;
  }
  function showPointerLockPrompt() { if (state.mouseLockRequested && engine.isPlaying) ensurePointerLockPrompt().hidden = false; }
  function hidePointerLockPrompt() { if (state.pointerLockPrompt) state.pointerLockPrompt.hidden = true; }
  function lockMouse(enabled) {
    state.mouseLockRequested = Boolean(enabled);
    if (!state.mouseLockRequested) {
      state.mouseDeltaX = 0; state.mouseDeltaY = 0; hidePointerLockPrompt();
      if (document.pointerLockElement === engine.renderer.domElement) document.exitPointerLock?.();
      return true;
    }
    if (!engine.isPlaying) { engine.toast('Activa Play antes de bloquear el ratón.'); return false; }
    if (state.cameraMode === 'orbit') { state.cameraMode = 'game'; engine.orbit.enabled = false; }
    if (state.pointerLocked) { hidePointerLockPrompt(); return true; }
    try {
      const request = engine.renderer.domElement.requestPointerLock?.();
      if (request && typeof request.catch === 'function') request.catch(() => showPointerLockPrompt());
      setTimeout(() => { if (!state.pointerLocked && state.mouseLockRequested) showPointerLockPrompt(); }, 350);
      return true;
    } catch (error) { showPointerLockPrompt(); return false; }
  }
  function consumeMouseDelta() {
    const delta = { x: state.mouseDeltaX, y: state.mouseDeltaY };
    state.mouseDeltaX = 0; state.mouseDeltaY = 0; return delta;
  }
  function setGameCameraPosition(x, y, z) {
    if (![x, y, z].every(Number.isFinite)) return false;
    state.cameraMode = 'game'; state.followTarget = null; state.transition = null; engine.orbit.enabled = false;
    engine.camera.position.set(x, y, z); engine.camera.updateMatrixWorld(); return true;
  }
  function setGameCameraRotation(x, y, z) {
    if (![x, y, z].every(Number.isFinite)) return false;
    state.cameraMode = 'game'; state.followTarget = null; state.transition = null; engine.orbit.enabled = false;
    engine.camera.rotation.order = 'YXZ'; engine.camera.rotation.set(x, y, z, 'YXZ'); engine.camera.updateMatrixWorld();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(engine.camera.quaternion); engine.orbit.target.copy(engine.camera.position).add(forward); return true;
  }
  function beginPlay() {
    if (!state.prePlayCamera) state.prePlayCamera = { position: engine.camera.position.clone(), quaternion: engine.camera.quaternion.clone(), target: engine.orbit.target.clone(), up: engine.camera.up.clone(), orbitEnabled: engine.orbit.enabled, mode: state.cameraMode };
    state.mouseDeltaX = 0; state.mouseDeltaY = 0; state.gameCameraObject = engine.editable.find(obj => (obj.userData.components || []).includes('Camera')) || null;
    if (state.gameCameraObject) {
      state.gameCameraObject.updateWorldMatrix(true, false);
      state.gameCameraObject.getWorldPosition(engine.camera.position); state.gameCameraObject.getWorldQuaternion(engine.camera.quaternion);
      state.cameraMode = 'game'; state.followTarget = null; state.transition = null; engine.orbit.enabled = false; engine.camera.updateMatrixWorld();
    } else { engine.orbit.enabled = state.cameraMode === 'orbit' || state.cameraMode === 'third-person'; }
    return true;
  }
  function endPlay() {
    lockMouse(false); state.gameCameraObject = null; state.mouseDeltaX = 0; state.mouseDeltaY = 0;
    const snapshot = state.prePlayCamera; state.prePlayCamera = null;
    if (snapshot) { engine.camera.position.copy(snapshot.position); engine.camera.quaternion.copy(snapshot.quaternion); engine.camera.up.copy(snapshot.up); engine.camera.updateMatrixWorld(); engine.orbit.target.copy(snapshot.target); engine.orbit.enabled = snapshot.orbitEnabled; state.cameraMode = snapshot.mode; }
    state.transition = null; state.followTarget = null; state.userOrbiting = false; return true;
  }
  function installKeybinds() {
    window.addEventListener('keydown', event => {
      const targetTag = document.activeElement?.tagName;
      const typing = targetTag === 'INPUT' || targetTag === 'TEXTAREA' || document.activeElement?.isContentEditable;
      if (typing) return;
      if (event.ctrlKey && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
      else if ((event.ctrlKey && event.key.toLowerCase() === 'y') || (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'z')) { event.preventDefault(); redo(); }
    });

    engine.transform.addEventListener('dragging-changed', event => {
      if (event.value) recordHistory('Transformar objeto');
    });

    engine.transform.addEventListener('objectChange', applySnap);

    engine.renderer.domElement.addEventListener('pointerdown', () => {
      if (state.cameraMode === 'first-person' && engine.isPlaying) lockMouse(true);
      if (state.cameraMode === 'third-person') state.userOrbiting = true;
    });
    window.addEventListener('pointerup', () => {
      if (state.userOrbiting && state.cameraMode === 'third-person') {
        const target = state.followTarget || getFollowObject();
        if (target) state.cameraOffset.copy(engine.camera.position).sub(target.position);
      }
      state.userOrbiting = false;
    });
    document.addEventListener('pointerlockchange', () => {
      state.pointerLocked = document.pointerLockElement === engine.renderer.domElement;
      if (state.pointerLocked) { state.mouseDeltaX = 0; state.mouseDeltaY = 0; hidePointerLockPrompt(); }
      else if (state.mouseLockRequested && engine.isPlaying) showPointerLockPrompt();
    });
    document.addEventListener('pointerlockerror', () => { if (state.mouseLockRequested) showPointerLockPrompt(); });
    document.addEventListener('mousemove', event => {
      if (!state.pointerLocked) return;
      state.mouseDeltaX += Number(event.movementX) || 0; state.mouseDeltaY += Number(event.movementY) || 0;
      if (state.cameraMode !== 'first-person') return;
      state.cameraYaw -= event.movementX * .0022;
      state.cameraPitch = THREE.MathUtils.clamp(state.cameraPitch - event.movementY * .002, -1.25, 1.25);
    });
  }

  function installPostProcessingPanel() {
    const toolbar = document.querySelector('.toolbar');
    if (!toolbar || toolbar.querySelector('.ge101-post-label')) return;
    const label = document.createElement('span');
    label.className = 'ge101-post-label';
    label.textContent = 'RENDER';
    const bloom = toolbar.querySelector('[data-ge101-action="bloom"]');
    if (bloom) toolbar.insertBefore(label, bloom);
  }

  function renderPrefabInspector() {
    const componentList = byId('componentList');
    const section = componentList?.closest('.inspector-section');
    if (!componentList || !section) return;
    const selected = engine.selected;
    const type = selected?.userData?.prefabType;
    let panel = section.querySelector('.ge101-prefab-settings');
    if (!type) { panel?.remove(); return; }
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'ge101-prefab-settings';
      componentList.insertAdjacentElement('afterend', panel);
    }
    const title = {
      'trigger-zone': 'Trigger Zone', 'spawn-point': 'Spawn Point',
      'kinematic-mover': 'Kinematic Mover', 'water-volume': 'Water Volume',
      coin: 'Coin', button: 'Button + Door', door: 'Door',
      'falling-platform': 'Falling Platform', terrain: 'Terrain'
    }[type] || 'Prefab';
    let body = '';
    if (type === 'kinematic-mover') {
      const points = Array.isArray(selected.userData.waypoints) ? selected.userData.waypoints : [];
      const rows = points.map((point, index) => {
        const values = [0, 1, 2].map(axis => Number(point?.[axis] || 0).toFixed(2));
        return '<div class="ge101-waypoint-row"><label>WP ' + (index + 1) + '</label>' +
          values.map((value, axis) => '<input type="number" step="0.25" data-ge101-waypoint="' + index + '" data-axis="' + axis + '" aria-label="Waypoint ' + (index + 1) + ' ' + ['X','Y','Z'][axis] + '" value="' + value + '">').join('') + '</div>';
      }).join('');
      body = '<div class="ge101-prefab-row"><label for="ge101MoverSpeed">Velocidad</label><input id="ge101MoverSpeed" type="number" min="0.05" max="30" step="0.1" value="' + Number(selected.userData.moverSpeed || 2).toFixed(1) + '"></div>' +
        '<div class="ge101-prefab-meta">' + points.length + ' puntos · recorrido cíclico</div>' +
        '<div class="ge101-waypoint-list">' + rows + '</div>' +
        '<div class="ge101-prefab-buttons"><button type="button" data-ge101-waypoint-add>Añadir posición</button><button type="button" data-ge101-waypoint-reset>Reiniciar</button><button type="button" data-ge101-waypoint-remove>Quitar último</button></div>';
    } else if (type === 'spawn-point') {
      body = '<div class="ge101-prefab-meta">Aparición: X ' + selected.position.x.toFixed(2) + ' · Y ' + selected.position.y.toFixed(2) + ' · Z ' + selected.position.z.toFixed(2) + '</div><div class="ge101-prefab-meta">Luau: Gorbus.getSpawnPosition() / Gorbus.spawnAt("Player")</div>';
    } else if (type === 'trigger-zone') {
      body = '<div class="ge101-prefab-meta">Sensor invisible durante Play. Dispara onTriggerEnter y onTriggerExit. Ajusta el tamaño con Scale.</div>';
    } else if (type === 'water-volume') {
      body = '<div class="ge101-prefab-meta">Volumen sensor con flotabilidad y resistencia básicas. Ajusta su tamaño con Scale.</div>';
    } else if (type === 'coin') {
      body = '<div class="ge101-prefab-meta">Se recoge al entrar en contacto con un cuerpo dinámico con Rigidbody.</div>';
    } else if (type === 'button') {
      const safeDoorName = String(selected.userData.doorName || 'Door').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
      body = '<div class="ge101-prefab-meta">Al detectar un cuerpo, abre la puerta asociada: ' + safeDoorName + '.</div>';
    } else if (type === 'door') {
      body = '<div class="ge101-prefab-meta">Puerta estática vinculada al prefab Button + Door.</div>';
    } else if (type === 'falling-platform') {
      body = '<div class="ge101-prefab-meta">Se vuelve dinámico al recibir el primer contacto físico. Stop restaura su estado.</div>';
    } else if (type === 'terrain') {
      body = '<div class="ge101-prefab-meta">Superficie procedural con collider triangular Rapier. La pared rocosa es visual.</div>';
    }
    const markup = '<div class="ge101-prefab-title"><span>GE</span><strong>' + title + '</strong></div>' + body;
    // Avoid re-writing identical markup: a document observer also watches this panel.
    if (panel.dataset.prefabId === selected.uuid && panel.innerHTML === markup) return;
    panel.dataset.prefabId = selected.uuid;
    panel.innerHTML = markup;
    const speed = panel.querySelector('#ge101MoverSpeed');
    if (speed) speed.addEventListener('change', () => {
      engine.recordHistory('Velocidad de plataforma');
      selected.userData.moverSpeed = Math.max(.05, Math.min(30, Number(speed.value) || 2));
      engine.markDirty();
    });
    panel.querySelectorAll('[data-ge101-waypoint]').forEach(input => input.addEventListener('change', () => {
      const index = Number(input.dataset.ge101Waypoint), axis = Number(input.dataset.axis);
      const value = Number(input.value);
      if (!Number.isInteger(index) || !Number.isInteger(axis) || !Number.isFinite(value)) return;
      engine.recordHistory('Editar waypoint');
      selected.userData.waypoints[index][axis] = value;
      engine.markDirty();
    }));
    panel.querySelector('[data-ge101-waypoint-add]')?.addEventListener('click', () => {
      engine.recordHistory('Añadir waypoint');
      selected.userData.waypoints = Array.isArray(selected.userData.waypoints) ? selected.userData.waypoints : [];
      selected.userData.waypoints.push(selected.position.toArray());
      selected.userData.moverIndex = 0;
      engine.markDirty();
      renderPrefabInspector();
    });
    panel.querySelector('[data-ge101-waypoint-reset]')?.addEventListener('click', () => {
      engine.recordHistory('Reiniciar ruta');
      const start = selected.position.toArray();
      selected.userData.waypoints = [start, [start[0] + 5, start[1], start[2]]];
      selected.userData.moverIndex = 1;
      engine.markDirty();
      renderPrefabInspector();
    });
    panel.querySelector('[data-ge101-waypoint-remove]')?.addEventListener('click', () => {
      const points = selected.userData.waypoints || [];
      if (points.length <= 2) { engine.toast('La ruta necesita al menos dos puntos.'); return; }
      engine.recordHistory('Quitar waypoint');
      points.pop();
      selected.userData.moverIndex = 0;
      engine.markDirty();
      renderPrefabInspector();
    });
  }

  function installPrefabInspectorObserver() {
    const list = byId('componentList');
    if (!list || list.dataset.ge101Observer === '1') return;
    list.dataset.ge101Observer = '1';
    new MutationObserver(() => renderPrefabInspector()).observe(list, { childList: true, subtree: true });
    renderPrefabInspector();
  }

  function install() {
    rearrangeWorkspace();
    addEditorControls();
    installToolMagnets();
    addPrefabToolbox();
    installAIEnhancement();
    installPostProcessingPanel();
    installPrefabInspectorObserver();
    renderPrefabInspector();
    updateHistoryButtons();
  }

  engine.recordHistory = recordHistory;
  engine.undo = undo;
  engine.redo = redo;
  engine.setCameraMode = setCameraMode;
  engine.updateCamera = updateCamera;
  engine.updatePrefabs = updatePrefabMotion;
  engine.handlePhysicsEvent = handlePhysicsEvent;
  engine.createPrefab = createPrefab;
  engine.createTerrain = createTerrain;
  engine.resizePostProcessing = resizePostProcessing;
  engine.getGE101State = () => state;
  engine.onPhysicsEvent = null;

  const originalResize = engine.resize;
  engine.resize = () => { originalResize?.(); resizePostProcessing(); };
  installKeybinds();
  install();
  const observer = new MutationObserver(install);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('load', install, { once: true });
  window.addEventListener('resize', resizePostProcessing);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.pointerLocked) document.exitPointerLock?.();
  });
  window.GorbusGE101 = { state, setCameraMode, createPrefab, undo, redo, createTerrain, enableBloom, lockMouse, consumeMouseDelta, setGameCameraPosition, setGameCameraRotation, beginPlay, endPlay };
}
