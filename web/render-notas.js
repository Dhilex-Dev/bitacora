/* HTML de notas, bloques, grupos por día y vacíos. */

import { esc, inline } from './inline.js'
import { estado, puedeMarcarPendientes } from './estado.js'
import { acortarRutas, capitalizar, etiquetaDia, recortarHecho, tonoAgente } from './util.js'

export function bloqueHTML(bloque, nota, tituloSeccion = '') {
  if (bloque.tipo === 'tarea') {
    const hecho = bloque.hecho ? true : false
    const linea = bloque.linea
    const deshabilitado = !puedeMarcarPendientes() || linea === undefined || linea === null
    const title = deshabilitado
      ? (estado.modoEstatico || estado.apiPendienteOk === false)
        ? 'Solo lectura (sin endpoint /api/pendiente disponible)'
        : 'No se puede marcar este pendiente'
      : ''
    return `<li class="tarea ${hecho ? 'hecha' : ''}">
      <label class="tarea-label">
        <input type="checkbox" class="tarea-check" data-ruta="${esc(nota?.ruta || '')}" data-linea="${linea}" data-hecho="${hecho ? '1' : '0'}" ${hecho ? 'checked' : ''} ${deshabilitado ? 'disabled' : ''} aria-label="${esc(bloque.texto)}" ${title ? `title="${esc(title)}"` : ''}>
        <span class="tarea-texto">${inline(bloque.texto)}</span>
      </label>
    </li>`
  }
  if (bloque.tipo === 'vineta') {
    const texto = acortarRutas(bloque.texto)
    const esHecho = String(tituloSeccion || '').trim().toLowerCase() === 'hecho'
    const corto = esHecho ? recortarHecho(texto) : null
    if (corto) {
      return `<li class="vineta-larga"><span class="vineta-resumen">${inline(corto)}</span><details class="ver-detalle"><summary>ver detalle</summary><div class="detalle-completo">${inline(texto)}</div></details></li>`
    }
    return `<li>${inline(texto)}</li>`
  }
  return `<li class="texto">${inline(acortarRutas(bloque.texto))}</li>`
}

export function notaHTML(nota, { timeline = false } = {}) {
  const tono = tonoAgente(nota.agente)
  const estadoClase = nota.estado ? `estado-${nota.estado}` : ''
  const estadoMarcador = nota.estado ? `marcador-${nota.estado}` : 'marcador-sin-estado'
  const proyecto = nota.proyecto && String(nota.proyecto).trim() ? nota.proyecto : ''
  const avisos = Array.isArray(nota.avisos) ? nota.avisos.filter(Boolean) : []

  const secciones = nota.secciones
    .map(
      (s) => `
        <section class="seccion">
          ${s.titulo ? `<h4>${esc(capitalizar(s.titulo))}</h4>` : ''}
          <ul class="bloques">${s.bloques.map((b) => bloqueHTML(b, nota, s.titulo)).join('')}</ul>
        </section>`,
    )
    .join('')

  const meta = `
          <div class="nota-meta">
            <span class="chip"><i class="punto" style="background:hsl(${tono} 45% 46%)"></i>${esc(nota.agente)}</span>
            ${proyecto ? `<span class="chip chip-proyecto" title="Proyecto">${esc(proyecto)}</span>` : ''}
            ${!timeline && nota.hora ? `<span>${esc(nota.hora)}</span>` : ''}
            ${nota.estado ? `<span class="estado ${estadoClase}">${esc(capitalizar(nota.estado.replace(/-/g, ' ')))}</span>` : ''}
            ${avisos.length ? `<details class="avisos" title="Avisos de formato"><summary>⚠ ${avisos.length}</summary><ul>${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></details>` : ''}
          </div>`

  const cuerpo = `
      <div class="nota-cabecera">
        <div>
          ${nota.tarea ? `<h3 class="nota-titulo">${esc(capitalizar(nota.tarea))}</h3>` : ''}
          ${meta}
        </div>
      </div>
      ${secciones || '<p class="texto">Nota vacía.</p>'}`

  if (timeline) {
    return `
    <div class="linea-tiempo-item">
      <div class="linea-tiempo-hora">${esc(nota.hora || '—')}</div>
      <div class="linea-tiempo-eje" aria-hidden="true"><span class="linea-tiempo-marcador ${estadoMarcador}"></span></div>
      <article class="nota linea-tiempo-nota" id="nota-${esc(nota.id)}">
        ${cuerpo}
      </article>
    </div>`
  }

  return `
    <article class="nota" id="nota-${esc(nota.id)}">
      ${cuerpo}
    </article>`
}

export function grupoDiaHTML(fecha, notas) {
  return `
    <section class="dia">
      <div class="dia-cabecera">
        <h2 class="dia-titulo">${esc(etiquetaDia(fecha))}</h2>
        <span class="contador">${notas.length} nota${notas.length === 1 ? '' : 's'}</span>
      </div>
      <div class="linea-tiempo">${notas.map((n) => notaHTML(n, { timeline: true })).join('')}</div>
    </section>`
}

export function vacioHTML(titulo, detalle) {
  return `<div class="vacio"><strong>${esc(titulo)}</strong>${detalle}</div>`
}
