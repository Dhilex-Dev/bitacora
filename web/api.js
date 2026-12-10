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
      await cargarResumenes()
      return
    } catch (error) {
      ultimoError = error
    }
  }

  throw ultimoError || new Error('sin fuente de notas')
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
