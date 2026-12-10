/* Peticiones al servidor de Bitácora (o al índice estático). */

import { estado } from './estado.js'

export async function cargar() {
  const fuentes = ['/api/notas', 'notas/index.json']
  let ultimoError = null

  for (let i = 0; i < fuentes.length; i++) {
    const url = fuentes[i]
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const datos = await res.json()
      estado.notas = Array.isArray(datos.notas) ? datos.notas : []
      estado.modoEstatico = i === 1
      await cargarTareasProyectos()
      await cargarResumenes()
      return
    } catch (error) {
      ultimoError = error
    }
  }

  throw ultimoError || new Error('sin fuente de notas')
}

/**
 * Tareas de los TODO.md de proyectos. Es opcional: en modo estático, o si el
 * endpoint falla, las notas y los resúmenes siguen funcionando sin ellas.
 */
async function cargarTareasProyectos() {
  try {
    const res = await fetch('/api/todos-proyectos', { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const datos = await res.json()
    estado.proyectosPendientes = Array.isArray(datos.proyectos)
      ? datos.proyectos
          .filter((proyecto) => proyecto && typeof proyecto.nombre === 'string' && Array.isArray(proyecto.tareas))
          .map((proyecto) => ({
            nombre: proyecto.nombre,
            tareas: proyecto.tareas
              .filter((tarea) => tarea && typeof tarea.texto === 'string')
              .map((tarea) => ({ texto: tarea.texto })),
          }))
          .filter((proyecto) => proyecto.tareas.length > 0)
      : []
  } catch {
    estado.proyectosPendientes = []
  }
}

/** Los resúmenes son opcionales: si el endpoint no existe, la vista queda vacía. */
async function cargarResumenes() {
  try {
    const res = await fetch('/api/resumenes', { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const datos = await res.json()
    estado.resumenes = Array.isArray(datos.resumenes)
      ? datos.resumenes.filter(
          (r) =>
            r &&
            typeof r.tipo === 'string' &&
            typeof r.periodo === 'string' &&
            typeof r.contenido === 'string',
        )
      : []
  } catch {
    estado.resumenes = []
  }
}

export function enviarJSON(url, datos) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(datos),
  })
}
