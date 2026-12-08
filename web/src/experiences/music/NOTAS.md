# Música con las manos — notas

- Ruta esperada: `musica`. Módulo `./musicExperience` (clase `MusicExperience`); `./meta` exporta `MUSIC_META` para `lazyExperience`.
- Selector Piano / Nuestras canciones arriba al centro; el modo elegido se recuerda en `sessionStorage` (`gl-music-mode`). Cada modo monta y libera lo suyo al cambiar.

## Piano en el aire (reemplaza al theremín)
- Teclas en pantalla abajo: una octava y media, Do 4 a Fa 5 (11 blancas, 7 negras). `piano.ts` (puro, probado): geometría, `hitKey` (negras primero) y `PressDetector`: cada punta de dedo (landmarks 4, 8, 12, 16, 20 de cada mano) que entra bajando a una tecla (>= 0.25 alturas de pantalla por segundo) la toca una vez, con fuerza según la velocidad; se rearma al subir por encima del teclado; deslizarse a otra tecla hace glissando.
- Sonido (`pianoSynth.ts`): por nota, triángulo + armónicos en seno con envolvente (ataque 6 ms, caída exponencial más corta en los agudos), pasabajos que se abre con la fuerza, reverberación por convolución y compresor. El audio empieza con "Activar sonido" (también se puede pulsar con el cursor de mano) o al tocar una tecla con el mouse.
- Las teclas se iluminan y un pingüino (variantes que rotan) salta sobre la tecla que suena; sin saltos con reduced-motion.
- Las teclas no son botones, así que el cursor de mano no las "clica" por permanencia.

## Nuestras canciones (Spotify)
- Ya no hay video: se usa el reproductor compacto de Spotify (Spotify iFrame API, `https://open.spotify.com/embed/iframe-api/v1`, altura 152) dentro de una interfaz propia: tocadiscos con vinilo que gira y brazo que baja mientras suena, pingüino DJ con audífonos que se mece al ritmo (clase `is-playing` según el evento `playback_update`), lista de canciones a un lado y fondo lila. El API se carga solo al entrar a este modo (`spotifyApi.ts`, con tiempo límite); si falla, mensaje claro y el piano sigue disponible.
- Fuente: `personal.spotify` (links `open.spotify.com/track/ID` con o sin `?si=`, con o sin `/intl-xx/`, o `spotify:track:ID`; `spotify.ts`, probado en `tests/music.test.ts`). Títulos: `personal.songTitles` en el mismo orden; si falta, "Canción N". Ambos campos están en "Cargar recuerdos". Sin links: tarjeta que explica cómo agregarlos.
- Gestos (`gestureControls.ts`): paz = reproducir/pausar (`togglePlay`); deslizar a la derecha/izquierda = siguiente/anterior (`loadUri` + `play`); pulgar arriba = corazón animado y el pingüino baila. Botones equivalentes. El volumen con la mano abierta no aplica: el embed de Spotify no deja cambiar el volumen desde fuera.
- Al terminar una canción pasa sola a la siguiente.
- Limitación honesta: sin sesión de Spotify iniciada en ese navegador, el embed reproduce solo vistas previas de 30 s; con sesión iniciada (en open.spotify.com, mismo navegador) reproduce las canciones completas. Conviene iniciar sesión antes de enseñarlo.
- Verificado aquí: el API cargó y el reproductor mostró la canción en el sandbox; la reproducción con audio no se pudo comprobar.
