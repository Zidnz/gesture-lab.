# web/ — Progreso

Rama `agent/web`. Este archivo se actualiza en cada hito.

## Hecho

- **M1 — Esqueleto y motor de gestos**
  - Vite 8 + TypeScript 6 (strict) sin framework. `base: './'` para GitHub Pages.
  - Cámara con manejo de errores (sin cámara, permiso denegado, ocupada, contexto inseguro) y selector de cámara.
  - MediaPipe HandLandmarker 1.3.0 (versión fijada), wasm servido desde el mismo origen, modelo `.task` descargado en tiempo de ejecución desde storage.googleapis.com, delegado GPU con respaldo a CPU, bucle con `requestVideoFrameCallback` a ~30 fps.
  - `normalize.ts` pasa los 13 casos de `contracts/fixtures/normalize_cases.json` (tolerancia 1e-6).
  - `RuleClassifier` (todas las etiquetas del contrato) y `ModelClassifier` (MLP en TS puro, probado contra una implementación de referencia con un modelo generado en la prueba).
  - Suavizado: One Euro para puntos y votación por ventana + histéresis para etiquetas. Detector de secuencias (señal de ayuda del contrato).
  - Modo simulación `?replay=<escenario>`: modelo cinemático de mano de 21 puntos que produce cada gesto y trayectorias; alimenta exactamente el mismo motor que la cámara y no descarga el modelo.
  - Laboratorio inicial (`#/lab`): landmarks, etiqueta, probabilidades, fps.
  - Capturas: `/home/claude/screens/web/m1-lab.png`, `m1-lab-ayuda.png`, `m1-inicio.png`.

- **M2 — Dibujar en el aire** (`#/dibujar`)
  - Índice extendido dibuja; trazo suavizado (One Euro + curvas por puntos medios) con halo de neón y núcleo claro.
  - Paleta flotante: pellizco sobre un color o grosor lo elige (también arrastrando); pellizco breve fuera de la paleta pasa al siguiente color.
  - Mano abierta sostenida 1 s borra con animación (desenfoque + chispas); pulgar arriba sostenido 1.2 s guarda PNG (video en espejo + trazos). También hay botones y dibujo con mouse/dedo como respaldo.
  - Anillo de progreso para gestos sostenidos. Se recortan los últimos cuadros de cada trazo para no dejar "colas" al cambiar de gesto.
  - Captura: `/home/claude/screens/web/m2-dibujar.png`.

## En curso

- M3 — Hub, mensaje secreto y contenido personal.

## Siguientes

- M3 Hub + mensaje secreto + contenido personal. M4 Portal. M5 Corazón 3D. M6 Lab completo. M7 Pages, pruebas de humo, README, pulido.

## Decisiones técnicas

- **TypeScript 6.0 y no 7.0**: typescript-eslint 8 soporta `<6.1`; TS 7 (port nativo) aún no es compatible con el linter.
- **Reglas invariantes a espejo**: todos los rasgos del RuleClassifier (curvatura por dedo, distancias, proyección del pulgar sobre el eje de nudillos, dirección vertical del pulgar) son invariantes a reflejo horizontal. Así no importa si una cámara reporta la lateralidad invertida.
- **Corrección de aspecto solo en las reglas**: MediaPipe mide x en anchos de imagen e y en altos; en 16:9 los ángulos se deforman. El RuleClassifier escala x y z por el aspecto antes de normalizar. El ModelClassifier usa el contrato tal cual (sin corrección), para coincidir con lo que entrena `ml/`. Nota para el contrato: si `ml/` captura con otra relación de aspecto que la cámara del navegador, el modelo verá manos deformadas; convendría documentar o corregir el aspecto en la normalización.
- **El navegador manda a MediaPipe el cuadro sin espejar** (el espejo es solo CSS). La lateralidad se toma tal como la reporta tasks-vision.
- **Fuentes autoalojadas** (@fontsource) en lugar de Google Fonts: ninguna petición a terceros salvo el modelo de manos.
- **Simulación primero**: el generador procedural permite probar todas las experiencias y tomar capturas sin cámara; las pruebas del RuleClassifier usan 40 variaciones por gesto (ambas manos, giro, tamaño, posición y ruido).
