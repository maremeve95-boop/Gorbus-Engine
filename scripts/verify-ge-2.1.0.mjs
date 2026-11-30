import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('index.html', 'utf8');
const css = readFileSync('styles.css', 'utf8');
const prepare = readFileSync('prepare.mjs', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['release is labelled 2.1.0', html.includes('GORBUS ENGINE · 2.1.0') && pkg.version === '2.1.0'],
  ['multi-file project paths are allow-listed', main.includes('function isSafeProjectFilePath(path)') && main.includes('Web/index.html') && main.includes('Scripts/') && main.includes("path.includes('..')")],
  ['script editor opens real project files in tabs', main.includes('function refreshScriptWindow()') && main.includes('function activateProjectFile(path)') && main.includes('projectFiles[activeScriptPath] = editor.value')],
  ['script editor has line numbers and syntax highlighting', html.includes('id="luaLineNumbers"') && html.includes('id="luaHighlight"') && main.includes('function highlightGorbusCode(source)')],
  ['new script windows create and save files', html.includes('id="scriptNewFileBtn"') && main.includes('function createProjectScriptWindow()') && main.includes('projectFiles[path] =')],
  ['HTML/CSS/JS projects have an isolated preview', main.includes('function showProjectWebPreview()') && main.includes("setAttribute('sandbox','allow-scripts allow-pointer-lock')") && main.includes('Content-Security-Policy')],
  ['HTML import attaches source files for Gorbus AI', html.includes('id="gorbusHtmlPortBtn"') && html.includes('id="gorbusHtmlPortInput"') && main.includes('PORTAR ESTE JUEGO HTML5 A GORBUS ENGINE 2.1')],
  ['HTML migration allows Web output paths for AI', main.includes('Web/index.html, Web/styles.css, Web/main.js o Web/*.json') && main.includes('function safeAiFilePath(path){return isSafeProjectFilePath(path);}')],
  ['AI preserves the active Web document instead of overwriting main.luau', main.includes('saveActiveProjectFile();if(typeof projectFiles[\'main.luau\']===\'string\')scriptSource=projectFiles[\'main.luau\'];') && main.includes('activeScript:activeScriptPath')],
  ['FPS starter contains a real capsule mesh and dynamic physics', main.includes('new THREE.CapsuleGeometry(.36,.88,6,16)') && main.includes("['Mesh Filter','Mesh Renderer','Rigidbody','Capsule Collider','Script']") && main.includes("type:'dynamic'" )],
  ['FPS player physics body locks rotation', main.includes('obj.userData.characterController') && main.includes('desc.setEnabledRotations?.(false,false,false)')],
  ['FPS Luau API validates a dynamic capsule and controls camera/mouse', main.includes('firstPersonStart:') && main.includes("componentHas(obj,'Capsule Collider')") && main.includes("componentHas(obj,'Rigidbody')") && main.includes('consumeMouseDelta') && main.includes('firstPersonUpdate:') && main.includes('firstPersonStop:')],
  ['FPS template can be selected from the launcher', main.includes("fps:{name:'Primera persona'") && main.includes('createFPSPlayerTemplate();') && html.includes('data-template="fps"')],
  ['ECS-lite exposes entity and component operations with a cap', main.includes('createEntity:') && main.includes('addComponent:') && main.includes('getComponent:') && main.includes('removeComponent:') && main.includes('queryEntities:') && main.includes('gorbusECS.size>=10000')],
  ['Crowd Bake uses one InstancedMesh with a bounded count', main.includes('function createCrowdBake(') && main.includes('new THREE.InstancedMesh') && main.includes('Math.min(1000') && main.includes('500')],
  ['Crowd Bake animation runs only in Play', main.includes('function updateCrowdBakes(time)') && main.includes('if(!isPlaying)return;')],
  ['Crowd Bake data is serialized and restored on load', main.includes('crowdData:obj.userData.crowdData||null') && main.includes('item.crowdData&&Array.isArray(item.crowdData.records)') && main.includes('obj.userData.crowdData=item.crowdData||null')],
  ['basic transform keyframes are registered, interpolated and serialized', main.includes('function setGorbusKeyframe(') && main.includes('function updateGorbusKeyframeAnimations(time)') && main.includes('obj.rotation.set(') && main.includes('keyframes:obj.userData.keyframes||null')],
  ['procedural asset pack includes tree, rock, crate, lamp and stairs', ['kind===\'tree\'','kind===\'rock\'','kind===\'crate\'','kind===\'lamp\'','kind===\'stairs\''].every(token=>main.includes(token)) && html.includes('data-gorbus-asset="tree"') && html.includes('data-gorbus-asset="stairs"')],
  ['project library has recent and archive views', html.includes('id="homeViewRecent"') && html.includes('id="homeViewArchive"') && html.includes('data-home-tab="recent"') && html.includes('data-home-tab="archive"') && main.includes('function switchReleaseHomeTab(tab)')],
  ['project search refreshes the 2.1.0 library renderer', main.includes("projectLibrarySearch')?.addEventListener('input',renderGorbusProjectLibrary)") && !main.includes("projectLibrarySearch')?.addEventListener('input',renderRecentProjects)")],
  ['project scene metadata is labelled 2.1.0', main.includes("createdWith:'Gorbus Engine 2.1.0'")],
  ['launcher badges no longer advertise GE 2.0.0', html.includes('GORBUS ENGINE · 2.1.0') && !html.includes('GORBUS ENGINE · 2.0.0 PATCHED')],
  ['project cover captures editor viewport', main.includes('function captureProjectThumbnail()') && main.includes("canvas.toDataURL('image/jpeg',.68)") && main.includes('thumbnail:previous?.thumbnail||captureProjectThumbnail()')],
  ['custom cover accepts PNG/JPG only and has a size limit', html.includes('accept="image/png,image/jpeg,.png,.jpg,.jpeg"') && main.includes("['image/png','image/jpeg']") && main.includes('4 * 1024 * 1024')],
  ['project cover and archive actions are functional', main.includes('setProjectCoverFromFile(window.__gorbusCoverTarget,file)') && main.includes("target.archived=!target.archived")],
  ['launcher intro and education/documentation actions exist', html.includes('id="gorbusIntro"') && html.includes('id="gorbusIntroContinue"') && main.includes('openStartGuide') && main.includes('Documentación Gorbus Engine 2.1.0')],
  ['new material and Inspector menu buttons perform actions', main.includes("openModal('Nuevo material'") && main.includes('Duplicar selección') && main.includes('Enfocar selección')],
  ['Web UI builder creates components and responsive files', html.includes('id="webUIBuilderBtn"') && main.includes('function openProjectUIBuilder()') && main.includes('function addWebUIComponent(kind,label)') && main.includes('@media(max-width:620px)')],
  ['Web UI builder provides buttons, panels, headings, images and progress bars', ['gorbus-ui-button','gorbus-ui-panel','gorbus-ui-image','gorbus-ui-progress','gorbus-ui-heading'].every(token=>main.includes(token))],
  ['Play always executes main.luau rather than the active HTML/CSS tab', main.includes("if(activeScriptPath!=='main.luau')activateProjectFile('main.luau');saveActiveProjectFile();")],
  ['project preparation applies the 2.1.0 patch after the engine base', prepare.includes("import('./scripts/ge-2.1.0-release.mjs')") && prepare.includes('patchGE210Main') && prepare.includes('patchGE210HTML') && prepare.includes('patchGE210CSS')],
  ['package scripts run the GE 2.1.0 regression suite', pkg.scripts['check:static'].includes('scripts/verify-ge-2.1.0.mjs') && pkg.scripts.check.includes('scripts/verify-ge-2.1.0.mjs')]
];

for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(passed, `GE 2.1.0 verification failed: ${label}`);
}

console.log(`\nGorbus Engine 2.1.0: ${checks.length}/${checks.length} structural checks passed.`);
