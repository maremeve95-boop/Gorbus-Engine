# Gorbus Engine 2.0.0 patched — notas de versión

## Gorbus AI
- Se fija un único modelo: NVIDIA Nemotron 3 Ultra 550B A55B.
- ID Puter: `nvidia/nemotron-3-ultra-550b-a55b:free`.
- Se elimina el selector y el descubrimiento dinámico de modelos.
- Se conserva el registro de uso mensual de Puter y se añade medición de peticiones/tokens de sesión cuando el proveedor informa de ellos; si faltan datos, la interfaz lo identifica como estimación.
- El flujo de generación muestra pasos, prepara propuestas de objetos/prefabs y exige pulsar «Aplicar al proyecto».

## Rig y animación
- Inspector de rig con conteo de huesos y mallas skinned.
- Visualización de esqueleto, selección de huesos, ajustes de rotación por eje y guardado/restauración de pose.
- Auto-Rig vertical básico de tres huesos para una malla estática simple.
- Reproducción de clips de animación importados desde GLB/glTF.
- El Auto-Rig básico no hace retargeting, rig facial, IK ni pintura avanzada de pesos.

## Modelado
- Generadores low-poly de árbol, escaleras, arco, rampa, torre, plataformas, robot y barril.
- Herramientas para centrar pivote, aplicar escala, duplicar en espejo X y restablecer transformaciones.

## Mecánicas y herramientas equipables
- Se añaden mochila propulsora y botas de impulso para jugadores con Rigidbody dinámico; se equipan desde el inspector y se activan desde Luau mediante `Gorbus.useTool`.
- Se conservan los prefabs existentes de GE 1.0.4.
- Nuevo Bounce Pad: aplica un impulso vertical a un cuerpo dinámico que lo toca.
- Nuevo Rotating Hazard: cuerpo cinemático que gira en 3D alrededor de Y o en 2D alrededor de Z, con collider activo.
- Gorbus AI puede solicitar la creación de ambos prefabs mediante acciones de escena.

## Testing
- La suite de escena inspecciona nombres, transforms finitos, geometrías, referencias de script y tamaño de modelos.
- Compila `main.luau` y los scripts individuales con `luau-web` sin ejecutar su código en la fase estática.
- Play Test inicia el runtime y valida mundo físico, cuerpos dinámicos, cámara y scripts individuales cargados.
- El Play Test es un smoke test, no un agente autónomo que juegue ni una certificación del diseño del nivel.

## Límites conocidos
- El Auto-Rig es básico y está pensado para modelos estáticos sencillos de una sola malla. Para personajes complejos, importa GLB con rig, pesos y animaciones preparados en Blender, Meshy u otra herramienta compatible.
- La física 2D reutiliza Rapier 3D restringido al plano XY; no es un solver 2D independiente.
- La variante Puter `:free` está sujeta a cuota, disponibilidad y límites del proveedor; no hay garantía de acceso ilimitado o permanente.
- Importación de modelos: máximo 30 MB. Para glTF portable, los buffers e imágenes deben estar incrustados; GLB es la opción recomendada.
- La prueba de runtime comprueba el arranque y el estado del motor, pero la jugabilidad sigue necesitando pruebas manuales.

## Comandos

```bash
npm install
npm run dev
npm run check:static
npm run check
npm run build
```

El build y las pruebas interactivas requieren un entorno con las dependencias instaladas.
