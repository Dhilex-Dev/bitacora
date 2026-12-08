// T15 · S1 — GET /api/resumenes, validación de rutas y salto del resumen diario a sus notas.
// Spec: .tasks/t15-resumenes.md
import { strict as assert } from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PREFIJO_TMP = '/tmp/bitacora-resumenes-'

// Fechas fijas y pasadas: la app debe mostrar los resúmenes que hay, no solo los de hoy.
const DIA = '2026-03-11'
const OTRO_DIA = '2026-03-12' // posterior, para que «ir a la última nota» no valga
const SEMANA = '2026-W11'
const MES = '2026-03'

const MARCA = { dia: 'ZZRESUMENDIA', semana: 'ZZRESUMENSEMANA', mes: 'ZZRESUMENMES' }
const SECRETO = 'ZZNODEBESALIR'

let raizTmp // única raíz temporal; todo lo demás cuelga de ella
let raiz // BITACORA_RAIZ con datos
let raizVacia // BITACORA_RAIZ sin notas/ ni resumenes/

/* ---------- datos ---------- */

async function escribir(base, relativo, contenido) {
  const destino = path.join(base, relativo)
  await mkdir(path.dirname(destino), { recursive: true })
  await writeFile(destino, contenido, 'utf8')
}

function resumen(tipo, periodo, marca) {
  return `---\ntipo: ${tipo}\nperiodo: ${periodo}\ncreado: 2000-01-01 00:00\n---\n\n## En una línea\n- ${marca}\n`
}

function nota(fecha, hora, tarea) {
  return `---\nfecha: ${fecha}\nhora: ${hora}\nagente: qa\ntarea: ${tarea}\nestado: hecho\n---\n\n## Hecho\n- detalle de ${tarea}\n`
}

async function sembrar() {
  await escribir(raiz, `resumenes/dias/${DIA}.md`, resumen('dia', DIA, MARCA.dia))
  await escribir(raiz, `resumenes/semanas/${SEMANA}.md`, resumen('semana', SEMANA, MARCA.semana))
  await escribir(raiz, `resumenes/meses/${MES}.md`, resumen('mes', MES, MARCA.mes))

  await escribir(raiz, `notas/${DIA}/0900-qa.md`, nota(DIA, '09:00', 'ZZTAREAUNO'))
  await escribir(raiz, `notas/${DIA}/1700-qa.md`, nota(DIA, '17:00', 'ZZTAREADOS'))
  await escribir(raiz, `notas/${OTRO_DIA}/1000-qa.md`, nota(OTRO_DIA, '10:00', 'ZZTAREAOTRODIA'))

  // Nada de esto cumple resumenes/{dias,semanas,meses}/<periodo>.md.
  const intrusos = [
    'secreto.md',
    'resumenes/suelto.md',
    'resumenes/otros/2026-03-07.md',
    'resumenes/dias/borrador.md',
    'resumenes/dias/2026-03-09.md.bak',
    'resumenes/dias/.2026-03-09.md.123.tmp',
    'resumenes/dias/sub/2026-03-08.md',
    'resumenes/dias/2026-02.md',
    'resumenes/semanas/2026-03-06.md',
    'resumenes/meses/2026-W09.md',
  ]
  for (const relativo of intrusos) await escribir(raiz, relativo, `- ${SECRETO} ${relativo}\n`)

  // Nombre válido, pero es un enlace que sale de resumenes/.
  await symlink(path.join(raiz, 'secreto.md'), path.join(raiz, 'resumenes/dias/2026-03-10.md'))
}

/* ---------- servidor ---------- */

function puertoLibre() {
  return new Promise((resolve, reject) => {
    const s = http.createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => resolve(p))
    })
  })
}

const fetchReal = globalThis.fetch

async function arrancar(bitacoraRaiz) {
  const port = await puertoLibre()
  const proc = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, BITACORA_RAIZ: bitacoraRaiz, HOST: '127.0.0.1', PORT: String(port) },
    stdio: 'ignore',
  })
  const base = `http://127.0.0.1:${port}`
  const detener = () => new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null) return resolve()
    proc.once('exit', () => resolve())
    proc.kill()
  })

  const limite = Date.now() + 6000
  for (;;) {
    try {
      await fetchReal(`${base}/`, { signal: AbortSignal.timeout(500) })
      return { port, base, detener }
    } catch {
      if (Date.now() >= limite) {
        await detener()
        throw new Error('el servidor no respondió a tiempo')
      }
      await new Promise((r) => setTimeout(r, 100))
    }
  }
}

/** Petición sin normalizar la ruta (fetch resolvería los `..` antes de enviarla). */
function cruda(port, ruta, { metodo = 'GET', cabeceras = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: ruta, method: metodo, headers: cabeceras }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

/* ---------- lectura del JSON sin fijar nombres de campos ---------- */

/** Devuelve la cadena de nodos desde la raíz hasta el primer texto que contiene `marca`. */
function cadenaHasta(valor, marca, clave = '') {
  const paso = { clave, valor }
  if (typeof valor === 'string') return valor.includes(marca) ? [paso] : null
  if (!valor || typeof valor !== 'object') return null
  for (const [k, v] of Object.entries(valor)) {
    const resto = cadenaHasta(v, marca, k)
    if (resto) return [paso, ...resto]
  }
  return null
}

/** El menor bloque (clave + contenido) que contiene la marca y también nombra su periodo. */
function entradaDe(datos, marca, rePeriodo) {
  const cadena = cadenaHasta(datos, marca)
  if (!cadena) return null
  for (let i = cadena.length - 1; i >= 0; i--) {
    const texto = `${JSON.stringify(cadena[i].clave)} ${JSON.stringify(cadena[i].valor)}`
    if (rePeriodo.test(texto)) return texto
  }
  return null
}

const RE_PERIODO = {
  dia: new RegExp(`(?<!\\d)${DIA}(?!\\d)`),
  semana: new RegExp(`(?<!\\d)${SEMANA}(?!\\d)`),
  mes: new RegExp(`(?<![\\d-])${MES}(?!-?[\\dW])`),
}

/* ---------- DOM mínimo para ejecutar web/app.js ---------- */

const VACIOS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'path', 'rect', 'circle'])

function desescapar(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function nombreDataset(attr) {
  return attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
}

function coincideSimple(nodo, selector) {
  const m = /^([a-z][\w-]*)?((?:\.[\w-]+|#[\w-]+|\[[^\]]+\])*)$/i.exec(selector.trim())
  if (!m) return false
  if (m[1] && m[1].toLowerCase() !== nodo.tag) return false
  for (const parte of m[2].match(/\.[\w-]+|#[\w-]+|\[[^\]]+\]/g) || []) {
    if (parte[0] === '.') {
      if (!(nodo.attrs.class || '').split(/\s+/).includes(parte.slice(1))) return false
    } else if (parte[0] === '#') {
      if (nodo.attrs.id !== parte.slice(1)) return false
    } else {
      const a = /^\[([\w-]+)(?:([\^$*]?=)["']?([^"'\]]*)["']?)?\]$/.exec(parte)
      if (!a || !(a[1] in nodo.attrs)) return false
      const real = nodo.attrs[a[1]]
      if (a[2] === '=' && real !== a[3]) return false
      if (a[2] === '^=' && !real.startsWith(a[3])) return false
      if (a[2] === '$=' && !real.endsWith(a[3])) return false
      if (a[2] === '*=' && !real.includes(a[3])) return false
    }
  }
  return true
}

/** Nodos del HTML pintado, cada uno con su padre, atributos, dataset y closest(). */
function nodosDe(html) {
  const nodos = []
  const pila = []
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g
  let m
  while ((m = re.exec(html))) {
    const tag = m[2].toLowerCase()
    if (m[1]) {
      const i = pila.map((n) => n.tag).lastIndexOf(tag)
      if (i !== -1) pila.length = i
      continue
    }
    const attrs = {}
    const reAttr = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g
    let a
    while ((a = reAttr.exec(m[3]))) attrs[a[1].toLowerCase()] = desescapar(a[2] ?? a[3] ?? a[4] ?? '')
    const dataset = {}
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) dataset[nombreDataset(k)] = v
    const nodo = {
      tag,
      tagName: tag.toUpperCase(),
      attrs,
      dataset,
      padre: pila.at(-1) || null,
      disabled: 'disabled' in attrs,
      getAttribute: (n) => attrs[n] ?? null,
      hasAttribute: (n) => n in attrs,
      closest(selectores) {
        for (let n = this; n; n = n.padre) {
          if (selectores.split(',').some((s) => coincideSimple(n, s))) return n
        }
        return null
      },
      matches(selectores) {
        return selectores.split(',').some((s) => coincideSimple(this, s))
      },
    }
    nodos.push(nodo)
    if (!VACIOS.has(tag) && !m[3].trim().endsWith('/')) pila.push(nodo)
  }
  return nodos
}

class Elemento {
  constructor(attrs = {}) {
    this.attrs = { ...attrs }
    this.dataset = {}
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) this.dataset[nombreDataset(k)] = v
    this.escuchas = {}
    this.innerHTML = ''
    this.textContent = ''
    this.value = ''
    this.style = {}
    const clases = new Set()
    this.classList = {
      add: (...c) => c.forEach((x) => clases.add(x)),
      remove: (...c) => c.forEach((x) => clases.delete(x)),
      toggle: (c, f = !clases.has(c)) => { f ? clases.add(c) : clases.delete(c); return f },
      contains: (c) => clases.has(c),
    }
  }

  addEventListener(tipo, fn) { (this.escuchas[tipo] ||= []).push(fn) }
  removeEventListener() {}
  emitir(tipo, evento) { for (const fn of this.escuchas[tipo] || []) fn(evento) }
  setAttribute(n, v) { this.attrs[n] = String(v) }
  getAttribute(n) { return this.attrs[n] ?? null }
  removeAttribute(n) { delete this.attrs[n] }
  querySelector() { return null }
  querySelectorAll() { return [] }
  appendChild() {}
  removeChild() {}
  focus() {}
  blur() {}
  select() {}
  scrollIntoView() {}
}

function evento(target) {
  return {
    target,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() {},
  }
}

async function montarDOM(base) {
  const index = await readFile(path.join(PROJECT_ROOT, 'web/index.html'), 'utf8')
  const porId = new Map()
  for (const [, id] of index.matchAll(/\sid="([^"]+)"/g)) porId.set(id, new Elemento({ id }))

  const pestanas = [...index.matchAll(/<button\b[^>]*\bdata-vista="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map(
    ([, vista, texto]) => {
      const boton = new Elemento({ 'data-vista': vista })
      boton.innerHTML = texto
      boton.etiquetaInicial = texto.trim()
      return boton
    },
  )

  const ventana = new Elemento()
  ventana.scrollY = 0
  ventana.scrollTo = () => {}

  let hash = ''
  const location = {
    pathname: '/',
    search: '',
    origin: base,
    get href() { return `${base}/${hash}` },
    get hash() { return hash },
    set hash(v) {
      const nuevo = v && v !== '#' ? `#${String(v).replace(/^#/, '')}` : ''
      if (nuevo === hash) return
      hash = nuevo
      setTimeout(() => ventana.emitir('hashchange', {}), 0)
    },
  }

  const document = new Elemento()
  document.getElementById = (id) => porId.get(id) || null
  document.querySelector = (s) => (s.startsWith('#') ? porId.get(s.slice(1)) || null : null)
  document.querySelectorAll = (s) => (s === '.pestanas button' ? pestanas : [])
  document.createElement = () => new Elemento()
  document.body = new Elemento()
  document.activeElement = null

  const almacen = new Map()
  const globales = {
    document,
    window: ventana,
    location,
    localStorage: {
      getItem: (k) => almacen.get(k) ?? null,
      setItem: (k, v) => almacen.set(k, String(v)),
      removeItem: (k) => almacen.delete(k),
    },
    fetch: (url, opciones) => fetchReal(new URL(url, `${base}/`), opciones),
  }
  const previos = new Map()
  for (const [nombre, valor] of Object.entries(globales)) {
    previos.set(nombre, Object.getOwnPropertyDescriptor(globalThis, nombre))
    Object.defineProperty(globalThis, nombre, { value: valor, configurable: true, writable: true })
  }

  const restaurar = () => {
    for (const [nombre, descriptor] of previos) {
      if (descriptor) Object.defineProperty(globalThis, nombre, descriptor)
      else delete globalThis[nombre]
    }
  }

  return { vista: porId.get('vista'), pestanas, document, location, restaurar }
}

async function esperarA(condicion, mensaje, ms = 4000) {
  const limite = Date.now() + ms
  while (!condicion()) {
    if (Date.now() >= limite) assert.fail(mensaje)
    await new Promise((r) => setTimeout(r, 25))
  }
}

/** El enlace o botón del resumen diario que apunta a sus notas. */
function enlaceDelDia(html) {
  const nodos = nodosDe(html)
  const re = RE_PERIODO.dia
  const nombra = (n) => Object.entries(n.attrs).some(([k, v]) => (k === 'href' || k.startsWith('data-')) && re.test(v))
  const esControl = (n) => n.tag === 'a' || n.tag === 'button'
  const dentroDe = (n) => { for (let p = n.padre; p; p = p.padre) if (nombra(p)) return true; return false }
  return (
    nodos.find((n) => esControl(n) && nombra(n)) ||
    nodos.find((n) => esControl(n) && dentroDe(n)) ||
    nodos.find((n) => nombra(n))
  )
}

/* ---------- pruebas ---------- */

describe('T15 · S1 · Resúmenes', () => {
  before(async () => {
    raizTmp = await mkdtemp(PREFIJO_TMP)
    raiz = path.join(raizTmp, 'datos')
    raizVacia = path.join(raizTmp, 'vacia')
    await mkdir(raizVacia, { recursive: true })
    await sembrar()
  })

  after(async () => {
    // Solo se borra lo que creó mkdtemp en este proceso.
    if (typeof raizTmp === 'string' && raizTmp.startsWith(PREFIJO_TMP) && path.dirname(raizTmp) === '/tmp') {
      await rm(raizTmp, { recursive: true, force: true })
    }
  })

  describe('GET /api/resumenes', () => {
    let servidor
    before(async () => { servidor = await arrancar(raiz) })
    after(async () => { await servidor?.detener() })

    async function pedir() {
      const res = await fetchReal(`${servidor.base}/api/resumenes`)
      assert.strictEqual(res.status, 200, 'GET /api/resumenes debe responder 200')
      assert.match(res.headers.get('content-type') || '', /application\/json/)
      const texto = await res.text()
      return { texto, datos: JSON.parse(texto) }
    }

    for (const [tipo, nombre] of [['dia', 'diario'], ['semana', 'semanal'], ['mes', 'mensual']]) {
      it(`S1 · devuelve el resumen ${nombre} con su periodo`, async () => {
        const { datos } = await pedir()
        const entrada = entradaDe(datos, MARCA[tipo], RE_PERIODO[tipo])
        assert.ok(entrada, `falta el contenido del resumen ${nombre} asociado a su periodo`)
        for (const otro of Object.keys(MARCA).filter((t) => t !== tipo)) {
          assert.ok(!entrada.includes(MARCA[otro]), `el periodo del resumen ${nombre} está mezclado con el de «${otro}»`)
        }
      })
    }

    it('S1 · sin carpeta resumenes/ responde 200 y JSON, no un error', async () => {
      const vacio = await arrancar(raizVacia)
      try {
        const res = await fetchReal(`${vacio.base}/api/resumenes`)
        assert.strictEqual(res.status, 200)
        const datos = await res.json()
        assert.ok(datos && typeof datos === 'object')
      } finally { await vacio.detener() }
    })

    describe('validación de rutas', () => {
      it('S1 · solo lee <periodo>.md de dias/, semanas/ y meses/', async () => {
        const { texto } = await pedir()
        assert.ok(texto.includes(MARCA.dia), 'el resumen válido sí debe estar')
        assert.ok(!texto.includes(SECRETO), `se ha servido un archivo no permitido: ${texto}`)
      })

      it('S1 · parámetros o subrutas con .. no sacan archivos fuera de resumenes/', async () => {
        await pedir()
        const rutas = [
          '/api/resumenes?periodo=../../secreto',
          '/api/resumenes?tipo=dia&periodo=..%2F..%2Fsecreto',
          '/api/resumenes?ruta=resumenes/../secreto.md',
          '/api/resumenes/../../secreto.md',
          '/api/resumenes/..%2f..%2fsecreto.md',
          '/api/resumenes/%2e%2e/%2e%2e/secreto.md',
          '/resumenes/../secreto.md',
          '/resumenes/dias/..%2f..%2fsecreto.md',
          '/resumenes/dias/2026-03-10.md',
        ]
        for (const ruta of rutas) {
          const res = await cruda(servidor.port, ruta)
          assert.ok(res.status < 500, `${ruta} → ${res.status}`)
          assert.ok(!res.body.includes(SECRETO), `${ruta} filtra contenido no permitido`)
        }
      })

      it('S1 · Host ajeno → 403 sin contenido', async () => {
        await pedir()
        const res = await cruda(servidor.port, '/api/resumenes', { cabeceras: { Host: 'evil.com' } })
        assert.strictEqual(res.status, 403)
        for (const marca of Object.values(MARCA)) assert.ok(!res.body.includes(marca))
      })

      it('S1 · es de solo lectura: POST → 405', async () => {
        await pedir()
        const res = await cruda(servidor.port, '/api/resumenes', { metodo: 'POST' })
        assert.strictEqual(res.status, 405)
      })
    })
  })

  describe('vista en la app', () => {
    let servidor
    let dom
    before(async () => { servidor = await arrancar(raiz) })
    after(async () => {
      dom?.restaurar()
      await servidor?.detener()
    })

    it('S1 · muestra día, semana y mes, y el resumen diario lleva a las notas de ese día', async () => {
      dom = await montarDOM(servidor.base)
      const pestana = dom.pestanas.find((b) => /Res[uú]menes/i.test(b.etiquetaInicial))
      assert.ok(pestana, 'web/index.html debe tener una pestaña «Resúmenes» con data-vista')

      await import('../web/app.js')
      await esperarA(() => dom.vista.innerHTML !== '', 'la app no llegó a pintar')

      pestana.emitir('click', evento(pestana))
      await esperarA(
        () => Object.values(MARCA).every((m) => dom.vista.innerHTML.includes(m)),
        'la vista Resúmenes debe mostrar el resumen diario, el semanal y el mensual en #vista',
      )
      assert.match(pestana.innerHTML, /Res[uú]menes/i, 'la pestaña conserva su nombre al repintar')
      assert.ok(!dom.vista.innerHTML.includes(SECRETO))

      const enlace = enlaceDelDia(dom.vista.innerHTML)
      assert.ok(enlace, `falta un enlace o botón del resumen diario que identifique el día ${DIA} (href o data-*)`)

      const clic = evento(enlace)
      dom.vista.emitir('click', clic)
      dom.document.emitir('click', clic)
      const ancla = enlace.closest('a')
      if (!clic.defaultPrevented && ancla?.attrs.href?.startsWith('#')) dom.location.hash = ancla.attrs.href

      await esperarA(() => {
        const html = dom.vista.innerHTML
        return html.includes('ZZTAREAUNO') && html.includes('ZZTAREADOS') && !html.includes('ZZTAREAOTRODIA')
      }, `tras seguir el enlace deben verse las dos notas de ${DIA} y ninguna de otro día`)

      // Un hashchange diferido no debe deshacer el filtro por día.
      await new Promise((r) => setTimeout(r, 50))
      assert.ok(dom.vista.innerHTML.includes('ZZTAREAUNO'))
      assert.ok(!dom.vista.innerHTML.includes('ZZTAREAOTRODIA'))
    })
  })
})
