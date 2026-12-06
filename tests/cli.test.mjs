import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawn } from 'node:child_process'
import { writeFile, mkdir, rm, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TMP_DIR = '/tmp/bitacora-tests-cli'

describe('scripts/nota.mjs · --dry-run', () => {
  it('S4 · --dry-run no escribe archivos y sale con código 0', async () => {
    await mkdir(TMP_DIR, { recursive: true })
    const antes = await listar(TMP_DIR)

    const proc = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts/nota.mjs'), '--agente', 'q', '--tarea', 'tarea de prueba', '--dry-run'], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, BITACORA_RAIZ: TMP_DIR },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    let salida = ''
    proc.stdout.on('data', (c) => { salida += c })
    const estado = await new Promise((res) => proc.on('close', res))
    assert.strictEqual(estado, 0, `esperaba salida 0, obtuvo ${estado}`)
    assert.ok(salida.includes('tarea de prueba'), 'debe mostrar el contenido')
    assert.ok(salida.includes('agente: q'), 'debe incluir el agente')

    const despues = await listar(TMP_DIR)
    assert.deepStrictEqual(despues, antes, 'no debe crear ningún archivo')
    await rm(TMP_DIR, { recursive: true, force: true })
  })

  it('S4 · --dry-run con unicode en la tarea', async () => {
    const proc = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts/nota.mjs'), '--agente', 'q', '--tarea', 'tarea con ñ y ✔', '--dry-run'], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, BITACORA_RAIZ: TMP_DIR },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let salida = ''
    proc.stdout.on('data', (c) => { salida += c })
    const estado = await new Promise((res) => proc.on('close', res))
    assert.strictEqual(estado, 0)
    assert.ok(salida.includes('ñ') && salida.includes('✔'), 'debe conservar el unicode')
  })
})

async function listar(dir) {
  try {
    const entries = await readdir(dir, { recursive: true })
    return entries.sort()
  } catch {
    return []
  }
}
