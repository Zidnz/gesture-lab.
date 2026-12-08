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

- **M3 — Inicio, mensaje secreto y contenido personal**
  - Inicio (`#/`): saludo con su nombre, contador en vivo desde la fecha de inicio ("Hoy cumplimos 13 meses" el día 8), cuatro tarjetas, guía de gestos con iconos SVG generados del mismo modelo de mano del simulador, bienvenida que explica el permiso de cámara y el procesamiento local.
  - Mensaje secreto (`#/secreto`): secuencia configurable (por defecto paz, pulgar arriba, mano abierta), anillo de sostén por paso, aviso y sacudida al equivocarse, tiempo límite entre pasos, sobre que se abre y carta con máquina de escribir (respeta `prefers-reduced-motion`).
  - Contenido personal: `personal/config.json` → IndexedDB ("Cargar recuerdos", `#/recuerdos`, con fotos reducidas a 1800 px, importar/exportar JSON, borrar) → demostración neutra. Ejemplo documentado en `web/personal.example/`.
  - Capturas: `m3-inicio.png`, `m3-secreto-progreso.png`, `m3-secreto-carta.png`, `m3-recuerdos.png`.

- **M4 — Portal** (`#/portal`)
  - Con dos manos, las puntas de pulgares e índices se ordenan en sentido horario y forman el marco; se valida que sea convexo y de tamaño mínimo.
  - Un solo pase de WebGL: el fragment shader aplica la homografía inversa (px → uv del marco), así la foto sigue la perspectiva de las manos. Filtros sobre el propio video: mapa térmico (aproximación a "inferno"), pixelado y duotono rosa/dorado.
  - Paz cambia de contenido con fundido cruzado; botones como respaldo. Apertura con "rebote" desde el centro y cierre suave; oscurece un poco lo de afuera para enfocar.
  - Pruebas unitarias de la homografía.
  - Capturas: `m4-portal.png` (foto), `m4-portal-filtro.png` (térmico).

- **M5 — Corazón 3D** (`#/corazon`)
  - three.js cargado bajo demanda (chunk aparte de ~585 kB; el resto de la app pesa ~90 kB). Geometría propia: contorno de Bézier extruido con bisel; material físico con barniz y brillo, entorno RoomEnvironment, luces rosa/dorado/lila, latido sutil.
  - Pellizco + arrastre gira con inercia; dos manos en pellizco escalan (0.45x a 2.4x); mano abierta sostenida 350 ms lo hace estallar en 2600 partículas muestreadas en su superficie que vuelven a su lugar. Fotos orbitan como tarjetas. Botón "Hacer estallar" como respaldo.
  - Libera geometrías, materiales, texturas y el contexto WebGL al salir.
  - Capturas: `m5-corazon.png`, `m5-corazon-estallido.png`.

- **M6 — Laboratorio** (`#/lab`, tema lab)
  - Landmarks en vivo por mano, etiqueta estable y cruda, barras de probabilidad por clase, fps, latencia de inferencia, número de manos y delegado (GPU/CPU).
  - Cambio Reglas / Modelo propio: `model.json` por selector de archivo o automático desde `models/model.json` si existe (validación con mensajes claros). Selector de cámara.
  - Detector de la señal de ayuda (secuencia del contrato) con alerta visual en el escenario; nada se envía a la red. Texto de límites éticos.
  - Comprobación del camino real con la cámara falsa de Chrome (`scripts/camera_check.py`): carga el wasm del mismo origen, descarga el `.task`, delegado GPU, bucle sin errores de consola. Captura `m5-camara-falsa-lab.png`. Sin manos reales: no verifica precisión.
  - Capturas: `m6-lab.png`, `m6-lab-ayuda.png`.

- **M7 — Publicación, pruebas y pulido**
  - Workflow `.github/workflows/pages.yml`: lint + pruebas + build de `web/` y despliegue a Pages en push a `main` (o manual). Omar debe elegir "GitHub Actions" como fuente en Settings > Pages.
  - `scripts/smoke.py --mobile`: abre cada ruta en simulación (escritorio 1440x900 y celular 390x844), falla si hay errores de consola o si la simulación pide el modelo de MediaPipe, y guarda capturas. Resultado: 22/22 sin errores.
  - README en español con instrucciones, recuerdos, publicación, arquitectura, decisiones y limitaciones. Capturas para el README en `web/docs/`.
  - Pulido: barra superior compacta en celular, icono de pellizco en vista de tres cuartos, alineación de la guía de gestos.
  - Capturas: `m7-*.png` (todas las rutas, escritorio y celular), `m7-movil-collage.png`, `m7-guia.png`.

- **Ampliación A (rama `agent/web-a`, 8 de diciembre)**
  - Rutas nuevas `manos`, `album`, `lluvia` y `musica` en router, app, main e inicio. `lluvia` y `musica` cargan de forma perezosa `experiences/rain/rainExperience` (`RainExperience`) y `experiences/music/musicExperience` (`MusicExperience`); por ahora son marcadores "En construcción" que Web B reemplaza. Títulos y leyendas en `experiences/metas.ts`.
  - **Gestos de movimiento** (`core/motion.ts`, integrado en el motor y publicado en el bus como `heart`, `swipe` y `clap`; el estado vivo está en `engine.motion`):
    - Corazón con las manos: puntas de índices juntas arriba y de pulgares abajo, eje casi vertical, una palma a cada lado y nudillos hacia afuera. Distancias en el espacio isótropo del contrato (x por aspecto) divididas entre el tamaño de la mano. Se activa tras 350 ms sostenido, umbral de contacto 1.4x más holgado mientras está activo y tolera 300 ms de pérdida.
    - Deslizar: velocidad del centro de la palma en una ventana de 180 ms (tamaños de mano por segundo), recorrido mínimo, eje dominante, histéresis (se rearma bajo 2 manos/s) y enfriamiento de 650 ms. Se suprime durante el corazón y cuando las dos manos se acercan o alejan entre sí.
    - Aplauso: la distancia entre palmas cae de más de 2.1 a menos de 1.15 tamaños de mano en 450 ms; enfriamiento 800 ms.
    - Pruebas: `tests/motion.test.ts` (tamaños, posiciones, aspectos 16:9/4:3/vertical, casos negativos, histéresis, enfriamiento) y `tests/motionReplay.test.ts` (escenarios completos por el motor real). Escenarios nuevos: `hands`, `album`, `swipes` (poses de dos manos en `core/replay/twoHands.ts`).
  - **Corazón con las manos** (`#/manos`): contorno luminoso suavizado que crece con el avance, fuegos artificiales de corazones en canvas 2D (sprites precalculados, tope de 1600 partículas), frase grande animada por palabra (`personal.phrases` o las de ejemplo, sin repetir), contador. Aplauso = otra ráfaga. Respaldo: botones y tocar la pantalla.
  - **Álbum** (`#/album`): carrusel 3D con CSS (perspectiva, giro de página al cambiar), carga perezosa de fotos vecinas. Deslizar izquierda/derecha cambia, pellizco con dos manos hace zoom continuo y con una mano sostenida alterna el acercamiento, paz muestra u oculta el pie, mano abierta quieta 1.5 s inicia o detiene la presentación (4.2 s por foto). Pie: `captions[i]`, si no la fecha del nombre ("19 de junio de 2026"), si no una frase. Botones, flechas del teclado y arrastre táctil.
  - **Extras**: Dibujar tiene pincel de corazones y estrellas y deslizar la mano abierta hacia arriba borra; Portal cambia de foto también al deslizar; Corazón 3D gira rápido al deslizar y estalla con el aplauso; Mensaje secreto muestra una frase al completar cada paso.
  - **Cargar recuerdos**: campos de frases (una por línea), pies de foto (una línea por foto; los vacíos intermedios se conservan para no desfasar) y links de YouTube.
  - Inicio: ocho tarjetas y guía con los gestos nuevos (iconos SVG compuestos con el modelo de mano, sin emojis). La leyenda de cada experiencia acepta `special` para estos gestos.
  - Capturas: `/home/claude/screens/web2/a-*.png`.
  - Decisión: deslizar a la izquierda trae la siguiente foto (como pasar página), en álbum y portal.
  - Pendiente: probar umbrales de corazón, deslizar y aplauso con cámara real (solo se validaron con manos sintéticas).

## Siguientes (fuera del alcance de hoy)

- Probar con cámara real y ajustar umbrales del RuleClassifier con datos reales (o usar el modelo de `ml/` cuando exista `model.json`).
- Prueba automatizada del ModelClassifier contra `contracts/fixtures/model_cases.json` cuando `ml/` lo publique.
- Modo de cámara trasera en celular con interfaz para cambiarla (hoy solo desde el laboratorio).

## Decisiones técnicas

- **TypeScript 6.0 y no 7.0**: typescript-eslint 8 soporta `<6.1`; TS 7 (port nativo) aún no es compatible con el linter.
- **Reglas invariantes a espejo**: todos los rasgos del RuleClassifier (curvatura por dedo, distancias, proyección del pulgar sobre el eje de nudillos, dirección vertical del pulgar) son invariantes a reflejo horizontal. Así no importa si una cámara reporta la lateralidad invertida.
- **Relación de aspecto (contrato v2)**: MediaPipe mide x en anchos e y en altos. Lo señalé en M1 y el coordinador lo resolvió en `main` (221bce3): `normalize(landmarks, handedness, aspect)` multiplica x y z por `aspect` antes de trasladar. Integrado tras M3: `normalize.ts` pasa los 13 casos (aspect 1, 16/9, 4/3); ambos clasificadores usan la normalización del contrato (las reglas ya no tienen su corrección propia). El pipeline pasa `videoWidth/videoHeight` de la cámara y 1280/720 en simulación.
- **El navegador manda a MediaPipe el cuadro sin espejar** (el espejo es solo CSS). La lateralidad se toma tal como la reporta tasks-vision.
- **Fuentes autoalojadas** (@fontsource) en lugar de Google Fonts: ninguna petición a terceros salvo el modelo de manos.
- **Simulación primero**: el generador procedural permite probar todas las experiencias y tomar capturas sin cámara; las pruebas del RuleClassifier usan 40 variaciones por gesto (ambas manos, giro, tamaño, posición y ruido).
