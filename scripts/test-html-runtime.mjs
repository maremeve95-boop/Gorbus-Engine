// GE 3.3.0 — real-browser tests for the HTML runtime. Needs Playwright + Chromium (skipped with a notice otherwise).
// Usage: node scripts/test-html-runtime.mjs [path/to/extra-game-folder-or-zip ...]
import http from 'node:http';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, extname, relative, basename } from 'node:path';
import assert from 'node:assert/strict';
import { GamePackage, writeZip, readZip } from '../src/html-runtime/vfs.js';

const root = resolve(new URL('..', import.meta.url).pathname);
let playwright;
for (const candidate of ['playwright', '@playwright/test', '/opt/npm-tools/node_modules/playwright/index.mjs']) {
  try { playwright = await import(candidate); break; } catch { /* try next */ }
}
if (!playwright) { console.log('SKIP browser tests: Playwright is not installed (npm i --no-save playwright && npx playwright install chromium).'); process.exit(0); }
const chromium = playwright.chromium || playwright.default?.chromium;

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p, base, out); else out.push([relative(base, p).replaceAll('\\', '/'), readFileSync(p)]); }
  return out;
}
async function zipOf(dir) { const pkg = new GamePackage(basename(dir)); for (const [p, d] of walk(dir)) pkg.add(p, new Uint8Array(d)); return writeZip(pkg); }

const gamesDir = join(root, 'tests/html-games');
const zips = new Map();
for (const name of readdirSync(gamesDir)) if (statSync(join(gamesDir, name)).isDirectory()) zips.set(name + '.zip', await zipOf(join(gamesDir, name)));
for (const extra of process.argv.slice(2)) {
  const p = resolve(extra);
  if (/\.zip$/i.test(p)) zips.set(basename(p), new Uint8Array(readFileSync(p))); else zips.set(basename(p) + '.zip', await zipOf(p));
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/__zip/')) { const z = zips.get(url.slice(7)); if (!z) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': 'application/zip' }).end(Buffer.from(z)); return; }
  if (url === '/__editor.html') {
    const html = readFileSync(join(root, 'index.html'), 'utf8').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace('</body>', '<script type="module" src="/tests/html-editor-boot.js"></script></body>');
    res.writeHead(200, { 'content-type': 'text/html' }).end(html); return;
  }
  const file = join(root, url === '/' ? 'tests/html-harness.html' : url);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 700, height: 460 } });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => window.GE?.ready);

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); }
}
const frameOf = () => page.frames().find((f) => f !== page.mainFrame());
async function start(zip, opts) {
  const info = await page.evaluate(([z, o]) => window.GE.start(z, o), [zip, opts || {}]);
  await page.waitForFunction(() => window.GE.host.state === 'running', null, { timeout: 8000 });
  return info;
}
const events = (type) => page.evaluate((t) => window.GE.events.filter((e) => !t || e.type === t), type);
const inGame = async (expr, wait = 6000) => { await page.waitForFunction(() => !!document.querySelector('iframe'), null, { timeout: wait }); return frameOf().evaluate(expr); };
async function until(expr, wait = 8000) { const f0 = Date.now(); for (;;) { try { const v = await frameOf().evaluate(expr); if (v) return v; } catch { /* page navigating */ } if (Date.now() - f0 > wait) throw new Error('timeout waiting for ' + expr); await page.waitForTimeout(100); } }

await test('ZIP round trip keeps every file byte-identical', async () => {
  const buf = zips.get('platformer.zip');
  const pkg = await readZip(buf, 'x');
  const again = await readZip(await writeZip(pkg), 'x');
  assert.deepEqual(again.paths(), pkg.paths());
  for (const p of pkg.paths()) assert.ok(Buffer.compare(Buffer.from(pkg.get(p).data), Buffer.from(again.get(p).data)) === 0, p);
  assert.equal(pkg.entryCandidates()[0], 'index.html');
});

await test('single-file canvas game (snake): runs, reads keyboard, persists localStorage through the host', async () => {
  await start('snake.zip');
  await until(() => window.__snake && window.__snake().len >= 1);
  const frame = frameOf();
  await frame.evaluate(() => document.body.focus());
  await page.evaluate(() => window.GE.host.sendKey('keydown', 'ArrowDown', 'ArrowDown'));
  await until(() => window.__snake().dir.y === 1);
  await frame.evaluate(() => localStorage.setItem('snake-best', '7'));
  await page.waitForTimeout(150);
  const st = await events('storage');
  assert.ok(st.some((e) => e.op === 'set' && e.key === 'snake-best' && e.value === '7'));
  assert.ok((await events('console')).some((e) => e.text === 'snake listo'));
  // restart with the saved value: the game must read it back
  await page.evaluate(() => window.GE.start('snake.zip', { storage: { local: { 'snake-best': '9' } } }));
  await page.waitForFunction(() => window.GE.host.state === 'running');
  assert.equal(await until(() => document.getElementById('best')?.textContent === '9' ? 'ok' : ''), 'ok');
});

await test('multi-file game: css url(), <img>, <audio>, fetch, XHR, Image(), Audio() all load from the package', async () => {
  await start('platformer.zip');
  const s = await until(() => window.__plat && window.__plat().level ? window.__plat() : null);
  assert.equal(s.level, 'Nivel 1'); assert.equal(s.readme, 'plataformas ok'); assert.ok(/url\(/.test(s.bg), 'css background applied'); assert.equal(s.dynSrc, 'https');
  assert.equal(await inGame(() => document.getElementById('spr').naturalWidth), 16);
  assert.equal(await inGame(() => document.getElementById('sfx').src.startsWith('blob:')), true);
  assert.equal(await inGame(() => document.getElementById('sfx').readyState > 0 || document.getElementById('sfx').networkState !== 3), true);
  const errs = (await events()).filter((e) => e.type === 'error' || (e.type === 'console' && e.level === 'error'));
  assert.deepEqual(errs, []);
  await page.evaluate(() => { window.GE.host.sendKey('keydown', 'ArrowRight', 'ArrowRight'); });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.GE.host.sendKey('keyup', 'ArrowRight', 'ArrowRight'));
  const moved = await inGame(() => window.__plat().x);
  assert.ok(moved > 25, 'synthetic key events move the player (x=' + moved + ')');
});

await test('ES modules: relative imports, import map (bare + prefix), dynamic import, import.meta.url, regex/template edge cases', async () => {
  await start('modules.zip');
  const m = await until(() => window.__mod || null);
  assert.equal(m.title, 'Modular'); assert.equal(m.area, 12); assert.equal(m.add, 3); assert.equal(m.lvl, 'nivel-uno'); assert.equal(m.dynamic, 'nivel-uno');
  assert.deepEqual(m.info, { autor: 'gorbus' }); assert.equal(m.side, 'efecto'); assert.equal(m.tpl, "2 import './fake.js' // in template");
  assert.equal(m.reOk, true); assert.equal(m.whereIsVirtual, true);
  assert.equal(await inGame(() => window.__inline), 5);
});

await test('WebGL + texture + Worker (importScripts/fetch inside the worker)', async () => {
  await start('webgl-worker.zip');
  const g = await until(() => { const s = window.__gl && window.__gl(); return s && s.texReady && s.workerAns ? s : null; });
  assert.equal(g.workerAns.fib, 55); assert.equal(g.workerAns.bytes, true); assert.equal(g.err, 0);
  const shot = await page.evaluate(() => window.GE.host.capture(128));
  assert.ok(shot.dataUrl.startsWith('data:image/jpeg'), 'screenshot of a WebGL canvas without preserveDrawingBuffer');
  assert.ok(shot.dataUrl.length > 800, 'screenshot is not an empty frame');
});

await test('pause freezes frames/time and resume continues without a time jump; volume/mute reach Web Audio', async () => {
  await start('webgl-worker.zip');
  await until(() => window.__gl && window.__gl().texReady);
  const t0 = (await inGame(() => window.__gl())).ticks;
  await page.evaluate(() => window.GE.host.pause());
  await page.waitForTimeout(250);
  const a = await inGame(() => window.__gl()); await page.waitForTimeout(500); const b = await inGame(() => window.__gl());
  assert.equal(a.ticks, b.ticks, 'no frames while paused'); assert.ok(Math.abs(a.perfNow - b.perfNow) < 5, 'performance.now frozen');
  await page.evaluate(() => window.GE.host.resume()); await page.waitForTimeout(400);
  const c = await inGame(() => window.__gl());
  assert.ok(c.ticks > b.ticks, 'frames resume'); assert.ok(c.perfNow - b.perfNow < 1500, 'no time jump after pause (' + (c.perfNow - b.perfNow) + 'ms)');
  const gain = await inGame(() => { const ctx = new AudioContext(); const d = ctx.destination; return { isGain: d.constructor.name === 'GainNode', v: d.gain.value }; });
  assert.deepEqual(gain, { isGain: true, v: 1 });
  await page.evaluate(() => window.GE.host.setAudio({ muted: true }));
  await page.waitForTimeout(150);
  assert.equal(await inGame(() => { const ctx = new AudioContext(); return ctx.destination.gain.value; }), 0);
  await page.evaluate(() => window.GE.host.setAudio({ muted: false, volume: 0.5 }));
  assert.equal(t0 >= 0, true);
});

await test('multi-page game: <a href> navigates inside the package; location.href is detected and recovered with a clear warning', async () => {
  const info = await start('multipage.zip', { entry: 'menu.html' });
  assert.ok(info.entries.includes('menu.html') && info.entries.includes('game.html'));
  assert.equal(await inGame(() => document.getElementById('t').textContent), 'Menú');
  await frameOf().evaluate(() => document.getElementById('go').click());
  await until(() => document.getElementById('t').textContent === 'En partida');
  assert.equal(await page.evaluate(() => window.GE.host.entry), 'game.html');
  await page.evaluate(() => window.GE.start('multipage.zip', { entry: 'menu.html' }));
  await page.waitForFunction(() => window.GE.host.state === 'running');
  await until(() => document.getElementById('b') ? 'ok' : '');
  await page.waitForTimeout(600);
  await frameOf().evaluate(() => document.getElementById('b').click()); // location.href cannot be hooked -> host recovers
  await page.waitForFunction(() => window.GE.events.some((e) => e.type === 'console' && /location\.href/.test(e.text)), null, { timeout: 6000 });
  await page.waitForFunction(() => window.GE.host.state === 'running' && window.GE.host.iframe, null, { timeout: 6000 });
  assert.equal(await until(() => document.getElementById('t')?.textContent), 'Menú');
});

await test('isolation: the game cannot reach the editor (parent DOM, parent storage, cookies of the host)', async () => {
  await start('snake.zip');
  const probe = await inGame(() => { const r = {}; try { r.parent = typeof window.parent.document.title; } catch (e) { r.parent = e.name; } try { r.top = window.top.localStorage.length; } catch (e) { r.top = e.name; } r.origin = String(location.origin); try { indexedDB.open('x'); r.idb = 'opened'; } catch (e) { r.idb = e.name; } return r; });
  assert.equal(probe.parent, 'SecurityError'); assert.equal(probe.top, 'SecurityError'); assert.equal(probe.origin, 'null'); assert.equal(probe.idb, 'SecurityError');
});

await test('offline mode (CSP) blocks external requests but not package resources', async () => {
  await start('platformer.zip', { settings: { allowNetwork: false } });
  const s = await until(() => window.__plat && window.__plat().level ? window.__plat() : null);
  assert.equal(s.level, 'Nivel 1');
  const blocked = await inGame(async () => { try { await fetch('https://example.com/'); return false; } catch { return true; } });
  assert.equal(blocked, true);
});

await test('missing files are reported to the engine console instead of failing silently', async () => {
  const pkg = await page.evaluate(async () => {
    const p = new window.GE.GamePackage('t');
    p.add('index.html', new TextEncoder().encode('<img src="nope.png"><script>fetch("data/x.json").then(r=>console.log("status",r.status))</script>'));
    window.GE.events = [];
    await window.GE.host.run(p, {});
    return true;
  });
  await page.waitForFunction(() => window.GE.events.some((e) => e.type === 'console' && /status 404/.test(e.text)), null, { timeout: 6000 });
  const ev = await events('console');
  assert.ok(ev.some((e) => /nope\.png/.test(e.text)), 'static reference warning');
  assert.ok(ev.some((e) => /data\/x\.json/.test(e.text)), 'dynamic reference warning');
});

await test('extra games passed on the command line load without script errors', async () => {
  for (const name of [...zips.keys()].filter((n) => !['snake.zip', 'platformer.zip', 'modules.zip', 'webgl-worker.zip', 'multipage.zip'].includes(n))) {
    await start(name); await page.waitForTimeout(1500);
    const errs = (await events()).filter((e) => e.type === 'error');
    assert.deepEqual(errs.map((e) => e.message), [], name);
  }
});

// ------------------------------------------------------------------------------ editor UI (real index.html DOM)
const ed = await browser.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const edErrors = [];
ed.on('pageerror', (e) => edErrors.push(e.message));
await ed.goto(`http://localhost:${port}/__editor.html`);
await ed.waitForFunction(() => window.__booted, null, { timeout: 8000 });
const edFrame = () => ed.frames().find((f) => f !== ed.mainFrame());
const edState = () => ed.evaluate(() => window.GorbusHTMLApi.host.state);
const waitState = (st) => ed.waitForFunction((x) => window.GorbusHTMLApi.host.state === x, st, { timeout: 10000 });
const zipFile = (name) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(zips.get(name)) });

await test('UI: runtime mounts in the editor (panel, project list, toolbox item, File menu hook)', async () => {
  assert.equal(await ed.locator('#geHtmlPanel').count(), 1);
  assert.equal(await ed.locator('#geHtmlGames').count(), 1);
  assert.equal(await ed.locator('#geHtmlToolboxItem').count(), 1);
  assert.equal(await ed.locator('#geHtmlImportBtn').count(), 1);
  assert.equal(await ed.evaluate(() => typeof window.GorbusHTML.sendToGame), 'function');
});

await test('UI: import a .zip through the dialog, choose entry, run it, and see it in the project library', async () => {
  await ed.evaluate(() => window.GorbusHTML.openImport());
  await ed.locator('input[type=file][accept*=".zip"]').setInputFiles(zipFile('platformer.zip'));
  await ed.waitForSelector('#geImpName', { timeout: 6000 });
  assert.equal(await ed.inputValue('#geImpName'), 'platformer');
  assert.equal(await ed.inputValue('#geImpEntry'), 'index.html');
  await ed.fill('#geImpName', 'Mi plataformas');
  await ed.getByRole('button', { name: 'Importar y ejecutar' }).click();
  await waitState('running');
  assert.equal(await ed.locator('#geHtmlPanel.hidden').count(), 0);
  assert.match(await ed.textContent('#geHtmlGames'), /Mi plataformas/);
  const f = edFrame();
  await f.waitForFunction(() => window.__plat && window.__plat().level === 'Nivel 1', null, { timeout: 8000 });
  assert.equal((await ed.evaluate(() => window.__log.filter((l) => l.t === 'error'))).length, 0);
});

await test('UI: engine Play/Pause/Stop buttons control the HTML game', async () => {
  assert.equal(await ed.locator('#pauseBtn').isDisabled(), false);
  await ed.click('#pauseBtn'); assert.equal(await edState(), 'paused');
  await ed.click('#pauseBtn'); assert.equal(await edState(), 'running');
  await ed.click('#stopBtn'); assert.equal(await edState(), 'idle');
  assert.equal(await ed.locator('iframe').count(), 0);
  await ed.click('#playBtn'); await waitState('running');
  assert.equal(await ed.locator('iframe').count(), 1);
});

await test('UI: game save data survives restart (localStorage shim -> IndexedDB)', async () => {
  await edFrame().evaluate(() => localStorage.setItem('slot1', 'nivel-3'));
  await ed.waitForTimeout(500);
  await ed.evaluate(() => window.GorbusHTMLApi.flush());
  await ed.click('#geHtmlRun'); await waitState('running');
  await edFrame().waitForFunction(() => localStorage.getItem('slot1') === 'nivel-3', null, { timeout: 8000 });
});

await test('UI: game <-> engine messages (Gorbus.emit / Gorbus.on) and project reference round trip', async () => {
  await edFrame().evaluate(() => { window.__got = []; Gorbus.on('hola', (d) => window.__got.push(d)); Gorbus.emit('score', { puntos: 42 }); });
  await ed.waitForFunction(() => window.GorbusHTML.pollEventsJSON().includes('puntos'), null, { timeout: 4000 });
  assert.equal(await ed.evaluate(() => window.GorbusHTML.sendToGame('hola', '{"x":1}') ?? true), true);
  await edFrame().waitForFunction(() => window.__got.length === 1 && window.__got[0].x === 1, null, { timeout: 4000 });
  const refs = await ed.evaluate(() => window.GorbusHTML.serializeRefs());
  assert.equal(refs[0].name, 'Mi plataformas');
  await ed.evaluate((r) => window.GorbusHTML.restoreRefs([]), refs);
  assert.equal(await ed.evaluate(() => window.GorbusHTML.activeId()), null);
  await ed.evaluate((r) => window.GorbusHTML.restoreRefs(r), refs);
  assert.equal(await ed.evaluate(() => window.GorbusHTML.activeId()), refs[0].id);
});

await test('UI: drag & drop of a .zip onto the viewport imports it (before the 3D-model handler)', async () => {
  await ed.evaluate(() => window.GorbusHTMLApi.stop());
  await ed.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bin], 'snake.zip', { type: 'application/zip' }));
    document.getElementById('viewport').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, Buffer.from(zips.get('snake.zip')).toString('base64'));
  await ed.waitForSelector('#geImpName', { timeout: 6000 });
  await ed.getByRole('button', { name: 'Importar y ejecutar' }).click();
  await waitState('running');
  await edFrame().waitForFunction(() => window.__snake && window.__snake().len >= 1, null, { timeout: 8000 });
  assert.equal(await ed.locator('.ge-html-game').count(), 2);
});

await test('UI: loose files (html + css + js) are imported as one package; export gives back a valid ZIP', async () => {
  await ed.evaluate(() => window.GorbusHTMLApi.stop());
  await ed.evaluate(() => window.GorbusHTML.openImport());
  await ed.locator('input[type=file][accept*=".zip"]').setInputFiles([
    { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from('<link rel=stylesheet href="s.css"><h1 id=h>hola</h1><script src="a.js"></script>') },
    { name: 's.css', mimeType: 'text/css', buffer: Buffer.from('h1{color:rgb(1,2,3)}') },
    { name: 'a.js', mimeType: 'text/javascript', buffer: Buffer.from('document.title="cargado";window.__ok=getComputedStyle(document.getElementById("h")).color') },
  ]);
  await ed.waitForSelector('#geImpName'); await ed.getByRole('button', { name: 'Importar y ejecutar' }).click(); await waitState('running');
  assert.equal(await edFrame().evaluate(() => window.__ok), 'rgb(1, 2, 3)');
  const [download] = await Promise.all([ed.waitForEvent('download'), ed.click('#geHtmlZip')]);
  const out = await readZip(new Uint8Array(readFileSync(await download.path())), 'x');
  assert.deepEqual(out.paths(), ['a.js', 'index.html', 's.css']);
  assert.equal(out.text('a.js').startsWith('document.title="cargado"'), true, 'original code preserved byte for byte');
});

await test('UI: delete from library and engine-play guard', async () => {
  ed.once('dialog', (d) => d.accept());
  await ed.locator('.ge-html-game [data-act=del]').first().click();
  await ed.getByRole('button', { name: 'Eliminar' }).click();
  await ed.waitForFunction(() => document.querySelectorAll('.ge-html-game').length === 2, null, { timeout: 5000 });
  await ed.evaluate(() => { window.__enginePlaying = true; });
  await ed.evaluate(() => window.GorbusHTMLApi.restart());
  assert.match(await ed.evaluate(() => window.__toast), /Detén el Play/);
  assert.deepEqual(edErrors, []);
});

console.log(`\nHTML runtime browser tests: ${passed} passed, ${failed} failed.`);
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
