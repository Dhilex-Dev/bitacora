/* Markdown inline mínimo para las notas. Módulo sin DOM: lo usan app.js y los tests. */

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Marcadores para proteger código y enlaces mientras se aplica el énfasis.
// Usan \u0000, que se quita de la entrada, así que una nota no puede escribirlos.
const MARCA = '\u0000'
const marcador = (tipo, i) => `${MARCA}${tipo}${i}${MARCA}`
const RE_MARCADOR = /\u0000([CL])(\d+)\u0000/g

function enfasis(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
}

/** Markdown inline mínimo: `code`, **negrita**, *cursiva*, [texto](url). */
export function inline(texto) {
  let salida = esc(String(texto).replaceAll(MARCA, ''))
  const codigos = []
  const enlaces = []
  // 1. Código: su contenido no se interpreta.
  salida = salida.replace(/`([^`]+)`/g, (m, p1) => marcador('C', codigos.push(`<code>${p1}</code>`) - 1))
  // 2. Enlaces antes que el énfasis: la URL no se toca; el texto sí admite énfasis.
  // Si un `code` se marcó dentro de la URL (paso 1), lo devolvemos a literal.
  salida = salida.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (m, txt, url) => {
    const href = url.replace(RE_MARCADOR, (mm, tipo, i) => (tipo === 'C' ? '`' + codigos[Number(i)].slice(6, -7) + '`' : mm))
    return marcador('L', enlaces.push(`<a href="${href}" target="_blank" rel="noreferrer noopener">${enfasis(txt)}</a>`) - 1)
  })
  // 3. Énfasis en el resto.
  salida = enfasis(salida)
  // 4. Restaurar (un enlace puede contener código, así que dos pasadas).
  const restaurar = (s) => s.replace(RE_MARCADOR, (m, tipo, i) => (tipo === 'C' ? codigos : enlaces)[Number(i)])
  return restaurar(restaurar(salida))
}
