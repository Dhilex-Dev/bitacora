# Bitácora

Una app local para revisar al final del día lo que hicieron tus agentes de código.
Cada agente deja una nota en Markdown al terminar su sesión; tú abres Bitácora y
ves qué se hizo, qué quedó pendiente y qué está bloqueado.

![Bitácora: notas del día en una línea de tiempo](docs/captura.png)

## Qué hace

- **Hoy**: las notas del día en una línea de tiempo por hora, con el estado de
  cada una (hecho, en curso, bloqueado).
- **Pendientes**: todas las casillas `- [ ]` abiertas de todos los días. Al pulsar
  una fila se abre su nota; al marcar la casilla se escribe `- [x]` en el `.md` y
  aparece un aviso con **Deshacer**. También lista, en solo lectura, las tareas
  abiertas y en curso de los `TODO.md` de proyectos (`- [ ]` y `- [~]`).
- **Completados**: el historial de casillas marcadas. Desmarcar una la devuelve a
  Pendientes.
- **Todo**: todas las notas, de la más reciente a la más antigua, con filtro por día.

En todas las vistas: búsqueda en vivo (`/` para buscar, `Esc` para limpiar),
filtros por agente y por proyecto, y tema claro u oscuro según tu sistema. En Hoy,
**Copiar resumen** copia el resumen del día al portapapeles. Las notas con el
formato incorrecto muestran un aviso.

### Tareas de los proyectos

En **Pendientes**, Bitácora lee el `TODO.md` de cada proyecto inmediato en
`~/Projects` y muestra sus tareas abiertas (`- [ ]`) y en curso (`- [~]`) como solo
lectura: no se marcan desde la app ni se atribuyen a un agente, pero participan en
la búsqueda, el filtro de proyecto y el contador. Ignora los `TODO.md` dentro de
bloques de código y no sigue enlaces simbólicos.

La raíz se puede cambiar con la variable `BITACORA_PROYECTOS`, siempre con una ruta
absoluta:

```sh
BITACORA_PROYECTOS=/ruta/a/mis/proyectos pnpm run dev
```

Si la raíz o un `TODO.md` no existen, la app sigue mostrando las notas con
normalidad. En modo estático no hay endpoint de proyectos: las tareas de los
`TODO.md` solo aparecen con el servidor local.

## Requisitos

- Node 22.13.0 o superior (`pnpm run bots` y los tests usan `node:sqlite`, disponible sin flag experimental desde Node 22.13.0).
- pnpm (o cualquier gestor: no hay dependencias que instalar).

## Arrancar

```sh
git clone https://github.com/Dhilex-Dev/bitacora.git
cd bitacora
pnpm run dev
```

Abre <http://127.0.0.1:4321>. El servidor relee las notas en cada carga: una nota
nueva aparece al recargar la página.

## Tests

```sh
pnpm run test   # ejecuta los tests de tests/*.test.mjs con node:test
```

## Tus datos se quedan en tu máquina

- **Sin dependencias**: solo Node y sus módulos estándar.
- **Sin peticiones externas**: las fuentes vienen en `web/fonts/`. La app solo habla
  con su propio servidor. Los enlaces dentro de tus notas se abren solo si haces
  clic en ellos.
- **Sin telemetría ni cuentas.**
- **Solo en tu equipo**: el servidor escucha en `127.0.0.1` por defecto (se puede
  cambiar con la variable `HOST`).
- **Escritura mínima**: el servidor solo escribe al marcar o desmarcar una
  casilla, y solo en archivos `.md` dentro de `notas/`. Rechaza esas escrituras si
  vienen de otra web.
- **Tus notas no se suben a git**: `notas/` está en `.gitignore`.

## Conectar a tu agente

Bitácora no habla con ningún agente: lee los archivos que ellos escriben. Para que
tu agente deje notas, explícale el formato de esta sección (o pónselo en tu propio
`AGENTS.md`/`CLAUDE.md`, que no se suben al repo). Funciona con cualquier agente que pueda ejecutar un comando o
crear un archivo (Claude Code, opencode, Cline…).

La forma más sencilla es el CLI incluido, que crea el archivo con la fecha y la
hora actuales y nunca sobrescribe:

```sh
pnpm run nota -- --agente opencode --tarea "arreglar login" \
  --proyecto mi-proyecto --hecho "Migré la sesión a cookies" \
  --pendiente "Añadir tests"
```

Para marcar un pendiente como hecho desde el CLI, usa el prefijo `[x] `: `--pendiente "[x] tarea hecha"`.

`pnpm run nota -- --help` muestra todas las opciones.

## Notas automáticas de los bots

`pnpm run bots` lee los encargos terminados de los bots desde la base de datos
local de OpenBot (`~/.config/OpenBot/openbot.db`, solo lectura) y crea una nota
por encargo en `notas/AAAA-MM-DD/`. Si esa BD no existe, usa la de opencode
(`~/.local/share/opencode/opencode.db`) como compatibilidad. Guarda qué mensajes
ya procesó en `~/.local/state/bitacora/bots.json` para no duplicarlos.

```sh
pnpm run bots                 # procesa encargos nuevos
pnpm run bots -- --dry-run    # muestra qué escribiría, sin tocar nada
pnpm run bots -- --desde 2026-11-01
```

Variables opcionales: `BITACORA_OPENBOT_DB` o `BITACORA_OPENCODE_DB` para elegir la
BD, y `BITACORA_ESTADO_DIR` para el directorio del estado.

### Ejecutarlo cada hora

`pnpm run programar -- instalar` configura la ejecución automática de
`pnpm run bots` cada hora en tu sistema (systemd en Linux, launchd en macOS,
schtasks en Windows, o cron en otros). También puedes usar `npm run programar -- instalar`
o `node scripts/programar.mjs instalar`.

```sh
pnpm run programar -- mostrar        # ver qué se va a crear, sin tocar nada
pnpm run programar -- instalar       # instalar y activar
pnpm run programar -- desinstalar    # desactivar y borrar
```

Opciones útiles:

- `--node <ruta>`: usa otra ruta de Node (útil con mise o nvm, cuya ruta puede cambiar de versión).
- `--cron`: fuerza una línea de cron en cualquier plataforma. Con cron, `instalar` no toca el crontab: imprime la línea y cómo añadirla con `crontab -e`.

## Resúmenes (día, semana, mes)

`pnpm run resumen -- <subcomando>` junta las notas, señala lo que falta y guarda
los resúmenes generados en `resumenes/` (local, no se commitea). No llama a ningún
LLM.

```sh
pnpm run resumen -- material dia [AAAA-MM-DD]          # notas de un día (hoy por defecto)
pnpm run resumen -- material semana [AAAA-Www]         # resúmenes diarios de la semana (semana ISO anterior por defecto)
pnpm run resumen -- material mes [AAAA-MM]             # resúmenes semanales del mes (mes anterior por defecto)
pnpm run resumen -- faltan                             # resúmenes que faltan
pnpm run resumen -- contexto                           # contexto para empezar el día
printf '...' | pnpm run resumen -- guardar dia 2026-11-01  # guarda un resumen desde stdin
pnpm run resumen -- archivar [AAAA-MM] [--dry-run]    # archiva notas de un mes ya resumido
```

## Formato de una nota

Ruta: `notas/AAAA-MM-DD/HHMM-<agente>.md`, por ejemplo
`notas/2026-11-01/1812-opencode.md`.

```md
---
fecha: 2026-11-01
hora: 18:12
agente: opencode
tarea: arreglar login con cookies
estado: hecho
proyecto: mi-proyecto
---

## Hecho
- Migré la sesión a cookies httpOnly.

## Pendiente
- [ ] Añadir tests del refresh token.
- [x] Borrar `/auth/legacy`.

## Notas
Contexto que no se deduce del diff.
```

- `estado`: `hecho`, `en-curso` o `bloqueado`.
- `proyecto`: opcional.
- En `## Pendiente`, `- [ ]` es una tarea abierta y `- [x]` una hecha.

## La nota de bienvenida

El repo incluye `notas/2026-11-10/0900-bitacora.md` para que la app no arranque
vacía. Su tarea pendiente es para tu agente: crear su primera nota. Cuando ya no
la necesites, borra la carpeta `notas/2026-11-10/`.

## Modo estático

Si prefieres servirla con otro servidor (nginx, `python3 -m http.server`, GitHub
Pages):

```sh
pnpm run index   # genera notas/index.json
```

La app usa ese índice cuando no encuentra el servidor de Bitácora. En este modo es
de solo lectura: las casillas no se pueden marcar.

## Estructura

El front son módulos ES sin bundler: `index.html` carga `app.js` y este importa el
resto. Un módulo nuevo en `web/` hay que añadirlo a la lista blanca `MODULOS_WEB` de
`scripts/serve.mjs`.

```
web/
  index.html     la página
  styles.css     estilos y tema claro/oscuro
  app.js         punto de entrada: eventos, recarga y arranque
  api.js         peticiones al servidor o al índice estático
  estado.js      estado compartido y filtrado de notas
  dom.js         elementos de la página, mensajes cortos y portapapeles
  filtros.js     selectores de agente y proyecto, preferencias
  marcado.js     marcado de casillas y estados, con deshacer
  render-app.js  repinta pestañas, vista activa y cabecera
  render-hoy.js  vista Hoy y resumen del día
  render-resumenes.js vista Resúmenes
  render-todo.js vista Todo
  render-listas.js  vistas Pendientes y Completados
  render-notas.js   HTML de notas, bloques y vacíos
  util.js        utilidades de texto, fechas y notas
  inline.js      Markdown inline de las notas (código, énfasis, enlaces)
  fonts/         Big Shoulders Display y Schibsted Grotesk (woff2 + licencias)
scripts/
  serve.mjs      servidor local: sirve la app y las APIs de notas, pendientes y TODO.md
  notes.mjs      lee notas/ y parsea frontmatter y secciones
  nota.mjs       CLI para crear notas
  index.mjs      genera notas/index.json para el modo estático
  bots.mjs       encargos de OpenBot → notas
  rutas.mjs        rutas de BD y estado por plataforma
  programador.mjs  genera la programación (systemd/launchd/schtasks/cron)
  programar.mjs    CLI para instalar, mostrar o desinstalar la programación
  resumen.mjs      material y guardado de los resúmenes
tests/           tests con node:test (pnpm run test)
.github/         CI: sintaxis y tests con Node 22.13.0 y 26
notas/           una carpeta por día, un .md por nota
docs/            captura del README
```

## Licencia

Código bajo licencia [MIT](./LICENSE). Las fuentes de `web/fonts/` se distribuyen bajo
la SIL Open Font License 1.1 (ver los `OFL-*.txt`).
