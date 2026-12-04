import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { generarProgramacion } from './programador.mjs'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const REPO = realpathSync(path.resolve(path.dirname(SCRIPT_PATH), '..'))

const USO = `Uso:
  node scripts/programar.mjs <mostrar|instalar|desinstalar> [--cron] [--node <ruta>] [--dry-run]

Subcomandos:
  mostrar        Muestra la programación sin tocar nada
  instalar       Escribe los archivos y activa la programación
  desinstalar    Desactiva y borra los archivos

Opciones:
  --cron         Fuerza cron en cualquier plataforma
  --node <ruta>  Ruta al ejecutable de Node
  --dry-run      Con instalar, se comporta como mostrar
  --help         Muestra esta ayuda
`

function escribirUso(salida = process.stderr) {
  salida.write(USO)
}

function formatoComando(cmd) {
  return cmd.map((c) => (/[^\w./:=+@%-]/.test(c) ? JSON.stringify(c) : c)).join(' ')
}

function mostrarProgramacion(prog, { repo }) {
  let out = ''
  out += `Sistema: ${prog.sistema}\n`
  out += `Repo: ${repo}\n`
  out += `Línea de cron:\n${prog.lineaCron}\n`
  if (prog.archivos.length > 0) {
    out += '\nArchivos:\n'
    for (const a of prog.archivos) {
      out += `\n--- ${a.ruta} ---\n`
      out += a.contenido
      if (!a.contenido.endsWith('\n')) out += '\n'
    }
  } else {
    out += '\nArchivos: (ninguno)\n'
  }
  if (prog.activar.length > 0) {
    out += '\nActivar:\n'
    for (const cmd of prog.activar) out += `  ${formatoComando(cmd)}\n`
  } else {
    out += '\nActivar: (ningún comando)\n'
  }
  if (prog.desactivar.length > 0) {
    out += 'Desactivar:\n'
    for (const cmd of prog.desactivar) out += `  ${formatoComando(cmd)}\n`
  } else {
    out += 'Desactivar: (ningún comando)\n'
  }
  if (prog.sistema === 'cron') {
    out += '\nPara añadirla con cron, ejecuta: crontab -e\n'
    out += `y agrega esta línea:\n${prog.lineaCron}\n`
  }
  return out
}

function ejecutarComando(cmd) {
  try {
    execFileSync(cmd[0], cmd.slice(1), { stdio: 'inherit' })
  } catch (err) {
    process.stderr.write(`Error ejecutando comando: ${formatoComando(cmd)}\n${err.message}\n`)
    process.exit(1)
  }
}

function instalar(prog, { dryRun }) {
  if (dryRun) {
    process.stdout.write(mostrarProgramacion(prog, { repo: REPO }))
    return
  }
  for (const a of prog.archivos) {
    mkdirSync(path.dirname(a.ruta), { recursive: true })
    writeFileSync(a.ruta, a.contenido, 'utf8')
  }
  for (const cmd of prog.activar) ejecutarComando(cmd)
  process.stdout.write(mostrarProgramacion(prog, { repo: REPO }))
}

function desinstalar(prog) {
  if (prog.sistema === 'cron') {
    process.stdout.write('Para quitarla de cron, ejecuta: crontab -e\n')
    process.stdout.write(`y elimina esta línea:\n${prog.lineaCron}\n`)
    return
  }
  for (const cmd of prog.desactivar) ejecutarComando(cmd)
  for (const a of prog.archivos) {
    rmSync(a.ruta, { force: true })
  }
  process.stdout.write(`Programación ${prog.sistema} desinstalada.\n`)
}

function main() {
  let values, positionals
  try {
    ;({ values, positionals } = parseArgs({
      args: process.argv.slice(2),
      options: {
        cron: { type: 'boolean', default: false },
        node: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      allowPositionals: true,
      strict: true,
    }))
  } catch (err) {
    process.stderr.write(`${err.message}\n\n`)
    escribirUso(process.stderr)
    process.exit(2)
  }

  if (values.help) {
    escribirUso(process.stdout)
    return
  }

  const sub = positionals[0] ?? 'mostrar'
  if (!['mostrar', 'instalar', 'desinstalar'].includes(sub)) {
    process.stderr.write(`Subcomando desconocido: ${sub}\n\n`)
    escribirUso(process.stderr)
    process.exit(2)
  }
  if (positionals.length > 1) {
    process.stderr.write(`Argumentos inesperados: ${positionals.slice(1).join(' ')}\n\n`)
    escribirUso(process.stderr)
    process.exit(2)
  }

  const home = os.homedir()
  if (!home) {
    process.stderr.write('No se pudo determinar el directorio home\n')
    process.exit(1)
  }

  let prog
  try {
    prog = generarProgramacion({
      plataforma: process.platform,
      sistema: values.cron ? 'cron' : undefined,
      node: values.node ? String(values.node) : process.execPath,
      repo: REPO,
      home,
      env: process.env,
      uid: process.getuid?.(),
    })
  } catch (err) {
    process.stderr.write(`${err.message}\n`)
    process.exit(1)
  }

  if (sub === 'mostrar') {
    process.stdout.write(mostrarProgramacion(prog, { repo: REPO }))
    return
  }
  if (sub === 'instalar') {
    instalar(prog, { dryRun: Boolean(values['dry-run']) })
    return
  }
  desinstalar(prog)
}

main()
