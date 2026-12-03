import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, writeFile, readFile } from 'node:fs/promises'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TMP_RAIZ = '/tmp/bitacora-tests-estado'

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

function esperarServidor(port, ms = 6000) {
  const deadline = Date.now() + ms
  return new Promise((resolve, reject) => {
    const tentar = async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) })
        resolve(res)
        return
      } catch {
        if (Date.now() >= deadline) return reject(new Error('el servidor no respondió a tiempo'))
        setTimeout(tentar, 100)
      }
    }
    tentar()
  })
}

let proc

const RUTA_TMP = 'notas/2026-01-01/0000-agente.md'

async function escribirNotaTmp(contenido) {
  await mkdir(path.join(TMP_RAIZ, 'notas', '2026-01-01'), { recursive: true })
  await writeFile(path.join(TMP_RAIZ, RUTA_TMP), contenido, 'utf8')
}

async function leerNotaTmp() {
  return readFile(path.join(TMP_RAIZ, RUTA_TMP))
}

async function iniciar() {
  if (proc) proc.kill()
  const port = await puertoLibre()
  proc = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, BITACORA_RAIZ: TMP_RAIZ, PORT: String(port) },
    stdio: 'ignore',
  })
  proc.unref()
  await esperarServidor(port)
  return port
}

async function detener() {
  if (proc) {
    proc.kill()
    proc = null
  }
}

function base(port) {
  return `http://127.0.0.1:${port}`
}

function postJson(port, pathname, cuerpo, cabeceras = {}) {
  return fetch(`${base(port)}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabeceras },
    body: JSON.stringify(cuerpo),
  })
}

function postSinTipo(port, pathname, cuerpo) {
  return fetch(`${base(port)}${pathname}`, {
    method: 'POST',
    headers: {},
    body: JSON.stringify(cuerpo),
  })
}

function solicitudCruda(port, { ruta, metodo = 'POST', cabeceras = {}, cuerpo } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: ruta,
      method: metodo,
      headers: cabeceras,
    }, (res) => {
      let datos = ''
      res.on('data', (c) => { datos += c })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: datos }))
    })
    req.on('error', reject)
    if (cuerpo) req.write(cuerpo)
    req.end()
  })
}

describe('POST /api/estado (S10)', () => {
  it('S10 · POST sin content-type → 415', async () => {
    const port = await iniciar()
    try {
      const res = await postSinTipo(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 415)
    } finally { await detener() }
  })

  it('S10 · POST estado inválido → 400', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'invalido', anterior: 'en-curso' })
      assert.strictEqual(res.status, 400)
    } finally { await detener() }
  })

  it('S10 · POST anterior inválido → 400', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'invalido' })
      assert.strictEqual(res.status, 400)
    } finally { await detener() }
  })

  it('S10 · POST ruta inválida → 400', async () => {
    const port = await iniciar()
    try {
      const res = await postJson(port, '/api/estado', { ruta: 'rutainvalida', estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 400)
    } finally { await detener() }
  })

  it('S10 · POST ruta con .. → 400', async () => {
    const port = await iniciar()
    try {
      const res = await postJson(port, '/api/estado', { ruta: 'notas/../../etc/passwd.md', estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 400)
    } finally { await detener() }
  })

  it('S10 · POST nota inexistente → 404', async () => {
    const port = await iniciar()
    try {
      const res = await postJson(port, '/api/estado', { ruta: 'notas/2026-01-01/9999-inexistente.md', estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 404)
    } finally { await detener() }
  })

  it('S10 · POST anterior distinto al estado actual → 409 y archivo byte a byte igual', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'bloqueado' })
      const despues = await leerNotaTmp()
      assert.strictEqual(res.status, 409)
      assert.deepStrictEqual(despues, antes)
    } finally { await detener() }
  })

  it('S10 · POST nota sin frontmatter → 409 y archivo intacto', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('- [ ] tarea sin frontmatter\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      const despues = await leerNotaTmp()
      assert.strictEqual(res.status, 409)
      assert.deepStrictEqual(despues, antes)
    } finally { await detener() }
  })

  it('S10 · POST nota sin línea estado: → 409 y archivo intacto', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nagente: q\n---\n- [ ] tarea\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      const despues = await leerNotaTmp()
      assert.strictEqual(res.status, 409)
      assert.deepStrictEqual(despues, antes)
    } finally { await detener() }
  })

  it('S10 · POST en-curso → hecho: 200, solo cambia la línea estado:, resto byte a byte igual', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      const despues = await leerNotaTmp()
      assert.strictEqual(res.status, 200)
      const datos = JSON.parse(await res.text())
      assert.ok(datos.ok)
      assert.strictEqual(datos.nota.estado, 'hecho')
      const antesLineas = antes.toString('utf8').split('\n')
      const despuesLineas = despues.toString('utf8').split('\n')
      assert.strictEqual(antesLineas.length, despuesLineas.length)
      let diffs = 0
      for (let i = 0; i < antesLineas.length; i++) {
        if (antesLineas[i] !== despuesLineas[i]) diffs++
      }
      assert.strictEqual(diffs, 1, `solo debe cambiar la línea estado:, cambió ${diffs}`)
      assert.ok(despues.includes('estado: hecho'), 'debe quedar estado: hecho')
      assert.ok(!despues.includes('estado: en-curso'), 'no debe quedar estado: en-curso')
    } finally { await detener() }
  })

  it('S10 · POST hecho → en-curso: 200 y cambia solo la línea estado:', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: hecho\n---\n- [x] tarea\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'en-curso', anterior: 'hecho' })
      const despues = await leerNotaTmp()
      assert.strictEqual(res.status, 200)
      const datos = JSON.parse(await res.text())
      assert.strictEqual(datos.nota.estado, 'en-curso')
      const antesLineas = antes.toString('utf8').split('\n')
      const despuesLineas = despues.toString('utf8').split('\n')
      let diffs = 0
      for (let i = 0; i < antesLineas.length; i++) {
        if (antesLineas[i] !== despuesLineas[i]) diffs++
      }
      assert.strictEqual(diffs, 1, `solo debe cambiar la línea estado:, cambió ${diffs}`)
      assert.ok(despues.includes('estado: en-curso'), 'debe quedar estado: en-curso')
    } finally { await detener() }
  })

  it('S10 · POST nota con CRLF: conserva CRLF y solo cambia la línea estado:', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\r\nfecha: 2026-01-01\r\nestado: en-curso\r\n---\r\n- [ ] tarea\r\n')
      const antes = await leerNotaTmp()
      assert.ok(antes.includes('\r\n'), 'la nota original usa CRLF')
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 200)
      const despues = await leerNotaTmp()
      const texto = despues.toString('utf8')
      const lineas = texto.split('\n')
      for (const linea of lineas) {
        if (linea.length > 0) assert.ok(linea.endsWith('\r'), `cada línea debe terminar con CRLF: ${JSON.stringify(linea)}`)
      }
      assert.ok(texto.includes('estado: hecho\r\n'), 'debe quedar estado: hecho con CRLF')
      const antesLineas = antes.toString('utf8').split('\n')
      const despuesLineas = despues.toString('utf8').split('\n')
      let diffs = 0
      for (let i = 0; i < antesLineas.length; i++) {
        if (antesLineas[i] !== despuesLineas[i]) diffs++
      }
      assert.strictEqual(diffs, 1, `solo debe cambiar la línea estado:, cambió ${diffs}`)
    } finally { await detener() }
  })

  it('S10 · POST estado: dentro del cuerpo (fuera del frontmatter) no se toca', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\nestado: hecho\n- [ ] tarea\n')
      const antes = await leerNotaTmp()
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' })
      assert.strictEqual(res.status, 200)
      const despues = await leerNotaTmp()
      assert.ok(despues.includes('estado: hecho\n'), 'el estado: del cuerpo debe quedarse igual')
      const antesLineas = antes.toString('utf8').split('\n')
      const despuesLineas = despues.toString('utf8').split('\n')
      let diffs = 0
      for (let i = 0; i < antesLineas.length; i++) {
        if (antesLineas[i] !== despuesLineas[i]) diffs++
      }
      assert.strictEqual(diffs, 1, `solo debe cambiar la línea estado: del frontmatter, cambió ${diffs}`)
    } finally { await detener() }
  })

  it('S10 · POST Origin ajeno → 403', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const res = await fetch(`${base(port)}/api/estado`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.com',
        },
        body: JSON.stringify({ ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' }),
      })
      assert.strictEqual(res.status, 403)
    } finally { await detener() }
  })

  it('S10 · POST Host ajeno → 403', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const res = await solicitudCruda(port, {
        ruta: '/api/estado',
        cabeceras: { 'Host': 'evil.com', 'content-type': 'application/json' },
        cuerpo: JSON.stringify({ ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' }),
      })
      assert.strictEqual(res.status, 403)
    } finally { await detener() }
  })

  it('S10 · POST Host válido → no es 403', async () => {
    const port = await iniciar()
    try {
      await escribirNotaTmp('---\nfecha: 2026-01-01\nestado: en-curso\n---\n- [ ] tarea\n')
      const res = await postJson(port, '/api/estado', { ruta: RUTA_TMP, estado: 'hecho', anterior: 'en-curso' }, { Host: `127.0.0.1:${port}` })
      assert.ok(res.status !== 403, `con Host válido no debería devolver 403, obtuvo ${res.status}`)
    } finally { await detener() }
  })
})
