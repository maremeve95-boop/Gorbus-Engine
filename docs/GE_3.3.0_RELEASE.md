# Gorbus Engine 3.3.0

- Nuevo **Gorbus HTML Runtime**: importar y ejecutar juegos HTML completos con su código original (ver `docs/HTML_RUNTIME.md`).
- Importación desde archivo, carpeta, `.zip` o arrastrar y soltar; biblioteca persistente; exportación a `.zip`; capturas.
- Play/Pause/Stop del motor controlan el juego; consola, FPS, volumen, pantalla completa, controles táctiles.
- API `Gorbus.emit/on/save/load/screenshot` en el juego y `Gorbus.htmlSend/htmlPollEventsJSON/htmlIsRunning` en Luau.
- Todo lo anterior se conserva (Luau, Rapier, plantillas, importación GLB, «Portar HTML» a Luau, lanzador 3.2).
- Nuevas pruebas: `verify-ge-3.3-html-runtime.mjs` (11) y `test-html-runtime.mjs` (19, Chromium real).
