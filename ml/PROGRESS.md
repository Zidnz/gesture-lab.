# Progreso de ml/ y desktop/

## Hecho
- **M1** Paquete `gesturelab`: normalización idéntica al contrato (probada contra `contracts/fixtures/normalize_cases.json` con tolerancia 1e-6 y contra la implementación de referencia con 200 entradas aleatorias), carga/guardado del dataset, generador de manos sintéticas para las 9 etiquetas de `contracts/gestures.json` y 29 pruebas.

- **M2** Captura: `scripts/capture.py` (OpenCV + MediaPipe HandLandmarker, modelo en caché local ignorada), lógica de estados separada y probada (`gesturelab/capture.py`), protocolo en `docs/PROTOCOLO.md`. Verificado: el detector corre sobre imágenes públicas de prueba de MediaPipe y la ventana se dibuja en una pantalla virtual (Xvfb) con un video. **No verificado con cámara real** (el entorno no tiene cámara).

- **M3** Notebooks 01 (EDA) y 02 (modelado) ejecutados con datos sintéticos; `scripts/train.py` y `scripts/export.py`; `export/model.json` (valida contra el esquema) y `export/model_cases.json` (19 casos con aspect 4:3 y 16:9).
- **Contrato v2 integrado** (merge de main 221bce3): `normalize`/`normalize_batch` reciben `aspect` = ancho/alto; el dataset tiene `frame_w`/`frame_h`; el generador simula 640x480 y 1280x720 con ruido isotrópico en píxeles. Pruebas contra los nuevos fixtures en verde. Notebook 02 incluye el experimento antes/después de la corrección.

- **M4** Detector de la señal de ayuda (`gesturelab/sequence.py`) y notebook 03. Regla permisiva (paso 2 = fist_over_thumb o fist) con umbral 0.5, elegida en un conjunto de selección y evaluada en 3 conjuntos de prueba nuevos: detección media 0.969 (rango 0.963-0.977), 1.4 falsas alarmas/h; el límite inferior de Wilson por réplica queda bajo 0.95 en 2 de 3, así que la meta no está demostrada con confianza. Dispara en ~93 % de los casi-positivos "pulgar doblado -> puño con pulgar fuera". Sintéticos.

- **M5** Agente de escritorio `python -m desktop`: misma interfaz Classifier (reglas o model.json con NumPy), suavizado con histéresis, perfiles mouse (One Euro + zona activa, pinza = clic, peace = scroll) y presentación (velocidad de muñeca con histéresis, palma quieta = pausa), armado con puño 1 s, desarmado por mano perdida, tecla de pánico con bloqueo, señal de ayuda con alerta local, acciones detrás de una interfaz (simuladas en pruebas). 15 pruebas. Verificado con video y pantalla virtual; **no con cámara real**.

- **M6** `ml/README.md` (pieza de portafolio: problema, pipeline, captura, entrenamiento, exportación, resultados sintéticos, decisiones, limitaciones) y `desktop/README.md` (instalación y permisos en Windows, macOS y Linux). Verificación final: 67 pruebas de ml/ y 15 de desktop/ en verde, los 3 notebooks ejecutados sin errores, model.json válido contra el esquema.

## Siguiente (lo hace Omar)
- Capturar el dataset real con `docs/PROTOCOLO.md`, reentrenar (`train.py`, `export.py`) y reejecutar los notebooks con `GESTURELAB_SOURCE=raw`.
- Grabar secuencias reales de la señal de ayuda y de actividad normal para evaluar el detector fuera de la simulación.
- Probar `scripts/capture.py` y `python -m desktop` con cámara real (no verificado aquí).

## Correcciones tras la revisión independiente
- Notebook 03: selección y prueba con semillas distintas (antes se elegía y reportaba con las mismas secuencias y el criterio pasaba por muy poco).
- README de ml/: redacción "pipeline listo para datos propios; resultados con datos sintéticos"; falsas en none (12.2 %), precisión por pliegue (0.972-0.989), por cuadro antes del suavizado, y precisión esperada con 50 % y 80 % de none (~0.87 y ~0.62); ECE con ajuste cruzado (0.005); tamaño real del modelo (133 KB).
- Desktop: candado entre `panic()` (hilo de pynput) y `process()`; prueba que reproduce la carrera (falla sin el candado, pasa con él); aviso en consola si la tecla de pánico global no está disponible o la sesión es Wayland.
- Modelo de MediaPipe con versión fija (`float16/1`) y verificación SHA-256; scipy y pandas fijados en los requirements.
- `export.py` solo escribe en `ml/export/` (model.json y model_cases.json); no toca contracts/.

## Decisiones y su porqué
- **Desktop usa reglas por defecto**: mientras model.json esté entrenado con sintéticos, las reglas aciertan más en manos reales (4/4 vs. 3/4 en la prueba de humo).
- **La señal de ayuda funciona aun desarmado** y, mientras está en curso, el puño no alterna el armado (evita que el paso 2 arme el control).
- **Textos de OpenCV sin acentos** (`ascii_text`): las fuentes Hershey solo dibujan ASCII.
- **Se guardan landmarks crudos, no normalizados.** Si la normalización cambia, no hay que recapturar.
- **Normalización vectorizada** (`normalize_batch`) además de la versión de un ejemplo: miles de cuadros en milisegundos; ambas se prueban contra los fixtures.
- **Generador sintético con estructura de grupos realista**: personas (proporciones, sesgos de flexión y pulgar, mano dominante, ruido) y sesiones (distancia, luz, relación de aspecto) y ráfagas con cuadros casi idénticos. Sin esa estructura no se podría demostrar la fuga de información de un split aleatorio por cuadro.
- **La clase "none" es heterogénea a propósito** (transiciones entre gestos, mano relajada, poses intermedias): en uso real, "none" es todo lo que no es gesto.
- **Se simula la relación de aspecto de la cámara**: MediaPipe normaliza x entre el ancho e y entre el alto. Lo reporté y el contrato v2 ya lo corrige. Experimento controlado (mismas poses a 4:3 y 16:9): sin corregir, las reglas bajan de 0.911 a 0.875 de macro-F1 al cambiar de cámara; con la corrección, el vector es idéntico (diferencia 3e-15) y el desempeño también. El MLP sintético casi no lo resentía (las rotaciones del generador ya deforman x), robustez accidental en la que no conviene confiar.
- **Validación por participante con StratifiedGroupKFold**; el split aleatorio por cuadro da 0.999 de macro-F1 al MLP contra 0.929 por participante (sintéticos).
- **MLP (64, 32)** como modelo exportado: mejor promedio, pero empata en la práctica con la logística; se elige por exportabilidad y latencia (~60 us por cuadro en NumPy).
- **Temperatura incorporada a la última capa** (W/T, b/T): web y escritorio no cambian nada. ECE 0.041 -> 0.006 (sintéticos).
- **Umbral: máxima cobertura con precisión de acciones >= 0.98 por cuadro** sobre predicciones fuera de pliegue calibradas (umbral 0.91, cobertura 0.81). Con 0.99 la cobertura caía a ~0.5; el suavizado temporal absorbe cuadros aislados.
- **Umbral de la señal de ayuda con criterio asimétrico**: se exige que el límite inferior del IC de Wilson de la detección sea >= 95 % y, entre esas configuraciones, la de menos falsas alarmas. Una alarma perdida cuesta más que una falsa; la molestia de las falsas se maneja en la interfaz (alerta local descartable), no subiendo el umbral.
- **Prototipos de pulgar calibrados con 4 imágenes públicas reales** de MediaPipe (anecdótico). La prueba de humo muestra la brecha sim-to-real: las reglas aciertan 4/4, el MLP sintético 3/4 y asigna `fist` con 0.99 a una mano abierta real. El model.json sintético no debe usarse para nada importante; reglas como respaldo.

- **Convención de entrada a MediaPipe = la de web/: cuadro sin espejar, lateralidad tal cual, aspect = ancho/alto; el espejo es solo de pantalla.** Al principio capturaba con el cuadro espejado, suponiendo que daba igual (voltear x e intercambiar lateralidad deja igual el vector normalizado). Lo verifiqué con 6 manos reales de imágenes públicas de MediaPipe: la lateralidad sí se intercambia, pero el vector NO sale igual, porque MediaPipe no es simétrico ante el espejo (sobre todo en z). La diferencia entre convenciones (L2 de 0.25 a 0.87) es de 3 a 14 veces el ruido de desplazar la imagen 6 px (L2 de 0.04 a 0.08). Por eso cambié captura (y desktop) a la convención de web. Prueba: `tests/test_convention.py`; datos: `scripts/public_hands_fixture.py`. Lección: una equivalencia teórica se comprueba con datos antes de apoyarse en ella.
- **Captura en ráfagas con `stride 2`** y columnas extra `hand_score`, `frame_w`, `frame_h` (la resolución permite estudiar el efecto de la relación de aspecto).

## Observaciones al contrato (no se modificó contracts/)
- Relación de aspecto: resuelto en el contrato v2.
- ARCHITECTURE.md y web/ esperan `contracts/fixtures/model_cases.json`; ml/ los genera en `ml/export/model_cases.json` (no toco contracts/). Copiarlos ahí en main cuando haya un modelo entrenado con datos reales. La web carga `models/model.json`: no conviene publicar el model.json sintético como modelo por defecto.
- La interfaz Classifier en Python recibe `aspect` además de landmarks y lateralidad (necesario por el contrato v2); la web debe pasar `video.videoWidth / video.videoHeight`.
