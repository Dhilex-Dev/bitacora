import path from 'node:path'

function escaparArgSystemd(arg) {
  const escapado = String(arg).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return `"${escapado.replace(/%/g, '%%').replace(/\$/g, () => '$$')}"`
}

function escaparDirSystemd(dir) {
  return String(dir).replace(/%/g, '%%')
}

function escaparXml(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function escaparCronRuta(ruta) {
  const conComilla = String(ruta).replace(/'/g, "'\\''")
  return `'${conComilla.replace(/%/g, '\\%')}'`
}

function resolverSistema(plataforma, sistema) {
  if (sistema === undefined) {
    if (plataforma === 'linux') return 'systemd'
    if (plataforma === 'darwin') return 'launchd'
    if (plataforma === 'win32') return 'schtasks'
    return 'cron'
  }
  if (['systemd', 'launchd', 'schtasks', 'cron'].includes(sistema)) return sistema
  throw new Error(`Sistema desconocido: ${sistema}`)
}

function rutaScript(repo, plataforma) {
  const p = plataforma === 'win32' ? path.win32 : path.posix
  return p.join(repo, 'scripts', 'bots.mjs')
}

function lineaCronDe(repo, node, plataforma) {
  const script = rutaScript(repo, plataforma)
  return `0 * * * * cd ${escaparCronRuta(repo)} && ${escaparCronRuta(node)} ${escaparCronRuta(script)}`
}

function generarSystemd({ node, repo, home, env, plataforma }) {
  const config = typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.length > 0 && path.posix.isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME
    : path.posix.join(home, '.config')
  const dir = path.posix.join(config, 'systemd', 'user')
  const script = rutaScript(repo, plataforma)
  const service = `[Unit]
Description=Importar encargos de bots de OpenBot a Bitácora

[Service]
Type=oneshot
WorkingDirectory=${escaparDirSystemd(repo)}
ExecStart=${escaparArgSystemd(node)} ${escaparArgSystemd(script)}
`
  const timer = `[Unit]
Description=Importar encargos de bots de OpenBot a Bitácora cada hora

[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
`
  return {
    archivos: [
      { ruta: path.posix.join(dir, 'bitacora-bots.service'), contenido: service },
      { ruta: path.posix.join(dir, 'bitacora-bots.timer'), contenido: timer },
    ],
    activar: [
      ['systemctl', '--user', 'daemon-reload'],
      ['systemctl', '--user', 'enable', '--now', 'bitacora-bots.timer'],
    ],
    desactivar: [['systemctl', '--user', 'disable', '--now', 'bitacora-bots.timer']],
  }
}

function generarLaunchd({ node, repo, home, uid, plataforma }) {
  const script = rutaScript(repo, plataforma)
  const ruta = path.posix.join(home, 'Library', 'LaunchAgents', 'com.bitacora.bots.plist')
  const contenido = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.bitacora.bots</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escaparXml(node)}</string>
    <string>${escaparXml(script)}</string>
  </array>
  <key>WorkingDirectory</key><string>${escaparXml(repo)}</string>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`
  return {
    archivos: [{ ruta, contenido }],
    activar: [['launchctl', 'bootstrap', `gui/${uid}`, ruta]],
    desactivar: [['launchctl', 'bootout', `gui/${uid}/com.bitacora.bots`]],
  }
}

function generarSchtasks({ node, repo, plataforma }) {
  const script = rutaScript(repo, plataforma)
  const tr = `"${node}" "${script}"`
  if (tr.length > 261) {
    throw new Error(`La ruta /TR de schtasks supera el límite de 261 caracteres (${tr.length})`)
  }
  return {
    archivos: [],
    activar: [['schtasks', '/Create', '/F', '/SC', 'HOURLY', '/TN', 'Bitacora\\bots', '/TR', tr]],
    desactivar: [['schtasks', '/Delete', '/F', '/TN', 'Bitacora\\bots']],
  }
}

function generarCron() {
  return { archivos: [], activar: [], desactivar: [] }
}

function validarEntradas({ sistema, node, repo, home, uid }) {
  for (const [nombre, valor] of [['node', node], ['repo', repo], ['home', home]]) {
    if (/[\n\r]/.test(String(valor ?? ''))) {
      throw new Error(`${nombre} no puede contener saltos de línea`)
    }
  }
  if (sistema === 'systemd' || sistema === 'launchd') {
    if (!home || !path.posix.isAbsolute(String(home))) {
      throw new Error(`home debe ser una ruta absoluta no vacía para ${sistema}`)
    }
  }
  if (sistema === 'launchd') {
    if (!Number.isInteger(uid) || uid < 0) {
      throw new Error('launchd requiere uid entero >= 0')
    }
  }
}

export function generarProgramacion({ plataforma = process.platform, sistema, node, repo, home, env = process.env, uid } = {}) {
  const sis = resolverSistema(plataforma, sistema)
  validarEntradas({ sistema: sis, node, repo, home, uid })
  const base = { plataforma, sistema: sis, node, repo, home, env, uid }
  let out
  if (sis === 'systemd') out = generarSystemd(base)
  else if (sis === 'launchd') out = generarLaunchd(base)
  else if (sis === 'schtasks') out = generarSchtasks(base)
  else out = generarCron()
  return {
    sistema: sis,
    archivos: out.archivos,
    activar: out.activar,
    desactivar: out.desactivar,
    lineaCron: lineaCronDe(repo, node, plataforma),
  }
}
