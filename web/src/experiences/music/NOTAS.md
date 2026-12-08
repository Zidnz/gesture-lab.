# Música con las manos — notas

- Ruta esperada: `musica`. Módulo `./musicExperience` (clase `MusicExperience`); `./meta` exporta `MUSIC_META` para `lazyExperience`.
- Selector Piano / Nuestras canciones arriba al centro; el modo elegido se recuerda en `sessionStorage` (`gl-music-mode`). Cada modo monta y libera lo suyo al cambiar.

## Piano en el aire (reemplaza al theremín)
- Teclas en pantalla abajo: una octava y media, Do 4 a Fa 5 (11 blancas, 7 negras). `piano.ts` (puro, probado): geometría, `hitKey` (negras primero) y `PressDetector`: cada punta de dedo (landmarks 4, 8, 12, 16, 20 de cada mano) que entra bajando a una tecla (>= 0.25 alturas de pantalla por segundo) la toca una vez, con fuerza según la velocidad; se rearma al subir por encima del teclado; deslizarse a otra tecla hace glissando.
- Sonido (`pianoSynth.ts`): por nota, triángulo + armónicos en seno con envolvente (ataque 6 ms, caída exponencial más corta en los agudos), pasabajos que se abre con la fuerza, reverberación por convolución y compresor. El audio empieza con "Activar sonido" (también se puede pulsar con el cursor de mano) o al tocar una tecla con el mouse.
- Las teclas se iluminan y un pingüino (variantes que rotan) salta sobre la tecla que suena; sin saltos con reduced-motion.
- Las teclas no son botones, así que el cursor de mano no las "clica" por permanencia.

## Nuestras canciones (tocadiscos)
- Se pone la canción como en un tocadiscos real (`spotifyMode.ts`). Arriba el tocadiscos (plato, brazo, perilla que se enciende) con el pingüino DJ; abajo un estante de vinilos: cada canción es una portada.
- Portadas y títulos: oEmbed público de Spotify en el navegador (`covers.ts`, `https://open.spotify.com/oembed?url=...`, tiempo límite 6 s, caché en memoria). Si falla, portada generada con degradado lila y el título de `personal.songTitles` o "Canción N". Un título propio en `songTitles` gana sobre el del oEmbed. Verificado aquí: el oEmbed respondió (CORS abierto) y cargaron las 7 portadas.
- Hojear: deslizar la mano (derecha = siguiente), flechas en pantalla o flechas del teclado con el estante enfocado. El vinilo elegido sube, se ilumina y su disco asoma de la funda.
- Poner: pellizcar el vinilo (etiqueta `pinch` o pulgar e índice juntos, `isPinchPose`) y arrastrarlo; el plato brilla al pasar encima; al soltar, el disco cae girando, baja el brazo y suena (`loadUri` + `play`). También con mouse (arrastrar y soltar), con el botón "Poner" o con Enter. Paz = pausa/reproduce (si el plato está vacío, pone el vinilo elegido). Quitar: arrastrar el disco fuera del plato o botón "Quitar".
- Lógica pura y probada en `vinylDeck.ts` (`tests/vinylDeck.test.ts`): `parseOEmbed`, `resolveDrop`/`overPlatter` y `PinchDrag` (histéresis: agarra a los 2 cuadros, suelta a los 4 sin pellizco para tolerar parpadeos del clasificador).
- Reproductor compacto de Spotify (iFrame API, altura 80) visible debajo, como exige Spotify. Si se le da play desde el propio reproductor, el disco aparece en el plato. Al terminar una canción se pone sola la siguiente.
- Limitación honesta: sin sesión de Spotify en ese navegador solo suenan vistas previas de 30 s; conviene iniciar sesión en open.spotify.com antes. El navegador puede bloquear el primer play iniciado solo con gestos (sin clic previo): si no suena, un clic en "Poner" o en el reproductor lo desbloquea.
