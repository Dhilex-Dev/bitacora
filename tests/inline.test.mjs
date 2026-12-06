import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inline, esc } from '../web/inline.js'

test('T10 · URL con * no se altera por la cursiva', () => {
  const html = inline('ver [la doc](https://ej.com/a*b*c) ahora')
  assert.equal(
    html,
    'ver <a href="https://ej.com/a*b*c" target="_blank" rel="noreferrer noopener">la doc</a> ahora'
  )
})

test('T10 · URL con acento grave no se altera por el código inline', () => {
  assert.equal(
    inline('[x](https://ej.com/a`b`c)'),
    '<a href="https://ej.com/a`b`c" target="_blank" rel="noreferrer noopener">x</a>'
  )
})

test('T10 · el texto literal __CODE_0__ no se sustituye por código', () => {
  assert.equal(inline('usa `x` y no __CODE_0__'), 'usa <code>x</code> y no __CODE_0__')
})

test('T10 · un \\u0000 en la nota no inyecta marcadores', () => {
  assert.equal(inline('a\u0000C0\u0000b `z`'), 'aC0b <code>z</code>')
})

test('código, negrita, cursiva y enlace', () => {
  assert.equal(inline('`a*b*` **n** *c*'), '<code>a*b*</code> <strong>n</strong> <em>c</em>')
  assert.equal(
    inline('[**hola**](http://x.y)'),
    '<a href="http://x.y" target="_blank" rel="noreferrer noopener"><strong>hola</strong></a>'
  )
})

test('código dentro del texto de un enlace', () => {
  assert.equal(
    inline('[el `cmd`](https://x.y)'),
    '<a href="https://x.y" target="_blank" rel="noreferrer noopener">el <code>cmd</code></a>'
  )
})

test('escapa HTML y no acepta enlaces que no sean http(s)', () => {
  assert.equal(inline('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;')
  assert.equal(inline('[x](javascript:alert(1))'), '[x](javascript:alert(1))')
  assert.equal(esc("'"), '&#39;')
})
