// GE 3.4.0 — end-to-end test of an exported NATIVE game: physics + Luau scripts running in the Gorbus Player, in Chromium.
// Requires the compiled player (npm install && npm run build:player) and Playwright. Without them it reports NOT RUN — it never fakes a pass.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { exportNativeProject } from '../src/export/export-core.js';

const root = resolve(new URL('..', import.meta.url).pathname);
const manifestPath = join(root, 'dist-player/manifest.json');
if (!existsSync(manifestPath)) { console.log('NOT RUN: dist-player/ not found. The Gorbus Player must be compiled first (npm install && npm run build:player). Physics/scripts in exported games are therefore UNVERIFIED.'); process.exit(0); }
let playwright; for (const c of ['playwright', '@playwright/test', '/opt/npm-tools/node_modules/playwright/index.mjs']) { try { playwright = await import(c); break; } catch { /* next */ } }
if (!playwright) { console.log('NOT RUN: Playwright is not installed (npm i --no-save playwright && npx playwright install chromium).'); process.exit(0); }
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); const files = new Map(manifest.files.map((f) => [f, new Uint8Array(readFileSync(join(root, 'dist-player', f)))]));
const player = { manifest, files };
const scene = (mode) => ({ format: 'GorbusScene', version: 8, project: 'E2E ' + mode, mode, scriptLanguage: 'Luau',
  luauScript: 'local t = 0\nfunction onStart() Gorbus.log("started") end\nfunction onUpdate(dt) t = t + dt; Gorbus.setPosition("Marker", t * 2, 3, 0) end',
  files: { 'main.luau': '' }, objects: [
    { name: 'Suelo', kind: 'MESH', type: 'CUBE', position: [0, -0.5, 0], rotation: [0, 0, 0], scale: [20, 1, 20], color: '#444444', physics: { type: 'fixed', friction: 0.8 } },
    { name: 'Caja', kind: 'MESH', type: 'CUBE', position: [0, 6, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#ff6633', physics: { type: 'dynamic', friction: 0.7, restitution: 0 } },
    { name: 'Marker', kind: 'MESH', type: 'SPHERE', position: [0, 3, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#33aaff' }] });
scene('3d').files['main.luau'] = scene('3d').luauScript;
const mounted = new Map(); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.css': 'text/css', '.luau': 'text/plain' };
const server = http.createServer((req, res) => { const url = decodeURIComponent(req.url.split('?')[0]); for (const [pre, dist] of mounted) if (url.startsWith(pre)) { const f = dist.get(url.slice(pre.length) || 'index.html'); if (!f) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': MIME[extname(url)] || 'application/octet-stream' }).end(Buffer.from(f.data)); return; } res.writeHead(404).end(); }).listen(0);
const origin = `http://localhost:${server.address().port}`;
const browser = await playwright.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let passed = 0, failed = 0; const test = async (n, fn) => { try { await fn(); passed++; console.log('PASS ' + n); } catch (e) { failed++; console.log('FAIL ' + n + '\n     ' + e.message); } };
for (const mode of ['2d', '3d']) {
  await test(`exported ${mode} game: Rapier physics and Luau scripts run inside the Gorbus Player`, async () => {
    const s = scene(mode); s.files['main.luau'] = s.luauScript; const res = await exportNativeProject(s, player, { name: 'E2E ' + mode }); mounted.set(`/g-${mode}/sub/`, res.dist);
    const page = await browser.newPage(); const errors = []; const logs = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => logs.push(m.text()));
    await page.goto(`${origin}/g-${mode}/sub/index.html`); await page.waitForFunction(() => window.GorbusPlayer?.ready, null, { timeout: 30000 }); await page.waitForTimeout(2500);
    const st = await page.evaluate(() => { const g = window.GorbusPlayer; const c = g.byName.get('Caja'), m = g.byName.get('Marker'); return { boxY: c.position.y, markerX: m.position.x }; });
    assert.ok(st.boxY > 0.3 && st.boxY < 0.8, `box should rest on the floor (y≈0.5), got ${st.boxY}`); assert.ok(st.markerX > 1, `script should move Marker, got ${st.markerX}`); assert.ok(logs.some((l) => /started/.test(l)), 'onStart ran'); assert.deepEqual(errors, []); await page.close();
  });
}
await test('exported game with a broken scene shows a readable error instead of a blank screen', async () => {
  const res = await exportNativeProject(scene('3d'), player, { name: 'broken' }); res.dist.files.delete('game/scene.json'); mounted.set('/broken/', res.dist);
  const page = await browser.newPage(); await page.goto(origin + '/broken/index.html'); await page.waitForFunction(() => /No se pudo iniciar/.test(document.getElementById('gorbus-player-boot')?.textContent || ''), null, { timeout: 15000 }); await page.close();
});
await browser.close(); server.close(); console.log(`\nGorbus Player e2e: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
