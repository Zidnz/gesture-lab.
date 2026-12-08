# Agente de escritorio de gesture-lab

Controla la computadora con gestos de la mano frente a la webcam: mover el cursor, hacer clic, desplazarte y pasar diapositivas. También detecta la **señal de ayuda** y lanza una alerta **local**. Todo el video se procesa en tu computadora; el agente no usa la red (salvo para descargar una vez el modelo de manos de MediaPipe).

## Cómo funciona

```
cámara -> MediaPipe HandLandmarker (cuadro sin espejar, igual que la web)
       -> normalización del contrato (gesturelab) -> clasificador (reglas o model.json)
       -> suavizado (ventana + histéresis) -> seguridad (armado / desarmado)
       -> perfil (mouse o presentación) -> acciones del sistema (pynput)
       -> en paralelo: detector de la señal de ayuda -> alerta local
```

El código del clasificador, la normalización y el detector de la señal de ayuda es el mismo paquete `gesturelab` de `ml/`, probado contra los casos dorados del contrato.

## Instalación

Requiere Python 3.10 o superior (probado con 3.13 en Linux). Desde la raíz del repositorio:

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS / Linux: source .venv/bin/activate
pip install -r desktop/requirements.txt
```

La primera ejecución descarga el modelo de manos de MediaPipe (~8 MB) a `ml/.cache/models/` (ignorado por Git).

## Uso

```bash
python -m desktop                          # perfil mouse, reglas, con vista previa
python -m desktop --profile presentacion   # perfil de presentación
python -m desktop --dry-run                # simula las acciones: no mueve el mouse ni manda teclas
python -m desktop --classifier model       # usa ml/export/model.json (ver aviso abajo)
python -m desktop --no-preview             # sin ventana
python -m desktop --config mi_config.yaml  # cambia solo las claves que pongas en tu YAML
```

**Empieza siempre con `--dry-run`** para ver en consola qué haría el agente antes de darle el control.

### Seguridad

| Mecanismo | Cómo |
|---|---|
| Inicia desarmado | No hace nada hasta que lo armes |
| Armar / desarmar | Sostén un **puño** 1 segundo (se alterna; hay que soltar el puño para volver a alternar) |
| Desarmado automático | Si la mano desaparece 0.8 s, se desarma y suelta cualquier botón |
| Tecla de pánico | `Ctrl+Alt+X` (global) o `ESC` en la vista previa: desarma y bloquea el rearmado 3 s. Si la tecla global no se puede registrar (Wayland, permisos de macOS), el agente lo avisa en consola al iniciar; con `--no-preview` queda solo `Ctrl+C` |
| Salir | `q` en la vista previa o `Ctrl+C` en la terminal |

### Perfil `mouse`

| Gesto | Acción |
|---|---|
| `point` (solo índice) | Mueve el cursor con la punta del índice. Una **zona activa** (rectángulo en la vista previa) se estira a toda la pantalla, y un **filtro One Euro** quita el temblor sin agregar retraso al moverse rápido |
| `pinch` (pulgar e índice juntos) | Clic izquierdo (uno por pinza) |
| `peace` + subir o bajar la mano | Desplazamiento vertical |

### Perfil `presentacion`

| Gesto | Acción |
|---|---|
| Deslizar la mano a la derecha / izquierda | Diapositiva siguiente / anterior. Se detecta por la **velocidad horizontal de la muñeca** con histéresis: dispara cuando la muñeca recorre más de 1.4 anchos de cuadro por segundo y no vuelve a disparar hasta que la mano casi se detiene |
| `open_palm` quieta 1.5 s | Tecla `b` (pantalla en negro en PowerPoint, Keynote y Google Slides) |

`p` en la vista previa cambia de perfil (y desarma).

### Señal de ayuda

Palma al frente con el pulgar doblado y, después, cerrar los dedos sobre el pulgar. Está activa **aunque el agente esté desarmado**. Al detectarla:

- escribe una línea en `~/.gesture-lab/alertas.log`,
- suena la campana de la terminal,
- muestra una notificación del sistema (`notify-send`, `osascript` o PowerShell, según el sistema).

**Nada se envía a la red ni a otra persona.** Es un prototipo académico, no un dispositivo de seguridad: no lo uses como único medio para pedir ayuda. El umbral y la regla (paso 2 acepta `fist_over_thumb` o `fist`) se eligieron en `ml/notebooks/03_senal_de_ayuda.ipynb` con el criterio de que una alarma perdida es peor que una falsa; se cambian en `config.yaml`.

### Clasificador: reglas o modelo

Por defecto se usan **reglas geométricas** (no necesitan entrenamiento). `--classifier model` carga `ml/export/model.json`; **mientras ese modelo esté entrenado con datos sintéticos, las reglas son más confiables** (ver la prueba con manos reales en `ml/notebooks/02_modelado.ipynb`). Después de capturar tus datos y reentrenar (`ml/README.md`), el modelo es la opción recomendada.

## Permisos por sistema

| Sistema | Cámara | Controlar mouse y teclado | Tecla de pánico global |
|---|---|---|---|
| **Windows 10/11** | Configuración > Privacidad y seguridad > Cámara > "Permitir que las aplicaciones de escritorio accedan a la cámara" | Sin permisos extra. No puede controlar ventanas que corren como administrador salvo que el agente también corra así | Sin permisos extra |
| **macOS** | Ajustes del Sistema > Privacidad y seguridad > **Cámara**: habilitar la app de terminal (Terminal, iTerm, VS Code) | Privacidad y seguridad > **Accesibilidad**: habilitar la app de terminal | Privacidad y seguridad > **Monitoreo de entrada**: habilitar la app de terminal. Reinicia la terminal después de conceder permisos |
| **Linux (X11)** | El usuario debe poder leer `/dev/video0` (grupo `video`) | Funciona con la sesión X11 | Funciona con la sesión X11 |
| **Linux (Wayland)** | Igual que X11 | **Limitado**: Wayland no deja que una app mueva el cursor de otras. Usa una sesión X11 (o XWayland) | Igual: puede no funcionar; usa `ESC` en la vista previa |

Para las notificaciones en Linux se usa `notify-send` (paquete `libnotify-bin` o `libnotify`).

## Configuración

Todo está en [`config.yaml`](config.yaml): gestos de cada acción, zona activa, parámetros del filtro One Euro, velocidades de deslizamiento, tiempos de armado y desarmado, tecla de pánico, umbral de la señal de ayuda y ruta del registro. Un YAML propio con `--config` solo necesita las claves que cambias.

## Pruebas

```bash
python -m pytest desktop/tests
```

Las pruebas usan **acciones simuladas** (`SimulatedBackend`) y landmarks sintéticos: nunca mueven el mouse real. Cubren armado y desarmado, la carrera entre la tecla de pánico (otro hilo) y el armado, desarmado por mano perdida, pánico con bloqueo, movimiento y clic, scroll, deslizamientos con histéresis, pausa, la señal de ayuda con el agente desarmado, y recorridos completos landmarks -> reglas o model.json -> acciones.

## Limitaciones

- **No se probó con una cámara real** en el entorno de desarrollo (no tenía cámara). Se verificó el bucle completo con un archivo de video y una pantalla virtual, y el detector de MediaPipe con imágenes públicas.
- Una sola mano a la vez (la de mayor confianza).
- El puño arma y desarma; si en tu uso el puño es frecuente, cambia `safety.arm_gesture` o `arm_hold_ms`.
- Los parámetros (filtro, velocidades, zona activa) son valores iniciales razonables, no ajustados con usuarios reales.
