/* Punto de entrada: eventos, recarga y arranque. */

import { cargar } from './api.js'
import { copiarTexto, el, mostrarMensajeCorto } from './dom.js'
import { estado, vistaDeHash } from './estado.js'
import { cargarPreferencias, guardarPreferencias, poblarAgentes, poblarProyectos } from './filtros.js'
import { esc } from './inline.js'
import { aplicarCambioEstado, aplicarCambioPendiente } from './marcado.js'
import { render } from './render-app.js'
import { COMANDO_NOTA, generarResumenHoy } from './render-hoy.js'
import { rangoDePeriodo } from './util.js'

async function recargar() {
  const boton = el.recargar
  if (boton) {
    boton.disabled = true
    boton.classList.add('is-loading')
    boton.setAttribute('aria-busy', 'true')
  }
  const scrollY = window.scrollY
  try {
    await cargar()
  } catch {
    mostrarMensajeCorto('No se pudieron recargar las notas')
    return
  } finally {
    if (boton) {
      boton.disabled = false
      boton.classList.remove('is-loading')
      boton.removeAttribute('aria-busy')
    }
  }
  poblarAgentes()
  poblarProyectos()
  if (el.filtro) el.filtro.value = estado.agente
  if (el.filtroProyecto) el.filtroProyecto.value = estado.proyecto
  render()
  window.scrollTo(0, scrollY)
}

el.pestanas.forEach((boton) => {
  boton.addEventListener('click', () => {
    estado.vista = boton.dataset.vista
    estado.dia = null
    estado.rango = null
    if (location.hash !== `#${estado.vista}`) location.hash = estado.vista
    guardarPreferencias()
    render()
  })
})

el.buscar.addEventListener('input', () => {
  estado.q = el.buscar.value
  guardarPreferencias()
  render()
})

el.filtro.addEventListener('change', () => {
  estado.agente = el.filtro.value
  guardarPreferencias()
  render()
})

if (el.filtroProyecto) {
  el.filtroProyecto.addEventListener('change', () => {
    estado.proyecto = el.filtroProyecto.value
    guardarPreferencias()
    render()
  })
}

if (el.copiarResumen) {
  el.copiarResumen.addEventListener('click', async () => {
    try {
      const texto = generarResumenHoy()
      if (!texto) {
        mostrarMensajeCorto('No hay notas de hoy para resumir')
        return
      }
      try {
        await navigator.clipboard.writeText(texto)
      } catch {
        const ta = document.createElement('textarea')
        ta.value = texto
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      if (estado.timerResumen) {
        clearTimeout(estado.timerResumen)
      }
      el.copiarResumen.textContent = 'Copiado'
      estado.timerResumen = setTimeout(() => {
        el.copiarResumen.textContent = 'Copiar resumen'
        estado.timerResumen = null
      }, 1200)
    } catch {
      mostrarMensajeCorto('No se pudo copiar')
    }
  })
}

if (el.recargar) {
  el.recargar.addEventListener('click', () => {
    void recargar()
  })
}

el.vista.addEventListener('change', async (evento) => {
  const checkEstado = evento.target.closest('.estado-check')
  if (checkEstado) {
    if (checkEstado.disabled) return
    if (estado.modoEstatico || estado.apiPendienteOk === false) {
      checkEstado.checked = !checkEstado.checked
      return
    }
    const ruta = checkEstado.dataset.ruta
    const anterior = checkEstado.dataset.anterior
    const siguiente = checkEstado.dataset.siguiente
    if (!ruta || !anterior || !siguiente) {
      checkEstado.checked = !checkEstado.checked
      return
    }
    const desdeVista = checkEstado.closest('.pendiente') !== null
    await aplicarCambioEstado(ruta, siguiente, anterior, desdeVista)
    return
  }

  const check = evento.target.closest('.tarea-check, .pendiente-check')
  if (!check) return
  if (check.disabled) return
  if (estado.modoEstatico || estado.apiPendienteOk === false) {
    check.checked = !check.checked
    return
  }

  const ruta = check.dataset.ruta
  const linea = check.dataset.linea !== undefined ? Number(check.dataset.linea) : undefined
  const marcarHecho = check.checked

  if (!ruta || linea === undefined || Number.isNaN(linea)) {
    check.checked = !check.checked
    return
  }

  const desdeVista = check.closest('.pendiente') !== null

  await aplicarCambioPendiente(ruta, linea, marcarHecho, desdeVista)
})

el.vista.addEventListener('click', async (evento) => {
  const copiar = evento.target.closest('[data-copiar-comando]')
  if (copiar) {
    evento.preventDefault()
    await copiarTexto(copiar.dataset.copiarComando || COMANDO_NOTA, 'Comando copiado')
    return
  }
  if (evento.target.closest('input[type="checkbox"]')) return
  const irResumen = evento.target.closest('[data-resumen-periodo]')
  if (irResumen) {
    evento.preventDefault()
    const tipo = irResumen.dataset.resumenTipo
    const periodo = irResumen.dataset.resumenPeriodo
    const rango = rangoDePeriodo(tipo, periodo)
    if (!rango) return
    estado.vista = 'todo'
    estado.dia = tipo === 'dia' ? periodo : null
    estado.rango = tipo === 'dia' ? null : rango
    estado.foco = null
    if (location.hash !== '#todo') location.hash = 'todo'
    render()
    return
  }
  const chipDia = evento.target.closest('[data-dia]')
  if (chipDia) {
    estado.dia = chipDia.dataset.dia || null
    estado.rango = null
    render()
    return
  }

  const abrir = evento.target.closest('[data-abrir]')
  if (abrir) {
    estado.vista = 'todo'
    estado.dia = abrir.dataset.fecha || null
    estado.rango = null
    estado.foco = abrir.dataset.abrir
    if (location.hash !== '#todo') location.hash = 'todo'
    render()
  }
})

el.vista.addEventListener('keydown', (evento) => {
  if (evento.key !== 'Enter') return
  if (evento.target.closest('input, button, select, textarea')) return
  const abrir = evento.target.closest('[data-abrir]')
  if (abrir) abrir.click()
})

window.addEventListener('hashchange', () => {
  const vista = vistaDeHash()
  if (vista === estado.vista) return
  estado.vista = vista
  estado.dia = null
  estado.rango = null
  render()
})

document.addEventListener('keydown', (evento) => {
  const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')

  if (evento.key === '/' && !escribiendo) {
    evento.preventDefault()
    el.buscar.focus()
  }

  if (evento.key === 'r' && !escribiendo && !evento.ctrlKey && !evento.metaKey && !evento.altKey) {
    evento.preventDefault()
    void recargar()
  }

  if (evento.key === 'Escape' && document.activeElement === el.buscar) {
    el.buscar.value = ''
    estado.q = ''
    render()
    el.buscar.blur()
  }
})

/* ---------- arranque ---------- */

;(async () => {
  try {
    cargarPreferencias()
    if (el.buscar) {
      el.buscar.value = estado.q || ''
    }
    await cargar()
    poblarAgentes()
    poblarProyectos()
    if (el.filtro) el.filtro.value = estado.agente
    if (el.filtroProyecto) el.filtroProyecto.value = estado.proyecto
    if (el.copiarResumen) {
      el.copiarResumen.textContent = 'Copiar resumen'
    }
    render()
  } catch (error) {
    el.resumen.textContent = 'error al cargar'
    el.vista.innerHTML = `<div class="error">No se pudieron cargar las notas: ${esc(
      error.message,
    )}.<br />Arranca el servidor con <code>pnpm run dev</code> desde la carpeta del proyecto.</div>`
  }
})()
