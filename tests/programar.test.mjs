import { strict as assert } from 'node:assert/strict'
import { describe, it, after } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(PROJECT_ROOT, 'scripts/programar.mjs')
const BASE = path.join(os.tmpdir(), 'bitacora-programar-tests')
const creadas = [] // carpetas bitacora-s15-* creadas por este archivo; el after solo borra estas

function sistemaPorDefecto() {
  const p = process.platform
  return p === 'linux' ? 'systemd' : p === 'darwin' ? 'launchd' : p === 'win32' ? 'schtasks' : 'cron'
}

function tmpEnv() {
  rmSync(BASE, { recursive: true, force: true })
  mkdirSync(BASE, { recursive: true })
  return { ...process.env, HOME: BASE, XDG_CONFIG_HOME: BASE }
}

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: PROJECT_ROOT,
    env: tmpEnv(),
    encoding: 'utf8',
  })
}

function archivosTmp() {
  try {
    return readdirSync(BASE, { recursive: true }).sort()
  } catch {
    return []
  }
}

describe('scripts/programar.mjs · S12 · CLI', () => {
  it('package.json expone el script programar', () => {
    const pkg = JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'))
    assert.strictEqual(pkg.scripts.programar, 'node scripts/programar.mjs')
  })

  it('sin subcomando (= mostrar): código 0, imprime sistema y rutas, no crea archivos', () => {
    const antes = archivosTmp()
    const res = run([])
    assert.strictEqual(res.status, 0, `esperaba salida 0, obtuvo ${res.status}\nstderr: ${res.stderr}`)
    assert.ok(res.stdout.includes(sistemaPorDefecto()), `no imprime el sistema:\n${res.stdout}`)
    assert.ok(res.stdout.includes(PROJECT_ROOT), `no imprime la ruta del repo:\n${res.stdout}`)
    assert.deepStrictEqual(archivosTmp(), antes, 'no debe crear nada en la carpeta temporal')
  })

  it('mostrar explícito: código 0, imprime sistema y rutas, no crea archivos', () => {
    const antes = archivosTmp()
    const res = run(['mostrar'])
    assert.strictEqual(res.status, 0)
    assert.ok(res.stdout.includes(sistemaPorDefecto()))
    assert.ok(res.stdout.includes(PROJECT_ROOT))
    assert.deepStrictEqual(archivosTmp(), antes)
  })

  it('instalar --dry-run: igual que mostrar, nada creado', () => {
    const antes = archivosTmp()
    const res = run(['instalar', '--dry-run'])
    assert.strictEqual(res.status, 0)
    assert.ok(res.stdout.includes(sistemaPorDefecto()))
    assert.deepStrictEqual(archivosTmp(), antes)
  })

  it('--node /x/y/node aparece en la salida', () => {
    const res = run(['mostrar', '--node', '/x/y/node'])
    assert.strictEqual(res.status, 0)
    assert.ok(res.stdout.includes('/x/y/node'))
  })

  it('--cron muestra la línea de cron y cómo añadirla', () => {
    const res = run(['mostrar', '--cron'])
    assert.strictEqual(res.status, 0)
    assert.ok(res.stdout.includes('0 * * * *'), `no imprime la línea de cron:\n${res.stdout}`)
    assert.ok(res.stdout.includes('crontab -e'), `no explica cómo añadirla:\n${res.stdout}`)
  })

  it('subcomando desconocido → código 2', () => {
    const res = run(['no-existe'])
    assert.strictEqual(res.status, 2)
  })

  it('opción desconocida → código 2', () => {
    const res = run(['mostrar', '--opcion-inesistente'])
    assert.strictEqual(res.status, 2)
  })
})

describe('scripts/programar.mjs · S15 · CLI real con systemctl falso (solo linux)', () => {
  function mkTmpEnv({ pathSoloBin = true } = {}) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'bitacora-s15-'))
    creadas.push(tmp)
    const bin = path.join(tmp, 'bin')
    mkdirSync(bin, { recursive: true })
    const env = { ...process.env, HOME: tmp, XDG_CONFIG_HOME: '', PATH: pathSoloBin ? bin : '' }
    return { tmp, bin, env }
  }

  function runReal(args, env) {
    return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: PROJECT_ROOT, env, encoding: 'utf8' })
  }

  function leerLog(tmp) {
    return readFileSync(path.join(tmp, 'systemctl.log'), 'utf8').split('\n').filter(Boolean)
  }

  function fakeSystemctl(bin, tmp, { exitCode = 0 } = {}) {
    const systemctl = path.join(bin, 'systemctl')
    const log = path.join(tmp, 'systemctl.log')
    writeFileSync(
      systemctl,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\nexit ${exitCode}\n`,
      { mode: 0o755 },
    )
    return { systemctl, log }
  }

  it('--help: codigo 0 y el uso por stdout', { skip: process.platform !== 'linux' }, () => {
    const { env } = mkTmpEnv()
    const res = runReal(['--help'], env)
    assert.strictEqual(res.status, 0, `estado ${res.status}\nstderr: ${res.stderr}`)
    assert.ok(res.stdout.includes('Uso:'), `no imprime el uso:\n${res.stdout}`)
  })

  it('posicional de mas (mostrar extra): codigo 2', { skip: process.platform !== 'linux' }, () => {
    const { env } = mkTmpEnv()
    const res = runReal(['mostrar', 'extra'], env)
    assert.strictEqual(res.status, 2)
  })

  it('--cron desinstalar: codigo 0, crontab -e y la linea, sin decir desinstalada', { skip: process.platform !== 'linux' }, () => {
    const { env } = mkTmpEnv()
    const res = runReal(['--cron', 'desinstalar'], env)
    assert.strictEqual(res.status, 0, `estado ${res.status}\nstderr: ${res.stderr}`)
    assert.ok(res.stdout.includes('crontab -e'), `no menciona crontab -e:\n${res.stdout}`)
    assert.ok(res.stdout.includes('0 * * * *'), `no imprime la linea de cron:\n${res.stdout}`)
    assert.ok(res.stdout.includes(PROJECT_ROOT), `no imprime el repo en la linea:\n${res.stdout}`)
    assert.ok(!res.stdout.includes('desinstalada'), `dice desinstalada:\n${res.stdout}`)
  })

  it('instalar real: escribe los dos archivos y ejecuta activar en orden', { skip: process.platform !== 'linux' }, () => {
    const { tmp, bin, env } = mkTmpEnv()
    fakeSystemctl(bin, tmp)
    const res = runReal(['instalar'], env)
    assert.strictEqual(res.status, 0, `estado ${res.status}\nstderr: ${res.stderr}`)
    const service = path.join(tmp, '.config', 'systemd', 'user', 'bitacora-bots.service')
    const timer = path.join(tmp, '.config', 'systemd', 'user', 'bitacora-bots.timer')
    assert.ok(existsSync(service), `no se creo ${service}`)
    assert.ok(existsSync(timer), `no se creo ${timer}`)
    assert.deepStrictEqual(leerLog(tmp), ['--user daemon-reload', '--user enable --now bitacora-bots.timer'])
  })

  it('desinstalar real: ejecuta desactivar y borra los dos archivos', { skip: process.platform !== 'linux' }, () => {
    const { tmp, bin, env } = mkTmpEnv()
    fakeSystemctl(bin, tmp)
    runReal(['instalar'], env)
    const service = path.join(tmp, '.config', 'systemd', 'user', 'bitacora-bots.service')
    const timer = path.join(tmp, '.config', 'systemd', 'user', 'bitacora-bots.timer')
    const res = runReal(['desinstalar'], env)
    assert.strictEqual(res.status, 0, `estado ${res.status}\nstderr: ${res.stderr}`)
    const lineas = leerLog(tmp)
    assert.ok(lineas.includes('--user disable --now bitacora-bots.timer'), `log: ${lineas.join(' | ')}`)
    assert.ok(!existsSync(service), 'el service no se borro')
    assert.ok(!existsSync(timer), 'el timer no se borro')
  })

  it('comando que falla (systemctl sale 1): instalar codigo 1, nombra el comando, un solo comando', { skip: process.platform !== 'linux' }, () => {
    const { tmp, bin, env } = mkTmpEnv()
    fakeSystemctl(bin, tmp, { exitCode: 1 })
    const res = runReal(['instalar'], env)
    assert.strictEqual(res.status, 1, `estado ${res.status}\nstdout: ${res.stdout}`)
    assert.ok(res.stderr.includes('systemctl'), `no nombra el comando:\n${res.stderr}`)
    assert.ok(res.stderr.includes('daemon-reload'), `no nombra el comando fallido:\n${res.stderr}`)
    const lineas = leerLog(tmp)
    assert.strictEqual(lineas.length, 1, `se ejecutaron mas comandos: ${lineas.join(' | ')}`)
    assert.strictEqual(lineas[0], '--user daemon-reload')
  })

  it('comando inexistente (PATH con bin vacio): codigo 1', { skip: process.platform !== 'linux' }, () => {
    const { env } = mkTmpEnv({ pathSoloBin: false })
    const res = runReal(['instalar'], env)
    assert.strictEqual(res.status, 1, `estado ${res.status}\nstderr: ${res.stderr}`)
    assert.ok(res.stderr.includes('systemctl'), `no nombra el comando:\n${res.stderr}`)
  })

  after(() => {
    for (const tmp of creadas) {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
