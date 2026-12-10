/* Elementos fijos de la página, mensajes cortos y portapapeles. */

export const el = {
  resumen: document.getElementById('resumen'),
  buscar: document.getElementById('buscar'),
  filtro: document.getElementById('filtro-agente'),
  filtroProyecto: document.getElementById('filtro-proyecto'),
  copiarResumen: document.getElementById('copiar-resumen'),
  recargar: document.getElementById('recargar'),
  mensaje: document.getElementById('mensaje-corto'),
  pestanas: [...document.querySelectorAll('.pestanas button')],
  vista: document.getElementById('vista'),
}

export function mostrarMensajeCorto(texto) {
  if (!el.mensaje) return
  el.mensaje.textContent = texto
  el.mensaje.classList.add('visible')
  setTimeout(() => {
    el.mensaje.classList.remove('visible')
  }, 1800)
}

export async function copiarTexto(texto, exito = 'Copiado') {
  try {
    await navigator.clipboard.writeText(texto)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = texto
    ta.setAttribute('readonly', '')
    ta.style.position = 'absolute'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }
  mostrarMensajeCorto(exito)
}
