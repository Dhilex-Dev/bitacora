import { createServer } from 'node:http'
import { lstat, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { writeSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIR_NOTAS, RAIZ, leerNota, listarNotas } from './notes.mjs'

const PROJECT_RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR_WEB = path.join(PROJECT_RAIZ, 'web')

// Proyectos cuyos TODO.md se listan en Pendientes (solo lectura). La raíz por
// defecto es ~/Projects; BITACORA_PROYECTOS solo se acepta si es absoluta.
const PROYECTOS_RAIZ = (() => {
  const override = typeof process.env.BITACORA_PROYECTOS === 'string'
    ? process.env.BITACORA_PROYECTOS.trim()
    : ''
  if (override && path.isAbsolute(override)) return path.resolve(override)
  return path.join(os.homedir(), 'Projects')
})()

const HOST = process.env.HOST || '127.0.0.1'
const PORT_RAW = process.env.PORT
const PUERTO = PORT_RAW === undefined || PORT_RAW === '' ? 4321 : Number(PORT_RAW)

if (
  !Number.isInteger(PUERTO) ||
  PUERTO < 1 ||
  PUERTO > 65535
) {
  try { writeSync(2, `Error: PORT inválido: ${PORT_RAW}. Debe ser un entero entre 1 y 65535.\n`) } catch {}
  process.exit(1)
}
const RE_RUTA_NOTA = /^\/notas\/\d{4}-\d{2}-\d{2}\/[^/]+\.md$/

// Lista blanca de los módulos ES de web/: un módulo nuevo se añade aquí.
const MODULOS_WEB = new Set([
  '/app.js',
  '/api.js',
  '/dom.js',
  '/estado.js',
  '/filtros.js',
  '/inline.js',
  '/marcado.js',
  '/render-app.js',
  '/render-hoy.js',
  '/render-listas.js',
  '/render-notas.js',
  '/render-resumenes.js',
  '/render-todo.js',
  '/util.js',
])

const DIR_RESUMENES = path.join(RAIZ, 'resumenes')
const RE_RESUMEN_DIA = /^\d{4}-\d{2}-\d{2}$/
const RE_RESUMEN_SEMANA = /^(\d{4})-W(\d{2})$/
const RE_RESUMEN_MES = /^\d{4}-\d{2}$/

function esFechaValida(fecha) {
  if (!RE_RESUMEN_DIA.test(fecha)) return false
  const [y, m, d] = fecha.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function esSemanaValida(periodo) {
  const m = RE_RESUMEN_SEMANA.exec(periodo)
  if (!m) return false
  const year = Number(m[1])
  const week = Number(m[2])
  if (week < 1 || week > 53) return false
  // Jueves de la semana ISO: determina a qué año pertenece la semana.
  const cuatroEne = new Date(Date.UTC(year, 0, 4))
  const dia = cuatroEne.getUTCDay() || 7
  const lunes = new Date(Date.UTC(year, 0, 4 - (dia - 1)))
  lunes.setUTCDate(lunes.getUTCDate() + (week - 1) * 7)
  lunes.setUTCDate(lunes.getUTCDate() + 3)
  return lunes.getUTCFullYear() === year
}

function esMesValido(periodo) {
  if (!RE_RESUMEN_MES.test(periodo)) return false
  const mes = Number(periodo.slice(5))
  return mes >= 1 && mes <= 12
}

const TIPOS_RESUMEN = [
  { tipo: 'dia', carpeta: 'dias', valido: esFechaValida },
  { tipo: 'semana', carpeta: 'semanas', valido: esSemanaValida },
  { tipo: 'mes', carpeta: 'meses', valido: esMesValido },
]

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
}

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"

function json(res, estado, datos) {
  res.writeHead(estado, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(datos))
}

/**
 * Devuelve el resumen más reciente de un tipo leyendo solo archivos regulares
 * con nombre de periodo válido. Nunca sigue symlinks ni expone rutas.
 */
async function leerUltimoResumen({ tipo, carpeta, valido }) {
  const dir = path.join(DIR_RESUMENES, carpeta)
  try {
    const infoDir = await lstat(dir)
    if (!infoDir.isDirectory() || infoDir.isSymbolicLink()) return null
  } catch {
    return null
  }

  let entradas
  try {
    entradas = await readdir(dir, { withFileTypes: true })
  } catch {
    return null
  }

  const periodos = entradas
    .filter((e) => e.isFile() && !e.isSymbolicLink() && e.name.endsWith('.md'))
    .map((e) => e.name.slice(0, -3))
    .filter((p) => valido(p))
    .sort((a, b) => a.localeCompare(b))

  const periodo = periodos.length ? periodos[periodos.length - 1] : null
  if (!periodo) return null

  const absoluto = path.join(dir, `${periodo}.md`)
  // Revalidación tras readdir: el archivo puede haber cambiado.
  try {
    const info = await lstat(absoluto)
    if (!info.isFile() || info.isSymbolicLink()) return null
    const contenido = await readFile(absoluto, 'utf8')
    return { tipo, periodo, contenido }
  } catch {
    return null
  }
}

async function leerResumenes() {
  const resumenes = []
  for (const definicion of TIPOS_RESUMEN) {
    const resumen = await leerUltimoResumen(definicion)
    if (resumen) resumenes.push(resumen)
  }
  return resumenes
}

async function servirArchivo(res, absoluto) {
  const info = await stat(absoluto)
  if (!info.isFile()) throw new Error('no es archivo')

  const cuerpo = await readFile(absoluto)
  const ext = path.extname(absoluto).toLowerCase()
  res.writeHead(200, {
    'content-type': TIPOS[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-store' : 'no-cache',
  })
  res.end(cuerpo)
}

function rutaDentroDe(raiz, candidata) {
  const relativa = path.relative(raiz, candidata)
  return relativa !== '' && relativa !== '..' && !relativa.startsWith(`..${path.sep}`) && !path.isAbsolute(relativa)
}

/** Tareas abiertas (`[ ]`) y en curso (`[~]`) de un TODO.md, sin las de bloques de código. */
function tareasAbiertasDe(texto) {
  const tareas = []
  let cerca = null

  for (const linea of texto.split(/\r?\n/)) {
    const fence = linea.match(/^\s*(`{3,}|~{3,})/)
    if (cerca) {
      if (fence && fence[1][0] === cerca.caracter && fence[1].length >= cerca.longitud) cerca = null
      continue
    }
    if (fence) {
      cerca = { caracter: fence[1][0], longitud: fence[1].length }
      continue
    }

    const coincidencia = linea.match(/^\s*[-*+]\s+\[([ ~])\]\s+(.+?)\s*$/)
    if (coincidencia) tareas.push({ texto: coincidencia[2] })
  }

  return tareas
}

/** Lee como máximo los TODO.md de primer nivel bajo la raíz, sin seguir enlaces simbólicos. */
async function listarTareasDeProyectos() {
  let raizReal
  let entradas
  try {
    raizReal = await realpath(PROYECTOS_RAIZ)
    entradas = await readdir(raizReal, { withFileTypes: true })
  } catch {
    return []
  }

  const proyectos = []

  for (const entrada of entradas) {
    if (!entrada.isDirectory() || entrada.isSymbolicLink()) continue

    const rutaProyecto = path.join(raizReal, entrada.name)
    try {
      const infoProyecto = await lstat(rutaProyecto)
      if (!infoProyecto.isDirectory() || infoProyecto.isSymbolicLink()) continue

      const proyectoReal = await realpath(rutaProyecto)
      if (path.dirname(proyectoReal) !== raizReal) continue

      const rutaTodo = path.join(proyectoReal, 'TODO.md')
      const infoTodo = await lstat(rutaTodo)
      if (!infoTodo.isFile() || infoTodo.isSymbolicLink()) continue

      const todoReal = await realpath(rutaTodo)
      if (path.dirname(todoReal) !== proyectoReal || !rutaDentroDe(raizReal, todoReal)) continue

      const tareas = tareasAbiertasDe(await readFile(todoReal, 'utf8'))
      if (tareas.length) proyectos.push({ nombre: entrada.name, tareas })
    } catch {
      // Un proyecto inaccesible o con un TODO inválido no impide leer los demás.
    }
  }

  return proyectos.sort((a, b) => a.nombre.localeCompare(b.nombre))
}

function rutaEstaticaPermitida(pathname) {
  if (pathname === '/' || pathname === '/index.html') return true
  if (pathname === '/styles.css' || MODULOS_WEB.has(pathname)) return true
  if (pathname === '/notas/index.json') return true
  if (/^\/fonts\/[^/]+\.woff2$/.test(pathname)) return true
  return RE_RUTA_NOTA.test(pathname)
}

async function leerCuerpo(req, maxBytes) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      const err = new Error('cuerpo demasiado grande')
      err.status = 413
      throw err
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function hostPermitido(req) {
  const host = req.headers.host
  const permitidos = new Set([
    `127.0.0.1:${PUERTO}`,
    `localhost:${PUERTO}`,
    `${HOST}:${PUERTO}`,
  ])
  return typeof host === 'string' && permitidos.has(host)
}

function origenPermitido(req) {
  const origin = req.headers.origin
  if (!origin) return true
  return origin === `http://${req.headers.host}`
}

async function manejarPendiente(req, res) {
  const ct = String(req.headers['content-type'] || '').toLowerCase()
  if (!ct.includes('application/json')) {
    return json(res, 415, { error: 'content-type debe ser application/json' })
  }
  if (!origenPermitido(req)) {
    return json(res, 403, { error: 'origen no permitido' })
  }

  let cuerpo
  try {
    cuerpo = await leerCuerpo(req, 10 * 1024)
  } catch (err) {
    return json(res, err.status || 400, { error: err.message })
  }

  let datos
  try {
    datos = JSON.parse(cuerpo || '{}')
  } catch {
    return json(res, 400, { error: 'JSON inválido' })
  }

  const { ruta, linea, hecho, texto } = datos || {}
  if (typeof ruta !== 'string' || !/^notas\/\d{4}-\d{2}-\d{2}\/[^/]+\.md$/.test(ruta)) {
    return json(res, 400, { error: 'ruta inválida' })
  }
  if (!Number.isInteger(linea) || linea < 0) {
    return json(res, 400, { error: 'línea inválida' })
  }
  if (typeof hecho !== 'boolean') {
    return json(res, 400, { error: 'hecho debe ser booleano' })
  }
  if (typeof texto !== 'string') {
    return json(res, 400, { error: 'texto debe ser string' })
  }

  const absoluto = path.resolve(RAIZ, ruta)
  if (!absoluto.startsWith(DIR_NOTAS + path.sep)) {
    return json(res, 400, { error: 'ruta fuera de notas/' })
  }

  let contenido
  try {
    contenido = await readFile(absoluto, 'utf8')
  } catch {
    return json(res, 404, { error: 'nota no encontrada' })
  }

  const eol = contenido.includes('\r\n') ? '\r\n' : '\n'
  const lineas = contenido.split(/\r?\n/)
  const actual = lineas[linea]
  if (typeof actual !== 'string') {
    return json(res, 409, { error: 'la línea no existe' })
  }

  const m = actual.match(/^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*)$/)
  if (!m) {
    return json(res, 409, { error: 'la línea no es un checkbox' })
  }

  if (m[4].trim() !== texto.trim()) {
    return json(res, 409, { error: 'el texto no coincide' })
  }

  lineas[linea] = `${m[1]}${hecho ? 'x' : ' '}${m[3]}${m[4]}`
  const nuevoContenido = lineas.join(eol)
  const tmp = path.join(path.dirname(absoluto), `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await writeFile(tmp, nuevoContenido, 'utf8')
  await rename(tmp, absoluto)

  const nota = await leerNota(ruta)
  return json(res, 200, { ok: true, nota })
}

async function manejarEstado(req, res) {
  const ct = String(req.headers['content-type'] || '').toLowerCase()
  if (!ct.includes('application/json')) {
    return json(res, 415, { error: 'content-type debe ser application/json' })
  }
  if (!origenPermitido(req)) {
    return json(res, 403, { error: 'origen no permitido' })
  }

  let cuerpo
  try {
    cuerpo = await leerCuerpo(req, 10 * 1024)
  } catch (err) {
    return json(res, err.status || 400, { error: err.message })
  }

  let datos
  try {
    datos = JSON.parse(cuerpo || '{}')
  } catch {
    return json(res, 400, { error: 'JSON inválido' })
  }

  const { ruta, estado, anterior } = datos || {}
  const estadosValidos = new Set(['hecho', 'en-curso', 'bloqueado'])
  if (typeof ruta !== 'string' || !/^notas\/\d{4}-\d{2}-\d{2}\/[^/]+\.md$/.test(ruta)) {
    return json(res, 400, { error: 'ruta inválida' })
  }
  if (typeof estado !== 'string' || !estadosValidos.has(estado)) {
    return json(res, 400, { error: 'estado inválido' })
  }
  if (typeof anterior !== 'string' || !estadosValidos.has(anterior)) {
    return json(res, 400, { error: 'anterior inválido' })
  }

  const absoluto = path.resolve(RAIZ, ruta)
  if (!absoluto.startsWith(DIR_NOTAS + path.sep)) {
    return json(res, 400, { error: 'ruta fuera de notas/' })
  }

  let contenido
  try {
    contenido = await readFile(absoluto, 'utf8')
  } catch {
    return json(res, 404, { error: 'nota no encontrada' })
  }

  const eol = contenido.includes('\r\n') ? '\r\n' : '\n'
  const lineas = contenido.split(/\r?\n/)

  if (lineas[0] !== '---') {
    return json(res, 409, { error: 'la nota no tiene frontmatter' })
  }
  let finFrontmatter = -1
  for (let i = 1; i < lineas.length; i++) {
    if (lineas[i] === '---') { finFrontmatter = i; break }
  }
  if (finFrontmatter === -1) {
    return json(res, 409, { error: 'la nota no tiene frontmatter' })
  }

  let indiceEstado = -1
  let valorActual = null
  for (let i = 1; i < finFrontmatter; i++) {
    const m = lineas[i].match(/^estado:\s*(.*)$/)
    if (m) {
      indiceEstado = i
      valorActual = m[1].trim()
      break
    }
  }

  if (indiceEstado === -1 || valorActual !== anterior) {
    return json(res, 409, { error: 'el estado no coincide' })
  }

  lineas[indiceEstado] = `estado: ${estado}`
  const nuevoContenido = lineas.join(eol)
  const tmp = path.join(path.dirname(absoluto), `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await writeFile(tmp, nuevoContenido, 'utf8')
  await rename(tmp, absoluto)

  const nota = await leerNota(ruta)
  return json(res, 200, { ok: true, nota })
}

const servidor = createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')

  if (!hostPermitido(req)) {
    return json(res, 403, { error: 'Host no permitido' })
  }

  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname)
  } catch {
    return json(res, 400, { error: 'URL malformada' })
  }

  try {
    if (req.method === 'POST') {
      if (pathname === '/api/pendiente') return await manejarPendiente(req, res)
      if (pathname === '/api/estado') return await manejarEstado(req, res)
      return json(res, 405, { error: 'método no permitido' })
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'método no permitido' })
    }

    if (pathname === '/api/notas') {
      const notas = await listarNotas()
      return json(res, 200, { generado: new Date().toISOString(), notas })
    }

    if (pathname === '/api/resumenes') {
      return json(res, 200, { generado: new Date().toISOString(), resumenes: await leerResumenes() })
    }

    if (pathname === '/api/todos-proyectos') {
      return json(res, 200, { proyectos: await listarTareasDeProyectos() })
    }

    if (pathname === '/api/salud') {
      return json(res, 200, { ok: true, notas: (await listarNotas()).length })
    }

    let relativo = pathname
    if (relativo === '/' || relativo === '') relativo = '/index.html'

    if (!rutaEstaticaPermitida(pathname === '' ? '/' : pathname)) {
      return json(res, 404, { error: 'no encontrado', ruta: pathname })
    }

    const esNota = pathname === '/notas/index.json' || RE_RUTA_NOTA.test(pathname)
    const raizBase = esNota ? RAIZ : DIR_WEB
    const absoluto = path.resolve(raizBase, `.${relativo}`)
    if (!absoluto.startsWith(raizBase + path.sep) && absoluto !== path.join(raizBase, 'index.html')) {
      return json(res, 403, { error: 'fuera del proyecto' })
    }

    try {
      await servirArchivo(res, absoluto)
    } catch {
      json(res, 404, { error: 'no encontrado', ruta: pathname })
    }
  } catch (error) {
    json(res, 500, { error: error.message })
  }
})

servidor.on('error', (err) => {
  const msg = err?.code === 'EADDRINUSE'
    ? `Error: el puerto ${PUERTO} ya está en uso.\n`
    : `Error al iniciar el servidor en el puerto ${PUERTO}: ${err?.message || err}\n`
  try { writeSync(2, msg) } catch { process.stderr.write(msg) }
  process.exit(1)
})

servidor.listen(PUERTO, HOST, () => {
  console.log(`bitácora en http://${HOST}:${PUERTO}`)
  console.log('Ctrl+C para parar.')
})
