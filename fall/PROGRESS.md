# PROGRESS: fall/ (detección de caídas, fase 2)

## Hecho
- Estructura de `fall/` (paquete `falldet`, scripts, notebooks, tests).
- Revisión del UR Fall Detection Dataset: 30 caídas + 40 actividades cotidianas (ADL), licencia CC BY-NC-SA 4.0 (académico, no comercial).
- Descarga y extracción de pose (`scripts/extract_pose.py`).

## En curso
- M1: ejecutar la extracción de las 70 secuencias.

## Siguiente
- M2: features por ventana + baseline de umbrales.

## Decisiones y su porqué
- **Videos de vista previa `cam0.mp4` en lugar de los zip RGB**: ~90 MB en total contra ~4.2 GB. Contienen el RGB a 320x240 (mitad derecha). Menos resolución, pero suficiente para MediaPipe tras escalar x2.
- **Solo cámara 0 (frontal)**: las ADL solo existen en cam0; usar cam1 (techo) en caídas crearía un atajo (la cámara delataría la clase).
- **MediaPipe lite, modo VIDEO, confianza 0.3, 15 fps, imagen x2**: en `fall-01` con confianza 0.5 la persona se pierde al quedar acostada (67/80 cuadros detectados); con 0.2-0.3 se recupera casi todo (79/80). El modelo full no mejoró en esa prueba y es más lento.
- **No se versionan keypoints, features ni modelos entrenados**: son derivados de un dataset CC BY-NC-SA; ante la duda, se regeneran con los scripts (unos minutos).
