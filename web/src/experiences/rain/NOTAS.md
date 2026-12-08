# Lluvia de frases — notas

- Ruta esperada: `lluvia`. Módulo `./rainExperience` (clase `RainExperience`); `./meta` exporta `RAIN_META` (id, título, leyenda) para `lazyExperience`.
- Física pura en `rainWorld.ts` (sin DOM, probada en `tests/rain.test.ts`): pool fijo (64 objetos, 32 con movimiento reducido), nunca crea objetos por cuadro; `dt` acotado a 50 ms.
- Canasta = palma abierta (centro de muñeca + nudillos; ancho = 2.4 x distancia entre nudillos de índice y meñique, 90–360 px). Atrapa en una franja alrededor de la palma. Tras dejar la mano abierta la canasta sigue 900 ms a esa mano, para que el puño la abra sin que se caiga lo atrapado.
- Puño (flanco) abre la canasta: cada frase se lee en grande (cola, 5.2 s cada una, clic para pasar). Señalar revienta la cápsula bajo la punta del índice y también muestra su frase. Paz cambia el clima: pétalos, nieve de corazones, estrellas fugaces.
- Frases: `personal.phrases`, o `DEFAULT_PHRASES` si está vacío (`pickPhrase` evita repetir la anterior).
- Respaldo sin manos: el mouse/dedo mueve una canasta; clic/toque sobre una cápsula la revienta; botones Abrir canasta, Cambiar clima y Colección.
- Colores: se leen de las variables CSS del tema (`--accent`, `--accent-2`, `--accent-3`, `--text`) al montar; sprites pre-renderizados una vez. CSS propio en `rain.css` (importado por el módulo).
- `prefers-reduced-motion`: menos objetos, caída más lenta, sin giro ni vaivén, frase sin animación.
