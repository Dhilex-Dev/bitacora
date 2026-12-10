/* Vistas Pendientes y Completados. */

import { esc, inline } from './inline.js'
import { estado, proyectosPendientesFiltrados, puedeMarcarPendientes } from './estado.js'
import { vacioHTML } from './render-notas.js'
import {
  capitalizar,
  completadosDe,
  esNotaCompletadaEstado,
  esNotaPendienteEstado,
  etiquetaDia,
  pendientesDe,
  tonoAgente,
} from './util.js'

export function filasDeTareas(notas, hecho) {
  const filas = []
  for (const nota of notas) {
    const lista = hecho ? completadosDe(nota) : pendientesDe(nota)
    for (const pend of lista) {
      filas.push({
        nota,
        texto: typeof pend === 'string' ? pend : pend.texto,
        linea: typeof pend === 'string' ? undefined : pend.linea,
        hecho,
      })
    }
  }
  return filas
}

export function filaPendienteHTML({ nota, texto, linea, hecho, saliendo }) {
  const deshabilitado = !puedeMarcarPendientes() || linea === undefined || linea === null
  const title = deshabilitado
    ? (estado.modoEstatico || estado.apiPendienteOk === false)
      ? 'Solo lectura (sin endpoint /api/pendiente disponible)'
      : 'No se puede marcar este pendiente'
    : ''
  const tono = tonoAgente(nota.agente)
  const partes = [
    `<span class="origen-parte"><span class="punto" style="background:hsl(${tono} 45% 46%)"></span>${esc(nota.agente || '')}</span>`,
  ]
  if (nota.tarea) partes.push(`<span class="origen-parte">${esc(capitalizar(nota.tarea))}</span>`)
  if (nota.hora) partes.push(`<span class="origen-parte">${esc(nota.hora)}</span>`)
  return `
    <li class="pendiente${hecho ? ' hecho' : ''}${saliendo ? ' saliendo' : ''}" role="button" tabindex="0" data-abrir="${esc(nota.id)}" data-fecha="${esc(nota.fecha)}" aria-label="${esc(texto)}">
      <span class="toque">
        <input type="checkbox" class="pendiente-check" data-ruta="${esc(nota.ruta || '')}" data-linea="${linea}" aria-label="${esc(texto)}" ${hecho ? 'checked' : ''} ${deshabilitado ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>
      </span>
      <span class="texto-pendiente">${inline(capitalizar(texto))}</span>
      <span class="origen">${partes.join('')}</span>
      <span class="abrir" aria-hidden="true">›</span>
    </li>`
}

export function filaNotaEstadoHTML({ nota, saliendo }) {
  const anterior = nota.estado
  const hecho = anterior === 'hecho'
  const siguiente = hecho ? 'en-curso' : 'hecho'
  const deshabilitado = estado.modoEstatico || estado.apiPendienteOk === false
  const title = deshabilitado ? 'Solo lectura (sin endpoint disponible)' : ''
  const tono = tonoAgente(nota.agente)
  const partes = [
    `<span class="origen-parte"><span class="punto" style="background:hsl(${tono} 45% 46%)"></span>${esc(nota.agente || '')}</span>`,
  ]
  if (nota.proyecto) partes.push(`<span class="origen-parte">${esc(nota.proyecto)}</span>`)
  if (nota.hora) partes.push(`<span class="origen-parte">${esc(nota.hora)}</span>`)
  const estadoClase = `estado-${String(anterior || '').replace(/[^a-z-]/g, '')}`
  return `
    <li class="pendiente${hecho ? ' hecho' : ''}${saliendo ? ' saliendo' : ''}" role="button" tabindex="0" data-abrir="${esc(nota.id)}" data-fecha="${esc(nota.fecha)}" aria-label="${esc(nota.tarea || '')}">
      <span class="toque">
        <input type="checkbox" class="estado-check" data-ruta="${esc(nota.ruta || '')}" data-anterior="${esc(anterior || '')}" data-siguiente="${esc(siguiente)}" aria-label="${esc(nota.tarea || '')}" ${hecho ? 'checked' : ''} ${deshabilitado ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>
      </span>
      <span class="texto-pendiente">${inline(capitalizar(nota.tarea || '(sin tarea)'))}</span>
      <span class="origen">${partes.join('')}<span class="origen-parte"><span class="chip-estado ${estadoClase}">${esc(capitalizar(String(anterior || '').replace(/-/g, ' ')))}</span></span></span>
      <span class="abrir" aria-hidden="true">›</span>
    </li>`
}

export function listaDiasHTML(filas, { tituloVacio, detalleVacio, unidad }) {
  if (!filas.length) {
    return vacioHTML(tituloVacio, detalleVacio)
  }

  const porDia = new Map()
  for (const fila of filas) {
    if (!porDia.has(fila.nota.fecha)) porDia.set(fila.nota.fecha, [])
    porDia.get(fila.nota.fecha).push(fila)
  }

  return [...porDia.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((fecha) => {
      const items = porDia
        .get(fecha)
        .map((fila) => (fila.tipo === 'estado' ? filaNotaEstadoHTML(fila) : filaPendienteHTML(fila)))
        .join('')
      const n = porDia.get(fecha).length
      return `
        <section class="dia">
          <div class="dia-cabecera">
            <h2 class="dia-titulo">${esc(etiquetaDia(fecha))}</h2>
            <span class="contador">${n} ${unidad}${n === 1 ? '' : 's'}</span>
          </div>
          <ul class="lista-pendientes">${items}</ul>
        </section>`
    })
    .join('')
}

export function listaProyectosHTML(proyectos) {
  return proyectos
    .map(
      (proyecto) => `
        <section class="dia">
          <div class="dia-cabecera">
            <h2 class="dia-titulo">${esc(proyecto.nombre)}</h2>
            <span class="contador">TODO.md · ${proyecto.tareas.length} tarea${proyecto.tareas.length === 1 ? '' : 's'}</span>
          </div>
          <ul class="lista-pendientes">
            ${proyecto.tareas
              .map(
                (tarea) => `
              <li class="pendiente pendiente-externo">
                <span class="toque" aria-hidden="true">•</span>
                <span class="texto-pendiente">${inline(tarea.texto)}</span>
                <span class="origen"><span class="origen-parte">TODO.md · solo lectura</span></span>
              </li>`,
              )
              .join('')}
          </ul>
        </section>`,
    )
    .join('')
}

export function renderPendientes(notas) {
  estado.marcasRecientes = estado.marcasRecientes.filter((m) => Date.now() - m.t < 1500)
  estado.marcasRecientesEstado = (estado.marcasRecientesEstado || []).filter((m) => Date.now() - m.t < 1500)

  const filas = filasDeTareas(notas, false)
  for (const nota of notas) {
    if (esNotaPendienteEstado(nota)) filas.push({ tipo: 'estado', nota, saliendo: false })
  }
  for (const m of estado.marcasRecientes) {
    const nota = estado.notas.find((n) => n.ruta === m.ruta) || m
    filas.push({ nota, texto: m.texto, linea: m.linea, hecho: true, saliendo: true })
  }
  for (const m of estado.marcasRecientesEstado || []) {
    const nota = estado.notas.find((n) => n.ruta === m.ruta)
    if (nota) filas.push({ tipo: 'estado', nota: { ...nota, estado: 'hecho' }, saliendo: true })
  }

  const proyectos = proyectosPendientesFiltrados()

  if (!filas.length && !proyectos.length) {
    if (estado.q) {
      return vacioHTML('Sin resultados', '<p>Ningún pendiente coincide con la búsqueda.</p>')
    }
    return vacioHTML('Sin pendientes', '<p>No hay tareas abiertas. Las tareas marcadas con <code>- [ ]</code> en las notas y los <code>TODO.md</code> de proyectos aparecerán aquí.</p>')
  }

  return listaProyectosHTML(proyectos) + (filas.length ? listaDiasHTML(filas, { unidad: 'pendiente' }) : '')
}

export function renderCompletados(notas) {
  const filas = filasDeTareas(notas, true)
  for (const nota of notas) {
    if (esNotaCompletadaEstado(nota)) filas.push({ tipo: 'estado', nota, saliendo: false })
  }

  if (!filas.length) {
    if (estado.q) {
      return vacioHTML('Sin resultados', '<p>Ninguna tarea completada coincide con la búsqueda.</p>')
    }
    return vacioHTML('Sin completados', '<p>Aún no hay tareas marcadas como hechas. Marca una casilla en una nota para verla aquí.</p>')
  }

  return listaDiasHTML(filas, { unidad: 'completado' })
}
