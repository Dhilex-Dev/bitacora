import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { FUENTES, elegirFuente } from '../scripts/fuentes/index.mjs'

const ESQUEMA_OPENBOT = {
  projection_agents: ['agent_id', 'agent_json'],
  projection_threads: ['thread_id', 'agent_id'],
  projection_turns: ['turn_id', 'thread_id', 'status', 'started_at', 'completed_at'],
  projection_thread_messages: ['thread_id', 'message_id', 'turn_id', 'author', 'status', 'item_type', 'created_at', 'ordinal', 'message_json'],
}

const ESQUEMA_OPENS = {
  session_v2: ['id', 'directory', 'time_created'],
  session_message: ['id', 'type', 'seq', 'time_created', 'data', 'session_id'],
  session_part: ['data', 'time_created', 'session_id', 'message_id', 'type'],
}

function dbConTablas(tablas) {
  const db = new DatabaseSync(':memory:')
  for (const [nombre, columnas] of Object.entries(tablas)) {
    const definicion = columnas.map((columna) => `${columna} TEXT`).join(', ')
    db.exec(`CREATE TABLE ${nombre} (${definicion})`)
  }
  return db
}

function mensajeDe(error) {
  return String(error && error.message ? error.message : error)
}

describe('scripts/fuentes/index.mjs · S16 · fuentes enchufables', () => {
  it('S16 · FUENTES es un array: OpenBot primero, opencode segundo', () => {
    assert.ok(Array.isArray(FUENTES))
    assert.strictEqual(FUENTES.length, 2)

    assert.strictEqual(FUENTES[0].id, 'openbot')
    assert.strictEqual(FUENTES[0].nombre, 'OpenBot')
    assert.strictEqual(typeof FUENTES[0].detectar, 'function')
    assert.strictEqual(typeof FUENTES[0].recoger, 'function')
    assert.ok(FUENTES[0].esquema && typeof FUENTES[0].esquema === 'object')

    assert.strictEqual(FUENTES[1].id, 'opencode')
    assert.strictEqual(FUENTES[1].nombre, 'opencode')
    assert.strictEqual(typeof FUENTES[1].detectar, 'function')
    assert.strictEqual(typeof FUENTES[1].recoger, 'function')
    assert.ok(FUENTES[1].esquema && typeof FUENTES[1].esquema === 'object')
  })

  it('S16 · detecta OpenBot si existe cualquiera de sus tablas', () => {
    const db = dbConTablas({ projection_threads: ['thread_id', 'agent_id'] })
    assert.ok(FUENTES[0].detectar(db), 'openbot debe detectarse')
    assert.ok(!FUENTES[1].detectar(db), 'opencode no debe detectarse')
  })

  it('S16 · detecta opencode si existe cualquiera de sus tablas', () => {
    const db = dbConTablas({ session_part: ['data', 'time_created', 'session_id', 'message_id', 'type'] })
    assert.ok(FUENTES[1].detectar(db), 'opencode debe detectarse')
    assert.ok(!FUENTES[0].detectar(db), 'openbot no debe detectarse')
  })

  it('S16 · si ambas se detectan, devuelve la primera (OpenBot)', () => {
    const db = dbConTablas({ ...ESQUEMA_OPENBOT, ...ESQUEMA_OPENS })
    assert.strictEqual(elegirFuente(db).id, 'openbot')
  })

  it('S16 · solo projection_threads: error dice OpenBot y projection_agents, nunca opencode', () => {
    const db = dbConTablas({ projection_threads: ['thread_id', 'agent_id'] })
    let error
    assert.throws(() => elegirFuente(db))
    try { elegirFuente(db) } catch (e) { error = e }
    assert.ok(error instanceof Error)
    const mensaje = mensajeDe(error)
    assert.ok(mensaje.includes('OpenBot'), `mensaje: ${mensaje}`)
    assert.ok(mensaje.includes('projection_agents'), `mensaje: ${mensaje}`)
    assert.ok(!mensaje.includes('opencode'), `mensaje no debe nombrar opencode: ${mensaje}`)
  })

  it('S16 · falta una columna: error con nombre, tabla y columna', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE projection_agents (agent_id TEXT)') // falta agent_json
    let error
    assert.throws(() => elegirFuente(db))
    try { elegirFuente(db) } catch (e) { error = e }
    assert.ok(error instanceof Error)
    const mensaje = mensajeDe(error)
    assert.ok(mensaje.includes('OpenBot'), `mensaje: ${mensaje}`)
    assert.ok(mensaje.includes('projection_agents'), `mensaje: ${mensaje}`)
    assert.ok(mensaje.includes('agent_json'), `mensaje: ${mensaje}`)
  })

  it('S16 · ninguna fuente detectada: error "ni de OpenBot ni de opencode"', () => {
    const dbVacia = new DatabaseSync(':memory:')
    let error
    assert.throws(() => elegirFuente(dbVacia))
    try { elegirFuente(dbVacia) } catch (e) { error = e }
    assert.ok(mensajeDe(error).includes('ni de OpenBot ni de opencode'), `mensaje: ${mensajeDe(error)}`)

    const dbAjena = dbConTablas({ otras_cosas: ['x'] })
    assert.throws(() => elegirFuente(dbAjena), /ni de OpenBot ni de opencode/)
  })
})
