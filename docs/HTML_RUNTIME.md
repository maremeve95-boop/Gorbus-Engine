# Gorbus HTML Runtime (GE 3.3.0)

Importa y ejecuta juegos HTML completos **conservando su código original**, sin reescribirlos en Luau.

## Uso
- **Archivo ▸ Importar juego HTML…**, el botón **▶ Importar juego HTML** del panel Proyecto, o el elemento **Juego HTML** de la Caja de herramientas.
- O arrastra un `.html`, un `.zip` o una **carpeta** al visor.
- Se abre un diálogo (nombre, archivo de entrada, red externa, modo compatibilidad) y el juego arranca en el panel.
- Los botones **Play / Pause / Stop** del motor controlan el juego HTML mientras el panel está abierto.
- Los juegos quedan en una biblioteca (IndexedDB) y el proyecto `.gorbus` guarda una referencia.
- **⇩ .zip** exporta el paquete con los archivos originales; **📷** guarda una captura del canvas.

## Cómo funciona
1. `vfs.js` lee HTML suelto, carpetas o ZIP (con `DecompressionStream`) a un sistema de archivos virtual. Rechaza rutas que salen de la raíz, ZIP64 y entradas cifradas, y limita tamaño/archivos (400 MB / 6000).
2. `rewrite.js` prepara el paquete **sin tocar el código**: los scripts clásicos (externos e inline) llegan byte a byte iguales. Solo cambian atributos de recursos del HTML, `url()`/`@import` del CSS y, en **módulos ES**, los especificadores relativos (`import … from './x.js'` → `vfs:x.js`), `import(` (pasa por `__GE_IMPORT__`) e `import.meta.url`. Se fusionan los import maps y se expanden los prefijos (`"lib/": "./vendor/"`).
3. `host.js` crea un `<iframe sandbox>` **de origen opaco** y le envía el paquete por `postMessage`. El propio iframe crea sus `blob:` URLs (los del editor están bloqueados para él) y reemplaza su documento por el del juego.
4. `shim-source.js` corre dentro del iframe antes que el juego y aporta la compatibilidad.

## Compatibilidad
| Área | Estado |
|---|---|
| HTML / CSS / JS clásico | Sin modificar. `<link>`, `<img>`, `srcset`, `<audio>`, `<video>`, fuentes, `@import`, `url()` en `<style>` y en atributos `style`. |
| Módulos ES | Grafo completo, import maps (claves bare y prefijos), `import()` dinámico (también con expresión), `import.meta.url`, `export … from`. |
| DOM | Nativo (es un documento real). `setAttribute`, `.src`, `.href`, `.srcset`, `style.*`, `insertRule` y `<style>` creados por JS resuelven rutas del paquete. |
| Rutas en JS | `fetch`, `XMLHttpRequest`, `new Image()`, `new Audio()`, `new Worker()` (con `importScripts`/`fetch` relativos al worker), `new URL(x, document.baseURI)`. Un recurso ausente da 404 y se avisa en la Consola. |
| Canvas 2D / WebGL / WebGL2 | Nativo; canvas sin contaminar (`getImageData` funciona). Captura de canvas WebGL sin `preserveDrawingBuffer`. |
| Audio | Web Audio y `<audio>/<video>` nativos. Volumen y silencio global del motor se aplican a un `GainNode` maestro y a los medios. Desbloqueo de autoplay en el primer gesto. Pausa suspende contextos y medios. |
| Controles | Teclado, ratón, puntero, `pointer lock`, Gamepad API y pantalla completa nativos. Controles táctiles opcionales (WASD / flechas + botones) que sintetizan eventos de teclado; API de mando virtual (`setVirtualGamepad`). |
| Guardado | `localStorage`, `sessionStorage` y `document.cookie` simulados y **persistidos por juego** (localStorage → IndexedDB del motor, límite 5 MB). |
| Salidas | Consola (`console.*`, errores, promesas rechazadas, recursos que fallan) → Consola del motor; FPS; título; capturas; exportación ZIP. |
| Motor ↔ juego | En el juego: `Gorbus.emit(nombre, datos)`, `Gorbus.on(nombre, fn)`, `Gorbus.save/load`, `Gorbus.screenshot()`. En Luau: `Gorbus.htmlSend(nombre, json)`, `Gorbus.htmlPollEventsJSON()`, `Gorbus.htmlIsRunning()`. |
| Pausa | Congela `requestAnimationFrame`, `performance.now`, `Date.now`, `setTimeout/setInterval`, audio y medios, sin salto de tiempo al reanudar. |

## Seguridad
El juego corre en un iframe `sandbox` **sin** `allow-same-origin`: no puede leer el DOM, `localStorage`, IndexedDB ni cookies del editor (hay una prueba automática). Opciones por juego: **sin red externa** (CSP que solo permite `blob:`/`data:`) y **modo compatibilidad** (añade `allow-same-origin` para IndexedDB; elimina el aislamiento y pide confirmación).

## Limitaciones conocidas
- **`location.href/assign/replace/reload`**: el navegador los declara infalsificables, no se pueden enrutar. El host lo detecta, avisa en la Consola y reinicia la página de entrada. Los enlaces `<a href>` y los formularios sí navegan entre páginas del paquete. `window.open` queda bloqueado.
- **IndexedDB, Cache Storage, Service Workers y cookies reales** no existen en el modo aislado (IndexedDB sí con *modo compatibilidad*). Las cookies son solo de memoria.
- **Workers de módulo** (`{type:'module'}`) y `SharedWorker`: el script se carga, pero sus imports relativos no se resuelven.
- **Módulos cargados con una ruta calculada en tiempo de ejecución** funcionan si el archivo es un módulo con `import`/`export`; un `.js` sin esa sintaxis cargado por `import()` no se reescribe.
- **`import.meta.url`** devuelve una URL virtual (`https://ge-game.invalid/…`), válida para `fetch`/`Image`/`Audio` y `new URL`, no para comparar con la URL real.
- **Red externa**: las peticiones salen con origen `null`; las APIs sin CORS fallarán. CDN de scripts/imagenes funcionan.
- **Cámara, micrófono, geolocalización y WebXR** no están concedidos al iframe.
- **Navegación dentro de iframes anidados** del propio juego: sus páginas se sirven desde el paquete pero no reciben los shims.
- **Pausa y `setTimeout`**: los temporizadores se difieren, no se «congelan» a mitad de cuenta.
- **Tamaño**: paquetes de cientos de MB se copian en memoria (límite 400 MB). Se guardan en IndexedDB (cuota del navegador).
- **Navegadores**: requiere `DecompressionStream` para `.zip` (Chrome/Edge 80+, Safari 16.4+, Firefox 113+). Probado en Chromium; Safari/Firefox no se han probado.
- El `.gorbus` guarda **solo la referencia** al juego; para llevarlo a otro equipo usa **⇩ .zip**.
- **Gamepad físico y táctil real** no pueden probarse en el navegador sin cabeza; se probaron los eventos sintetizados y la API virtual.

## Pruebas
- `npm run check` — sintaxis, parches idempotentes y 11 verificaciones unitarias (`verify-ge-3.3-html-runtime.mjs`): reescritor, ZIP (bomba de descompresión, zip-slip), integración.
- `npm run test:html` — 19 pruebas en Chromium real (necesita `playwright`): ZIP, juego de un archivo, multiarchivo con CSS/imagen/audio/JSON/XHR, módulos ES + import map, WebGL + worker, pausa, volumen, multipágina, aislamiento, modo sin red, y la UI real (`index.html`) con importación, Play/Pause/Stop, guardado, mensajes, arrastrar y soltar y exportación.
- Para probar tus propios juegos: `node scripts/test-html-runtime.mjs ruta/al/juego-o-zip` (comprueba que cargan sin errores de script).
- Los juegos de `tests/html-games/` son juegos reales y completos escritos para estas pruebas (no son terceros).
