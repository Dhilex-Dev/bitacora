import { columnasDe, tablaExiste } from './comun.mjs'
import openbot from './openbot.mjs'
import opencode from './opencode.mjs'

export const FUENTES = [openbot, opencode]

export function elegirFuente(db) {
  const fuente = FUENTES.find((f) => f.detectar(db))
  if (!fuente) {
    throw new Error('La BD no es ni de OpenBot ni de opencode')
  }

  for (const [tabla, columnas] of Object.entries(fuente.esquema)) {
    if (!tablaExiste(db, tabla)) {
      throw new Error(`Falta la tabla requerida en la BD de ${fuente.nombre}: ${tabla}`)
    }
    const presentes = columnasDe(db, tabla)
    for (const col of columnas) {
      if (!presentes.has(col)) {
        throw new Error(`Falta la columna requerida en la BD de ${fuente.nombre}: ${tabla}.${col}`)
      }
    }
  }

  return fuente
}
