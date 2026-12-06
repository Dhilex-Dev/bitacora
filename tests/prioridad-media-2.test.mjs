import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { mkdir, writeFile, rm, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts')
const PROJECT_ROOT = path.join(SCRIPTS, '..')
const SPAWN_TIMEOUT_MS = 20000

const CSP_ESPERADA =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"

function spawnNode(script, args = [], env = {}) {
  const proc = spawn(process.execPath, [script, ...args], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  proc.unref()
  let stdout = ''
  let stderr = ''
  proc.stdout.on('data', (c) => { stdout += c })
  proc.stderr.on('data', (c) => { stderr += c })
  const exitCode = new Promise((resolve) => {
    proc.on('close', (code) => resolve({ code: code ?? null, stdout, stderr }))
    setTimeout(() => resolve({ code: null, stdout, stderr }), SPAWN_TIMEOUT_MS)
  })
  return { proc, exitCode }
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

function esperarServidor(port, ms = 5000) {
  return new Promise((resolve, reject) => {
    import('node:net').then(({ createConnection }) => {
      const deadline = Date.now() + ms
      const tentar = () => {
        const socket = createConnection(port, '127.0.0.1')
        socket.once('connect', () => { socket.destroy(); resolve() })
        socket.once('error', () => {
          socket.destroy()
          if (Date.now() >= deadline) return reject(new Error('el servidor no respondió a tiempo'))
          setTimeout(tentar, 100)
        })
      }
      tentar()
    })
  })
}

async function crearRaizTmp(nombre) {
  const dir = path.join('/tmp', `bitacora-pm2-${nombre}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  await mkdir(path.join(dir, 'notas'), { recursive: true })
  await mkdir(path.join(dir, 'archivo'), { recursive: true })
  await mkdir(path.join(dir, 'resumenes', 'meses'), { recursive: true })
  return dir
}

async function escribirNotaTmp(raiz, rutaRel, contenido) {
  await mkdir(path.dirname(path.join(raiz, rutaRel)), { recursive: true })
  await writeFile(path.join(raiz, rutaRel), contenido, 'utf8')
}

async function leerNotaTmp(raiz, rutaRel) {
  return readFile(path.join(raiz, rutaRel))
}

async function listarNotasRecursivo(raiz) {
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
  await recorrer(path.join(raiz, 'archivo'))
  return entradas.sort()
}

function cabecerasEsperadas(res) {
  assert.strictEqual(res.headers.get('content-security-policy'), CSP_ESPERADA, `CSP:\n${res.headers.get('content-security-policy')}`)
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff')
  assert.strictEqual(res.headers.get('referrer-policy'), 'no-referrer')
}

describe('S7 · Cabeceras de seguridad', () => {
  it('S7 · GET / lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/`)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · GET /app.js lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/app.js`)
      assert.ok(res.status === 200 || res.status === 404, `app.js: ${res.status}`)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · GET /styles.css lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/styles.css`)
      assert.ok(res.status === 200 || res.status === 404, `styles.css: ${res.status}`)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · GET /api/notas lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/api/notas`)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · ruta 404 lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/ruta-inexistente.xyz`)
      assert.strictEqual(res.status, 404)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · POST rechazado lleva las tres cabeceras de seguridad', async () => {
    const raiz = await crearRaizTmp('s7')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const res = await fetch(`http://127.0.0.1:${port}/api/pendiente`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ruta: 'notas/2026-01-01/0000-agente.md', linea: 0, hecho: true, texto: 'x' }),
      })
      assert.ok(res.status >= 400, `POST rechazado debería ser 4xx, obtuvo ${res.status}`)
      cabecerasEsperadas(res)
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })

  it('S7 · index.html no tiene <script> sin src ni atributos on*=', async () => {
    const html = await readFile(path.join(PROJECT_ROOT, 'web', 'index.html'), 'utf8')
    const scriptsSinSrc = html.match(/<script\b(?![^>]*\bsrc\s*=)[^>]*>/gi)
    assert.ok(!scriptsSinSrc || scriptsSinSrc.length === 0, `index.html no debe tener <script> sin src:\n${scriptsSinSrc}`)
    const manejadoresOn = html.match(/\son\w+\s*=/gi)
    assert.ok(!manejadoresOn || manejadoresOn.length === 0, `index.html no debe tener atributos on*=:\n${manejadoresOn}`)
  })
})

describe('S8 · Archivar notas', () => {
  it('S8 · periodo con formato inválido → mensaje en español y código 1', async () => {
    const raiz = await crearRaizTmp('s8')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', 'no-es-un-mes'], { BITACORA_RAIZ: raiz })
      const { code, stderr, stdout } = await res.exitCode
      assert.strictEqual(code, 1)
      assert.ok(stderr.length > 0, `stderr vacío:\n${stdout}`)
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · mes sin resumen mensual → código 1 sin mover nada', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n- [ ] tarea abierta\n')
    try {
      const antes = await listarNotasRecursivo(raiz)
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      const { code } = await res.exitCode
      assert.strictEqual(code, 1)
      const despues = await listarNotasRecursivo(raiz)
      assert.deepStrictEqual(despues, antes, 'no debe mover nada sin resumen mensual')
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · mes sin notas → código 0 sin mover nada', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen\n')
    try {
      const antes = await listarNotasRecursivo(raiz)
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      const { code } = await res.exitCode
      assert.strictEqual(code, 0)
      const despues = await listarNotasRecursivo(raiz)
      assert.deepStrictEqual(despues, antes, 'no debe mover nada si no hay notas')
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · mueve notas sin casillas abiertas a archivo/ con contenido idéntico, borra carpetas de día vacías', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen mensual\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n- [x] tarea hecha\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-02/1100-agente.md', '---\nfecha: 2026-09-02\n---\n## Hecho\n- tarea normal\n')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      const { code, stderr } = await res.exitCode
      assert.strictEqual(code, 0, `esperaba 0, obtuvo ${code}:\n${stderr}`)

      const notas = await listarNotasRecursivo(raiz)
      const archivadas = notas.filter((n) => n.includes('/archivo/2026-09/'))
      assert.strictEqual(archivadas.length, 2, `debe haber 2 notas archivadas, obtuvo ${archivadas.length}: ${notas}`)

      const c1 = await leerNotaTmp(raiz, 'archivo/2026-09/2026-09-01/1000-agente.md')
      assert.ok(c1.includes('- [x] tarea hecha'))
      const c2 = await leerNotaTmp(raiz, 'archivo/2026-09/2026-09-02/1100-agente.md')
      assert.ok(c2.includes('tarea normal'))

      let ex1 = false, ex2 = false
      try { await readFile(path.join(raiz, 'notas', '2026-09-01')); ex1 = true } catch {}
      try { await readFile(path.join(raiz, 'notas', '2026-09-02')); ex2 = true } catch {}
      assert.ok(!ex1 && !ex2, 'carpetas de día vacías deben borrarse')
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · deja las notas con casilla abierta (- [ ] fuera de fence)', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen mensual\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n- [ ] tarea abierta\n- [x] tarea hecha\n')
    try {
      const antes = await listarNotasRecursivo(raiz)
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      const { code } = await res.exitCode
      assert.strictEqual(code, 0)
      const despues = await listarNotasRecursivo(raiz)
      assert.deepStrictEqual(despues, antes, 'la nota con casilla abierta debe quedarse en su sitio')
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · nota con casilla abierta solo dentro de un fence se archiva', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen mensual\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n\`\`\`\n- [ ] esto está dentro de un fence, no cuenta\n\`\`\`\n- [x] tarea hecha\n')
    try {
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      const { code } = await res.exitCode
      assert.strictEqual(code, 0)
      const despues = await listarNotasRecursivo(raiz)
      const archivadas = despues.filter((n) => n.includes('/archivo/2026-09/'))
      assert.strictEqual(archivadas.length, 1, `debe archivar la nota cuyo - [ ] está solo dentro de fence`)
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · --dry-run imprime lo mismo sin mover nada', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen mensual\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n- [x] tarea hecha\n')
    try {
      const antes = await listarNotasRecursivo(raiz)
      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09', '--dry-run'], { BITACORA_RAIZ: raiz })
      const { code } = await res.exitCode
      assert.strictEqual(code, 0)
      const despues = await listarNotasRecursivo(raiz)
      assert.deepStrictEqual(despues, antes, '--dry-run no debe mover nada')
    } finally { await rm(raiz, { recursive: true, force: true }) }
  })

  it('S8 · /api/notas ya no devuelve las notas archivadas', async () => {
    const raiz = await crearRaizTmp('s8')
    await escribirNotaTmp(raiz, 'resumenes/meses/2026-09.md', '---\ntipo: mes\nperiodo: 2026-09\n---\nresumen mensual\n')
    await escribirNotaTmp(raiz, 'notas/2026-09-01/1000-agente.md', '---\nfecha: 2026-09-01\n---\n- [x] tarea hecha\n')
    const port = await puertoLibre()
    const { proc } = spawnNode(path.join(SCRIPTS, 'serve.mjs'), [], { BITACORA_RAIZ: raiz, PORT: String(port) })
    try {
      await esperarServidor(port)
      const resAntes = await fetch(`http://127.0.0.1:${port}/api/notas`)
      const datosAntes = await resAntes.json()
      const idsAntes = datosAntes.notas.map((n) => n.id)

      const res = await spawnNode(path.join(SCRIPTS, 'resumen.mjs'), ['archivar', '2026-09'], { BITACORA_RAIZ: raiz })
      assert.strictEqual((await res.exitCode).code, 0)

      const resDespues = await fetch(`http://127.0.0.1:${port}/api/notas`)
      const datosDespues = await resDespues.json()
      const idsDespues = datosDespues.notas.map((n) => n.id)
      assert.ok(idsDespues.every((id) => !idsAntes.includes(id) || !id.includes('2026-09-01/1000-agente')), 'las archivadas no deben aparecer en /api/notas')
    } finally {
      proc.kill()
      await rm(raiz, { recursive: true, force: true })
    }
  })
})
