import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { elegirFuente } from './fuentes/index.mjs'
import { DIR_NOTAS } from './notes.mjs'
import { rutas } from './rutas.mjs'

const RUTAS = rutas()
const DB_PATH = process.env.BITACORA_OPENBOT_DB
  ? RUTAS.openbotDb
  : process.env.BITACORA_OPENCODE_DB
    ? RUTAS.opencodeDb
    : existsSync(RUTAS.openbotDb)
      ? RUTAS.openbotDb
      : RUTAS.opencodeDb
const STATE_DIR = RUTAS.estadoDir
const STATE_PATH = path.join(STATE_DIR, 'bots.json')

process.stdout.on('error', (err) => {
  if (err?.code === 'EPIPE') process.exit(0)
  throw err
})

const USO = `Uso:
  node scripts/bots.mjs [--dry-run] [--desde AAAA-MM-DD]

Opciones:
  --dry-run            Imprime las notas que escribiría sin tocar nada
  --desde AAAA-MM-DD   Ignora encargos anteriores a esa fecha
  --help               Muestra esta ayuda
`

function esFechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false
  const [y, m, d] = fecha.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function resolverOpenbotCli(env = process.env) {
  const override = env.BITACORA_OPENBOT_CLI
  if (typeof override === 'string' && override.trim() !== '') {
    return override.trim()
  }
  return 'openbot-cli'
}

function cargarMapaAgentes() {
  try {
    const out = execFileSync(resolverOpenbotCli(), ['list', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      killSignal: 'SIGKILL',
    })
    const json = JSON.parse(out)
    if (!Array.isArray(json?.agents)) return new Map()
    const mapa = new Map()
    for (const a of json.agents) {
      if (a?.id && a?.name) mapa.set(String(a.id), String(a.name))
    }
    return mapa
  } catch {
    return new Map()
  }
}

function primeraLineaNoVacia(texto) {
  for (const l of String(texto || '').split(/\r?\n/)) {
    const s = l.trim()
    if (s) return s
  }
  return ''
}

// Título de la nota: la línea `TAREA:` si la hay (o la siguiente si va vacía);
// si no, la primera línea que no sea plantilla ("TICKET.", "Trabaja SOLO en…", "ROL:").
function limpiarTarea(encargo) {
  const lineas = String(encargo || '').split(/\r?\n/).map((l) => l.trim())
  const plantilla = /^(TICKET\b[\s.:—-]*$|TICKET\.?\s+Trabaja SOLO\b|Trabaja SOLO\b|ROL\s*:)/i
  let linea = ''
  const iTarea = lineas.findIndex((l) => /^TAREA\b[^:]{0,40}:/i.test(l))
  if (iTarea >= 0) {
    linea = lineas[iTarea].replace(/^TAREA\b[^:]{0,40}:\s*/i, '')
    if (!linea) linea = (lineas.slice(iTarea + 1).find(Boolean) || '').replace(/^[-*]\s+/, '')
  }
  if (!linea) linea = lineas.find((l) => l && !plantilla.test(l)) || primeraLineaNoVacia(encargo)
  linea = linea.replace(/^(TICKET|TAREA)\s*[:.—-]\s*/i, '').trim()
  linea = linea.replace(/\s+/g, ' ')
  if (linea.length > 100) linea = linea.slice(0, 100)
  return linea
}

function escaparRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function esRutaAbsoluta(p) {
  return path.posix.isAbsolute(p) || path.win32.isAbsolute(p)
}

function normalizarSeparadores(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '')
}

function extraerProyecto(encargo, { env = process.env, home = os.homedir() } = {}) {
  const texto = String(encargo || '')
  const re = /^\s*(CARPETA|REPOS|PROYECTO)\s*:\s*(.+)$/im
  const m = texto.match(re)
  let base = ''
  if (m) {
    let valor = m[2].trim()
    // tomar la primera ruta si hay varias separadas por coma/espacio/y
    const first = valor.split(/[,\s]+y\s+|[,\s]+/)[0].trim()
    // quitar parentesis o texto extra al final
    const limpio = first.replace(/[)("'`].*$/, '').trim()
    base = path.posix.basename(limpio.replace(/\\/g, '/'))
  } else {
    const homeNorm = normalizarSeparadores(home)
    const proyEnv = typeof env.BITACORA_PROYECTOS === 'string' ? env.BITACORA_PROYECTOS.trim() : ''
    const raiz = proyEnv && esRutaAbsoluta(proyEnv)
      ? normalizarSeparadores(proyEnv)
      : homeNorm
        ? `${homeNorm}/Projects`
        : ''
    const prefijos = []
    if (raiz) prefijos.push(raiz)
    if (homeNorm && raiz.startsWith(`${homeNorm}/`)) {
      prefijos.push(`~/${raiz.slice(homeNorm.length + 1)}`)
    }
    if (prefijos.length > 0) {
      const alt = prefijos.map(escaparRegex).join('|')
      const reRuta = new RegExp(
        `(?:^|[\\s"'\`(\\[<,;:])(?:${alt})/([^/\\s\\r\\n"'\`()<>]+(?:[ \\t]+[^/\\s\\r\\n"'\`()<>]+)*(?=/)|[^/\\s\\r\\n"'\`()<>]+)`,
      )
      const pm = texto.replace(/\\/g, '/').match(reRuta)
      if (pm) base = pm[1]
    }
  }
  base = base.replace(/\s+/g, ' ').replace(/[\r\n]/g, '').replace(/[.,;:]+$/, '').trim()
  if (!base || base === '.' || base === '..') return ''
  return /^[A-Za-z0-9._ -]+$/.test(base) ? base : ''
}

function extraerSeccion(texto, nombre) {
  // nombre es regex source para la cabecera, captura hasta la siguiente cabecera conocida o fin
  const re = new RegExp(
    `^${nombre}\\s*:\\s*([\\s\\S]*?)(?=^\\s*(?:ESTADO|CAMBIOS|PRUEBAS|SPECS|DUDAS\\s*\\/\\s*RIESGOS)\\s*:|(?![\\s\\S]))`,
    'im',
  )
  const m = String(texto || '').match(re)
  return m ? m[1] : null
}

function extraerEstado(respuesta, outcome) {
  if (String(outcome) !== 'succeeded') return 'bloqueado'
  const m = String(respuesta || '').match(/^\s*ESTADO\s*:\s*(.+)$/im)
  if (!m) return 'hecho'
  const val = m[1].trim().toUpperCase()
  if (val.startsWith('HECHO')) return 'hecho'
  if (val.startsWith('BLOQUEADO')) return 'bloqueado'
  if (val.startsWith('PARCIAL')) return 'en-curso'
  return 'en-curso'
}

function extraerCambios(respuesta) {
  const bloque = extraerSeccion(respuesta, 'CAMBIOS')
  if (bloque == null) return ['- (sin bloque CAMBIOS)']
  const lineas = bloque
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lineas.length === 0) return ['- (sin bloque CAMBIOS)']
  return lineas.map((l) => {
    if (/^[-*]\s+/.test(l)) return `- ${l.replace(/^[-*]\s+/, '')}`
    return `- ${l}`
  })
}

function extraerDudas(respuesta) {
  const bloque = extraerSeccion(respuesta, 'DUDAS\\s*\\/\\s*RIESGOS')
  if (bloque == null) return ''
  const texto = bloque.trim()
  if (!texto) return ''
  if (/^(ninguna|ninguno|n\/a|na|none|sin dudas|sin riesgos)\.?$/i.test(texto)) return ''
  // colapsar líneas vacías múltiples pero preservar contenido
  return texto.replace(/\n{3,}/g, '\n\n').trim()
}

function resolverRutaNota(fecha, hhmm, agente) {
  const dir = path.join(DIR_NOTAS, fecha)
  const base = `${hhmm}-${agente}`
  let nombre = `${base}.md`
  let i = 2
  while (existsSync(path.join(dir, nombre))) {
    nombre = `${base}-${i}.md`
    i++
  }
  return { dir, nombre, ruta: path.join(dir, nombre), relativa: `notas/${fecha}/${nombre}` }
}

function formatearNota({ fecha, hora, agente, tarea, estado, proyecto, cambios, dudas }) {
  const fm = ['---', `fecha: ${fecha}`, `hora: ${hora}`, `agente: ${agente}`, `tarea: ${tarea}`, `estado: ${estado}`]
  if (proyecto) fm.push(`proyecto: ${proyecto}`)
  fm.push('---')
  const secciones = [`## Hecho`, ...cambios]
  if (dudas) {
    secciones.push('', '## Notas', dudas)
  }
  fm.push('', secciones.join('\n'))
  fm.push('')
  return fm.join('\n')
}

async function cargarEstado() {
  try {
    const raw = await readFile(STATE_PATH, 'utf8')
    const json = JSON.parse(raw)
    const ids = Array.isArray(json?.procesados) ? json.procesados : []
    return new Set(ids.map(String))
  } catch {
    return new Set()
  }
}

async function guardarEstado(procesados) {
  await mkdir(STATE_DIR, { recursive: true })
  const tmp = path.join(STATE_DIR, `.bots.${process.pid}.${Date.now()}.tmp`)
  const data = JSON.stringify({ procesados: Array.from(procesados) }, null, 2) + '\n'
  await writeFile(tmp, data, 'utf8')
  await rename(tmp, STATE_PATH)
}

function abrirDb() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true })
  const fuente = elegirFuente(db)
  return { db, fuente }
}

async function main() {
  let values
  try {
    const args = process.argv.slice(2)
    ;({ values } = parseArgs({
      args,
      options: {
        'dry-run': { type: 'boolean', default: false },
        desde: { type: 'string' },
        help: { type: 'boolean', default: false },
      },
      strict: true,
    }))
  } catch (err) {
    process.stderr.write(`${err.message}\n\n${USO}`)
    process.exit(1)
  }

  if (values.help) {
    process.stdout.write(USO)
    return
  }

  const desde = values.desde ? String(values.desde).trim() : ''
  if (desde && !esFechaValida(desde)) {
    process.stderr.write(`Error: --desde debe ser AAAA-MM-DD válido.\n\n${USO}`)
    process.exit(1)
  }

  const dryRun = Boolean(values['dry-run'])
  const procesados = await cargarEstado()

  let db
  let fuente
  try {
    ;({ db, fuente } = abrirDb())
  } catch (err) {
    process.stderr.write(`Error abriendo BD: ${err.message}\n`)
    process.exit(1)
  }

  const mapaAgentes = cargarMapaAgentes()

  let encargos
  let descartados
  try {
    ;({ encargos, descartados } = fuente.recoger(db, { mapaAgentes, procesados, desde }))
  } finally {
    db.close()
  }

  const nuevosProcesados = new Set(procesados)
  let escritos = 0

  if (!dryRun) {
    for (const id of descartados) nuevosProcesados.add(id)
    if (descartados.length > 0) await guardarEstado(nuevosProcesados)
  }

  for (const e of encargos) {
    const tarea = limpiarTarea(e.encargo)
    const proyecto = extraerProyecto(e.encargo)
    const estado = extraerEstado(e.respuesta, e.outcome)
    const cambios = extraerCambios(e.respuesta)
    const dudas = extraerDudas(e.respuesta)

    const contenido = formatearNota({
      fecha: e.fecha,
      hora: e.hora,
      agente: e.bot,
      tarea,
      estado,
      proyecto,
      cambios,
      dudas,
    })

    if (dryRun) {
      const { relativa } = resolverRutaNota(e.fecha, e.hhmm, e.bot)
      process.stdout.write(`--- ${relativa} ---\n`)
      process.stdout.write(contenido)
      if (!contenido.endsWith('\n')) process.stdout.write('\n')
      escritos++
      continue
    }

    const { dir } = resolverRutaNota(e.fecha, e.hhmm, e.bot)
    await mkdir(dir, { recursive: true })

    // resolver ruta en el momento de escribir (maneja colisiones y -2, -3...)
    let escrita = false
    for (let intento = 0; intento < 20; intento++) {
      const { ruta, relativa } = resolverRutaNota(e.fecha, e.hhmm, e.bot)
      try {
        await writeFile(ruta, contenido, { encoding: 'utf8', flag: 'wx' })
        process.stdout.write(`${relativa}\n`)
        escrita = true
        break
      } catch (err) {
        if (err?.code === 'EEXIST') continue
        throw err
      }
    }
    if (!escrita) {
      process.stderr.write(`Error: no se pudo escribir nota para ${e.userMsgId}\n`)
      continue
    }

    nuevosProcesados.add(e.userMsgId)
    escritos++
    if (!dryRun) await guardarEstado(nuevosProcesados)
  }

  if (dryRun) {
    process.stderr.write(`[dry-run] ${escritos} nota(s)\n`)
  } else {
    process.stderr.write(`${escritos} nota(s) escrita(s)\n`)
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err.message}\n`)
  process.exit(1)
})
