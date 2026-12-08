import { esc, inline } from './inline.js'

const VISTAS = ['hoy', 'pendientes', 'todo', 'completados', 'resumenes']

const estado = {
  notas: [],
  resumenes: [],
  vista: vistaDeHash(),
  q: '',
  agente: 'todos',
  proyecto: 'todos',
  dia: null,
  rango: null,
  foco: null,
  modoEstatico: false,
  apiPendienteOk: true,
  // Filas marcadas como hecho que aún se muestran (transición de ~1,5 s) antes de salir de la lista.
  marcasRecientes: [],
  marcasRecientesEstado: [],
  // Toast de deshacer: { ruta, linea, deshacer } donde deshacer es el valor con el que se llama al API.
  toast: null,
  timerMarca: null,
  timerMarcaEstado: null,
  timerToast: null,
}

function vistaDeHash() {
  const hash = location.hash.replace(/^#/, '')
  return VISTAS.includes(hash) ? hash : 'hoy'
}

const el = {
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

function mostrarMensajeCorto(texto) {
  if (!el.mensaje) return
  el.mensaje.textContent = texto
  el.mensaje.classList.add('visible')
  setTimeout(() => {
    el.mensaje.classList.remove('visible')
  }, 1800)
}

/** Pone en mayúscula solo la primera letra. Nunca modifica los .md: solo se usa al mostrar. */
function capitalizar(texto) {
  if (texto == null) return ''
  return String(texto).charAt(0).toUpperCase() + String(texto).slice(1)
}

/* ---------- utilidades ---------- */

function acortarRutas(texto) {
  return String(texto).replace(/\/home\/[^/\s]+\/Projects\/([^/\s]+)(\/[^\s]*)?/g, (_, proyecto, resto) => `${proyecto}${resto || ''}`)
}

function recortarHecho(texto) {
  const t = String(texto)
  if (t.length <= 160) return null
  const m = t.match(/^.*?[.!?](?=\s|$)/)
  let corto = m ? m[0] : t.slice(0, 160)
  if (corto.length > 160) corto = t.slice(0, 160)
  return corto
}

function hoyISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fechaLarga(iso) {
  if (!iso) return 'Sin fecha'
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  const texto = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  return capitalizar(texto)
}

function etiquetaDia(iso) {
  const hoy = hoyISO()
  const ayer = new Date(Date.now() - 86400000)
  const ayerISO = `${ayer.getFullYear()}-${String(ayer.getMonth() + 1).padStart(2, '0')}-${String(ayer.getDate()).padStart(2, '0')}`
  if (iso === hoy) return 'Hoy'
  if (iso === ayerISO) return 'Ayer'
  return fechaLarga(iso)
}

function horaActual() {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function tonoAgente(nombre) {
  let h = 0
  for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) % 360
  return h
}

function pendientesDe(nota) {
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

function completadosDe(nota) {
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

function tieneCasillas(nota) {
  for (const seccion of nota.secciones || []) {
    for (const bloque of seccion.bloques || []) {
      if (bloque.tipo === 'tarea') return true
    }
  }
  return false
}

function esNotaPendienteEstado(nota) {
  return nota?.estado === 'en-curso' || nota?.estado === 'bloqueado'
}

function esNotaCompletadaEstado(nota) {
  // las notas con casillas ya salen por sus casillas
  return nota?.estado === 'hecho' && !tieneCasillas(nota)
}

function textoDeNota(nota) {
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

/* ---------- carga ---------- */

async function cargar() {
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

/* ---------- filtros ---------- */

function notasFiltradas() {
  const q = estado.q.trim().toLowerCase()
  return estado.notas.filter((nota) => {
    if (estado.agente !== 'todos' && nota.agente !== estado.agente) return false
    if (estado.proyecto !== 'todos') {
      const proyectoNota = nota.proyecto || ''
      if (proyectoNota !== estado.proyecto) return false
    }
    if (q) {
      const texto = textoDeNota(nota)
      const proyectoNota = (nota.proyecto || '').toLowerCase()
      if (!texto.includes(q) && !proyectoNota.includes(q)) return false
    }
    return true
  })
}

function diasDe(notas) {
  const mapa = new Map()
  for (const nota of notas) {
    if (!mapa.has(nota.fecha)) mapa.set(nota.fecha, [])
    mapa.get(nota.fecha).push(nota)
  }
  return mapa
}

/* ---------- resúmenes ---------- */

function isoUTC(fecha) {
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}-${String(
    fecha.getUTCDate(),
  ).padStart(2, '0')}`
}

/** Rango de fechas (inclusive) que cubre el periodo de un resumen. */
function rangoDePeriodo(tipo, periodo) {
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

function etiquetaPeriodo(tipo, periodo) {
  if (tipo === 'dia') return fechaLarga(periodo)
  if (tipo === 'mes') {
    const m = /^(\d{4})-(\d{2})$/.exec(periodo)
    if (!m) return periodo
    const fecha = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1))
    return capitalizar(fecha.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))
  }
  if (tipo === 'semana') {
    const rango = rangoDePeriodo('semana', periodo)
    if (rango) return `${fechaLarga(rango.desde)} — ${fechaLarga(rango.hasta)}`
    return periodo
  }
  return periodo
}

function quitarFrontmatterResumen(texto) {
  const normalizado = String(texto).replace(/\r\n/g, '\n')
  if (!normalizado.startsWith('---\n')) return normalizado
  const cierre = normalizado.indexOf('\n---', 4)
  if (cierre === -1) return normalizado
  return normalizado.slice(cierre + 4).replace(/^\n/, '')
}

/** Markdown mínimo del resumen, siempre escapado por `inline`. */
function resumenContenidoHTML(texto) {
  const lineas = quitarFrontmatterResumen(texto).split('\n')
  const salida = []
  let lista = null
  const cerrarLista = () => {
    if (lista) {
      salida.push(`<ul class="resumen-lista">${lista.join('')}</ul>`)
      lista = null
    }
  }

  for (const linea of lineas) {
    const limpia = linea.trim()
    if (!limpia) {
      cerrarLista()
      continue
    }
    const titulo = /^#{1,6}\s+(.*)$/.exec(limpia)
    if (titulo) {
      cerrarLista()
      salida.push(`<h4 class="resumen-subtitulo">${inline(titulo[1])}</h4>`)
      continue
    }
    const item = /^[-*]\s+(.*)$/.exec(limpia)
    if (item) {
      if (!lista) lista = []
      lista.push(`<li>${inline(item[1])}</li>`)
      continue
    }
    cerrarLista()
    salida.push(`<p class="resumen-parrafo">${inline(limpia)}</p>`)
  }
  cerrarLista()
  return salida.join('') || '<p class="resumen-parrafo">(resumen vacío)</p>'
}

const TITULOS_RESUMEN = {
  dia: 'Resumen del día',
  semana: 'Resumen de la semana',
  mes: 'Resumen del mes',
}

function tarjetaResumenHTML(resumen) {
  const { tipo, periodo, contenido } = resumen
  const titulo = TITULOS_RESUMEN[tipo]
  if (!titulo) return ''
  const rango = rangoDePeriodo(tipo, periodo)
  const etiqueta = etiquetaPeriodo(tipo, periodo)
  return `
    <section class="resumen" data-resumen="${esc(tipo)}">
      <div class="resumen-cabecera">
        <div>
          <h2 class="resumen-titulo">${esc(titulo)}</h2>
          <p class="resumen-periodo">${esc(etiqueta)}</p>
        </div>
        ${
          rango
            ? `<button type="button" class="btn-ir-notas" data-resumen-tipo="${esc(tipo)}" data-resumen-periodo="${esc(
                periodo,
              )}" data-resumen-desde="${esc(rango.desde)}" data-resumen-hasta="${esc(rango.hasta)}">Ver notas del periodo</button>`
            : ''
        }
      </div>
      <div class="resumen-contenido">${resumenContenidoHTML(contenido)}</div>
    </section>`
}

function renderResumenes() {
  const porTipo = new Map()
  for (const resumen of estado.resumenes) {
    if (TITULOS_RESUMEN[resumen.tipo] && !porTipo.has(resumen.tipo)) porTipo.set(resumen.tipo, resumen)
  }

  if (!porTipo.size) {
    return vacioHTML(
      'Sin resúmenes',
      '<p>Cuando un agente guarde un resumen con <code>pnpm run resumen -- guardar</code>, aparecerá aquí.</p>',
    )
  }

  return ['dia', 'semana', 'mes']
    .filter((tipo) => porTipo.has(tipo))
    .map((tipo) => tarjetaResumenHTML(porTipo.get(tipo)))
    .join('')
}

/* ---------- render ---------- */

function puedeMarcarPendientes() {
  if (estado.modoEstatico) return false
  if (estado.apiPendienteOk === false) return false
  return true
}

function bloqueHTML(bloque, nota, tituloSeccion = '') {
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

function notaHTML(nota, { timeline = false } = {}) {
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

function grupoDiaHTML(fecha, notas) {
  return `
    <section class="dia">
      <div class="dia-cabecera">
        <h2 class="dia-titulo">${esc(etiquetaDia(fecha))}</h2>
        <span class="contador">${notas.length} nota${notas.length === 1 ? '' : 's'}</span>
      </div>
      <div class="linea-tiempo">${notas.map((n) => notaHTML(n, { timeline: true })).join('')}</div>
    </section>`
}

function vacioHTML(titulo, detalle) {
  return `<div class="vacio"><strong>${esc(titulo)}</strong>${detalle}</div>`
}

async function copiarTexto(texto, exito = 'Copiado') {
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

const COMANDO_NOTA = 'pnpm run nota -- --agente <nombre> --tarea "..."'

function bloqueComandoNota() {
  return `
    <div class="comando-vacio">
      <code>${esc(COMANDO_NOTA)}</code>
      <button type="button" class="btn-copiar-comando" data-copiar-comando="${esc(COMANDO_NOTA)}">Copiar</button>
    </div>`
}

function vacioTimelineHTML(texto, { mostrarComando = false, extra = '' } = {}) {
  return `
    <div class="linea-tiempo linea-tiempo-vacia">
      <div class="linea-tiempo-item">
        <div class="linea-tiempo-hora">${esc(horaActual())}</div>
        <div class="linea-tiempo-eje" aria-hidden="true"><span class="linea-tiempo-marcador marcador-hueco"></span></div>
        <div class="vacio-timeline">
          <p class="vacio-texto">${texto}</p>
          ${extra}
          ${mostrarComando ? bloqueComandoNota() : ''}
        </div>
      </div>
    </div>`
}

function generarResumenHoy() {
  const hoy = hoyISO()
  const filtradas = notasFiltradas()
  const deHoy = filtradas.filter((n) => n.fecha === hoy)
  if (!deHoy.length) return ''
  const lineas = []
  lineas.push(`# Resumen ${hoy}`)
  lineas.push('')
  for (const nota of deHoy) {
    const cabecera = `### ${nota.hora || ''} · ${nota.agente || ''}${nota.tarea ? ` · ${nota.tarea}` : ''}${nota.estado ? ` (${nota.estado})` : ''}`
    lineas.push(cabecera.replace(/\s+·\s+$/g, ''))
    // Hecho
    const hechos = []
    const pendientes = []
    for (const seccion of nota.secciones || []) {
      for (const bloque of seccion.bloques || []) {
        if (bloque.tipo === 'tarea') {
          if (bloque.hecho) hechos.push(bloque.texto)
          else pendientes.push(bloque.texto)
        } else if (seccion.titulo && seccion.titulo.toLowerCase() === 'hecho' && bloque.tipo !== 'tarea') {
          hechos.push(bloque.texto)
        } else if (seccion.titulo && seccion.titulo.toLowerCase() === 'pendiente' && bloque.tipo !== 'tarea') {
          pendientes.push(bloque.texto)
        }
      }
    }
    if (hechos.length) {
      lineas.push('**Hecho**')
      for (const h of hechos) lineas.push(`- ${h}`)
      lineas.push('')
    }
    if (pendientes.length) {
      lineas.push('**Pendiente**')
      for (const p of pendientes) lineas.push(`- [ ] ${p}`)
      lineas.push('')
    } else if (!hechos.length) {
      // still include empty sections? but requirement says "Hecho + Pendiente abiertos" - include if exist
    }
    lineas.push('')
  }
  return lineas.join('\n')
}

function renderHoy(notas) {
  const hoy = hoyISO()
  const deHoy = notas.filter((n) => n.fecha === hoy)

  if (!deHoy.length) {
    const ultima = notas[0]
    const extra = ultima
      ? `<p class="vacio-detalle">La última nota es de ${esc(etiquetaDia(ultima.fecha))}.</p>`
      : ''
    return vacioTimelineHTML('Aún no hay notas de hoy', { mostrarComando: true, extra })
  }

  return `<div class="linea-tiempo">${deHoy.map((n) => notaHTML(n, { timeline: true })).join('')}</div>`
}

function renderTodo(notas) {
  if (!notas.length) {
    return vacioHTML(
      'Nada que mostrar',
      estado.q
        ? '<p>Ninguna nota coincide con la búsqueda.</p>'
        : '<p>Cuando un agente escriba una nota en <code>notas/</code>, aparecerá aquí.</p>',
    )
  }

  const diasTodos = diasDe(notas)
  const filtro = estado.dia && diasTodos.has(estado.dia) ? estado.dia : null
  const rango =
    !filtro &&
    estado.rango &&
    typeof estado.rango.desde === 'string' &&
    typeof estado.rango.hasta === 'string' &&
    estado.rango.desde <= estado.rango.hasta
      ? estado.rango
      : null

  const visibles = rango
    ? notas.filter((n) => n.fecha >= rango.desde && n.fecha <= rango.hasta)
    : notas

  if (!visibles.length) {
    return `
      <div class="filtro-rango">
        <p>No hay notas entre ${esc(fechaLarga(rango.desde))} y ${esc(fechaLarga(rango.hasta))}.</p>
        <button type="button" data-dia="">Quitar filtro del periodo</button>
      </div>` + vacioHTML('Sin notas en este periodo', '<p>El resumen enlaza a un periodo sin notas.</p>')
  }

  const dias = diasDe(visibles)
  const fechas = [...dias.keys()].sort((a, b) => b.localeCompare(a))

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

  const aviso = rango
    ? `<div class="filtro-rango">Mostrando notas de ${esc(fechaLarga(rango.desde))} a ${esc(
        fechaLarga(rango.hasta),
      )}.</div>`
    : ''

  const cuerpo = filtro
    ? grupoDiaHTML(filtro, dias.get(filtro))
    : fechas.map((f) => grupoDiaHTML(f, dias.get(f))).join('')

  return aviso + chips + cuerpo
}

function ordenarNotas(a, b) {
  return `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`)
}

function filasDeTareas(notas, hecho) {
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

function filaPendienteHTML({ nota, texto, linea, hecho, saliendo }) {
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

function filaNotaEstadoHTML({ nota, saliendo }) {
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

function listaDiasHTML(filas, { tituloVacio, detalleVacio, unidad }) {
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

function renderPendientes(notas) {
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

  if (!filas.length) {
    if (estado.q) {
      return vacioHTML('Sin resultados', '<p>Ningún pendiente coincide con la búsqueda.</p>')
    }
    return vacioHTML('Sin pendientes', '<p>No hay tareas abiertas. Las tareas marcadas con <code>- [ ]</code> en las notas aparecerán aquí.</p>')
  }

  return listaDiasHTML(filas, { unidad: 'pendiente' })
}

function renderCompletados(notas) {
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

function render() {
  const filtradas = notasFiltradas()
  const todosLosPendientes = estado.notas.reduce(
    (n, nota) => n + pendientesDe(nota).length + (esNotaPendienteEstado(nota) ? 1 : 0),
    0,
  )
  const todosLosCompletados = estado.notas.reduce(
    (n, nota) => n + completadosDe(nota).length + (esNotaCompletadaEstado(nota) ? 1 : 0),
    0,
  )

  if (el.copiarResumen) {
    if (estado.vista === 'hoy') {
      el.copiarResumen.style.display = ''
    } else {
      el.copiarResumen.style.display = 'none'
      if (copiarResumenTimeout) {
        clearTimeout(copiarResumenTimeout)
        copiarResumenTimeout = null
      }
      el.copiarResumen.textContent = 'Copiar resumen'
    }
  }

  // contadores de pestañas
  const conteos = {
    hoy: estado.notas.filter((n) => n.fecha === hoyISO()).length,
    pendientes: todosLosPendientes,
    todo: estado.notas.length,
    completados: todosLosCompletados,
    resumenes: estado.resumenes.length,
  }

  const etiquetasVista = {
    hoy: 'Hoy',
    pendientes: 'Pendientes',
    todo: 'Todo',
    completados: 'Completados',
    resumenes: 'Resúmenes',
  }

  for (const boton of el.pestanas) {
    const vista = boton.dataset.vista
    boton.setAttribute('aria-selected', String(vista === estado.vista))
    boton.innerHTML = `${etiquetasVista[vista]}${
      conteos[vista] ? `<span class="contador">${conteos[vista]}</span>` : ''
    }`
  }

  let html = ''
  if (estado.vista === 'hoy') html = renderHoy(filtradas)
  else if (estado.vista === 'pendientes') html = renderPendientes(filtradas)
  else if (estado.vista === 'completados') html = renderCompletados(filtradas)
  else if (estado.vista === 'resumenes') html = renderResumenes()
  else html = renderTodo(filtradas)

  el.vista.innerHTML = html

  // resumen global
  const ultima = estado.notas[0]
  if (estado.notas.length) {
    const partes = [
      `${estado.notas.length} nota${estado.notas.length === 1 ? '' : 's'}`,
      `${todosLosPendientes} pendiente${todosLosPendientes === 1 ? '' : 's'}`,
    ]
    if (ultima) partes.push(`Última nota: ${etiquetaDia(ultima.fecha)}`)
    el.resumen.innerHTML = partes.map((p) => `<span class="resumen-dato">${esc(p)}</span>`).join('')
  } else {
    el.resumen.innerHTML = '<span class="resumen-dato">Sin notas todavía</span>'
  }

  // foco sobre una nota concreta
  if (estado.foco) {
    const objetivo = document.getElementById(`nota-${estado.foco}`)
    if (objetivo) {
      objetivo.classList.add('resaltada')
      objetivo.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setTimeout(() => objetivo.classList.remove('resaltada'), 2200)
    }
    estado.foco = null
  }
}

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
async function aplicarCambioPendiente(ruta, linea, marcarHecho, desdeVista) {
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
    const res = await fetch('/api/pendiente', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ruta, linea, hecho: marcarHecho, texto }),
    })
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

async function aplicarCambioEstado(ruta, nuevo, anterior, desdeVista) {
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
    const res = await fetch('/api/estado', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ruta, estado: nuevo, anterior }),
    })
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

/* ---------- eventos ---------- */

function poblarAgentes() {
  const agentes = [...new Set(estado.notas.map((n) => n.agente).filter(Boolean))].sort()
  if (estado.agente !== 'todos' && !agentes.includes(estado.agente)) estado.agente = 'todos'

  el.filtro.innerHTML =
    '<option value="todos">Todos los agentes</option>' +
    agentes.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('')
  el.filtro.value = estado.agente
}

function poblarProyectos() {
  const proyectos = [...new Set(estado.notas.map((n) => n.proyecto).filter((p) => p && String(p).trim()))].sort()
  if (el.filtroProyecto) {
    if (proyectos.length === 0) {
      el.filtroProyecto.style.display = 'none'
      estado.proyecto = 'todos'
      el.filtroProyecto.value = 'todos'
      return
    }
    el.filtroProyecto.style.display = ''
    if (estado.proyecto !== 'todos' && !proyectos.includes(estado.proyecto)) estado.proyecto = 'todos'
    el.filtroProyecto.innerHTML =
      '<option value="todos">Todos los proyectos</option>' +
      proyectos.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')
    el.filtroProyecto.value = estado.proyecto
  }
}

let copiarResumenTimeout = null

function guardarPreferencias() {
  try {
    localStorage.setItem(
      'bitacora-pref',
      JSON.stringify({ agente: estado.agente, proyecto: estado.proyecto }),
    )
  } catch {}
}

function cargarPreferencias() {
  try {
    const raw = localStorage.getItem('bitacora-pref')
    if (!raw) return
    const datos = JSON.parse(raw)
    if (datos.agente) estado.agente = datos.agente
    if (datos.proyecto) estado.proyecto = datos.proyecto
    estado.q = ''
    if (el.buscar) el.buscar.value = ''
  } catch {
    estado.q = ''
    if (el.buscar) el.buscar.value = ''
  }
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
      if (copiarResumenTimeout) {
        clearTimeout(copiarResumenTimeout)
      }
      el.copiarResumen.textContent = 'Copiado'
      copiarResumenTimeout = setTimeout(() => {
        el.copiarResumen.textContent = 'Copiar resumen'
        copiarResumenTimeout = null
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
