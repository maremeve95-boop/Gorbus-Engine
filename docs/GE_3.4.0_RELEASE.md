# Gorbus Engine 3.4.0 — notas de versión

Parte de 3.3.0. Nada se reconstruyó: el parche `scripts/ge-3.4-integration.mjs` se aplica desde `prepare.mjs` (mismo mecanismo que 3.0–3.3) y falla si un anclaje no es único.

## Estado por apartado (honesto)
| Apartado | Estado |
|---|---|
| 1. Exportación Web de juegos HTML | **Hecho y probado** (Node + Chromium, alojado en subcarpeta, bytes originales idénticos) |
| 1. Exportación Web de proyectos nativos 2D/3D | **Empaquetado hecho y probado**; el **Gorbus Player está escrito pero NO ejecutado** (ver abajo) |
| 1. Validación / vista previa / guías Vercel-Netlify-Pages | Hecho y probado (vista previa con Service Worker) |
| 2. Tauri 2 (Win/macOS/Android/iOS) | **Proyecto y CI preparados. Nada compilado.** |
| 3. Rediseño visual | Capa CSS aditiva (`src/ge34-ui.css`): tokens, jerarquía, tarjetas, responsive, tamaños táctiles. **No es un rediseño completo y no se ha revisado visualmente** (el editor no puede arrancar sin `three`) |
| 4. Animaciones | Transiciones `transform/opacity`, curvas compartidas, `prefers-reduced-motion`. **No se tocó la animación de objetos/personajes del motor** |
| 5. Miniaturas | Hecho y probado: 16:9 *cover* sin deformar, IndexedDB, imagen personalizada, regenerar, portada por defecto, conservación en guardar/importar/exportar. Fallback WebGL por *render target* **escrito, no ejecutado** (sin three) |
| 6. Adjuntos Gorbus AI | Hecho y probado (ver abajo) |
| 7. Rendimiento | Parcial y **sin medir**: miniaturas en `requestIdleCallback`, IndexedDB en vez de base64 en localStorage, historial de IA compactado, observer con `rAF`. Sin carga progresiva del editor |
| 8. Pruebas | Ver tabla |
| 9. Documentación | Esta página, `EXPORT_GUIDE.md`, `NATIVE_BUILDS.md` |

## Adjuntos de Gorbus AI
Varios archivos, carpetas (`webkitdirectory` y arrastrar carpetas), ZIP (pre-escaneo del directorio central + extracción acotada + rutas `..` rechazadas), `.gorbus` interpretado (resumen de objetos/física/scripts; el base64 de modelos nunca se envía), proyecto actual, lista con formato/tamaño, casillas por archivo, quitar uno o todos y diálogo de confirmación **antes de cada envío**. Límites configurables (por defecto 60 archivos, 512 KB/archivo, 2 MB de texto, 25 MB por ZIP, aviso a 60 000 tokens y bloqueo a 250 000). Cada archivo llega delimitado con `<<<GORBUS_FILE …>>>` / `<<<END_GORBUS_FILE …>>>` (los marcadores dentro del contenido se neutralizan) y el mensaje incluye `attachmentsNotReceived`; el prompt de sistema prohíbe afirmar haber leído lo no recibido. El historial conserva solo metadatos de envíos anteriores.
**Imágenes y PDF:** el modelo fijo (`nvidia/nemotron-3-ultra-550b-a55b:free`) es de solo texto, por lo que se listan como «NO se enviará». Hay ruta multimodal para imágenes con modelos de visión, pero **no se probó contra ningún proveedor**. PDF no está implementado.
**No probado contra el proveedor real:** la prueba verifica el payload exacto construido por el parche y un `puter.ai.chat` simulado, no una llamada de red a Puter.

## Pruebas ejecutadas en esta entrega
| Comando | Resultado |
|---|---|
| `npm run check` | **Falla en esta máquina**: 65/69 pasos OK; fallan `verify-ge-1.0.3/1.0.4/3.2-launcher` por **falta de `luau-web`/`three`** (no instalables sin red; la 3.3.0 original falla igual). Los dos verificadores de versión atados a 3.3.0 se actualizaron (3.2-launcher ya pasa 15/15; 3.3-html-runtime 11/11) |
| `npm run test:html` | **19/19** |
| `npm run build` | **No ejecutable**: `vite: not found` (sin red) |
| `verify-ge-3.4-export` (Node) | todas OK: 5 juegos HTML byte a byte, 2D y 3D nativo con player de prueba, modelos, fallos |
| `verify-ge-3.4-attachments` (Node) | todas OK: ZIP Slip, bomba ZIP y cabecera mentirosa, límites, `.gorbus`, delimitadores |
| `verify-ge-3.4-integration` | todas OK: conserva 34 menús, 155 funciones, 168 ids, 45 APIs Luau de 3.3.0 |
| `test:ge34` (Chromium) | **26/26**: juegos exportados corriendo, adjuntos UI, miniaturas, asistente, fallos |
| `test:player` | **NO EJECUTADO** (sin player compilado). Física y scripts del juego nativo exportado: **sin verificar** |
| Compilación Tauri / GitHub Actions | **No ejecutadas** |

## Qué hacer en tu equipo
```bash
npm install
npm run check && npm run test:html && npm run test:ge34
npm run build            # editor + Gorbus Player
npm run test:player      # física y scripts del juego nativo exportado
npm run native:scaffold && cd native && npm run native:doctor
```

## Versión
3.3.0 → **3.4.0** (`package.json`, `index.html`, `main.js`).
