// GE 3.4.0 — Tauri 2 project generator. Wraps the Web export (Gorbus Player or HTML game) in native containers.
// Nothing here compiles anything: it produces a buildable Tauri project + CI. Compilation needs each platform's toolchain.
import { GamePackage } from '../html-runtime/vfs.js';
import { slugify, ENGINE_VERSION } from './export-core.js';
import { defaultIconBytes } from './default-icon.js';

const enc = (s) => new TextEncoder().encode(s);
export const PLATFORMS = Object.freeze({
  windows: { label: 'Windows', outputs: ['.exe (NSIS)', '.msi'], runner: 'windows-latest', needs: ['Rust (MSVC)', 'WebView2', 'Node 20+', 'Visual Studio Build Tools'] },
  macos: { label: 'macOS', outputs: ['.app', '.dmg'], runner: 'macos-latest', needs: ['Rust', 'Xcode Command Line Tools', 'Node 20+', 'macOS host'] },
  android: { label: 'Android', outputs: ['.apk', '.aab'], runner: 'ubuntu-latest', needs: ['Rust + targets android', 'JDK 17', 'Android SDK + NDK', 'Node 20+'] },
  ios: { label: 'iOS', outputs: ['Proyecto Xcode', '.ipa'], runner: 'macos-latest', needs: ['Rust + targets iOS', 'Xcode', 'Apple Developer account (para .ipa)', 'macOS host'] },
});
export const SECRETS = Object.freeze({
  windows: ['WINDOWS_CERTIFICATE (pfx en base64)', 'WINDOWS_CERTIFICATE_PASSWORD'],
  macos: ['APPLE_CERTIFICATE (p12 base64)', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_SIGNING_IDENTITY', 'APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID'],
  android: ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'],
  ios: ['APPLE_CERTIFICATE', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_TEAM_ID', 'IOS_PROVISIONING_PROFILE_BASE64'],
});
export const IDENTIFIER_RE = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/;
export const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export function validateNativeConfig(cfg) {
  const errors = [];
  if (!cfg.name || !String(cfg.name).trim()) errors.push('El nombre no puede estar vacío.');
  if (!VERSION_RE.test(cfg.version || '')) errors.push('La versión debe tener formato 1.2.3.');
  const check = (id, label) => { if (!IDENTIFIER_RE.test(id || '')) errors.push(`${label}: el identificador debe ser tipo com.empresa.juego (letras, números y guiones).`); };
  check(cfg.identifier, 'Identificador');
  for (const p of Object.keys(PLATFORMS)) { const o = cfg.platforms?.[p]; if (o?.identifier) check(o.identifier, PLATFORMS[p].label); if (o?.version && !VERSION_RE.test(o.version)) errors.push(`${PLATFORMS[p].label}: versión no válida.`); }
  return errors;
}

const json = (o) => JSON.stringify(o, null, 2) + '\n';
const CSP = "default-src 'self' ipc: http://ipc.localhost; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data: ipc: http://ipc.localhost; worker-src 'self' blob:";

export function tauriConfig(cfg) {
  const pretty = cfg.name;
  return {
    $schema: 'https://schema.tauri.app/config/2', productName: pretty, version: cfg.version, identifier: cfg.identifier,
    build: { frontendDist: '../dist-game' },
    app: { withGlobalTauri: false, windows: [{ title: pretty, width: 1280, height: 720, minWidth: 480, minHeight: 320, resizable: true, fullscreen: cfg.fullscreen === true, center: true }], security: { csp: CSP } },
    bundle: { active: true, targets: 'all', icon: ['icons/32x32.png', 'icons/128x128.png', 'icons/128x128@2x.png', 'icons/icon.icns', 'icons/icon.ico'], category: 'Game', shortDescription: pretty, publisher: cfg.publisher || undefined },
  };
}
export function platformOverrides(platform, cfg) {
  const o = cfg.platforms?.[platform] || {}; const out = {};
  if (o.name) out.productName = o.name; if (o.version) out.version = o.version; if (o.identifier) out.identifier = o.identifier;
  if (platform === 'windows') out.bundle = { targets: ['nsis', 'msi'], windows: { nsis: { installMode: 'currentUser', languages: ['Spanish', 'English'] }, wix: { language: 'es-ES' } } };
  if (platform === 'macos') out.bundle = { targets: ['app', 'dmg'], macOS: { minimumSystemVersion: '10.15' } };
  if (platform === 'android') out.bundle = { android: { minSdkVersion: 24 } };
  if (platform === 'ios') out.bundle = { iOS: { minimumSystemVersion: '14.0' } };
  if (platform === 'android' || platform === 'ios') out.app = { windows: [{ fullscreen: true }] };
  return out;
}
const CARGO = (cfg) => `[package]\nname = "${slugify(cfg.name).replace(/-/g, '_')}"\nversion = "${cfg.version.replace(/-.*/, '')}"\ndescription = "${String(cfg.name).replace(/"/g, '')} — Gorbus Engine game"\nedition = "2021"\n\n[lib]\nname = "gorbus_game_lib"\ncrate-type = ["staticlib", "cdylib", "rlib"]\n\n[build-dependencies]\ntauri-build = { version = "2", features = [] }\n\n[dependencies]\ntauri = { version = "2", features = [] }\n\n[profile.release]\nopt-level = "s"\nlto = true\ncodegen-units = 1\nstrip = true\n`;
const LIB_RS = `#[cfg_attr(mobile, tauri::mobile_entry_point)]\npub fn run() {\n    tauri::Builder::default()\n        .run(tauri::generate_context!())\n        .expect("error while running the Gorbus game");\n}\n`;
const MAIN_RS = `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]\n\nfn main() {\n    gorbus_game_lib::run();\n}\n`;

export function nativeWorkflow({ workdir = '.' } = {}) {
  const wd = workdir === '.' ? '' : `\n    defaults:\n      run:\n        working-directory: ${workdir}`;
  const dir = workdir === '.' ? '' : workdir + '/';
  return `name: Gorbus native builds\n\n# Compila el juego con Tauri 2 en los runners adecuados. Nada se simula: si falta un secreto de firma,\n# el artefacto se genera SIN firmar y el paso lo indica en el resumen.\non:\n  workflow_dispatch:\n    inputs:\n      platforms:\n        description: "Plataformas (separadas por coma): windows,macos,android,ios"\n        default: "windows,macos,android"\n  push:\n    tags: ["v*"]\n\njobs:\n  windows:\n    if: contains(format(',{0},', github.event.inputs.platforms || 'windows,macos,android'), ',windows,')\n    runs-on: windows-latest${wd}\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with: { node-version: 22, cache: npm, cache-dependency-path: ${dir}package.json }\n      - uses: dtolnay/rust-toolchain@stable\n      - uses: swatinem/rust-cache@v2\n        with: { workspaces: "${dir}src-tauri -> target" }\n      - run: npm install --no-audit --no-fund\n      - run: npx tauri icon app-icon.png\n      - name: Importar certificado (opcional)\n        if: \${{ env.WINDOWS_CERTIFICATE != '' }}\n        env: { WINDOWS_CERTIFICATE: "\${{ secrets.WINDOWS_CERTIFICATE }}", WINDOWS_CERTIFICATE_PASSWORD: "\${{ secrets.WINDOWS_CERTIFICATE_PASSWORD }}" }\n        shell: pwsh\n        run: |\n          $bytes = [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE)\n          [IO.File]::WriteAllBytes("$env:RUNNER_TEMP\\cert.pfx", $bytes)\n          $pw = ConvertTo-SecureString $env:WINDOWS_CERTIFICATE_PASSWORD -AsPlainText -Force\n          $c = Import-PfxCertificate -FilePath "$env:RUNNER_TEMP\\cert.pfx" -CertStoreLocation Cert:\\CurrentUser\\My -Password $pw\n          "WIN_THUMBPRINT=$($c.Thumbprint)" | Out-File -Append -FilePath $env:GITHUB_ENV\n      - run: npx tauri build\n      - uses: actions/upload-artifact@v4\n        with: { name: windows, path: "${dir}src-tauri/target/release/bundle/**/*.{exe,msi}", if-no-files-found: error }\n\n  macos:\n    if: contains(format(',{0},', github.event.inputs.platforms || 'windows,macos,android'), ',macos,')\n    runs-on: macos-latest${wd}\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with: { node-version: 22 }\n      - uses: dtolnay/rust-toolchain@stable\n        with: { targets: "aarch64-apple-darwin,x86_64-apple-darwin" }\n      - run: npm install --no-audit --no-fund\n      - run: npx tauri icon app-icon.png\n      - name: Compilar (firma y notarización solo si hay secretos)\n        env:\n          APPLE_CERTIFICATE: \${{ secrets.APPLE_CERTIFICATE }}\n          APPLE_CERTIFICATE_PASSWORD: \${{ secrets.APPLE_CERTIFICATE_PASSWORD }}\n          APPLE_SIGNING_IDENTITY: \${{ secrets.APPLE_SIGNING_IDENTITY }}\n          APPLE_ID: \${{ secrets.APPLE_ID }}\n          APPLE_PASSWORD: \${{ secrets.APPLE_PASSWORD }}\n          APPLE_TEAM_ID: \${{ secrets.APPLE_TEAM_ID }}\n        run: npx tauri build --target universal-apple-darwin --bundles app,dmg\n      - uses: actions/upload-artifact@v4\n        with: { name: macos, path: "${dir}src-tauri/target/universal-apple-darwin/release/bundle/**/*.{dmg,app}", if-no-files-found: error }\n\n  android:\n    if: contains(format(',{0},', github.event.inputs.platforms || 'windows,macos,android'), ',android,')\n    runs-on: ubuntu-latest${wd}\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with: { node-version: 22 }\n      - uses: actions/setup-java@v4\n        with: { distribution: temurin, java-version: 17 }\n      - uses: android-actions/setup-android@v3\n      - uses: dtolnay/rust-toolchain@stable\n        with: { targets: "aarch64-linux-android,armv7-linux-androideabi,i686-linux-android,x86_64-linux-android" }\n      - run: sdkmanager "ndk;27.0.12077973" "platforms;android-34" "build-tools;34.0.0"\n      - run: npm install --no-audit --no-fund\n      - run: npx tauri icon app-icon.png\n      - run: npx tauri android init\n      - name: Compilar APK y AAB\n        env: { NDK_HOME: "\${{ env.ANDROID_HOME }}/ndk/27.0.12077973" }\n        run: npx tauri android build --apk --aab\n      - name: Firmar (solo si hay keystore)\n        env: { KS: "\${{ secrets.ANDROID_KEYSTORE_BASE64 }}", KS_PASS: "\${{ secrets.ANDROID_KEYSTORE_PASSWORD }}", KS_ALIAS: "\${{ secrets.ANDROID_KEY_ALIAS }}", KEY_PASS: "\${{ secrets.ANDROID_KEY_PASSWORD }}" }\n        run: |\n          if [ -z "$KS" ]; then echo "::warning::Sin ANDROID_KEYSTORE_BASE64: el APK/AAB queda SIN firmar."; exit 0; fi\n          echo "$KS" | base64 -d > "$RUNNER_TEMP/release.jks"\n          APK=$(find src-tauri/gen/android -name "*-unsigned.apk" | head -n1)\n          [ -n "$APK" ] && "$ANDROID_HOME/build-tools/34.0.0/apksigner" sign --ks "$RUNNER_TEMP/release.jks" --ks-pass env:KS_PASS --ks-key-alias "$KS_ALIAS" --key-pass env:KEY_PASS --out "\${APK%-unsigned.apk}-signed.apk" "$APK"\n          AAB=$(find src-tauri/gen/android -name "*.aab" | head -n1)\n          [ -n "$AAB" ] && jarsigner -keystore "$RUNNER_TEMP/release.jks" -storepass "$KS_PASS" -keypass "$KEY_PASS" "$AAB" "$KS_ALIAS"\n          rm -f "$RUNNER_TEMP/release.jks"\n      - uses: actions/upload-artifact@v4\n        with: { name: android, path: "${dir}src-tauri/gen/android/app/build/outputs/**/*.{apk,aab}", if-no-files-found: error }\n\n  ios:\n    if: contains(format(',{0},', github.event.inputs.platforms || 'windows,macos,android'), ',ios,')\n    runs-on: macos-latest${wd}\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with: { node-version: 22 }\n      - uses: dtolnay/rust-toolchain@stable\n        with: { targets: "aarch64-apple-ios,aarch64-apple-ios-sim,x86_64-apple-ios" }\n      - run: npm install --no-audit --no-fund\n      - run: npx tauri icon app-icon.png\n      - run: npx tauri ios init\n      - name: Compilar .ipa (requiere certificado y perfil de Apple)\n        env: { APPLE_CERTIFICATE: "\${{ secrets.APPLE_CERTIFICATE }}", APPLE_CERTIFICATE_PASSWORD: "\${{ secrets.APPLE_CERTIFICATE_PASSWORD }}", APPLE_TEAM_ID: "\${{ secrets.APPLE_TEAM_ID }}" }\n        run: |\n          if [ -z "$APPLE_CERTIFICATE" ]; then echo "::warning::Sin certificado de Apple: solo se deja el proyecto Xcode (src-tauri/gen/apple), no se genera .ipa firmado."; exit 0; fi\n          npx tauri ios build --export-method app-store-connect\n      - uses: actions/upload-artifact@v4\n        with:\n          name: ios-project-and-ipa\n          path: |\n            ${dir}src-tauri/gen/apple\n            ${dir}src-tauri/gen/apple/build/arm64/*.ipa\n          if-no-files-found: warn\n`;
}

export const DOCTOR_MJS = String.raw`// Comprueba de verdad qué hay instalado en ESTE equipo y qué artefactos existen. No simula nada.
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
`;

export function nativeReadme(cfg) {
  const rows = Object.entries(PLATFORMS).map(([k, p]) => `| ${p.label} | ${p.outputs.join(', ')} | ${p.needs.join('; ')} |`).join('\n');
  return `# ${cfg.name} — proyecto nativo (Tauri 2)\n\nGenerado por Gorbus Engine ${ENGINE_VERSION}. Contiene el juego Web exportado (\`dist-game/\`) y la configuración de Tauri.\nEl runtime Web (WebGL, WebAssembly, Rapier, Luau) se ejecuta dentro del WebView nativo; no se reescribe en otros lenguajes.\n\n| Plataforma | Salidas | Requisitos |\n|---|---|---|\n${rows}\n\n## Comandos\n\`\`\`bash\nnpm install\nnpm run native:doctor      # comprueba dependencias y artefactos reales en este equipo\nnpm run icons              # genera todos los iconos desde app-icon.png\nnpm run build:windows      # solo en Windows → .exe/.msi\nnpm run build:macos        # solo en macOS   → .app/.dmg\nnpm run build:android      # tauri android init (1.ª vez) + .apk/.aab\nnpm run build:ios          # solo en macOS   → proyecto Xcode / .ipa\n\`\`\`\n\n## CI\n\`.github/workflows/native-build.yml\` compila cada destino en su runner. La firma usa **secretos del repositorio**; no hay certificados ni claves en este proyecto.\n\n## Secretos (Settings → Secrets and variables → Actions)\n${Object.entries(SECRETS).map(([k, v]) => `- **${PLATFORMS[k].label}**: ${v.join(', ')}`).join('\n')}\n\n## Limitaciones\n- Un destino solo se compila en su sistema operativo (macOS/iOS requieren macOS; Windows requiere Windows).\n- Sin secretos, los artefactos se generan **sin firmar**; no se instalarán sin avisos del sistema.\n- iOS: el \`.ipa\` exige cuenta de Apple Developer. Los proyectos Android/Xcode (\`src-tauri/gen\`) los crea \`tauri android init\` / \`tauri ios init\`.\n- Orientación móvil: ${cfg.orientation || 'any'} (se aplica en el manifiesto/Info.plist generados tras el \`init\`).\n`;
}

/** @param dist GamePackage with the web export (index.html at the root). Returns a GamePackage with the full Tauri project. */
export function buildNativeProject(dist, cfg, { workdir = '.' } = {}) {
  const errors = validateNativeConfig(cfg);
  if (errors.length) throw new Error(errors.join(' '));
  if (!dist?.has('index.html')) throw new Error('El export Web no tiene index.html en la raíz.');
  const out = new GamePackage(cfg.name);
  for (const p of dist.paths()) if (!/^(serve\.mjs|PUBLICAR\.md|_headers|\.nojekyll)$/.test(p)) out.add('dist-game/' + p, dist.get(p).data, dist.get(p).mime);
  out.add('app-icon.png', cfg.icon instanceof Uint8Array ? cfg.icon : defaultIconBytes(), 'image/png');
  const platforms = cfg.platforms || {};
  out.add('src-tauri/tauri.conf.json', enc(json(tauriConfig(cfg))));
  for (const p of Object.keys(PLATFORMS)) out.add(`src-tauri/tauri.${p}.conf.json`, enc(json(platformOverrides(p, cfg))));
  out.add('src-tauri/Cargo.toml', enc(CARGO(cfg))); out.add('src-tauri/build.rs', enc('fn main() {\n    tauri_build::build()\n}\n'));
  out.add('src-tauri/src/main.rs', enc(MAIN_RS)); out.add('src-tauri/src/lib.rs', enc(LIB_RS));
  out.add('src-tauri/capabilities/default.json', enc(json({ $schema: '../gen/schemas/desktop-schema.json', identifier: 'default', description: 'Permisos mínimos del juego', windows: ['main'], permissions: ['core:default'] })));
  out.add('package.json', enc(json({ name: slugify(cfg.name), version: cfg.version.replace(/-.*/, ''), private: true, type: 'module', scripts: { 'native:doctor': 'node scripts/native-doctor.mjs', icons: 'tauri icon app-icon.png', tauri: 'tauri', 'build:windows': 'tauri icon app-icon.png && tauri build', 'build:macos': 'tauri icon app-icon.png && tauri build --bundles app,dmg', 'build:android': 'tauri icon app-icon.png && tauri android init && tauri android build --apk --aab', 'build:ios': 'tauri icon app-icon.png && tauri ios init && tauri ios build', dev: 'tauri dev' }, devDependencies: { '@tauri-apps/cli': '^2.0.0' } })));
  out.add('scripts/native-doctor.mjs', enc(DOCTOR_MJS)); out.add('.github/workflows/native-build.yml', enc(nativeWorkflow({ workdir })));
  out.add('native-config.json', enc(json({ name: cfg.name, version: cfg.version, identifier: cfg.identifier, orientation: cfg.orientation || 'any', fullscreen: cfg.fullscreen === true, platforms, generatedBy: 'Gorbus Engine ' + ENGINE_VERSION })));
  out.add('README_NATIVE.md', enc(nativeReadme(cfg))); out.add('.gitignore', enc('node_modules/\nsrc-tauri/target/\nsrc-tauri/gen/\nsrc-tauri/icons/\nnative-status.json\n*.jks\n*.keystore\n*.p12\n*.pfx\n*.mobileprovision\n.env\n.env.*\n'));
  return out;
}
