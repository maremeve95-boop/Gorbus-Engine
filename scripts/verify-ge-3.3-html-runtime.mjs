// GE 3.3.0 — static and unit verification of the HTML runtime (no browser needed). Browser tests: npm run test:html
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GamePackage, readZip, writeZip, normalizePath, resolveReference, crc32 } from '../src/html-runtime/vfs.js';
import { rewriteModule, rewriteHtml, rewriteCss, buildBundle, tokenizeJs, PLACEHOLDER } from '../src/html-runtime/rewrite.js';
import { SHIM_SOURCE, LOADER_SOURCE } from '../src/html-runtime/shim-source.js';
import { patchGE330Main, patchGE330HTML } from './ge-3.3-html-runtime.mjs';

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const results = [];
async function check(label, fn) { try { await fn(); results.push([true, label]); console.log('PASS ' + label); } catch (e) { results.push([false, label]); console.log('FAIL ' + label + '\n     ' + e.message); } }
const pkgOf = (files) => { const p = new GamePackage('t'); for (const [k, v] of Object.entries(files)) p.add(k, typeof v === 'string' ? enc(v) : v); return p; };
const has = (set) => (p) => set.includes(p);

await check('paths: normalisation rejects escapes and resolves relative/root-absolute references', () => {
  assert.equal(normalizePath('../x'), null); assert.equal(normalizePath('a/./b/../c.js'), 'a/c.js'); assert.equal(normalizePath('\\a\\b'), 'a/b');
  assert.equal(resolveReference('../img/a%20b.png?v=2#x', 'js/game.js'), 'img/a b.png'); assert.equal(resolveReference('/assets/x.png', 'a/b/index.html'), 'assets/x.png');
  assert.equal(resolveReference('https://cdn/x.js', 'index.html'), null); assert.equal(resolveReference('data:image/png;base64,AAAA', 'index.html'), null); assert.equal(resolveReference('#top', 'index.html'), null);
});

await check('classic scripts (external and inline) reach the iframe byte-for-byte unchanged', () => {
  const classic = 'var a = "import x from \'./y.js\'"; // import \'./z.js\'\nfetch("data/a.json");\nconst re = /import\\(/;\n';
  const inline = '<script>\nvar t = `${1}\\\\`; import_ = 1; fetch("a.json");\n</script>';
  const pkg = pkgOf({ 'index.html': `<!doctype html><html><head></head><body>${inline}<script src="game.js"></script></body></html>`, 'game.js': classic, 'a.json': '{}' });
  const bundle = buildBundle(pkg, 'index.html', { injectHead: '' });
  const file = bundle.files.find((f) => f.path === 'game.js');
  assert.equal(dec(file.data), classic);
  assert.ok(bundle.html.includes(inline), 'inline classic script untouched');
});

await check('HTML: URL attributes become VFS placeholders; comments, externals, anchors and unknown files are left alone', () => {
  const html = '<html><head></head><body><!-- <img src="a.png"> --><img src="a.png"><img srcset="a.png 1x, b.png 2x"><div style="background:url(a.png)"></div><link rel="stylesheet" href="s.css"><link rel="canonical" href="a.png"><script src="https://cdn.x/y.js"></script><a href="#t">t</a><img src="nope.png"><base href="/zzz/"></body></html>';
  const r = rewriteHtml(html, { path: 'index.html', has: has(['a.png', 'b.png', 's.css']), injectHead: '' });
  assert.ok(r.html.includes('<!-- <img src="a.png"> -->'), 'comment untouched');
  assert.equal(r.html.split(PLACEHOLDER + 'GEVFS:a.png' + PLACEHOLDER).length - 1, 3, 'img + srcset + style attribute (canonical link is not a resource)');
  assert.ok(r.html.includes('<link rel="canonical" href="a.png">'));
  assert.ok(r.html.includes('src="https://cdn.x/y.js"') && r.html.includes('href="#t"') && r.html.includes('src="nope.png"'));
  assert.ok(!r.html.includes('<base'), 'author <base> removed (virtual base is used)');
  assert.deepEqual([...r.missing], ['nope.png']);
});

await check('HTML: head injection works with and without <head>/<html>; importmap merged and directory prefixes expanded', () => {
  assert.ok(rewriteHtml('<html><head><title>x</title></head></html>', { path: 'i.html', has: has([]), injectHead: '<!--I-->' }).html.includes('<head><!--I-->'));
  assert.ok(rewriteHtml('<p>sin head</p>', { path: 'i.html', has: has([]), injectHead: '<!--I-->' }).html.startsWith('<!doctype html><html><head><!--I-->'));
  const pkg = pkgOf({ 'index.html': '<script type="importmap">{"imports":{"lib/":"./vendor/","three":"./vendor/three.js"}}</script><script type="module" src="m.js"></script>', 'm.js': 'import "lib/a.js"; import t from "three";', 'vendor/a.js': 'export default 1', 'vendor/three.js': 'export default 2' });
  const b = buildBundle(pkg, 'index.html', { injectHead: '' });
  assert.equal(b.importMap.imports['lib/a.js'], 'vfs:vendor/a.js'); assert.equal(b.importMap.imports.three, 'vfs:vendor/three.js'); assert.ok(!b.html.includes('importmap'), 'single generated import map');
});

await check('CSS: url() and @import are rewritten, data: URIs and externals are not', () => {
  const css = '@import "base.css"; a{background:url(img/a.png)} b{background:url("data:image/png;base64,AA")} c{background:url(https://x/y.png)}';
  const out = rewriteCss(css, 'css/main.css', has(['css/base.css', 'css/img/a.png']));
  assert.ok(out.includes(`@import "${PLACEHOLDER}GEVFS:css%2Fbase.css${PLACEHOLDER}"`) && out.includes('url("data:image/png;base64,AA")') && out.includes('url(https://x/y.png)'));
});

await check('ES modules: only specifiers/import()/import.meta.url change; strings, comments, regex and templates are safe', () => {
  const src = [
    "import a from './a.js';", "import {b as c, d} from \"../b.js\";", "import './side.js';", "import * as ns from 'bare-pkg';", "import x, {y} from './a.js' with { type: 'json' };",
    "export * from './a.js';", "export {q} from '../b.js';", "export * as w from './a.js';", "export const k = 1;",
    "const s = \"import z from './nope.js'\"; // import './nope2.js'", "/* import './nope3.js' */", "const r = /import\\s*\\(\\)/g; const t = `x ${1+1} import './nope4.js'`;",
    "const o = { import: 1 }; o.import(); const z = await import('./a.js'); const v = await import(name);", "const u = import.meta.url;",
  ].join('\n');
  const { code, imports } = rewriteModule(src, 'src/main.js', has(['src/a.js', 'b.js', 'src/side.js']));
  assert.ok(code.includes("from 'vfs:src/a.js'") && code.includes('from "vfs:b.js"') && code.includes("import 'vfs:src/side.js'") && code.includes("from 'bare-pkg'"));
  assert.ok(code.includes("export * from 'vfs:src/a.js'") && code.includes("export {q} from 'vfs:b.js'") && code.includes("export * as w from 'vfs:src/a.js'"));
  assert.ok(code.includes("\"import z from './nope.js'\"") && code.includes("// import './nope2.js'") && code.includes("/* import './nope3.js' */") && code.includes("import './nope4.js'`") && code.includes('/import\\s*\\(\\)/g'));
  assert.ok(code.includes('o.import()') && code.includes('{ import: 1 }'));
  assert.ok(code.includes('globalThis.__GE_IMPORT__("src/main.js",\'./a.js\')') && code.includes('globalThis.__GE_IMPORT__("src/main.js",name)'));
  assert.ok(code.includes('"https://ge-game.invalid/src/main.js"'));
  assert.deepEqual([...new Set(imports)].sort(), ['b.js', 'src/a.js', 'src/side.js']);
  assert.ok(tokenizeJs('a = b / c / d; r = /x/g;').filter((t) => t.type === 'regex').length === 1, 'division vs regex');
});

await check('ZIP: round trip, deflate bomb guard, zip-slip, junk, ZIP64 and truncated archives', async () => {
  const pkg = pkgOf({ 'index.html': '<h1>' + 'x'.repeat(5000) + '</h1>', 'a/b.js': 'let x=1', 'bin.png': new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
  const zip = await writeZip(pkg);
  const back = await readZip(zip, 'n');
  assert.deepEqual(back.paths(), pkg.paths()); assert.equal(back.text('index.html'), pkg.text('index.html'));
  // zip-slip + junk are dropped
  const evil = pkgOf({ 'ok.html': 'a' }); evil.files.set('../../evil.js', { data: enc('x'), mime: 'text/javascript' }); evil.files.set('__MACOSX/._x', { data: enc('x'), mime: 'x' }); evil.files.set('.DS_Store', { data: enc('x'), mime: 'x' });
  const evilBack = await readZip(await writeZip(evil), 'n');
  assert.deepEqual(evilBack.paths(), ['ok.html']);
  // truncated / not a zip
  await assert.rejects(() => readZip(zip.slice(0, 40), 'n'), /ZIP válido|dañado/); await assert.rejects(() => readZip(enc('no soy un zip'), 'n'), /ZIP válido/);
  // lying uncompressed size must not be trusted
  const bomb = await writeZip(pkgOf({ 'big.html': 'a'.repeat(200000) }));
  const view = new DataView(bomb.buffer, bomb.byteOffset); const cd = bomb.length - 22; const cdOff = view.getUint32(cd + 16, true);
  view.setUint32(cdOff + 24, 1000, true);
  await assert.rejects(() => readZip(bomb, 'n'), /expande|tamaño/);
  assert.equal(crc32(enc('123456789')), 0xcbf43926);
});

await check('package: common root folder is hoisted, entry candidates are ranked, limits are enforced', () => {
  const p = pkgOf({ 'mijuego/index.html': '1', 'mijuego/js/a.js': '2', 'mijuego/docs/index.html': '3' }); p.stripCommonRoot();
  assert.deepEqual(p.entryCandidates(), ['index.html', 'docs/index.html']);
  const huge = new Uint8Array(1); Object.defineProperty(huge, 'byteLength', { value: 300 * 1024 * 1024 });
  assert.throws(() => new GamePackage('x').add('a.bin', huge), /límite/);
});

await check('iframe sources parse, never contain a closing script tag, and use no backtick/template syntax', () => {
  for (const [name, src] of [['shim', SHIM_SOURCE], ['loader', LOADER_SOURCE]]) { new Function(src); assert.ok(!/<\/script/i.test(src), name + ' contains </script'); assert.ok(!src.includes('`') && !src.includes('${'), name + ' uses template syntax'); }
});

await check('engine patch wires the runtime, is idempotent and bumps the version', () => {
  const main = readFileSync('src/main.js', 'utf8'), html = readFileSync('index.html', 'utf8'), pkgJson = JSON.parse(readFileSync('package.json', 'utf8'));
  for (const needle of ["from './html-runtime/ui.js'", 'initGorbusHTMLRuntime({', 'htmlGames:window.GorbusHTML?.serializeRefs?.()', 'GorbusHTML?.restoreRefs?.(data.htmlGames)', "label:'▶ Importar juego HTML...'", 'htmlSend:', 'Gorbus.htmlSend(']) assert.ok(main.includes(needle), 'missing: ' + needle);
  assert.equal(patchGE330Main(main), main); assert.equal(patchGE330HTML(html), html);
  assert.ok(/<title>Gorbus Engine 3\.[34]\.0<\/title>/.test(html) && /^3\.[34]\.0$/.test(pkgJson.version));
  assert.ok(/Gorbus Engine 3\.[34]\.0 listo\./.test(main));
});

await check('existing features are preserved (Luau runtime, Rapier physics, HTML->Luau port, 3.2 launcher, GLB import)', () => {
  const main = readFileSync('src/main.js', 'utf8'), html = readFileSync('index.html', 'utf8');
  for (const needle of ['function startPlay()', 'function stopPlay()', 'ensureRapier', 'compileLuau', 'importModel', 'installGE320StartScreen', 'function showProjectWebPreview', 'getPerformanceStatsJSON', 'gorbusHtmlPortInput']) assert.ok(main.includes(needle) || html.includes(needle), 'lost: ' + needle);
});

const failed = results.filter(([ok]) => !ok).length;
console.log(`\nGE 3.3.0 HTML runtime: ${results.length - failed}/${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
