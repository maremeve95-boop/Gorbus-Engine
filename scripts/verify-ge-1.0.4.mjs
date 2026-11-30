import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { LuauState } from 'luau-web';
import RAPIERModule from '@dimforge/rapier3d-compat';

const main = readFileSync('src/main.js', 'utf8');
const editor = readFileSync('src/ge101.js', 'utf8');
const css = readFileSync('src/ge101.css', 'utf8');
const sample = readFileSync('examples/first-person-camera.luau', 'utf8');
const readme = readFileSync('README.md', 'utf8');

for (const snippet of [
  "'Capsule Collider'", 'ColliderDesc.capsule(', 'physicsSensorToggle',
  'isSensor=event.target.checked', 'controlCharacter:(speed=6,jumpImpulse=4.2',
  'camera.getWorldDirection(new THREE.Vector3())', "keysDown.has('w')",
  "keysDown.has('s')", "keysDown.has('d')", "keysDown.has('a')",
  'sceneData.objects.slice(0,120).map', 'selectedObject:selectedSceneObject', 'objectsTruncated:sceneObjectTotal>sceneObjects.length',
  'availableScripts:Object.keys(projectFiles)', 'console-error-jump'
]) assert.ok(main.includes(snippet), 'Missing GE 1.0.4 engine feature: ' + snippet);

assert.ok(editor.includes('snapStep: 1'), 'Move snapping should use one world unit.');
assert.ok(editor.includes('installToolMagnets()'), 'Magnet controls should be installed beside transform tools.');
assert.ok(main.includes("bounceRow.classList.toggle('hidden',(physics.type||'dynamic')!=='dynamic')"), 'Static and kinematic bodies should hide restitution.');
assert.ok(editor.includes("Math.atan2(direction.x, direction.z)"), 'First-person yaw should remain aligned with the +Z editor camera convention.');
for (const api of ['.console-error-jump', '.ge104-sensor-row', '.ge101-tool-magnet']) assert.ok(css.includes(api), 'Missing GE 1.0.4 style ' + api);
for (const api of ['Gorbus.controlCharacter(moveSpeed, jumpImpulse, playerName)', 'Gorbus.setCameraPosition(', 'Gorbus.setCameraRotation(']) assert.ok(sample.includes(api), 'First-person sample missing ' + api);
assert.ok(readme.includes('GE 1.0.4'), 'README should document GE 1.0.4.');

const RAPIER = RAPIERModule.default || RAPIERModule;
await RAPIER.init();
const capsule = RAPIER.ColliderDesc.capsule(0.4, 0.45);
capsule.setSensor(true);
assert.ok(capsule, 'Rapier must create a native capsule collider.');

// Check the same camera-basis convention used by controlCharacter at several yaw angles.
for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
  const camera = new THREE.PerspectiveCamera();
  const direction = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  camera.position.set(0, 0, 0);
  camera.lookAt(direction);
  camera.updateMatrixWorld(true);
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  assert.ok(forward.dot(direction) > 0.999, 'W must follow the view direction at yaw ' + yaw);
  const strafeRight = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  assert.ok(right.dot(strafeRight) > 0.999, 'D must follow screen-right at yaw ' + yaw);
}

const luauState = await LuauState.createAsync({});
const compileSample = luauState.loadstring(sample, 'GE_1_0_4_FirstPersonCamera', true);
assert.equal(typeof compileSample, 'function', 'The first-person example must compile as Luau.');
const mathProbe = luauState.loadstring(
  'assert(type(math.sin)=="function");assert(type(math.cos)=="function");assert(type(math.rad)=="function");assert(math.abs(math.rad(180)-math.pi)<0.00001)',
  'GE_1_0_4_MathProbe', true
);
assert.equal(typeof mathProbe, 'function');
await mathProbe();

console.log('GE 1.0.4 verification passed: native Rapier capsule, sensors, camera-relative WASD basis, Luau controller sample, scene context, snap buttons and interactive console links.');
