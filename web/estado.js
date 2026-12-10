/* Estado compartido de la app y las consultas que dependen de él. */

import { textoDeNota } from './util.js'

export const VISTAS = ['hoy', 'pendientes', 'todo', 'completados', 'resumenes']

export const estado = {
  notas: [],
  resumenes: [],
  // Tareas abiertas/en curso de los TODO.md de proyectos; nunca se atribuyen a un agente.
  proyectosPendientes: [],
  vista: vistaDeHash(),
  q: '',
  agente: 'todos',
  proyecto: 'todos',
  dia: null,
  rango: null,
  foco: null,
  modoEstatico: false,
  apiPendienteOk: true,
  // Filas marcadas como hecho que aún se muestran (transición de ~1,5 s) antes de salir de la lista.
  marcasRecientes: [],
  marcasRecientesEstado: [],
  // Toast de deshacer: { ruta, linea, deshacer } donde deshacer es el valor con el que se llama al API.
  toast: null,
  timerMarca: null,
  timerMarcaEstado: null,
  timerToast: null,
  // Temporizador del texto «Copiado» del botón de resumen.
  timerResumen: null,
}

export function vistaDeHash() {
  const hash = location.hash.replace(/^#/, '')
  return VISTAS.includes(hash) ? hash : 'hoy'
}

export function notasFiltradas() {
  const q = estado.q.trim().toLowerCase()
  return estado.notas.filter((nota) => {
    if (estado.agente !== 'todos' && nota.agente !== estado.agente) return false
    if (estado.proyecto !== 'todos') {
      const proyectoNota = nota.proyecto || ''
      if (proyectoNota !== estado.proyecto) return false
    }
    if (q) {
      const texto = textoDeNota(nota)
      const proyectoNota = (nota.proyecto || '').toLowerCase()
      if (!texto.includes(q) && !proyectoNota.includes(q)) return false
    }
    return true
  })
}

export function puedeMarcarPendientes() {
  if (estado.modoEstatico) return false
  if (estado.apiPendienteOk === false) return false
  return true
}

/** Proyectos con pendientes externos visibles según la búsqueda y los filtros. */
export function proyectosPendientesFiltrados() {
  // Las tareas de TODO.md no tienen agente: se ocultan al filtrar por uno.
  if (estado.agente !== 'todos') return []

  const q = estado.q.trim().toLowerCase()
  return estado.proyectosPendientes
    .filter((proyecto) => proyecto && typeof proyecto.nombre === 'string' && Array.isArray(proyecto.tareas))
    .filter((proyecto) => estado.proyecto === 'todos' || proyecto.nombre === estado.proyecto)
    .map((proyecto) => ({
      nombre: proyecto.nombre,
      tareas: proyecto.tareas
        .filter((tarea) => tarea && typeof tarea.texto === 'string')
        .filter(
          (tarea) => !q || proyecto.nombre.toLowerCase().includes(q) || tarea.texto.toLowerCase().includes(q),
        ),
    }))
    .filter((proyecto) => proyecto.tareas.length > 0)
}
