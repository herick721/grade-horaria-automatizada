import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { displayName } from '../scripts/names.mjs'

test('nomes: caixa, preposições, algarismos romanos e acentos do catálogo', () => {
  assert.equal(displayName('Fisica Ii'), 'Física II')
  assert.equal(displayName('Bancos De Dados'), 'Bancos de Dados')
  assert.equal(displayName('Calculo A Varias Variaveis I'), 'Cálculo a Várias Variáveis I')
  assert.equal(displayName('Relacoes Internacionais Xiii'), 'Relações Internacionais XIII')
  assert.equal(displayName('PROJ GRAD ENG CONTR E AUTOM II'), 'Proj Grad Eng Contr e Autom II')
  assert.equal(displayName('Tóp Avançado de Matemática A'), 'Tóp Avançado de Matemática A', 'última palavra mantém maiúscula')
  assert.equal(displayName('Optativa de Filosofia CB-CTC'), 'Optativa de Filosofia CB-CTC', 'siglas ficam')
  assert.equal(displayName('Orientação e construção de trajetória II'), 'Orientação e construção de trajetória II', 'nome já revisado não muda')
  assert.equal(displayName('Gestao de Pessoas'), 'Gestão de Pessoas')
})

test('nomes: a oferta usa o mesmo nome da aba Meu Progresso', () => {
  const offering = JSON.parse(readFileSync(new URL('../public/data/offering.json', import.meta.url), 'utf8'))
  const progress = JSON.parse(readFileSync(new URL('../public/data/progress.json', import.meta.url), 'utf8'))
  const course = offering.periods.find((period: { id: string }) => period.id === '20261').courses.find((item: { code: string }) => item.code === 'INF1383')
  assert.equal(course.name, 'Bancos de Dados')
  assert.equal(course.name, progress.requisitos.disciplinas.INF1383.nome)
})
