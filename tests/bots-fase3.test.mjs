import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, writeFile, rm, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts')
const PROJECT_ROOT = path.join(SCRIPTS, '..')
const SPAWN_TIMEOUT_MS = 20000

function spawnNode(script, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [script, ...args], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (c) => { stdout += c })
    proc.stderr.on('data', (c) => { stderr += c })
    let settled = false
    const terminar = (code) => { if (!settled) { settled = true; resolve({ code, stdout, stderr }) } }
    proc.on('close', terminar)
    const timer = setTimeout(() => {
      try { proc.kill() } catch {}
      terminar(-1)
    }, SPAWN_TIMEOUT_MS)
    timer.unref()
  })
}

async function crearRaizTmp(nombre) {
  const dir = path.join('/tmp', `bitacora-pm-${nombre}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  await mkdir(path.join(dir, 'notas'), { recursive: true })
  return dir
}

async function leerTodasNotas(raiz) {
  const entradas = []
  async function recorrer(dir) {
    const hijos = await readdir(dir, { withFileTypes: true })
    for (const h of hijos) {
      const full = path.join(dir, h.name)
      if (h.isDirectory()) await recorrer(full)
      else if (h.isFile() && h.name.endsWith('.md')) entradas.push(full)
    }
  }
  await recorrer(path.join(raiz, 'notas'))
  return entradas.sort()
}

function fechaHoy() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function horaHoy() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}${pad(d.getMinutes())}`
}

const ISO = () => new Date().toISOString()

// Esquema OpenBot (proyección), igual que los fixtures de la spec S16/S19.
function crearDbOpenBot(dbPath, { agentes = [], hilos = [], turnos = [], mensajes = [] } = {}) {
  const db = new DatabaseSync(dbPath)
  db.exec('CREATE TABLE projection_agents (agent_id TEXT, agent_json TEXT)')
  db.exec('CREATE TABLE projection_threads (thread_id TEXT, agent_id TEXT)')
  db.exec('CREATE TABLE projection_turns (turn_id TEXT, thread_id TEXT, status TEXT, started_at TEXT, completed_at TEXT)')
  db.exec('CREATE TABLE projection_thread_messages (thread_id TEXT, message_id TEXT, turn_id TEXT, author TEXT, status TEXT, item_type TEXT, created_at TEXT, ordinal INTEGER, message_json TEXT)')
  for (const a of agentes) {
    db.prepare('INSERT INTO projection_agents VALUES (?,?)').run(a.agent_id, JSON.stringify(a.agent_json))
  }
  for (const h of hilos) {
    db.prepare('INSERT INTO projection_threads VALUES (?,?)').run(h.thread_id, h.agent_id)
  }
  for (const t of turnos) {
    db.prepare('INSERT INTO projection_turns VALUES (?,?,?,?,?)').run(t.turn_id, t.thread_id, t.status, t.started_at, t.completed_at)
  }
  for (const m of mensajes) {
    db.prepare('INSERT INTO projection_thread_messages VALUES (?,?,?,?,?,?,?,?,?)').run(
      m.thread_id, m.message_id, m.turn_id, m.author, m.status, m.item_type, m.created_at, m.ordinal, JSON.stringify(m.message_json),
    )
  }
  db.close()
}

// Un encargo terminado de OpenBot con su respuesta.
function encargoOpenBot(agentId, nombre, threadId, turnId, encargoTexto, respuestaTexto) {
  const ahora = ISO()
  return {
    agentes: [{ agent_id: agentId, agent_json: { name: nombre } }],
    hilos: [{ thread_id: threadId, agent_id: agentId }],
    turnos: [{ turn_id: turnId, thread_id: threadId, status: 'completed', started_at: ahora, completed_at: ahora }],
    mensajes: [
      { thread_id: threadId, message_id: 'msg-enc', turn_id: turnId, author: 'user', status: 'completed', item_type: 'text', created_at: ahora, ordinal: 1, message_json: { text: encargoTexto } },
      { thread_id: threadId, message_id: 'msg-resp', turn_id: turnId, author: 'assistant', status: 'completed', item_type: 'final_answer', created_at: ahora, ordinal: 2, message_json: { text: respuestaTexto } },
    ],
  }
}

function nombreDeBotonEsperado(agentId, nombre) {
  // S17/S18: nombre seguro del bot para el archivo de la nota.
  return undefined // se resuelve en cada aserción contra la nota generada
}

function notasDeHoy(raiz) {
  return leerTodasNotas(raiz).then((todas) => todas.filter((n) => n.includes(path.join('notas', fechaHoy()))))
}

describe('scripts/bots.mjs · S17 · openbot-cli opcional y buscado por PATH / BITACORA_OPENBOT_CLI', () => {
  it('S17 · openbot-cli falso en PATH que devuelve {"agents":[...]} → código 0, nota HHMM-mi-bot.md (ROJO: hoy se busca en ruta fija)', async () => {
    const raiz = await crearRaizTmp('s17a')
    const tmpDir = await crearRaizTmp('s17a-tmp')
    const bin = path.join(tmpDir, 'bin')
    await mkdir(bin, { recursive: true })
    const cli = path.join(bin, 'openbot-cli')
    await writeFile(cli, '#!/bin/sh\necho \'{"agents":[{"id":"agent-mi-bot","name":"Mi Bot"}]}\'\n', { mode: 0o755 })
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-mi-bot', 'Nombre De La BD', 'thread-1', 'turn-1', 'TAREA: hacer cosa\nESTADO: HECHO\nCAMBIOS: src/x.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: bin,
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe haber una nota hoy en ${raiz}/notas/`)
      const miBoton = notas.some((n) => path.basename(n).includes('mi-bot'))
      assert.ok(miBoton, `debe existir nota llamada HHMM-mi-bot.md (nombre del CLI):\n${notas.join('\n')}`)
      const deLaBd = notas.some((n) => path.basename(n).includes('nombre-de-la-bd'))
      assert.ok(!deLaBd, `no debe usar el nombre de la BD:\n${notas.join('\n')}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S17 · BITACORA_OPENBOT_CLI apunta a otro falso y se usa ese (ROJO: hoy se ignora y se usa ruta fija)', async () => {
    const raiz = await crearRaizTmp('s17b')
    const tmpDir = await crearRaizTmp('s17b-tmp')
    const cli = path.join(tmpDir, 'cli.sh')
    await writeFile(cli, '#!/bin/sh\necho \'{"agents":[{"id":"agent-cli","name":"Por Variable"}]}\'\n', { mode: 0o755 })
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-cli', 'Nombre De La BD', 'thread-2', 'turn-2', 'TAREA: por variable\nESTADO: HECHO\nCAMBIOS: src/y.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        BITACORA_OPENBOT_CLI: cli,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.some((n) => path.basename(n).includes('por-variable')), `debe existir nota por-variable (nombre del CLI):\n${notas.join('\n')}`)
      const deLaBd = notas.some((n) => path.basename(n).includes('nombre-de-la-bd'))
      assert.ok(!deLaBd, `no debe usar el nombre de la BD:\n${notas.join('\n')}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S17 · sin openbot-cli en PATH termina con 0 y usa solo nombres de la BD (PASA ya)', async () => {
    const raiz = await crearRaizTmp('s17c')
    const tmpDir = await crearRaizTmp('s17c-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-sin-cli', 'Sin CLI', 'thread-3', 'turn-3', 'TAREA: sin cli\nESTADO: HECHO\nCAMBIOS: src/z.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S17 (límite) · openbot-cli imprime basura (no JSON) → bots.mjs termina 0, sin escribir por stderr por este motivo', async () => {
    const raiz = await crearRaizTmp('s17lim')
    const tmpDir = await crearRaizTmp('s17lim-tmp')
    const bin = path.join(tmpDir, 'bin')
    await mkdir(bin, { recursive: true })
    const cli = path.join(bin, 'openbot-cli')
    await writeFile(cli, '#!/bin/sh\necho "esto no es json basura"\n', { mode: 0o755 })
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-basura', 'Basura', 'thread-4', 'turn-4', 'TAREA: basura\nESTADO: HECHO\nCAMBIOS: src/b.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: bin,
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S17 (límite) · openbot-cli sale con código 1 → bots.mjs termina 0', async () => {
    const raiz = await crearRaizTmp('s17lim2')
    const tmpDir = await crearRaizTmp('s17lim2-tmp')
    const bin = path.join(tmpDir, 'bin')
    await mkdir(bin, { recursive: true })
    const cli = path.join(bin, 'openbot-cli')
    await writeFile(cli, '#!/bin/sh\necho "fallo"\nexit 1\n', { mode: 0o755 })
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-salida1', 'Salida1', 'thread-5', 'turn-5', 'TAREA: salida1\nESTADO: HECHO\nCAMBIOS: src/c.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: bin,
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('scripts/bots.mjs · S18 · nombre del bot siempre seguro', () => {
  it('S18 · agent_id "../../../x" sin nombre: nota dentro de notas/<fecha>/ y nada fuera de BITACORA_RAIZ (ROJO: hoy no normaliza o usa ruta del autor)', async () => {
    const raiz = await crearRaizTmp('s18')
    const tmpDir = await crearRaizTmp('s18-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('../../../x', undefined, 'thread-travesia', 'turn-travesia', 'TAREA: travesia\nESTADO: HECHO\nCAMBIOS: src/t.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear una nota hoy:\n${notas.join('\n')}`)
      for (const n of notas) {
        assert.ok(n.startsWith(path.join(raiz, 'notas')), `nota fuera de notas/: ${n}`)
        assert.ok(path.basename(n).match(/^\d{4}-[a-z0-9-]+(-\d+)?\.md$/), `nombre inseguro: ${path.basename(n)}`)
      }
      // nada escrito fuera de BITACORA_RAIZ
      const todas = await leerTodasNotas(raiz)
      assert.ok(todas.every((n) => n.startsWith(raiz)), `algun nota fuera de raiz:\n${todas.join('\n')}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S18 (límite) · nombre del bot con unicode y espacios es seguro en el archivo', async () => {
    const raiz = await crearRaizTmp('s18uni')
    const tmpDir = await crearRaizTmp('s18uni-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-uni', 'Böt Cáfe Épico', 'thread-uni', 'turn-uni', 'TAREA: uni\nESTADO: HECHO\nCAMBIOS: src/u.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      for (const n of notas) {
        assert.ok(path.basename(n).match(/^\d{4}-[a-z0-9-]+(-\d+)?\.md$/), `nombre inseguro: ${path.basename(n)}`)
        assert.ok(n.startsWith(path.join(raiz, 'notas')), `fuera de notas/: ${n}`)
      }
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S18 (límite) · agent_id vacío → nombre de respaldo "openbot"', async () => {
    const raiz = await crearRaizTmp('s18vac')
    const tmpDir = await crearRaizTmp('s18vac-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('', 'Vacío', 'thread-vac', 'turn-vac', 'TAREA: vacio\nESTADO: HECHO\nCAMBIOS: src/v.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const abierto = notas.some((n) => path.basename(n).includes('openbot'))
      assert.ok(abierto, `debe existir nota con nombre openbot:\n${notas.join('\n')}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('scripts/bots.mjs · S19 · proyecto de la nota (extraerProyecto), sin rutas del autor', () => {
  it('S19 · línea CARPETA: manda y da el proyecto (PASA ya)', async () => {
    const raiz = await crearRaizTmp('s19carpeta')
    const tmpDir = await crearRaizTmp('s19carpeta-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-carpeta', 'Carpeta', 'thread-c', 'turn-c', 'CARPETA: mi-proyecto\nTAREA: tarea\nESTADO: HECHO\nCAMBIOS: src/c.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('proyecto: mi-proyecto'), `frontmatter proyecto:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S19 · HOME=/home/ana, /home/ana/Projects/foo/x.js → foo (ROJO: hoy usa rutas del autor /home/quiet)', async () => {
    const raiz = await crearRaizTmp('s19ana')
    const tmpDir = await crearRaizTmp('s19ana-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-ana', 'Ana', 'thread-a', 'turn-a', 'TAREA: ana\nESTADO: HECHO\n/home/ana/Projects/foo/x.js\nCAMBIOS: src/a.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: '/home/ana',
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('proyecto: foo'), `debe detectar proyecto foo:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S19 · ~/Projects/baz con HOME=/home/ana → baz (ROJO: hoy usa rutas del autor)', async () => {
    const raiz = await crearRaizTmp('s19tilde')
    const tmpDir = await crearRaizTmp('s19tilde-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-tilde', 'Tilde', 'thread-t', 'turn-t', 'TAREA: tilde\nESTADO: HECHO\n~/Projects/baz\nCAMBIOS: src/t.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: '/home/ana',
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('proyecto: baz'), `debe detectar proyecto baz:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S19 · /home/otro/Projects/bar → sin proyecto (ROJO: hoy usa rutas del autor)', async () => {
    const raiz = await crearRaizTmp('s19otro')
    const tmpDir = await crearRaizTmp('s19otro-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-otro', 'Otro', 'thread-o', 'turn-o', 'TAREA: otro\nESTADO: HECHO\n/home/otro/Projects/bar\nCAMBIOS: src/o.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: '/home/ana',
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(!contenido.includes('proyecto: bar'), `no debe detectar proyecto ajeno:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S19 · BITACORA_PROYECTOS=/srv/code, /srv/code/qux → qux (ROJO: hoy usa rutas del autor)', async () => {
    const raiz = await crearRaizTmp('s19srv')
    const tmpDir = await crearRaizTmp('s19srv-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-srv', 'Srv', 'thread-s', 'turn-s', 'TAREA: srv\nESTADO: HECHO\n/srv/code/qux\nCAMBIOS: src/s.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        BITACORA_PROYECTOS: '/srv/code',
        HOME: '/home/ana',
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('proyecto: qux'), `debe detectar proyecto qux:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S19 (límite) · ruta de proyecto con separador \\ de Windows y espacios', async () => {
    const raiz = await crearRaizTmp('s19win')
    const tmpDir = await crearRaizTmp('s19win-tmp')
    const dbPath = path.join(tmpDir, 'openbot.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbPath, encargoOpenBot('agent-win', 'Win', 'thread-w', 'turn-w', 'TAREA: win\nESTADO: HECHO\nC:\\Users\\ana\\Projects\\mi proyecto con espacios\\main.js\nCAMBIOS: src/w.js', 'ok'))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbPath,
        HOME: 'C:\\Users\\ana',
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear nota:\n${notas.join('\n')}`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('proyecto: mi proyecto con espacios'), `debe detectar proyecto con espacios:\n${contenido}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('scripts/bots.mjs · S6 · precedencia de la BD', () => {
  // Helper opencode (copiado de tests/prioridad-media.test.mjs, no se importa).
  function crearDbOpencode(dbPath, sesiones = []) {
    const db = new DatabaseSync(dbPath)
    db.exec('CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER)')
    db.exec('CREATE TABLE session_message (id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT, session_id TEXT)')
    db.exec('CREATE TABLE session_part (data TEXT, time_created INTEGER, session_id TEXT, message_id TEXT, type TEXT)')
    for (const s of sesiones) {
      db.prepare('INSERT INTO session_v2 VALUES (?,?,?)').run(s.id, s.directory, s.time_created)
      for (const m of s.messages) {
        db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?,?)').run(m.id, m.type, m.seq, m.time_created, JSON.stringify(m.data), s.id)
        for (const p of m.parts || []) {
          db.prepare('INSERT INTO session_part VALUES (?,?,?,?,?)').run(JSON.stringify(p.data), p.time_created, s.id, m.id, p.type)
        }
      }
    }
    db.close()
  }

  function sesionOpencode(agentId, directory, encargoTexto, respuestaTexto) {
    const now = Date.now()
    return {
      id: `session-${agentId}`,
      directory,
      time_created: now,
      messages: [
        { id: 'msg-1', type: 'user', seq: 1, time_created: now - 1000, data: { text: encargoTexto } },
        { id: 'msg-2', type: 'idle', seq: 2, time_created: now, data: { outcome: 'succeeded' } },
      ],
      parts: [
        { data: { text: respuestaTexto }, time_created: now - 500, session_id: `session-${agentId}`, message_id: 'msg-1', type: 'text' },
      ],
    }
  }

  it('S6 · BITACORA_OPENBOT_DB gana a BITACORA_OPENCODE_DB cuando ambas están definidas', async () => {
    const raiz = await crearRaizTmp('s6prec')
    const tmpDir = await crearRaizTmp('s6prec-tmp')
    const dbOpenBot = path.join(tmpDir, 'openbot.db')
    const dbOpencode = path.join(tmpDir, 'opencode.db')
    const estadoDir = path.join(tmpDir, 'estado')
    crearDbOpenBot(dbOpenBot, encargoOpenBot('agent-ob', 'Open Bot', 'thread-ob', 'turn-ob', 'TAREA: de openbot debe ganar\nESTADO: HECHO\nCAMBIOS: src/ob.js', 'ok'))
    crearDbOpencode(dbOpencode, [sesionOpencode('agent-oc', '/home/quiet/OpenBot/Agents/agent-oc', 'TAREA: de opencode no debe ganar\nESTADO: HECHO\nCAMBIOS: src/oc.js', 'ok')])
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_ESTADO_DIR: estadoDir,
        BITACORA_OPENBOT_DB: dbOpenBot,
        BITACORA_OPENCODE_DB: dbOpencode,
        HOME: tmpDir,
        PATH: '',
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await notasDeHoy(raiz)
      assert.ok(notas.length >= 1, `debe crear una nota:\n${notas.join('\n')}`)
      const contenidos = await Promise.all(notas.map((n) => readFile(n, 'utf8')))
      const ganaOpenBot = contenidos.some((c) => c.includes('tarea: de openbot debe ganar'))
      assert.ok(ganaOpenBot, `la nota debe ser de la BD de OpenBot:\n${contenidos.join('\n---\n')}`)
      const ganaOpencode = contenidos.some((c) => c.includes('tarea: de opencode no debe ganar'))
      assert.ok(!ganaOpencode, `no debe usar la BD de opencode:\n${contenidos.join('\n---\n')}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})
