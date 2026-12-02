// Generates the Tauri 2 project in native/ from a Web export, using the same generator as the editor.
// Usage: node scripts/native-scaffold.mjs [web-export-folder] [--name "Mi juego"] [--id com.empresa.juego] [--version 1.0.0]
import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
import { GamePackage } from '../src/html-runtime/vfs.js';
import { exportHtmlProject } from '../src/export/export-core.js';
import { buildNativeProject } from '../src/export/native-template.js';
const args = process.argv.slice(2); const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const src = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || 'tests/html-games/platformer';
const walk = (d, b = d, o = []) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, b, o) : o.push([relative(b, p).replaceAll('\\', '/'), readFileSync(p)]); } return o; };
const pkg = new GamePackage('game'); for (const [p, d] of walk(src)) pkg.add(p, new Uint8Array(d));
const name = opt('name', 'Gorbus Sample Game');
const web = await exportHtmlProject(pkg, { name, version: opt('version', '1.0.0') });
const project = buildNativeProject(web.dist, { name, version: opt('version', '1.0.0'), identifier: opt('id', 'com.gorbus.samplegame'), platforms: {}, orientation: 'any', fullscreen: false }, { workdir: 'native' });
const out = resolve(opt('out', 'native')); rmSync(out, { recursive: true, force: true });
for (const p of project.paths()) { const f = join(out, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, project.get(p).data); }
console.log(`Proyecto Tauri generado en ${out} (${project.fileCount} archivos). Compilar: cd native && npm install && npm run native:doctor`);
