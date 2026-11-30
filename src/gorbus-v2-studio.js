import * as THREE from 'three';

const STUDIO_CSS = `
.ge-v2-section{margin-top:10px;border:1px solid var(--border,#303648);border-radius:10px;overflow:hidden;background:rgba(255,255,255,.018)}
.ge-v2-head{display:flex;align-items:center;justify-content:space-between;padding:10px 11px;background:rgba(255,255,255,.025);font-size:10px;font-weight:850;letter-spacing:.1em;color:#c5baff}
.ge-v2-body{padding:10px;display:grid;gap:8px}.ge-v2-note{font-size:10px;line-height:1.45;color:var(--text-muted,#aab2c5);margin:0}.ge-v2-status{font-size:10px;color:#8fe0ce;line-height:1.4;overflow-wrap:anywhere}.ge-v2-row{display:flex;gap:6px;align-items:center}.ge-v2-row>*{min-width:0;flex:1}.ge-v2-btn{border:1px solid var(--border,#303648);border-radius:7px;background:#1a2030;color:#e9ecf6;padding:7px 8px;font-size:10px;font-weight:750;cursor:pointer}.ge-v2-btn:hover{border-color:#8b78ff;background:rgba(139,120,255,.12)}.ge-v2-btn.primary{border-color:rgba(139,120,255,.4);background:rgba(139,120,255,.16);color:#e4ddff}.ge-v2-btn:disabled{opacity:.42;cursor:not-allowed}.ge-v2-select{width:100%;padding:7px 8px;border:1px solid var(--border,#303648);border-radius:7px;background:#151a26;color:#f0f2fb;font-size:10px}.ge-v2-range{display:grid;grid-template-columns:16px 1fr 40px;gap:6px;align-items:center;color:var(--text-muted,#aab2c5);font-size:10px}.ge-v2-range input{width:100%;accent-color:#9584ff}.ge-v2-range output{text-align:right;font-variant-numeric:tabular-nums}.ge-v2-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.ge-v2-test-output{max-height:150px;overflow:auto;padding:8px;border-radius:7px;background:#10141e;border:1px solid var(--border,#303648);font:10px/1.5 ui-monospace,monospace;color:#c7cfdf;white-space:pre-wrap}.ge-v2-test-output .ok{color:#8ee3bf}.ge-v2-test-output .warn{color:#f3d28b}.ge-v2-test-output .err{color:#ff9a9a}.ge-v2-divider{height:1px;background:var(--border,#303648);margin:2px 0}.ge-v21-world-status{font-size:10px;line-height:1.45;color:#8fe0ce}.ge-v21-world-status.warn{color:#f3d28b}.ge-v21-world-status.error{color:#ff9a9a}.ge-v21-world-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.ge-v21-world-actions .wide{grid-column:1/-1}.ge-v21-world-count{font-size:10px;color:var(--text-muted,#aab2c5);font-variant-numeric:tabular-nums}
`;

function el(tag, attrs = {}, text = '') {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  }
  if (text) node.textContent = text;
  return node;
}

export function initGorbusV2Studio(engine) {
  if (!engine || !engine.scene || !engine.THREE) return null;
  const T = engine.THREE;
  const mixers = new Map();
  const skeletonHelpers = new Map();
  let selectedBone = null;
  let activeAnimation = null;
  let activeClipRoot = null;
  let lastSelection = null;

  const style = el('style', { id: 'gorbus-v2-studio-css' });
  style.textContent = STUDIO_CSS;
  document.head.appendChild(style);

  const panel = el('div', { id: 'gorbusV2Studio' });
  panel.innerHTML = `
    <section class="ge-v2-section" id="geV2RigSection">
      <div class="ge-v2-head"><span>RIG & ANIMACIÓN</span><span id="geV2RigBadge">—</span></div>
      <div class="ge-v2-body">
        <p class="ge-v2-note">Inspecciona esqueletos de modelos GLB/GLTF, crea un rig básico de 3 huesos para una malla estática sencilla y reproduce clips incluidos en el modelo.</p>
        <div class="ge-v2-status" id="geV2RigStatus">Selecciona un modelo 3D.</div>
        <div class="ge-v2-row"><button class="ge-v2-btn primary" id="geV2AutoRig">Auto-Rig básico</button><button class="ge-v2-btn" id="geV2Skeleton">Mostrar rig</button></div>
        <select class="ge-v2-select" id="geV2BoneSelect" aria-label="Hueso"></select>
        <div class="ge-v2-range"><span>X</span><input id="geV2BoneX" type="range" min="-180" max="180" value="0"><output id="geV2BoneXOut">0°</output></div>
        <div class="ge-v2-range"><span>Y</span><input id="geV2BoneY" type="range" min="-180" max="180" value="0"><output id="geV2BoneYOut">0°</output></div>
        <div class="ge-v2-range"><span>Z</span><input id="geV2BoneZ" type="range" min="-180" max="180" value="0"><output id="geV2BoneZOut">0°</output></div>
        <div class="ge-v2-row"><button class="ge-v2-btn" id="geV2ResetPose">Restablecer pose</button><button class="ge-v2-btn" id="geV2SavePose">Guardar pose</button></div>
        <div class="ge-v2-divider"></div>
        <select class="ge-v2-select" id="geV2ClipSelect" aria-label="Animación"><option value="">Sin animaciones GLTF</option></select>
        <div class="ge-v2-row"><button class="ge-v2-btn primary" id="geV2PlayClip">▶ Reproducir</button><button class="ge-v2-btn" id="geV2StopClip">■ Detener</button></div>
      </div>
    </section>
    <section class="ge-v2-section" id="geV2ModelSection">
      <div class="ge-v2-head"><span>MODELADO PROCEDURAL</span><span>3D / 2D</span></div>
      <div class="ge-v2-body">
        <p class="ge-v2-note">Construye piezas y estructuras directamente en la escena. Son mallas editables, no un sustituto de un modelador de escultura.</p>
        <div class="ge-v2-grid">
          <button class="ge-v2-btn" data-ge-v2-build="tree">Árbol low-poly</button>
          <button class="ge-v2-btn" data-ge-v2-build="stairs">Escaleras</button>
          <button class="ge-v2-btn" data-ge-v2-build="arch">Arco</button>
          <button class="ge-v2-btn" data-ge-v2-build="ramp">Rampa</button>
          <button class="ge-v2-btn" data-ge-v2-build="tower">Torre</button>
          <button class="ge-v2-btn" data-ge-v2-build="platforms">Plataformas</button>
          <button class="ge-v2-btn" data-ge-v2-build="robot">Robot low-poly</button>
          <button class="ge-v2-btn" data-ge-v2-build="barrel">Barril</button>
        </div>
        <div class="ge-v2-divider"></div>
        <div class="ge-v2-grid">
          <button class="ge-v2-btn" id="geV2CenterPivot">Centrar pivote</button>
          <button class="ge-v2-btn" id="geV2ApplyScale">Aplicar escala</button>
          <button class="ge-v2-btn" id="geV2Mirror">Duplicar espejo X</button>
          <button class="ge-v2-btn" id="geV2ResetTransform">Reset transform</button>
        </div>
      </div>
    </section>
    <section class="ge-v2-section" id="geV2MechanicsSection">
      <div class="ge-v2-head"><span>MECÁNICAS DE JUEGO</span><span>GE RUNTIME</span></div>
      <div class="ge-v2-body">
        <p class="ge-v2-note">Añade prefabs conectados a los sistemas de física y eventos que ya incluye Gorbus Engine.</p>
        <div class="ge-v2-grid">
          <button class="ge-v2-btn" data-ge-v2-prefab="spawn-point">Checkpoint</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="coin">Coleccionable</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="kinematic-mover">Plataforma móvil</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="button-door">Botón + puerta</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="falling-platform">Plataforma caída</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="trigger-zone">Zona trigger</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="water-volume">Volumen de agua</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="terrain">Terreno procedural</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="bounce-pad">Trampolín</button>
          <button class="ge-v2-btn" data-ge-v2-prefab="rotating-hazard">Obstáculo giratorio</button>
        </div>
      </div>
    </section>
    <section class="ge-v2-section" id="geV21WorldSection">
      <div class="ge-v2-head"><span>DISEÑO DE MUNDOS</span><span class="ge-v21-world-count" id="geV21SelectionCount">0 seleccionados</span></div>
      <div class="ge-v2-body">
        <p class="ge-v2-note">Selecciona varios objetos desde Hierarchy con Ctrl/Cmd o Shift. Los colliders fijos y el terreno quedan anclados; los demás objetos se colocan y estabilizan con Rapier sin iniciar Play.</p>
        <div class="ge-v21-world-actions">
          <button class="ge-v2-btn" id="geV21SelectAll">Seleccionar todo</button>
          <button class="ge-v2-btn" id="geV21ClearSelection">Limpiar selección</button>
          <button class="ge-v2-btn primary wide" id="geV21Settle">✦ Colocar con física</button>
        </div>
        <div class="ge-v21-world-status" id="geV21WorldStatus">Selecciona objetos para preparar su colocación.</div>
      </div>
    </section>
    <section class="ge-v2-section" id="geV2TestSection">
      <div class="ge-v2-head"><span>TEST & VALIDACIÓN</span><span id="geV2TestBadge">LISTO</span></div>
      <div class="ge-v2-body">
        <p class="ge-v2-note">Ejecutar tests valida escena y sintaxis Luau. Play Test inicia el runtime, espera a la física y revisa cuerpos, cámara y scripts cargados; no simula un jugador autónomo.</p>
        <div class="ge-v2-row"><button class="ge-v2-btn primary" id="geV2RunTests">Ejecutar tests</button><button class="ge-v2-btn" id="geV2PlayTest">Play Test + runtime</button></div>
        <div class="ge-v2-test-output" id="geV2TestOutput">Sin pruebas ejecutadas.</div>
      </div>
    </section>`;

  const inspector = document.getElementById('inspectorContent');
  if (inspector && !document.getElementById('gorbusV2Studio')) inspector.appendChild(panel);

  const $ = (id) => document.getElementById(id);
  const say = (message, type = 'info') => {
    const status = $('geV2RigStatus');
    if (status) { status.textContent = message; status.style.color = type === 'error' ? '#ff9a9a' : type === 'success' ? '#8fe0ce' : ''; }
    engine.log?.(message, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info');
  };
  const rootMeshes = (root) => {
    const result = [];
    root?.traverse?.(obj => { if (obj.isMesh && obj.geometry?.attributes?.position) result.push(obj); });
    return result;
  };
  const rootBones = (root) => {
    const result = [];
    root?.traverse?.(obj => { if (obj.isBone) result.push(obj); });
    return result;
  };
  const getRoot = () => engine.selected || null;
  const setPoseRecord = (root, bone) => {
    root.userData.rigPose ||= {};
    root.userData.rigPose[bone.name] = [bone.rotation.x, bone.rotation.y, bone.rotation.z];
  };
  const applyStoredPose = (root) => {
    const poses = root?.userData?.rigPose;
    if (!poses) return;
    rootBones(root).forEach(bone => {
      const pose = poses[bone.name];
      if (Array.isArray(pose) && pose.length >= 3 && pose.every(Number.isFinite)) bone.rotation.set(pose[0], pose[1], pose[2]);
    });
  };
  function clearSkeletonHelper(root) {
    const helper = skeletonHelpers.get(root?.uuid);
    if (helper) {
      engine.scene.remove(helper);
      helper.geometry?.dispose?.();
      if (Array.isArray(helper.material)) helper.material.forEach(m => m.dispose()); else helper.material?.dispose?.();
      skeletonHelpers.delete(root.uuid);
    }
  }
  function toggleSkeleton(force) {
    const root = getRoot();
    if (!root) return false;
    const existing = skeletonHelpers.get(root.uuid);
    if (existing) {
      if (force === true) { existing.visible = true; return true; }
      if (force === false || existing.visible) { clearSkeletonHelper(root); $('geV2Skeleton').textContent = 'Mostrar rig'; return false; }
      existing.visible = true; $('geV2Skeleton').textContent = 'Ocultar rig'; return true;
    }
    const bones = rootBones(root);
    if (!bones.length) { say('Este modelo todavía no tiene un esqueleto.', 'error'); return false; }
    const helper = new T.SkeletonHelper(root);
    helper.name = 'GE_Rig_Helper_' + root.uuid;
    helper.userData.gorbusSystemObject = true;
    engine.scene.add(helper);
    skeletonHelpers.set(root.uuid, helper);
    $('geV2Skeleton').textContent = 'Ocultar rig';
    return true;
  }
  function updateRigPanel() {
    const root = getRoot();
    const status = $('geV2RigStatus');
    const bones = rootBones(root);
    const meshes = rootMeshes(root);
    const skinned = meshes.filter(mesh => mesh.isSkinnedMesh);
    const clips = root?.userData?.animationClips || [];
    $('geV2RigBadge').textContent = bones.length ? `${bones.length} huesos` : 'Sin rig';
    if (!root) {
      if (status) status.textContent = 'Selecciona un modelo 3D.';
      $('geV2AutoRig').disabled = true; $('geV2Skeleton').disabled = true;
    } else {
      if (status) status.textContent = bones.length ? `${skinned.length} malla(s) skinned · ${bones.length} huesos · ${clips.length} clip(s)` : `${meshes.length} malla(s) · sin esqueleto · ${clips.length} clip(s)`;
      $('geV2AutoRig').disabled = !(root.isGroup && meshes.length === 1 && !skinned.length);
      $('geV2Skeleton').disabled = !bones.length;
    }
    const select = $('geV2BoneSelect');
    const currentName = selectedBone?.name;
    select.innerHTML = '';
    if (!bones.length) select.appendChild(el('option', { value: '' }, 'Sin huesos disponibles'));
    else bones.forEach((bone, index) => select.appendChild(el('option', { value: String(index) }, `${bone.name || `Bone ${index + 1}`}`)));
    selectedBone = bones.find(bone => bone.name === currentName) || bones[0] || null;
    if (selectedBone) select.value = String(bones.indexOf(selectedBone));
    for (const axis of ['X', 'Y', 'Z']) {
      const input = $(`geV2Bone${axis}`);
      const output = $(`geV2Bone${axis}Out`);
      input.disabled = !selectedBone;
      const degree = selectedBone ? Math.round(THREE.MathUtils.radToDeg(selectedBone.rotation[axis.toLowerCase()])) : 0;
      input.value = String(degree); output.textContent = `${degree}°`;
    }
    const clipSelect = $('geV2ClipSelect');
    clipSelect.innerHTML = '';
    if (!clips.length) clipSelect.appendChild(el('option', { value: '' }, 'Sin animaciones GLTF'));
    else clips.forEach((clip, index) => clipSelect.appendChild(el('option', { value: String(index) }, clip.name || `Animación ${index + 1}`)));
    clipSelect.disabled = !clips.length;
    $('geV2PlayClip').disabled = !clips.length;
    $('geV2StopClip').disabled = !mixers.has(root?.uuid);
  }

  function autoRig(root = getRoot()) {
    if (!root || !root.isGroup) throw new Error('Selecciona un modelo GLB/GLTF importado, no una primitiva suelta.');
    const meshes = rootMeshes(root);
    if (meshes.length !== 1 || meshes[0].isSkinnedMesh) throw new Error('Auto-Rig básico necesita un modelo estático de una sola malla. Para personajes complejos importa un GLB ya riggeado desde tu herramienta 3D.');
    const source = meshes[0];
    const geometry = source.geometry.clone();
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    const height = Math.max(bounds.max.y - bounds.min.y, 0.001);
    const centerX = (bounds.min.x + bounds.max.x) * .5;
    const centerZ = (bounds.min.z + bounds.max.z) * .5;
    const position = geometry.attributes.position;
    const indices = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const t = THREE.MathUtils.clamp((position.getY(i) - bounds.min.y) / height, 0, 1);
      let lowIndex = 0, highIndex = 0, lowWeight = 1, highWeight = 0;
      if (t > .52 && t < .85) { lowIndex = 0; highIndex = 1; highWeight = (t - .52) / .33; lowWeight = 1 - highWeight; }
      else if (t >= .85) { lowIndex = 1; highIndex = 2; highWeight = (t - .85) / .15; lowWeight = 1 - highWeight; }
      indices.set([lowIndex, highIndex, 0, 0], i * 4);
      weights.set([lowWeight, highWeight, 0, 0], i * 4);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const skinned = new T.SkinnedMesh(geometry, source.material);
    skinned.name = source.name || 'AutoRigMesh';
    skinned.position.copy(source.position); skinned.quaternion.copy(source.quaternion); skinned.scale.copy(source.scale);
    skinned.castShadow = source.castShadow; skinned.receiveShadow = source.receiveShadow;
    skinned.userData = { ...source.userData };
    const rootBone = new T.Bone(); rootBone.name = 'Root'; rootBone.position.set(centerX, bounds.min.y, centerZ);
    const spine = new T.Bone(); spine.name = 'Spine'; spine.position.y = height * .52; rootBone.add(spine);
    const head = new T.Bone(); head.name = 'Head'; head.position.y = height * .48; spine.add(head);
    skinned.add(rootBone);
    const skeleton = new T.Skeleton([rootBone, spine, head]);
    skinned.updateMatrixWorld(true); skinned.bind(skeleton);
    const parent = source.parent;
    if (!parent) throw new Error('La malla no tiene un nodo padre válido.');
    parent.remove(source); parent.add(skinned);
    root.userData.rigProfile = 'ge-auto-rig-vertical-3bone-v1';
    root.userData.rigPose = {};
    root.userData.components = [...new Set([...(root.userData.components || []), 'Skinned Mesh', 'Skeleton'])];
    engine.markDirty?.();
    engine.log?.('Auto-Rig básico aplicado: Root, Spine y Head. Para deformaciones de calidad profesional usa pesos revisados en un modelador 3D.', 'success');
    updateRigPanel();
    return true;
  }

  function restoreModelFeatures(root, item = {}) {
    if (!root) return;
    if (item.rigProfile === 'ge-auto-rig-vertical-3bone-v1' && !rootBones(root).length) {
      try { autoRig(root); } catch (error) { engine.log?.('No se pudo restaurar el rig: ' + error.message, 'error'); }
    }
    if (item.rigPose && typeof item.rigPose === 'object') root.userData.rigPose = item.rigPose;
    applyStoredPose(root);
  }

  function playClip() {
    const root = getRoot();
    const clips = root?.userData?.animationClips || [];
    const clipIndex = Number($('geV2ClipSelect').value);
    const clip = clips[clipIndex];
    if (!root || !clip) return;
    let mixer = mixers.get(root.uuid);
    if (!mixer) { mixer = new T.AnimationMixer(root); mixers.set(root.uuid, mixer); }
    if (activeAnimation) activeAnimation.stop();
    activeAnimation = mixer.clipAction(clip);
    activeAnimation.reset().play();
    activeClipRoot = root;
    $('geV2StopClip').disabled = false;
    engine.log?.('Animación iniciada: ' + (clip.name || `Clip ${clipIndex + 1}`), 'success');
  }
  function stopClip() {
    if (activeAnimation) activeAnimation.stop();
    activeAnimation = null;
    if (activeClipRoot) $('geV2StopClip').disabled = true;
    activeClipRoot = null;
  }

  function createModel(name, parts, color = '#8b78ff') {
    if (engine.currentProjectMode === '2d') {
      engine.toast?.('El modelado procedural 3D está disponible en proyectos 3D. En 2D usa primitivas y el editor de sprites.');
      return null;
    }
    const group = new T.Group();
    const material = (hex, roughness = .68) => new T.MeshStandardMaterial({ color: hex || color, roughness, metalness: .04 });
    for (const part of parts) {
      const mesh = new T.Mesh(part.geometry, material(part.color, part.roughness));
      mesh.position.set(...(part.position || [0, 0, 0]));
      mesh.rotation.set(...(part.rotation || [0, 0, 0]));
      mesh.scale.set(...(part.scale || [1, 1, 1]));
      mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
    }
    const base = engine.selected?.position?.clone?.() || new T.Vector3();
    group.position.copy(base).add(new T.Vector3(2, 0, 0));
    const object = engine.addEditable(group, engine.uniqueName(name), 'MESH', { components: ['Mesh Filter', 'Mesh Renderer'] });
    object.userData.gorbusType = 'PROCEDURAL MODEL';
    object.userData.proceduralModel = name.toLowerCase().replace(/\s+/g, '-');
    engine.markDirty?.();
    return object;
  }
  function buildProcedural(type) {
    const box = (w, h, d, x, y, z, color) => ({ geometry: new T.BoxGeometry(w, h, d), position: [x, y, z], color });
    const cyl = (rTop, rBottom, h, x, y, z, color, sides = 8) => ({ geometry: new T.CylinderGeometry(rTop, rBottom, h, sides), position: [x, y, z], color });
    const cone = (r, h, x, y, z, color, sides = 7) => ({ geometry: new T.ConeGeometry(r, h, sides), position: [x, y, z], color });
    let parts = [], name = '';
    if (type === 'tree') {
      name = 'Low Poly Tree';
      parts = [cyl(.22,.3,2,0,1,0,'#80512f'), cone(1.05,1.55,0,2.1,0,'#2d8d62'), cone(.82,1.3,0,2.9,0,'#3aa875'), cone(.58,1.0,0,3.55,0,'#66bf83')];
    } else if (type === 'stairs') {
      name = 'Staircase';
      parts = Array.from({ length: 7 }, (_, i) => box(2.2,.28*(i+1),.42,0,.14*(i+1),i*.42,'#9b9eaa'));
    } else if (type === 'arch') {
      name = 'Stone Arch';
      parts = [box(.55,3,.6,-1.05,1.5,0,'#b4a58c'), box(.55,3,.6,1.05,1.5,0,'#b4a58c'), box(2.7,.65,.7,0,3.0,0,'#d0b998')];
    } else if (type === 'ramp') {
      name = 'Ramp';
      parts = [box(3,.35,4,0,.9,0,'#5e83b9')]; parts[0].rotation = [.38,0,0];
    } else if (type === 'tower') {
      name = 'Watch Tower';
      parts = [box(.28,3,.28,-.85,1.5,-.85,'#856a54'),box(.28,3,.28,.85,1.5,-.85,'#856a54'),box(.28,3,.28,-.85,1.5,.85,'#856a54'),box(.28,3,.28,.85,1.5,.85,'#856a54'),box(2.2,.25,2.2,0,3,0,'#bd9866'),box(2.7,.35,2.7,0,4.1,0,'#6a728b')];
    } else if (type === 'platforms') {
      name = 'Platform Set';
      parts = Array.from({ length: 6 }, (_, i) => box(2,.35,2,i%3*2.7-2.7,Math.floor(i/3)*1.3+0.5,-(i%3)*1.2,'#5b9fc7'));
    } else if (type === 'robot') {
      name = 'Low Poly Robot';
      parts = [
        box(.9,1.05,.55,0,1.35,0,'#687baf'),
        box(.72,.62,.62,0,2.25,0,'#8ba4d7'),
        box(.18,.18,.08,-.2,2.3,.33,'#58e0d0'), box(.18,.18,.08,.2,2.3,.33,'#58e0d0'),
        box(.23,.82,.25,-.68,1.45,0,'#52668e'), box(.23,.82,.25,.68,1.45,0,'#52668e'),
        box(.28,.78,.3,-.25,.48,0,'#404d70'), box(.28,.78,.3,.25,.48,0,'#404d70')
      ];
    } else if (type === 'barrel') {
      name = 'Sci-Fi Barrel';
      parts = [cyl(.55,.55,1.35,0,.68,0,'#65748a',12), cyl(.59,.59,.12,0,.18,0,'#9aa8bd',12), cyl(.59,.59,.12,0,1.18,0,'#9aa8bd',12)];
    }
    if (!parts.length) return null;
    return createModel(name, parts);
  }

  function createMechanic(type) {
    if (!['bounce-pad', 'rotating-hazard'].includes(type)) return null;
    const is2d = engine.currentProjectMode === '2d';
    let geometry, name, color, position, components, physics, userData;
    if (type === 'bounce-pad') {
      geometry = is2d ? new T.BoxGeometry(1.7, .3, .08) : new T.BoxGeometry(1.7, .3, 1.4);
      name = 'Bounce Pad'; color = '#35c9ba'; position = is2d ? [0, .2, 0] : [0, .2, 0];
      components = ['Mesh Filter', 'Mesh Renderer', 'Box Collider'];
      physics = { type: 'fixed', friction: .65, restitution: .1 };
      userData = { prefabType: 'bounce-pad', bounceStrength: 12, gorbusType: 'BOUNCE PAD' };
    } else {
      geometry = is2d ? new T.BoxGeometry(3.4, .2, .08) : new T.BoxGeometry(4.2, .22, .45);
      name = 'Rotating Hazard'; color = '#ef705e'; position = is2d ? [0, 1.3, 0] : [0, 1.3, 0];
      components = ['Mesh Filter', 'Mesh Renderer', 'Rigidbody', 'Box Collider'];
      physics = { type: 'kinematic', friction: .7, restitution: .02 };
      userData = { prefabType: 'rotating-hazard', angularSpeed: 1.45, rotationAngle: 0, gorbusType: 'ROTATING HAZARD' };
    }
    const material = new T.MeshStandardMaterial({ color, roughness: .36, metalness: .28, emissive: color, emissiveIntensity: type === 'bounce-pad' ? .24 : .12 });
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.components = components;
    mesh.userData.physics = physics;
    Object.assign(mesh.userData, userData);
    const base = engine.selected?.position?.clone?.() || new T.Vector3();
    mesh.position.x += base.x + 2.2;
    mesh.position.z += is2d ? 0 : base.z;
    mesh.position.y += type === 'bounce-pad' ? base.y : base.y;
    const object = engine.addEditable(mesh, engine.uniqueName(name), 'MESH', { components });
    Object.assign(object.userData, userData);
    object.userData.physics = physics;
    engine.selectObject?.(object);
    engine.markDirty?.();
    engine.log?.(type === 'bounce-pad' ? 'Trampolín creado: impulsa cuerpos dinámicos al contacto.' : 'Obstáculo giratorio creado: cuerpo cinemático con collider activo.', 'success');
    return object;
  }

  function handlePhysicsEvent(eventName, a, b, started) {
    if (!started || eventName !== 'physics') return;
    for (const candidate of [a, b]) {
      if (candidate?.userData?.prefabType !== 'bounce-pad') continue;
      const other = candidate === a ? b : a;
      const body = engine.physicsBodies?.get(other?.uuid);
      const isDynamic = body && (typeof body.isDynamic === 'function' ? body.isDynamic() : other?.userData?.physics?.type === 'dynamic');
      if (!isDynamic || !body.applyImpulse) continue;
      const mass = Math.max(.1, Number(body.mass?.() || 1));
      const strength = T.MathUtils.clamp(Number(candidate.userData.bounceStrength || 12), 2, 30);
      body.applyImpulse({ x: 0, y: mass * strength, z: 0 }, true);
      engine.log?.('Trampolín activado por ' + (other.name || 'objeto') + '.', 'success');
    }
  }

  function centerPivot() {
    const root = getRoot();
    if (!root) return engine.toast?.('Selecciona primero un modelo.');
    root.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(root);
    if (box.isEmpty()) return engine.toast?.('El objeto no tiene geometría visible.');
    const centerWorld = box.getCenter(new T.Vector3());
    const centerLocal = root.worldToLocal(centerWorld.clone());
    const meshes = rootMeshes(root);
    for (const mesh of meshes) {
      mesh.updateMatrix();
      const chain = [];
      let cursor = mesh;
      while (cursor && cursor !== root) { chain.unshift(cursor); cursor = cursor.parent; }
      const rel = new T.Matrix4();
      for (const node of chain) { node.updateMatrix(); rel.multiply(node.matrix); }
      const inverse = rel.clone().invert();
      const move = new T.Matrix4().makeTranslation(-centerLocal.x, -centerLocal.y, -centerLocal.z);
      const geometryShift = inverse.multiply(move).multiply(rel);
      mesh.geometry = mesh.geometry.clone().applyMatrix4(geometryShift);
    }
    const worldOrigin = root.getWorldPosition(new T.Vector3());
    root.position.add(centerWorld.sub(worldOrigin));
    root.updateMatrixWorld(true);
    engine.markDirty?.();
    engine.updateInspectorValues?.();
    engine.log?.('Pivote centrado respecto al volumen del modelo.', 'success');
  }
  function applyScale() {
    const root = getRoot();
    if (!root || !root.isMesh) return engine.toast?.('Aplicar escala está disponible para una malla seleccionada directamente.');
    const scaleMatrix = new T.Matrix4().makeScale(root.scale.x, root.scale.y, root.scale.z);
    root.geometry = root.geometry.clone().applyMatrix4(scaleMatrix);
    root.scale.set(1,1,1);
    root.updateMatrixWorld(true); engine.markDirty?.(); engine.updateInspectorValues?.();
  }
  function mirrorDuplicate() {
    const source = getRoot();
    if (!source) return engine.toast?.('Selecciona primero un objeto.');
    const clone = source.clone(true);
    clone.userData = { ...source.userData, components: [...(source.userData.components || [])], physics: source.userData.physics ? { ...source.userData.physics } : null, rigProfile: undefined, rigPose: undefined };
    clone.position.x += Math.max(1.2, new T.Box3().setFromObject(source).getSize(new T.Vector3()).x + .3);
    clone.scale.x *= -1;
    engine.addEditable(clone, engine.uniqueName((source.userData.displayName || source.name || 'Object') + ' Mirror'), source.userData.kind || 'MESH', { components: clone.userData.components });
    engine.markDirty?.();
  }
  function resetTransform() {
    const root = getRoot(); if (!root) return;
    root.position.set(0, engine.currentProjectMode === '2d' ? 0 : .6, 0);
    root.rotation.set(0,0,0); root.scale.set(1,1,1);
    engine.updateInspectorValues?.(); engine.markDirty?.();
  }

  async function runTests() {
    const output = $('geV2TestOutput');
    const badge = $('geV2TestBadge');
    const lines = [];
    let passed = 0, warnings = 0, failed = 0;
    const add = (kind, message) => { if (kind === 'ok') passed++; else if (kind === 'warn') warnings++; else failed++; lines.push({ kind, message }); };
    const objects = engine.editable || [];
    const names = new Set();
    add('ok', `Escena accesible: ${objects.length} objetos.`);
    for (const object of objects) {
      const name = object.userData.displayName || object.name || '(sin nombre)';
      const folded = name.trim().toLowerCase();
      if (!folded) add('err', 'Hay un objeto sin nombre visible.');
      else if (names.has(folded)) add('warn', `Nombre duplicado: ${name}.`);
      else names.add(folded);
      const vectors = [object.position, object.rotation, object.scale];
      if (vectors.some(vector => ![vector.x,vector.y,vector.z].every(Number.isFinite))) add('err', `${name}: transform contiene NaN/Infinity.`);
      else add('ok', `${name}: transform válido.`);
      const meshes = rootMeshes(object);
      for (const mesh of meshes) {
        const attr = mesh.geometry?.attributes?.position;
        if (!attr || !attr.count) add('err', `${name}: una malla no tiene vértices.`);
        else {
          let valid = true;
          const samples = Math.min(attr.count, 10000);
          const stride = Math.max(1, Math.floor(attr.count / samples));
          for (let i=0; i<attr.count; i += stride) { if (![attr.getX(i),attr.getY(i),attr.getZ(i)].every(Number.isFinite)) { valid=false; break; } }
          if (valid) add('ok', `${name}: geometría ${attr.count} vértices válida.`);
          else add('err', `${name}: geometría contiene coordenadas no finitas.`);
        }
      }
      const components = object.userData.components || [];
      if (object.userData.physics?.type === 'dynamic' && !components.some(value => /collider/i.test(value))) add('warn', `${name}: Rigidbody dinámico sin componente Collider registrado.`);
      if (object.userData.scriptPath && typeof engine.serializeScene()?.files?.[object.userData.scriptPath] !== 'string') add('warn', `${name}: referencia de script sin archivo ${object.userData.scriptPath}.`);
      if (object.userData.modelData && object.userData.modelData.length > 44_000_000) add('warn', `${name}: modelo incrustado muy grande para un proyecto fluido.`);
    }
    try {
      const sceneData = engine.serializeScene();
      const files = sceneData.files && typeof sceneData.files === 'object' ? sceneData.files : {};
      const scripts = Object.entries(files).filter(([path, source]) => (path === 'main.luau' || /^Scripts\/[\w./-]+\.luau$/i.test(path)) && typeof source === 'string');
      if (!scripts.some(([path]) => path === 'main.luau')) scripts.unshift(['main.luau', document.getElementById('luaEditor')?.value || '']);
      const module = await import('luau-web');
      const LuauState = module.LuauState;
      for (const [path, source] of scripts) {
        const state = await LuauState.createAsync({});
        const chunk = state.loadstring(source, path, true);
        if (typeof chunk === 'function') add('ok', `${path}: sintaxis Luau correcta.`);
        else add('err', `${path}: ${String(chunk || 'error de compilación')}`);
        state.destroy?.();
      }
      if (!scripts.length) add('warn', 'No se encontraron archivos Luau para compilar.');
    } catch (error) {
      add('err', `No se pudo iniciar el compilador Luau: ${error.message || error}`);
    }
    const bouncePads = objects.filter(object => object.userData?.prefabType === 'bounce-pad');
    const rotatingHazards = objects.filter(object => object.userData?.prefabType === 'rotating-hazard');
    for (const pad of bouncePads) {
      if (pad.userData.physics?.type === 'fixed' && Number(pad.userData.bounceStrength) > 0) add('ok', `${pad.name}: trampolín configurado con impulso.`);
      else add('err', `${pad.name}: configuración del trampolín incompleta.`);
    }
    for (const hazard of rotatingHazards) {
      if (hazard.userData.physics?.type === 'kinematic' && Number(hazard.userData.angularSpeed) > 0) add('ok', `${hazard.name}: obstáculo giratorio cinemático configurado.`);
      else add('err', `${hazard.name}: configuración del obstáculo giratorio incompleta.`);
    }
    if (engine.currentProjectMode === '2d') add('ok', 'Proyecto 2D: cámara y plano XY seleccionados.');
    else add('ok', 'Proyecto 3D: cámara perspectiva seleccionada.');
    const total = passed + warnings + failed;
    badge.textContent = failed ? `${failed} ERRORES` : warnings ? `${warnings} AVISOS` : 'OK';
    badge.style.color = failed ? '#ff9a9a' : warnings ? '#f3d28b' : '#8fe0ce';
    output.innerHTML = '';
    for (const line of lines) {
      const row = el('div', { className: line.kind }, `${line.kind === 'ok' ? '✓' : line.kind === 'warn' ? '!' : '×'} ${line.message}`);
      output.appendChild(row);
    }
    const summary = el('div', { className: failed ? 'err' : 'ok' }, `Resultado: ${passed} correctas · ${warnings} avisos · ${failed} errores · ${total} comprobaciones. Esta prueba es estática; usa Play Test para ejecutar el proyecto.`);
    output.appendChild(summary);
    engine.log?.(`Test Suite: ${passed} correctas, ${warnings} avisos, ${failed} errores.`, failed ? 'error' : 'success');
    return { passed, warnings, failed, total };
  }

  async function runRuntimeTests() {
    const output = $('geV2TestOutput');
    const badge = $('geV2TestBadge');
    const lines = [];
    let passed = 0, warnings = 0, failed = 0;
    const add = (kind, message) => { if (kind === 'ok') passed++; else if (kind === 'warn') warnings++; else failed++; lines.push({ kind, message }); };
    if (!engine.isPlaying) add('err', 'Play no está activo; no se puede revisar el runtime.');
    if (!engine.physicsWorld) add('err', 'No se ha creado el mundo de física Rapier.');
    else add('ok', 'Mundo de física Rapier iniciado.');
    const dynamicObjects = (engine.editable || []).filter(object => object.userData?.physics?.type === 'dynamic' || (object.userData?.components || []).includes('Rigidbody') && object.userData?.physics?.type !== 'kinematic');
    for (const object of dynamicObjects) {
      const body = engine.physicsBodies?.get(object.uuid);
      if (!body) add('err', `${object.userData.displayName || object.name}: Rigidbody sin cuerpo activo en runtime.`);
      else {
        const p = body.translation?.();
        if (!p || ![p.x, p.y, p.z].every(Number.isFinite)) add('err', `${object.name}: posición física no válida.`);
        else add('ok', `${object.name}: Rigidbody activo y posición física válida.`);
      }
    }
    if (!dynamicObjects.length) add('warn', 'La escena no tiene cuerpos dinámicos; no hay movimiento físico que verificar.');
    if (engine.luauState) add('ok', 'Estado Luau principal activo.');
    else add('warn', 'No se detecta un estado Luau principal activo.');
    const scripts = engine.attachedScriptInstances || [];
    const scriptedObjects = (engine.editable || []).filter(object => typeof object.userData?.scriptPath === 'string' && object.userData.scriptPath);
    if (scripts.length) add('ok', `${scripts.length} script(s) individual(es) cargados en runtime.`);
    else if (scriptedObjects.length) add('err', `${scriptedObjects.length} objeto(s) tienen script asignado, pero no se cargaron instancias.`);
    else add('ok', 'No hay scripts individuales asignados a objetos.');
    const camera = engine.camera;
    if (camera && [camera.position.x, camera.position.y, camera.position.z].every(Number.isFinite)) add('ok', 'Cámara activa con transform válido.');
    else add('err', 'La cámara activa no tiene una posición válida.');
    const total = passed + warnings + failed;
    badge.textContent = failed ? `${failed} ERRORES` : warnings ? 'RUNTIME CON AVISOS' : 'RUNTIME OK';
    badge.style.color = failed ? '#ff9a9a' : warnings ? '#f3d28b' : '#8fe0ce';
    output.innerHTML = '';
    for (const line of lines) output.appendChild(el('div', { className: line.kind }, `${line.kind === 'ok' ? '✓' : line.kind === 'warn' ? '!' : '×'} ${line.message}`));
    output.appendChild(el('div', { className: failed ? 'err' : 'ok' }, `Play Test: ${passed} correctas · ${warnings} avisos · ${failed} errores · ${total} comprobaciones runtime.`));
    engine.log?.(`Play Test runtime: ${passed} correctas, ${warnings} avisos, ${failed} errores.`, failed ? 'error' : 'success');
    return { passed, warnings, failed, total };
  }

  async function playTest() {
    const button = $('geV2PlayTest');
    button.disabled = true;
    button.textContent = 'Iniciando…';
    try {
      const staticReport = await runTests();
      if (staticReport.failed) throw new Error('Corrige primero los errores de los tests de escena y Luau.');
      if (!engine.isPlaying) $('playBtn')?.click();
      let ready = false;
      for (let attempt = 0; attempt < 60; attempt++) {
        if (engine.isPlaying && engine.physicsWorld) { ready = true; break; }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!ready) throw new Error('El runtime no se inició. Revisa el log de Gorbus Engine.');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const runtimeReport = await runRuntimeTests();
      return { staticReport, runtimeReport };
    } catch (error) {
      engine.log?.('Play Test: ' + (error.message || error), 'error');
      const output = $('geV2TestOutput');
      if (output) output.appendChild(el('div', { className: 'err' }, 'Play Test detenido: ' + (error.message || error)));
      throw error;
    } finally {
      button.disabled = false;
      button.textContent = 'Play Test + runtime';
    }
  }

  function refreshSelection() {
    const root = getRoot();
    const worldCount = $('geV21SelectionCount');
    if (worldCount) worldCount.textContent = (engine.selectedObjects?.length || 0) + ' seleccionados';
    const settleButton = $('geV21Settle');
    if (settleButton) settleButton.disabled = !(engine.selectedObjects?.length) || !!engine.isPlaying;
    if (lastSelection && lastSelection !== root) clearSkeletonHelper(lastSelection);
    lastSelection = root;
    updateRigPanel();
  }

  $('geV2AutoRig').addEventListener('click', () => {
    try { autoRig(); } catch (error) { say(error.message, 'error'); }
  });
  $('geV2Skeleton').addEventListener('click', () => toggleSkeleton());
  $('geV2BoneSelect').addEventListener('change', () => {
    const bones = rootBones(getRoot()); selectedBone = bones[Number($('geV2BoneSelect').value)] || null; updateRigPanel();
  });
  for (const axis of ['X','Y','Z']) {
    $(`geV2Bone${axis}`).addEventListener('input', event => {
      if (!selectedBone) return;
      const key = axis.toLowerCase();
      const value = Number(event.target.value);
      selectedBone.rotation[key] = THREE.MathUtils.degToRad(value);
      $(`geV2Bone${axis}Out`).textContent = `${value}°`;
      const root = getRoot(); if (root) setPoseRecord(root, selectedBone);
      const helper = skeletonHelpers.get(root?.uuid); helper?.update?.(); engine.markDirty?.();
    });
  }
  $('geV2ResetPose').addEventListener('click', () => {
    const root = getRoot(); if (!root) return;
    rootBones(root).forEach(bone => bone.rotation.set(0,0,0)); root.userData.rigPose = {}; updateRigPanel(); engine.markDirty?.();
  });
  $('geV2SavePose').addEventListener('click', () => {
    const root = getRoot(); if (!root) return;
    rootBones(root).forEach(bone => setPoseRecord(root, bone)); engine.markDirty?.(); engine.toast?.('Pose guardada en la escena.');
  });
  $('geV2PlayClip').addEventListener('click', playClip);
  $('geV2StopClip').addEventListener('click', stopClip);
  $('geV2ClipSelect').addEventListener('change', stopClip);
  panel.querySelectorAll('[data-ge-v2-build]').forEach(button => button.addEventListener('click', () => buildProcedural(button.dataset.geV2Build)));
  panel.querySelectorAll('[data-ge-v2-prefab]').forEach(button => button.addEventListener('click', () => {
    if (engine.currentProjectMode === '2d' && button.dataset.geV2Prefab !== 'coin') return engine.toast?.('Este prefab está diseñado para escenas 3D.');
    const prefabType = button.dataset.geV2Prefab;
    const created = ['bounce-pad', 'rotating-hazard'].includes(prefabType)
      ? createMechanic(prefabType)
      : window.GorbusGE101?.createPrefab?.(prefabType);
    if (!created) engine.toast?.('No se pudo crear el prefab.');
  }));
  $('geV2CenterPivot').addEventListener('click', centerPivot);
  $('geV2ApplyScale').addEventListener('click', applyScale);
  $('geV2Mirror').addEventListener('click', mirrorDuplicate);
  $('geV2ResetTransform').addEventListener('click', resetTransform);
  const updateWorldTools = () => {
    const count = engine.selectedObjects?.length || 0;
    $('geV21SelectionCount').textContent = count + ' seleccionado' + (count === 1 ? '' : 's');
    $('geV21Settle').disabled = count === 0 || !!engine.isPlaying;
    $('geV21ClearSelection').disabled = count === 0;
  };
  $('geV21SelectAll').addEventListener('click', () => { engine.selectAll?.(); updateWorldTools(); });
  $('geV21ClearSelection').addEventListener('click', () => { engine.clearSelection?.(); updateWorldTools(); });
  $('geV21Settle').addEventListener('click', async () => {
    const button = $('geV21Settle');
    const status = $('geV21WorldStatus');
    const count = engine.selectedObjects?.length || 0;
    if (!count) { status.textContent = 'Selecciona al menos un objeto.'; status.className = 'ge-v21-world-status warn'; return; }
    button.disabled = true; button.textContent = 'Simulando física…';
    status.textContent = 'Preparando cuerpos y simulando el asentamiento…'; status.className = 'ge-v21-world-status';
    try {
      const placed = await engine.autoSettleObjects?.(engine.selectedObjects, { steps: 240 });
      status.textContent = placed + ' objetos colocados. Revisa el resultado y usa Deshacer si quieres volver atrás.';
      status.className = 'ge-v21-world-status';
      engine.toast?.('Colocación por física completada.');
    } catch (error) {
      status.textContent = error?.message || 'No se pudo completar la colocación.';
      status.className = 'ge-v21-world-status error';
      engine.log?.('Colocación con física: ' + status.textContent, 'error');
    } finally { button.textContent = '✦ Colocar con física'; updateWorldTools(); }
  });
  updateWorldTools();
  $('geV2RunTests').addEventListener('click', async () => {
    const button = $('geV2RunTests'); button.disabled = true; button.textContent = 'Ejecutando…';
    try { await runTests(); } catch (error) { engine.log?.('Test Suite: ' + (error.message || error), 'error'); }
    finally { button.disabled = false; button.textContent = 'Ejecutar tests'; }
  });
  $('geV2PlayTest').addEventListener('click', async () => { try { await playTest(); } catch {} });
  window.addEventListener('gorbus-selection-changed', refreshSelection);

  // Public hooks used by the importer, serializer and render loop.
  const api = {
    autoRig,
    restoreModelFeatures,
    update(dt) {
      const delta = Math.max(0, Math.min(Number(dt) || 0, .05));
      for (const mixer of mixers.values()) mixer.update(delta);
      for (const helper of skeletonHelpers.values()) helper.update();
      if (engine.isPlaying) {
        for (const object of engine.editable || []) {
          if (object.userData?.prefabType !== 'rotating-hazard') continue;
          object.userData.rotationAngle = (Number(object.userData.rotationAngle) || 0) + delta * Number(object.userData.angularSpeed || 1.45);
          const is2d = engine.currentProjectMode === '2d';
          const axis = is2d ? new T.Vector3(0, 0, 1) : new T.Vector3(0, 1, 0);
          const quaternion = new T.Quaternion().setFromAxisAngle(axis, object.userData.rotationAngle);
          object.quaternion.copy(quaternion);
          const body = engine.physicsBodies?.get(object.uuid);
          body?.setNextKinematicRotation?.({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
        }
      }
    },
    runTests,
    runRuntimeTests,
    playTest,
    createMechanic,
    handlePhysicsEvent,
    refreshSelection
  };
  updateRigPanel();
  return api;
}
