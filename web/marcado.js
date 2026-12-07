/* Marcado optimista de casillas y estados, con toast de deshacer. */

import { enviarJSON } from './api.js'
import { mostrarMensajeCorto } from './dom.js'
import { estado } from './estado.js'
import { poblarAgentes, poblarProyectos } from './filtros.js'
import { render } from './render-app.js'
import { ordenarNotas } from './util.js'

/** Muestra el toast de deshacer abajo, visible ~6 s. */
function mostrarToast(texto, datos) {
  const toast = document.getElementById('toast')
  const textoEl = document.getElementById('toast-texto')
  const btn = document.getElementById('toast-deshacer')
  if (!toast || !textoEl || !btn) return

  if (estado.timerToast) {
    clearTimeout(estado.timerToast)
    estado.timerToast = null
  }
  textoEl.textContent = texto
  estado.toast = { ...datos }
  toast.classList.add('visible')

  btn.onclick = async () => {
    if (!estado.toast) return
    const t = estado.toast
    estado.toast = null
    toast.classList.remove('visible')
    if (estado.timerToast) {
      clearTimeout(estado.timerToast)
      estado.timerToast = null
    }
    if (t.tipo === 'estado') {
      await aplicarCambioEstado(t.ruta, t.estado, t.anterior, true)
    } else {
      await aplicarCambioPendiente(t.ruta, t.linea, t.deshacer, true)
    }
  }

  estado.timerToast = setTimeout(() => {
    toast.classList.remove('visible')
    estado.toast = null
    estado.timerToast = null
  }, 6000)
}

/**
 * Marca o desmarca un pendiente con feedback optimista.
 * desdeVista: true si la fila pertenece a Pendientes/Completados (gestiona marcasRecientes y toast).
 */
export async function aplicarCambioPendiente(ruta, linea, marcarHecho, desdeVista) {
  if (estado.modoEstatico || estado.apiPendienteOk === false) return

  const texto = checkTextoDe(ruta, linea) ?? ''
  const previo = JSON.parse(JSON.stringify(estado.notas))
  for (const nota of estado.notas) {
    if (nota.ruta !== ruta) continue
    for (const seccion of nota.secciones || []) {
      for (const bloque of seccion.bloques || []) {
        if (bloque.tipo === 'tarea' && bloque.linea === linea) bloque.hecho = marcarHecho
      }
    }
  }
  render()

  if (desdeVista && marcarHecho) {
    const notaOrigen = estado.notas.find((n) => n.ruta === ruta)
    estado.marcasRecientes.push({
      ruta,
      linea,
      texto: checkTextoDe(ruta, linea) || '',
      t: Date.now(),
      id: notaOrigen?.id || '',
      fecha: notaOrigen?.fecha || '',
      agente: notaOrigen?.agente || '',
      tarea: notaOrigen?.tarea || '',
      hora: notaOrigen?.hora || '',
    })
    mostrarToast('Pendiente marcado como hecho', { ruta, linea, deshacer: false })
    if (estado.timerMarca) clearTimeout(estado.timerMarca)
    estado.timerMarca = setTimeout(() => {
      estado.marcasRecientes = estado.marcasRecientes.filter((m) => Date.now() - m.t < 1500)
      render()
    }, 1500)
  } else if (desdeVista) {
    mostrarToast('Pendiente devuelto a pendientes', { ruta, linea, deshacer: true })
  }

  try {
    const res = await enviarJSON('/api/pendiente', { ruta, linea, hecho: marcarHecho, texto })
    if (res.status === 404 || res.status === 405) {
      estado.apiPendienteOk = false
      estado.notas = previo
      render()
      mostrarMensajeCorto('Solo lectura: sin endpoint para marcar pendientes')
      return
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || `HTTP ${res.status}`)
    }
    const datos = await res.json().catch(() => ({}))
    if (datos && datos.nota) {
      const idx = estado.notas.findIndex((n) => n.ruta === ruta || n.id === datos.nota.id)
      if (idx >= 0) {
        estado.notas[idx] = datos.nota
      } else {
        estado.notas.push(datos.nota)
        estado.notas.sort(ordenarNotas)
      }
      poblarAgentes()
      poblarProyectos()
      render()
      return
    }
  } catch (error) {
    estado.notas = previo
    estado.marcasRecientes = estado.marcasRecientes.filter((m) => !(m.ruta === ruta && m.linea === linea))
    render()
    mostrarMensajeCorto('No se pudo actualizar el pendiente')
  }
}

export async function aplicarCambioEstado(ruta, nuevo, anterior, desdeVista) {
  if (estado.modoEstatico || estado.apiPendienteOk === false) return

  const previo = JSON.parse(JSON.stringify(estado.notas))
  const nota = estado.notas.find((n) => n.ruta === ruta)
  if (!nota) return
  nota.estado = nuevo
  render()

  if (desdeVista && nuevo === 'hecho') {
    estado.marcasRecientesEstado = (estado.marcasRecientesEstado || []).filter((m) => Date.now() - m.t < 1500)
    estado.marcasRecientesEstado.push({ ruta, t: Date.now() })
    mostrarToast('Nota marcada como hecha', { tipo: 'estado', ruta, estado: anterior, anterior: nuevo })
    if (estado.timerMarcaEstado) clearTimeout(estado.timerMarcaEstado)
    estado.timerMarcaEstado = setTimeout(() => {
      estado.marcasRecientesEstado = (estado.marcasRecientesEstado || []).filter((m) => Date.now() - m.t < 1500)
      render()
    }, 1500)
  } else if (desdeVista && anterior === 'hecho' && nuevo === 'en-curso') {
    mostrarToast('Nota devuelta a en curso', { tipo: 'estado', ruta, estado: 'hecho', anterior: 'en-curso' })
  }

  try {
    const res = await enviarJSON('/api/estado', { ruta, estado: nuevo, anterior })
    if (res.status === 404 || res.status === 405) {
      estado.apiPendienteOk = false
      estado.notas = previo
      render()
      mostrarMensajeCorto('Solo lectura: sin endpoint para cambiar estado')
      return
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error || `HTTP ${res.status}`)
    }
    const datos = await res.json().catch(() => ({}))
    if (datos && datos.nota) {
      const idx = estado.notas.findIndex((n) => n.ruta === ruta || n.id === datos.nota.id)
      if (idx >= 0) {
        estado.notas[idx] = datos.nota
      } else {
        estado.notas.push(datos.nota)
        estado.notas.sort(ordenarNotas)
      }
      poblarAgentes()
      poblarProyectos()
      render()
      return
    }
  } catch (error) {
    estado.notas = previo
    estado.marcasRecientesEstado = (estado.marcasRecientesEstado || []).filter((m) => m.ruta !== ruta)
    render()
    mostrarMensajeCorto('No se pudo actualizar el estado')
  }
}

/** Texto del bloque de tarea (ruta, línea), para reconstruir marcas recientes. */
function checkTextoDe(ruta, linea) {
  const nota = estado.notas.find((n) => n.ruta === ruta)
  if (!nota) return undefined
  for (const seccion of nota.secciones || []) {
    for (const bloque of seccion.bloques || []) {
      if (bloque.tipo === 'tarea' && bloque.linea === linea) return bloque.texto
    }
  }
  return undefined
}
