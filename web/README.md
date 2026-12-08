# gesture-lab / web

Reconocimiento de gestos de mano en el navegador, con la cámara y sin servidores. Es el frente web de [gesture-lab](../README.md) y, al mismo tiempo, un regalo: cuatro experiencias que se usan con las manos y un laboratorio técnico para el portafolio.

Demo en vivo: https://zidnz.github.io/gesture-lab./ (agrega `?replay=auto` para verla con manos simuladas, sin cámara).

| | |
|---|---|
| ![Dibujar en el aire](docs/dibujar.jpg) | ![Portal de recuerdos](docs/portal.jpg) |
| ![Corazón 3D](docs/corazon.jpg) | ![Mensaje secreto](docs/secreto.jpg) |

Las capturas se tomaron en **modo simulación** (manos sintéticas), no con una cámara real.

## Qué hace

- **Dibujar en el aire** (`#/dibujar`): el índice extendido dibuja trazos de neón sobre el video. Pellizco sobre la paleta para elegir color o grosor; mano abierta sostenida para borrar; pulgar arriba sostenido (o el botón) para guardar un PNG.
- **Portal de recuerdos** (`#/portal`): con las dos manos en "L", las puntas de pulgares e índices forman un marco. Dentro aparece una foto con perspectiva que sigue a las manos, o un filtro sobre el video (mapa térmico, pixelado, duotono rosa). La señal de paz cambia el contenido.
- **Un corazón en tus manos** (`#/corazon`): corazón 3D con geometría propia. Pellizco y arrastre lo giran, dos manos en pellizco lo escalan, mano abierta lo hace estallar en partículas que se vuelven a juntar. Las fotos orbitan como tarjetas.
- **Mensaje secreto** (`#/secreto`): una secuencia de gestos (por defecto paz, pulgar arriba, mano abierta) abre una carta que se escribe letra por letra.
- **Inicio** (`#/`): saludo, contador de tiempo juntos, guía de gestos y una bienvenida que explica el permiso de cámara.
- **Laboratorio** (`#/lab`): landmarks en vivo, probabilidades por clase, fps y latencia, cambio entre clasificador por reglas y modelo propio (`model.json` de `ml/`), y detector local de la señal de ayuda.

![Laboratorio](docs/lab.jpg)

Todo el video se procesa en el dispositivo. Lo único que se descarga de fuera es el modelo de manos de MediaPipe (`hand_landmarker.task`, desde storage.googleapis.com) la primera vez que se abre la cámara.

## Cómo correrlo

Requiere Node 20.19+ o 22.

```bash
cd web
npm install
npm run dev          # http://localhost:5173
```

Otros comandos:

```bash
npm test             # pruebas unitarias (Vitest)
npm run lint         # ESLint
npm run build        # verifica tipos y genera dist/
npm run preview      # sirve dist/
python3 scripts/smoke.py --mobile        # prueba de humo con Playwright y capturas (después de build)
python3 scripts/camera_check.py          # camino real de cámara con la cámara falsa de Chrome
```

La cámara solo funciona en `https://` o en `localhost`. Para probar desde el celular en la misma red, usa el sitio publicado en GitHub Pages (https) en lugar de la IP local.

### Modo simulación (sin cámara)

Agrega `?replay` a la dirección. Un generador de manos sintéticas alimenta exactamente el mismo motor que la cámara y no descarga el modelo:

- `http://localhost:5173/?replay=auto#/dibujar` usa el escenario de cada experiencia.
- Escenarios: `gestures`, `draw`, `portal`, `heart`, `secret`, `help` (p. ej. `?replay=gestures#/lab`).

En el inicio hay un enlace "Modo simulación".

## Cargar los recuerdos (nombres, fecha, carta, fotos)

El contenido personal **nunca** va al repositorio. Hay dos formas:

**A. En el navegador de ella (sirve con el sitio publicado).** Abre `#/recuerdos` ("Cargar recuerdos" en el pie del inicio), llena nombre, fecha de inicio, carta, secuencia secreta y fotos, y pulsa Guardar. Se guarda en IndexedDB de ese navegador; nada sale del dispositivo. Hay que hacerlo en el mismo navegador y equipo donde ella lo va a usar. También se puede exportar/importar el JSON (sin fotos).

**B. Archivo local (para correrlo desde tu computadora).**

```bash
mkdir -p web/public/personal/fotos
cp web/personal.example/config.example.json web/public/personal/config.json
cp ~/ruta/a/tus/fotos/*.jpg web/public/personal/fotos/
# edita web/public/personal/config.json
npm run dev
```

`web/public/personal/` está en `.gitignore`. Los campos están explicados en [personal.example/README.md](personal.example/README.md): `herName`, `fromName`, `startDate` (AAAA-MM-DD; por defecto 2025-11-08), `letter.title/body/signature`, `photos` (rutas relativas a `personal/`), `secretSequence` (2 a 5 de `open_palm`, `fist`, `point`, `pinch`, `peace`, `thumbs_up`) y `secretHint`.

Orden de carga: `personal/config.json` → lo guardado en el navegador → contenido de demostración neutro.

**Importante:** no pongas `config.json` ni fotos dentro de `web/public/personal/` antes de un build que vayas a publicar si no quieres que queden en Internet: el workflow de Pages construye desde el repositorio (donde esa carpeta no existe), así que el sitio publicado siempre sale con contenido de demostración y los recuerdos se cargan con la opción A.

## Publicar en GitHub Pages

1. En GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions** (una sola vez).
2. El workflow `.github/workflows/pages.yml` corre en cada push a `main` que toque `web/`, `contracts/` o `design/` (o a mano desde la pestaña Actions con "Run workflow"): instala, corre lint y pruebas, construye y publica `web/dist`.
3. El sitio queda en `https://zidnz.github.io/gesture-lab./`. Vite usa `base: './'` y el router usa `#/ruta`, así que funciona en esa subcarpeta sin configuración extra.

El entorno `github-pages` solo permite desplegar desde la rama por defecto: hay que fusionar `agent/web` en `main` para publicar.

## Arquitectura

```
src/
  core/            motor de gestos, sin interfaz
    camera.ts        permisos, selección de cámara, errores legibles
    landmarker.ts    MediaPipe HandLandmarker (GPU con respaldo a CPU), bucle requestVideoFrameCallback ~30 fps
    normalize.ts     contrato v2 (aspect), pasa contracts/fixtures/normalize_cases.json
    classifier/      interfaz Classifier + RuleClassifier (reglas) + ModelClassifier (MLP en TS puro)
    smoothing/       One Euro para puntos; votación por ventana + histéresis para etiquetas
    sequence.ts      detector de secuencias (señal de ayuda, llave secreta)
    engine.ts        une todo y publica eventos tipados (frame, gesture, sequence)
    replay/          modelo cinemático de mano de 21 puntos, poses por gesto, escenarios
  experiences/     una carpeta por experiencia, cada una con mount/unmount y su leyenda
  hub/             inicio
  lab/             laboratorio (tema lab)
  personal/        carga de recuerdos: archivo, IndexedDB o demostración
  ui/              router por hash, escenario con recorte "cover", iconos, toasts, modal
```

Flujo: cámara o simulador → `HandFrame` (landmarks crudos + aspecto) → `GestureEngine` (asignación estable de manos, clasificación, suavizado, secuencias) → eventos → experiencias.

## Decisiones

- **Sin framework de UI.** Módulos pequeños con `mount/unmount` y un `Disposer` que libera listeners, texturas y contextos WebGL al salir.
- **Simulación como ciudadano de primera clase.** El generador procedural produce cada gesto del contrato y trayectorias (un corazón dibujado, dos manos formando el portal). Con él se prueban las reglas (40 variaciones por gesto, ambas manos, giro, tamaño y ruido) y se toman las capturas sin cámara.
- **Reglas invariantes a espejo.** Curvatura por dedo, distancias normalizadas y la posición del pulgar sobre el eje de nudillos no cambian al reflejar la imagen, así que una lateralidad mal reportada no afecta.
- **Relación de aspecto en la normalización** (contrato v2): MediaPipe mide x en anchos e y en altos; sin corregirlo, una mano en 16:9 y en 4:3 da vectores distintos.
- **Portal en un solo pase de WebGL** con la homografía inversa en el shader: la foto sigue la perspectiva exacta del cuadrilátero de las manos.
- **three.js solo se descarga al abrir el corazón** (chunk aparte); el resto de la app pesa unos 90 kB (33 kB con gzip), más el wasm de MediaPipe (15 MB, 4.3 MB con gzip) que solo se descarga al abrir la cámara.
- **Recursos del mismo origen**: el wasm de MediaPipe se copia al build y las fuentes están autoalojadas.

## Limitaciones honestas

- **No se probó con una cámara real y manos reales** durante el desarrollo: se verificó el camino de la cámara con la cámara falsa de Chrome (carga, modelo, delegado, bucle sin errores) y cada experiencia en simulación. Los umbrales de las reglas están ajustados con manos sintéticas y pueden necesitar ajuste fino.
- **Luz y encuadre**: con poca luz, contraluz o la mano cortada por el borde, MediaPipe pierde puntos y los gestos parpadean. Funciona mejor con luz de frente y a medio metro.
- **Una cámara a la vez** y hasta dos manos.
- **Reglas vs. modelo propio**: las reglas confunden gestos cercanos (puño con pulgar por fuera vs. puño sobre el pulgar; pellizco vs. mano relajada). Un modelo entrenado con datos propios (`ml/`) debería ser más preciso; el laboratorio permite compararlos.
- **Rendimiento**: con delegado GPU la inferencia suele tomar pocos milisegundos; en equipos sin GPU usable cae a CPU y baja el fps. El corazón 3D es lo más pesado en celulares modestos.
- **Señal de ayuda**: es una demostración académica. Solo muestra una alerta en pantalla; no avisa a nadie ni sustituye a servicios de emergencia.
- **Recuerdos en el navegador**: si se borran los datos del sitio, se borran también los recuerdos guardados ahí.
