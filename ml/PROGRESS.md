# Progreso de ml/ y desktop/

## Hecho
- **M1** Paquete `gesturelab`: normalización idéntica al contrato (probada contra `contracts/fixtures/normalize_cases.json` con tolerancia 1e-6 y contra la implementación de referencia con 200 entradas aleatorias), carga/guardado del dataset, generador de manos sintéticas para las 9 etiquetas de `contracts/gestures.json` y 29 pruebas.

## En curso
- M2: script de captura con webcam y protocolo de captura.

## Siguiente
- M3 notebooks 01 y 02, `train.py`, `export.py`, `model.json`.
- M4 notebook 03 (señal de ayuda). M5 agente de escritorio. M6 READMEs.

## Decisiones y su porqué
- **Se guardan landmarks crudos, no normalizados.** Si la normalización cambia, no hay que recapturar.
- **Normalización vectorizada** (`normalize_batch`) además de la versión de un ejemplo: miles de cuadros en milisegundos; ambas se prueban contra los fixtures.
- **Generador sintético con estructura de grupos realista**: personas (proporciones, sesgos de flexión y pulgar, mano dominante, ruido) y sesiones (distancia, luz, relación de aspecto) y ráfagas con cuadros casi idénticos. Sin esa estructura no se podría demostrar la fuga de información de un split aleatorio por cuadro.
- **La clase "none" es heterogénea a propósito** (transiciones entre gestos, mano relajada, poses intermedias): en uso real, "none" es todo lo que no es gesto.
- **Se simula la relación de aspecto de la cámara**: MediaPipe normaliza x entre el ancho e y entre el alto, y el contrato de normalización no lo corrige. Con cámaras 16:9 y 4:3 la misma mano produce vectores distintos. Ver "Observaciones al contrato".

## Observaciones al contrato (no se modificó contracts/)
- La normalización no corrige la relación de aspecto del cuadro (x/ancho, y/alto). Opción: multiplicar x por ancho/alto antes de normalizar. Mientras tanto, el dataset debe incluir capturas con las resoluciones que se usarán.
