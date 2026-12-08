# Protocolo de captura del dataset

Este protocolo explica **cómo** capturar los datos para entrenar el clasificador de gestos y **por qué** se pide cada cosa. La meta no es juntar muchas filas, sino juntar filas que representen la variedad del uso real, para que la evaluación diga la verdad.

## 0. Antes de empezar

- **Consentimiento.** Cada participante acepta participar y sabe qué se guarda: solo 21 puntos de la mano (coordenadas) y metadatos. **No se guardan imágenes ni video.**
- **Códigos anónimos.** Usa `P01`, `P02`, ... nunca nombres. Lleva la relación código-persona fuera del repositorio (o no la lleves).
- **Los datos no se suben a Git.** Todo queda en `ml/data/raw/`, que está ignorado.

## 1. Comando

```bash
python ml/scripts/capture.py --participant P01 --session s1
```

| Tecla | Acción |
|---|---|
| `0`-`8` | Elegir etiqueta |
| `ESPACIO` | Iniciar ráfaga: cuenta regresiva de 3 s y luego captura de 30 cuadros |
| `u` | Deshacer la última ráfaga (si te equivocaste de gesto) |
| `q` / `ESC` | Salir |

La ventana se muestra en espejo para que sea natural, pero a MediaPipe se le entrega el cuadro sin espejar, igual que en la app web: así los landmarks guardados son compatibles con la web y el escritorio.

Cada ráfaga se guarda al terminar, así que cerrar la ventana no pierde lo ya capturado. El archivo queda como `ml/data/raw/P01_s1_<fecha>.csv`.

## 2. Cuánto capturar

| Nivel | Participantes | Sesiones por persona | Cuadros por clase y sesión | Total aproximado |
|---|---|---|---|---|
| Mínimo útil | 5 | 2 | 150 (5 ráfagas) | 13 500 |
| Recomendado | 8-10 | 2-3 | 150 | 30 000-40 000 |

Una sesión completa (9 clases × 5 ráfagas) toma 10-15 minutos.

**Por qué importan más las personas que los cuadros.** Los cuadros de una misma ráfaga son casi idénticos (a 30 fps la mano casi no cambia en 33 ms). Mil cuadros de una persona valen poco más que cien. Lo que el modelo necesita es ver manos **distintas**: tamaños, proporciones, formas de hacer el gesto. Por eso la evaluación (notebook 02) valida con `GroupKFold` por participante: entrena con unas personas y prueba con otras que nunca vio. Con menos de 5 personas esa evaluación es muy inestable.

**Por qué el `--stride 2`.** Se guarda uno de cada dos cuadros detectados. Así cada ráfaga cubre ~2 segundos de movimiento en lugar de 1, con menos duplicados casi idénticos.

## 3. Qué variar (y por qué)

Dentro de cada ráfaga, **mueve la mano despacio**: gírala un poco, acércala y aléjala, desplázala por el cuadro. Entre ráfagas de la misma clase, cambia deliberadamente una de estas condiciones:

| Variable | Cómo variarla | Por qué |
|---|---|---|
| Mano | Al menos 2 ráfagas por clase con cada mano | La normalización espeja la izquierda, pero las manos no son simétricas perfectas y MediaPipe puede confundir la lateralidad |
| Distancia | Cerca (mano grande en pantalla), media, lejos (brazo extendido) | Lejos hay menos píxeles por dedo y los landmarks son más ruidosos |
| Ángulo | Palma de frente, girada 30-45° a cada lado, inclinada arriba/abajo | Los vectores no son invariantes a la rotación; el modelo solo generaliza a ángulos que vio |
| Posición | Centro, esquinas, bordes del cuadro | Distorsión de la lente y recortes parciales en los bordes |
| Luz | Una sesión con buena luz, otra con luz baja o a contraluz | Con poca luz aumenta el temblor (jitter) de los puntos |
| Cámara | Si puedes, una sesión con otra cámara o resolución (16:9 y 4:3) | MediaPipe normaliza `x` entre el ancho e `y` entre el alto: la misma mano da vectores distintos con otra relación de aspecto |
| Fondo y ropa | Fondos con y sin desorden; mangas cortas y largas | Afecta la detección y la calidad de los puntos |

**Una sesión** = mismas condiciones generales (lugar, luz, cámara, día). Si cambias de lugar o de día, usa otra `--session`. La sesión se usa como grupo en el análisis.

## 4. La clase `none` (no la descuides)

`none` es lo que el sistema debe responder cuando **no** hay un gesto. En uso real es la clase más frecuente, y es la que evita acciones accidentales. Captura en `none`:

- Transiciones: pasa lentamente de un gesto a otro durante la ráfaga.
- Mano relajada, a medio cerrar, rascándose, sosteniendo un objeto (taza, celular, pluma).
- Gestos "casi": índice y medio a medio extender, pulgar a medio camino.
- Mano de lado o de canto, saludando, contando con los dedos.

Captura al menos tantos cuadros de `none` como de cualquier otra clase; idealmente el doble.

## 5. Señal de ayuda (`palm_thumb_tucked` y `fist_over_thumb`)

La señal de ayuda (Signal for Help) se hace en dos pasos: palma al frente con el pulgar doblado hacia la palma, y luego cerrar los dedos **atrapando** el pulgar.

- Captura cada paso como clase estática (etiquetas 7 y 8), igual que las demás.
- Cuida la diferencia con `fist` (puño con el pulgar **por fuera**) y con `open_palm` (pulgar extendido): son los "casi positivos" que generan falsas alarmas o, peor, alarmas que no se disparan.
- Haz ráfagas de `fist_over_thumb` con la mano a distintos ángulos: el pulgar queda oculto y MediaPipe tiene que inferirlo, así que ese gesto es el más difícil del conjunto.

El detector de la secuencia completa se evalúa en el notebook 03. Hoy se evalúa con secuencias simuladas; para evaluarlo con datos reales hará falta grabar secuencias continuas (landmarks, no video) con la señal y con actividad normal.

## 6. Control de calidad

Después de cada sesión:

```bash
GESTURELAB_SOURCE=raw jupyter nbconvert --to notebook --execute --inplace ml/notebooks/01_eda.ipynb
```

El notebook 01 muestra el balance de clases por participante, cuadros con landmarks fuera de rango, ráfagas incompletas y cuadros duplicados. Si una clase quedó muy por debajo de la meta, captura más en la siguiente sesión.

## 7. Errores frecuentes

- **Empezar el gesto tarde.** La cuenta regresiva existe para eso: forma el gesto antes de que llegue a cero.
- **Mano fuera de cuadro.** Si la mano se pierde, la ráfaga espera; si pasan 8 s se guarda incompleta y se avisa.
- **Etiqueta equivocada.** Usa `u` inmediatamente para deshacer.
- **Capturar todo con la misma postura.** Es el error más caro: el modelo se ve excelente en la evaluación y falla en cuanto cambias de silla.
