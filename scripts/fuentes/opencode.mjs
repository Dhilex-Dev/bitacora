import path from 'node:path'
import {
  esEncargoDescartable,
  extraerEncargo,
  fechaHoraLocal,
  nombreBot,
  ordenarEncargos,
  tablaExiste,
} from './comun.mjs'

const ESQUEMA = {
  session_v2: ['id', 'directory', 'time_created'],
  session_message: ['id', 'session_id', 'type', 'seq', 'time_created', 'data'],
  session_part: ['data', 'time_created', 'session_id', 'message_id', 'type'],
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

function detectar(db) {
  return Object.keys(ESQUEMA).some((tabla) => tablaExiste(db, tabla))
}

function recoger(db, { mapaAgentes = new Map(), procesados = new Set(), desde = '' } = {}) {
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

  ordenarEncargos(encargos)
  return { encargos, descartados }
}

export default {
  id: 'opencode',
  nombre: 'opencode',
  esquema: ESQUEMA,
  detectar,
  recoger,
}
