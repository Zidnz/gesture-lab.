# gesture-lab / ml

Pipeline de ciencia de datos para un clasificador de gestos de la mano, **listo para entrenarse con un dataset propio**; los resultados actuales se obtuvieron con **datos sintéticos**. Cubre captura, análisis, validación sin fuga de información, calibración, umbral de decisión, detección de una secuencia (la señal de ayuda) y exportación a un modelo que corre en el navegador y en el escritorio.

> **Aviso.** Todos los resultados de este README y de los notebooks se obtuvieron con **datos sintéticos** y **no representan desempeño real**. El pipeline está listo para reejecutarse con datos capturados en `ml/data/raw/` (ver [Cómo capturar tus datos](#cómo-capturar-tus-datos)).

## El problema

MediaPipe entrega 21 puntos de la mano por cuadro. Convertir esos puntos en un gesto parece fácil y casi todas las demos lo hacen con unas reglas o con un modelo entrenado con un split aleatorio. Las dos cosas fallan en silencio:

- **Un split aleatorio por cuadro miente.** A 30 cuadros por segundo, cuadros consecutivos son casi idénticos; si unos quedan en entrenamiento y otros en prueba, el modelo "acierta" porque ya vio casi el mismo cuadro. Aquí lo medimos, por ahora con datos sintéticos: macro-F1 de **0.999 con split aleatorio contra 0.929 validando con personas (simuladas) que el modelo nunca vio**. El tamaño de la brecha con datos reales está por medirse.
- **Una probabilidad no es una decisión.** Para mover el cursor, una acción accidental es el error caro; para una señal de ayuda, lo caro es la alarma que no se dispara. El mismo clasificador necesita dos umbrales distintos, elegidos con dos criterios distintos.

## Pipeline

```
captura (scripts/capture.py)          landmarks crudos + participante, sesión, mano, resolución
  -> normalización del contrato v2    corrige aspecto, traslada, espeja la izquierda, escala: 63 números
  -> 01_eda                           balance, calidad, cuadros casi idénticos, PCA / t-SNE
  -> 02_modelado                      reglas vs. logística vs. random forest vs. MLP
                                      validación agrupada por participante, calibración, umbral, latencia
  -> scripts/train.py                 mismo procedimiento, reproducible, semilla fija
  -> scripts/export.py                model.json (contracts/model.schema.json) + model_cases.json
  -> 03_senal_de_ayuda                detector de secuencia: detección vs. falsas alarmas por hora
  -> web/ y desktop/                  infieren con el mismo model.json (TypeScript puro / NumPy)
```

| Pieza | Archivo |
|---|---|
| Normalización (idéntica al contrato, probada con sus casos dorados) | `gesturelab/normalize.py` |
| Generador de manos sintéticas | `gesturelab/synthetic.py` |
| Dataset: esquema, carga, validación | `gesturelab/dataset.py` |
| Clasificadores (reglas y model.json con NumPy) | `gesturelab/classifiers.py` |
| Modelado: validación, calibración, umbral, exportación | `gesturelab/modeling.py` |
| Detector de la señal de ayuda | `gesturelab/sequence.py` |
| Captura con webcam | `scripts/capture.py`, `gesturelab/capture.py`, `docs/PROTOCOLO.md` |

## Cómo capturar tus datos

1. Lee el protocolo: [`docs/PROTOCOLO.md`](docs/PROTOCOLO.md). Lo importante: **más personas, no más cuadros** (mínimo 5, ideal 8-10), dos o más sesiones por persona con luz, distancia y ángulo distintos, ambas manos, y mucha clase `none`.
2. Captura:

   ```bash
   pip install -r ml/requirements.txt
   python ml/scripts/capture.py --participant P01 --session s1
   ```

   Teclas `0`-`8` para la etiqueta, `ESPACIO` para una ráfaga, `u` para deshacer, `q` para salir. Se guardan **solo landmarks y metadatos** en `ml/data/raw/` (ignorado por Git). Nunca imágenes.

## Cómo entrenar y exportar

```bash
python ml/scripts/train.py      # usa ml/data/raw/ si hay datos; si no, sintéticos (lo avisa)
python ml/scripts/export.py     # escribe ml/export/model.json y ml/export/model_cases.json
python -m pytest ml/tests       # incluye: model.json válido contra el esquema y NumPy = scikit-learn
```

Para reejecutar los notebooks con tus datos:

```bash
GESTURELAB_SOURCE=raw jupyter nbconvert --to notebook --execute --inplace ml/notebooks/0*.ipynb
```

`GESTURELAB_SOURCE` acepta `auto` (por defecto), `raw` o `synthetic`.

## Cómo llega el modelo a la web

`ml/export/model.json` sigue `contracts/model.schema.json`: media y escala del escalador estándar, y capas densas `W` (forma `[entrada][salida]`), `b` y activación. La web lo carga e infiere con un par de multiplicaciones de matrices en TypeScript, sin dependencias. La calibración por temperatura ya viene **dentro de la última capa** (W/T, b/T), y el umbral de confianza en `metadata.confidence_threshold`. `metadata.metrics` incluye también las falsas en `none`, la precisión por pliegue y la precisión esperada con otras prevalencias de `none`.

`ml/export/model_cases.json` trae 19 casos dorados (landmarks crudos, lateralidad, aspecto, vector normalizado, probabilidades y etiqueta esperadas, incluidas dos resoluciones y un caso degenerado) para que web y escritorio comprueben que infieren exactamente igual que Python (tolerancia 1e-6).

## Resultados (datos sintéticos)

| Pregunta | Resultado | Notebook |
|---|---|---|
| ¿Cuánto engaña el split aleatorio? | MLP: 0.999 aleatorio, 0.931 por sesión, **0.929 por participante** | 02 |
| ¿Qué modelo? | Por participante: reglas 0.914, logística 0.921, random forest 0.896, **MLP 0.929 +/- 0.009**. El MLP gana en promedio pero su ventaja sobre la logística es menor que la variación entre pliegues | 02 |
| ¿Dónde falla? | `none` (F1 0.71) y `pinch` (0.89): una mano relajada se parece a una pinza floja | 02 |
| ¿Se puede confiar en la probabilidad? | El MLP sale sobreconfiado; con temperatura (T ~ 1.88) el ECE baja de 0.041 a 0.005, con la T de cada pliegue ajustada en los otros pliegues (0.006 si se ajusta y se evalúa con los mismos datos) | 02 |
| Umbral de acciones | 0.91: precisión de acciones 0.98 (0.972 a 0.989 según el pliegue) con cobertura 0.81. Pero el **12.2 % de los cuadros `none` dispara un gesto**. Todo es por cuadro, antes del suavizado temporal, y con `none` = 1/9 de los cuadros: si `none` fuera el 50 % de los cuadros, la precisión esperada bajaría a ~0.87, y con 80 %, a ~0.62 | 02 |
| Latencia | ~60 us por cuadro (normalización + MLP en NumPy), una fracción mínima de los 33 ms de un cuadro | 02 |
| Señal de ayuda | Regla permisiva, umbral 0.5, elegida en un conjunto de selección y evaluada en 3 conjuntos de prueba nuevos: detección media 0.969 (rango 0.963-0.977; IC 95 % agrupado 0.955-0.978), 1.4 falsas alarmas por hora (cota sup. 2.1). El límite inferior de Wilson por réplica queda bajo 0.95 en 2 de 3: **la meta de >= 95 % con confianza no está demostrada**. Además, dispara en ~93 % de los casi-positivos "pulgar doblado -> puño con el pulgar por fuera" (88-95 % según la réplica) | 03 |
| Manos reales (6, anecdótico) | Reglas 4/4 en las manos con gesto conocido, MLP sintético 3/4; además, el MLP asigna `fist` con 0.94 y 0.99 a las dos manos de una foto sin gesto definido | 02 |

![Fuga del split aleatorio](notebooks/figures/02_fuga_split_aleatorio.png)

![Matriz de confusión](notebooks/figures/02_matriz_confusion.png)

![Umbral: cobertura vs. precisión](notebooks/figures/02_umbral_cobertura_precision.png)

![Señal de ayuda: detección vs. falsas alarmas](notebooks/figures/03_deteccion_vs_falsas_alarmas.png)

## Decisiones y por qué

- **Validación por participante (`StratifiedGroupKFold`).** Es la única que responde "¿funcionará con alguien nuevo?". Se reporta la variación entre pliegues y se comparan modelos pliegue a pliegue, no solo en promedio.
- **macro-F1 como métrica principal.** Cada gesto pesa igual; la exactitud esconde clases que fallan.
- **MLP (64, 32) como modelo exportado.** Empata en la práctica con la regresión logística; se elige por exportabilidad (el contrato solo define capas densas), tamaño (133 KB) y latencia. Si con datos reales no supera a la logística, hay que reconsiderarlo.
- **Calibración por temperatura con ajuste cruzado** (la T de cada pliegue se ajusta con los otros), para no evaluar la calibración con los mismos datos con que se ajustó.
- **Dos umbrales, dos criterios.** Acciones: máxima cobertura con precisión >= 0.98 (una acción accidental es el error caro). Señal de ayuda: se exige que el **límite inferior** del intervalo de detección sea >= 95 % y, entre esas opciones, la de menos falsas alarmas (una alarma perdida es el error caro).
- **Regla permisiva en la señal de ayuda.** Casi todas las señales perdidas eran `fist_over_thumb` leído como `fist`. Aceptar cualquier puño después del paso 1 recupera esas señales (en prueba, ~0.97 contra ~0.92 de la regla estricta con el mismo umbral); la especificidad la da el paso 1 (palma con pulgar doblado), que es raro en uso normal. El costo explícito: la secuencia "pulgar doblado -> puño con el pulgar por fuera" dispara la alarma en ~93 % de los casos.
- **Selección y prueba separadas en la señal de ayuda.** El umbral se elige con unas secuencias y se reporta con otras (3 réplicas con semillas nuevas). Con las mismas secuencias, el resultado pasaba el criterio por muy poco y no se sostuvo en prueba.
- **Corrección de la relación de aspecto (contrato v2).** MediaPipe mide x en anchos e y en altos: la misma mano da otro vector con una cámara 16:9 que con una 4:3. Experimento controlado (mismas poses, dos resoluciones): sin corrección, las reglas bajan de 0.911 a 0.875 al cambiar de cámara; con corrección el vector es idéntico (diferencia ~3e-15).
- **Convención de entrada: cuadro sin espejar, como la web.** En teoría espejar la imagen e intercambiar la lateralidad deja igual el vector; con 6 manos reales medimos que no: MediaPipe no es simétrico ante el espejo, y la diferencia es de 3 a 14 veces el ruido de desplazar la imagen 6 px. Por eso captura, escritorio y web usan la misma convención (`tests/test_convention.py`).
- **Se guardan landmarks crudos, no normalizados**, para poder cambiar la normalización sin recapturar (así se pudo adoptar el contrato v2).

## Limitaciones

- **Todo es sintético.** El generador (cinemática simple de 21 puntos, personas y sesiones simuladas) no reproduce oclusiones, errores de MediaPipe, el movimiento natural ni la variedad de manos reales. Las cifras describen al generador; su valor es que el pipeline, las pruebas y los criterios ya están listos.
- **Brecha simulación-realidad documentada**: con 6 manos reales públicas, el MLP sintético falla una de 4 y se equivoca con 0.99 de confianza en una mano sin gesto. No uses el `model.json` sintético para nada importante; las reglas son el respaldo.
- **La captura con cámara real no se verificó** en el entorno de desarrollo (no había cámara): se probaron la lógica de captura, el detector con imágenes públicas y la ventana con un video en pantalla virtual.
- Hiperparámetros del MLP sin búsqueda anidada; el *early stopping* interno separa su validación al azar entre cuadros.
- Las secuencias de la señal de ayuda son simuladas; para evaluarla de verdad hay que grabar secuencias continuas reales, incluidas muchas horas de actividad normal (las falsas alarmas por hora solo se pueden acotar con suficiente tiempo observado).

## Qué sigue (con datos reales)

1. Capturar con el protocolo (5-10 personas, 2+ sesiones cada una).
2. Reejecutar `01_eda` y revisar balance y calidad.
3. `train.py` + `export.py`; reejecutar `02_modelado` y comparar con estas cifras sintéticas.
4. Grabar secuencias reales de la señal y de actividad normal, y reejecutar `03_senal_de_ayuda`.
5. Cambiar `desktop/config.yaml` a `classifier: model` cuando el modelo real supere a las reglas.

## Pruebas

```bash
python -m pytest ml/tests      # 68 pruebas
```

Normalización contra los casos dorados del contrato (tolerancia 1e-6) y contra la implementación de referencia; generador sintético; lógica de captura; exportación válida contra el esquema; inferencia NumPy igual a scikit-learn; casos dorados del modelo; detector de la señal de ayuda; convención de espejo con manos reales.
