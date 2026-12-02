// GE 3.4.0 — real-browser tests (Chromium via Playwright): web export of HTML games served from disk-like static hosting,
// Gorbus AI attachments UI + payload, thumbnails (crop, persistence, import/export), export wizard UI and failure display.
import http from 'node:http';
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve, extname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { GamePackage } from '../src/html-runtime/vfs.js';
import { exportHtmlProject } from '../src/export/export-core.js';
import { ATTACH_BUILD_SNIPPET } from './ge-3.4-integration.mjs';

const root = resolve(new URL('..', import.meta.url).pathname);
let playwright;
for (const c of ['playwright', '@playwright/test', '/opt/npm-tools/node_modules/playwright/index.mjs']) { try { playwright = await import(c); break; } catch { /* next */ } }
if (!playwright) { console.log('SKIP browser tests: Playwright is not installed (npm i --no-save playwright && npx playwright install chromium).'); process.exit(0); }
const chromium = playwright.chromium || playwright.default?.chromium;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.md': 'text/markdown' };
const walk = (dir, base = dir, out = []) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, base, out); else out.push([relative(base, p).replaceAll('\\', '/'), readFileSync(p)]); } return out; };
const pkgOf = (dir) => { const p = new GamePackage('g'); for (const [a, b] of walk(dir)) p.add(a, new Uint8Array(b)); return p; };

// exported builds are held in memory and mounted under an arbitrary sub-path to prove relative paths work
const mounted = new Map(); // prefix -> GamePackage
const requests = [];
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]); requests.push(url);
  for (const [prefix, dist] of mounted) if (url.startsWith(prefix)) { const rel = url.slice(prefix.length) || 'index.html'; const f = dist.get(rel.endsWith('/') ? rel + 'index.html' : rel); if (!f) { res.writeHead(404).end('nf'); return; } res.writeHead(200, { 'content-type': MIME[extname(rel)] || f.mime || 'application/octet-stream' }).end(Buffer.from(f.data)); return; }
  let file = url === '/' ? join(root, 'tests/ge34-harness.html') : url === '/gorbus-preview-sw.js' ? join(root, 'public/gorbus-preview-sw.js') : join(root, url);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  let body = readFileSync(file);
  if (extname(file) === '.js') body = Buffer.from(String(body).replace(/^import\s+['"][^'"]+\.css['"];?\s*$/gm, '')); // Vite handles CSS imports; the raw browser cannot
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'service-worker-allowed': '/' }).end(body);
}).listen(0);
const port = server.address().port, origin = `http://localhost:${port}`;
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); } }
const newPage = async (url = origin + '/') => { const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, acceptDownloads: true }); const page = await ctx.newPage(); page.__errors = []; page.on('pageerror', (e) => page.__errors.push(e.message)); await page.goto(url); return page; };
const harness = async () => { const page = await newPage(); await page.waitForFunction(() => window.GE34?.ready, null, { timeout: 8000 }); return page; };

// ---------------------------------------------------------------- 1. exported HTML games run from static hosting
for (const game of ['snake', 'platformer', 'modules', 'multipage', 'webgl-worker']) {
  await test(`exported HTML game «${game}» runs from a sub-folder URL with relative paths, no 404s and no page errors`, async () => {
    const res = await exportHtmlProject(pkgOf(join(root, 'tests/html-games', game)), { name: game });
    const prefix = `/hosted/deep/${game}/`; mounted.set(prefix, res.dist); requests.length = 0;
    const page = await newPage(origin + prefix + 'index.html'); await page.waitForTimeout(1500);
    const bad = requests.filter((u) => u.startsWith('/') && !u.startsWith(prefix) && !/favicon/.test(u));
    assert.deepEqual(bad, [], 'requests escaped the sub-folder: ' + bad.join(', '));
    assert.deepEqual(page.__errors, [], page.__errors.join('; '));
    assert.ok(await page.evaluate(() => document.body.innerHTML.length > 20));
    if (game !== 'multipage') { const hasCanvas = await page.evaluate(() => Boolean(document.querySelector('canvas'))); assert.ok(hasCanvas, 'canvas present'); }
    await page.context().close();
  });
}
await test('exported platformer is actually running (canvas content changes between frames)', async () => {
  const page = await newPage(origin + '/hosted/deep/platformer/index.html'); await page.waitForTimeout(800);
  const sig = () => page.evaluate(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return h; });
  const a = await sig(); await page.keyboard.down('ArrowRight'); await page.waitForTimeout(700); await page.keyboard.up('ArrowRight'); const b = await sig();
  assert.notEqual(a, b, 'frame did not change after input'); await page.context().close();
});
await test('exported files are the original files (served bytes equal source bytes)', async () => {
  const src = pkgOf(join(root, 'tests/html-games/modules')); const res = await exportHtmlProject(src, { name: 'modules' }); mounted.set('/hosted/orig/', res.dist);
  const page = await newPage(); for (const p of src.paths()) { const got = await page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), '/hosted/orig/' + p.split('/').map(encodeURIComponent).join('/')); assert.deepEqual(Buffer.from(got), Buffer.from(src.get(p).data), p); } await page.context().close();
});

// ---------------------------------------------------------------- 2. Gorbus AI attachments
const mkFiles = () => { const d = mkdtempSync(join(tmpdir(), 'ge34-')); mkdirSync(join(d, 'proj/src'), { recursive: true }); mkdirSync(join(d, 'proj/node_modules/x'), { recursive: true });
  writeFileSync(join(d, 'a.js'), 'const a = 1;'); writeFileSync(join(d, 'b.luau'), 'print("b")'); writeFileSync(join(d, 'shot.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])); writeFileSync(join(d, 'tool.exe'), Buffer.from([77, 90, 0, 1]));
  writeFileSync(join(d, 'proj/src/main.js'), 'export default 42;'); writeFileSync(join(d, 'proj/README.md'), '# Proj'); writeFileSync(join(d, 'proj/node_modules/x/i.js'), 'bad'); return d; };
const tmp = mkFiles();
await test('attachments UI: multiple files; binary rejected visibly; image listed as NOT sent with the text-only model', async () => {
  const page = await harness(); await page.setInputFiles('[data-picker-files]', [join(tmp, 'a.js'), join(tmp, 'b.luau'), join(tmp, 'shot.png'), join(tmp, 'tool.exe')]);
  await page.waitForSelector('.gorbus-ai-attachment-item'); const rows = await page.$$eval('.gorbus-ai-attachment-item', (n) => n.map((x) => x.textContent));
  assert.equal(rows.length, 3); assert.ok(rows.some((r) => /shot\.png/.test(r) && /solo procesa texto/.test(r)));
  assert.match(await page.textContent('[data-attach-issues]'), /tool\.exe.*no procesable/);
  assert.match(await page.textContent('.gorbus-ai-attachment-item .gorbus-ai-attachment-name'), /a\.js/); assert.match(await page.textContent('.gorbus-ai-attachment-item'), /JS/); await page.context().close();
});
await test('attachments UI: folder selection keeps paths and skips node_modules', async () => {
  const page = await harness(); await page.setInputFiles('[data-picker-folder]', join(tmp, 'proj')); await page.waitForSelector('.gorbus-ai-attachment-item');
  const names = await page.$$eval('.gorbus-ai-attachment-name', (n) => n.map((x) => x.textContent)); assert.ok(names.some((n) => n.endsWith('src/main.js')) && names.some((n) => n.endsWith('README.md'))); assert.ok(!names.some((n) => n.includes('node_modules'))); await page.context().close();
});
await test('attachments UI: drag & drop of files works', async () => {
  const page = await harness();
  await page.evaluate(async () => { const dt = new DataTransfer(); dt.items.add(new File(['let dropped = true;'], 'dropped.js', { type: 'text/javascript' })); const form = document.querySelector('#gorbusAiPromptForm'); form.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); form.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); });
  await page.waitForSelector('.gorbus-ai-attachment-item'); assert.match(await page.textContent('.gorbus-ai-attachment-name'), /dropped\.js/); await page.context().close();
});
await test('attachments UI: ZIP is extracted safely (ZIP Slip entry skipped) and shown with paths', async () => {
  const page = await harness();
  const info = await page.evaluate(async () => {
    const enc = (s) => new TextEncoder().encode(s); const { crc32 } = await import('/src/html-runtime/vfs.js');
    const entries = [['../evil.js', 'bad'], ['game/main.js', 'let ok=1'], ['game/data.txt', 'hola']]; const parts = [], central = []; let off = 0;
    for (const [n, t] of entries) { const nm = enc(n), d = enc(t); const l = new Uint8Array(30 + nm.length), lv = new DataView(l.buffer); lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(14, crc32(d), true); lv.setUint32(18, d.length, true); lv.setUint32(22, d.length, true); lv.setUint16(26, nm.length, true); l.set(nm, 30);
      const c = new Uint8Array(46 + nm.length), cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint32(16, crc32(d), true); cv.setUint32(20, d.length, true); cv.setUint32(24, d.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, off, true); c.set(nm, 46); parts.push(l, d); central.push(c); off += l.length + d.length; }
    const cdLen = central.reduce((s, c) => s + c.length, 0); const end = new Uint8Array(22), ev = new DataView(end.buffer); ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, cdLen, true); ev.setUint32(16, off, true);
    const zip = new File([...parts, ...central, end], 'pack.zip'); const dt = new DataTransfer(); dt.items.add(zip); const input = document.querySelector('[data-picker-files]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 700)); return { names: [...document.querySelectorAll('.gorbus-ai-attachment-name')].map((n) => n.textContent), issues: document.querySelector('[data-attach-issues]').textContent };
  });
  assert.ok(info.names.some((n) => n.endsWith('main.js')) && info.names.some((n) => n.endsWith('data.txt'))); assert.ok(!info.names.some((n) => /evil|\.\./.test(n))); assert.match(info.issues, /ZIP Slip/); await page.context().close();
});
await test('attachments UI: .gorbus project is interpreted (summary + scripts) and «Proyecto actual» shares the open scene', async () => {
  const page = await harness(); await page.click('[data-attach-project]'); await page.waitForSelector('.gorbus-ai-attachment-item');
  const names = await page.$$eval('.gorbus-ai-attachment-name', (n) => n.map((x) => x.textContent)); assert.ok(names.includes('Harness/proyecto-resumen.md') && names.includes('Harness/scripts/npc/ai.luau') && names.includes('Harness/scripts/main.luau'), names.join(','));
  const content = await page.evaluate(() => window.GorbusAIAttachmentsAPI.buildPayload().attachments.map((a) => a.content).join('\n')); assert.match(content, /Suelo/); assert.match(content, /function onUpdate\(dt\) end/); await page.context().close();
});
await test('attachments UI: remove one file, deselect one, then clear all', async () => {
  const page = await harness(); await page.setInputFiles('[data-picker-files]', [join(tmp, 'a.js'), join(tmp, 'b.luau')]); await page.waitForSelector('.gorbus-ai-attachment-item');
  await page.click('.gorbus-ai-attachment-item:first-child .gorbus-ai-attachment-remove'); assert.equal((await page.$$('.gorbus-ai-attachment-item')).length, 1);
  await page.uncheck('.gorbus-ai-attachment-item input[type=checkbox]'); assert.equal(await page.evaluate(() => window.GorbusAIAttachmentsAPI.buildPayload().attachments.length), 0); assert.match(await page.textContent('[data-attach-summary]'), /0 de 1/);
  await page.click('[data-attach-clear]'); assert.equal((await page.$$('.gorbus-ai-attachment-item')).length, 0); await page.context().close();
});
await test('attachments → Gorbus AI: the content really reaches the model request, with delimiters, and unreceived files are declared', async () => {
  const page = await harness(); await page.setInputFiles('[data-picker-files]', [join(tmp, 'a.js'), join(tmp, 'b.luau'), join(tmp, 'shot.png')]); await page.waitForSelector('.gorbus-ai-attachment-item');
  // confirmation dialog shows exactly what is shared, then we accept it
  const confirmP = page.evaluate(() => window.GorbusAIAttachmentsAPI.confirmBeforeSend('hola')); await page.waitForSelector('.gorbus-ai-confirm');
  const dlg = await page.textContent('.gorbus-ai-confirm'); assert.match(dlg, /a\.js/); assert.match(dlg, /b\.luau/); assert.match(dlg, /shot\.png/); assert.match(dlg, /no los recibió|No se enviarán/); await page.click('.gorbus-ai-confirm .is-primary'); assert.equal(await confirmP, true);
  // run the exact snippet that is patched into main.js, with a stubbed provider capturing the messages
  const sent = await page.evaluate((snippet) => { const prompt = 'Revisa mis archivos'; const sceneContext = {}; const filesContext = []; let captured; window.puter = { ai: { chat: async (messages) => { captured = messages; return { message: { content: 'ok' } }; } } };
    const run = new Function('prompt', 'sceneContext', 'filesContext', snippet + '\n return {userContent, attachedMedia};'); const { userContent, attachedMedia } = run(prompt, sceneContext, filesContext);
    return window.puter.ai.chat([{ role: 'system', content: 'S' }, { role: 'user', content: attachedMedia.length ? 'media' : userContent }]).then(() => captured); }, ATTACH_BUILD_SNIPPET);
  const body = JSON.parse(sent[1].content); assert.equal(body.attachments.length, 2);
  assert.ok(body.attachments[0].content.startsWith('<<<GORBUS_FILE index=1/2 path="a.js"')); assert.ok(body.attachments[0].content.includes('const a = 1;') && body.attachments[0].content.trimEnd().endsWith('<<<END_GORBUS_FILE path="a.js">>>'));
  assert.ok(body.attachments[1].content.includes('print("b")')); assert.deepEqual(body.attachmentsNotReceived.map((x) => x.name), ['shot.png']); assert.ok(!JSON.stringify(body).includes('PNG'), 'image bytes must not be sent to a text-only model');
  const compact = await page.evaluate((u) => window.GorbusAIAttachmentsAPI.compactForHistory(u), sent[1].content); assert.ok(!compact.includes('const a = 1;') && compact.includes('a.js')); await page.context().close();
});
await test('attachments: cancel in the confirmation dialog blocks sending; oversize selection requires an explicit warning', async () => {
  const page = await harness(); await page.setInputFiles('[data-picker-files]', [join(tmp, 'a.js')]); await page.waitForSelector('.gorbus-ai-attachment-item');
  const p = page.evaluate(() => window.GorbusAIAttachmentsAPI.confirmBeforeSend('x')); await page.waitForSelector('.gorbus-ai-confirm'); await page.keyboard.press('Escape'); assert.equal(await p, false);
  await page.evaluate(() => window.GorbusAIAttachmentsAPI.setLimits({ warnTokens: 1, hardTokens: 1000000 })); const p2 = page.evaluate(() => window.GorbusAIAttachmentsAPI.confirmBeforeSend('x')); await page.waitForSelector('.gorbus-ai-confirm-warn'); assert.match(await page.textContent('.gorbus-ai-confirm-warn'), /tokens/); assert.match(await page.textContent('.gorbus-ai-confirm .is-primary'), /de todos modos/); await page.click('.gorbus-ai-confirm .is-quiet'); assert.equal(await p2, false);
  await page.evaluate(() => window.GorbusAIAttachmentsAPI.setLimits({ warnTokens: 1, hardTokens: 2 })); const p3 = page.evaluate(() => window.GorbusAIAttachmentsAPI.confirmBeforeSend('x')); await page.waitForSelector('.gorbus-ai-confirm'); assert.ok(await page.$eval('.gorbus-ai-confirm .is-primary', (b) => b.hidden), 'blocked: no send button'); await page.keyboard.press('Escape'); await p3; await page.context().close();
});

// ---------------------------------------------------------------- 3. thumbnails
await test('thumbnails: ultra-wide and portrait sources become 640×360 without distortion (centre crop)', async () => {
  const page = await harness();
  const r = await page.evaluate(async () => { const { canvasToThumbnail } = window.GE34.tmod; const mk = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c; };
    const wide = mk(2100, 900, (g) => { g.fillStyle = '#f00'; g.fillRect(0, 0, 2100, 900); g.fillStyle = '#0f0'; g.fillRect(500, 0, 1100, 900); g.fillStyle = '#00f'; g.beginPath(); g.arc(1050, 450, 300, 0, 7); g.fill(); });
    const url = canvasToThumbnail(wide); const img = new Image(); img.src = url; await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3)); const circleW = (() => { let l = -1, rr = -1; for (let x = 0; x < 640; x++) { const p = px(x, 180); if (p[2] > 200 && p[0] < 60) { if (l < 0) l = x; rr = x; } } return rr - l; })(); const circleH = (() => { let t = -1, b = -1; for (let y = 0; y < 360; y++) { const p = px(320, y); if (p[2] > 200 && p[0] < 60) { if (t < 0) t = y; b = y; } } return b - t; })();
    return { w: img.naturalWidth, h: img.naturalHeight, circleW, circleH, edge: px(2, 180), mid: px(100, 20), isJpeg: url.startsWith('data:image/jpeg') }; });
  assert.deepEqual([r.w, r.h], [640, 360]); assert.ok(r.isJpeg); assert.ok(Math.abs(r.circleW - r.circleH) <= 3, `circle distorted: ${r.circleW}x${r.circleH}`); assert.ok(r.edge[0] > 200 && r.edge[1] < 60, 'left edge is the cropped red region, not black letterbox bars: ' + r.edge); await page.context().close();
});
await test('thumbnails: blank-canvas detection triggers (WebGL fallback trigger) and normal canvases pass', async () => {
  const page = await harness(); const r = await page.evaluate(() => { const { isBlankCanvas } = window.GE34.tmod; const a = document.createElement('canvas'); a.width = 64; a.height = 36; const g = a.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 64, 36); const b = document.createElement('canvas'); b.width = 64; b.height = 36; const h = b.getContext('2d'); h.fillStyle = '#123'; h.fillRect(0, 0, 64, 36); h.fillStyle = '#fa0'; h.fillRect(10, 5, 30, 20); return [isBlankCanvas(a), isBlankCanvas(b)]; });
  assert.deepEqual(r, [true, false]); await page.context().close();
});
await test('thumbnails: WebGL canvas capture works in Chromium (direct read or render-target fallback path inputs)', async () => {
  const page = await harness(); const r = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const gl = c.getContext('webgl'); if (!gl) return { skipped: true }; gl.clearColor(0.9, 0.4, 0.1, 1); gl.clear(gl.COLOR_BUFFER_BIT); const { canvasToThumbnail, isBlankCanvas } = window.GE34.tmod; return { blank: isBlankCanvas(c), url: canvasToThumbnail(c).slice(0, 22) }; });
  if (!r.skipped) { assert.equal(r.blank, false); assert.match(r.url, /^data:image\/jpeg/); } await page.context().close();
});
await test('thumbnails persist across reloads (IndexedDB) and survive save → import → export', async () => {
  const page = await harness(); const url = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fff'; g.fillRect(100, 100, 200, 100); const u = window.GE34.tmod.canvasToThumbnail(c); await window.GE34.tmod.putThumbnail('proj-A', u, 'custom'); return u; });
  await page.reload(); await page.waitForFunction(() => window.GE34?.ready); const back = await page.evaluate(() => window.GE34.tmod.getThumbnail('proj-A').then((r) => r && { d: r.dataUrl, s: r.source }));
  assert.equal(back.d, url); assert.equal(back.s, 'custom');
  // save embeds the thumbnail in the .gorbus; importing it under a new project id restores it
  const out = await page.evaluate(async (u) => { const T = window.GE34.thumbs; await window.GE34.tmod.getThumbnail('proj-A'); const saved = JSON.parse(JSON.stringify(T.withThumbnail({ format: 'GorbusScene', objects: [] }, 'proj-A'))); T.noteLoadedScene(saved); await T.onProjectSaved({ id: 'proj-B' }); const rec = await window.GE34.tmod.getThumbnail('proj-B'); return { embedded: saved.thumbnail === u, restored: rec?.dataUrl === u, src: rec?.source }; }, url);
  assert.deepEqual(out, { embedded: true, restored: true, src: 'import' }); await page.context().close();
});
await test('thumbnails: custom image upload (PNG 4:3) is stored as 16:9 JPEG; unsafe data URLs are rejected', async () => {
  const page = await harness(); const r = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 800, 600); const blob = await new Promise((ok) => c.toBlob(ok, 'image/png')); await window.GE34.thumbs.setCustom('proj-C', new File([blob], 'cover.png', { type: 'image/png' })); const rec = await window.GE34.tmod.getThumbnail('proj-C'); const img = new Image(); img.src = rec.dataUrl; await img.decode(); let rejected = false; try { await window.GE34.tmod.putThumbnail('x', 'javascript:alert(1)'); } catch { rejected = true; } let svgRejected = false; try { await window.GE34.tmod.putThumbnail('x', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='); } catch { svgRejected = true; } return { w: img.naturalWidth, h: img.naturalHeight, src: rec.source, rejected, svgRejected }; });
  assert.deepEqual(r, { w: 640, h: 360, src: 'custom', rejected: true, svgRejected: true }); await page.context().close();
});
await test('library card: 16:9 cover, default designed cover without thumbnail, real thumbnail when stored, Abrir/Editar/Ejecutar wired', async () => {
  const page = await harness(); const r = await page.evaluate(async () => { const cc = document.createElement('canvas'); cc.width = 640; cc.height = 360; cc.getContext('2d').fillStyle = '#c33'; cc.getContext('2d').fillRect(0, 0, 640, 360); cc.getContext('2d').fillStyle = '#fff'; cc.getContext('2d').fillRect(100, 100, 200, 100); await window.GE34.tmod.putThumbnail('proj-A', window.GE34.tmod.canvasToThumbnail(cc), 'custom'); const calls = []; const mk = (id, name) => window.GE34.thumbs.renderCard({ id, name, template: 'baseplate', scene: { mode: '3d' }, updatedAt: Date.now() }, { templateName: 'Baseplate', dateText: 'hoy', open: () => calls.push('open'), edit: () => calls.push('edit'), run: () => calls.push('run'), archive: () => calls.push('archive') });
    const lib = document.querySelector('#library'); const a = mk('proj-new', 'Sin miniatura'); const b = mk('proj-A', 'Con miniatura'); lib.append(a, b); await new Promise((ok) => setTimeout(ok, 400));
    const imgA = a.querySelector('img'), imgB = b.querySelector('img'); const ratio = a.querySelector('.ge34-cover').getBoundingClientRect(); [...a.querySelectorAll('.ge34-actions > button')].forEach((x) => x.click());
    return { defaultCover: imgA.classList.contains('is-default') && imgA.src.startsWith('data:image/svg+xml'), real: !imgB.classList.contains('is-default') && imgB.src.startsWith('data:image/jpeg'), name: a.querySelector('strong').textContent, labels: [...a.querySelectorAll('.ge34-actions > button')].map((x) => x.textContent), calls, w: Math.round(ratio.width), h: Math.round(ratio.height) }; });
  assert.ok(r.defaultCover && r.real); assert.equal(r.name, 'Sin miniatura'); assert.deepEqual(r.labels.slice(0, 3), ['Abrir', 'Editar', 'Ejecutar']); assert.deepEqual(r.calls, ['open', 'edit', 'run']); await page.context().close();
});

// ---------------------------------------------------------------- 4. export wizard (real UI)
const seedDemo = (page) => page.evaluate(async () => { const { GamePackage } = await import('/src/html-runtime/vfs.js'); const p = new GamePackage('Demo'); const enc = (s) => new TextEncoder().encode(s); p.add('index.html', enc('<!doctype html><title>Demo</title><body><canvas id=c></canvas><script src="game.js"></script>')); p.add('game.js', enc('document.title="running";')); await window.GE34.store.saveGame({ id: 'html-demo', name: 'Demo', entry: 'index.html' }, p); });
await test('export wizard: HTML game → Web: validate, preview via Service Worker, build and ZIP download', async () => {
  const page = await harness();
  await seedDemo(page);
  await page.evaluate(() => window.GorbusExport.open()); await page.waitForSelector('.ge34-xp');
  await page.click('text=Juego HTML · Demo'); await page.click('.ge34-xp-target:has-text("Web")'); await page.click('.ge34-xp-foot .is-primary'); // → ajustes
  assert.match(await page.textContent('.ge34-xp-body'), /Nombre/); await page.click('.ge34-xp-foot .is-primary'); // → comprobar
  await page.waitForFunction(() => document.querySelector('.ge34-xp-sum')); assert.match(await page.textContent('.ge34-xp-sum'), /0 error\(es\)/);
  await page.click('text=Vista previa de la compilación'); await page.waitForSelector('iframe.ge34-xp-preview', { timeout: 8000 }); const fr = await (await page.$('iframe.ge34-xp-preview')).contentFrame(); await fr.waitForFunction(() => document.title === 'running', null, { timeout: 8000 });
  await page.click('.ge34-xp-foot .is-primary'); await page.waitForSelector('.ge34-xp-ok', { timeout: 8000 }); assert.match(await page.textContent('.ge34-xp-ok'), /archivos/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Descargar ZIP')]); assert.match(dl.suggestedFilename(), /^demo-web\.zip$/); assert.match(await page.textContent('.ge34-xp-guide'), /Vercel/);
  assert.match(await page.evaluate(() => document.querySelector('.ge34-xp-guide pre')?.textContent || ''), /GitHub Pages/); await page.context().close();
});
await test('export wizard: native project without a compiled Gorbus Player shows a clear error (no fake success)', async () => {
  const page = await harness(); await page.evaluate(() => window.GorbusExport.open()); await page.waitForSelector('.ge34-xp');
  await page.click('text=Proyecto actual'); await page.click('.ge34-xp-foot .is-primary'); await page.click('.ge34-xp-foot .is-primary'); await page.waitForFunction(() => document.querySelector('.ge34-xp-sum'));
  assert.match(await page.textContent('.ge34-xp-issues'), /Gorbus Player/); assert.ok(await page.$eval('.ge34-xp-foot .is-primary', (b) => b.disabled), 'cannot continue with errors');
  await page.context().close();
});
await test('export wizard: failing export reports the error and no download is offered', async () => {
  const page = await harness();
  await page.evaluate(async () => { const { GamePackage } = await import('/src/html-runtime/vfs.js'); const p = new GamePackage('Roto'); const enc = (s) => new TextEncoder().encode(s); p.add('index.html', enc('<img src="falta/imagen.png"><script src="a.js"></script>')); p.add('a.js', enc('1')); await window.GE34.store.saveGame({ id: 'html-roto', name: 'Roto', entry: 'index.html' }, p); });
  await page.evaluate(() => window.GorbusExport.open()); await page.waitForSelector('.ge34-xp'); await page.click('text=Juego HTML · Roto'); await page.click('.ge34-xp-foot .is-primary'); await page.click('.ge34-xp-foot .is-primary'); await page.waitForSelector('.ge34-xp-issues');
  assert.match(await page.textContent('.ge34-xp-issues'), /falta\/imagen\.png/); assert.ok(await page.$eval('.ge34-xp-foot .is-primary', (b) => b.disabled));
  await page.check('.ge34-xp-check input'); assert.equal(await page.$eval('.ge34-xp-foot .is-primary', (b) => b.disabled), false); await page.context().close();
});
await test('export wizard: native target shows the 4 honest status states and a Tauri project ZIP (HTML game → Windows)', async () => {
  const page = await harness(); await seedDemo(page); await page.evaluate(() => window.GorbusExport.open()); await page.waitForSelector('.ge34-xp'); await page.click('text=Juego HTML · Demo'); await page.click('.ge34-xp-target:has-text("Windows")'); await page.click('.ge34-xp-foot .is-primary');
  await page.click('.ge34-xp-foot .is-primary'); await page.waitForFunction(() => document.querySelector('.ge34-xp-sum')); await page.click('.ge34-xp-foot .is-primary'); await page.waitForSelector('.ge34-xp-status', { timeout: 8000 });
  const items = await page.$$eval('.ge34-xp-status li', (n) => n.map((x) => x.textContent)); assert.equal(items.length, 4); assert.match(items[0], /Plataforma preparada/); assert.match(items[1], /native:doctor/); assert.match(items[2], /Compilación realizada.*No/); assert.match(items[3], /No\. Configura estos secretos/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Descargar ZIP')]); assert.match(dl.suggestedFilename(), /tauri\.zip$/); await page.context().close();
});
await test('export wizard: invalid native identifier/version disables «Siguiente» live, valid values re-enable it', async () => {
  const page = await harness(); await page.evaluate(() => window.GorbusExport.open()); await page.waitForSelector('.ge34-xp'); await page.click('text=Proyecto actual'); await page.click('.ge34-xp-target:has-text("Android")'); await page.click('.ge34-xp-foot .is-primary');
  const next = () => page.$eval('.ge34-xp-foot .is-primary', (b) => b.disabled);
  await page.locator('.ge34-xp-field:has-text("Identificador") input').fill('no valido'); assert.equal(await next(), true);
  await page.locator('.ge34-xp-field:has-text("Identificador") input').fill('com.demo.juego'); assert.equal(await next(), false);
  await page.locator('.ge34-xp-field:has-text("Versión") input').fill('uno'); assert.equal(await next(), true);
  await page.locator('.ge34-xp-field:has-text("Versión") input').fill('2.1.0'); assert.equal(await next(), false); await page.context().close();
});

await browser.close(); server.close();
console.log(`\nGE 3.4 browser tests: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
