import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, writeFile, readFile } from 'node:fs/promises'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TMP_RAIZ = '/tmp/bitacora-tests-server'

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

function solicitudCruda(port, { ruta, metodo = 'POST', cabeceras = {}, cuerpo, setHost = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: ruta,
      method: metodo,
      headers: cabeceras,
      setHost,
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

describe('Servidor (S1 y S2)', () => {
  it('arranca con BITACORA_RAIZ temporal y responde', async () => {
    const port = await iniciar()
    const res = await fetch(`${base(port)}/`)
    assert.ok(res.status >= 200 && res.status < 500, `esperaba respuesta del servidor, obtuvo ${res.status}`)
    await detener()
  })

  describe('S1 · Marcar casilla con comprobación', () => {
    it('S1 · POST sin content-type → 415', async () => {
      const port = await iniciar()
      try {
        const res = await postSinTipo(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 0, hecho: true, texto: 'x' })
        assert.strictEqual(res.status, 415)
      } finally { await detener() }
    })

    it('S1 · POST texto falta → 400', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true })
        assert.strictEqual(res.status, 400)
      } finally { await detener() }
    })

    it('S1 · POST texto no es string → 400', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 123 })
        assert.strictEqual(res.status, 400)
      } finally { await detener() }
    })

    it('S1 · POST ruta con .. → 400', async () => {
      const port = await iniciar()
      try {
        const res = await postJson(port, '/api/pendiente', { ruta: 'notas/../../etc/passwd.md', linea: 0, hecho: true, texto: 'x' })
        assert.strictEqual(res.status, 400)
      } finally { await detener() }
    })

    it('S1 · POST línea fuera de rango → 409 sin escribir (nota temporal, sin modificar)', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const antes = await leerNotaTmp()
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 999999, hecho: true, texto: 'x' })
        const despues = await leerNotaTmp()
        assert.strictEqual(res.status, 409)
        assert.deepStrictEqual(despues, antes)
      } finally { await detener() }
    })

    it('S1 · POST texto distinto al de la línea → 409 y archivo byte a byte igual', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const antes = await leerNotaTmp()
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'texto diferente' })
        const despues = await leerNotaTmp()
        assert.strictEqual(res.status, 409)
        assert.deepStrictEqual(despues, antes)
      } finally { await detener() }
    })

    it('S1 · POST línea existe pero no es casilla → 409 y archivo intacto', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n## Hecho\n- tarea sin casilla\n')
        const antes = await leerNotaTmp()
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'tarea sin casilla' })
        const despues = await leerNotaTmp()
        assert.strictEqual(res.status, 409)
        assert.deepStrictEqual(despues, antes)
      } finally { await detener() }
    })

    it('S1 · POST texto correcto → 200, cambia [ ] a [x] y vuelve a [ ] con hecho:false', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        let res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'tarea de prueba' })
        assert.strictEqual(res.status, 200)
        let contenido = await leerNotaTmp()
        assert.ok(contenido.includes('- [x] tarea de prueba'), 'debe marcar la casilla')
        assert.ok(!contenido.includes('- [ ] tarea de prueba'), 'no debe quedar la casilla abierta')

        res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: false, texto: 'tarea de prueba' })
        assert.strictEqual(res.status, 200)
        contenido = await leerNotaTmp()
        assert.ok(contenido.includes('- [ ] tarea de prueba'), 'debe desmarcar la casilla')
        assert.ok(!contenido.includes('- [x] tarea de prueba'), 'no debe quedar la casilla marcada')
      } finally { await detener() }
    })

    it('S1 · nota con CRLF: tras marcar, todas las líneas siguen con CRLF y solo cambia la casilla', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\r\nfecha: 2026-01-01\r\n---\r\n- [ ] tarea de prueba\r\n')
        const antes = await leerNotaTmp()
        assert.ok(antes.includes('\r\n'), 'la nota original usa CRLF')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'tarea de prueba' })
        assert.strictEqual(res.status, 200)
        const despues = await leerNotaTmp()
        const lineas = despues.toString('utf8').split('\n')
        for (const linea of lineas) {
          if (linea.length > 0) assert.ok(linea.endsWith('\r'), `cada línea debe terminar con CRLF: ${JSON.stringify(linea)}`)
        }
        assert.ok(despues.includes('- [x] tarea de prueba\r\n'), 'debe marcar la casilla conservando CRLF')
        assert.deepStrictEqual(Array.from(antes).filter((b, i) => b !== despues[i]).length, 1, 'solo cambia el byte de la casilla')
      } finally { await detener() }
    })

    it('S1 · POST texto con espacios alrededor o unicode (ñ, emoji) que coincide tras trim → 200', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ]   tarea con ñ y ✔   \n')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'tarea con ñ y ✔' })
        assert.strictEqual(res.status, 200)
        const contenido = await leerNotaTmp()
        assert.ok(contenido.includes('- [x]   tarea con ñ y ✔   \n'), 'solo cambia la casilla; el resto de la línea queda igual')
      } finally { await detener() }
    })
  })

  describe('S2 · Host permitido', () => {
    it('S2 · Host válido → la petición prosigue (no es 403)', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'x' }, { Host: `127.0.0.1:${port}` })
        assert.ok(res.status !== 403, `con Host válido no debería devolver 403, obtuvo ${res.status}`)
      } finally { await detener() }
    })

    it('S2 · Host localhost:PUERTO → no 403', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await postJson(port, '/api/pendiente', { ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'x' }, { Host: `localhost:${port}` })
        assert.ok(res.status !== 403, `con Host localhost:${port} no debería devolver 403, obtuvo ${res.status}`)
      } finally { await detener() }
    })

    it('S2 · Host con otro puerto → 403', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await solicitudCruda(port, {
          ruta: '/api/pendiente',
          cabeceras: { 'Host': '127.0.0.1:9999', 'content-type': 'application/json' },
          cuerpo: JSON.stringify({ ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'x' }),
        })
        assert.strictEqual(res.status, 403)
      } finally { await detener() }
    })

    it('S2 · Host ausente → 403', async () => {
      const port = await iniciar()
      try {
        await escribirNotaTmp('---\nfecha: 2026-01-01\n---\n- [ ] tarea de prueba\n')
        const res = await solicitudCruda(port, {
          ruta: '/api/pendiente',
          cabeceras: { 'content-type': 'application/json' },
          cuerpo: JSON.stringify({ ruta: RUTA_TMP, linea: 3, hecho: true, texto: 'x' }),
          setHost: false, // sin esto Node añade Host válido
        })
        // Node rechaza con 400 HTTP/1.1 sin Host antes del handler; nuestro código daría 403
        assert.ok([400, 403].includes(res.status), `status ${res.status}`)
      } finally { await detener() }
    })

    it('S2 · Host evil.com en GET /api/notas → 403', async () => {
      const port = await iniciar()
      try {
        const res = await solicitudCruda(port, {
          ruta: '/api/notas',
          metodo: 'GET',
          cabeceras: { Host: 'evil.com' },
        })
        assert.strictEqual(res.status, 403)
      } finally { await detener() }
    })

    it('S2 · Host válido en GET / (estático) → 200', async () => {
      const port = await iniciar()
      try {
        const res = await solicitudCruda(port, {
          ruta: '/',
          metodo: 'GET',
          cabeceras: { Host: `127.0.0.1:${port}` },
        })
        assert.strictEqual(res.status, 200)
      } finally { await detener() }
    })
  })
})
