# Compilaciones nativas (Tauri 2) — Gorbus Engine 3.4.0

El editor genera un **proyecto Tauri 2 listo para compilar** que envuelve el export Web (Gorbus Player o juego HTML) en un WebView nativo. El motor no se reescribe: WebGL, WebAssembly, Rapier y Luau corren dentro del WebView. **El navegador no puede compilar**: la compilación se hace en tu equipo o en GitHub Actions.

En el asistente elige Windows / macOS / Android / iOS → se descarga `<nombre>-tauri.zip`. Un ejemplo ya generado está en `native/` (`npm run native:scaffold` lo regenera).

## Estados (nunca simulados)
| # | Estado | Cómo se determina |
|---|---|---|
| 1 | Plataforma preparada | Existen `src-tauri/tauri.conf.json` y `dist-game/index.html` |
| 2 | Dependencias disponibles | `npm run native:doctor` ejecuta `rustc`, `cargo`, Tauri CLI, JDK/SDK/NDK, Xcode, targets de rustup… en **tu** equipo |
| 3 | Compilación realizada | El doctor busca artefactos reales (`.exe .msi .dmg .app .apk .aab .ipa`) |
| 4 | Firmada | Hay secretos configurados (no verificada) · la verificación real es con `codesign`, `signtool` o `apksigner` |

## Requisitos y comandos
| Plataforma | Salidas | Requisitos | Comando |
|---|---|---|---|
| Windows | `.exe` (NSIS), `.msi` | Windows, Rust MSVC, WebView2, Node 20+ | `npm run build:windows` |
| macOS | `.app`, `.dmg` | macOS, Rust, Xcode CLT | `npm run build:macos` |
| Android | `.apk`, `.aab` | JDK 17, Android SDK+NDK, Rust + targets android | `npm run build:android` |
| iOS | proyecto Xcode, `.ipa` | macOS, Xcode, cuenta Apple Developer | `npm run build:ios` |

## Configuración por plataforma
`src-tauri/tauri.conf.json` (común) + `tauri.windows|macos|android|ios.conf.json` (Tauri los fusiona): nombre, versión e identificador pueden diferir por plataforma. Icono: `app-icon.png` (cuadrado ≥512) → `npm run icons` genera todos los tamaños. Android/iOS usan pantalla completa; el Player añade controles táctiles en dispositivos táctiles y respeta `safe-area-inset`. Orientación móvil: se aplica en el manifiesto/Info.plist que crean `tauri android init` / `tauri ios init`.

## GitHub Actions
`.github/workflows/native-build.yml` (ya en el repo, trabaja sobre `native/`; el ZIP exportado incluye el suyo en la raíz). Ejecución manual con `platforms` o al subir una etiqueta `v*`. Runners: Windows→windows-latest, macOS/iOS→macos-latest, Android→ubuntu-latest.

### Secretos (Settings → Secrets and variables → Actions) — nunca en el repositorio
- Windows: `WINDOWS_CERTIFICATE` (pfx base64), `WINDOWS_CERTIFICATE_PASSWORD`
- macOS: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`
- Android: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
- iOS: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_TEAM_ID`, `IOS_PROVISIONING_PROFILE_BASE64`
Sin secretos, el workflow produce artefactos **sin firmar** y lo avisa; `.gitignore` excluye `*.jks *.p12 *.pfx *.mobileprovision .env`.

## Limitaciones conocidas
- **Ningún destino nativo se ha compilado en esta entrega** (no hay Rust, Tauri, Xcode ni Android SDK, ni red). El YAML de los workflows está validado sintácticamente, pero no se ha ejecutado en GitHub; es probable que necesite ajustes (versión del NDK, rutas de artefactos, firma de Windows/iOS) en la primera ejecución real.
- `src-tauri/gen/` (Android/Xcode) lo crean `tauri android init` / `tauri ios init`; no está versionado.
- La firma de Windows con certificado importado y el `.ipa` firmado son los pasos con más probabilidad de requerir ajustes.
- Algunos WebViews antiguos (Android <7, iOS <14) pueden no admitir WebAssembly/WebGL2; el Player muestra un mensaje explicativo.
