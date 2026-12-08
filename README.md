# gesture-lab

Reconocimiento de gestos con visión por computadora, de punta a punta: desde la cámara hasta un pipeline para capturar un dataset propio, entrenar y evaluar un clasificador. Los resultados publicados hoy salen de datos sintéticos y de un dataset público de caídas; el pipeline está listo para reentrenarse con capturas reales.

| Módulo | Qué hace | Estado |
|---|---|---|
| `web/` | Motor de gestos en el navegador y experiencias interactivas: dibujar en el aire, portal con fotos, objeto 3D controlado con las manos, mensaje que se desbloquea con gestos | Listo: [demo en vivo](https://zidnz.github.io/gesture-lab./) |
| `ml/` | Captura de dataset propio, entrenamiento y evaluación de un clasificador, detección de la señal de ayuda, exportación del modelo al navegador | En construcción |
| `desktop/` | Agente local que controla la PC con gestos | En construcción |
| `fall/` | Fase 2: detección de caídas con pose de cuerpo completo | En construcción |

La arquitectura y el contrato entre módulos están en [ARCHITECTURE.md](ARCHITECTURE.md).

Todo el video se procesa en el dispositivo. Ningún cuadro de cámara sale de tu computadora.
