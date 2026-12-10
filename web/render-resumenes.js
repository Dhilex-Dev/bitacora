/* Vista de los resúmenes diarios, semanales y mensuales. */

import { esc, inline } from './inline.js'
import { estado } from './estado.js'
import { vacioHTML } from './render-notas.js'
import { capitalizar, fechaLarga, rangoDePeriodo } from './util.js'

function etiquetaPeriodo(tipo, periodo) {
  if (tipo === 'dia') return fechaLarga(periodo)
  if (tipo === 'mes') {
    const m = /^(\d{4})-(\d{2})$/.exec(periodo)
    if (!m) return periodo
    const fecha = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1))
    return capitalizar(fecha.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))
  }
  if (tipo === 'semana') {
    const rango = rangoDePeriodo('semana', periodo)
    if (rango) return `${fechaLarga(rango.desde)} — ${fechaLarga(rango.hasta)}`
  }
  return periodo
}

function quitarFrontmatterResumen(texto) {
  const normalizado = String(texto).replace(/\r\n/g, '\n')
  if (!normalizado.startsWith('---\n')) return normalizado
  const cierre = normalizado.indexOf('\n---', 4)
  if (cierre === -1) return normalizado
  return normalizado.slice(cierre + 4).replace(/^\n/, '')
}

/** Markdown mínimo del resumen; `inline` escapa el texto antes de formar HTML. */
function resumenContenidoHTML(texto) {
  const lineas = quitarFrontmatterResumen(texto).split('\n')
  const salida = []
  let lista = null
  const cerrarLista = () => {
    if (lista) {
      salida.push(`<ul class="resumen-lista">${lista.join('')}</ul>`)
      lista = null
    }
  }

  for (const linea of lineas) {
    const limpia = linea.trim()
    if (!limpia) {
      cerrarLista()
      continue
    }
    const titulo = /^#{1,6}\s+(.*)$/.exec(limpia)
    if (titulo) {
      cerrarLista()
      salida.push(`<h4 class="resumen-subtitulo">${inline(titulo[1])}</h4>`)
      continue
    }
    const item = /^[-*]\s+(.*)$/.exec(limpia)
    if (item) {
      if (!lista) lista = []
      lista.push(`<li>${inline(item[1])}</li>`)
      continue
    }
    cerrarLista()
    salida.push(`<p class="resumen-parrafo">${inline(limpia)}</p>`)
  }
  cerrarLista()
  return salida.join('') || '<p class="resumen-parrafo">(resumen vacío)</p>'
}

const TITULOS_RESUMEN = {
  dia: 'Resumen del día',
  semana: 'Resumen de la semana',
  mes: 'Resumen del mes',
}

function tarjetaResumenHTML(resumen) {
  const { tipo, periodo, contenido } = resumen
  const titulo = TITULOS_RESUMEN[tipo]
  if (!titulo) return ''
  const rango = rangoDePeriodo(tipo, periodo)
  const etiqueta = etiquetaPeriodo(tipo, periodo)
  return `
    <section class="resumen" data-resumen="${esc(tipo)}">
      <div class="resumen-cabecera">
        <div>
          <h2 class="resumen-titulo">${esc(titulo)}</h2>
          <p class="resumen-periodo">${esc(etiqueta)}</p>
        </div>
        ${
          rango
            ? `<button type="button" class="btn-ir-notas" data-resumen-tipo="${esc(tipo)}" data-resumen-periodo="${esc(
                periodo,
              )}" data-resumen-desde="${esc(rango.desde)}" data-resumen-hasta="${esc(rango.hasta)}">Ver notas del periodo</button>`
            : ''
        }
      </div>
      <div class="resumen-contenido">${resumenContenidoHTML(contenido)}</div>
    </section>`
}

export function renderResumenes() {
  const porTipo = new Map()
  for (const resumen of estado.resumenes) {
    if (TITULOS_RESUMEN[resumen.tipo] && !porTipo.has(resumen.tipo)) porTipo.set(resumen.tipo, resumen)
  }

  if (!porTipo.size) {
    return vacioHTML(
      'Sin resúmenes',
      '<p>Cuando un agente guarde un resumen con <code>pnpm run resumen -- guardar</code>, aparecerá aquí.</p>',
    )
  }

  return ['dia', 'semana', 'mes']
    .filter((tipo) => porTipo.has(tipo))
    .map((tipo) => tarjetaResumenHTML(porTipo.get(tipo)))
    .join('')
}
