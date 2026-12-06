function pad(n) {
  return String(n).padStart(2, '0')
}

export function fechaHoraLocal(ms) {
  const d = new Date(ms)
  return {
    fecha: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hora: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    hhmm: `${pad(d.getHours())}${pad(d.getMinutes())}`,
  }
}

export function normalizarNombreBot(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function nombreBot(agentId, mapa) {
  const id = String(agentId || '')
  if (!id) return 'openbot'
  const name = mapa?.get(id)
  const norm = normalizarNombreBot(name)
  if (norm) return norm
  const sufijo = normalizarNombreBot(id.replace(/^agent-/, '')).slice(0, 8).replace(/-+$/, '')
  return sufijo ? `openbot-${sufijo}` : 'openbot'
}

export function extraerEncargo(texto) {
  let t = String(texto || '')
  const lineas = t.split(/\r?\n/)
  let corte = -1
  for (let i = 0; i < lineas.length; i++) {
    if (/^<\/openbot[^>]*>$/.test(lineas[i].trim())) corte = i
  }
  if (corte !== -1) {
    t = lineas.slice(corte + 1).join('\n')
  }
  const marker = '--- end previous transcript ---'
  const mi = t.indexOf(marker)
  if (mi !== -1) {
    t = t.slice(mi + marker.length)
  }
  // Quitar el encabezado "--- current message ---" si aparece al inicio
  t = t.replace(/^\s*---\s*current message\s*---\s*/i, '')
  return t.trim()
}

export function esEncargoDescartable(encargo) {
  const t = String(encargo || '')
  return (
    t.startsWith('OpenBot sent this setup message') ||
    t.startsWith('OpenBot note, not a message from the user')
  )
}

export function tablaExiste(db, tabla) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tabla))
}

export function columnasDe(db, tabla) {
  return new Set(db.prepare(`PRAGMA table_info(${tabla})`).all().map((c) => c.name))
}

export function ordenarEncargos(encargos) {
  encargos.sort((a, b) => {
    const ka = `${a.fecha} ${a.hora} ${a.userMsgId}`
    const kb = `${b.fecha} ${b.hora} ${b.userMsgId}`
    return ka.localeCompare(kb)
  })
  return encargos
}
