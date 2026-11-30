import { readFileSync, writeFileSync } from 'node:fs';

const mainPath = 'src/main.js';
const htmlPath = 'index.html';
let main = readFileSync(mainPath, 'utf8');
let html = readFileSync(htmlPath, 'utf8');

function replaceOnce(source, oldText, newText, description) {
  const first = source.indexOf(oldText);
  if (first < 0) throw new Error('GE 1.0.1 patch could not find: ' + description);
  if (source.indexOf(oldText, first + oldText.length) >= 0) throw new Error('GE 1.0.1 patch found duplicate anchor: ' + description);
  return source.slice(0, first) + newText + source.slice(first + oldText.length);
}

// Preserve history metadata in project files so Undo/Redo can restore prefabs too.
main = replaceOnce(
  main,
  "components:obj.userData.components||[],physics:obj.userData.physics||null};})};",
  "components:obj.userData.components||[],physics:obj.userData.physics||null,prefabType:obj.userData.prefabType||null,waypoints:obj.userData.waypoints||null,moverSpeed:obj.userData.moverSpeed||null,moverIndex:obj.userData.moverIndex||null,doorName:obj.userData.doorName||null,doorUuid:obj.userData.doorUuid||null,isOpen:obj.userData.isOpen||false};})};",
  'serializeScene prefab metadata'
);
main = replaceOnce(
  main,
  "obj.userData.physics=item.physics||null;addEditable(obj,item.name||'Object',item.kind||'MESH',{components:item.components||[]});",
  "obj.userData.physics=item.physics||null;obj.userData.prefabType=item.prefabType||null;obj.userData.waypoints=item.waypoints||null;obj.userData.moverSpeed=item.moverSpeed||2;obj.userData.moverIndex=item.moverIndex||0;obj.userData.doorName=item.doorName||null;obj.userData.doorUuid=item.doorUuid||null;obj.userData.isOpen=Boolean(item.isOpen);addEditable(obj,item.name||'Object',item.kind||'MESH',{components:item.components||[]});",
  'loadSceneData prefab metadata'
);

// Record the state before destructive/editor actions. The runtime guards duplicate snapshots.
main = replaceOnce(
  main,
  "function renameObject(obj=selected){if(!obj)return;openModal('Renombrar objeto',`<label class=\"modal-note\" for=\"renameInput\">Nombre del objeto</label><input id=\"renameInput\" class=\"modal-input\" maxlength=\"40\" value=\"${escapeHtml(labelOf(obj))}\" />`,[{label:'Cancelar',action:closeModal},{label:'Guardar',primary:true,action:()=>{const v=$('renameInput').value.trim();if(v){setLabel(obj,v);refreshHierarchy();populateInspector();markDirty();}closeModal();}}]);setTimeout(()=>$('renameInput')?.focus(),30);}",
  "function renameObject(obj=selected){if(!obj)return;openModal('Renombrar objeto',`<label class=\"modal-note\" for=\"renameInput\">Nombre del objeto</label><input id=\"renameInput\" class=\"modal-input\" maxlength=\"40\" value=\"${escapeHtml(labelOf(obj))}\" />`,[{label:'Cancelar',action:closeModal},{label:'Guardar',primary:true,action:()=>{const v=$('renameInput').value.trim();if(v){window.GorbusEngine?.recordHistory?.('Renombrar objeto');setLabel(obj,v);refreshHierarchy();populateInspector();markDirty();}closeModal();}}]);setTimeout(()=>$('renameInput')?.focus(),30);}",
  'rename modal history hook'
);
main = replaceOnce(main, "  list.push(name);", "  window.GorbusEngine?.recordHistory?.('Añadir componente');list.push(name);", 'component history hook');

main = replaceOnce(
  main,
  "function addEditable(obj, name, type, opts={}) {\n  setLabel(obj, name);",
  "function addEditable(obj, name, type, opts={}) {\n  window.GorbusEngine?.recordHistory?.('Crear objeto');\n  setLabel(obj, name);",
  'addEditable history hook'
);
main = replaceOnce(
  main,
  "function deleteObject(obj=selected) {\n  if(!obj) return;",
  "function deleteObject(obj=selected) {\n  if(!obj) return;\n  window.GorbusEngine?.recordHistory?.('Eliminar objeto');",
  'deleteObject history hook'
);
main = replaceOnce(
  main,
  "transform.addEventListener('dragging-changed', e => { orbit.enabled = !e.value && !isPlaying; });",
  "transform.addEventListener('dragging-changed', e => { if(e.value) window.GorbusEngine?.recordHistory?.('Transformar objeto'); orbit.enabled = !e.value && !isPlaying; });",
  'transform history hook'
);
main = replaceOnce(
  main,
  "selected[prop][axis]=value*mult;",
  "window.GorbusEngine?.recordHistory?.('Cambiar propiedades');selected[prop][axis]=value*mult;",
  'inspector transform history hook'
);
main = replaceOnce(
  main,
  "if(selected&&$('objectName').value.trim()){setLabel(selected,$('objectName').value.trim());",
  "if(selected&&$('objectName').value.trim()){window.GorbusEngine?.recordHistory?.('Renombrar objeto');setLabel(selected,$('objectName').value.trim());",
  'rename history hook'
);

// Mark newly saved scenes as GE 1.0.1 while preserving backwards compatibility.
main = main.replace("format:'GorbusScene',version:6,project:projectTitle,createdWith:'Gorbus Engine 0.6'", "format:'GorbusScene',version:7,project:projectTitle,createdWith:'Gorbus Engine 1.0.1'");
main = main.replace("sceneData.createdWith='Gorbus Engine 0.5';sceneData.version=4;", "sceneData.createdWith='Gorbus Engine 1.0.1';sceneData.version=7;");

// Stronger GE 1.0.1 coding instructions go into the actual system prompt sent to Puter.
const systemStart = main.indexOf('const GORBUS_AI_SYSTEM = `');
if (systemStart < 0) throw new Error('GE 1.0.1 patch could not find GORBUS_AI_SYSTEM.');
const systemEnd = main.indexOf('`;', systemStart + 26);
if (systemEnd < 0) throw new Error('GE 1.0.1 patch could not find end of GORBUS_AI_SYSTEM.');
const gePrompt = `\n\nGE 1.0.1 — FLUJO DE TRABAJO DE JUEGOS:\n- Trabaja como un agente de programación cuidadoso: entiende la petición, inspecciona el proyecto y presenta un plan corto antes del resultado.\n- Prioriza un juego pequeño y realmente jugable. main.luau es el punto de entrada que se ejecuta; no inventes un sistema de módulos ni APIs.\n- Usa los prefabs, cámaras y eventos GE 1.0.1 que aparecen en el contexto. Los Trigger Zone y Water Volume son sensores; los colliders normales son sólidos.\n- Los callbacks Luau disponibles son onCollisionEnter(a, b), onCollisionExit(a, b), onTriggerEnter(trigger, other) y onTriggerExit(trigger, other).\n- Gorbus.raycast(ox, oy, oz, dx, dy, dz, maxDistance) devuelve una tabla con nombre del objeto, posición del impacto y distancia, o nil. Es una consulta general de escena, no asumas que hay un sistema de combate.\n- Gorbus.setCameraMode(mode, duration) admite orbit, third-person, top-down y first-person; Gorbus.cameraTo(...) interpola una cámara.\n- Gorbus.getSpawnPosition() devuelve las coordenadas del Spawn Point y Gorbus.spawnAt(name) recoloca un objeto en ese punto.\n- Gorbus.setMoverSpeed(name, speed) y Gorbus.addWaypoint(name, x, y, z) configuran prefabs Kinematic Mover.\n- Para mover plataformas kinematic configura waypoints con Gorbus.setMoverSpeed y Gorbus.addWaypoint. El runtime ejecuta automáticamente main.luau; no inventes require, módulos ni APIs Roblox. No afirmes que un objeto tiene Rigidbody si no tiene el componente.\n- Antes de entregar, revisa sintaxis con Luau, nombres, argumentos, colisiones, temporizadores y reinicio. Si hay errores de compilación, corrige el archivo completo y vuelve a revisarlo.\n- No marques una función como terminada si no puede probarse con la API actual. Explica los límites reales, sin rellenar con pseudocódigo.\n`;
if (!main.includes('GE 1.0.1 — FLUJO DE TRABAJO DE JUEGOS')) {
  main = main.slice(0, systemEnd) + gePrompt + main.slice(systemEnd);
}

// Improve AI context: include prefab and physics metadata, not just visible geometry.
main = replaceOnce(
  main,
  "sceneData.objects.map(({name,type,position,components,scale})=>({name,type,position,scale,components}))",
  "sceneData.objects.map(({name,type,position,components,scale,prefabType,physics,waypoints,moverSpeed})=>({name,type,position,scale,components,prefabType,physics,waypoints,moverSpeed}))",
  'Gorbus AI scene context'
);

// Rapier collision event queue and overlap bookkeeping.
main = replaceOnce(
  main,
  "let physicsBodies = new Map();\nlet physicsAccumulator = 0;",
  "let physicsBodies = new Map();\nlet physicsColliderObjects = new Map();\nlet activePhysicsPairs = new Map();\nlet physicsEventQueue = null;\nlet physicsAccumulator = 0;",
  'Rapier event state'
);

const oldPhysicsBody = `function createPhysicsBody(obj){
  if(!physicsWorld||physicsBodies.has(obj.uuid)||kindOf(obj)==='LIGHT')return;
  const hasRigid=componentHas(obj,'Rigidbody');
  const hasCollider=componentHas(obj,'Box Collider')||componentHas(obj,'Sphere Collider')||hasRigid;
  if(!hasCollider)return;
  const config=obj.userData.physics||{type:hasRigid?'dynamic':'fixed',friction:.7,restitution:.15};
  const bodyType=!hasRigid?'fixed':(config.type||'dynamic');
  obj.updateWorldMatrix(true,false);
  const pos=obj.getWorldPosition(new THREE.Vector3());
  const q=obj.getWorldQuaternion(new THREE.Quaternion());
  let desc=bodyType==='fixed'?RAPIER.RigidBodyDesc.fixed():bodyType==='kinematic'?RAPIER.RigidBodyDesc.kinematicPositionBased():RAPIER.RigidBodyDesc.dynamic();
  desc=desc.setTranslation(pos.x,pos.y,pos.z).setRotation({x:q.x,y:q.y,z:q.z,w:q.w}).setCanSleep(true);
  const body=physicsWorld.createRigidBody(desc);
  const shape=objectPhysicsShape(obj);
  const colliderDesc=shape.type==='sphere'
    ?RAPIER.ColliderDesc.ball(Math.max(shape.size.x,shape.size.y,shape.size.z))
    :RAPIER.ColliderDesc.cuboid(shape.size.x,shape.size.y,shape.size.z);
  colliderDesc.setFriction(Number(config.friction??.7)).setRestitution(Number(config.restitution??.15));
  physicsWorld.createCollider(colliderDesc,body);
  physicsBodies.set(obj.uuid,body);
}`;
const newPhysicsBody = `function createPhysicsBody(obj){
  if(!physicsWorld||physicsBodies.has(obj.uuid)||kindOf(obj)==='LIGHT')return;
  const config=obj.userData.physics||{};
  const isTerrain=obj.userData.prefabType==='terrain';
  const isSensor=Boolean(config.isSensor||componentHas(obj,'Trigger Zone')||componentHas(obj,'Water Volume')||obj.userData.prefabType==='coin'||obj.userData.prefabType==='button');
  const requestedType=config.type||(componentHas(obj,'Rigidbody')?'dynamic':'fixed');
  const hasRigid=componentHas(obj,'Rigidbody')||requestedType==='dynamic'||requestedType==='kinematic';
  const hasCollider=isTerrain||componentHas(obj,'Box Collider')||componentHas(obj,'Sphere Collider')||hasRigid||isSensor;
  if(!hasCollider)return;
  const bodyType=isTerrain?'fixed':(!hasRigid?'fixed':requestedType);
  obj.updateWorldMatrix(true,false);
  const pos=obj.getWorldPosition(new THREE.Vector3());
  const q=obj.getWorldQuaternion(new THREE.Quaternion());
  let desc=bodyType==='fixed'?RAPIER.RigidBodyDesc.fixed():bodyType==='kinematic'?RAPIER.RigidBodyDesc.kinematicPositionBased():RAPIER.RigidBodyDesc.dynamic();
  desc=desc.setTranslation(pos.x,pos.y,pos.z).setRotation({x:q.x,y:q.y,z:q.z,w:q.w}).setCanSleep(true);
  if(bodyType==='dynamic'){
    if(typeof desc.setCcdEnabled==='function')desc.setCcdEnabled(true);
    if(typeof desc.setLinearDamping==='function')desc.setLinearDamping(Number(config.linearDamping??.025));
    if(typeof desc.setAngularDamping==='function')desc.setAngularDamping(Number(config.angularDamping??.08));
  }
  const body=physicsWorld.createRigidBody(desc);
  let colliderDesc;
  if(isTerrain){
    const mesh=obj.isMesh?obj:obj.children.find(child=>child.isMesh);
    const geometry=mesh?.geometry;
    const positionAttribute=geometry?.attributes?.position;
    if(!geometry||!positionAttribute||!geometry.index){
      physicsWorld.removeRigidBody(body);
      log('El terreno necesita una geometría indexada para generar colisiones.','error');
      return;
    }
    const worldScale=mesh.getWorldScale(new THREE.Vector3());
    const vertices=new Float32Array(positionAttribute.count*3);
    for(let i=0;i<positionAttribute.count;i++){
      vertices[i*3]=positionAttribute.getX(i)*worldScale.x;
      vertices[i*3+1]=positionAttribute.getY(i)*worldScale.y;
      vertices[i*3+2]=positionAttribute.getZ(i)*worldScale.z;
    }
    const indices=new Uint32Array(geometry.index.array);
    colliderDesc=RAPIER.ColliderDesc.trimesh(vertices,indices);
  }else{
    const shape=objectPhysicsShape(obj);
    colliderDesc=shape.type==='sphere'
      ?RAPIER.ColliderDesc.ball(Math.max(shape.size.x,shape.size.y,shape.size.z))
      :RAPIER.ColliderDesc.cuboid(shape.size.x,shape.size.y,shape.size.z);
  }
  colliderDesc.setFriction(Number(config.friction??(isTerrain ? .92 : .7))).setRestitution(Number(config.restitution??.08));
  if(Number.isFinite(Number(config.density))&&Number(config.density)>0&&!isTerrain)colliderDesc.setDensity(Number(config.density));
  if(isSensor)colliderDesc.setSensor(true);
  if(RAPIER.ActiveEvents?.COLLISION_EVENTS!==undefined)colliderDesc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
  const collider=physicsWorld.createCollider(colliderDesc,body);
  physicsBodies.set(obj.uuid,body);
  physicsColliderObjects.set(collider.handle,obj);
}`;
main = replaceOnce(main, oldPhysicsBody, newPhysicsBody, 'Rapier body creation');

const oldBuild = `function buildPhysicsWorld(){
  physicsWorld=new RAPIER.World({x:0,y:-9.81,z:0});physicsWorld.timestep=1/60;physicsBodies.clear();physicsAccumulator=0;physicsSnapshots.clear();
  // Suelo físico invisible: y=0. No depende de la cuadrícula visual.
  const floorBody=physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0,-.12,0));
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(80,.12,80).setFriction(.9).setRestitution(.05),floorBody);
  editable.forEach(obj=>{
    physicsSnapshots.set(obj.uuid,{position:obj.position.clone(),quaternion:obj.quaternion.clone(),scale:obj.scale.clone(),visible:obj.visible});
    createPhysicsBody(obj);
  });
}`;
const newBuild = `function buildPhysicsWorld(){
  physicsWorld=new RAPIER.World({x:0,y:-9.81,z:0});
  physicsWorld.timestep=1/60;
  if(physicsWorld.integrationParameters)physicsWorld.integrationParameters.numSolverIterations=8;
  physicsBodies.clear();physicsColliderObjects.clear();activePhysicsPairs.clear();physicsAccumulator=0;physicsSnapshots.clear();
  physicsEventQueue=new RAPIER.EventQueue(true);
  // Suelo físico: un plano fijo con fricción. No depende de la cuadrícula visual.
  const floorBody=physicsWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0,-.12,0));
  const floorCollider=physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(80,.12,80).setFriction(.9).setRestitution(.02).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),floorBody);
  physicsColliderObjects.set(floorCollider.handle,{name:'World',userData:{}});
  editable.forEach(obj=>{
    physicsSnapshots.set(obj.uuid,{position:obj.position.clone(),quaternion:obj.quaternion.clone(),scale:obj.scale.clone(),visible:obj.visible,physics:obj.userData.physics?{...obj.userData.physics}:null,isOpen:Boolean(obj.userData.isOpen),moverIndex:Number(obj.userData.moverIndex||0),waypoints:Array.isArray(obj.userData.waypoints)?obj.userData.waypoints.map(point=>[...point]):null});
    createPhysicsBody(obj);
  });
}`;
main = replaceOnce(main, oldBuild, newBuild, 'Rapier world setup');
main = replaceOnce(
  main,
  "editable.forEach(obj=>{const snap=physicsSnapshots.get(obj.uuid);if(snap){obj.position.copy(snap.position);obj.quaternion.copy(snap.quaternion);obj.scale.copy(snap.scale);obj.visible=snap.visible;}});",
  "editable.forEach(obj=>{const snap=physicsSnapshots.get(obj.uuid);if(snap){obj.position.copy(snap.position);obj.quaternion.copy(snap.quaternion);obj.scale.copy(snap.scale);obj.visible=snap.visible;obj.userData.physics=snap.physics?{...snap.physics}:null;obj.userData.isOpen=snap.isOpen;if(snap.moverIndex!==undefined)obj.userData.moverIndex=snap.moverIndex;if(snap.waypoints)obj.userData.waypoints=snap.waypoints.map(point=>[...point]);}});",
  'restore prefab runtime state after Play'
);

const oldClear = `function clearPhysicsWorld(){
  if(physicsWorld){physicsWorld.free();physicsWorld=null;}
  physicsBodies.clear();physicsSnapshots.clear();physicsAccumulator=0;
}`;
const newClear = `function clearPhysicsWorld(){
  if(physicsEventQueue){physicsEventQueue.free();physicsEventQueue=null;}
  if(physicsWorld){physicsWorld.free();physicsWorld=null;}
  physicsBodies.clear();physicsColliderObjects.clear();activePhysicsPairs.clear();physicsSnapshots.clear();physicsAccumulator=0;
}`;
main = replaceOnce(main, oldClear, newClear, 'Rapier cleanup');

const physicsHelpers = `
function dispatchLuauPhysicsEvent(eventName,a,b){
  if(!a||!b||!luauState)return;
  const callback=luauState.env?.global?.get?.(eventName);
  if(typeof callback==='function')Promise.resolve(callback(labelOf(a),labelOf(b))).catch(error=>log('Evento Luau '+eventName+': '+(error?.message||error),'error'));
}
function stepPhysics(){
  if(!physicsWorld)return;
  window.GorbusEngine?.updatePrefabs?.(1/60);
  physicsWorld.step(physicsEventQueue||undefined);
  if(physicsEventQueue){
    physicsEventQueue.drainCollisionEvents((handleA,handleB,started)=>{
      const a=physicsColliderObjects.get(handleA),b=physicsColliderObjects.get(handleB);
      if(!a||!b)return;
      const pairKey=handleA<handleB?handleA+':'+handleB:handleB+':'+handleA;
      const sensorA=Boolean(a.userData.physics?.isSensor||componentHas(a,'Trigger Zone')||componentHas(a,'Water Volume')||['coin','button'].includes(a.userData.prefabType));
      const sensorB=Boolean(b.userData.physics?.isSensor||componentHas(b,'Trigger Zone')||componentHas(b,'Water Volume')||['coin','button'].includes(b.userData.prefabType));
      if(started)activePhysicsPairs.set(pairKey,{a,b,sensorA,sensorB});else activePhysicsPairs.delete(pairKey);
      if(sensorA||sensorB){
        const trigger=sensorA?a:b,other=sensorA?b:a;
        dispatchLuauPhysicsEvent(started?'onTriggerEnter':'onTriggerExit',trigger,other);
      }else dispatchLuauPhysicsEvent(started?'onCollisionEnter':'onCollisionExit',a,b);
      window.GorbusEngine?.handlePhysicsEvent?.('physics',a,b,started);
    });
  }
  // Basic buoyancy: lift follows the submerged AABB fraction; drag resists motion on all axes.
  for(const pair of activePhysicsPairs.values()){
    const water=pair.a.userData.prefabType==='water-volume'?pair.a:(pair.b.userData.prefabType==='water-volume'?pair.b:null);
    if(!water)continue;
    const other=water===pair.a?pair.b:pair.a;
    const body=physicsBodies.get(other.uuid);
    const dynamic=body&&(typeof body.isDynamic==='function'?body.isDynamic():other.userData.physics?.type==='dynamic');
    if(!dynamic)continue;
    const waterBounds=new THREE.Box3().setFromObject(water);
    const objectBounds=new THREE.Box3().setFromObject(other);
    const height=Math.max(.08,objectBounds.max.y-objectBounds.min.y);
    const submergedHeight=Math.max(0,Math.min(objectBounds.max.y,waterBounds.max.y)-Math.max(objectBounds.min.y,waterBounds.min.y));
    const submerged=THREE.MathUtils.clamp(submergedHeight/height,0,1);
    if(submerged<=0)continue;
    const mass=Math.max(.1,body.mass());
    const velocity=body.linvel();
    const drag=2.25*submerged;
    const lift=mass*9.81*1.06*submerged;
    body.addForce({x:-velocity.x*mass*drag,y:lift-velocity.y*mass*1.7*submerged,z:-velocity.z*mass*drag},true);
  }
}
`;
main = replaceOnce(main, 'function updateBodyTransform(obj){', physicsHelpers + '\nfunction updateBodyTransform(obj){', 'physics event helper insertion');

main = main.replaceAll('physicsWorld.step();syncPhysicsToScene();', 'stepPhysics();syncPhysicsToScene();');
main = main.replaceAll('physicsWorld.step();physicsAccumulator-=fixedStep;', 'stepPhysics();physicsAccumulator-=fixedStep;');
if (main.includes('physicsWorld.step();syncPhysicsToScene();') || main.includes('physicsWorld.step();physicsAccumulator')) {
  throw new Error('GE 1.0.1 patch did not replace every physics step call.');
}

// Luau raycast and camera control helpers. Raycast is a generic scene query.
main = replaceOnce(
  main,
  "getTime:()=>performance.now()/1000",
  `raycast:(ox=0,oy=0,oz=0,dx=0,dy=0,dz=-1,maxDistance=100)=>{
      if(!physicsWorld||!RAPIER)return null;
      const origin=new THREE.Vector3(Number(ox)||0,Number(oy)||0,Number(oz)||0);
      const direction=new THREE.Vector3(Number(dx)||0,Number(dy)||0,Number(dz)||-1);
      if(direction.lengthSq()<1e-8)return null;direction.normalize();
      const hit=physicsWorld.castRay(new RAPIER.Ray(origin,direction),Math.max(.01,Number(maxDistance)||100),true);
      if(!hit)return null;
      const point=origin.clone().addScaledVector(direction,hit.timeOfImpact);
      const object=physicsColliderObjects.get(hit.collider.handle);
      return {name:object?labelOf(object):'World',x:point.x,y:point.y,z:point.z,distance:hit.timeOfImpact};
    },
    setCameraMode:(mode,duration=.45)=>Boolean(window.GorbusEngine?.setCameraMode?.(String(mode),Number(duration)||.45)),
    cameraTo:(x,y,z,tx=0,ty=0,tz=0,duration=.6)=>Boolean(window.GorbusEngine?.cameraTo?.(Number(x)||0,Number(y)||0,Number(z)||0,Number(tx)||0,Number(ty)||0,Number(tz)||0,Number(duration)||.6)),
    getSpawnPosition:()=>{const spawn=editable.find(obj=>obj.userData.prefabType==='spawn-point');return spawn?[spawn.position.x,spawn.position.y,spawn.position.z]:[0,1,0];},
    spawnAt:(name)=>{const target=findObject(name);if(!target)return false;const spawn=editable.find(obj=>obj.userData.prefabType==='spawn-point');const point=spawn?spawn.position.clone():new THREE.Vector3(0,1,0);point.y+=.75;target.position.copy(point);updateBodyTransform(target);const body=physicsBodies.get(target.uuid);if(body&&typeof body.isDynamic==='function'&&body.isDynamic()){body.setLinvel({x:0,y:0,z:0},true);body.setAngvel({x:0,y:0,z:0},true);}return true;},
    setMoverSpeed:(name,speed)=>{const mover=findObject(name);if(!mover||mover.userData.prefabType!=='kinematic-mover')return false;mover.userData.moverSpeed=Math.max(.05,Math.min(30,Number(speed)||2));return true;},
    addWaypoint:(name,x,y,z)=>{const mover=findObject(name);if(!mover||mover.userData.prefabType!=='kinematic-mover')return false;if(!Array.isArray(mover.userData.waypoints))mover.userData.waypoints=[];mover.userData.waypoints.push([Number(x)||0,Number(y)||0,Number(z)||0]);mover.userData.moverIndex=0;return true;},
    getTime:()=>performance.now()/1000`,
  'Luau raycast and camera API'
);

// Restore prefab visuals, including the generated island terrain, when opening saved scenes.
const terrainRestoreHelper = [
  'function createGETerrainGeometry(){',
  '  const segments=92,width=22,geometry=new THREE.PlaneGeometry(width,width,segments,segments);',
  '  const positions=geometry.attributes.position,colors=[],color=new THREE.Color();',
  '  for(let i=0;i<positions.count;i++){',
  '    const x=positions.getX(i)/width,z=positions.getY(i)/width;',
  '    const ridge=Math.sin(x*13.2+Math.cos(z*8.5))*Math.cos(z*11.4-x*5.1);',
  '    const detail=Math.sin(x*35)*Math.cos(z*29)*.045;',
  '    const broad=Math.sin(x*5.7+z*3.1)*.35+Math.cos(z*6.3-x*2.4)*.27;',
  '    const height=.8+Math.max(-.65,(ridge*.9+broad+detail)*1.05);positions.setZ(i,height);',
  '    const altitude=THREE.MathUtils.clamp((height-.15)/1.8,0,1);',
  "    if(altitude<.23)color.set('#53634d');else if(altitude<.58)color.set('#75815a');else if(altitude<.79)color.set('#77776c');else color.set('#b8c1c6');",
  '    const variation=.88+.12*Math.sin(i*.17);colors.push(color.r*variation,color.g*variation,color.b*variation);',
  '  }',
  '  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();geometry.rotateX(-Math.PI/2);return geometry;',
  '}'
].join('\n');
main = replaceOnce(main, 'function loadSceneData(data){', terrainRestoreHelper + '\nfunction loadSceneData(data){', 'terrain geometry restore helper');

const oldPrefabGeometry = "let geo=t==='sphere'?new THREE.SphereGeometry(.68,32,20):t==='cylinder'?new THREE.CylinderGeometry(.55,.55,1.2,32):t==='cone'?new THREE.ConeGeometry(.65,1.3,32):t==='torus'?new THREE.TorusGeometry(.6,.2,14,36):t==='capsule'?new THREE.CapsuleGeometry(.45,.8,6,16):t==='plane'?new THREE.PlaneGeometry(2,2):new THREE.BoxGeometry(1.2,1.2,1.2);obj=new THREE.Mesh(geo,makeMaterial(item.color||defaultColor));if(t==='plane')obj.rotation.x=-Math.PI/2;";
const newPrefabGeometry = "let geo=item.prefabType==='terrain'?createGETerrainGeometry():t==='coin'?new THREE.TorusGeometry(.32,.105,14,32):t==='sphere'?new THREE.SphereGeometry(.68,32,20):t==='cylinder'?new THREE.CylinderGeometry(.55,.55,1.2,32):t==='cone'?new THREE.ConeGeometry(.65,1.3,32):t==='torus'?new THREE.TorusGeometry(.6,.2,14,36):t==='capsule'?new THREE.CapsuleGeometry(.45,.8,6,16):t==='plane'?new THREE.PlaneGeometry(2,2):new THREE.BoxGeometry(1.2,1.2,1.2);const restoredMat=item.prefabType==='terrain'?new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96,metalness:0}):item.prefabType==='trigger-zone'?new THREE.MeshStandardMaterial({color:item.color||'#7b6cff',transparent:true,opacity:.17,depthWrite:false,side:THREE.DoubleSide}):item.prefabType==='water-volume'?new THREE.MeshStandardMaterial({color:item.color||'#279bc9',transparent:true,opacity:.23,depthWrite:false,side:THREE.DoubleSide}):item.prefabType==='coin'?new THREE.MeshStandardMaterial({color:item.color||'#f3c75d',metalness:.78,roughness:.25,emissive:'#5e3a05',emissiveIntensity:.24}):makeMaterial(item.color||defaultColor);if(item.prefabType==='terrain'){obj=new THREE.Group();obj.add(new THREE.Mesh(geo,restoredMat));const rock=new THREE.Mesh(new THREE.CylinderGeometry(7.2,9.3,2.5,64,3,false),new THREE.MeshStandardMaterial({color:'#514b46',roughness:.98,metalness:0,flatShading:true}));rock.position.y=-.85;obj.add(rock);}else{obj=new THREE.Mesh(geo,restoredMat);}if(t==='plane')obj.rotation.x=-Math.PI/2;if(item.prefabType==='coin')obj.rotation.x=Math.PI/2;";
main = replaceOnce(main, oldPrefabGeometry, newPrefabGeometry, 'prefab geometry restore');
main = replaceOnce(main, "if(item.kind==='EMPTY'){obj=new THREE.Group();}", "if(item.kind==='EMPTY'){obj=new THREE.Group();if(item.prefabType==='spawn-point'){const ring=new THREE.Mesh(new THREE.TorusGeometry(.62,.055,10,44),new THREE.MeshStandardMaterial({color:'#40d6c3',emissive:'#0b665c',emissiveIntensity:.5,metalness:.35,roughness:.4}));ring.rotation.x=Math.PI/2;ring.position.y=.05;obj.add(ring);const marker=new THREE.Mesh(new THREE.ConeGeometry(.22,.7,18),new THREE.MeshStandardMaterial({color:'#8ef3e2',emissive:'#1b746a',emissiveIntensity:.65}));marker.position.y=.55;obj.add(marker);}}", 'spawn point restore');

// Expose the safe editor bridge used by the GE 1.0.1 modules.
const engineBridge = `window.GorbusEngine={
  THREE,scene,camera,renderer,orbit,transform,viewport,grid,axes,
  get editable(){return editable;},get selected(){return selected;},get isPlaying(){return isPlaying;},get currentTool(){return currentTool;},get physicsWorld(){return physicsWorld;},get physicsBodies(){return physicsBodies;},get physicsColliderObjects(){return physicsColliderObjects;},get RAPIER(){return RAPIER;},get luauState(){return luauState;},
  addEditable,createPrimitive,createLight,uniqueName,selectObject,deleteObject,duplicateObject,focusSelection,markDirty,markSaved,log,toast,serializeScene,loadSceneData,updateBodyTransform,updateInspectorValues,updateReadout,resize,
  renderViewport:null,updateCamera:null,updatePrefabs:null,handlePhysicsEvent:null,onPhysicsEvent:null,recordHistory:null,
  cameraTo:(x,y,z,tx,ty,tz,duration=.6)=>{const cameraState=window.GorbusGE101?.state;if(!cameraState)return false;const fromPosition=camera.position.clone(),fromTarget=orbit.target.clone();const toPosition=new THREE.Vector3(x,y,z),toTarget=new THREE.Vector3(tx,ty,tz);cameraState.cameraMode='cinematic';cameraState.transition={fromPosition,toPosition,fromTarget,toTarget,elapsed:0,duration:Math.max(.05,Number(duration)||.6)};orbit.enabled=false;return true;},
};
`;
main = replaceOnce(main, 'let previousFrame=performance.now();', engineBridge + '\nlet previousFrame=performance.now();', 'public GE 1.0.1 engine bridge');

// Camera + post-processing hooks in the render loop.
main = replaceOnce(
  main,
  "if(!paused){orbit.update();renderer.render(scene,camera);}",
  "if(!paused){window.GorbusEngine?.updateCamera?.(frameDelta);orbit.update();if(window.GorbusEngine?.renderViewport)window.GorbusEngine.renderViewport();else renderer.render(scene,camera);}",
  'render loop hook'
);

// Add the GE 1.0.1 runtime only once and update the visible version labels.
if (!html.includes('/src/ge101.js')) {
  const bodyEnd = html.lastIndexOf('</body>');
  if (bodyEnd < 0) throw new Error('GE 1.0.1 could not locate </body> in index.html.');
  html = html.slice(0, bodyEnd) + '\n<script type="module" src="/src/ge101.js"></script>\n' + html.slice(bodyEnd);
}
html = html
  .replaceAll('Gorbus Engine 0.6', 'Gorbus Engine 1.0.1')
  .replaceAll('PREVIEW 0.6', 'GE 1.0.1')
  .replaceAll('ENGINE · 0.6', 'ENGINE · 1.0.1')
  .replaceAll('Engine 0.6', 'Engine 1.0.1');


// GE sky dome: soft cloud gradient matching the mountain-island Scene view.
const skyInit = [
  "const skyCanvas=document.createElement('canvas');skyCanvas.width=1024;skyCanvas.height=512;",
  "const skyContext=skyCanvas.getContext('2d');const skyGradient=skyContext.createLinearGradient(0,0,0,512);",
  "skyGradient.addColorStop(0,'#101a2d');skyGradient.addColorStop(.36,'#3c506d');skyGradient.addColorStop(.62,'#8190a0');skyGradient.addColorStop(1,'#202a3a');skyContext.fillStyle=skyGradient;skyContext.fillRect(0,0,1024,512);",
  "[[155,130,210,68],[390,95,240,72],[690,145,240,86],[890,92,180,58],[260,310,260,70],[745,330,300,82]].forEach(([x,y,rx,ry])=>{const cloud=skyContext.createRadialGradient(x,y,8,x,y,rx);cloud.addColorStop(0,'rgba(196,207,218,.36)');cloud.addColorStop(.45,'rgba(150,171,193,.18)');cloud.addColorStop(1,'rgba(100,125,152,0)');skyContext.fillStyle=cloud;skyContext.beginPath();skyContext.ellipse(x,y,rx,ry,0,0,Math.PI*2);skyContext.fill();});",
  "const skyTexture=new THREE.CanvasTexture(skyCanvas);skyTexture.mapping=THREE.EquirectangularReflectionMapping;skyTexture.colorSpace=THREE.SRGBColorSpace;scene.background=skyTexture;scene.fog=new THREE.Fog('#596a80',30,112);"
].join('\n');
main = replaceOnce(main, "scene.background = new THREE.Color('#1b2230');\nscene.fog = new THREE.Fog('#1b2230', 24, 72);", skyInit, 'GE cloudy sky background');

// GE visual pass: real soft shadows with Chromebook-friendly map size.
main = main.replace(
  "renderer.shadowMap.enabled = false;",
  "renderer.shadowMap.enabled = true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;"
);
main = main.replace(
  "const sun = new THREE.DirectionalLight(0xffe5c4, 2.3); sun.position.set(5, 9, 6); scene.add(sun);",
  "const sun = new THREE.DirectionalLight(0xffe5c4, 2.3); sun.position.set(7, 13, 8);sun.castShadow=true;sun.shadow.mapSize.set(768,768);sun.shadow.camera.near=.5;sun.shadow.camera.far=55;sun.shadow.camera.left=-26;sun.shadow.camera.right=26;sun.shadow.camera.top=26;sun.shadow.camera.bottom=-26;sun.shadow.bias=-.00025;sun.shadow.normalBias=.035;scene.add(sun);"
);
main = main.replace(
  "scene.add(obj); editable.push(obj); refreshHierarchy(); selectObject(obj); markDirty();",
  "obj.traverse(child=>{if(child.isMesh){child.castShadow=true;child.receiveShadow=true;}});scene.add(obj); editable.push(obj); refreshHierarchy(); selectObject(obj); markDirty();"
);

writeFileSync(mainPath, main);
writeFileSync(htmlPath, html);
console.log('Gorbus Engine 1.0.1 physics, camera, prefab hooks and engine bridge applied.');
