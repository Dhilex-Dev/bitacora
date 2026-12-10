/* Utilidades de texto, fechas y notas. Sin DOM ni estado. */

/** Pone en mayúscula solo la primera letra. Nunca modifica los .md: solo se usa al mostrar. */
export function capitalizar(texto) {
  if (texto == null) return ''
  return String(texto).charAt(0).toUpperCase() + String(texto).slice(1)
}

export function acortarRutas(texto) {
  return String(texto).replace(/\/home\/[^/\s]+\/Projects\/([^/\s]+)(\/[^\s]*)?/g, (_, proyecto, resto) => `${proyecto}${resto || ''}`)
}

export function recortarHecho(texto) {
  const t = String(texto)
  if (t.length <= 160) return null
  const m = t.match(/^.*?[.!?](?=\s|$)/)
  let corto = m ? m[0] : t.slice(0, 160)
  if (corto.length > 160) corto = t.slice(0, 160)
  return corto
}

export function hoyISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function fechaLarga(iso) {
  if (!iso) return 'Sin fecha'
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  const texto = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  return capitalizar(texto)
}

export function etiquetaDia(iso) {
  const hoy = hoyISO()
  const ayer = new Date(Date.now() - 86400000)
  const ayerISO = `${ayer.getFullYear()}-${String(ayer.getMonth() + 1).padStart(2, '0')}-${String(ayer.getDate()).padStart(2, '0')}`
  if (iso === hoy) return 'Hoy'
  if (iso === ayerISO) return 'Ayer'
  return fechaLarga(iso)
}

export function horaActual() {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function tonoAgente(nombre) {
  let h = 0
  for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) % 360
  return h
}

export function pendientesDe(nota) {
  const salida = []
  for (const seccion of nota.secciones) {
    for (const bloque of seccion.bloques) {
      if (bloque.tipo === 'tarea' && !bloque.hecho) {
        salida.push({ texto: bloque.texto, linea: bloque.linea, bloque })
      }
    }
  }
  return salida
}

export function completadosDe(nota) {
  const salida = []
  for (const seccion of nota.secciones) {
    for (const bloque of seccion.bloques) {
      if (bloque.tipo === 'tarea' && bloque.hecho) {
        salida.push({ texto: bloque.texto, linea: bloque.linea, bloque })
      }
    }
  }
  return salida
}

export function tieneCasillas(nota) {
  for (const seccion of nota.secciones || []) {
    for (const bloque of seccion.bloques || []) {
      if (bloque.tipo === 'tarea') return true
    }
  }
  return false
}

export function esNotaPendienteEstado(nota) {
  return nota?.estado === 'en-curso' || nota?.estado === 'bloqueado'
}

export function esNotaCompletadaEstado(nota) {
  // las notas con casillas ya salen por sus casillas
  return nota?.estado === 'hecho' && !tieneCasillas(nota)
}

export function textoDeNota(nota) {
  return [
    nota.agente,
    nota.tarea,
    nota.estado,
    nota.proyecto || '',
    ...nota.secciones.flatMap((s) => [s.titulo || '', ...s.bloques.map((b) => b.texto)]),
  ]
    .join(' ')
    .toLowerCase()
}

export function diasDe(notas) {
  const mapa = new Map()
  for (const nota of notas) {
    if (!mapa.has(nota.fecha)) mapa.set(nota.fecha, [])
    mapa.get(nota.fecha).push(nota)
  }
  return mapa
}

export function ordenarNotas(a, b) {
  return `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`)
}

function isoUTC(fecha) {
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}-${String(
    fecha.getUTCDate(),
  ).padStart(2, '0')}`
}

/** Rango de fechas (inclusive) que cubre un resumen diario, semanal o mensual. */
export function rangoDePeriodo(tipo, periodo) {
  if (tipo === 'dia' && /^\d{4}-\d{2}-\d{2}$/.test(periodo)) {
    return { desde: periodo, hasta: periodo }
  }
  if (tipo === 'semana') {
    const m = /^(\d{4})-W(\d{2})$/.exec(periodo)
    if (!m) return null
    const year = Number(m[1])
    const week = Number(m[2])
    if (week < 1 || week > 53) return null
    const cuatroEne = new Date(Date.UTC(year, 0, 4))
    const dia = cuatroEne.getUTCDay() || 7
    const lunes = new Date(Date.UTC(year, 0, 4 - (dia - 1)))
    lunes.setUTCDate(lunes.getUTCDate() + (week - 1) * 7)
    const domingo = new Date(lunes)
    domingo.setUTCDate(domingo.getUTCDate() + 6)
    return { desde: isoUTC(lunes), hasta: isoUTC(domingo) }
  }
  if (tipo === 'mes') {
    const m = /^(\d{4})-(\d{2})$/.exec(periodo)
    if (!m) return null
    const year = Number(m[1])
    const mes = Number(m[2])
    if (mes < 1 || mes > 12) return null
    const ultimo = new Date(Date.UTC(year, mes, 0)).getUTCDate()
    return { desde: `${periodo}-01`, hasta: `${periodo}-${String(ultimo).padStart(2, '0')}` }
  }
  return null
}
