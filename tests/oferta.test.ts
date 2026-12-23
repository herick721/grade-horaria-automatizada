import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validSection } from '../src/solver.ts'
import { stamp } from '../src/format.ts'
import { parseHorario, parseOferta } from '../scripts/update-oferta.mjs'
import type { Dataset } from '../src/types.ts'

const HEADER = 'Disciplina;Nome da disciplina;Professor;Créd;Turma;Destino;Vag;Turno;Horário/Sala;Horas a Distância;SHF;Horas de extensão;Pré-Req;Depto;'
const planilha = (rows: string[], first = 'Período: 20271;Emitido em: 23/12/2026 11:33 h; Data da última atualização: 23/12/2026 11:00h;') =>
  [first, 'Critérios da busca: ', 'Nivel: Graduação; \n', HEADER, ...rows, ''].join('\r\n')
const filler = Array.from({ length: 600 }, (_, i) => `ABC${1000 + i}; NOME ;PROF;4;1AA;QQC;30;I;SEG 07-09   QUA 07-09;0;0;0;NÃO;ABC;`)

test('horário do microhorário: dias, sábado com acento, minutos e turma sem horário', () => {
  assert.deepEqual(parseHorario('SEG 07-09   QUA 09-11'), [{ day: 0, start: 420, end: 540 }, { day: 2, start: 540, end: 660 }])
  assert.deepEqual(parseHorario('SÁB 08-12'), [{ day: 5, start: 480, end: 720 }])
  assert.deepEqual(parseHorario('TER 07:30-09 L522'), [{ day: 1, start: 450, end: 540 }])
  assert.deepEqual(parseHorario('GAVEA'), [])
  assert.deepEqual(parseHorario(''), [])
})
test('horário que não sabemos ler é sinalizado, nunca adivinhado', () => {
  assert.equal(parseHorario('SEG 07-09 QUA a combinar'), null)
  assert.equal(parseHorario('DOM 07-09'), null)
  assert.equal(parseHorario('SEG 09-07'), null)
})
test('planilha: junta os destinos da mesma turma e separa as turmas sem horário', () => {
  const oferta = parseOferta(planilha([...filler,
    'INF1040; PROJ PROG MODULAR ;PROF A;4;3WA;CEG;20;I;SEG 07-09   QUA 07-09;0;0;0; SIM ;INF;',
    'INF1040; PROJ PROG MODULAR ;PROF A;4;3WA;QQC;15;I;SEG 07-09   QUA 07-09;0;0;0; SIM ;INF;',
    'INF1950; PROJ FINAL ;PROF B;4;3WA;QQC;15;I;GAVEA;0;4;0; SIM ;INF;']))
  assert.equal(oferta.period, '20271'); assert.equal(oferta.updatedAt, '2026-12-23T11:00')
  assert.equal(oferta.sections.length, 601); assert.equal(oferta.withoutSchedule, 1)
  assert.deepEqual(oferta.sections.at(-1), { id: 'INF1040-3WA', code: 'INF1040', label: '3WA', name: 'PROJ PROG MODULAR', credits: 4, slots: [{ day: 0, start: 420, end: 540 }, { day: 2, start: 420, end: 540 }], seats: [['CEG', 20], ['QQC', 15]] })
  assert.ok(!JSON.stringify(oferta).includes('PROF'))
})
test('planilha incompleta ou com formato diferente é recusada', () => {
  assert.throws(() => parseOferta('<!DOCTYPE html><html></html>'), /período/)
  assert.throws(() => parseOferta(planilha(filler.slice(0, 20))), /incompleta/)
  assert.throws(() => parseOferta(planilha(filler).replace(';Vag;', ';Lugares;')), /Vag/)
  assert.throws(() => parseOferta(planilha(filler.map((row, i) => i < 50 ? row.replace('QUA 07-09', 'QUA ?') : row))), /formato desconhecido/)
})
test('oferta do microhorário no site: mais recente primeiro, turmas válidas e com vagas', () => {
  const dataset: Dataset = JSON.parse(readFileSync(new URL('../public/data/offering.json', import.meta.url), 'utf8'))
  const ids = dataset.periods.map((period) => period.id)
  assert.deepEqual(ids, [...new Set(ids)].sort().reverse())
  const official = dataset.periods.filter((period) => period.updatedAt)
  assert.ok(official.length >= 1)
  for (const period of official) {
    assert.match(stamp(period.updatedAt!), /^\d\d\/\d\d às \d\d:\d\d$/)
    assert.ok(period.courses.length > 300)
    for (const course of period.courses) for (const section of course.sections) {
      assert.equal(validSection(section), true, `${period.id}/${section.id}`)
      assert.ok(section.seats!.length > 0)
    }
  }
})
