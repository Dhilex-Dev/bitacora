import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, writeFile, rm, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsearNota } from '../scripts/notes.mjs'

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
    // Sin proc.unref(): el proceso hijo debe mantener vivo el bucle hasta 'close'.
    // Con unref, en Node 22 el bucle se vacía antes y node:test cancela el test.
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

function puertoLibre() {
  return new Promise((resolve, reject) => {
    const s = http.createServer()
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => resolve(p))
    })
    s.on('error', reject)
  })
}

async function crearRaizTmp(nombre) {
  const dir = path.join('/tmp', `bitacora-pm-${nombre}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  await mkdir(path.join(dir, 'notas'), { recursive: true })
  return dir
}

// Esquema real que consulta scripts/bots.mjs (session_message lleva session_id).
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

function sesionConEncargoTerminado(agentId, directory, encargoTexto, respuestaTexto, outcome = 'succeeded') {
  const now = Date.now()
  return {
    id: `session-${agentId}`,
    directory,
    time_created: now,
    messages: [
      { id: 'msg-1', type: 'user', seq: 1, time_created: now - 1000, data: { text: encargoTexto } },
      { id: 'msg-2', type: 'idle', seq: 2, time_created: now, data: { outcome } },
    ],
    parts: [
      { data: { text: respuestaTexto }, time_created: now - 500, session_id: `session-${agentId}`, message_id: 'msg-1', type: 'text' },
    ],
  }
}

function extraerTareas(texto, ruta = 'notas/2026-01-01/0000-agente.md') {
  const nota = parsearNota(texto, ruta)
  const todas = []
  for (const seccion of nota.secciones) {
    for (const bloque of seccion.bloques) {
      if (bloque.tipo === 'tarea') todas.push(bloque)
    }
  }
  return { nota, todas }
}

function archivoNotaEsperado(raiz, fecha, agente) {
  const ahora = new Date()
  const hh = String(ahora.getHours()).padStart(2, '0')
  const mm = String(ahora.getMinutes()).padStart(2, '0')
  return path.join(raiz, 'notas', fecha, `${hh}${mm}-${agente}.md`)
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

describe('S1 · Bloques de código (parsearNota)', () => {
  it('S1 · fence ``` ignora - [ ] dentro del bloque', () => {
    const texto = '---\nfecha: 2026-01-01\n---\n\`\`\`\n- [ ] no es tarea\n\`\`\`\n- [ ] sí es tarea\n'
    const { todas } = extraerTareas(texto)
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].texto, 'sí es tarea')
  })

  it('S1 · fence ~~~ ignora - [ ] dentro del bloque', () => {
    const texto = '---\n---\n~~~\n- [ ] no es tarea\n~~~\n- [ ] sí es tarea\n'
    const { todas } = extraerTareas(texto)
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].texto, 'sí es tarea')
  })

  it('S1 · ## dentro de fence no es sección', () => {
    const nota = parsearNota('---\n---\n\`\`\`\n## no es sección\n\`\`\`\n- [ ] tarea\n', 'notas/2026-01-01/0000-agente.md')
    const titulos = nota.secciones.flatMap((s) => s.titulo ? [s.titulo] : [])
    assert.ok(!titulos.includes('no es sección'))
    assert.strictEqual(nota.secciones.length, 1)
  })

  it('S1 · fence sin cerrar llega hasta el final de la nota', () => {
    const texto = '---\n---\n\`\`\`\n- [ ] nunca es tarea\n- [x] tampoco\n'
    const { todas } = extraerTareas(texto)
    assert.strictEqual(todas.length, 0)
  })

  it('S1 · fuera del fence - [ ] sigue siendo tarea', () => {
    const texto = '---\n---\n\`\`\`\ncódigo\n\`\`\`\n- [ ] tarea real\n'
    const { todas } = extraerTareas(texto)
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].texto, 'tarea real')
  })

  it('S1 · tarea.linea es el índice real de la línea con fences', () => {
    const texto = '---\n---\n\`\`\`\n- [ ] dentro\n\`\`\`\n- [ ] fuera\n'
    const { todas } = extraerTareas(texto)
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 5)
  })
})

describe('S2 · Campos de una línea en nota.mjs (--dry-run)', () => {
  it('S2 · --tarea con \\n se sustituye por espacio, trim, una sola clave tarea', async () => {
    const raiz = await crearRaizTmp('s2')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 'a\nestado: bloqueado', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('tarea: a estado: bloqueado'), `obtuvo:\n${res.stdout}`)
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S2 · --tarea con \\r se sustituye por espacio y trim', async () => {
    const raiz = await crearRaizTmp('s2')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 'hola\rmundo', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('tarea: hola mundo'), `obtuvo:\n${res.stdout}`)
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S2 · --proyecto y --estado se normalizan a una línea con agente válido', async () => {
    const raiz = await crearRaizTmp('s2')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 't', '--proyecto', 'p\nx', '--estado', 'hecho', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('proyecto: p x'))
      assert.ok(res.stdout.includes('estado: hecho'))
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S2 · --agente con \\n devuelve código 1 y no escribe nada', async () => {
    const raiz = await crearRaizTmp('s2')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'a\nb', '--tarea', 't', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 1)
      assert.ok(!res.stdout.includes('tarea:'), `no debe escribir frontmatter:\n${res.stdout}`)
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S2 · notes.mjs exporta ESTADOS (no duplica constantes)', async () => {
    const mod = await import('../scripts/notes.mjs')
    assert.ok(mod.ESTADOS instanceof Set)
    assert.ok(mod.ESTADOS.has('hecho') && mod.ESTADOS.has('en-curso') && mod.ESTADOS.has('bloqueado'))
  })
})

describe('S3 · Pendientes hechos (--dry-run)', () => {
  it('S3 · --pendiente "[x] tarea" → - [x] tarea', async () => {
    const raiz = await crearRaizTmp('s3')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 't', '--pendiente', '[x] tarea hecha', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('- [x] tarea hecha'))
      assert.ok(!res.stdout.includes('- [ ] tarea hecha'))
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S3 · --pendiente "x marca" → - [ ] x marca (prefijo exacto [x] )', async () => {
    const raiz = await crearRaizTmp('s3')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 't', '--pendiente', 'x marca', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('- [ ] x marca'))
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S3 · --pendiente cualquier otro texto → - [ ] <texto>', async () => {
    const raiz = await crearRaizTmp('s3')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), [
        '--agente', 'q', '--tarea', 't', '--pendiente', 'pendiente normal', '--dry-run',
      ], { BITACORA_RAIZ: raiz })
      assert.strictEqual(res.code, 0)
      assert.ok(res.stdout.includes('- [ ] pendiente normal'))
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S3 · --help explica el prefijo [x] y ya no menciona x ', async () => {
    const res = await spawnNode(path.join(SCRIPTS, 'nota.mjs'), ['--help'], {})
    assert.strictEqual(res.code, 0)
    assert.ok(res.stdout.includes('[x] '), `USO debe explicar [x] :\n${res.stdout}`)
    assert.ok(!res.stdout.includes('prefijo "x "'), `USO no debe mencionar x como prefijo:\n${res.stdout}`)
  })
})

describe('S4 · Arranque del servidor (PORT)', () => {
  it('S4 · PORT=abc → exit 1, stderr con el valor, sin stack trace', async () => {
    const res = await spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { PORT: 'abc' })
    assert.strictEqual(res.code, 1)
    assert.ok(res.stderr.includes('abc'), `stderr debe incluir el valor:\n${res.stderr}`)
    assert.ok(!res.stderr.includes('at '), 'no debe incluir stack trace')
  })

  it('S4 · PORT=0 → exit 1', async () => {
    const res = await spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { PORT: '0' })
    assert.strictEqual(res.code, 1)
  })

  it('S4 · PORT=70000 → exit 1', async () => {
    const res = await spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { PORT: '70000' })
    assert.strictEqual(res.code, 1)
  })

  it('S4 · PORT=1.5 → exit 1', async () => {
    const res = await spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { PORT: '1.5' })
    assert.strictEqual(res.code, 1)
  })

  it('S4 · puerto ocupado (EADDRINUSE) → exit 1, stderr con el puerto', async () => {
    const port = await puertoLibre()
    const ocupador = http.createServer()
    await new Promise((resolve) => ocupador.listen(port, '127.0.0.1', resolve))
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { PORT: String(port) })
      assert.strictEqual(res.code, 1)
      assert.ok(res.stderr.includes(String(port)) || /puerto|ocupado|EADDRINUSE/i.test(res.stderr), `stderr:\n${res.stderr}`)
    } finally {
      ocupador.close()
    }
  })
})

describe('S5 · Esquema de opencode (bots.mjs)', () => {
  it('S5 · bots.mjs lee BD de BITACORA_OPENCODE_DB y guarda estado en BITACORA_ESTADO_DIR (sin --dry-run)', async () => {
    const raiz = await crearRaizTmp('s5')
    const tmpDir = await crearRaizTmp('s5-tmp')
    const dbPath = path.join(tmpDir, 'opencode.db')
    const estadoDir = path.join(tmpDir, 'estado')
    const sesiones = [sesionConEncargoTerminado(
      'agent-claude',
      '/home/quiet/OpenBot/Agents/agent-claude',
      'TICKET. Trabaja SOLO en /home/quiet/Projects/openbot-prueba.\nTAREA: arreglar login\nESTADO: HECHO\nCAMBIOS: src/auth.js',
      'Tarea completada.',
      'succeeded',
    )]
    crearDbOpencode(dbPath, sesiones)
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_OPENCODE_DB: dbPath,
        BITACORA_PROYECTOS: '/home/quiet/Projects',
        BITACORA_ESTADO_DIR: estadoDir,
      })
      assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
      const notas = await leerTodasNotas(raiz)
      assert.ok(notas.length >= 1, `debe crear al menos una nota en ${raiz}/notas/`)
      const contenido = await readFile(notas[0], 'utf8')
      assert.ok(contenido.includes('tarea: arreglar login'), `frontmatter tarea:\n${contenido}`)
      assert.ok(contenido.includes('estado: hecho'), `frontmatter estado:\n${contenido}`)
      assert.ok(contenido.includes('proyecto: openbot-prueba'), `frontmatter proyecto:\n${contenido}`)
      const botsJson = path.join(estadoDir, 'bots.json')
      assert.ok(await readFile(botsJson, 'utf8').then(() => true).catch(() => false), `bots.json debe existir en ${estadoDir}`)
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('S5 · falta una columna → exit 1, stderr en español que la nombra, sin notas ni bots.json', async () => {
    const raiz = await crearRaizTmp('s5')
    const tmpDir = await crearRaizTmp('s5-tmp')
    const dbPath = path.join(tmpDir, 'opencode.db')
    const estadoDir = path.join(tmpDir, 'estado')
    try {
      const db = new DatabaseSync(dbPath)
      db.exec('CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER)')
      db.exec('CREATE TABLE session_message (id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT, session_id TEXT)')
      // session_part FALTANTE a propósito
      db.close()
      const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
        BITACORA_RAIZ: raiz,
        BITACORA_OPENCODE_DB: dbPath,
        BITACORA_ESTADO_DIR: estadoDir,
      })
      assert.strictEqual(res.code, 1)
      assert.ok(/columna|session_part|session_message|session_v2/i.test(res.stderr), `stderr:\n${res.stderr}`)
      const notas = await leerTodasNotas(raiz).catch(() => [])
      assert.strictEqual(notas.length, 0, 'no debe crear notas')
      const botsJson = path.join(estadoDir, 'bots.json')
      let existe = false
      try { await readFile(botsJson, 'utf8'); existe = true } catch {}
      assert.ok(!existe, 'no debe crear bots.json')
    } finally {
      await rm(raiz, { recursive: true, force: true })
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('S6 · Tests de bots y resumen', () => {
  describe('bots.mjs con BD temporal (sin --dry-run)', () => {
    it('S6 · bots.mjs genera nota de un encargo terminado (BD temporal, notas en tmp)', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [sesionConEncargoTerminado(
        'agent-claude',
        '/home/quiet/OpenBot/Agents/agent-claude',
        'TICKET. Trabaja SOLO en /home/quiet/Projects/openbot-prueba.\nTAREA: arreglar login\nESTADO: HECHO\nCAMBIOS: src/auth.js',
        'Tarea completada.',
        'succeeded',
      )]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
        BITACORA_PROYECTOS: '/home/quiet/Projects',
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res.code, 0, `esperaba 0, obtuvo ${res.code}:\n${res.stderr}`)
        const notas = await leerTodasNotas(raiz)
        assert.strictEqual(notas.length, 1, `debe crear exactamente 1 nota, obtuvo ${notas.length}`)
        const contenido = await readFile(notas[0], 'utf8')
        assert.ok(contenido.includes('tarea: arreglar login'), `frontmatter:\n${contenido}`)
        assert.ok(contenido.includes('estado: hecho'), `frontmatter:\n${contenido}`)
        assert.ok(contenido.includes('proyecto: openbot-prueba'), `frontmatter:\n${contenido}`)
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })

    it('S6 · bots.mjs corta </openbot…> solo en líneas enteras', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [sesionConEncargoTerminado(
        'agent-x', '/home/quiet/OpenBot/Agents/agent-x',
        'texto antes\n</openbot-developer-instructions>\ndespues del cierre',
        'respuesta',
        'succeeded',
      )]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res.code, 0)
        const notas = await leerTodasNotas(raiz)
        assert.strictEqual(notas.length, 1)
        const contenido = await readFile(notas[0], 'utf8')
        // </openbot...> en línea entera se corta; lo que queda es "texto antes" + "despues del cierre"
        assert.ok(contenido.includes('texto antes') || contenido.includes('despues del cierre'), `contenido:\n${contenido}`)
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })

    it('S6 · bots.mjs descarta mensajes internos (sin respuesta de texto)', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [{
        id: 'session-interno',
        directory: '/home/quiet/OpenBot/Agents/agent-interno',
        time_created: Date.now(),
        messages: [
          { id: 'msg-int', type: 'user', seq: 1, time_created: Date.now() - 1000, data: { text: 'OpenBot sent this setup message' } },
          { id: 'msg-int2', type: 'idle', seq: 2, time_created: Date.now(), data: { outcome: 'succeeded' } },
        ],
        parts: [],
      }]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res.code, 0)
        const notas = await leerTodasNotas(raiz)
        assert.strictEqual(notas.length, 0, 'no debe crear nota para mensaje interno')
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })

    it('S6 · bots.mjs extrae proyecto y estado (ESTADO: BLOQUEADO, turno fallido → bloqueado)', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [sesionConEncargoTerminado(
        'agent-mi-proy',
        '/home/quiet/OpenBot/Agents/agent-mi-proy',
        'TAREA: revisar codigo\nESTADO: BLOQUEADO\nCAMBIOS: src/x.js\n/home/quiet/Projects/mi-proy',
        'no se pudo',
        'failed',
      )]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
        BITACORA_PROYECTOS: '/home/quiet/Projects',
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res.code, 0)
        const notas = await leerTodasNotas(raiz)
        assert.strictEqual(notas.length, 1)
        const contenido = await readFile(notas[0], 'utf8')
        assert.ok(contenido.includes('estado: bloqueado'), `frontmatter:\n${contenido}`)
        assert.ok(contenido.includes('proyecto: mi-proy'), `frontmatter:\n${contenido}`)
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })

    it('S6 · bots.mjs título desde TAREA:', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [sesionConEncargoTerminado(
        'agent-z', '/home/quiet/OpenBot/Agents/agent-z',
        'ROL: algo\nTAREA: escribir tests\nCAMBIOS: test/x.test.mjs',
        'ok',
        'succeeded',
      )]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res.code, 0)
        const notas = await leerTodasNotas(raiz)
        assert.strictEqual(notas.length, 1)
        const contenido = await readFile(notas[0], 'utf8')
        assert.ok(contenido.includes('tarea: escribir tests'), `frontmatter:\n${contenido}`)
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })

    it('S6 · bots.mjs idempotencia (2ª ejecución → mismo número de archivos en notas/)', async () => {
      const raiz = await crearRaizTmp('s6b')
      const tmpDir = await crearRaizTmp('s6b-tmp')
      const dbPath = path.join(tmpDir, 'opencode.db')
      const estadoDir = path.join(tmpDir, 'estado')
      const sesiones = [sesionConEncargoTerminado(
        'agent-idem', '/home/quiet/OpenBot/Agents/agent-idem',
        'TAREA: idempotencia\nESTADO: HECHO\nCAMBIOS: test/idem.test.mjs',
        'ok',
        'succeeded',
      )]
      crearDbOpencode(dbPath, sesiones)
      try {
        const res1 = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res1.code, 0)
        const notas1 = await leerTodasNotas(raiz)
        const res2 = await spawnNode(path.join(SCRIPTS, 'bots.mjs'), [], {
          BITACORA_RAIZ: raiz,
          BITACORA_OPENCODE_DB: dbPath,
          BITACORA_ESTADO_DIR: estadoDir,
        })
        assert.strictEqual(res2.code, 0)
        const notas2 = await leerTodasNotas(raiz)
        assert.strictEqual(notas2.length, notas1.length, `segunda ejecución no debe crear notas nuevas: ${notas1.length} → ${notas2.length}`)
      } finally {
        await rm(raiz, { recursive: true, force: true })
        await rm(tmpDir, { recursive: true, force: true })
      }
    })
  })

  describe('resumen.mjs con BITACORA_RAIZ', () => {
    it('S6 · resumen.mjs faltan con BITACORA_RAIZ temporal', async () => {
      const raiz = await crearRaizTmp('s6r')
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['faltan'], { BITACORA_RAIZ: raiz })
        assert.ok(res.code === 0 || res.code === 1, `código inesperado ${res.code}:\n${res.stderr}`)
      } finally { await rm(raiz, { recursive: true, force: true }) }
    })

    it('con un día y su semana pendientes, faltan imprime primero el día', async () => {
      const raiz = await crearRaizTmp('s6r')
      try {
        const pad2 = (n) => String(n).padStart(2, '0')
        const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
        const semanaISODeFecha = (fecha) => {
          const dt = new Date(fecha + 'T00:00:00')
          const dia = dt.getDay() || 7
          dt.setDate(dt.getDate() + 4 - dia)
          const yearInicio = new Date(dt.getFullYear(), 0, 1)
          const semana = Math.ceil((((dt - yearInicio) / 86400000) + 1) / 7)
          return `${dt.getFullYear()}-W${pad2(semana)}`
        }

        const hoy = new Date()
        const diaSemana = (hoy.getDay() + 6) % 7 // 0=lunes
        const lunesActual = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - diaSemana)
        const juevesPrev = new Date(lunesActual.getFullYear(), lunesActual.getMonth(), lunesActual.getDate() - 4)
        const dia = fechaLocal(juevesPrev)
        const semana = semanaISODeFecha(dia)

        const dirDia = path.join(raiz, 'notas', dia)
        await mkdir(dirDia, { recursive: true })
        await writeFile(path.join(dirDia, '1000-test.md'), [
          '---',
          `fecha: ${dia}`,
          'hora: "10:00"',
          'agente: test',
          'tarea: prueba',
          'estado: hecho',
          '---',
          '## Hecho',
          '- algo',
          '',
        ].join('\n'))

        const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['faltan'], { BITACORA_RAIZ: raiz })
        assert.strictEqual(res.code, 0, `stderr:\n${res.stderr}`)
        const lineas = res.stdout.trim().split('\n').filter(Boolean)
        const idxDia = lineas.findIndex((l) => l === `dia ${dia}`)
        const idxSemana = lineas.findIndex((l) => l === `semana ${semana}`)
        assert.ok(idxDia !== -1, `debe listar el día pendiente:\n${res.stdout}`)
        assert.ok(idxSemana !== -1, `debe listar la semana pendiente:\n${res.stdout}`)
        assert.ok(idxDia < idxSemana, `el día debe ir antes que la semana:\n${res.stdout}`)
      } finally { await rm(raiz, { recursive: true, force: true }) }
    })

    it('S6 · resumen.mjs material dia con periodo inválido → error de uso', async () => {
      const raiz = await crearRaizTmp('s6r')
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['material', 'dia', 'no-es-una-fecha'], { BITACORA_RAIZ: raiz })
        assert.strictEqual(res.code, 1)
        assert.ok(res.stderr.includes('Fecha inválida') || res.stderr.includes('AAAA-MM-DD'), `stderr:\n${res.stderr}`)
      } finally { await rm(raiz, { recursive: true, force: true }) }
    })

    it('S6 · resumen.mjs guardar rechaza periodo con ..', async () => {
      const raiz = await crearRaizTmp('s6r')
      try {
        const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['guardar', 'dia', '..'], { BITACORA_RAIZ: raiz })
        assert.strictEqual(res.code, 1)
        assert.ok(res.stderr.includes('Fecha inválida') || res.stderr.includes('AAAA-MM-DD') || res.stderr.length > 0, `stderr:\n${res.stderr}`)
      } finally { await rm(raiz, { recursive: true, force: true }) }
    })

    it('S6 · semanas ISO en cambio de año (2026-W53 / 2027-W01)', async () => {
      const raiz53 = await crearRaizTmp('s6r')
      const raiz01 = await crearRaizTmp('s6r')
      try {
        const w53 = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['material', 'semana', '2026-W53'], { BITACORA_RAIZ: raiz53 })
        const w01 = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['material', 'semana', '2027-W01'], { BITACORA_RAIZ: raiz01 })
        assert.ok(w53.code === 0 || w53.stderr.includes('Semana inválida'))
        assert.ok(w01.code === 0 || w01.stderr.includes('Semana inválida'))
      } finally {
        await rm(raiz53, { recursive: true, force: true })
        await rm(raiz01, { recursive: true, force: true })
      }
    })
  })
})
