# Gorbus Engine 2.1.0 — Release Preview

Gorbus Engine 2.1.0 moderniza el lanzador, el flujo de scripts, Gorbus AI y varias herramientas de creación. Esta rama es una **release preview**: las comprobaciones estructurales pasan, pero el build y la prueba interactiva todavía necesitan un entorno con todas las dependencias instaladas.

## Novedades funcionales

### 1. Ventanas de código y proyectos multiarchivo

- Pestañas reales para `main.luau`, `Scripts/*.luau` y `Web/*.html`, `Web/*.css`, `Web/*.js`, `Web/*.json`.
- Números de línea, resaltado de sintaxis inicial, pestaña activa y descarga del archivo seleccionado.
- Los cambios se guardan en `projectFiles` y viajan dentro del archivo `.gorbus`.
- `Play` ejecuta siempre `main.luau`; abrir un documento Web no lo sustituye accidentalmente.

### 2. Portación asistida desde HTML5

- Botón **Portar HTML** dentro de Gorbus AI.
- Admite hasta cinco archivos HTML, CSS, JS o JSON; máximo 128 KB por archivo y 384 KB entre todos.
- Gorbus AI recibe los archivos adjuntos y el contexto del proyecto actual.
- La respuesta puede crear archivos `Web/` y Luau; las rutas se validan y la vista previa se ejecuta en un `iframe` con sandbox y CSP restrictiva.
- La conversión de JavaScript a Luau es una tarea de migración asistida, no un conversor perfecto. La lógica debe revisarse, compilarse y probarse. No se permiten APIs ficticias ni se promete compatibilidad automática con cualquier juego HTML.

### 3. Plantilla de primera persona

- Plantilla FPS con malla `CapsuleGeometry`, `Capsule Collider` y `Rigidbody` dinámico.
- API `Gorbus.firstPersonStart`, `firstPersonUpdate` y `firstPersonStop` para cámara, ratón, WASD, sprint y salto.
- El controlador valida que el jugador tenga cápsula y cuerpo dinámico; oculta solo la malla visual durante Play.
- El jugador debe mantener collider y Rigidbody configurados y el escenario necesita superficies físicas.

### 4. Lanzador y biblioteca de proyectos

- Navegación Inicio, Mis juegos, Plantillas, Recientes y Archivo.
- Captura del viewport como miniatura automática.
- Portada personalizada PNG/JPG, límite 4 MB, reducida a 480×270.
- Buscar proyectos, archivar/restaurar y abrir una tarjeta para continuar.
- Introducción de Gorbus con opción «No volver a mostrar», guía rápida y documentación.

### 5. Herramientas de creación

- Assets procedurales: árbol, roca, caja, farola y escaleras.
- **Crowd Bake** con `InstancedMesh`, por defecto 500 instancias y límite 1000. Son proxies ligeros con movimiento procedural, no 500 esqueletos individuales ni un sistema de crowd AI.
- ECS-lite con registro de entidades y componentes, máximo 10.000 entidades. Todavía no es un ECS completo con scheduler, sistemas de render y físicas.
- Keyframes básicos para posición y rotación. No sustituyen a auto-rig, retargeting ni a un animador inteligente.
- Constructor inicial de UI Web: añade botones, paneles, títulos, espacios de imagen y barras de progreso en `Web/`, con estilos responsive. No es todavía un editor nativo drag-and-drop para HUD 3D.
- Herramientas de mundo GE 2.1: selección múltiple y colocación Rapier temporal con límites y soportes fijos.

## Cómo probar

1. Instala Node.js 20.19 o superior.
2. Ejecuta `npm install`.
3. Ejecuta `npm run check:static` para verificaciones estructurales y de sintaxis.
4. Ejecuta `npm run check` con las dependencias completas.
5. Ejecuta `npm run build` y después `npm run dev` para probarlo en navegador.
6. Crea un proyecto FPS, ejecuta tests y Play; luego prueba Gorbus AI con un proyecto HTML pequeño.

## Estado y límites de validación

- `npm run check:static`: verifica módulos, transformaciones del código, estructuras de escena y rutas de integración. No ejecuta la interfaz real.
- `npm run build`: requiere Vite instalado.
- `npm run check`: también requiere `luau-web` instalado.
- Una prueba de navegador debe comprobar selección, editor multiarchivo, Play FPS, guardado/reapertura, port HTML, preview sandbox y carga/guardado de portadas.
- Crowd Bake usa instancias de cápsulas; no es una simulación de 500 NPCs con rigs completos.
- HTML/CSS/JS se conserva en `Web/` para preview/interfaz complementaria. La jugabilidad principal se debe reimplementar en Luau y validar manualmente.
