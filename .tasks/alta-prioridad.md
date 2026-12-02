# SPEC: prioridad alta de Bitácora (T1, T2, T3, T4)

Proyecto: /home/quiet/Projects/bitacora (Node >=18.11, sin dependencias, ESM).

## Reglas

- **S0 · Raíz configurable.** `scripts/notes.mjs` exporta `RAIZ` = `path.resolve(process.env.BITACORA_RAIZ)` si existe esa variable; si no, la raíz del repo (como hoy). `DIR_NOTAS = RAIZ/notas`. `scripts/serve.mjs` y `scripts/nota.mjs` usan esas constantes (sin duplicarlas). Así los tests arrancan el servidor sobre un directorio temporal con `BITACORA_RAIZ=<tmp> PORT=<libre> node scripts/serve.mjs`.
- **S1 · Marcar casilla con comprobación (T1).** `POST /api/pendiente` recibe JSON `{ ruta, linea, hecho, texto }`.
  - `texto` (string, obligatorio) es el texto de la tarea tal como lo da el parser: lo que va tras `- [ ] ` / `- [x] `, con `trim()`. Si falta o no es string → 400.
  - Si la línea `linea` (0-based, del archivo real) no existe, no es una casilla, o su texto (trim) ≠ `texto` → 409 y el archivo queda byte a byte igual.
  - Si coincide: cambia solo esa casilla, conserva los finales de línea (CRLF o LF) y responde 200 `{ ok: true, nota }` como hoy.
  - La escritura es atómica: a un temporal en el mismo directorio y `rename` sobre el original.
  - Se mantienen las validaciones actuales: 415 sin `application/json`, 400 con ruta que no case `notas/AAAA-MM-DD/<archivo>.md` (incluye `..`), 404 si la nota no existe.
  - `app.js` envía `texto` en el POST.
- **S2 · Host permitido (T2).** Toda petición (GET o POST, API o estáticos) cuya cabecera `Host` no sea exactamente `127.0.0.1:PUERTO`, `localhost:PUERTO` o `<HOST>:PUERTO` (HOST = variable de entorno, por defecto 127.0.0.1) → 403 (sin cabecera `Host`, Node ya responde 400 antes del handler: vale 400 o 403). Con un Host válido todo funciona como hoy.
- **S3 · Cierre del frontmatter (T4).** El frontmatter empieza con una primera línea exactamente `---` y se cierra con la siguiente línea que sea exactamente `---` (tras normalizar CRLF).
  - Líneas como `----` o `---texto` dentro de la cabecera no la cierran.
  - Frontmatter vacío (`---\n---\n...`) es válido: datos `{}`, el cuerpo empieza en la línea 2.
  - Sin línea de cierre: no hay frontmatter (todo es cuerpo), como hoy.
  - Invariante: para cada tarea que devuelve `parsearNota`, `tarea.linea` es el índice 0-based de esa línea en el texto original (con o sin frontmatter, con LF o CRLF).
- **S4 · Tests (T3).** `pnpm run test` (`"test": "node --test"` en package.json) ejecuta los tests de `test/*.test.mjs` con `node:test` y `node:assert`, sin dependencias, usando directorios temporales (nunca el `notas/` real). Mínimo 15 casos. README.md y AGENTS.md mencionan `pnpm run test`.
