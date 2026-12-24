import test from 'node:test'
import assert from 'node:assert/strict'
import { plural } from '../src/format.ts'

test('plural usa o singular só para 1 e separa os milhares', () => {
  assert.equal(plural(1, 'opção', 'opções'), '1 opção')
  assert.equal(plural(0, 'opção', 'opções'), '0 opções')
  assert.equal(plural(2, 'opção', 'opções'), '2 opções')
  assert.equal(plural(1332, 'turma', 'turmas'), '1.332 turmas')
})
