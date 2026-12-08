# PROGRESS: fall/ (detección de caídas, fase 2)

## Hecho
- Estructura de `fall/` (paquete `falldet`, scripts, notebooks, tests).
- Revisión del UR Fall Detection Dataset: 30 caídas + 40 actividades cotidianas (ADL), licencia CC BY-NC-SA 4.0 (académico, no comercial).
- Descarga y extracción de pose (`scripts/extract_pose.py`): 70 secuencias, 15 fps, 127 s en 1 proceso. Persona detectada en el 83.1 % de los cuadros (caídas 74-100 %, algunas ADL bajan a 44-60 %).
- M2: señales por cuadro y 10 features por ventana (`falldet/features.py`), etiquetado de ventanas, baseline de umbrales (`falldet/detector.py`), lógica de alarma (k ventanas seguidas + periodo refractario) y métricas por evento (`falldet/evaluation.py`). 20 pruebas con series sintéticas.
- Baseline con umbrales fijados a priori (cadera baja >= 0.8 torsos, a >= 1.5 torsos/s, torso >= 50 grados), evaluado sobre las 70 secuencias (no hay entrenamiento, así que no hay fuga): detecta 22/30 caídas, 8 falsas alarmas en 4.6 min de actividad normal (todas en ADL donde la persona se acuesta a propósito).

- M3: `scripts/evaluate.py` (validación anidada agrupada por secuencia, 5 externos x 4 internos; el umbral se elige solo con los folds internos) y `scripts/train.py` (modelo final para la demo, semilla 42). Resultados con datos reales (solo semilla 42; ver la corrección con 10 semillas más abajo):

  | detector | caídas detectadas | falsas alarmas (4.6 min de ADL) | latencia mediana |
  |---|---|---|---|
  | umbrales | 27/30 | 12 | 0.10 s |
  | random forest | 27/30 | 2 | -0.10 s |
  | gradient boosting | 26/30 | 1 | -0.17 s |

- M4: notebooks ejecutados con salidas: `01_datos_y_pose`, `02_features_y_modelo` (incluye la comparación split aleatorio vs. agrupado: AP 0.995 vs. 0.913), `03_evaluacion_y_limites` (curva de umbral, latencias, errores, confusor de escena, sensibilidad a la ventana). Figuras en `figures/`.
- Hallazgo de sesgo: las 12 ADL `adl-12` a `adl-23` se grabaron en un cuarto oscuro; ninguna caída. Se documenta en el notebook 03 y el README.

- M5: `falldet/online.py` (detector en línea con búfer; una prueba verifica que da los mismos puntajes que el pipeline por lotes), `scripts/demo_webcam.py` (ventana de vista previa con esqueleto, barra de puntaje, aviso permanente de "no es dispositivo médico", alerta roja en pantalla y sonido local; modo `--headless` y `--video`), README de portafolio. 25 pruebas.
- Demo probada sin cámara con videos del dataset en modo `--headless` (alarma en fall-01 y fall-30, ninguna en adl-01, adl-13, adl-31; son secuencias de entrenamiento del modelo final, así que solo prueba que funciona). La ventana gráfica no se pudo probar aquí (sin pantalla ni cámara); la función de dibujo se verificó sobre un lienzo sintético.

- Revisión independiente (correcciones): se quitó la ruta absoluta de los notebooks (copia de figuras opcional con `FALL_FIGURES_COPY_DIR`); la validación anidada ahora se repite con 10 semillas. Resultado: baseline 27/30 con 12-14 FA; RF mediana 28/30 (25-28) con 4 FA (3-7); GB mediana 28/30 (26-29) con 4 FA (2-7). La semilla 42 había sido un caso favorable. RF y GB se traslapan: no hay ganador. README con sección de sesgo optimista por decisiones de diseño, desglose de la actividad normal (4.31 min ADL + 0.27 min antes de las caídas) y licencia CC BY-NC-SA de los derivados.

## Siguiente (lo que falta y debe hacer Omar)
- Probar la demo con su cámara real (`python fall/scripts/demo_webcam.py`) sobre colchón, y anotar cuántas falsas alarmas da en su día normal.
- Verificar en el artículo original de Kwolek y Kepski (2014) el número y edades de los actores.

## Decisiones y su porqué
- **Videos de vista previa `cam0.mp4` en lugar de los zip RGB**: ~90 MB en total contra ~4.2 GB. Contienen el RGB a 320x240 (mitad derecha). Menos resolución, pero suficiente para MediaPipe tras escalar x2.
- **Solo cámara 0 (frontal)**: las ADL solo existen en cam0; usar cam1 (techo) en caídas crearía un atajo (la cámara delataría la clase).
- **MediaPipe lite, modo VIDEO, confianza 0.3, 15 fps, imagen x2**: en `fall-01` con confianza 0.5 la persona se pierde al quedar acostada (67/80 cuadros detectados); con 0.2-0.3 se recupera casi todo (79/80). El modelo full no mejoró en esa prueba y es más lento.
- **No se versionan keypoints, features ni modelos entrenados**: son derivados de un dataset CC BY-NC-SA; ante la duda, se regeneran con los scripts (unos minutos).
- **Solo hay 4.6 minutos de actividad normal** en todo el dataset (las secuencias son cortas). Una falsa alarma equivale a ~13 por hora; las tasas por hora se reportan con intervalo de Poisson y con conteos crudos para no aparentar precisión.
- **Ventanas desde 1 s de historia** (`min_history`): varias caídas duran 2 s en total y empiezan a los 0.3 s.
- **`missing_frac` fuera del modelo**: las ADL pierden la detección más que las caídas; el modelo aprendería un atajo del dataset.
- **Etiquetas de ventana**: positiva si termina entre 0.2 s antes y 1.0 s después del impacto (primer cuadro "acostado" de las etiquetas oficiales); negativa en ADL y antes del inicio de la caída; el resto (durante la caída o acostado mucho después) no se usa para entrenar.
- **Política de umbral**: el umbral más alto que logra recall >= 90 % en los folds internos. Perder una caída es peor que una falsa alarma, pero entre umbrales que cumplen el recall se toma el que menos alarmas da.
- **Validación anidada**: elegir el umbral mirando las secuencias de prueba inflaría el resultado; por eso el umbral de cada fold externo sale de sus folds internos.
- **Horizonte de escala 3 s -> 10 s (cambio posterior a M3)**: al graficar en el notebook 01 se vio que, con 3 s, la referencia de escala se encogía cuando la persona llevaba >3 s acostada e inflaba las medidas. Se corrigió por esa razón (no por las métricas) y se re-ejecutó todo; la tabla de arriba ya es la nueva. Antes: GB 26/30 con 5 FA, RF 27/30 con 2 FA.
- **Rejilla de umbrales más fina cerca de 1 (cambio posterior a M3)**: el gradient boosting elegía siempre 0.95, el tope de la rejilla, señal de que la rejilla lo recortaba. Se agregaron 0.96-0.995. GB pasó de 27/30 con 3 FA a 26/30 con 1 FA.
- **Imágenes del video fuera del repo**: los errores se revisaron localmente; en los notebooks solo hay esqueletos y gráficas.
