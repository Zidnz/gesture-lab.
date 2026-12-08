# Detección de caídas con pose de cuerpo completo

> **Prototipo académico. No es un dispositivo médico.** No está validado clínicamente y no debe usarse para cuidar a ninguna persona.

Fase 2 de `gesture-lab`. A partir de video de una sola cámara, MediaPipe estima 33 puntos del cuerpo por cuadro; con ellos se calculan señales interpretables (cuánto y qué tan rápido baja la cadera, cuánto se inclina el torso, cómo cambia la forma del cuerpo) y un modelo decide, cada fracción de segundo, si acaba de ocurrir una caída. El video nunca se guarda ni sale del equipo.

## Problema y contexto

En el cuidado de personas mayores, una caída es grave no solo por el golpe sino por el **tiempo en el piso sin ayuda**. Los detectores automáticos buscan acortar ese tiempo. El reto técnico no es detectar caídas en un video: es hacerlo **sin perder caídas** y **sin tantas falsas alarmas que la gente termine ignorando o apagando el sistema**. Por eso este proyecto mide lo que importa (recall por evento, falsas alarmas por hora de actividad normal, latencia desde el impacto) y no la exactitud por ventana.

## Datos

**UR Fall Detection Dataset** (Universidad de Rzeszów): https://fenix.ur.edu.pl/~mkepski/ds/uf.html

- 70 secuencias: 30 caídas y 40 actividades de la vida diaria (ADL: caminar, sentarse, agacharse, acostarse...). Etiquetas por cuadro hechas por los autores: no acostado / cayendo / acostado.
- **Licencia:** Creative Commons BY-NC-SA 4.0, uso académico no comercial.
- **Cita:** Kwolek, B., Kepski, M. (2014). *Human fall detection on embedded platform using depth maps and wireless accelerometer*. Computer Methods and Programs in Biomedicine, 117(3), 489-501.
- **Qué se usa:** solo la cámara frontal (`cam0`) y solo su imagen RGB, tomada de los videos de vista previa del sitio (320x240, ~90 MB en total en lugar de ~4.2 GB de PNG). Las ADL solo existen en `cam0`; mezclar la cámara del techo crearía un atajo ("cámara del techo = caída").
- **Qué NO se sube al repositorio:** video, cuadros, keypoints, features ni modelos entrenados (son derivados de un dataset CC BY-NC-SA; se regeneran con los scripts en unos minutos). Sí se versionan las métricas agregadas (`results/`) y las figuras (gráficas y esqueletos, nunca imágenes de personas).

## Pipeline

```
video cam0 (RGB 320x240, escalado x2)
  -> MediaPipe PoseLandmarker lite, 15 fps            scripts/extract_pose.py
  -> 33 puntos por cuadro (data/processed/*.npz)
  -> señales causales por cuadro, en "largos de torso"  falldet/features.py
  -> features por ventana deslizante de 1.5 s
  -> puntaje: baseline de umbrales | random forest | gradient boosting
  -> lógica de alarma: 2 ventanas seguidas sobre el umbral + 10 s refractario
```

Features (todas explicadas en `notebooks/02_features_y_modelo.ipynb`): caída de la cadera, velocidad y aceleración vertical máxima de la cadera, ángulo del torso respecto a la vertical (final y cambio), relación ancho/alto de la caja del cuerpo (final y cambio), caída de la cabeza e inmovilidad en el último medio segundo. Todo es causal (solo usa el pasado), así que lo que se evalúa es lo mismo que corre en vivo; una prueba lo verifica.

## Resultados (datos reales)

Validación cruzada **anidada y agrupada por secuencia**: 5 folds externos; en cada uno, el umbral se elige solo con validación interna sobre las secuencias de entrenamiento, con la política *"el umbral más alto que todavía detecta al menos el 90 % de las caídas"*. Ninguna secuencia de prueba influye en el modelo ni en su umbral.

| detector | caídas detectadas | falsas alarmas en 4.6 min de ADL | FA por hora (IC 95 %) | latencia mediana desde el impacto |
|---|---|---|---|---|
| baseline de umbrales | 27/30 (90 %) | 12 (12 de 40 ADL) | 157 (81-274) | +0.10 s |
| **random forest** | **27/30 (90 %)** | **2** (2 de 40 ADL) | 26 (3-95) | -0.10 s |
| gradient boosting | 26/30 (87 %) | 1 (1 de 40 ADL) | 13 (0-73) | -0.17 s |

`python fall/scripts/evaluate.py` reproduce esta tabla (semilla 42). Latencia negativa = la alarma llega mientras la persona aún va cayendo, según las etiquetas.

![Curva de umbral](figures/03_curva_umbral.png)

**Cómo leerlo honestamente:**

- Con el recall fijado cerca del 90 % por la política, los modelos aprendidos cuestan **muchas menos falsas alarmas** que la regla fija. Esa es la conclusión robusta.
- Solo hay **4.6 minutos** de actividad normal en todo el dataset, así que 1 falsa alarma equivale a ~13 por hora y los intervalos son enormes. Incluso 26 por hora sería **inaceptable** en una casa (una cada ~2 minutos); y las ADL del dataset son actividades difíciles a propósito, no un día típico. **No sabemos** cuántas falsas alarmas daría en un hogar.
- El recall 27/30 tiene un intervalo de confianza del 73 % al 98 %.
- Un split aleatorio de ventanas habría dado *average precision* 0.995 en lugar de 0.913: ventanas vecinas comparten el 95 % de sus cuadros y el modelo "memoriza" en lugar de generalizar (notebook 02).

**Errores** (notebook 03): se pierden caídas **desde una silla** (la cadera baja menos y más lento), una caída **muy cerca de la cámara** (la escala de referencia del torso queda mal) y caídas en el **borde inferior** del cuadro. Las falsas alarmas vienen de bajar al piso a propósito rápidamente (arrodillarse, acostarse, moverse a gatas).

## Límites y sesgos

1. **Caídas simuladas por adultos que no son personas mayores**, que saben que van a caer. Una caída real (desmayo, tropiezo) y los movimientos de una persona mayor son distintos.
2. **Una sola cámara frontal a la altura de una persona**, en pocas habitaciones tipo oficina.
3. **Confusor de escena:** las 12 ADL `adl-12` a `adl-23` se grabaron en un cuarto oscuro y ninguna caída. La pose reduce el riesgo de que el modelo aprenda "oscuro = ADL", pero la calidad de detección sí cambia con la luz; por eso la fracción de cuadros sin persona se excluyó del modelo.
4. **No se sabe qué persona aparece en cada secuencia**, así que se agrupa por secuencia y no por persona: el mismo actor puede estar en entrenamiento y prueba (evaluación algo optimista).
5. **Secuencias cortas** (1.8 a 13.5 s): no se puede evaluar la inmovilidad prolongada ni si la persona se levanta sola.
6. **Pose 2D:** una caída hacia la cámara cambia poco la geometría en la imagen.

## Ética y legalidad

- **Video en el hogar = datos personales sensibles**: la imagen identifica a la persona y una caída revela información de salud y rutinas. Leyes como la LFPDPPP en México o el RGPD en Europa protegen este tipo de datos (los detalles legales deben revisarse con una persona experta). Cualquier uso real exige **consentimiento informado y expreso** de las personas grabadas (y de quien las representa legalmente si no pueden darlo), aviso de privacidad, y la posibilidad de apagar el sistema.
- **Procesamiento local:** la demo no guarda video ni envía nada a la red. La única conexión es la descarga única del modelo de pose de MediaPipe.
- **No es un dispositivo médico.** Un detector de caídas para uso real probablemente caería en la regulación de dispositivos médicos (en México, la autoridad sanitaria es COFEPRIS) y requeriría validación clínica. Este prototipo no sustituye la supervisión humana ni un botón de pánico.
- El proyecto no evalúa autonomía funcional ni "riesgo de caída" de nadie: solo detecta un evento.

## Cómo correrlo

Desde la raíz del repositorio, con Python 3.13:

```bash
pip install -r fall/requirements.txt
python fall/scripts/extract_pose.py      # descarga ~90 MB y extrae la pose (~2-3 min, 1 proceso)
python fall/scripts/evaluate.py          # validación anidada: imprime la tabla de resultados (~1 min)
python fall/scripts/train.py             # entrena el modelo final para la demo (semilla 42)
python fall/scripts/demo_webcam.py       # demo en vivo con la cámara (q = salir, r = reiniciar)
python -m pytest fall/tests -q           # 25 pruebas con series sintéticas
```

Probar la demo sin cámara con un video del dataset (ojo: el modelo final se entrenó con esas secuencias, así que esto prueba que la demo funciona, no su desempeño):

```bash
python fall/scripts/demo_webcam.py --video fall/data/raw/fall-01-cam0.mp4 --urfd --headless
```

Para probar con tu cámara: cuerpo completo en cuadro, cámara fija a ~1 m, buena luz. Si simulas una caída, hazlo sobre un colchón o cama, nunca al piso.

## Estructura

```
fall/
├── falldet/            paquete: dataset, pose, features, detector, evaluation, pipeline, online, synthetic
├── scripts/            extract_pose.py, evaluate.py, train.py, demo_webcam.py
├── notebooks/          01_datos_y_pose, 02_features_y_modelo, 03_evaluacion_y_limites (ejecutados)
├── tests/              pruebas con series de pose sintéticas
├── results/            métricas agregadas (metrics.json, detalle por secuencia)
├── figures/            gráficas generadas por los notebooks
└── data/raw, data/processed, models/   ignorados por Git
```

## Siguientes pasos

- Grabar **horas de actividad cotidiana real** (con consentimiento) para medir falsas alarmas por hora con un intervalo útil.
- Probar con otros datasets públicos de caídas con más personas y ángulos, y validar **agrupando por persona**.
- Más ejemplos de **caídas desde sentado** y de cámara en posición alta (la típica en una casa).
- Confirmación por **inmovilidad prolongada** (10-30 s) antes de alertar, y un paso de "¿estás bien?" que la persona pueda cancelar.
- Calibrar el umbral con personas cuidadoras: cuántas falsas alarmas al día están dispuestas a tolerar.
