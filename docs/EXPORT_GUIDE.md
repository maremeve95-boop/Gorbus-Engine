# Guía de exportación — Gorbus Engine 3.4.0

**Archivo → Exportar juego** abre un asistente de 4 pasos: *Origen y destino → Ajustes → Comprobar → Exportar*.

## Orígenes
| Origen | Qué se exporta | Cómo |
|---|---|---|
| Juego HTML (Gorbus HTML Runtime) | Los archivos **originales**, byte a byte. No se convierte nada a Luau. | `exportHtmlProject` |
| Proyecto nativo 2D/3D | Escena (`game/scene.json`), scripts Luau (`game/scripts/`), modelos extraídos a `game/assets/models/` y el **Gorbus Player** (`gorbus-player/`). | `exportNativeProject` |

## Contenido de la carpeta de distribución
`index.html` · recursos del juego · `gorbus-export.json` (manifiesto) · `serve.mjs` (servidor de prueba) · `PUBLICAR.md` · `.nojekyll` · `_headers` (MIME de `.wasm` en Netlify). Todas las rutas son relativas; no hay referencias a rutas locales del creador ni dependencias externas obligatorias en proyectos nativos. En juegos HTML las dependencias externas (CDN) que el propio juego ya usaba se **avisan** pero no se modifican.

Se genera siempre un ZIP (`<nombre>-web.zip`). En navegadores con File System Access API (Chrome, Edge, Chromebook) también se puede guardar directamente en una carpeta.

## Comprobación y vista previa
El paso 3 detecta: archivo de entrada inexistente, **recursos ausentes**, **rutas locales** (`C:\Users\…`, `file:///`, `/home/…`, `localhost:…`), dependencias externas/CDN, rutas absolutas `/x` que fallan en subcarpetas, scripts o modelos inválidos y un Gorbus Player ausente o incompleto.
- Errores **bloquean** la exportación. En juegos HTML puedes marcar «Exportar de todos modos».
- **Vista previa de la compilación**: el build se guarda en Cache Storage y lo sirve un Service Worker bajo `./gorbus-preview/`, es decir, ejecuta la salida real con sus rutas relativas. Requiere HTTPS o `localhost`.

## Publicar
**Vercel** — `vercel --prod` dentro de la carpeta (framework «Other», sin build, salida `.`) o arrastrar a vercel.com/new.
**Netlify** — arrastrar a app.netlify.com/drop o `netlify deploy --prod --dir .`.
**GitHub Pages** — subir el contenido a un repositorio → Settings → Pages → rama `main` / raíz. Se sirve en subcarpeta; por eso las rutas son relativas.
**Local** — no abras `index.html` con doble clic (file:// bloquea `fetch` y WASM): `node serve.mjs`.

## Gorbus Player
Runtime independiente (Three.js + Rapier + luau-web, sin interfaz de editor). Se compila con `npm run build` (o `npm run build:player`) en `dist/gorbus-player/`; el editor lo empaqueta en cada exportación. Si no está compilado, la exportación **falla con un mensaje claro** (`PLAYER_UNAVAILABLE`), no genera un juego roto.

### API Luau soportada por el Player (subconjunto)
`log, getTime, getPosition, setPosition, move, setScale, setColor, setVelocity, setHorizontalVelocity, applyImpulse, getSceneObjectCount, isKeyDown, isKeyJustPressed, destroyObject, setObjectVisible, setCameraPosition, showGameMessage`.
Las otras funciones `Gorbus.*` documentadas para el editor (raycast, createObject, firstPerson*, HUD, keyframes, HTML bridge…) **todavía no existen en el Player**: llamarlas escribe un error explícito en consola. Los colliders se aproximan por tipo de primitiva (cubo/esfera/cápsula).

## Limitaciones conocidas
- El Player **no se ha ejecutado** en el entorno de entrega (sin `three`/Rapier/luau-web ni red). Ejecuta `npm install && npm run build && npm run test:player` antes de publicar un juego nativo.
- Juegos HTML referenciados desde un proyecto nativo no se incluyen: expórtalos aparte.
- Los modelos GLB muy grandes (>30 MB) generan un aviso.
