# Gorbus Sample Game — proyecto nativo (Tauri 2)

Generado por Gorbus Engine 3.4.0. Contiene el juego Web exportado (`dist-game/`) y la configuración de Tauri.
El runtime Web (WebGL, WebAssembly, Rapier, Luau) se ejecuta dentro del WebView nativo; no se reescribe en otros lenguajes.

| Plataforma | Salidas | Requisitos |
|---|---|---|
| Windows | .exe (NSIS), .msi | Rust (MSVC); WebView2; Node 20+; Visual Studio Build Tools |
| macOS | .app, .dmg | Rust; Xcode Command Line Tools; Node 20+; macOS host |
| Android | .apk, .aab | Rust + targets android; JDK 17; Android SDK + NDK; Node 20+ |
| iOS | Proyecto Xcode, .ipa | Rust + targets iOS; Xcode; Apple Developer account (para .ipa); macOS host |

## Comandos
```bash
npm install
npm run native:doctor      # comprueba dependencias y artefactos reales en este equipo
npm run icons              # genera todos los iconos desde app-icon.png
npm run build:windows      # solo en Windows → .exe/.msi
npm run build:macos        # solo en macOS   → .app/.dmg
npm run build:android      # tauri android init (1.ª vez) + .apk/.aab
npm run build:ios          # solo en macOS   → proyecto Xcode / .ipa
```

## CI
`.github/workflows/native-build.yml` compila cada destino en su runner. La firma usa **secretos del repositorio**; no hay certificados ni claves en este proyecto.

## Secretos (Settings → Secrets and variables → Actions)
- **Windows**: WINDOWS_CERTIFICATE (pfx en base64), WINDOWS_CERTIFICATE_PASSWORD
- **macOS**: APPLE_CERTIFICATE (p12 base64), APPLE_CERTIFICATE_PASSWORD, APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID
- **Android**: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD
- **iOS**: APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD, APPLE_TEAM_ID, IOS_PROVISIONING_PROFILE_BASE64

## Limitaciones
- Un destino solo se compila en su sistema operativo (macOS/iOS requieren macOS; Windows requiere Windows).
- Sin secretos, los artefactos se generan **sin firmar**; no se instalarán sin avisos del sistema.
- iOS: el `.ipa` exige cuenta de Apple Developer. Los proyectos Android/Xcode (`src-tauri/gen`) los crea `tauri android init` / `tauri ios init`.
- Orientación móvil: any (se aplica en el manifiesto/Info.plist generados tras el `init`).
