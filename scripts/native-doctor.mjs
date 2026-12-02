// Comprueba de verdad qué hay instalado en ESTE equipo y qué artefactos existen. No simula nada.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { platform } from 'node:os';
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', shell: platform() === 'win32' }); return r.status === 0 ? String(r.stdout || r.stderr).trim().split('\n')[0] : null; };
const host = platform();
const dep = (name, value, required = true) => ({ name, ok: Boolean(value), detail: value || 'no encontrado', required });
const common = () => [dep('Node', run('node', ['-v'])), dep('Rust (rustc)', run('rustc', ['--version'])), dep('Cargo', run('cargo', ['--version'])), dep('Tauri CLI', run('npx', ['--no-install', 'tauri', '--version']))];
const installed = (run('rustup', ['target', 'list', '--installed']) || '').split('\n');
const has = (t) => installed.includes(t);
const deps = {
  windows: host === 'win32' ? [...common(), dep('MSVC Build Tools', run('where', ['cl']), false)] : [dep('Host Windows (solo se compila en Windows)', null)],
  macos: host === 'darwin' ? [...common(), dep('Xcode CLT', run('xcode-select', ['-p']))] : [dep('Host macOS (solo se compila en macOS)', null)],
  android: [...common(), dep('JAVA_HOME', process.env.JAVA_HOME), dep('ANDROID_HOME', process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT), dep('NDK_HOME', process.env.NDK_HOME), dep('target aarch64-linux-android', has('aarch64-linux-android') ? 'instalado' : null)],
  ios: host === 'darwin' ? [...common(), dep('Xcode', run('xcodebuild', ['-version'])), dep('target aarch64-apple-ios', has('aarch64-apple-ios') ? 'instalado' : null)] : [dep('Host macOS (solo se compila en macOS)', null)],
};
const walk = (dir, out = []) => { if (!existsSync(dir)) return out; for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) { if (/\.app$/.test(n)) out.push(p); else walk(p, out); } else out.push(p); } return out; };
const exts = { windows: /\.(exe|msi)$/i, macos: /\.(dmg|app)$/i, android: /\.(apk|aab)$/i, ios: /\.ipa$/i };
const found = walk('src-tauri/target').concat(walk('src-tauri/gen'));
const secrets = { windows: ['WINDOWS_CERTIFICATE'], macos: ['APPLE_CERTIFICATE', 'APPLE_SIGNING_IDENTITY'], android: ['ANDROID_KEYSTORE_BASE64'], ios: ['APPLE_CERTIFICATE', 'APPLE_TEAM_ID'] };
const status = {};
for (const p of Object.keys(deps)) {
  const artifacts = found.filter((f) => exts[p].test(f) && !/(deps|build|incremental)[\\/]/.test(f));
  status[p] = { prepared: existsSync('src-tauri/tauri.conf.json') && existsSync('dist-game/index.html'), dependencies: { ok: deps[p].every((d) => d.ok || !d.required), items: deps[p] }, built: { done: artifacts.length > 0, artifacts }, signed: { configured: secrets[p].every((s) => Boolean(process.env[s])), verified: false, note: 'La firma se verifica con la herramienta de cada plataforma (codesign, signtool, apksigner).' } };
}
writeFileSync('native-status.json', JSON.stringify({ checkedAt: new Date().toISOString(), host, platforms: status }, null, 2));
const L = { windows: 'Windows', macos: 'macOS', android: 'Android', ios: 'iOS' };
for (const [p, s] of Object.entries(status)) {
  console.log('\n' + L[p]);
  console.log('  1. Preparada:        ' + (s.prepared ? 'sí' : 'NO'));
  console.log('  2. Dependencias:     ' + (s.dependencies.ok ? 'disponibles' : 'FALTAN → ' + s.dependencies.items.filter((d) => !d.ok && d.required).map((d) => d.name).join(', ')));
  console.log('  3. Compilación:      ' + (s.built.done ? 'realizada (' + s.built.artifacts.length + ' artefacto/s)' : 'no realizada'));
  console.log('  4. Firma:            ' + (s.signed.configured ? 'secretos configurados (no verificada)' : 'sin secretos → sin firmar'));
}
console.log('\nDetalle en native-status.json');
