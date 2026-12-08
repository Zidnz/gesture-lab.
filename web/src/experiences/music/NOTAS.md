# Música con las manos — notas

- Ruta esperada: `musica`. Módulo `./musicExperience` (clase `MusicExperience`); `./meta` exporta `MUSIC_META` para `lazyExperience`.
- Selector Theremín / YouTube arriba al centro; el modo elegido se recuerda en `sessionStorage` (`gl-music-mode`). Cada modo monta y libera lo suyo al cambiar.

## Theremín
- Mano derecha en pantalla (o la única) = nota: altura cuantizada a Do mayor pentatónica, Do 4 a Do 6 (11 notas), con histéresis para que no tiemble en la frontera. Apertura de la mano (puntas a muñeca / tamaño de palma) = volumen. La otra mano: altura = brillo (pasabajos 350 Hz–7 kHz), apertura = eco.
- Web Audio sin archivos: triángulo + seno una octava arriba, vibrato, portamento corto, filtro, reverberación por convolución con respuesta al impulso generada, compresor. El audio solo empieza con el botón "Activar sonido" (autoplay). Se cierra el `AudioContext` al salir.
- Respaldo: arrastrar con mouse/dedo toca (vertical = nota, horizontal = brillo).

## YouTube
- Links de `personal.youtube`. `youtube.ts` reconoce youtu.be, watch?v=, shorts, embed, live, m./music., playlist?list= e IDs sueltos; ignora mixes `RD...` y dominios ajenos. Videos sueltos consecutivos se agrupan en una lista del reproductor.
- La IFrame API se carga solo al entrar a este modo, con tiempo límite. Sin links: tarjeta que manda a "Cargar recuerdos". Si YouTube no carga o un video no permite insertarse: mensaje claro y salta al siguiente (se detiene si fallan todos). El theremín sigue disponible.
- Lista lateral con todas las canciones ("Canción N" hasta que el reproductor da el título del video que suena) y botones para elegir; también anterior, reproducir/pausar, siguiente, volumen y me gusta.
- Gestos (`gestureControls.ts`, probado en `tests/music.test.ts`): paz = reproducir/pausar (flanco, 900 ms de espera); deslizar rápido a la derecha/izquierda (>=20% del ancho en 450 ms, más horizontal que vertical) = siguiente/anterior; mano abierta quieta 450 ms y luego subir/bajar = volumen; pulgar arriba = me gusta (corazón animado; la API de YouTube no permite dar "me gusta" de verdad).
- No verificado aquí: reproducción real. En el sandbox la API cargó y el reproductor respondió con error 2 (probablemente la red del sandbox); la experiencia mostró el mensaje y siguió funcionando.
