function replaceOnce(source, before, after, description) {
  const first = source.indexOf(before);
  if (first < 0) throw new Error('GE 1.0.4: no se encontró ' + description);
  if (source.indexOf(before, first + before.length) >= 0) throw new Error('GE 1.0.4: ancla duplicada: ' + description);
  return source.slice(0, first) + after + source.slice(first + before.length);
}

export function patchGE104Main(input) {
  let main = input;

  // Native Rapier capsule collider support. The existing Capsule primitive is already available in the object picker.
  main = replaceOnce(
    main,
    "  return {type:componentHas(obj,'Sphere Collider')?'sphere':'box',size};",
    "  const type=componentHas(obj,'Capsule Collider')?'capsule':(componentHas(obj,'Sphere Collider')?'sphere':'box');\n  return {type,size};",
    'native capsule shape selection'
  );
  main = replaceOnce(
    main,
    "const hasCollider=isTerrain||componentHas(obj,'Box Collider')||componentHas(obj,'Sphere Collider')||hasRigid||isSensor;",
    "const hasCollider=isTerrain||componentHas(obj,'Box Collider')||componentHas(obj,'Sphere Collider')||componentHas(obj,'Capsule Collider')||hasRigid||isSensor;",
    'capsule body collider registration'
  );
  main = replaceOnce(
    main,
    "    colliderDesc=shape.type==='sphere'\n      ?RAPIER.ColliderDesc.ball(Math.max(shape.size.x,shape.size.y,shape.size.z))\n      :RAPIER.ColliderDesc.cuboid(shape.size.x,shape.size.y,shape.size.z);",
    "    colliderDesc=shape.type==='capsule'\n      ?RAPIER.ColliderDesc.capsule(Math.max(0,shape.size.y-Math.max(.05,Math.min(shape.size.x,shape.size.z))),Math.max(.05,Math.min(shape.size.x,shape.size.z)))\n      :(shape.type==='sphere'?RAPIER.ColliderDesc.ball(Math.max(shape.size.x,shape.size.y,shape.size.z)):RAPIER.ColliderDesc.cuboid(shape.size.x,shape.size.y,shape.size.z));",
    'Rapier Capsule ColliderDesc'
  );

  // The Inspector offers Box, Sphere and Capsule colliders plus a per-object Sensor / non-blocking toggle.
  main = replaceOnce(
    main,
    "$('physicsSettings').classList.toggle('hidden',!components.some(c=>['Rigidbody','Box Collider','Sphere Collider'].includes(c)));",
    "$('physicsSettings').classList.toggle('hidden',!components.some(c=>['Rigidbody','Box Collider','Sphere Collider','Capsule Collider','Trigger Zone','Water Volume'].includes(c)));",
    'show physics settings for capsule/sensor components'
  );
  main = replaceOnce(
    main,
    "  $('bodyType').value=physics.type||'dynamic';$('physicsFriction').value=physics.friction??0.7;$('frictionValue').textContent=Number($('physicsFriction').value).toFixed(2);$('physicsRestitution').value=physics.restitution??0.15;$('restitutionValue').textContent=Number($('physicsRestitution').value).toFixed(2);",
    "  $('bodyType').value=physics.type||'dynamic';$('physicsFriction').value=physics.friction??0.7;$('frictionValue').textContent=Number($('physicsFriction').value).toFixed(2);$('physicsRestitution').value=physics.restitution??0.15;$('restitutionValue').textContent=Number($('physicsRestitution').value).toFixed(2);\n  let sensorRow=$('physicsSensorRow');if(!sensorRow){sensorRow=document.createElement('div');sensorRow.id='physicsSensorRow';sensorRow.className='property-row ge104-sensor-row';sensorRow.innerHTML='<label for=\"physicsSensorToggle\">Traspasable / Sensor</label><input id=\"physicsSensorToggle\" type=\"checkbox\" aria-label=\"Traspasable / Sensor\">';$('physicsSettings').appendChild(sensorRow);$('physicsSensorToggle').addEventListener('change',event=>{if(!selected)return;window.GorbusEngine?.recordHistory?.('Cambiar Sensor');selected.userData.physics=selected.userData.physics||{type:componentHas(selected,'Rigidbody')?'dynamic':'fixed',friction:0.7,restitution:0.15};selected.userData.physics.isSensor=event.target.checked;markDirty();log(event.target.checked?'Sensor activado: el objeto detectará contactos sin bloquearlos.':'Sensor desactivado: el collider vuelve a bloquear físicamente.','success');});} $('physicsSensorToggle').checked=Boolean(physics.isSensor);$('physicsSensorToggle').disabled=isPlaying;",
    'Inspector sensor toggle'
  );
  main = replaceOnce(
    main,
    "$('physicsSensorToggle').checked=Boolean(physics.isSensor);$('physicsSensorToggle').disabled=isPlaying;",
    "$('physicsSensorToggle').checked=Boolean(physics.isSensor);$('physicsSensorToggle').disabled=isPlaying;const bounceRow=$('physicsRestitution').closest('.property-row');if(bounceRow)bounceRow.classList.toggle('hidden',(physics.type||'dynamic')!=='dynamic');",
    'hide bounce settings for fixed bodies'
  );
  main = replaceOnce(
    main,
    "$('bodyType').addEventListener('change',e=>{if(!selected)return;selected.userData.physics=selected.userData.physics||{type:'dynamic',friction:.7,restitution:.15};selected.userData.physics.type=e.target.value;markDirty();});",
    "$('bodyType').addEventListener('change',e=>{if(!selected)return;selected.userData.physics=selected.userData.physics||{type:'dynamic',friction:.7,restitution:.15};selected.userData.physics.type=e.target.value;const bounceRow=$('physicsRestitution').closest('.property-row');if(bounceRow)bounceRow.classList.toggle('hidden',e.target.value!=='dynamic');markDirty();});",
    'update hidden bounce settings when body type changes'
  );
  main = replaceOnce(
    main,
    "if(name==='Rigidbody'){const current=selected.userData.physics||{};selected.userData.physics={...current,type:'dynamic',friction:current.friction??0.7,restitution:current.restitution??0.15};}else if(['Box Collider','Sphere Collider'].includes(name)){const current=selected.userData.physics||{};selected.userData.physics={...current,type:current.type||'fixed',friction:current.friction??0.7,restitution:current.restitution??0.15};}",
    "if(name==='Rigidbody'){const current=selected.userData.physics||{};selected.userData.physics={...current,type:'dynamic',friction:current.friction??0.7,restitution:current.restitution??0.15};}else if(['Box Collider','Sphere Collider','Capsule Collider'].includes(name)){const current=selected.userData.physics||{};selected.userData.physics={...current,type:current.type||'fixed',friction:current.friction??0.7,restitution:current.restitution??0.15};}",
    'Capsule Collider component defaults'
  );
  main = replaceOnce(
    main,
    "const choices=[['Camera','Cámara del juego · se activa automáticamente durante Play'],['Rigidbody','Cuerpo físico real · se simula al pulsar Play'],['Box Collider','Colisión de caja · Rapier 3D'],['Sphere Collider','Colisión esférica · Rapier 3D']];",
    "const choices=[['Camera','Cámara del juego · se activa automáticamente durante Play'],['Rigidbody','Cuerpo físico real · se simula al pulsar Play'],['Box Collider','Colisión de caja · Rapier 3D'],['Sphere Collider','Colisión esférica · Rapier 3D'],['Capsule Collider','Cápsula nativa · Rapier 3D']];",
    'Capsule Collider component menu'
  );
  main = replaceOnce(
    main,
    '<p class="modal-note">Camera activa la vista del objeto al iniciar Play. Rigidbody y Collider participan en Rapier; un Collider sin Rigidbody será estático.</p>',
    '<p class="modal-note">Camera activa la vista del objeto al iniciar Play. Rigidbody y Box / Sphere / Capsule Collider participan en Rapier; un Collider sin Rigidbody será estático. Traspasable / Sensor detecta contactos sin bloquear el paso.</p>',
    'Capsule component menu note'
  );

  // A native character helper derives forward/right vectors from the active camera quaternion.
  const characterAPI = String.raw`    controlCharacter:(speed=6,jumpImpulse=4.2,playerName='Player')=>{
      const obj=findObject(playerName)||editable.find(item=>labelOf(item).toLowerCase()==='player')||null;
      const body=obj&&physicsBodies.get(obj.uuid);
      if(!obj||!body||!body.isDynamic?.())return false;
      camera.updateMatrixWorld(true);
      const forward=camera.getWorldDirection(new THREE.Vector3());forward.y=0;
      const right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);right.y=0;
      if(forward.lengthSq()<1e-8)forward.set(0,0,1);forward.normalize();
      if(right.lengthSq()<1e-8)right.set(-forward.z,0,forward.x);right.normalize();
      const forwardInput=(keysDown.has('w')?1:0)-(keysDown.has('s')?1:0);
      const strafeInput=(keysDown.has('d')?1:0)-(keysDown.has('a')?1:0);
      const direction=forward.multiplyScalar(forwardInput).add(right.multiplyScalar(strafeInput));
      if(direction.lengthSq()>1)direction.normalize();
      const current=body.linvel();const velocity=Math.max(0,Math.min(80,Number(speed)||6));
      body.setLinvel({x:direction.x*velocity,y:current.y,z:direction.z*velocity},true);
      if(keysJustPressed.has('space')&&Number(jumpImpulse)>0&&isCharacterGrounded(obj,body))body.applyImpulse({x:0,y:Math.max(0,Math.min(40,Number(jumpImpulse)||4.2)),z:0},true);
      return true;
    },`;
  const groundingHelper = String.raw`  const isCharacterGrounded=(obj,body)=>{
    if(!obj||!body||!physicsWorld)return false;
    if(body.linvel().y>.18)return false;
    const bounds=new THREE.Box3().setFromObject(obj);const footY=bounds.min.y;
    if(footY<=.18)return true;
    for(const pair of activePhysicsPairs.values()){
      if(pair.sensorA||pair.sensorB)continue;
      const other=pair.a===obj?pair.b:(pair.b===obj?pair.a:null);
      if(!other)continue;
      if(other.name==='World'&&footY<=.2)return true;
      if(!other.isObject3D)continue;
      const otherBounds=new THREE.Box3().setFromObject(other);
      const overlapX=bounds.max.x>otherBounds.min.x+.02&&bounds.min.x<otherBounds.max.x-.02;
      const overlapZ=bounds.max.z>otherBounds.min.z+.02&&bounds.min.z<otherBounds.max.z-.02;
      if(overlapX&&overlapZ&&footY>=otherBounds.max.y-.16&&footY<=otherBounds.max.y+.2)return true;
    }
    return false;
  };
`;
  main = replaceOnce(main, 'function createLuauBridge(){\n  const findObject=name=>editable.find(obj=>labelOf(obj)===String(name));\n  return Object.freeze({', 'function createLuauBridge(){\n  const findObject=name=>editable.find(obj=>labelOf(obj)===String(name));\n'+groundingHelper+'  return Object.freeze({', 'character grounding helper');
  main = replaceOnce(main, "    setHorizontalVelocity:(name,x=0,z=0)=>{const obj=findObject(name);const body=obj&&componentHas(obj,'Rigidbody')?physicsBodies.get(obj.uuid):null;if(!body)return false;const current=body.linvel();body.setLinvel({x:Number(x)||0,y:current.y,z:Number(z)||0},true);return true;},", "    setHorizontalVelocity:(name,x=0,z=0)=>{const obj=findObject(name);const body=obj&&componentHas(obj,'Rigidbody')?physicsBodies.get(obj.uuid):null;if(!body)return false;const current=body.linvel();body.setLinvel({x:Number(x)||0,y:current.y,z:Number(z)||0},true);return true;},\n"+characterAPI, 'Gorbus.controlCharacter API');

  // Make the live code console useful: Luau errors can jump to their source line.
  main = replaceOnce(
    main,
    "function log(message, type='') {\n  const line = document.createElement('div');\n  line.className = `console-line ${type}`;\n  line.textContent = message;\n  $('consoleLines').appendChild(line);\n  $('consoleLines').scrollTop = $('consoleLines').scrollHeight;\n  $('consoleCount').textContent = $('consoleLines').children.length - 1;\n}",
    String.raw`function log(message, type='') {
  const line = document.createElement('div');
  line.className = 'console-line ' + type;
  const text = String(message ?? '');
  line.appendChild(document.createTextNode(text));
  if(type==='error'){
    const match=text.match(/main\.luau:(\d+)(?::(\d+))?/i)||text.match(/\[string ["']main\.luau["']\]:(\d+)/i);
    const lineNumber=match?Number(match[1]||match[2]):0;
    if(Number.isInteger(lineNumber)&&lineNumber>0){
      const jump=document.createElement('button');jump.type='button';jump.className='console-error-jump';jump.textContent='Ir a línea '+lineNumber;jump.title='Abrir main.luau en la línea '+lineNumber;
      jump.addEventListener('click',()=>{const editor=$('luaEditor');if(!editor)return;document.querySelector('[data-bottom="scripts"]')?.click();const rows=editor.value.split('\n');const start=rows.slice(0,lineNumber-1).reduce((sum,row)=>sum+row.length+1,0);const end=start+(rows[lineNumber-1]?.length||0);editor.focus({preventScroll:true});editor.setSelectionRange(start,end);const lineHeight=parseFloat(getComputedStyle(editor).lineHeight)||18;editor.scrollTop=Math.max(0,(lineNumber-3)*lineHeight);});
      line.appendChild(jump);
    }
  }
  $('consoleLines').appendChild(line);
  $('consoleLines').scrollTop = $('consoleLines').scrollHeight;
  $('consoleCount').textContent = $('consoleLines').children.length - 1;
}`,
    'interactive Luau console error lines'
  );

  // Teach Gorbus AI the new helper and make the scene context explicit and detailed.
  main = replaceOnce(main,
    '- Gorbus.setHorizontalVelocity(name, x, z): cambia X/Z y conserva velocidad vertical; requiere Rigidbody activo.\n',
    '- Gorbus.setHorizontalVelocity(name, x, z): cambia X/Z y conserva velocidad vertical; requiere Rigidbody activo.\n- Gorbus.controlCharacter(speed, jumpImpulse, playerName): controlador WASD nativo relativo a la dirección real de la cámara; admite Capsule Collider + Rigidbody. playerName es opcional y por defecto \"Player\".\n',
    'AI prompt controller API'
  );
  main = replaceOnce(main,
    'CONTEXTO DEL MOTOR: Gorbus Engine usa Luau real mediante luau-web, Three.js y Rapier 3D. NO es Roblox Studio.',
    'CONTEXTO DEL MOTOR: Gorbus Engine usa Luau real mediante luau-web, Three.js y Rapier 3D. El mensaje del usuario incluye el estado REAL y actualizado de la escena, selección actual y scripts existentes: utiliza esos nombres, posiciones, componentes, sensores y cuerpos físicos; no inventes objetos ni componentes que no aparezcan. Si existe un objeto Player, adapta el controlador a su nombre y componentes; prefiere Gorbus.controlCharacter(speed, jumpImpulse, playerName) para WASD relativo a la cámara. NO es Roblox Studio.',
    'AI actual scene context instruction'
  );
  main = replaceOnce(main,
    'const sceneContext={projectName:projectTitle,template:currentTemplate,objects:sceneData.objects.map(({name,type,position,components,scale,prefabType,physics,waypoints,moverSpeed})=>({name,type,position,scale,components,prefabType,physics,waypoints,moverSpeed}))};',
    "const sceneObjectTotal=sceneData.objects.length;\n    const sceneObjects=sceneData.objects.slice(0,120).map(({name,type,position,rotation,visible,color,components,scale,prefabType,physics,waypoints,moverSpeed,doorName,isOpen})=>({name,type,position,rotation,visible,color,scale,components,prefabType,physics,waypoints,moverSpeed,doorName,isOpen}));\n    const selectedSceneObject=window.GorbusEngine?.selected?{name:window.GorbusEngine.selected.userData.displayName||window.GorbusEngine.selected.name,components:window.GorbusEngine.selected.userData.components||[],physics:window.GorbusEngine.selected.userData.physics||null}:null;\n    const sceneContext={projectName:projectTitle,template:currentTemplate,objectCount:sceneObjectTotal,objectsTruncated:sceneObjectTotal>sceneObjects.length,omittedObjectCount:Math.max(0,sceneObjectTotal-sceneObjects.length),selectedObject:selectedSceneObject,objects:sceneObjects,activeScript:'main.luau',availableScripts:Object.keys(projectFiles)};",
    'full authoritative AI scene context'
  );
  main = main.replaceAll('Gorbus Engine 1.0.3','Gorbus Engine 1.0.4').replaceAll('GE 1.0.3','GE 1.0.4');
  return main;
}

export function patchGE104Editor(input) {
  let ge = input;
  ge = replaceOnce(ge,
    '    snapStep: 0.5,',
    '    snapStep: 1,',
    'one meter translation snap step'
  );
  const snapHelper = String.raw`  function setSnapEnabled(enabled, announce = true) {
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
`;
  ge = replaceOnce(ge, '  function makeBox(name, position, size, color, components = [], physics = null, opacity = 1) {', snapHelper+'  function makeBox(name, position, size, color, components = [], physics = null, opacity = 1) {', 'snapping tool controls');
  ge = replaceOnce(ge,
    "      actions.querySelector('[data-ge101-action=\"snap\"]').addEventListener('click', event => {\n        state.snap = !state.snap;\n        event.currentTarget.classList.toggle('active', state.snap);\n        engine.toast(state.snap ? 'Snap activo · paso 0,5 unidades' : 'Snap desactivado');\n      });",
    "      actions.querySelector('[data-ge101-action=\"snap\"]').addEventListener('click', () => setSnapEnabled(!state.snap));",
    'unified snap toggle'
  );
  ge = replaceOnce(ge,
    '    rearrangeWorkspace();\n    addEditorControls();',
    '    rearrangeWorkspace();\n    addEditorControls();\n    installToolMagnets();',
    'install magnet buttons'
  );
  ge = ge.replaceAll('Gorbus Engine 1.0.3','Gorbus Engine 1.0.4').replaceAll('GE 1.0.3','GE 1.0.4');
  return ge;
}

export function patchGE104CSS(input) {
  if (input.includes('.console-error-jump')) return input;
  return input + '\n' + String.raw`/* GE 1.0.4 */
.console-error-jump{display:inline-flex;align-items:center;min-height:20px;margin-left:9px;padding:0 7px;border:1px solid rgba(238,104,104,.35);border-radius:5px;background:rgba(176,66,66,.12);color:#f3a1a1;font:inherit;font-size:10px;cursor:pointer}
.console-error-jump:hover{border-color:rgba(255,130,130,.65);background:rgba(176,66,66,.22);color:#ffd0d0}
.ge104-sensor-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.ge104-sensor-row input{accent-color:#8c7bff;width:15px;height:15px;cursor:pointer}
.ge101-tool-magnet{width:23px;height:23px;display:inline-grid;place-items:center;align-self:center;margin:0 1px 0 -2px;padding:0;border:1px solid rgba(142,132,188,.18);border-radius:5px;background:rgba(22,27,39,.8);color:#8792aa;cursor:pointer;transition:background .15s,border-color .15s,color .15s}
.ge101-tool-magnet svg{width:13px;height:13px}
.ge101-tool-magnet:hover{border-color:rgba(164,149,255,.48);color:#c7beff}
.ge101-tool-magnet.active{border-color:rgba(155,139,255,.55);background:rgba(126,106,228,.16);color:#d0c7ff;box-shadow:0 0 12px rgba(124,102,222,.18)}
`; 
}
