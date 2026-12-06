import os from 'node:os'
import path from 'node:path'

function xdgValido(valor, p) {
  return typeof valor === 'string' && valor.length > 0 && p.isAbsolute(valor)
}

export function rutas({ plataforma = process.platform, env = process.env, home = os.homedir() } = {}) {
  const p = plataforma === 'win32' ? path.win32 : path.posix

  let openbotDb
  let opencodeDb
  let estadoDir

  if (plataforma === 'darwin') {
    const data = xdgValido(env.XDG_DATA_HOME, p)
      ? env.XDG_DATA_HOME
      : p.join(home, '.local', 'share')
    openbotDb = p.join(home, 'Library', 'Application Support', 'OpenBot', 'openbot.db')
    opencodeDb = p.join(data, 'opencode', 'opencode.db')
    estadoDir = p.join(home, 'Library', 'Application Support', 'bitacora')
  } else if (plataforma === 'win32') {
    const appData = typeof env.APPDATA === 'string' && env.APPDATA.length > 0
      ? env.APPDATA
      : p.join(home, 'AppData', 'Roaming')
    const localAppData = typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.length > 0
      ? env.LOCALAPPDATA
      : p.join(home, 'AppData', 'Local')
    const data = xdgValido(env.XDG_DATA_HOME, p)
      ? env.XDG_DATA_HOME
      : p.join(home, '.local', 'share')
    openbotDb = p.join(appData, 'OpenBot', 'openbot.db')
    opencodeDb = p.join(data, 'opencode', 'opencode.db')
    estadoDir = p.join(localAppData, 'bitacora')
  } else {
    const config = xdgValido(env.XDG_CONFIG_HOME, p)
      ? env.XDG_CONFIG_HOME
      : p.join(home, '.config')
    const data = xdgValido(env.XDG_DATA_HOME, p)
      ? env.XDG_DATA_HOME
      : p.join(home, '.local', 'share')
    const state = xdgValido(env.XDG_STATE_HOME, p)
      ? env.XDG_STATE_HOME
      : p.join(home, '.local', 'state')
    openbotDb = p.join(config, 'OpenBot', 'openbot.db')
    opencodeDb = p.join(data, 'opencode', 'opencode.db')
    estadoDir = p.join(state, 'bitacora')
  }

  if (env.BITACORA_OPENBOT_DB) {
    openbotDb = p.resolve(env.BITACORA_OPENBOT_DB)
  }
  if (env.BITACORA_OPENCODE_DB) {
    opencodeDb = p.resolve(env.BITACORA_OPENCODE_DB)
  }
  if (env.BITACORA_ESTADO_DIR) {
    estadoDir = p.resolve(env.BITACORA_ESTADO_DIR)
  }

  return { openbotDb, opencodeDb, estadoDir }
}
