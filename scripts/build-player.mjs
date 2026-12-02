// Builds the Gorbus Player with Vite, writes dist-player/manifest.json and mirrors it to dist/gorbus-player/.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const r = spawnSync(npx, ['vite', 'build', '--config', 'vite.player.config.js'], { stdio: 'inherit' });
if (r.status !== 0) { console.error('\nFalló la compilación del Gorbus Player (¿faltan dependencias? ejecuta «npm install»).'); process.exit(r.status || 1); }
const walk = (d, o = []) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, o) : o.push(relative('dist-player', p).replaceAll('\\', '/')); } return o; };
const files = walk('dist-player').filter((f) => f !== 'manifest.json');
const manifest = { version: '3.4.0', entryJs: 'player.js', css: files.filter((f) => f.endsWith('.css')), files };
if (!files.some((f) => f.endsWith('.wasm'))) console.warn('AVISO: el player compilado no contiene .wasm; Rapier/Luau podrían no funcionar.');
writeFileSync('dist-player/manifest.json', JSON.stringify(manifest, null, 2));
if (existsSync('dist')) { rmSync('dist/gorbus-player', { recursive: true, force: true }); mkdirSync('dist/gorbus-player', { recursive: true }); cpSync('dist-player', 'dist/gorbus-player', { recursive: true }); console.log('Gorbus Player copiado a dist/gorbus-player/'); }
console.log(`Gorbus Player compilado: ${files.length} archivos.`);
