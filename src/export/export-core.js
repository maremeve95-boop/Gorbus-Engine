// GE 3.4.0 — Web export core. Pure ES module (no DOM, no editor globals): runs in the editor, in Node tests and in CI.
// Two pipelines:
//   • HTML projects (Gorbus HTML Runtime): original files are copied byte-for-byte; nothing is converted to Luau.
//   • Native 2D/3D projects: scene + scripts + models are packaged next to the Gorbus Player runtime.
import { GamePackage, writeZip, resolveReference, isHtmlPath, isCssPath, isScriptPath, isExternalReference, normalizePath, guessMime } from '../html-runtime/vfs.js';
import { buildBundle } from '../html-runtime/rewrite.js';

export const EXPORT_FORMAT = 1;
export const ENGINE_VERSION = '3.4.0';
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder('utf-8').decode(b);

export class ExportError extends Error {
  constructor(code, message, report = null) { super(message); this.name = 'ExportError'; this.code = code; this.report = report; }
}

export const slugify = (value, fallback = 'juego') =>
  String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || fallback;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ----------------------------------------------------------------------------------------------------------------
// Report helpers
// ----------------------------------------------------------------------------------------------------------------
function newReport(kind) {
  return { kind, errors: [], warnings: [], info: [], missing: [], externals: [], localPaths: [], rootAbsolute: [], stats: {} };
}
const addIssue = (report, level, code, message, file) => report[level === 'error' ? 'errors' : level === 'warning' ? 'warnings' : 'info'].push({ code, message, file: file || null });
export const isBlocked = (report, force = false) => report.errors.length > 0 && !force;

const LOCAL_PATH_RE = [
  /\b[A-Za-z]:\\{1,2}(?:Users|Documents and Settings|Windows|Program Files)\\{1,2}[^\s"'`<>]*/g,
  /\bfile:\/\/\/[^\s"'`<>]*/g,
  /(?:^|[\s"'`(=])\/(?:Users|home)\/[A-Za-z0-9._-]+\/[^\s"'`<>)]*/g,
  /\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d{2,5})\b[^\s"'`<>]*/g,
];
const URL_RE = /\bhttps?:\/\/[^\s"'`)<>\\]+/g;
const HARMLESS_URL = /^https?:\/\/(?:www\.w3\.org|schemas\.|purl\.org|xmlns\.|github\.com\/|developer\.mozilla\.org|creativecommons\.org|opensource\.org)/i;
const DEP_HOSTS = /(cdn|unpkg|jsdelivr|cdnjs|googleapis|gstatic|fonts\.|esm\.sh|skypack|jspm)/i;

function scanTexts(pkg, report) {
  const seenExternal = new Set();
  for (const path of pkg.paths()) {
    if (!(isHtmlPath(path) || isCssPath(path) || isScriptPath(path) || /\.(json|svg|txt|md|webmanifest)$/i.test(path))) continue;
    const file = pkg.get(path);
    if (file.data.byteLength > 4 * 1024 * 1024) continue; // skip huge minified bundles / data blobs
    const text = dec(file.data);
    for (const re of LOCAL_PATH_RE) {
      re.lastIndex = 0; let m;
      while ((m = re.exec(text))) { const hit = m[0].trim().slice(0, 120); if (!report.localPaths.some((x) => x.file === path && x.value === hit)) report.localPaths.push({ file: path, value: hit }); if (report.localPaths.length > 50) break; }
    }
    URL_RE.lastIndex = 0; let u;
    while ((u = URL_RE.exec(text))) {
      const url = u[0].replace(/[.,;]+$/, '');
      if (HARMLESS_URL.test(url) || /\.(?:test|example|invalid)\b/.test(url)) continue;
      if (!isScriptPath(path) && !isHtmlPath(path) && !isCssPath(path)) continue;
      const key = path + '|' + url;
      if (seenExternal.has(key)) continue; seenExternal.add(key);
      if (report.externals.length < 100) report.externals.push({ file: path, url, cdn: DEP_HOSTS.test(url) });
    }
  }
  // Root-absolute references ("/img/a.png") work in the editor runtime but break when the game is hosted in a sub-folder (GitHub Pages).
  const ATTR = /\b(?:src|href|poster|data-src)\s*=\s*["'](\/(?!\/)[^"'#?]+)/gi;
  for (const path of pkg.paths()) {
    if (!isHtmlPath(path)) continue;
    const text = dec(pkg.get(path).data); ATTR.lastIndex = 0; let m;
    while ((m = ATTR.exec(text))) if (report.rootAbsolute.length < 50 && !report.rootAbsolute.some((x) => x.file === path && x.value === m[1])) report.rootAbsolute.push({ file: path, value: m[1] });
  }
}

// ----------------------------------------------------------------------------------------------------------------
// HTML projects → standalone web game
// ----------------------------------------------------------------------------------------------------------------
export function analyzeHtmlPackage(pkg, entry) {
  const report = newReport('html');
  if (!pkg || !pkg.fileCount) { addIssue(report, 'error', 'EMPTY', 'El proyecto no contiene archivos.'); return report; }
  if (!entry || !pkg.has(entry)) { addIssue(report, 'error', 'NO_ENTRY', `No existe el archivo de entrada «${entry || '(ninguno)'}».`); return report; }
  report.stats = { files: pkg.fileCount, bytes: pkg.totalBytes, entry };
  try {
    const bundle = buildBundle(pkg, entry, { injectHead: '' });
    report.missing = bundle.missing.slice();
    for (const w of bundle.warnings || []) addIssue(report, 'warning', 'PACKAGE', w);
  } catch (error) { addIssue(report, 'error', 'ANALYSIS', 'No se pudo analizar el juego: ' + (error?.message || error)); return report; }
  for (const p of report.missing) addIssue(report, 'error', 'MISSING_RESOURCE', `Recurso ausente en el proyecto: ${p}`, p);
  scanTexts(pkg, report);
  for (const x of report.localPaths) addIssue(report, 'error', 'LOCAL_PATH', `Ruta local del equipo del creador: ${x.value}`, x.file);
  for (const x of report.externals) addIssue(report, 'warning', x.cdn ? 'EXTERNAL_DEPENDENCY' : 'EXTERNAL_URL', `${x.cdn ? 'Dependencia externa (necesita Internet)' : 'URL externa'}: ${x.url}`, x.file);
  for (const x of report.rootAbsolute) addIssue(report, 'warning', 'ROOT_ABSOLUTE', `Ruta absoluta «${x.value}»: falla si el juego se publica en una subcarpeta (p. ej. GitHub Pages). Usa una ruta relativa.`, x.file);
  if (entry !== 'index.html' && pkg.has('index.html')) addIssue(report, 'warning', 'ENTRY_NOT_INDEX', `El proyecto ya tiene un index.html propio y se conserva sin cambios; el juego se abre en ${entry}.`, entry);
  if (!pkg.paths().some((p) => /\.wasm$/i.test(p)) && report.externals.some((x) => /\.wasm/i.test(x.url))) addIssue(report, 'warning', 'WASM_EXTERNAL', 'Un módulo WASM se carga desde Internet; inclúyelo en el proyecto para exportarlo sin dependencias.');
  if (pkg.paths().some((p) => /\.wasm$/i.test(p))) addIssue(report, 'info', 'WASM_MIME', 'El juego incluye WASM: el servidor debe enviarlo como application/wasm (Vercel, Netlify y GitHub Pages lo hacen).');
  return report;
}

const REDIRECT_HTML = (entry, title) => `<!doctype html>\n<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>\n<meta http-equiv="refresh" content="0; url=./${encodeURI(entry)}"><script>location.replace('./${encodeURI(entry).replace(/'/g, "\\'")}'+location.search+location.hash)</script></head>\n<body><a href="./${encodeURI(entry)}">Abrir el juego</a></body></html>\n`;

const NETLIFY_HEADERS = '/*\n  X-Content-Type-Options: nosniff\n/*.wasm\n  Content-Type: application/wasm\n';
export function publishGuide(name) {
  return `# Publicar «${name}»\n\nEsta carpeta es un sitio estático autocontenido. Todas las rutas son relativas.\n\n## Vercel\n1. \`npm i -g vercel\` y, dentro de esta carpeta, \`vercel --prod\` (framework: «Other», sin comando de build, directorio de salida: \`.\`).\n2. O arrastra la carpeta a https://vercel.com/new.\n\n## Netlify\n1. Arrastra esta carpeta a https://app.netlify.com/drop, o usa \`netlify deploy --prod --dir .\`.\n2. El archivo \`_headers\` ya fuerza \`application/wasm\`.\n\n## GitHub Pages\n1. Sube el contenido de esta carpeta a un repositorio (rama \`main\`).\n2. Settings → Pages → «Deploy from a branch» → \`main\` / \`/ (root)\`.\n3. El archivo \`.nojekyll\` evita que Jekyll ignore carpetas con guion bajo. El juego se sirve en \`https://usuario.github.io/repositorio/\` (subcarpeta): por eso las rutas son relativas.\n\n## Probar en local\nNo abras index.html con doble clic (file://): los navegadores bloquean fetch y WebAssembly. Usa \`node serve.mjs\` (incluido) o \`npx serve .\`.\n`;
}
export const SERVE_MJS = `// Servidor estático mínimo para probar la exportación: node serve.mjs [puerto]\nimport http from 'node:http'; import { readFile, stat } from 'node:fs/promises'; import { extname, join, normalize, resolve } from 'node:path';\nconst root = resolve('.'); const port = Number(process.argv[2]) || 8080;\nconst T = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.luau':'text/plain; charset=utf-8','.txt':'text/plain' };\nhttp.createServer(async (req, res) => {\n  try {\n    let p = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\\\])+/, ''); let f = join(root, p);\n    if (!f.startsWith(root)) { res.writeHead(403).end(); return; }\n    if ((await stat(f).catch(() => null))?.isDirectory()) f = join(f, 'index.html');\n    const data = await readFile(f); res.writeHead(200, { 'content-type': T[extname(f).toLowerCase()] || 'application/octet-stream' }).end(data);\n  } catch { res.writeHead(404).end('Not found'); }\n}).listen(port, () => console.log('Gorbus export en http://localhost:' + port));\n`;

function addHostingFiles(dist, name) {
  if (!dist.has('.nojekyll')) dist.add('.nojekyll', new Uint8Array(0), 'text/plain');
  if (!dist.has('_headers')) dist.add('_headers', enc(NETLIFY_HEADERS), 'text/plain');
  if (!dist.has('serve.mjs')) dist.add('serve.mjs', enc(SERVE_MJS), 'text/javascript');
  if (!dist.has('PUBLICAR.md')) dist.add('PUBLICAR.md', enc(publishGuide(name)), 'text/markdown');
}
function dataUrlToBytes(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const bin = atob(m[2]); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { ext: m[1] === 'jpeg' ? 'jpg' : m[1], bytes: out };
}
function manifestFor(kind, info, dist, extra = {}) {
  const files = dist.paths().filter((p) => p !== 'gorbus-export.json').map((p) => ({ path: p, bytes: dist.get(p).data.byteLength }));
  return { format: EXPORT_FORMAT, engine: 'Gorbus Engine ' + ENGINE_VERSION, kind, name: info.name, version: info.version, exportedAt: info.exportedAt, files, ...extra };
}

/** Exports a Gorbus HTML Runtime project: original files are untouched. */
export async function exportHtmlProject(pkg, opts = {}) {
  const name = opts.name || pkg?.name || 'Juego HTML';
  const entry = opts.entry || pkg?.entryCandidates?.()[0];
  const report = analyzeHtmlPackage(pkg, entry);
  if (isBlocked(report, opts.force)) throw new ExportError('VALIDATION_FAILED', `La exportación se ha detenido: ${report.errors.length} error(es). Primer error: ${report.errors[0].message}`, report);
  const dist = new GamePackage(name);
  for (const path of pkg.paths()) dist.add(path, pkg.get(path).data, pkg.get(path).mime); // byte-for-byte
  if (!pkg.has('index.html') && entry !== 'index.html') dist.add('index.html', enc(REDIRECT_HTML(entry, name)), 'text/html');
  const thumb = dataUrlToBytes(opts.thumbnail);
  if (thumb && !dist.has('gorbus-thumbnail.' + thumb.ext)) dist.add('gorbus-thumbnail.' + thumb.ext, thumb.bytes);
  addHostingFiles(dist, name);
  const info = { name, version: opts.version || '1.0.0', exportedAt: opts.exportedAt || new Date().toISOString() };
  dist.add('gorbus-export.json', enc(JSON.stringify(manifestFor('html', info, dist, { entry, thumbnail: thumb ? 'gorbus-thumbnail.' + thumb.ext : null }), null, 2)), 'application/json');
  const zip = await writeZip(dist);
  return { dist, zip, zipName: `${slugify(name)}-web.zip`, report, entry, indexPath: pkg.has('index.html') && entry !== 'index.html' ? entry : 'index.html' };
}

// ----------------------------------------------------------------------------------------------------------------
// Native 2D/3D projects → Gorbus Player
// ----------------------------------------------------------------------------------------------------------------
const MODEL_LIMIT = 30 * 1024 * 1024;
function b64ToBytes(b64) { const bin = atob(String(b64)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
const validPlayerManifest = (m) => m && typeof m.entryJs === 'string' && Array.isArray(m.files);

export function analyzeNativeProject(scene, player) {
  const report = newReport('native');
  if (!scene || scene.format !== 'GorbusScene' || !Array.isArray(scene.objects)) { addIssue(report, 'error', 'BAD_SCENE', 'La escena no tiene el formato GorbusScene esperado.'); return report; }
  const files = scene.files && typeof scene.files === 'object' ? scene.files : {};
  report.stats = { objects: scene.objects.length, scripts: Object.keys(files).length, mode: scene.mode === '2d' ? '2d' : '3d' };
  if (!scene.objects.length) addIssue(report, 'warning', 'EMPTY_SCENE', 'La escena no tiene objetos.');
  const sources = { 'main.luau': scene.luauScript, ...files };
  if (typeof sources['main.luau'] !== 'string' || !sources['main.luau'].trim()) addIssue(report, 'warning', 'NO_MAIN', 'main.luau está vacío: el juego se exportará sin lógica global.');
  for (const [path, text] of Object.entries(files)) {
    if (normalizePath(path) === null || path.includes('..')) addIssue(report, 'error', 'BAD_SCRIPT_PATH', `Ruta de script no permitida: ${path}`, path);
    if (typeof text !== 'string') addIssue(report, 'error', 'BAD_SCRIPT', `El script ${path} no es texto.`, path);
    else for (const re of LOCAL_PATH_RE) { re.lastIndex = 0; if (re.test(text)) { addIssue(report, 'error', 'LOCAL_PATH', `El script ${path} contiene una ruta local del equipo.`, path); break; } }
  }
  scene.objects.forEach((obj, index) => {
    const label = obj?.name || `objeto ${index + 1}`;
    if (obj?.scriptPath && typeof sources[obj.scriptPath] !== 'string') addIssue(report, 'error', 'MISSING_SCRIPT', `«${label}» usa el script ${obj.scriptPath}, que no existe en el proyecto.`, obj.scriptPath);
    if (obj?.kind === 'MODEL') {
      if (typeof obj.modelData !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(obj.modelData) || !obj.modelData.length) addIssue(report, 'error', 'MISSING_MODEL', `El modelo «${label}» no contiene datos válidos.`, label);
      else if (obj.modelData.length * 0.75 > MODEL_LIMIT) addIssue(report, 'warning', 'BIG_MODEL', `El modelo «${label}» supera 30 MB y tardará en cargar.`, label);
    }
  });
  if (Array.isArray(scene.htmlGames) && scene.htmlGames.length) addIssue(report, 'warning', 'HTML_REFS', 'Las referencias a juegos HTML no se incluyen en la exportación nativa: expórtalos aparte como juego HTML.');
  if (!player) addIssue(report, 'error', 'PLAYER_MISSING', 'No está disponible el Gorbus Player compilado. Ejecuta «npm run build» (genera dist/gorbus-player) y vuelve a exportar.');
  else if (!validPlayerManifest(player.manifest)) addIssue(report, 'error', 'PLAYER_INVALID', 'El manifiesto del Gorbus Player no es válido.');
  else {
    const missing = player.manifest.files.filter((f) => !player.files.has(f));
    if (missing.length) addIssue(report, 'error', 'PLAYER_INCOMPLETE', `Faltan archivos del Gorbus Player: ${missing.slice(0, 5).join(', ')}`);
    if (!player.manifest.files.some((f) => /\.wasm$/i.test(f))) addIssue(report, 'warning', 'NO_WASM', 'El Gorbus Player no incluye ningún .wasm (Rapier/Luau): la física y los scripts no funcionarán.');
  }
  return report;
}

const PLAYER_INDEX = (name, entryJs, css, icon) => `<!doctype html>\n<html lang="es"><head><meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">\n<meta name="mobile-web-app-capable" content="yes"><meta name="theme-color" content="#0b0d12">\n<title>${escapeHtml(name)}</title>${icon ? `\n<link rel="icon" href="./${icon}">` : ''}\n${css.map((c) => `<link rel="stylesheet" href="./gorbus-player/${c}">`).join('\n')}\n<style>html,body{margin:0;height:100%;background:#0b0d12;color:#cfd6e4;font:14px system-ui,sans-serif;overflow:hidden;touch-action:none}#gorbus-player-boot{position:fixed;inset:0;display:grid;place-items:center;text-align:center}#gorbus-player-boot[hidden]{display:none}</style>\n</head><body>\n<div id="gorbus-player-boot" role="status">Cargando «${escapeHtml(name)}»…</div>\n<div id="gorbus-player-root"></div>\n<noscript>Este juego necesita JavaScript.</noscript>\n<script>window.GORBUS_PLAYER_CONFIG=${JSON.stringify({ project: './game/project.json', base: './' })};</script>\n<script type="module" src="./gorbus-player/${entryJs}"></script>\n</body></html>\n`;

/** Exports a native project. `player` = { manifest, files: Map<path, Uint8Array> } from the compiled Gorbus Player. */
export async function exportNativeProject(scene, player, opts = {}) {
  const name = opts.name || scene?.project || 'Mi juego';
  const report = analyzeNativeProject(scene, player);
  if (isBlocked(report, false)) throw new ExportError(report.errors.some((e) => e.code.startsWith('PLAYER')) ? 'PLAYER_UNAVAILABLE' : 'VALIDATION_FAILED', `La exportación se ha detenido: ${report.errors[0].message}`, report);
  const dist = new GamePackage(name);
  for (const f of player.manifest.files) dist.add('gorbus-player/' + f, player.files.get(f));
  const mode = scene.mode === '2d' ? '2d' : '3d';
  const scripts = { 'main.luau': scene.luauScript || '', ...(scene.files || {}) };
  const scriptPaths = [];
  for (const [path, text] of Object.entries(scripts)) { const clean = normalizePath(path); dist.add('game/scripts/' + clean, enc(text), 'text/plain'); scriptPaths.push(clean); }
  let modelIndex = 0;
  const objects = scene.objects.map((obj) => {
    if (obj?.kind !== 'MODEL' || typeof obj.modelData !== 'string') return obj;
    const ext = obj.modelFormat === 'gltf' ? 'gltf' : 'glb';
    const file = `assets/models/${String(++modelIndex).padStart(2, '0')}-${slugify(obj.name || obj.modelFilename || 'modelo', 'modelo')}.${ext}`;
    dist.add('game/' + file, ext === 'gltf' ? enc(decodeURIComponent(escape(atob(obj.modelData)))) : b64ToBytes(obj.modelData));
    const { modelData, ...rest } = obj; return { ...rest, modelUrl: file };
  });
  const sceneOut = { ...scene, objects, files: undefined, luauScript: undefined, htmlGames: undefined, legacyLuaScript: undefined, scriptPaths };
  dist.add('game/scene.json', enc(JSON.stringify(sceneOut)), 'application/json');
  const thumb = dataUrlToBytes(opts.thumbnail);
  if (thumb) dist.add('gorbus-thumbnail.' + thumb.ext, thumb.bytes);
  const info = { name, version: opts.version || '1.0.0', exportedAt: opts.exportedAt || new Date().toISOString() };
  dist.add('game/project.json', enc(JSON.stringify({ format: EXPORT_FORMAT, name, version: info.version, mode, scene: 'scene.json', scripts: scriptPaths, thumbnail: thumb ? '../gorbus-thumbnail.' + thumb.ext : null, playerVersion: player.manifest.version || ENGINE_VERSION, settings: { fullscreen: opts.fullscreen !== false, touchControls: opts.touchControls !== false } }, null, 2)), 'application/json');
  dist.add('index.html', enc(PLAYER_INDEX(name, player.manifest.entryJs, player.manifest.css || [], thumb ? 'gorbus-thumbnail.' + thumb.ext : null)), 'text/html');
  addHostingFiles(dist, name);
  dist.add('gorbus-export.json', enc(JSON.stringify(manifestFor('native-' + mode, info, dist, { entry: 'index.html', player: player.manifest.version || ENGINE_VERSION }), null, 2)), 'application/json');
  const zip = await writeZip(dist);
  return { dist, zip, zipName: `${slugify(name)}-web.zip`, report, entry: 'index.html', indexPath: 'index.html', mode };
}

export { guessMime, isExternalReference, resolveReference };
