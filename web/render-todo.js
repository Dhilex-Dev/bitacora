/* Vista Todo, con filtro por día. */

import { esc } from './inline.js'
import { estado } from './estado.js'
import { grupoDiaHTML, vacioHTML } from './render-notas.js'
import { diasDe, etiquetaDia, fechaLarga } from './util.js'

export function renderTodo(notas) {
  if (!notas.length) {
    return vacioHTML(
      'Nada que mostrar',
      estado.q
        ? '<p>Ninguna nota coincide con la búsqueda.</p>'
        : '<p>Cuando un agente escriba una nota en <code>notas/</code>, aparecerá aquí.</p>',
    )
  }

  const filtroDia = estado.dia || null
  const rango =
    !filtroDia &&
    estado.rango &&
    typeof estado.rango.desde === 'string' &&
    typeof estado.rango.hasta === 'string' &&
    estado.rango.desde <= estado.rango.hasta
      ? estado.rango
      : null
  const visibles = filtroDia
    ? notas.filter((n) => n.fecha === filtroDia)
    : rango
      ? notas.filter((n) => n.fecha >= rango.desde && n.fecha <= rango.hasta)
      : notas

  if (!visibles.length) {
    const mensaje = filtroDia
      ? `No hay notas del ${esc(fechaLarga(filtroDia))}.`
      : `No hay notas entre ${esc(fechaLarga(rango.desde))} y ${esc(fechaLarga(rango.hasta))}.`
    return `<div class="filtro-rango"><p>${mensaje}</p><button type="button" data-dia="">Quitar filtro del periodo</button></div>` +
      vacioHTML('Sin notas en este periodo', '<p>El resumen enlaza a un periodo sin notas.</p>')
  }

  const dias = diasDe(visibles)
  const fechas = [...dias.keys()].sort((a, b) => b.localeCompare(a))
  const filtro = filtroDia

  const chips = `
    <div class="filtro-dias" role="group" aria-label="Filtrar por día">
      <button type="button" data-dia="" aria-pressed="${filtro || rango ? 'false' : 'true'}">Todos los días</button>
      ${fechas
        .map(
          (f) =>
            `<button type="button" data-dia="${esc(f)}" aria-pressed="${filtro === f}">${esc(etiquetaDia(f))} <span class="chip-cuenta">${dias.get(f).length}</span></button>`,
        )
        .join('')}
    </div>`

  const cuerpo = filtro
    ? grupoDiaHTML(filtro, dias.get(filtro))
    : fechas.map((f) => grupoDiaHTML(f, dias.get(f))).join('')

  const aviso = rango
    ? `<div class="filtro-rango">Mostrando notas de ${esc(fechaLarga(rango.desde))} a ${esc(fechaLarga(rango.hasta))}.</div>`
    : ''
  return aviso + chips + cuerpo
}
