import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { DIR_NOTAS } from './notes.mjs'

const DEFAULT_OPENBOT_DB = path.join(os.homedir(), '.config/OpenBot/openbot.db')
const DEFAULT_OPENCODE_DB = path.join(os.homedir(), '.local/share/opencode/opencode.db')
const DB_PATH = process.env.BITACORA_OPENBOT_DB
  ? path.resolve(process.env.BITACORA_OPENBOT_DB)
  : process.env.BITACORA_OPENCODE_DB
    ? path.resolve(process.env.BITACORA_OPENCODE_DB)
    : existsSync(DEFAULT_OPENBOT_DB)
      ? DEFAULT_OPENBOT_DB
      : DEFAULT_OPENCODE_DB
const STATE_DIR = process.env.BITACORA_ESTADO_DIR
  ? path.resolve(process.env.BITACORA_ESTADO_DIR)
  : path.join(os.homedir(), '.local/state/bitacora')
const STATE_PATH = path.join(STATE_DIR, 'bots.json')
const OPENBOT_CLI = '/run/current-system/sw/bin/openbot-cli'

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

function pad(n) {
  return String(n).padStart(2, '0')
}

function fechaHoraLocal(ms) {
  const d = new Date(ms)
  return {
    fecha: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hora: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    hhmm: `${pad(d.getHours())}${pad(d.getMinutes())}`,
  }
}

function esFechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false
  const [y, m, d] = fecha.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function normalizarNombreBot(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function cargarMapaAgentes() {
  try {
    const out = execFileSync(OPENBOT_CLI, ['list', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const json = JSON.parse(out)
    const agents = Array.isArray(json?.agents) ? json.agents : []
    const mapa = new Map()
    for (const a of agents) {
      if (a?.id) mapa.set(String(a.id), String(a.name || ''))
    }
    return mapa
  } catch {
    return new Map()
  }
}

function cargarMapaAgentesDb(db) {
  const mapa = new Map()
  try {
    const filas = db.prepare('SELECT agent_id, agent_json FROM projection_agents').all()
    for (const f of filas) {
      try {
        const aj = JSON.parse(f.agent_json)
        if (f.agent_id) mapa.set(String(f.agent_id), String(aj?.name || ''))
      } catch {}
    }
  } catch {}
  return mapa
}

function nombreBot(agentId, mapa) {
  const name = mapa.get(agentId)
  const norm = normalizarNombreBot(name)
  if (norm) return norm
  const uuid = String(agentId).replace(/^agent-/, '')
  return `openbot-${uuid.slice(0, 8).toLowerCase()}`
}

function extraerEncargo(texto) {
  let t = String(texto || '')
  const lineas = t.split(/\r?\n/)
  let corte = -1
  for (let i = 0; i < lineas.length; i++) {
    if (/^<\/openbot[^>]*>$/.test(lineas[i].trim())) corte = i
  }
  if (corte !== -1) {
    t = lineas.slice(corte + 1).join('\n')
  }
  const marker = '--- end previous transcript ---'
  const mi = t.indexOf(marker)
  if (mi !== -1) {
    t = t.slice(mi + marker.length)
  }
  // Quitar el encabezado "--- current message ---" si aparece al inicio
  t = t.replace(/^\s*---\s*current message\s*---\s*/i, '')
  return t.trim()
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

function extraerProyecto(encargo) {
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
    const pm = texto.match(/\/home\/quiet\/Projects\/([A-Za-z0-9._-]+)/)
    if (pm) base = pm[1]
  }
  base = base.replace(/\s+/g, ' ').replace(/[\r\n]/g, '').replace(/[.,;:]+$/, '')
  if (!base) return ''
  return /^[A-Za-z0-9._-]+$/.test(base) ? base : ''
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

function tablaExiste(db, tabla) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tabla))
}

function columnasDe(db, tabla) {
  return new Set(db.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name))
}

function comprobarEsquema(db) {
  const openbot = {
    projection_agents: ['agent_id', 'agent_json'],
    projection_threads: ['thread_id', 'agent_id'],
    projection_turns: ['turn_id', 'thread_id', 'status', 'started_at', 'completed_at'],
    projection_thread_messages: ['thread_id', 'message_id', 'turn_id', 'author', 'status', 'item_type', 'created_at', 'ordinal', 'message_json'],
  }
  const opencode = {
    session_v2: ['id', 'directory', 'time_created'],
    session_message: ['id', 'session_id', 'type', 'seq', 'time_created', 'data'],
    session_part: ['data', 'time_created', 'session_id', 'message_id', 'type'],
  }

  const esOpenBot = tablaExiste(db, 'projection_agents')
  const requeridas = esOpenBot ? openbot : opencode
  const origen = esOpenBot ? 'OpenBot' : 'opencode'

  for (const [tabla, columnas] of Object.entries(requeridas)) {
    if (!tablaExiste(db, tabla)) {
      throw new Error(`Falta la tabla requerida en la BD de ${origen}: ${tabla}`)
    }
    const presentes = columnasDe(db, tabla)
    for (const col of columnas) {
      if (!presentes.has(col)) {
        throw new Error(`Falta la columna requerida en la BD de ${origen}: ${tabla}.${col}`)
      }
    }
  }
  return esOpenBot ? 'openbot' : 'opencode'
}

function abrirDb() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true })
  const modo = comprobarEsquema(db)
  return { db, modo }
}

function listarSesionesBot(db) {
  return db
    .prepare(
      "SELECT id, directory, time_created FROM session_v2 WHERE directory LIKE '%/OpenBot/Agents/agent-%'",
    )
    .all()
}

function mensajesUsuarioIdle(db, sessionId) {
  return db
    .prepare(
      "SELECT id, type, seq, time_created, data FROM session_message WHERE session_id = ? AND type IN ('user','idle') ORDER BY seq ASC",
    )
    .all(sessionId)
}

function ultimaParteTexto(db, sessionId, desde, hasta, excluirMsgId) {
  return db
    .prepare(
      "SELECT data, time_created FROM session_part WHERE session_id = ? AND type = 'text' AND message_id != ? AND time_created >= ? AND time_created <= ? ORDER BY time_created DESC LIMIT 1",
    )
    .get(sessionId, excluirMsgId, desde, hasta)
}

function agentIdDeDirectory(directory) {
  const base = path.posix.basename(String(directory || '').replace(/\\/g, '/'))
  return base.startsWith('agent-') ? base : ''
}

function esEncargoDescartable(encargo) {
  const t = String(encargo || '')
  return (
    t.startsWith('OpenBot sent this setup message') ||
    t.startsWith('OpenBot note, not a message from the user')
  )
}

function recogerEncargosOpencode(db, mapaAgentes, procesados, desde) {
  const sesiones = listarSesionesBot(db)
  const encargos = []
  const descartados = []
  for (const ses of sesiones) {
    const agentId = agentIdDeDirectory(ses.directory)
    if (!agentId) continue
    const msgs = mensajesUsuarioIdle(db, ses.id)
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i]
      if (m.type !== 'user') continue
      if (procesados.has(m.id)) continue

      let idle = null
      for (let j = i + 1; j < msgs.length; j++) {
        if (msgs[j].type === 'user') break
        if (msgs[j].type === 'idle') {
          idle = msgs[j]
          break
        }
      }
      if (!idle) continue

      const { fecha, hora, hhmm } = fechaHoraLocal(m.time_created)
      if (desde && fecha < desde) continue

      let mData
      let idleData
      try {
        mData = JSON.parse(m.data)
        idleData = JSON.parse(idle.data)
      } catch {
        continue
      }
      const encargo = extraerEncargo(mData.text || '')
      if (!encargo) continue

      if (esEncargoDescartable(encargo)) {
        descartados.push(m.id)
        continue
      }

      const parte = ultimaParteTexto(db, ses.id, m.time_created, idle.time_created, m.id)
      let respuesta = ''
      if (parte) {
        try {
          const pData = JSON.parse(parte.data)
          respuesta = String(pData.text || '')
        } catch {
          respuesta = ''
        }
      }

      encargos.push({
        userMsgId: m.id,
        sessionId: ses.id,
        agentId,
        bot: nombreBot(agentId, mapaAgentes),
        fecha,
        hora,
        hhmm,
        encargo,
        respuesta,
        outcome: idleData.outcome,
      })
    }
  }
  encargos.sort((a, b) => {
    const ka = `${a.fecha} ${a.hora} ${a.userMsgId}`
    const kb = `${b.fecha} ${b.hora} ${b.userMsgId}`
    return ka.localeCompare(kb)
  })
  return { encargos, descartados }
}

function tsMs(iso) {
  const ms = Date.parse(String(iso || ''))
  return Number.isFinite(ms) ? ms : 0
}

function listarHilosOpenBot(db) {
  return db.prepare('SELECT thread_id, agent_id FROM projection_threads').all()
}

function listarTurnosOpenBot(db, threadId) {
  return db
    .prepare(
      'SELECT turn_id, status, started_at, completed_at FROM projection_turns WHERE thread_id = ? ORDER BY started_at ASC',
    )
    .all(threadId)
}

function mensajesHiloOpenBot(db, threadId) {
  return db
    .prepare(
      "SELECT message_id, turn_id, author, status, item_type, created_at, message_json FROM projection_thread_messages WHERE thread_id = ? AND (author = 'user' OR item_type = 'final_answer') ORDER BY ordinal ASC",
    )
    .all(threadId)
}

function recogerEncargosOpenBot(db, mapaAgentes, procesados, desde) {
  const encargos = []
  const descartados = []
  const hilos = listarHilosOpenBot(db)

  for (const hilo of hilos) {
    const agentId = String(hilo.agent_id || '')
    if (!agentId) continue
    const turnos = listarTurnosOpenBot(db, hilo.thread_id)
    const turnosPorId = new Map(turnos.map((t) => [String(t.turn_id), t]))
    const msgs = mensajesHiloOpenBot(db, hilo.thread_id)

    for (const m of msgs) {
      if (String(m.author) !== 'user') continue
      const userMsgId = String(m.message_id)
      if (procesados.has(userMsgId)) continue

      const turnoId = m.turn_id ? String(m.turn_id) : ''
      const turno = turnoId ? turnosPorId.get(turnoId) : null
      if (!turno) continue
      const status = String(turno.status || '')
      if (!['completed', 'failed', 'interrupted', 'cancelled'].includes(status)) continue

      const ms = tsMs(m.created_at) || tsMs(turno.started_at)
      if (!ms) continue
      const { fecha, hora, hhmm } = fechaHoraLocal(ms)
      if (desde && fecha < desde) continue

      let msgJson
      try {
        msgJson = JSON.parse(m.message_json)
      } catch {
        continue
      }
      const encargo = extraerEncargo(msgJson.text || '')
      if (!encargo) continue
      if (esEncargoDescartable(encargo)) {
        descartados.push(userMsgId)
        continue
      }

      let respuesta = ''
      for (let j = msgs.length - 1; j >= 0; j--) {
        const a = msgs[j]
        if (String(a.turn_id || '') !== turnoId) continue
        if (String(a.author) !== 'assistant' || String(a.item_type) !== 'final_answer') continue
        try {
          const aj = JSON.parse(a.message_json)
          respuesta = String(aj.text || '')
        } catch {
          respuesta = ''
        }
        break
      }

      const outcome = status === 'completed' ? 'succeeded' : 'failed'
      encargos.push({
        userMsgId,
        sessionId: String(hilo.thread_id),
        agentId,
        bot: nombreBot(agentId, mapaAgentes),
        fecha,
        hora,
        hhmm,
        encargo,
        respuesta,
        outcome,
      })
    }
  }

  encargos.sort((a, b) => {
    const ka = `${a.fecha} ${a.hora} ${a.userMsgId}`
    const kb = `${b.fecha} ${b.hora} ${b.userMsgId}`
    return ka.localeCompare(kb)
  })
  return { encargos, descartados }
}

function recogerEncargos(db, modo, mapaAgentes, procesados, desde) {
  return modo === 'openbot'
    ? recogerEncargosOpenBot(db, mapaAgentes, procesados, desde)
    : recogerEncargosOpencode(db, mapaAgentes, procesados, desde)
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
  let modo
  try {
    ;({ db, modo } = abrirDb())
  } catch (err) {
    process.stderr.write(`Error abriendo BD: ${err.message}\n`)
    process.exit(1)
  }

  const mapaAgentes = { ...Object.fromEntries(cargarMapaAgentesDb(db)), ...Object.fromEntries(cargarMapaAgentes()) }
  const mapa = new Map(Object.entries(mapaAgentes))

  let encargos
  let descartados
  try {
    ;({ encargos, descartados } = recogerEncargos(db, modo, mapa, procesados, desde))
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
