# Música con las manos — notas

- Ruta esperada: `musica`. Módulo `./musicExperience` (clase `MusicExperience`); `./meta` exporta `MUSIC_META` para `lazyExperience`.
- Selector Theremín / Nuestras canciones arriba al centro; el modo elegido se recuerda en `sessionStorage` (`gl-music-mode`). Cada modo monta y libera lo suyo al cambiar.

## Theremín
- Mano derecha en pantalla (o la única) = nota: altura cuantizada a Do mayor pentatónica, Do 4 a Do 6 (11 notas), con histéresis para que no tiemble en la frontera. Apertura de la mano (puntas a muñeca / tamaño de palma) = volumen. La otra mano: altura = brillo (pasabajos 350 Hz–7 kHz), apertura = eco.
- Web Audio sin archivos: triángulo + seno una octava arriba, vibrato, portamento corto, filtro, reverberación por convolución con respuesta al impulso generada, compresor. El audio solo empieza con el botón "Activar sonido" (autoplay). Se cierra el `AudioContext` al salir.
- Respaldo: arrastrar con mouse/dedo toca (vertical = nota, horizontal = brillo).

## Nuestras canciones (Spotify)
- Ya no hay video: se usa el reproductor compacto de Spotify (Spotify iFrame API, `https://open.spotify.com/embed/iframe-api/v1`, altura 152) dentro de una interfaz propia: tocadiscos con vinilo que gira y brazo que baja mientras suena, pingüino DJ con audífonos que se mece al ritmo (clase `is-playing` según el evento `playback_update`), lista de canciones a un lado y fondo lila. El API se carga solo al entrar a este modo (`spotifyApi.ts`, con tiempo límite); si falla, mensaje claro y el theremín sigue disponible.
- Fuente: `personal.spotify` (links `open.spotify.com/track/ID` con o sin `?si=`, con o sin `/intl-xx/`, o `spotify:track:ID`; `spotify.ts`, probado en `tests/music.test.ts`). Títulos: `personal.songTitles` en el mismo orden; si falta, "Canción N". Ambos campos están en "Cargar recuerdos". Sin links: tarjeta que explica cómo agregarlos.
- Gestos (`gestureControls.ts`): paz = reproducir/pausar (`togglePlay`); deslizar a la derecha/izquierda = siguiente/anterior (`loadUri` + `play`); pulgar arriba = corazón animado y el pingüino baila. Botones equivalentes. El volumen con la mano abierta no aplica: el embed de Spotify no deja cambiar el volumen desde fuera.
- Al terminar una canción pasa sola a la siguiente.
- Limitación honesta: sin sesión de Spotify iniciada en ese navegador, el embed reproduce solo vistas previas de 30 s; con sesión iniciada (en open.spotify.com, mismo navegador) reproduce las canciones completas. Conviene iniciar sesión antes de enseñarlo.
- Verificado aquí: el API cargó y el reproductor mostró la canción en el sandbox; la reproducción con audio no se pudo comprobar.
