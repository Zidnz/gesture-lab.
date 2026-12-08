# Progreso de ml/ y desktop/

## Hecho
- **M1** Paquete `gesturelab`: normalización idéntica al contrato (probada contra `contracts/fixtures/normalize_cases.json` con tolerancia 1e-6 y contra la implementación de referencia con 200 entradas aleatorias), carga/guardado del dataset, generador de manos sintéticas para las 9 etiquetas de `contracts/gestures.json` y 29 pruebas.

- **M2** Captura: `scripts/capture.py` (OpenCV + MediaPipe HandLandmarker, modelo en caché local ignorada), lógica de estados separada y probada (`gesturelab/capture.py`), protocolo en `docs/PROTOCOLO.md`. Verificado: el detector corre sobre imágenes públicas de prueba de MediaPipe y la ventana se dibuja en una pantalla virtual (Xvfb) con un video. **No verificado con cámara real** (el entorno no tiene cámara).

- **M3** Notebooks 01 (EDA) y 02 (modelado) ejecutados con datos sintéticos; `scripts/train.py` y `scripts/export.py`; `export/model.json` (valida contra el esquema) y `export/model_cases.json` (19 casos con aspect 4:3 y 16:9).
- **Contrato v2 integrado** (merge de main 221bce3): `normalize`/`normalize_batch` reciben `aspect` = ancho/alto; el dataset tiene `frame_w`/`frame_h`; el generador simula 640x480 y 1280x720 con ruido isotrópico en píxeles. Pruebas contra los nuevos fixtures en verde. Notebook 02 incluye el experimento antes/después de la corrección.

## En curso
- M4: notebook 03 (señal de ayuda).

## Siguiente
- M5 agente de escritorio. M6 READMEs y pulido.

## Decisiones y su porqué
- **Se guardan landmarks crudos, no normalizados.** Si la normalización cambia, no hay que recapturar.
- **Normalización vectorizada** (`normalize_batch`) además de la versión de un ejemplo: miles de cuadros en milisegundos; ambas se prueban contra los fixtures.
- **Generador sintético con estructura de grupos realista**: personas (proporciones, sesgos de flexión y pulgar, mano dominante, ruido) y sesiones (distancia, luz, relación de aspecto) y ráfagas con cuadros casi idénticos. Sin esa estructura no se podría demostrar la fuga de información de un split aleatorio por cuadro.
- **La clase "none" es heterogénea a propósito** (transiciones entre gestos, mano relajada, poses intermedias): en uso real, "none" es todo lo que no es gesto.
- **Se simula la relación de aspecto de la cámara**: MediaPipe normaliza x entre el ancho e y entre el alto. Lo reporté y el contrato v2 ya lo corrige. Experimento controlado (mismas poses a 4:3 y 16:9): sin corregir, las reglas bajan de 0.911 a 0.875 de macro-F1 al cambiar de cámara; con la corrección, el vector es idéntico (diferencia 3e-15) y el desempeño también. El MLP sintético casi no lo resentía (las rotaciones del generador ya deforman x), robustez accidental en la que no conviene confiar.
- **Validación por participante con StratifiedGroupKFold**; el split aleatorio por cuadro da 0.999 de macro-F1 al MLP contra 0.929 por participante (sintéticos).
- **MLP (64, 32)** como modelo exportado: mejor promedio, pero empata en la práctica con la logística; se elige por exportabilidad y latencia (~60 us por cuadro en NumPy).
- **Temperatura incorporada a la última capa** (W/T, b/T): web y escritorio no cambian nada. ECE 0.041 -> 0.006 (sintéticos).
- **Umbral: máxima cobertura con precisión de acciones >= 0.98 por cuadro** sobre predicciones fuera de pliegue calibradas (umbral 0.91, cobertura 0.81). Con 0.99 la cobertura caía a ~0.5; el suavizado temporal absorbe cuadros aislados.
- **Prototipos de pulgar calibrados con 4 imágenes públicas reales** de MediaPipe (anecdótico). La prueba de humo muestra la brecha sim-to-real: las reglas aciertan 4/4, el MLP sintético 3/4 y asigna `fist` con 0.99 a una mano abierta real. El model.json sintético no debe usarse para nada importante; reglas como respaldo.

- **Vista espejo al capturar** (`mirror=True`): MediaPipe asume entrada espejada para reportar la lateralidad. Voltear x e intercambiar la lateralidad deja igual el vector normalizado, así que no rompe compatibilidad con la web mientras la lateralidad sea coherente con la imagen que vio MediaPipe.
- **Captura en ráfagas con `stride 2`** y columnas extra `hand_score`, `frame_w`, `frame_h` (la resolución permite estudiar el efecto de la relación de aspecto).

## Observaciones al contrato (no se modificó contracts/)
- Relación de aspecto: resuelto en el contrato v2.
- ARCHITECTURE.md menciona `contracts/fixtures/model_cases.json`; ml/ los genera en `ml/export/model_cases.json` (no toco contracts/). Si se quieren en contracts/, copiarlos desde ahí.
- La interfaz Classifier en Python recibe `aspect` además de landmarks y lateralidad (necesario por el contrato v2); la web debe pasar `video.videoWidth / video.videoHeight`.
