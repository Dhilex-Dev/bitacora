/* Selectores de agente y proyecto, y preferencias guardadas. */

import { el } from './dom.js'
import { estado } from './estado.js'
import { esc } from './inline.js'

export function poblarAgentes() {
  const agentes = [...new Set(estado.notas.map((n) => n.agente).filter(Boolean))].sort()
  if (estado.agente !== 'todos' && !agentes.includes(estado.agente)) estado.agente = 'todos'

  el.filtro.innerHTML =
    '<option value="todos">Todos los agentes</option>' +
    agentes.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('')
  el.filtro.value = estado.agente
}

export function poblarProyectos() {
  const nombres = [
    ...estado.notas.map((n) => n.proyecto),
    ...estado.proyectosPendientes.map((p) => p.nombre),
  ]
  const proyectos = [...new Set(nombres.filter((p) => p && String(p).trim()))].sort()
  if (el.filtroProyecto) {
    if (proyectos.length === 0) {
      el.filtroProyecto.style.display = 'none'
      estado.proyecto = 'todos'
      el.filtroProyecto.value = 'todos'
      return
    }
    el.filtroProyecto.style.display = ''
    if (estado.proyecto !== 'todos' && !proyectos.includes(estado.proyecto)) estado.proyecto = 'todos'
    el.filtroProyecto.innerHTML =
      '<option value="todos">Todos los proyectos</option>' +
      proyectos.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')
    el.filtroProyecto.value = estado.proyecto
  }
}

export function guardarPreferencias() {
  try {
    localStorage.setItem(
      'bitacora-pref',
      JSON.stringify({ agente: estado.agente, proyecto: estado.proyecto }),
    )
  } catch {}
}

export function cargarPreferencias() {
  try {
    const raw = localStorage.getItem('bitacora-pref')
    if (!raw) return
    const datos = JSON.parse(raw)
    if (datos.agente) estado.agente = datos.agente
    if (datos.proyecto) estado.proyecto = datos.proyecto
    estado.q = ''
    if (el.buscar) el.buscar.value = ''
  } catch {
    estado.q = ''
    if (el.buscar) el.buscar.value = ''
  }
}
