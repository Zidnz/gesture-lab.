# Arquitectura de gesture-lab

Este documento es el **contrato** entre los módulos. Si un módulo necesita cambiarlo, el cambio se discute y se hace en `main`, no en una rama de trabajo.

## Módulos

```
gesture-lab/
├── contracts/            Contrato compartido (fuente de verdad)
│   ├── gestures.json         Etiquetas de gestos y su significado
│   ├── model.schema.json     Formato del modelo exportado (Python -> navegador)
│   ├── normalize.py          Implementación de REFERENCIA de la normalización
│   └── fixtures/             Casos dorados: entrada -> salida esperada
├── design/tokens.css     Sistema de diseño (colores, tipografía, espacios)
├── web/                  App web (Vite + TypeScript + MediaPipe Tasks Vision)
├── ml/                   Dataset propio, entrenamiento, evaluación, exportación
├── desktop/              Agente Python local que controla la PC con gestos
└── fall/                 Fase 2: detección de caídas con pose de cuerpo completo
```

## Flujo de datos

```
cámara -> MediaPipe HandLandmarker -> 21 landmarks (x, y, z) + lateralidad
       -> normalize() -> vector de 63 floats
       -> Classifier (interfaz única)
            ├── RuleClassifier     (reglas geométricas, funciona sin entrenar)
            └── ModelClassifier    (modelo propio exportado desde ml/)
       -> suavizado temporal (ventana + histéresis)
       -> eventos de gesto -> experiencias / acciones
```

La interfaz `Classifier` es la misma en web (TypeScript) y en desktop (Python): recibe landmarks y devuelve `{label, confidence}` con una etiqueta de `contracts/gestures.json`.

## Normalización (contrato crítico)

Entrada: 21 landmarks en coordenadas de imagen normalizadas por MediaPipe (`x`, `y` en [0,1], `z` relativo), la lateralidad (`"Left"` o `"Right"`, tal como la reporta MediaPipe) y `aspect` = ancho / alto del cuadro que procesó MediaPipe.

0. Corregir aspecto (contrato v2): multiplicar `x` y `z` por `aspect`. MediaPipe mide `x` en anchos e `y` en altos; sin esto, la misma mano produce vectores distintos en una cámara 16:9 y en una 4:3, y un modelo entrenado con una resolución falla con otra.
1. Trasladar: restar la muñeca (landmark 0) a todos los puntos.
2. Espejar: si la lateralidad es `"Left"`, multiplicar `x` por -1, para que ambas manos compartan el mismo espacio.
3. Escalar: dividir entre la distancia 3D de la muñeca (0) al nudillo medio (9). Si esa distancia es < 1e-6, devolver un vector de ceros.
4. Aplanar en orden `[x0, y0, z0, x1, y1, z1, ..., x20, y20, z20]`: 63 floats.

`contracts/normalize.py` es la referencia. Las implementaciones en TypeScript y en Python deben pasar **todos** los casos de `contracts/fixtures/normalize_cases.json` con tolerancia 1e-6. Los casos incluyen `aspect` 1, 16/9 y 4/3.

## Modelo exportado

`ml/` exporta `model.json` según `contracts/model.schema.json`: escalador estándar + capas densas (MLP). La web lo carga e infiere en TypeScript puro, sin dependencias. Desktop lo carga con NumPy. Ambos deben reproducir las predicciones de `contracts/fixtures/model_cases.json` sobre `contracts/fixtures/model_fixture.json` (copias de `ml/export/`, entrenadas con datos sintéticos: son fixtures de prueba, no un modelo para usar).

## Contenido personal

Las fotos del regalo se publican con la página en `web/public/personal/` (`config.json` + `fotos/`), por decisión del autor; el repositorio es público, así que cualquiera puede verlas. Nombre, carta y secuencia secreta se escriben en el navegador ("Cargar recuerdos", guardado en IndexedDB) y no se suben: si hay archivo publicado y datos en el navegador, los textos del navegador mandan y las fotos publicadas se usan salvo que se elijan otras ahí.

## Ética y alcance

- Los gestos los inicia la persona usuaria; no hay vigilancia pasiva de terceros.
- No se detecta "abuso" ni se evalúa autonomía funcional: no hay datos válidos ni validación clínica.
- La detección de caídas es un prototipo académico, no un dispositivo médico.
- Todo el procesamiento de video ocurre en el dispositivo; nada se envía a servidores.

## Reglas de trabajo

- Una rama por agente: `agent/web`, `agent/ml`, `agent/fall`.
- Commits pequeños y frecuentes, en español, con autoría `Omar Gutierrez <144751297+Zidnz@users.noreply.github.com>` y **sin** líneas de coautoría.
- Cada rama mantiene `PROGRESS.md` en su carpeta: hecho, siguiente paso, decisiones y su porqué.
- Interfaces sin emojis.
