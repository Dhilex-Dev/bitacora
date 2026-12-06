import {
  esEncargoDescartable,
  extraerEncargo,
  fechaHoraLocal,
  nombreBot,
  ordenarEncargos,
  tablaExiste,
} from './comun.mjs'

const ESQUEMA = {
  projection_agents: ['agent_id', 'agent_json'],
  projection_threads: ['thread_id', 'agent_id'],
  projection_turns: ['turn_id', 'thread_id', 'status', 'started_at', 'completed_at'],
  projection_thread_messages: [
    'thread_id',
    'message_id',
    'turn_id',
    'author',
    'status',
    'item_type',
    'created_at',
    'ordinal',
    'message_json',
  ],
}

function tsMs(iso) {
  const ms = Date.parse(String(iso || ''))
  return Number.isFinite(ms) ? ms : 0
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

function listarHilos(db) {
  return db.prepare('SELECT thread_id, agent_id FROM projection_threads').all()
}

function listarTurnos(db, threadId) {
  return db
    .prepare(
      'SELECT turn_id, status, started_at, completed_at FROM projection_turns WHERE thread_id = ? ORDER BY started_at ASC',
    )
    .all(threadId)
}

function mensajesHilo(db, threadId) {
  return db
    .prepare(
      "SELECT message_id, turn_id, author, status, item_type, created_at, message_json FROM projection_thread_messages WHERE thread_id = ? AND (author = 'user' OR item_type = 'final_answer') ORDER BY ordinal ASC",
    )
    .all(threadId)
}

function detectar(db) {
  return Object.keys(ESQUEMA).some((tabla) => tablaExiste(db, tabla))
}

function recoger(db, { mapaAgentes = new Map(), procesados = new Set(), desde = '' } = {}) {
  const mapa = new Map([...cargarMapaAgentesDb(db), ...mapaAgentes])
  const encargos = []
  const descartados = []
  const hilos = listarHilos(db)

  for (const hilo of hilos) {
    const agentId = String(hilo.agent_id || '')
    const turnos = listarTurnos(db, hilo.thread_id)
    const turnosPorId = new Map(turnos.map((t) => [String(t.turn_id), t]))
    const msgs = mensajesHilo(db, hilo.thread_id)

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
        bot: nombreBot(agentId, mapa),
        fecha,
        hora,
        hhmm,
        encargo,
        respuesta,
        outcome,
      })
    }
  }

  ordenarEncargos(encargos)
  return { encargos, descartados }
}

export default {
  id: 'openbot',
  nombre: 'OpenBot',
  esquema: ESQUEMA,
  detectar,
  recoger,
}
