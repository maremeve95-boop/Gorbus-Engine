// GE 3.4.0 — unit verification of the export core (Node, no browser). Browser/served tests: scripts/test-export-web.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { GamePackage, readZip } from '../src/html-runtime/vfs.js';
import { exportHtmlProject, exportNativeProject, analyzeHtmlPackage, analyzeNativeProject, ExportError, slugify } from '../src/export/export-core.js';

const root = resolve(new URL('..', import.meta.url).pathname);
const enc = (s) => new TextEncoder().encode(s);
let failed = 0;
async function check(label, fn) { try { await fn(); console.log('PASS ' + label); } catch (e) { failed++; console.log('FAIL ' + label + '\n     ' + e.message); } }
function walk(dir, base = dir, out = []) { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, base, out); else out.push([relative(base, p).replaceAll('\\', '/'), readFileSync(p)]); } return out; }
const pkgFromDir = (dir, name) => { const p = new GamePackage(name); for (const [path, data] of walk(dir)) p.add(path, new Uint8Array(data)); return p; };

// A minimal player fixture: ONLY to test packaging. It is not the real Gorbus Player (which needs `npm run build`).
const fakePlayer = () => ({ manifest: { version: '3.4.0', entryJs: 'player.js', css: ['player.css'], files: ['player.js', 'player.css', 'rapier.wasm', 'luau.wasm'] },
  files: new Map([['player.js', enc('console.log("player fixture")')], ['player.css', enc('body{}')], ['rapier.wasm', new Uint8Array([0, 97, 115, 109])], ['luau.wasm', new Uint8Array([0, 97, 115, 109])]]) });
const scene = (mode, extra = {}) => ({ format: 'GorbusScene', version: 8, project: 'Demo ' + mode, mode, createdWith: 'Gorbus Engine 3.4.0', scriptLanguage: 'Luau', luauScript: 'function onStart() print("hi") end', files: { 'main.luau': 'x', 'player.luau': 'function onUpdate(dt) end' },
  objects: [{ name: 'Suelo', kind: 'MESH', type: 'CUBE', position: [0, 0, 0], physics: { type: 'fixed' } }, { name: 'Jugador', kind: 'MESH', type: 'CAPSULE', position: [0, 2, 0], physics: { type: 'dynamic' }, scriptPath: 'player.luau' }], ...extra });

for (const game of ['snake', 'platformer', 'modules', 'webgl-worker', 'multipage']) {
  await check(`HTML export «${game}»: every original file is byte-identical in the output and the ZIP round-trips`, async () => {
    const pkg = pkgFromDir(join(root, 'tests/html-games', game), game);
    const res = await exportHtmlProject(pkg, { name: game, thumbnail: null });
    for (const path of pkg.paths()) { const out = res.dist.get(path); assert.ok(out, 'missing in dist: ' + path); assert.deepEqual(Buffer.from(out.data), Buffer.from(pkg.get(path).data), 'changed: ' + path); }
    assert.ok(res.dist.has('index.html') && res.dist.has('gorbus-export.json') && res.dist.has('.nojekyll') && res.dist.has('PUBLICAR.md'));
    const back = await readZip(res.zip, 'x');
    for (const path of res.dist.paths()) assert.deepEqual(Buffer.from(back.get(path).data), Buffer.from(res.dist.get(path).data), 'zip mismatch ' + path);
  });
}
await check('HTML export: HTML is not converted to Luau and the manifest lists no .luau', async () => {
  const res = await exportHtmlProject(pkgFromDir(join(root, 'tests/html-games/platformer'), 'p'), { name: 'p' });
  assert.ok(!res.dist.paths().some((p) => /\.luau$/i.test(p)));
  const man = JSON.parse(new TextDecoder().decode(res.dist.get('gorbus-export.json').data)); assert.equal(man.kind, 'html'); assert.equal(man.entry, 'index.html');
});
await check('HTML export: a non-index entry gets a relative redirect index.html and keeps relative paths', async () => {
  const pkg = new GamePackage('g'); pkg.add('game/play.html', enc('<html><body><script src="main.js"></script></body></html>')); pkg.add('game/main.js', enc('1')); 
  const res = await exportHtmlProject(pkg, { name: 'g', entry: 'game/play.html' });
  const idx = new TextDecoder().decode(res.dist.get('index.html').data);
  assert.ok(idx.includes('./game/play.html') && !/https?:\/\//.test(idx) && !/href="\//.test(idx));
});
await check('HTML export failure: missing resource blocks the export with MISSING_RESOURCE and a readable message', async () => {
  const pkg = new GamePackage('m'); pkg.add('index.html', enc('<html><body><img src="art/hero.png"><script src="game.js"></script></body></html>')); pkg.add('game.js', enc('1'));
  await assert.rejects(() => exportHtmlProject(pkg, { name: 'm' }), (e) => e instanceof ExportError && e.code === 'VALIDATION_FAILED' && /art\/hero\.png/.test(e.message) && e.report.missing.includes('art/hero.png'));
  const forced = await exportHtmlProject(pkg, { name: 'm', force: true }); assert.ok(forced.zip.length > 0);
});
await check('HTML analysis: local machine paths are errors; CDN dependencies and root-absolute paths are warnings', () => {
  const pkg = new GamePackage('l'); pkg.add('index.html', enc('<html><body><script src="https://cdn.jsdelivr.net/npm/three@0.150/build/three.min.js"></script><img src="/img/a.png"></body></html>')); pkg.add('img/a.png', new Uint8Array([1])); pkg.add('game.js', enc('const p="C:\\\\Users\\\\pepe\\\\juego\\\\a.png";'));
  const r = analyzeHtmlPackage(pkg, 'index.html');
  assert.ok(r.errors.some((e) => e.code === 'LOCAL_PATH')); assert.ok(r.warnings.some((e) => e.code === 'EXTERNAL_DEPENDENCY')); assert.ok(r.warnings.some((e) => e.code === 'ROOT_ABSOLUTE'));
});
await check('HTML analysis: empty package and unknown entry report clear errors', () => {
  assert.equal(analyzeHtmlPackage(new GamePackage('e'), 'index.html').errors[0].code, 'EMPTY');
  const p = new GamePackage('e'); p.add('a.html', enc('x')); assert.equal(analyzeHtmlPackage(p, 'zzz.html').errors[0].code, 'NO_ENTRY');
});
for (const mode of ['2d', '3d']) {
  await check(`Native ${mode} export: index.html, Gorbus Player, scene, scripts and relative paths`, async () => {
    const res = await exportNativeProject(scene(mode), fakePlayer(), { name: 'Demo ' + mode });
    const paths = res.dist.paths();
    for (const p of ['index.html', 'gorbus-player/player.js', 'gorbus-player/rapier.wasm', 'gorbus-player/luau.wasm', 'game/scene.json', 'game/project.json', 'game/scripts/main.luau', 'game/scripts/player.luau', '.nojekyll']) assert.ok(paths.includes(p), 'missing ' + p);
    const html = new TextDecoder().decode(res.dist.get('index.html').data);
    assert.ok(html.includes('./gorbus-player/player.js') && !/(src|href)="\//.test(html) && !/https?:\/\//.test(html), 'relative, no external deps');
    const project = JSON.parse(new TextDecoder().decode(res.dist.get('game/project.json').data)); assert.equal(project.mode, mode);
    const sc = JSON.parse(new TextDecoder().decode(res.dist.get('game/scene.json').data)); assert.equal(sc.objects.length, 2); assert.equal(sc.files, undefined);
    assert.ok(!paths.some((p) => /\.(ts|map)$/.test(p) || /editor/i.test(p)), 'no editor files');
    const all = paths.filter((p) => /\.(html|json|js|luau|md|mjs)$/.test(p)).map((p) => new TextDecoder().decode(res.dist.get(p).data)).join('\n'); assert.ok(!/[A-Za-z]:\\Users|file:\/\/\//.test(all));
  });
}
await check('Native export: GLB models are extracted to files and referenced by relative URL', async () => {
  const glb = Buffer.from([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]).toString('base64');
  const res = await exportNativeProject(scene('3d', { objects: [{ name: 'Arbol', kind: 'MODEL', type: 'GLTF MODEL', modelData: glb, modelFormat: 'glb', modelFilename: 'arbol.glb', position: [0, 0, 0] }] }), fakePlayer(), { name: 'm' });
  const sc = JSON.parse(new TextDecoder().decode(res.dist.get('game/scene.json').data)); const o = sc.objects[0];
  assert.equal(o.modelData, undefined); assert.match(o.modelUrl, /^assets\/models\/01-arbol\.glb$/); assert.deepEqual(Buffer.from(res.dist.get('game/' + o.modelUrl).data), Buffer.from(glb, 'base64'));
});
await check('Native export failure: no compiled player → PLAYER_UNAVAILABLE (no simulated success)', async () => {
  await assert.rejects(() => exportNativeProject(scene('3d'), null, { name: 'x' }), (e) => e instanceof ExportError && e.code === 'PLAYER_UNAVAILABLE' && /npm run build/.test(e.message));
});
await check('Native export failure: incomplete player, missing script and bad model are reported', async () => {
  const p = fakePlayer(); p.files.delete('rapier.wasm');
  await assert.rejects(() => exportNativeProject(scene('3d'), p, {}), (e) => e.report.errors.some((x) => x.code === 'PLAYER_INCOMPLETE'));
  const r = analyzeNativeProject(scene('3d', { objects: [{ name: 'A', kind: 'MESH', scriptPath: 'nope.luau' }, { name: 'M', kind: 'MODEL', modelData: '' }] }), fakePlayer());
  assert.ok(r.errors.some((e) => e.code === 'MISSING_SCRIPT') && r.errors.some((e) => e.code === 'MISSING_MODEL'));
  assert.equal(analyzeNativeProject({ nope: 1 }, fakePlayer()).errors[0].code, 'BAD_SCENE');
});
await check('slugify produces safe, relative-friendly names', () => { assert.equal(slugify('Mi Juego Épico!!'), 'mi-juego-epico'); assert.equal(slugify(''), 'juego'); });
console.log(failed ? `\nExport core: ${failed} FAILED` : '\nExport core: all checks passed'); process.exit(failed ? 1 : 0);
