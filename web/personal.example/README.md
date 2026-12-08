# Contenido personal (ejemplo)

Copia esta carpeta a `web/public/personal/` (ignorada por Git) y renombra `config.example.json` a `config.json`:

```bash
mkdir -p web/public/personal/fotos
cp web/personal.example/config.example.json web/public/personal/config.json
cp ~/mis-fotos/*.jpg web/public/personal/fotos/
```

Campos de `config.json`:

| Campo | Qué es |
|---|---|
| `herName` | Nombre para el saludo del inicio ("Hola, ..."). |
| `fromName` | Quién firma; aparece en el inicio y como firma si no hay `letter.signature`. |
| `startDate` | Fecha de inicio `AAAA-MM-DD`; alimenta el contador de tiempo juntos. |
| `letter.title`, `letter.body`, `letter.signature` | La carta del mensaje secreto. `\n\n` separa párrafos. |
| `photos` | Rutas relativas a `personal/` (p. ej. `fotos/01.jpg`). Se usan en el portal y en el corazón 3D. |
| `secretSequence` | 2 a 5 gestos que abren la carta. Valores válidos: `open_palm`, `fist`, `point`, `pinch`, `peace`, `thumbs_up`. |
| `secretHint` | Pista opcional (botón "Pista"). |

Si `personal/config.json` no existe, la app usa lo que se haya guardado en el navegador con "Cargar recuerdos" y, si no hay nada, un contenido de demostración neutro.
