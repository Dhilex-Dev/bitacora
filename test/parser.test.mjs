import { strict as assert } from 'node:assert/strict'
import { describe, it } from 'node:test'

// S0: la spec pide que RAIZ/DIR_NOTAS lean BITACORA_RAIZ. La implementación
// actual aún no lo hace (usa siempre la raíz del repo), por lo que estos dos
// tests quedan en rojo hasta que se implemente S0.
process.env.BITACORA_RAIZ = '/tmp/bitacora-tests-raiz'
// import dinámico: un import estático se evaluaría antes de fijar la variable
const { parsearNota, RAIZ, DIR_NOTAS } = await import('../scripts/notes.mjs')

describe('S0 · Raíz configurable', () => {
  it('S0 · RAIZ respeta BITACORA_RAIZ', () => {
    assert.strictEqual(RAIZ, '/tmp/bitacora-tests-raiz')
  })

  it('S0 · DIR_NOTAS es RAIZ/notas', () => {
    assert.strictEqual(DIR_NOTAS, '/tmp/bitacora-tests-raiz/notas')
  })
})

function tareasDe(texto, ruta = 'notas/2026-01-01/0000-agente.md') {
  const nota = parsearNota(texto, ruta)
  const todas = []
  for (const seccion of nota.secciones) {
    for (const bloque of seccion.bloques) {
      if (bloque.tipo === 'tarea') todas.push(bloque)
    }
  }
  return { nota, todas }
}

describe('S3 · Cierre del frontmatter', () => {
  it('S3 · frontmatter vacío (---/---) es válido: datos {} y cuerpo empieza en línea 2', () => {
    const { nota, todas } = tareasDe('---\n---\n- [ ] tarea\n')
    assert.ok(!nota.avisos.includes('sin frontmatter'), 'no debe avisar sin frontmatter')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 2)
  })

  it('S3 · la línea `----` dentro de la cabecera no cierra el frontmatter', () => {
    const { nota, todas } = tareasDe('---\nfecha: 2026-01-01\n----\n---\n- [ ] tarea\n')
    assert.ok(!nota.avisos.includes('sin frontmatter'), 'no debe avisar sin frontmatter')
    assert.strictEqual(todas.length, 1)
    // La tarea está en la línea 4 (0-based) del texto original.
    assert.strictEqual(todas[0].linea, 4)
  })

  it('S3 · la línea `---texto` dentro de la cabecera no cierra el frontmatter', () => {
    const { nota, todas } = tareasDe('---\nfecha: 2026-01-01\n---texto\n---\n- [ ] tarea\n')
    assert.ok(!nota.avisos.includes('sin frontmatter'), 'no debe avisar sin frontmatter')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 4)
  })

  it('S3 · sin línea de cierre: no hay frontmatter (todo es cuerpo)', () => {
    const { nota, todas } = tareasDe('---\nfecha: 2026-01-01\n- [ ] tarea\n')
    assert.ok(nota.avisos.includes('sin frontmatter'), 'debe avisar sin frontmatter')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 2)
  })

  it('S3 · frontmatter con CRLF (---/---) es válido', () => {
    const { nota, todas } = tareasDe('---\r\n---\r\n- [ ] tarea\r\n')
    assert.ok(!nota.avisos.includes('sin frontmatter'), 'no debe avisar sin frontmatter')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 2)
  })

  it('S3 · tarea.linea es índice 0-based del texto original con frontmatter', () => {
    const { nota, todas } = tareasDe('---\nfecha: 2026-01-01\n---\n- [ ] tarea\n')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 3)
  })

  it('S3 · tarea.linea es índice 0-based del texto original con CRLF y frontmatter', () => {
    const { nota, todas } = tareasDe('---\r\nfecha: 2026-01-01\r\n---\r\n- [ ] tarea\r\n')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].linea, 3)
  })

  it('S3 · unicode en el texto de la tarea', () => {
    const { todas } = tareasDe('---\n---\n- [ ] tarea con ñ y emoji ✔\n')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].texto, 'tarea con ñ y emoji ✔')
  })

  it('S3 · texto de tarea con espacios extra se trimea', () => {
    const { todas } = tareasDe('---\n---\n- [ ]   tarea con espacios   \n')
    assert.strictEqual(todas.length, 1)
    assert.strictEqual(todas[0].texto, 'tarea con espacios')
  })

  it('S3 · texto de tarea sin frontmatter conserva línea 0-based real', () => {
    const { todas } = tareasDe('- [ ] primera\n- [ ] segunda\n')
    assert.strictEqual(todas.length, 2)
    assert.strictEqual(todas[0].linea, 0)
    assert.strictEqual(todas[1].linea, 1)
  })
})
