// GE 3.4.0 — static verification that the generated editor keeps everything from 3.3.0 and that the 3.4.0 wiring is present.
// Baseline (tests/fixtures/ge33-baseline.json) was extracted from the real 3.3.0 build: menu labels, functions, HTML ids and Luau API docs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ATTACH_BUILD_SNIPPET } from './ge-3.4-integration.mjs';
const root = resolve(new URL('..', import.meta.url).pathname);
const main = readFileSync(resolve(root, 'src/main.js'), 'utf8'), html = readFileSync(resolve(root, 'index.html'), 'utf8'), pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const base = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/ge33-baseline.json'), 'utf8'));
let failed = 0; const check = (label, fn) => { try { fn(); console.log('PASS ' + label); } catch (e) { failed++; console.log('FAIL ' + label + '\n     ' + e.message); } };
check('version is 3.4.0 in package.json, index.html and main.js (no 3.3.0 left)', () => { assert.equal(pkg.version, '3.4.0'); assert.ok(html.includes('content="3.4.0"')); assert.ok(!html.includes('3.3.0') && !main.includes('3.3.0')); assert.ok(main.includes("version:'3.4.0'")); });
check(`every 3.3.0 menu label is still present (${base.labels.length})`, () => { const missing = base.labels.filter((l) => !main.includes(`label:'${l}'`)); assert.deepEqual(missing, []); });
check(`every 3.3.0 function is still defined (${base.functions.length})`, () => { const have = new Set([...main.matchAll(/(?:async )?function ([A-Za-z0-9_$]+)\(/g)].map((m) => m[1])); assert.deepEqual(base.functions.filter((f) => !have.has(f)), []); });
check(`every 3.3.0 HTML element id is still in index.html (${base.htmlIds.length})`, () => { const have = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1])); assert.deepEqual(base.htmlIds.filter((i) => !have.has(i)), []); });
check('the Luau API documented to Gorbus AI (45 Gorbus.* functions) is intact', () => { assert.deepEqual(base.luauApi.filter((a) => !main.includes(a + '(')), []); });
check('File menu offers Exportar juego and thumbnail generation, next to the HTML import', () => { assert.ok(main.includes("label:'⇪ Exportar juego...'") && main.includes('GorbusExport?.open')); assert.ok(main.includes("label:'▣ Generar miniatura del proyecto'")); });
check('Gorbus AI request uses the attachments API: payload snippet verbatim, confirmation, history compaction, shared-files notice', () => { for (const needle of [ATTACH_BUILD_SNIPPET, 'confirmBeforeSend(prompt)', 'compactForHistory', 'sharedSummary', 'attachmentsNotReceived']) assert.ok(main.includes(needle), 'missing: ' + needle.slice(0, 50)); assert.ok(!main.includes('GorbusAIAttachments.slice(0,5)'), 'old 5-file cap removed'); });
check('system prompt tells the model it only knows files present in "attachments"', () => { assert.ok(main.includes('NUNCA') || main.includes('nunca afirmes haberlos leído')); assert.ok(main.includes('Solo conoces los archivos presentes')); });
check('thumbnails: records no longer embed base64 covers; downloads embed them; imports restore them; custom cover goes through the store', () => { for (const n of ['scene:{...sceneData,thumbnail:undefined}', 'GorbusThumbs?.withThumbnail', 'GorbusThumbs?.noteLoadedScene', 'GorbusThumbs?.setCustom', 'window.GorbusThumbs.renderCard']) assert.ok(main.includes(n), n); });
check('index.html links the 3.4 UI layer, declares viewport-fit=cover, and keeps the earlier scripts', () => { assert.ok(html.includes('/src/ge34-ui.css')); assert.ok(html.includes('viewport-fit=cover')); assert.ok(html.includes('/src/gorbus-enhancements.js')); });
check('package.json scripts: build packs the player; tests registered', () => { assert.match(pkg.scripts.build, /build-player/); for (const k of ['test:html', 'test:ge34', 'test:player', 'build:player', 'native:scaffold', 'native:doctor']) assert.ok(pkg.scripts[k], k); });
check('no secrets, certificates or keys are committed anywhere in the native project template', () => { const t = readFileSync(resolve(root, 'src/export/native-template.js'), 'utf8'); assert.ok(!/BEGIN (RSA |EC |)PRIVATE KEY|\.p12['"]\s*,\s*['"]data|password\s*[:=]\s*['"][^'"$]{6,}/i.test(t)); assert.ok(t.includes('secrets.APPLE_CERTIFICATE') && t.includes('secrets.ANDROID_KEYSTORE_BASE64') && t.includes('secrets.WINDOWS_CERTIFICATE')); });
console.log(failed ? `\nIntegration: ${failed} FAILED` : '\nIntegration: all checks passed'); process.exit(failed ? 1 : 0);
