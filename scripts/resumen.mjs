import { mkdir, readFile, readdir, rename, rmdir, writeFile } from 'node:fs/promises'
import { existsSync, writeSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ordenarNotas, parsearNota, RAIZ as RAIZ_DEFECTO } from './notes.mjs'

export const RAIZ = process.env.BITACORA_RAIZ
  ? path.resolve(process.env.BITACORA_RAIZ)
  : RAIZ_DEFECTO
export const DIR_NOTAS = path.join(RAIZ, 'notas')
export const DIR_RESUMENES = path.join(RAIZ, 'resumenes')

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/
const RE_SEMANA = /^(\d{4})-W(\d{2})$/
const RE_MES = /^\d{4}-\d{2}$/

const USO = `Uso:
  node scripts/resumen.mjs material dia [AAAA-MM-DD]
  node scripts/resumen.mjs material semana [AAAA-Www]
  node scripts/resumen.mjs material mes [AAAA-MM]
  node scripts/resumen.mjs faltan
  node scripts/resumen.mjs contexto
  node scripts/resumen.mjs guardar <dia|semana|mes> <periodo>
  node scripts/resumen.mjs archivar [AAAA-MM] [--dry-run]
  node scripts/resumen.mjs --help
`

function pad(n) {
  return String(n).padStart(2, '0')
}

function fechaLocal(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parsearFechaLocal(fecha) {
  if (!RE_DIA.test(fecha)) return null
  const [y, m, d] = fecha.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return dt
}

function sumarDias(fecha, dias) {
  const dt = parsearFechaLocal(fecha)
  dt.setDate(dt.getDate() + dias)
  return fechaLocal(dt)
}

function compararFecha(a, b) {
  return a.localeCompare(b)
}

function esFechaValida(fecha) {
  return parsearFechaLocal(fecha) !== null
}

function inicioSemanaISO(fecha) {
  const dt = parsearFechaLocal(fecha)
  const dia = dt.getDay() || 7 // lunes=1..domingo=7
  dt.setDate(dt.getDate() - (dia - 1))
  return fechaLocal(dt)
}

function semanaISODeFecha(fecha) {
  const dt = parsearFechaLocal(fecha)
  const dia = dt.getDay() || 7
  dt.setDate(dt.getDate() + 4 - dia) // jueves de la semana ISO
  const yearInicio = new Date(dt.getFullYear(), 0, 1)
  const semana = Math.ceil((((dt - yearInicio) / 86400000) + 1) / 7)
  return `${dt.getFullYear()}-W${pad(semana)}`
}

function parsearSemanaISO(periodo) {
  const m = RE_SEMANA.exec(periodo)
  if (!m) return null
  const year = Number(m[1])
  const week = Number(m[2])
  if (week < 1 || week > 53) return null
  // Encontrar el lunes de la semana ISO: 4 de enero siempre está en la semana 1
  const cuatroEne = new Date(year, 0, 4)
  const dia = cuatroEne.getDay() || 7
  const lunesW1 = new Date(year, 0, 4 - (dia - 1))
  const lunes = new Date(lunesW1)
  lunes.setDate(lunesW1.getDate() + (week - 1) * 7)
  // Verificar que esa semana pertenece al año ISO pedido
  if (semanaISODeFecha(fechaLocal(lunes)) !== periodo) return null
  const dias = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(lunes)
    d.setDate(lunes.getDate() + i)
    dias.push(fechaLocal(d))
  }
  return { year, week, inicio: dias[0], fin: dias[6], dias }
}

function diasDeMes(periodo) {
  if (!RE_MES.test(periodo)) return null
  const [y, m] = periodo.split('-').map(Number)
  if (m < 1 || m > 12) return null
  const ultimo = new Date(y, m, 0).getDate()
  const dias = []
  for (let d = 1; d <= ultimo; d++) dias.push(`${periodo}-${pad(d)}`)
  return dias
}

function semanasQueTocanMes(periodo) {
  const dias = diasDeMes(periodo)
  if (!dias) return null
  const vistas = new Set()
  const semanas = []
  for (const dia of dias) {
    const s = semanaISODeFecha(dia)
    if (!vistas.has(s)) {
      vistas.add(s)
      semanas.push(s)
    }
  }
  return semanas
}

function esMesValido(periodo) {
  return diasDeMes(periodo) !== null
}

function rutaResumen(tipo, periodo) {
  if (tipo === 'dia') return path.join(DIR_RESUMENES, 'dias', `${periodo}.md`)
  if (tipo === 'semana') return path.join(DIR_RESUMENES, 'semanas', `${periodo}.md`)
  if (tipo === 'mes') return path.join(DIR_RESUMENES, 'meses', `${periodo}.md`)
  return null
}

async function leerTextoArchivo(ruta) {
  try {
    return await readFile(ruta, 'utf8')
  } catch {
    return null
  }
}

async function existeResumen(tipo, periodo) {
  const ruta = rutaResumen(tipo, periodo)
  return ruta ? existsSync(ruta) : false
}

async function leerResumen(tipo, periodo) {
  const ruta = rutaResumen(tipo, periodo)
  if (!ruta) return null
  return await leerTextoArchivo(ruta)
}

async function leerNotaLocal(ruta) {
  const texto = await readFile(path.join(RAIZ, ruta), 'utf8')
  return parsearNota(texto, ruta)
}

async function listarNotasLocal() {
  let dias = []
  try {
    dias = (await readdir(DIR_NOTAS, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && RE_DIA.test(d.name))
      .map((d) => d.name)
  } catch {
    return []
  }

  const notas = []
  for (const dia of dias) {
    let archivos = []
    try {
      archivos = (await readdir(path.join(DIR_NOTAS, dia), { withFileTypes: true }))
        .filter((f) => f.isFile() && f.name.endsWith('.md'))
        .map((f) => f.name)
    } catch {
      continue
    }

    for (const archivo of archivos) {
      const ruta = `notas/${dia}/${archivo}`
      try {
        notas.push(await leerNotaLocal(ruta))
      } catch {
        // Archivo ilegible: se ignora.
      }
    }
  }

  return notas.sort(ordenarNotas)
}

function notasDeDia(notas, dia) {
  return notas
    .filter((n) => n.fecha === dia)
    .sort((a, b) => `${a.hora} ${a.id}`.localeCompare(`${b.hora} ${b.id}`))
}

function formatearBloques(secciones) {
  const lineas = []
  for (const seccion of secciones) {
    if (seccion.titulo) lineas.push(`### ${seccion.titulo}`)
    for (const bloque of seccion.bloques) {
      if (bloque.tipo === 'tarea') {
        lineas.push(`- [${bloque.hecho ? 'x' : ' '}] ${bloque.texto}`)
      } else if (bloque.tipo === 'vineta') {
        lineas.push(`- ${bloque.texto}`)
      } else if (bloque.tipo === 'texto') {
        lineas.push(bloque.texto)
      }
    }
    if (seccion.titulo) lineas.push('')
  }
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop()
  return lineas
}

function formatearNota(nota) {
  const lineas = []
  const cabecera = [`- Hora: ${nota.hora || '(sin hora)'}`, `  Agente: ${nota.agente || '(sin agente)'}`]
  if (nota.proyecto) cabecera.push(`  Proyecto: ${nota.proyecto}`)
  cabecera.push(`  Tarea: ${nota.tarea || '(sin tarea)'}`)
  cabecera.push(`  Estado: ${nota.estado || '(sin estado)'}`)
  lineas.push(...cabecera)
  const cuerpo = formatearBloques(nota.secciones || [])
  if (cuerpo.length) {
    lineas.push('  Detalle:')
    for (const l of cuerpo) lineas.push(`  ${l}`)
  }
  return lineas.join('\n')
}

function formatearNotasEnBruto(notas, dia) {
  if (!notas.length) return `(sin notas para ${dia})`
  return notas.map(formatearNota).join('\n\n')
}

async function materialDia(periodo, notasCache) {
  if (!esFechaValida(periodo)) throw errorUso(`Fecha inválida: ${periodo}. Usa AAAA-MM-DD.`)
  const notas = notasCache || await listarNotasLocal()
  const delDia = notasDeDia(notas, periodo)
  const lineas = [`# Material día ${periodo}`, '']
  if (!delDia.length) {
    lineas.push('(sin notas)')
    return lineas.join('\n') + '\n'
  }
  for (const nota of delDia) {
    lineas.push(formatearNota(nota))
    lineas.push('')
  }
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop()
  return lineas.join('\n') + '\n'
}

async function materialSemana(periodo, notasCache) {
  const info = parsearSemanaISO(periodo)
  if (!info) throw errorUso(`Semana inválida: ${periodo}. Usa AAAA-Www.`)
  const notas = notasCache || await listarNotasLocal()
  const lineas = [`# Material semana ${periodo}`, '']
  for (const dia of info.dias) {
    lineas.push(`## ${dia}`)
    const resumen = await leerResumen('dia', dia)
    if (resumen !== null) {
      lineas.push('')
      lineas.push(resumen.trimEnd())
      lineas.push('')
      continue
    }
    const delDia = notasDeDia(notas, dia)
    if (delDia.length) {
      lineas.push('')
      lineas.push(`(sin resumen diario)`)
      lineas.push('')
      lineas.push(formatearNotasEnBruto(delDia, dia))
      lineas.push('')
    } else {
      lineas.push('')
      lineas.push('(sin resumen diario ni notas)')
      lineas.push('')
    }
  }
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop()
  return lineas.join('\n') + '\n'
}

async function materialMes(periodo, notasCache) {
  if (!esMesValido(periodo)) throw errorUso(`Mes inválido: ${periodo}. Usa AAAA-MM.`)
  const notas = notasCache || await listarNotasLocal()
  const semanas = semanasQueTocanMes(periodo)
  const lineas = [`# Material mes ${periodo}`, '']
  for (const semana of semanas) {
    lineas.push(`## ${semana}`)
    const resumenSemanal = await leerResumen('semana', semana)
    if (resumenSemanal !== null) {
      lineas.push('')
      lineas.push(resumenSemanal.trimEnd())
      lineas.push('')
      continue
    }
    const info = parsearSemanaISO(semana)
    const diasMes = info.dias.filter((d) => d.startsWith(periodo))
    let pusoAlgo = false
    for (const dia of diasMes) {
      const resumenDia = await leerResumen('dia', dia)
      if (resumenDia !== null) {
        lineas.push('')
        lineas.push(`### ${dia}`)
        lineas.push('')
        lineas.push(resumenDia.trimEnd())
        lineas.push('')
        pusoAlgo = true
        continue
      }
      const delDia = notasDeDia(notas, dia)
      if (delDia.length) {
        lineas.push('')
        lineas.push(`### ${dia} (sin resumen diario)`)
        lineas.push('')
        lineas.push(formatearNotasEnBruto(delDia, dia))
        lineas.push('')
        pusoAlgo = true
      }
    }
    if (!pusoAlgo) {
      lineas.push('')
      lineas.push('(sin resumen semanal, diario ni notas)')
      lineas.push('')
    }
  }
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop()
  return lineas.join('\n') + '\n'
}

function mesAnterior(periodo) {
  const [y, m] = periodo.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

function mesActual(fecha) {
  return fecha.slice(0, 7)
}

async function hayResumenDiarioEnSemana(semana) {
  const info = parsearSemanaISO(semana)
  if (!info) return false
  for (const dia of info.dias) {
    if (await existeResumen('dia', dia)) return true
  }
  return false
}

function hayNotaEnDias(notas, dias) {
  const set = new Set(dias)
  return notas.some((n) => set.has(n.fecha))
}

async function hayResumenEnMes(periodo, notas) {
  if (await existeResumen('mes', periodo)) return true
  const semanas = semanasQueTocanMes(periodo) || []
  for (const s of semanas) {
    if (await existeResumen('semana', s)) return true
  }
  const dias = diasDeMes(periodo) || []
  for (const d of dias) {
    if (await existeResumen('dia', d)) return true
  }
  return hayNotaEnDias(notas, dias)
}

function inicioPeriodoFaltante(tipo, periodo) {
  if (tipo === 'dia') return periodo
  if (tipo === 'semana') return parsearSemanaISO(periodo)?.inicio || periodo
  if (tipo === 'mes') return `${periodo}-01`
  return periodo
}

async function calcularFaltan(notasCache) {
  const notas = notasCache || await listarNotasLocal()
  const hoy = fechaLocal()
  const faltan = []

  // Días anteriores a hoy con notas y sin resumen diario (últimos 14 días)
  for (let i = 14; i >= 1; i--) {
    const dia = sumarDias(hoy, -i)
    const tieneNotas = notas.some((n) => n.fecha === dia)
    if (tieneNotas && !(await existeResumen('dia', dia))) {
      faltan.push({ tipo: 'dia', periodo: dia })
    }
  }

  // Semanas ISO terminadas (anteriores a la actual) con algún resumen diario o nota y sin resumen semanal (últimas 4)
  const semanaActual = semanaISODeFecha(hoy)
  const lunesActual = inicioSemanaISO(hoy)
  for (let i = 1; i <= 4; i++) {
    const d = parsearFechaLocal(lunesActual)
    d.setDate(d.getDate() - 7 * i)
    const sem = semanaISODeFecha(fechaLocal(d))
    if (sem === semanaActual) continue
    if (await existeResumen('semana', sem)) continue
    const info = parsearSemanaISO(sem)
    if (!info) continue
    const tieneDiario = await hayResumenDiarioEnSemana(sem)
    const tieneNotas = hayNotaEnDias(notas, info.dias)
    if (tieneDiario || tieneNotas) faltan.push({ tipo: 'semana', periodo: sem })
  }

  // Meses terminados con algún resumen o nota y sin resumen mensual (últimos 2)
  const mesAct = mesActual(hoy)
  let m = mesAnterior(mesAct)
  for (let i = 0; i < 2; i++) {
    const mes = m
    if (!(await existeResumen('mes', mes))) {
      const dias = diasDeMes(mes) || []
      const semanas = semanasQueTocanMes(mes) || []
      const tieneDiario = await (async () => {
        for (const d of dias) if (await existeResumen('dia', d)) return true
        return false
      })()
      const tieneSemanal = await (async () => {
        for (const s of semanas) if (await existeResumen('semana', s)) return true
        return false
      })()
      const tieneNotas = hayNotaEnDias(notas, dias)
      if (tieneDiario || tieneSemanal || tieneNotas) faltan.push({ tipo: 'mes', periodo: mes })
    }
    m = mesAnterior(m)
  }

  const ordenTipo = { dia: 0, semana: 1, mes: 2 }
  faltan.sort((a, b) => {
    const ta = ordenTipo[a.tipo] ?? 9
    const tb = ordenTipo[b.tipo] ?? 9
    if (ta !== tb) return ta - tb
    const ca = inicioPeriodoFaltante(a.tipo, a.periodo)
    const cb = inicioPeriodoFaltante(b.tipo, b.periodo)
    return ca.localeCompare(cb)
  })
  return faltan.map((f) => `${f.tipo} ${f.periodo}`)
}

function errorUso(msg) {
  const err = new Error(msg)
  err.codigo = 1
  err.uso = true
  return err
}

function fechaHoraLocal(date = new Date()) {
  return `${fechaLocal(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function listarResumenes(tipo) {
  const dir = tipo === 'dia'
    ? path.join(DIR_RESUMENES, 'dias')
    : tipo === 'semana'
      ? path.join(DIR_RESUMENES, 'semanas')
      : path.join(DIR_RESUMENES, 'meses')
  let archivos = []
  try {
    archivos = (await readdir(dir, { withFileTypes: true }))
      .filter((f) => f.isFile() && f.name.endsWith('.md'))
      .map((f) => f.name.replace(/\.md$/, ''))
  } catch {
    return []
  }
  const re = tipo === 'dia' ? RE_DIA : tipo === 'semana' ? RE_SEMANA : RE_MES
  return archivos.filter((n) => re.test(n)).sort((a, b) => a.localeCompare(b))
}

function separarFrontmatterSimple(texto) {
  const normalizado = texto.replace(/\r\n/g, '\n')
  if (!normalizado.startsWith('---\n')) return { cuerpo: normalizado, tiene: false }
  const fin = normalizado.indexOf('\n---', 4)
  if (fin === -1) return { cuerpo: normalizado, tiene: false }
  const resto = normalizado.slice(fin + 4)
  return { cuerpo: resto.replace(/^\n/, ''), tiene: true }
}

function extraerSeccion(cuerpo, titulo) {
  const lineas = cuerpo.replace(/\r\n/g, '\n').split('\n')
  const objetivo = `## ${titulo}`.trim().toLowerCase()
  let dentro = false
  const salida = []
  for (const linea of lineas) {
    const m = linea.match(/^##\s+(.+?)\s*$/)
    if (m) {
      if (dentro) break
      if (`## ${m[1].trim()}`.toLowerCase() === objetivo) {
        dentro = true
        continue
      }
    }
    if (dentro) salida.push(linea)
  }
  if (!dentro) return null
  while (salida.length && salida[0].trim() === '') salida.shift()
  while (salida.length && salida[salida.length - 1].trim() === '') salida.pop()
  return salida.join('\n')
}

function primerasLineasCuerpo(cuerpo, n) {
  const lineas = cuerpo.replace(/\r\n/g, '\n').split('\n')
  // saltar líneas vacías iniciales
  while (lineas.length && lineas[0].trim() === '') lineas.shift()
  return lineas.slice(0, n).join('\n').trimEnd()
}

async function contexto(notasCache) {
  const notas = notasCache || await listarNotasLocal()
  const hoy = fechaLocal()
  const desde7 = sumarDias(hoy, -6)
  const lineas = []

  // 1. Último resumen diario existente (completo)
  lineas.push('## Último resumen diario')
  const dias = await listarResumenes('dia')
  const ultimoDia = dias.length ? dias[dias.length - 1] : null
  if (ultimoDia) {
    const contenido = await leerResumen('dia', ultimoDia)
    lineas.push('')
    lineas.push((contenido || '').trimEnd() || '(nada)')
  } else {
    lineas.push('')
    lineas.push('(nada)')
  }
  lineas.push('')

  // 2. Último resumen semanal existente
  lineas.push('## Último resumen semanal')
  const semanas = await listarResumenes('semana')
  const ultimaSemana = semanas.length ? semanas[semanas.length - 1] : null
  if (ultimaSemana) {
    const contenido = await leerResumen('semana', ultimaSemana) || ''
    const { cuerpo } = separarFrontmatterSimple(contenido)
    const enUnaLinea = extraerSeccion(cuerpo, 'En una línea')
    lineas.push('')
    if (enUnaLinea !== null && enUnaLinea.trim() !== '') {
      lineas.push(enUnaLinea.trimEnd())
    } else {
      const primeras = primerasLineasCuerpo(cuerpo, 5)
      lineas.push(primeras || '(nada)')
    }
  } else {
    lineas.push('')
    lineas.push('(nada)')
  }
  lineas.push('')

  // 3. Notas últimos 7 días con estado bloqueado o en-curso
  lineas.push('## Notas bloqueadas o en curso (últimos 7 días)')
  const bloqueadas = notas
    .filter((n) => n.fecha >= desde7 && n.fecha <= hoy && (n.estado === 'bloqueado' || n.estado === 'en-curso'))
    .sort((a, b) => `${a.fecha} ${a.hora} ${a.id}`.localeCompare(`${b.fecha} ${b.hora} ${b.id}`))
  if (bloqueadas.length) {
    lineas.push('')
    for (const n of bloqueadas) {
      const partes = [`- ${n.fecha}`, n.agente || '(sin agente)']
      if (n.proyecto) partes.push(`[${n.proyecto}]`)
      partes.push(n.tarea || '(sin tarea)')
      partes.push(`(${n.estado})`)
      lineas.push(partes.join(' - '))
    }
  } else {
    lineas.push('')
    lineas.push('(nada)')
  }
  lineas.push('')

  // 4. Casillas abiertas de los últimos 7 días
  lineas.push('## Casillas abiertas (últimos 7 días)')
  const abiertas = []
  for (const n of notas) {
    if (n.fecha < desde7 || n.fecha > hoy) continue
    for (const sec of n.secciones || []) {
      for (const b of sec.bloques || []) {
        if (b.tipo === 'tarea' && !b.hecho) {
          abiertas.push({ fecha: n.fecha, agente: n.agente || '(sin agente)', texto: b.texto || '' })
        }
      }
    }
  }
  abiertas.sort((a, b) => `${a.fecha} ${a.agente} ${a.texto}`.localeCompare(`${b.fecha} ${b.agente} ${b.texto}`))
  if (abiertas.length) {
    lineas.push('')
    for (const c of abiertas) {
      lineas.push(`- ${c.fecha} - ${c.agente} - ${c.texto}`)
    }
  } else {
    lineas.push('')
    lineas.push('(nada)')
  }
  lineas.push('')

  // 5. Salida de faltan
  lineas.push('## Resúmenes que faltan')
  const faltan = await calcularFaltan(notas)
  lineas.push('')
  if (faltan.length) {
    for (const f of faltan) lineas.push(f)
  } else {
    lineas.push('(nada)')
  }
  lineas.push('')

  return lineas.join('\n')
}

function validarPeriodo(tipo, periodo) {
  if (tipo === 'dia') {
    if (!esFechaValida(periodo)) throw errorUso(`Fecha inválida: ${periodo}. Usa AAAA-MM-DD.`)
    return
  }
  if (tipo === 'semana') {
    if (!parsearSemanaISO(periodo)) throw errorUso(`Semana inválida: ${periodo}. Usa AAAA-Www.`)
    return
  }
  if (tipo === 'mes') {
    if (!esMesValido(periodo)) throw errorUso(`Mes inválido: ${periodo}. Usa AAAA-MM.`)
    return
  }
  throw errorUso(`Tipo inválido: ${tipo}. Usa dia, semana o mes.`)
}

async function leerStdin() {
  const trozos = []
  for await (const trozo of process.stdin) trozos.push(trozo)
  return Buffer.concat(trozos).toString('utf8')
}

async function guardar(tipo, periodo, texto) {
  validarPeriodo(tipo, periodo)
  const ruta = rutaResumen(tipo, periodo)
  await mkdir(path.dirname(ruta), { recursive: true })

  let contenido = texto.replace(/\r\n/g, '\n')
  if (contenido.length === 0) contenido = '\n'
  if (!contenido.endsWith('\n')) contenido += '\n'

  if (!contenido.startsWith('---\n')) {
    const fm = ['---', `tipo: ${tipo}`, `periodo: ${periodo}`, `creado: ${fechaHoraLocal()}`, '---', '']
    contenido = fm.join('\n') + '\n' + contenido
  }

  const tmp = path.join(path.dirname(ruta), `.${path.basename(ruta)}.${process.pid}.${Date.now()}.tmp`)
  await writeFile(tmp, contenido, 'utf8')
  await rename(tmp, ruta)
  return ruta
}

function mesHaceTresMeses(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth() - 3, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

function tieneCasillaAbierta(nota) {
  for (const seccion of nota.secciones || []) {
    for (const bloque of seccion.bloques || []) {
      if (bloque.tipo === 'tarea' && !bloque.hecho) return true
    }
  }
  return false
}

async function archivar(periodo, { dryRun = false } = {}) {
  if (!esMesValido(periodo)) {
    const msg = `Mes inválido: ${periodo}. Usa AAAA-MM.\n`
    try { writeSync(2, msg) } catch { process.stderr.write(msg) }
    process.exit(1)
  }

  const rutaResumenMes = rutaResumen('mes', periodo)
  if (!existsSync(rutaResumenMes)) {
    throw errorUso(`No existe el resumen mensual: ${rutaResumenMes}`)
  }

  let dias = []
  try {
    dias = (await readdir(DIR_NOTAS, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && RE_DIA.test(d.name) && d.name.startsWith(periodo))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b))
  } catch {
    dias = []
  }

  const candidatos = []
  for (const dia of dias) {
    let archivos = []
    try {
      archivos = (await readdir(path.join(DIR_NOTAS, dia), { withFileTypes: true }))
        .filter((f) => f.isFile() && f.name.endsWith('.md'))
        .map((f) => f.name)
        .sort((a, b) => a.localeCompare(b))
    } catch {
      continue
    }
    for (const archivo of archivos) {
      candidatos.push({ dia, archivo, rutaRel: `notas/${dia}/${archivo}` })
    }
  }

  if (candidatos.length === 0) {
    process.stdout.write(`No hay notas para archivar en ${periodo}.\n`)
    return
  }

  let movidas = 0
  let quedadas = 0
  const dirsAfectados = new Set()

  for (const c of candidatos) {
    const abs = path.join(RAIZ, c.rutaRel)
    let texto
    try {
      texto = await readFile(abs, 'utf8')
    } catch {
      process.stdout.write(`Se queda: ${c.rutaRel} (no se pudo leer)\n`)
      quedadas++
      continue
    }

    let nota
    try {
      nota = parsearNota(texto, c.rutaRel)
    } catch {
      process.stdout.write(`Se queda: ${c.rutaRel} (no se pudo parsear)\n`)
      quedadas++
      continue
    }

    if (tieneCasillaAbierta(nota)) {
      process.stdout.write(`Se queda: ${c.rutaRel} (tiene casillas abiertas)\n`)
      quedadas++
      continue
    }

    const destinoRel = path.join('archivo', periodo, c.dia, c.archivo)
    const destinoAbs = path.join(RAIZ, destinoRel)
    if (!dryRun) {
      await mkdir(path.dirname(destinoAbs), { recursive: true })
      await rename(abs, destinoAbs)
      dirsAfectados.add(path.join(DIR_NOTAS, c.dia))
    }
    process.stdout.write(`Archivada: ${c.rutaRel} -> ${destinoRel}\n`)
    movidas++
  }

  if (!dryRun) {
    for (const dir of [...dirsAfectados].sort((a, b) => b.localeCompare(a))) {
      try {
        const restantes = await readdir(dir)
        if (restantes.length === 0) await rmdir(dir)
      } catch {
        // ignorar
      }
    }
  }

  process.stdout.write(`Total: ${movidas} archivada(s), ${quedadas} se queda(n).\n`)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    process.stdout.write(USO)
    return
  }

  const sub = args[0]

  if (sub === 'material') {
    const tipo = args[1]
    if (!['dia', 'semana', 'mes'].includes(tipo)) {
      throw errorUso(`Subcomando de material inválido: ${tipo || '(vacío)'}. Usa dia, semana o mes.`)
    }
    const hoy = fechaLocal()
    let periodo = args[2]
    if (!periodo) {
      if (tipo === 'dia') periodo = hoy
      else if (tipo === 'semana') {
        const lunesActual = inicioSemanaISO(hoy)
        const d = parsearFechaLocal(lunesActual)
        d.setDate(d.getDate() - 7)
        periodo = semanaISODeFecha(fechaLocal(d))
      } else if (tipo === 'mes') {
        periodo = mesAnterior(mesActual(hoy))
      }
    }
    const notas = await listarNotasLocal()
    let salida
    if (tipo === 'dia') salida = await materialDia(periodo, notas)
    else if (tipo === 'semana') salida = await materialSemana(periodo, notas)
    else salida = await materialMes(periodo, notas)
    process.stdout.write(salida)
    return
  }

  if (sub === 'faltan') {
    const notas = await listarNotasLocal()
    const faltan = await calcularFaltan(notas)
    process.stdout.write(faltan.join('\n') + (faltan.length ? '\n' : ''))
    return
  }

  if (sub === 'contexto') {
    const notas = await listarNotasLocal()
    const salida = await contexto(notas)
    process.stdout.write(salida.endsWith('\n') ? salida : salida + '\n')
    return
  }

  if (sub === 'guardar') {
    const tipo = args[1]
    const periodo = args[2]
    if (!['dia', 'semana', 'mes'].includes(tipo)) {
      throw errorUso(`Tipo inválido: ${tipo || '(vacío)'}. Usa dia, semana o mes.`)
    }
    if (!periodo) throw errorUso('Falta el periodo. Uso: guardar <dia|semana|mes> <periodo>')
    const texto = await leerStdin()
    const ruta = await guardar(tipo, periodo, texto)
    process.stdout.write(ruta + '\n')
    return
  }

  if (sub === 'archivar') {
    const dryRun = args.includes('--dry-run')
    const posicionales = args.slice(1).filter((a) => a !== '--dry-run')
    const periodo = posicionales[0] || mesHaceTresMeses()
    await archivar(periodo, { dryRun })
    return
  }

  throw errorUso(`Subcomando desconocido: ${sub}`)
}

const esPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (esPrincipal) {
  main().catch((err) => {
    const msg = err?.message || String(err)
    const salida = msg.endsWith('\n') ? msg : msg + '\n'
    process.stderr.write(salida)
    process.exit(1)
  })
}
