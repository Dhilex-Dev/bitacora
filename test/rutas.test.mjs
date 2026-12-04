import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import path from 'node:path'
import { rutas } from '../scripts/rutas.mjs'

const HOME = '/home/ana'
const HOME_UNICODE = '/home/josé maría'
const WIN_HOME = 'C:\\Users\\ana'

function linuxEsperado(home = HOME) {
  return {
    openbotDb: path.posix.join(home, '.config', 'OpenBot', 'openbot.db'),
    opencodeDb: path.posix.join(home, '.local', 'share', 'opencode', 'opencode.db'),
    estadoDir: path.posix.join(home, '.local', 'state', 'bitacora'),
  }
}

function macosEsperado(home = HOME) {
  return {
    openbotDb: path.posix.join(home, 'Library', 'Application Support', 'OpenBot', 'openbot.db'),
    opencodeDb: linuxEsperado(home).opencodeDb,
    estadoDir: path.posix.join(home, 'Library', 'Application Support', 'bitacora'),
  }
}

function winEsperado(home = WIN_HOME) {
  return {
    openbotDb: path.win32.join(home, 'AppData', 'Roaming', 'OpenBot', 'openbot.db'),
    opencodeDb: path.win32.join(home, '.local', 'share', 'opencode', 'opencode.db'),
    estadoDir: path.win32.join(home, 'AppData', 'Local', 'bitacora'),
  }
}

describe('scripts/rutas.mjs · S1 — Linux y plataformas no listadas (freebsd)', () => {
  it('S1 · linux sin XDG usa valores por defecto bajo home', () => {
    const r = rutas({ plataforma: 'linux', env: {}, home: HOME })
    assert.deepStrictEqual(r, linuxEsperado())
    assert.ok(path.posix.isAbsolute(r.openbotDb))
    assert.ok(path.posix.isAbsolute(r.opencodeDb))
    assert.ok(path.posix.isAbsolute(r.estadoDir))
  })

  it('S1 · freebsd se trata como linux', () => {
    const r = rutas({ plataforma: 'freebsd', env: {}, home: HOME })
    assert.deepStrictEqual(r, linuxEsperado())
  })

  it('S1 · XDG_CONFIG_HOME / XDG_DATA_HOME / XDG_STATE_HOME se respetan', () => {
    const r = rutas({
      plataforma: 'linux',
      env: { XDG_CONFIG_HOME: '/cfg', XDG_DATA_HOME: '/data', XDG_STATE_HOME: '/state' },
      home: HOME,
    })
    assert.deepStrictEqual(r, {
      openbotDb: '/cfg/OpenBot/openbot.db',
      opencodeDb: '/data/opencode/opencode.db',
      estadoDir: '/state/bitacora',
    })
  })

  it('S1 · XDG vacío se ignora y se usa el valor por defecto (S5)', () => {
    const r = rutas({ plataforma: 'linux', env: { XDG_CONFIG_HOME: '' }, home: HOME })
    assert.strictEqual(r.openbotDb, linuxEsperado().openbotDb)
  })

  it('S1 · XDG relativa se ignora y se usa el valor por defecto (S5)', () => {
    const r = rutas({ plataforma: 'linux', env: { XDG_DATA_HOME: 'rel/dir' }, home: HOME })
    assert.strictEqual(r.opencodeDb, linuxEsperado().opencodeDb)
  })

  it('S1 · XDG con barra final se usa y se normaliza', () => {
    const r = rutas({ plataforma: 'linux', env: { XDG_STATE_HOME: '/state/' }, home: HOME })
    assert.strictEqual(r.estadoDir, path.posix.join('/state', 'bitacora'))
  })

  it('S1 · home con espacios y unicode', () => {
    const r = rutas({ plataforma: 'linux', env: {}, home: HOME_UNICODE })
    assert.deepStrictEqual(r, linuxEsperado(HOME_UNICODE))
  })

  it('S1 · env vacío {} no lanza', () => {
    assert.doesNotThrow(() => rutas({ plataforma: 'linux', env: {}, home: HOME }))
  })
})

describe('scripts/rutas.mjs · S2 — macOS (darwin)', () => {
  it('S2 · darwin sin XDG', () => {
    const r = rutas({ plataforma: 'darwin', env: {}, home: HOME })
    assert.deepStrictEqual(r, macosEsperado())
  })

  it('S2 · darwin: opencodeDb sigue XDG como Linux y openbotDb usa Application Support', () => {
    const r = rutas({
      plataforma: 'darwin',
      env: { XDG_DATA_HOME: '/data' },
      home: HOME,
    })
    assert.strictEqual(r.opencodeDb, '/data/opencode/opencode.db')
    assert.strictEqual(r.openbotDb, macosEsperado().openbotDb)
    assert.strictEqual(r.estadoDir, macosEsperado().estadoDir)
  })
})

describe('scripts/rutas.mjs · S3 — Windows (win32)', () => {
  it('S3 · win32 con APPDATA / LOCALAPPDATA / XDG_DATA_HOME', () => {
    const r = rutas({
      plataforma: 'win32',
      env: {
        APPDATA: 'C:\\Users\\ana\\AppData\\Roaming',
        LOCALAPPDATA: 'C:\\Users\\ana\\AppData\\Local',
        XDG_DATA_HOME: 'D:\\data',
      },
      home: WIN_HOME,
    })
    assert.deepStrictEqual(r, {
      openbotDb: 'C:\\Users\\ana\\AppData\\Roaming\\OpenBot\\openbot.db',
      opencodeDb: 'D:\\data\\opencode\\opencode.db',
      estadoDir: 'C:\\Users\\ana\\AppData\\Local\\bitacora',
    })
  })

  it('S3 · win32 sin APPDATA ni LOCALAPPDATA usa home por defecto', () => {
    const r = rutas({ plataforma: 'win32', env: {}, home: WIN_HOME })
    assert.deepStrictEqual(r, winEsperado())
  })

  it('S3 · win32 todas las rutas usan separador \\', () => {
    const r = rutas({ plataforma: 'win32', env: {}, home: WIN_HOME })
    for (const valor of Object.values(r)) {
      assert.ok(typeof valor === 'string' && !valor.includes('/'), `ruta con separador equivocado: ${valor}`)
      assert.ok(valor.includes('\\'), `ruta sin separador de Windows: ${valor}`)
    }
  })
})

describe('scripts/rutas.mjs · S4 — variables BITACORA_* mandan en cualquier plataforma', () => {
  it('S4 · BITACORA_OPENBOT_DB absoluta sobresale todo en linux', () => {
    const valor = '/override/openbot.db'
    const r = rutas({ plataforma: 'linux', env: { BITACORA_OPENBOT_DB: valor }, home: HOME })
    assert.strictEqual(r.openbotDb, valor)
    assert.strictEqual(r.opencodeDb, linuxEsperado().opencodeDb)
    assert.strictEqual(r.estadoDir, linuxEsperado().estadoDir)
  })

  it('S4 · BITACORA_OPENCODE_DB en macOS sobresale la ruta XDG de macOS', () => {
    const valor = '/override/opencode.db'
    const r = rutas({ plataforma: 'darwin', env: { BITACORA_OPENCODE_DB: valor }, home: HOME })
    assert.strictEqual(r.opencodeDb, valor)
    assert.strictEqual(r.openbotDb, macosEsperado().openbotDb)
  })

  it('S4 · BITACORA_ESTADO_DIR relativa se devuelve absoluta en win32', () => {
    const r = rutas({ plataforma: 'win32', env: { BITACORA_ESTADO_DIR: 'rel\\estado' }, home: WIN_HOME })
    assert.strictEqual(r.estadoDir, path.win32.resolve('rel\\estado'))
    assert.ok(path.win32.isAbsolute(r.estadoDir))
    assert.ok(r.estadoDir.includes('\\'))
  })

  it('S4 · BITACORA_* relativa se devuelve absoluta en linux', () => {
    const r = rutas({
      plataforma: 'linux',
      env: {
        BITACORA_OPENBOT_DB: 'rel/db.db',
        BITACORA_OPENCODE_DB: 'rel/opencode.db',
        BITACORA_ESTADO_DIR: 'rel/estado',
      },
      home: HOME,
    })
    assert.strictEqual(r.openbotDb, path.posix.resolve('rel/db.db'))
    assert.strictEqual(r.opencodeDb, path.posix.resolve('rel/opencode.db'))
    assert.strictEqual(r.estadoDir, path.posix.resolve('rel/estado'))
    assert.ok(path.posix.isAbsolute(r.openbotDb))
    assert.ok(path.posix.isAbsolute(r.opencodeDb))
    assert.ok(path.posix.isAbsolute(r.estadoDir))
  })
})

describe('scripts/rutas.mjs · S5 — XDG vacía o relativa se ignora en toda plataforma', () => {
  it('S5 · XDG_CONFIG_HOME vacía en macOS usa el por defecto de macOS', () => {
    const r = rutas({ plataforma: 'darwin', env: { XDG_CONFIG_HOME: '' }, home: HOME })
    assert.strictEqual(r.openbotDb, macosEsperado().openbotDb)
  })

  it('S5 · XDG_STATE_HOME relativa en linux usa el por defecto', () => {
    const r = rutas({ plataforma: 'linux', env: { XDG_STATE_HOME: 'rel/state' }, home: HOME })
    assert.strictEqual(r.estadoDir, linuxEsperado().estadoDir)
  })
})

describe('scripts/rutas.mjs · huecos de la revisión de la fase 1 (REV-3)', () => {
  it('S2/S5 · darwin: XDG_DATA_HOME vacío se ignora y se usa el default de macOS', () => {
    const r = rutas({ plataforma: 'darwin', env: { XDG_DATA_HOME: '' }, home: HOME })
    assert.strictEqual(r.opencodeDb, macosEsperado().opencodeDb)
    assert.ok(path.posix.isAbsolute(r.opencodeDb))
  })

  it('S2/S5 · darwin: XDG_DATA_HOME relativa se ignora y se usa el default de macOS', () => {
    const r = rutas({ plataforma: 'darwin', env: { XDG_DATA_HOME: 'rel/data' }, home: HOME })
    assert.strictEqual(r.opencodeDb, macosEsperado().opencodeDb)
  })

  it('S3/S5 · win32: XDG_DATA_HOME vacío se ignora y se usa el default de Windows', () => {
    const r = rutas({ plataforma: 'win32', env: { XDG_DATA_HOME: '' }, home: WIN_HOME })
    assert.strictEqual(r.opencodeDb, winEsperado().opencodeDb)
    assert.ok(r.opencodeDb.includes('\\'))
  })

  it('S3/S5 · win32: XDG_DATA_HOME relativa se ignora y se usa el default de Windows', () => {
    const r = rutas({ plataforma: 'win32', env: { XDG_DATA_HOME: 'rel\\data' }, home: WIN_HOME })
    assert.strictEqual(r.opencodeDb, winEsperado().opencodeDb)
  })

  it('S4/S5 · BITACORA_OPENBOT_DB vacío ("") no manda aunque haya XDG_CONFIG_HOME', () => {
    const r = rutas({
      plataforma: 'linux',
      env: { XDG_CONFIG_HOME: '/cfg', BITACORA_OPENBOT_DB: '' },
      home: HOME,
    })
    assert.strictEqual(r.openbotDb, '/cfg/OpenBot/openbot.db')
  })

  it('S4/S5 · BITACORA_ESTADO_DIR vacío ("") no manda', () => {
    const r = rutas({ plataforma: 'linux', env: { BITACORA_ESTADO_DIR: '' }, home: HOME })
    assert.strictEqual(r.estadoDir, linuxEsperado().estadoDir)
  })

  it('S4 · linux: BITACORA_* manda sobre XDG_* cuando ambas están definidas', () => {
    const r = rutas({
      plataforma: 'linux',
      env: {
        XDG_CONFIG_HOME: '/cfg',
        XDG_STATE_HOME: '/state',
        BITACORA_OPENBOT_DB: '/override/openbot.db',
        BITACORA_ESTADO_DIR: '/override/estado',
      },
      home: HOME,
    })
    assert.strictEqual(r.openbotDb, '/override/openbot.db')
    assert.strictEqual(r.estadoDir, '/override/estado')
    assert.strictEqual(r.opencodeDb, linuxEsperado().opencodeDb)
  })

  it('S4 · darwin: BITACORA_OPENCODE_DB manda sobre XDG_DATA_HOME definido', () => {
    const r = rutas({
      plataforma: 'darwin',
      env: { XDG_DATA_HOME: '/data', BITACORA_OPENCODE_DB: '/override/opencode.db' },
      home: HOME,
    })
    assert.strictEqual(r.opencodeDb, '/override/opencode.db')
    assert.strictEqual(r.openbotDb, macosEsperado().openbotDb)
  })

  it('S4 · win32: BITACORA_OPENBOT_DB manda sobre APPDATA definido', () => {
    const r = rutas({
      plataforma: 'win32',
      env: { APPDATA: 'C:\\Users\\ana\\AppData\\Roaming', BITACORA_OPENBOT_DB: 'C:\\override\\openbot.db' },
      home: WIN_HOME,
    })
    assert.strictEqual(r.openbotDb, 'C:\\override\\openbot.db')
    assert.ok(path.win32.isAbsolute(r.openbotDb))
  })
})
