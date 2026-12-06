import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { generarProgramacion } from '../scripts/programador.mjs'

const NODE = '/usr/local/bin/node'
const REPO = '/home/ana/Proyectos/bitacora'
const HOME = '/home/ana'
const UID = 1000

function genera({ plataforma = 'linux', sistema, env = {}, node = NODE, repo = REPO, home = HOME, uid = UID } = {}) {
  return generarProgramacion({ plataforma, sistema, node, repo, home, env, uid })
}

const lineaCron = (repo = REPO, node = NODE) =>
  `0 * * * * cd '${repo}' && '${node}' '${repo}/scripts/bots.mjs'`

describe('scripts/programador.mjs · S7 · sistema por plataforma', () => {
  it('linux por defecto → systemd', () => {
    assert.strictEqual(genera().sistema, 'systemd')
  })

  it('darwin por defecto → launchd', () => {
    assert.strictEqual(genera({ plataforma: 'darwin' }).sistema, 'launchd')
  })

  it('win32 por defecto → schtasks', () => {
    assert.strictEqual(genera({ plataforma: 'win32' }).sistema, 'schtasks')
  })

  it('freebsd (plataforma no listada) por defecto → cron', () => {
    assert.strictEqual(genera({ plataforma: 'freebsd' }).sistema, 'cron')
  })

  it('sistema: "cron" forzado en linux → cron sin archivos ni comandos de activar', () => {
    const r = genera({ plataforma: 'linux', sistema: 'cron' })
    assert.strictEqual(r.sistema, 'cron')
    assert.deepStrictEqual(r.archivos, [])
    assert.deepStrictEqual(r.activar, [])
    assert.deepStrictEqual(r.desactivar, [])
    assert.strictEqual(r.lineaCron, lineaCron())
  })

  it('sistema desconocido lanza Error', () => {
    assert.throws(() => genera({ sistema: 'upstart' }))
  })
})

describe('scripts/programador.mjs · S8 · systemd (linux)', () => {
  it('genera dos archivos en <CONFIG>/systemd/user/', () => {
    const r = genera()
    assert.strictEqual(r.archivos.length, 2)
    const service = r.archivos.find((a) => a.ruta.endsWith('bitacora-bots.service'))
    const timer = r.archivos.find((a) => a.ruta.endsWith('bitacora-bots.timer'))
    assert.ok(service)
    assert.ok(timer)
    assert.strictEqual(service.ruta, '/home/ana/.config/systemd/user/bitacora-bots.service')
    assert.strictEqual(timer.ruta, '/home/ana/.config/systemd/user/bitacora-bots.timer')
  })

  it('service: [Unit] con Description=, [Service] con Type=oneshot, WorkingDirectory y ExecStart', () => {
    const r = genera()
    const service = r.archivos.find((a) => a.ruta.endsWith('.service'))
    const lineas = service.contenido.split('\n')
    assert.ok(lineas.includes('[Unit]'))
    assert.ok(lineas.some((l) => l.startsWith('Description=')), `no hay Description=:\n${service.contenido}`)
    assert.ok(lineas.includes('[Service]'))
    assert.ok(lineas.includes('Type=oneshot'))
    assert.ok(lineas.includes(`WorkingDirectory=${REPO}`))
    assert.ok(
      lineas.includes(`ExecStart="${NODE}" "${REPO}/scripts/bots.mjs"`),
      `no hay ExecStart esperado:\n${service.contenido}`,
    )
  })

  it('timer: [Timer] OnCalendar=hourly Persistent=true, [Install] WantedBy=timers.target', () => {
    const r = genera()
    const timer = r.archivos.find((a) => a.ruta.endsWith('.timer'))
    assert.ok(timer.contenido.includes('[Timer]'))
    assert.ok(timer.contenido.includes('OnCalendar=hourly'))
    assert.ok(timer.contenido.includes('Persistent=true'))
    assert.ok(timer.contenido.includes('[Install]'))
    assert.ok(timer.contenido.includes('WantedBy=timers.target'))
  })

  it('activar y desactivar completos', () => {
    const r = genera()
    assert.deepStrictEqual(r.activar, [
      ['systemctl', '--user', 'daemon-reload'],
      ['systemctl', '--user', 'enable', '--now', 'bitacora-bots.timer'],
    ])
    assert.deepStrictEqual(r.desactivar, [['systemctl', '--user', 'disable', '--now', 'bitacora-bots.timer']])
  })

  it('línea cron también se devuelve en systemd (alternativa)', () => {
    assert.strictEqual(genera().lineaCron, lineaCron())
  })

  it('XDG_CONFIG_HOME absoluta se usa como CONFIG', () => {
    const r = genera({ env: { XDG_CONFIG_HOME: '/cfg' } })
    assert.strictEqual(r.archivos[0].ruta, '/cfg/systemd/user/bitacora-bots.service')
  })

  it('XDG_CONFIG_HOME vacío se ignora y se usa <home>/.config (S5)', () => {
    const r = genera({ env: { XDG_CONFIG_HOME: '' } })
    assert.strictEqual(r.archivos[0].ruta, '/home/ana/.config/systemd/user/bitacora-bots.service')
  })

  it('XDG_CONFIG_HOME relativa se ignora y se usa <home>/.config (S5)', () => {
    const r = genera({ env: { XDG_CONFIG_HOME: 'rel/cfg' } })
    assert.strictEqual(r.archivos[0].ruta, '/home/ana/.config/systemd/user/bitacora-bots.service')
  })
})

describe('scripts/programador.mjs · S9 · launchd (darwin)', () => {
  it('genera un plist bien formado en Library/LaunchAgents', () => {
    const r = genera({ plataforma: 'darwin' })
    assert.strictEqual(r.sistema, 'launchd')
    assert.strictEqual(r.archivos.length, 1)
    assert.strictEqual(
      r.archivos[0].ruta,
      '/home/ana/Library/LaunchAgents/com.bitacora.bots.plist',
    )
    const c = r.archivos[0].contenido
    assert.ok(c.includes('<plist version="1.0">'))
    assert.ok(c.includes('<key>Label</key><string>com.bitacora.bots</string>'))
    assert.ok(c.includes('<key>ProgramArguments</key>'))
    assert.ok(c.includes(`<string>${NODE}</string>`))
    assert.ok(c.includes(`<string>${REPO}/scripts/bots.mjs</string>`))
    assert.ok(c.includes(`<key>WorkingDirectory</key><string>${REPO}</string>`))
    assert.ok(c.includes('<key>StartInterval</key><integer>3600</integer>'))
    assert.ok(c.includes('<key>RunAtLoad</key><true/>'))
    assert.ok(c.includes('</plist>'))
  })

  it('activar y desactivar con gui/<uid>', () => {
    const r = genera({ plataforma: 'darwin', uid: UID })
    assert.deepStrictEqual(r.activar, [['launchctl', 'bootstrap', 'gui/1000', r.archivos[0].ruta]])
    assert.deepStrictEqual(r.desactivar, [['launchctl', 'bootout', 'gui/1000/com.bitacora.bots']])
  })

  it('texto XML escapado (&, <, >, ", \') y sin & suelto', () => {
    const r = genera({
      plataforma: 'darwin',
      node: '/usr/bin/node&tool',
      repo: '/home/ana/a<b"c\'d>e',
    })
    const c = r.archivos[0].contenido
    assert.ok(c.includes('<string>/usr/bin/node&amp;tool</string>'))
    assert.ok(c.includes('<string>/home/ana/a&lt;b&quot;c&apos;d&gt;e</string>'))
    assert.ok(!/&(?!(amp|lt|gt|apos|quot|#\d+|#x[\da-fA-F]+);)/.test(c), `queda & sin escapar:\n${c}`)
  })
})

describe('scripts/programador.mjs · S10 · schtasks (win32)', () => {
  const NODE_WIN = 'C:\\Program Files\\nodejs\\node.exe'
  const REPO_WIN = 'C:\\Users\\ana\\Proyectos\\bitacora'

  it('archivos vacíos, activar con /TR y desactivar', () => {
    const r = genera({ plataforma: 'win32', node: NODE_WIN, repo: REPO_WIN, home: 'C:\\Users\\ana' })
    assert.strictEqual(r.sistema, 'schtasks')
    assert.deepStrictEqual(r.archivos, [])
    const TR = `"${NODE_WIN}" "${REPO_WIN}\\scripts\\bots.mjs"`
    assert.deepStrictEqual(r.activar, [
      ['schtasks', '/Create', '/F', '/SC', 'HOURLY', '/TN', 'Bitacora\\bots', '/TR', TR],
    ])
    assert.deepStrictEqual(r.desactivar, [['schtasks', '/Delete', '/F', '/TN', 'Bitacora\\bots']])
  })

  it('TR de Windows de más de 261 caracteres lanza Error que lo diga', () => {
    const repoLargo = 'C:\\' + 'a'.repeat(300)
    assert.throws(
      () => genera({ plataforma: 'win32', sistema: 'schtasks', node: NODE_WIN, repo: repoLargo, home: 'C:\\Users\\ana' }),
      /261/,
    )
  })
})

describe('scripts/programador.mjs · S11 · cron', () => {
  it('cron: archivos vacíos, activar/desactivar vacíos, línea cron exacta', () => {
    const r = genera({ sistema: 'cron' })
    assert.strictEqual(r.sistema, 'cron')
    assert.deepStrictEqual(r.archivos, [])
    assert.deepStrictEqual(r.activar, [])
    assert.deepStrictEqual(r.desactivar, [])
    assert.strictEqual(r.lineaCron, lineaCron())
  })

  it("comilla simple en rutas → '\\'' se escapa en cron", () => {
    const repo = "/home/ana/it's repo"
    const r = genera({ sistema: 'cron', repo })
    assert.strictEqual(
      r.lineaCron,
      `0 * * * * cd '/home/ana/it'\\''s repo' && '${NODE}' '/home/ana/it'\\''s repo/scripts/bots.mjs'`,
    )
  })

  it('porcentaje en rutas → \\% en cron', () => {
    const r = genera({ sistema: 'cron', repo: '/home/ana/100% disco' })
    assert.strictEqual(r.lineaCron, `0 * * * * cd '/home/ana/100\\% disco' && '${NODE}' '/home/ana/100\\% disco/scripts/bots.mjs'`)
  })
})

describe('scripts/programador.mjs · casos límite de rutas y escaping', () => {
  it('rutas con espacios: WorkingDirectory y ExecStart entre comillas', () => {
    const r = genera({ repo: '/home/ana/Mi repo', node: '/usr/bin/node bin' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(service.includes('WorkingDirectory=/home/ana/Mi repo'))
    assert.ok(service.includes(`ExecStart="/usr/bin/node bin" "/home/ana/Mi repo/scripts/bots.mjs"`))
  })

  it('porcentaje en rutas → %% en ExecStart y WorkingDirectory (especificadores de systemd)', () => {
    const r = genera({ repo: '/home/ana/100% disco' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(service.includes('WorkingDirectory=/home/ana/100%% disco'))
    assert.ok(service.includes('ExecStart="/usr/local/bin/node" "/home/ana/100%% disco/scripts/bots.mjs"'))
  })

  it('comillas simples y dobles en rutas se reflejan en ExecStart', () => {
    const r = genera({ repo: '/home/ana/it\'s "repo"' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(service.includes(`ExecStart="/usr/local/bin/node" "/home/ana/it's \\"repo\\"/scripts/bots.mjs"`))
  })

  it('& y < (no XML) pasan literales en systemd', () => {
    const r = genera({ repo: '/home/ana/a&b<c' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(service.includes('ExecStart="/usr/local/bin/node" "/home/ana/a&b<c/scripts/bots.mjs"'))
  })

  it('unicode en home y repo', () => {
    const r = genera({ home: '/home/josé maría', repo: '/home/josé maría/Proyecto' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service'))
    assert.ok(service.ruta.includes('/home/josé maría/.config/systemd/user/bitacora-bots.service'))
    assert.ok(service.contenido.includes('WorkingDirectory=/home/josé maría/Proyecto'))
    assert.ok(service.contenido.includes(`ExecStart="/usr/local/bin/node" "/home/josé maría/Proyecto/scripts/bots.mjs"`))
  })
})

describe('scripts/programador.mjs · S8 · $ y \\ en ExecStart (systemd)', () => {
  it('dolar en node -> $$ en ExecStart', () => {
    const r = genera({ node: '/a$HOME/b' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(
      service.includes(`ExecStart="/a$$HOME/b" "${REPO}/scripts/bots.mjs"`),
      `no hay $$ en ExecStart:\n${service}`,
    )
  })

  it('${X} en repo -> $${X} en ExecStart', () => {
    const r = genera({ repo: '/home/ana/${X}/ruta' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    const esperado = 'ExecStart="' + NODE + '" "/home/ana/$${X}/ruta/scripts/bots.mjs"'
    assert.ok(service.includes(esperado), `no hay $$ en ExecStart:\n${service}`)
  })

  it('barra invertida en node -> \\\\ en ExecStart', () => {
    const r = genera({ node: '/opt\\node-bin' })
    const service = r.archivos.find((a) => a.ruta.endsWith('.service')).contenido
    assert.ok(
      service.includes(`ExecStart="/opt\\\\node-bin" "${REPO}/scripts/bots.mjs"`),
      `no hay \\\\ en ExecStart:\n${service}`,
    )
  })
})

describe('scripts/programador.mjs · S14 · entradas invalidas lanzan Error', () => {
  const saltos = ['\n', '\r']
  const sistemas = ['systemd', 'launchd', 'schtasks', 'cron']

  function conSalto(campo, salto) {
    const base = { node: NODE, repo: REPO, home: HOME }
    base[campo] = base[campo] + salto
    return base
  }

  for (const salto of saltos) {
    for (const campo of ['node', 'repo', 'home']) {
      for (const sistema of sistemas) {
        const plata = sistema === 'schtasks' ? 'win32' : 'linux'
        it(`${sistema}: ${campo} con salto de linea ${JSON.stringify(salto)} lanza Error`, () => {
          assert.throws(
            () => generarProgramacion({ plataforma: plata, sistema, env: {}, ...conSalto(campo, salto) }),
            Error,
            `${sistema} no valida ${campo} con ${JSON.stringify(salto)}`,
          )
        })
      }
    }
  }

  it('systemd: home vacia lanza Error', () => {
    assert.throws(() => genera({ home: '' }), Error, 'systemd no valida home vacia')
  })

  it('systemd: home relativa lanza Error', () => {
    assert.throws(() => genera({ home: 'relativo/home' }), Error, 'systemd no valida home relativa')
  })

  it('launchd: home vacia lanza Error', () => {
    assert.throws(
      () => genera({ plataforma: 'darwin', sistema: 'launchd', home: '', uid: UID }),
      Error,
      'launchd no valida home vacia',
    )
  })

  it('launchd: home relativa lanza Error', () => {
    assert.throws(
      () => genera({ plataforma: 'darwin', sistema: 'launchd', home: 'relativo/home', uid: UID }),
      Error,
      'launchd no valida home relativa',
    )
  })

  it('launchd sin uid lanza Error', () => {
    assert.throws(
      () =>
        generarProgramacion({ plataforma: 'darwin', sistema: 'launchd', node: NODE, repo: REPO, home: HOME, env: {} }),
      Error,
      'launchd no valida falta de uid',
    )
  })

  it('launchd con uid -1 lanza Error', () => {
    assert.throws(
      () => genera({ plataforma: 'darwin', sistema: 'launchd', uid: -1 }),
      Error,
      'launchd no valida uid -1',
    )
  })

  it('launchd con uid "501" (texto) lanza Error', () => {
    assert.throws(
      () => genera({ plataforma: 'darwin', sistema: 'launchd', uid: '501' }),
      Error,
      'launchd no valida uid texto',
    )
  })

  it('launchd con uid 0 es valido', () => {
    const r = genera({ plataforma: 'darwin', sistema: 'launchd', uid: 0 })
    assert.deepStrictEqual(r.activar, [['launchctl', 'bootstrap', 'gui/0', r.archivos[0].ruta]])
  })
})
