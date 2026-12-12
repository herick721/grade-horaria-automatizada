import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildProgressData, completedCredits, dependents, describeDnf, evaluateCourse, evaluateItem, parseRequirement, parseSauText, unlockedBy, withCorequisites } from '../src/progress.ts'
import type { ProgressState, RawProgressData } from '../src/progress.ts'

const raw: RawProgressData = {
  requisitos: JSON.parse(readFileSync(new URL('../data/progress/requisitos.json', import.meta.url), 'utf8')),
  curriculos: JSON.parse(readFileSync(new URL('../data/progress/curriculos.json', import.meta.url), 'utf8')),
}
const data = buildProgressData(raw)
const cc = data.programs.find((program) => program.id === 'ciencia-computacao')!.curricula[0]
const state = (completed: string[], extra: Partial<ProgressState> = {}): ProgressState => ({ completed: new Set(completed), extraCredits: 0, assumeLevels: true, ...extra })
const evaluate = (code: string, s: ProgressState) => evaluateCourse(data, code, s, completedCredits(cc, s))

test('requisitos: "ou", "e" e parênteses viram alternativas (DNF)', () => {
  assert.deepEqual(parseRequirement(''), [])
  assert.deepEqual(parseRequirement('INF1007 | INF1037'), [[{ kind: 'course', code: 'INF1007' }], [{ kind: 'course', code: 'INF1037' }]])
  assert.deepEqual(parseRequirement('(INF1007 | INF1037) & MAT1320').map((option) => option.map((item) => 'code' in item ? item.code : '')), [['INF1007', 'MAT1320'], ['INF1037', 'MAT1320']])
  assert.deepEqual(parseRequirement('120cr & NIVEL:PORTUGUÊS:3'), [[{ kind: 'credits', min: 120 }, { kind: 'level', area: 'PORTUGUÊS', level: 3 }]])
  assert.equal(describeDnf(parseRequirement('(INF1111 & INF2222) | INF3333')), '(INF1111 e INF2222) ou INF3333')
  assert.throws(() => parseRequirement('INF1007 |'), /incompleto/)
  assert.throws(() => parseRequirement('(INF1007'), /Parêntese/)
  assert.throws(() => parseRequirement('INF100'), /desconhecido/)
})

test('dados: toda expressão é válida e todo item do currículo tem requisitos e créditos coerentes', () => {
  for (const program of data.programs) for (const curriculum of program.curricula) {
    const sum = curriculum.items.reduce((total, item) => total + item.credits, 0)
    if (curriculum.note) assert.ok(sum <= curriculum.totalCredits, `${curriculum.id}: soma de créditos`)
    else assert.equal(sum, curriculum.totalCredits, `${curriculum.id}: soma de créditos (explique diferenças em "nota")`)
    for (const item of curriculum.items) {
      if (item.group) { assert.ok(data.groups[item.code], `grupo ${item.code}`); continue }
      assert.ok(data.courses[item.code], `${curriculum.id}: falta ${item.code} em requisitos.json`)
      assert.equal(data.courses[item.code].credits, item.credits, `${item.code}: créditos`)
    }
  }
  for (const [code, group] of Object.entries(data.groups)) for (const member of group.members) assert.ok(data.courses[member], `${code}: falta membro ${member} em requisitos.json`)
})

test('calouro: só disciplinas sem pré-requisito estão liberadas', () => {
  const s = state([])
  assert.equal(evaluate('CTC4002', s).status, 'available')
  assert.equal(evaluate('INF1037', s).status, 'blocked')
  assert.deepEqual(evaluate('INF1037', s).missing, [{ kind: 'course', code: 'CTC4002' }])
  assert.equal(evaluate('MAT4161', s).status, 'available', 'nivelamento considerado cumprido')
  assert.equal(evaluate('MAT4161', state([], { assumeLevels: false })).status, 'blocked')
})

test('co-requisito: INF1040 exige cursar INF1010 e INF1018 junto', () => {
  const s = state(['CTC4002', 'INF1037'])
  const result = evaluate('INF1040', s)
  assert.equal(result.status, 'corequisite')
  assert.deepEqual(result.together.sort(), ['INF1010', 'INF1018'])
  assert.deepEqual(withCorequisites(data, ['INF1040'], s, 0).sort(), ['INF1010', 'INF1018', 'INF1040'])
  assert.equal(evaluate('INF1040', state(['CTC4002', 'INF1037', 'INF1010', 'INF1018'])).status, 'available')
  // Sem INF1037 o pré-requisito não está cumprido, mesmo com os co-requisitos.
  assert.equal(evaluate('INF1040', state(['INF1010', 'INF1018'])).status, 'blocked')
})

test('combinações de "ou": INF1636 aceita INF1040, INF1301 ou INF1628', () => {
  assert.equal(evaluate('INF1636', state(['INF1301'])).status, 'available')
  assert.equal(evaluate('INF1636', state(['INF1040'])).status, 'available')
  assert.equal(evaluate('INF1636', state([])).status, 'blocked')
})

test('créditos mínimos contam itens marcados e créditos extras', () => {
  assert.equal(evaluate('INF1920', state([])).status, 'blocked')
  assert.equal(evaluate('INF1920', state([], { extraCredits: 118 })).status, 'available')
  const firstThree = cc.items.filter((item) => item.period >= 1 && item.period <= 3).map((item) => item.id)
  assert.equal(completedCredits(cc, state(firstThree)), 22 + 22 + 28)
})

test('o que cada disciplina libera', () => {
  const s = state(['CTC4002'])
  assert.deepEqual(unlockedBy(data, cc, 'INF1037', s).sort(), ['ENG4033', 'INF1010', 'INF1018', 'INF1040'])
  assert.equal(evaluate('INF1039', s).status, 'corequisite', 'INF1039 já pode ser cursada junto com INF1037 e INF1403')
  assert.ok(unlockedBy(data, cc, 'INF1037', s).includes('INF1040'), 'INF1040 libera com co-requisito')
  assert.ok(dependents(data, 'INF1010').some((entry) => entry.code === 'INF1040' && entry.as === 'co'))
  assert.ok(dependents(data, 'INF1037').some((entry) => entry.code === 'INF1018' && entry.as === 'pre'))
})

test('grupos de optativas usam os membros conhecidos', () => {
  const slot = cc.items.find((item) => item.code === 'INF0400')!
  assert.equal(evaluateItem(data, slot, state([]), 0).status, 'blocked')
  assert.equal(evaluateItem(data, slot, state(['INF1383']), 0).status, 'available', 'INF1340 pede INF1383')
  const elective = cc.items.find((item) => item.code === 'ELO0900')!
  assert.equal(evaluateItem(data, elective, state([]), 0).status, 'open-group')
  assert.equal(cc.items.filter((item) => item.code === 'ELO0900').length, 3, 'cada vaga do grupo é um item')
})

test('SAU: lê códigos e a coluna "Cumpriu pré-req"', () => {
  const text = 'Período\tDisciplina\tNome\tCréditos\tCumpriu pré-req\n5\tINF1022\tANALIS LEXICOS E SINTATICOS\t4\tSim\n6\tINF 1721\tANALISE DE ALGORITMOS\t4\tNão\n\tELO0900\tELETIVAS DE ORIENTAÇÃO\t16\t'
  assert.deepEqual(parseSauText(text), [{ code: 'INF1022', prerequisiteMet: true }, { code: 'INF1721', prerequisiteMet: false }, { code: 'ELO0900', prerequisiteMet: null }])
})

test('o que falta prefere disciplinas do currículo entre alternativas de mesmo tamanho', () => {
  const preferred = new Set(['INF1018', 'INF1316', 'INF1950'])
  assert.deepEqual(evaluate('INF1316', state([], { preferred })).missing, [{ kind: 'course', code: 'INF1018' }])
  assert.deepEqual(evaluate('INF1951', state([], { preferred })).missing, [{ kind: 'course', code: 'INF1950' }])
})

test('script de atualização lê as seções de requisitos da ementa', async () => {
  const { decodeBody, htmlToText, parseEmenta } = await import('../scripts/update-requisitos.mjs')
  // Estrutura das páginas reais (ementa.aspx?cd=INF1040), resumida.
  const link = (code: string) => `<a href='ementa.aspx?cd=${code}' title='${code} - NOME'>${code}</a>`
  const html = `<div id="cod_ttl_discp"><span id="hCodigo">INF1040</span> | <span id="hTitulo">PROJ PROG MODULAR</span></div><div id="hCreditos">4 créditos</div>
    <fieldset id="ementa"><legend>Ementa</legend><span>Módulos.</span></fieldset>
    <fieldset id="prerequisito"><legend>Pré-requisitos</legend><span class="links">${link('INF1007')}</span><p>ou </p><span class="links">${link('INF1037')}</span></fieldset>
    <fieldset id="corequisito"><legend>Co-requisitos</legend><span class="links">${link('INF1010')}<span> e </span>${link('INF1018')}</span></fieldset>
    <p id="pUltimaAtualizacao">Última atualização da ementa: 07/06/2023</p>`
  assert.deepEqual(parseEmenta(htmlToText(html)), { name: 'PROJ PROG MODULAR', pre: 'INF1007 | INF1037', co: 'INF1010 & INF1018', credits: 4 })
  // As páginas vêm em ISO-8859-1.
  assert.equal(decodeBody(Buffer.from('PORTUGUÊS (nivel 3)', 'latin1'), 'text/html; charset=iso-8859-1'), 'PORTUGUÊS (nivel 3)')
  // "PORTUGUÊS P/ESTRANG." conta como o mesmo nivelamento; o que é comum fica em evidência.
  const levels = 'INF1010 | ESTRUTURAS DE DADOS\n4 créditos\nPré-requisitos\nINF1006 e PORTUGUÊS P/ESTRANG. (nivel 3)\nou\nINF1006 e PORTUGUÊS (nivel 3)\nou\nINF1037 e PORTUGUÊS (nivel 3)\nCo-requisitos\nNenhum co-requisito encontrado para INF1010\nEmenta'
  assert.deepEqual(parseEmenta(levels), { name: 'ESTRUTURAS DE DADOS', pre: '(INF1006 | INF1037) & NIVEL:PORTUGUÊS:3', co: '', credits: 4 })
  assert.equal(parseEmenta('INF1950\n2 créditos\nPré-requisitos\n120 créditos e PORTUGUÊS (nivel 3)\nCo-requisitos\nNenhum').pre, '120cr & NIVEL:PORTUGUÊS:3')
  assert.deepEqual(parseEmenta('QUI4713 | QUÍMICA AMBIENTAL APLICADA\n2 créditos\nDisciplina sem ementa cadastrada.'), { name: 'QUÍMICA AMBIENTAL APLICADA', pre: '', co: '', credits: 2, noSyllabus: true })
})

test('script de atualização: grupos de optativas, nomes e expressões compactas', async () => {
  const { parseEmenta, sectionToExpression, titleCase } = await import('../scripts/update-requisitos.mjs')
  assert.deepEqual(parseEmenta('ENG0459 | OPTATIVAS DE ECONOMIA DE ENERGIA\nGrupo de Disciplinas\nENG4433 ECONOMIA DA ENERGIA ELÉTRICA\nELE2506 ECONOMIA DA ENERGIA ELETRICA'), { name: 'OPTATIVAS DE ECONOMIA DE ENERGIA', members: ['ELE2506', 'ENG4433'] })
  // Todas as combinações viram "(A | B) & (C | D)"; a expressão compacta tem as mesmas alternativas.
  const combos = ['MAT1158', 'MAT4161'].flatMap((calc) => ['MAT1260', 'MAT4200'].map((algebra) => `${calc} e ${algebra}`)).join(' ou ')
  assert.equal(sectionToExpression(combos), '(MAT1158 | MAT4161) & (MAT1260 | MAT4200)')
  assert.equal(sectionToExpression('ENG1404 e ENG1421 e FIS1051 ou ENG1404 e ENG1421 e FIS4003 ou ENG4421 e FIS1051 ou ENG4421 e FIS4003'), '((ENG1404 & ENG1421) | ENG4421) & (FIS1051 | FIS4003)')
  assert.equal(sectionToExpression('CRE1141 e 100 créditos ou CRE1241 e 100 créditos ou CRE1141 e CRE1241 e 100 créditos'), '(CRE1141 | CRE1241) & 100cr', 'alternativa redundante some')
  for (const text of ['INF1010 e INF1022 ou INF1010 e INF1626 ou INF1620 e INF1626', 'ENG1407 e ENG1421 ou ENG1407 e ENG4421 ou ENG1421 e ENG1718 ou ENG4710 e ENG4718']) {
    const options = (expression: string) => parseRequirement(expression).map((option) => option.map((item) => ('code' in item ? item.code : '')).sort().join('&')).sort()
    assert.deepEqual(options(sectionToExpression(text)), options(text.replaceAll(' ou ', ' | ').replaceAll(' e ', ' & ')))
  }
  assert.equal(titleCase('PROJ GRAD ENG CONTR E AUTOM II'), 'Proj Grad Eng Contr e Autom II')
  assert.equal(titleCase('TÓP AVANÇADO DE MATEMÁTICA A'), 'Tóp Avançado de Matemática A')
})

test('dados: cursos do CTC importados com currículos e grupos de optativas', () => {
  const ids = data.programs.flatMap((program) => program.curricula.map((curriculum) => curriculum.id))
  for (const id of ['ee-2023-see', 'eca-2023', 'eamb-2023', 'eciv-2023', 'emn-2023', 'emec-2023', 'ep-2023-far', 'ep-2023-spr', 'ep-2023-poa', 'eq-2023', 'fis-2023', 'mat-2023', 'mac-2025', 'qui-2023', 'ia-2025']) assert.ok(ids.includes(id), id)
  assert.ok(data.programs.every((program) => program.center === 'CTC'))
  assert.deepEqual(data.groups.ENG0470.members, ['ENG1417', 'ENG1418', 'ENG1719', 'ENG4417', 'ENG4719'])
  const automacao = data.programs.find((program) => program.id === 'eng-automacao')!.curricula[0]
  const s = state(['ENG4420', 'MAT4174'])
  assert.equal(evaluateCourse(data, 'ENG4421', s, completedCredits(automacao, s)).status, 'available')
  assert.equal(evaluateCourse(data, 'ENG4421', state(['ENG4420']), 0).status, 'blocked')
})
