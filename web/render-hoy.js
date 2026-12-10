/* Vista Hoy y resumen del día. */

import { esc } from './inline.js'
import { notasFiltradas } from './estado.js'
import { notaHTML } from './render-notas.js'
import { etiquetaDia, horaActual, hoyISO } from './util.js'

export const COMANDO_NOTA = 'pnpm run nota -- --agente <nombre> --tarea "..."'

export function bloqueComandoNota() {
  return `
    <div class="comando-vacio">
      <code>${esc(COMANDO_NOTA)}</code>
      <button type="button" class="btn-copiar-comando" data-copiar-comando="${esc(COMANDO_NOTA)}">Copiar</button>
    </div>`
}

export function vacioTimelineHTML(texto, { mostrarComando = false, extra = '' } = {}) {
  return `
    <div class="linea-tiempo linea-tiempo-vacia">
      <div class="linea-tiempo-item">
        <div class="linea-tiempo-hora">${esc(horaActual())}</div>
        <div class="linea-tiempo-eje" aria-hidden="true"><span class="linea-tiempo-marcador marcador-hueco"></span></div>
        <div class="vacio-timeline">
          <p class="vacio-texto">${texto}</p>
          ${extra}
          ${mostrarComando ? bloqueComandoNota() : ''}
        </div>
      </div>
    </div>`
}

export function generarResumenHoy() {
  const hoy = hoyISO()
  const filtradas = notasFiltradas()
  const deHoy = filtradas.filter((n) => n.fecha === hoy)
  if (!deHoy.length) return ''
  const lineas = []
  lineas.push(`# Resumen ${hoy}`)
  lineas.push('')
  for (const nota of deHoy) {
    const cabecera = `### ${nota.hora || ''} · ${nota.agente || ''}${nota.tarea ? ` · ${nota.tarea}` : ''}${nota.estado ? ` (${nota.estado})` : ''}`
    lineas.push(cabecera.replace(/\s+·\s+$/g, ''))
    // Hecho
    const hechos = []
    const pendientes = []
    for (const seccion of nota.secciones || []) {
      for (const bloque of seccion.bloques || []) {
        if (bloque.tipo === 'tarea') {
          if (bloque.hecho) hechos.push(bloque.texto)
          else pendientes.push(bloque.texto)
        } else if (seccion.titulo && seccion.titulo.toLowerCase() === 'hecho' && bloque.tipo !== 'tarea') {
          hechos.push(bloque.texto)
        } else if (seccion.titulo && seccion.titulo.toLowerCase() === 'pendiente' && bloque.tipo !== 'tarea') {
          pendientes.push(bloque.texto)
        }
      }
    }
    if (hechos.length) {
      lineas.push('**Hecho**')
      for (const h of hechos) lineas.push(`- ${h}`)
      lineas.push('')
    }
    if (pendientes.length) {
      lineas.push('**Pendiente**')
      for (const p of pendientes) lineas.push(`- [ ] ${p}`)
      lineas.push('')
    } else if (!hechos.length) {
      // still include empty sections? but requirement says "Hecho + Pendiente abiertos" - include if exist
    }
    lineas.push('')
  }
  return lineas.join('\n')
}

export function renderHoy(notas) {
  const hoy = hoyISO()
  const deHoy = notas.filter((n) => n.fecha === hoy)

  if (!deHoy.length) {
    const ultima = notas[0]
    const extra = ultima
      ? `<p class="vacio-detalle">La última nota es de ${esc(etiquetaDia(ultima.fecha))}.</p>`
      : ''
    return vacioTimelineHTML('Aún no hay notas de hoy', { mostrarComando: true, extra })
  }

  return `<div class="linea-tiempo">${deHoy.map((n) => notaHTML(n, { timeline: true })).join('')}</div>`
}
