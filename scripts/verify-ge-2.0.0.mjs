import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('index.html', 'utf8');
const studio = readFileSync('src/gorbus-v2-studio.js', 'utf8');
const account = readFileSync('src/gorbus-enhancements.js', 'utf8');
const accountCss = readFileSync('src/gorbus-enhancements.css', 'utf8');
const patch = readFileSync('scripts/ge-2.0.0-engine.mjs', 'utf8');

const checks = [
  ['scene format v8 and 2D metadata', main.includes("format:'GorbusScene',version:8") && main.includes('mode:currentProjectMode')],
  ['orthographic camera mode', main.includes('new THREE.OrthographicCamera') && main.includes("setProjectMode('2d')")],
  ['XY physics constraints', main.includes("currentProjectMode==='2d'&&bodyType==='dynamic'") && main.includes('setEnabledTranslations?.(true,true,false)')],
  ['2D platformer template', main.includes("currentTemplate==='2d-platformer'") && main.includes("'2d-platformer':{name:'Plataformas 2D'")],
  ['individual Luau script runtime', main.includes('async function compileAttachedScripts()') && main.includes('instance.onUpdate(fixedStep)') && main.includes('Scripts/Player.luau')],
  ['per-object collision event routing', main.includes('if(instance.name!==labelOf(a)&&instance.name!==labelOf(b))return')],
  ['per-object tools and movement tool activation', main.includes("['flashlight','scanner','jetpack','dash-boots']") && main.includes('function attachToolToObject') && main.includes('useTool:(objectName,toolName,power=8)') && html.includes('<option value="jetpack">') && html.includes('<option value="dash-boots">')],
  ['embedded GLB/glTF models', main.includes('modelData:obj.userData.modelData') && main.includes('function restoreModelAsset') && main.includes('function importModel(file)')],
  ['single fixed NVIDIA Nemotron model', main.includes("const GORBUS_AI_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free'") && main.includes('model:GORBUS_AI_MODEL')],
  ['no model selector or dynamic catalogue', !main.includes('listModels') && !main.includes('discoverFreeAIModels') && !html.includes('gorbusAiModelSelect') && !main.includes('freeAIModels')],
  ['session usage instrumentation', main.includes('gorbus-ai-usage-updated') && account.includes('data-session-requests') && accountCss.includes('.gorbus-session-stats')],
  ['AI scene object and prefab actions', main.includes('function applyAIObjectActions') && main.includes("action.type==='createPrefab'") && main.includes('createPrefab?.(action.prefab)')],
  ['visible AI build process', main.includes('PROCESO DE CONSTRUCCIÓN') && html.includes('id="gorbusAiSteps"')],
  ['rigging and auto-rig workflow', main.includes('initGorbusV2Studio') && studio.includes('function autoRig') && studio.includes('new T.SkinnedMesh') && studio.includes('new T.Skeleton')],
  ['skeleton visualization and bone pose controls', studio.includes('new T.SkeletonHelper') && studio.includes('geV2BoneX') && studio.includes('rigPose')],
  ['GLTF animation clips and animation mixer', main.includes('animationClips=gltf.animations||[]') && studio.includes('new T.AnimationMixer') && main.includes('GorbusStudioV2?.update?.(frameDelta)')],
  ['procedural modeling tools', studio.includes('buildProcedural') && ['Low Poly Tree','Staircase','Stone Arch','Ramp','Watch Tower','Platform Set','Low Poly Robot','Sci-Fi Barrel'].every(name=>studio.includes(name))],
  ['model editing operations', studio.includes('function centerPivot') && studio.includes('function applyScale') && studio.includes('function mirrorDuplicate')],
  ['native gameplay mechanics panel', studio.includes('data-ge-v2-prefab="spawn-point"') && studio.includes('data-ge-v2-prefab="kinematic-mover"') && studio.includes('data-ge-v2-prefab="button-door"')],
  ['bounce pad physics mechanic', studio.includes("prefabType: 'bounce-pad'") && studio.includes('body.applyImpulse') && patch.includes('bounce-pad')],
  ['rotating kinematic hazard', studio.includes("prefabType: 'rotating-hazard'") && studio.includes('setNextKinematicRotation') && patch.includes('rotating-hazard')],
  ['runtime Play Test diagnostics', studio.includes('async function runRuntimeTests') && studio.includes('engine.physicsWorld') && studio.includes('Play Test + runtime')],
  ['Luau and scene test suite', studio.includes('async function runTests') && studio.includes('loadstring(source, path, true)') && studio.includes('geV2RunTests') && studio.includes('samples = Math.min(attr.count, 10000)')],
  ['play test integration', studio.includes('geV2PlayTest') && studio.includes("$('playBtn')?.click()") && studio.includes('runRuntimeTests') && main.includes("$('gorbusAiTest')")],
  ['2D/3D mode buttons and global bindings', html.includes('id="mode2dBtn"') && html.includes('id="mode3dBtn"') && main.indexOf("$('mode2dBtn')") < main.indexOf('window.GorbusEngine={')],
  ['object script inspector', html.includes('id="objectScriptEditor"') && html.includes('id="saveObjectScriptBtn"')],
  ['legacy DeepSeek model removed', !main.includes('deepseek/deepseek-v4.1-flash') && !html.includes('DEEPSEEK V4.1 FLASH')]
];

for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  assert.ok(passed, `GE 2.0.0 verification failed: ${label}`);
}

console.log(`\nGE 2.0.0 Patched: ${checks.length}/${checks.length} structural checks passed.`);
