/* Repinta la página: pestañas, vista activa, cabecera y foco. */

import { el } from './dom.js'
import { estado, notasFiltradas } from './estado.js'
import { esc } from './inline.js'
import { renderHoy } from './render-hoy.js'
import { renderCompletados, renderPendientes } from './render-listas.js'
import { renderResumenes } from './render-resumenes.js'
import { renderTodo } from './render-todo.js'
import { completadosDe, esNotaCompletadaEstado, esNotaPendienteEstado, etiquetaDia, hoyISO, pendientesDe } from './util.js'

export function render() {
  const filtradas = notasFiltradas()
  const todosLosPendientes = estado.notas.reduce(
    (n, nota) => n + pendientesDe(nota).length + (esNotaPendienteEstado(nota) ? 1 : 0),
    0,
  ) + estado.proyectosPendientes.reduce((n, proyecto) => n + proyecto.tareas.length, 0)
  const todosLosCompletados = estado.notas.reduce(
    (n, nota) => n + completadosDe(nota).length + (esNotaCompletadaEstado(nota) ? 1 : 0),
    0,
  )

  if (el.copiarResumen) {
    if (estado.vista === 'hoy') {
      el.copiarResumen.style.display = ''
    } else {
      el.copiarResumen.style.display = 'none'
      if (estado.timerResumen) {
        clearTimeout(estado.timerResumen)
        estado.timerResumen = null
      }
      el.copiarResumen.textContent = 'Copiar resumen'
    }
  }

  // contadores de pestañas
  const conteos = {
    hoy: estado.notas.filter((n) => n.fecha === hoyISO()).length,
    pendientes: todosLosPendientes,
    todo: estado.notas.length,
    completados: todosLosCompletados,
    resumenes: estado.resumenes.length,
  }

  const etiquetasVista = {
    hoy: 'Hoy',
    pendientes: 'Pendientes',
    todo: 'Todo',
    completados: 'Completados',
    resumenes: 'Resúmenes',
  }

  for (const boton of el.pestanas) {
    const vista = boton.dataset.vista
    boton.setAttribute('aria-selected', String(vista === estado.vista))
    boton.innerHTML = `${etiquetasVista[vista]}${
      conteos[vista] ? `<span class="contador">${conteos[vista]}</span>` : ''
    }`
  }

  let html = ''
  if (estado.vista === 'hoy') html = renderHoy(filtradas)
  else if (estado.vista === 'pendientes') html = renderPendientes(filtradas)
  else if (estado.vista === 'completados') html = renderCompletados(filtradas)
  else if (estado.vista === 'resumenes') html = renderResumenes()
  else html = renderTodo(filtradas)

  el.vista.innerHTML = html

  // resumen global
  const ultima = estado.notas[0]
  if (estado.notas.length) {
    const partes = [
      `${estado.notas.length} nota${estado.notas.length === 1 ? '' : 's'}`,
      `${todosLosPendientes} pendiente${todosLosPendientes === 1 ? '' : 's'}`,
    ]
    if (ultima) partes.push(`Última nota: ${etiquetaDia(ultima.fecha)}`)
    el.resumen.innerHTML = partes.map((p) => `<span class="resumen-dato">${esc(p)}</span>`).join('')
  } else {
    el.resumen.innerHTML = '<span class="resumen-dato">Sin notas todavía</span>'
  }

  // foco sobre una nota concreta
  if (estado.foco) {
    const objetivo = document.getElementById(`nota-${estado.foco}`)
    if (objetivo) {
      objetivo.classList.add('resaltada')
      objetivo.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setTimeout(() => objetivo.classList.remove('resaltada'), 2200)
    }
    estado.foco = null
  }
}
