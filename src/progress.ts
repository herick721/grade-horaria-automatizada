// Lógica da aba "Meu Progresso": currículo, pré-requisitos (combinações de "e"/"ou"),
// co-requisitos e o que cada disciplina libera. Funções puras, testadas em tests/progress.test.ts.

export type Requirement =
  | { kind: 'course'; code: string }
  | { kind: 'credits'; min: number }
  | { kind: 'level'; area: string; level: number }
/** Forma normal disjuntiva: basta cumprir todos os itens de UMA das alternativas. Lista vazia = sem requisito. */
export type Dnf = Requirement[][]

export interface RawProgressData {
  requisitos: { disciplinas: Record<string, { nome: string; creditos: number; pre: string; co: string }> }
  curriculos: {
    atualizado: string
    grupos: Record<string, { nome: string; membros: string[] }>
    cursos: { id: string; nome: string; centro: string; fonte: string; curriculos: { id: string; nome: string; creditosTotais: number; nota?: string; periodos: { periodo: number; itens: [string, number][] }[] }[] }[]
  }
}
export interface CourseInfo { code: string; name: string; credits: number; pre: Dnf; co: Dnf; preText: string; coText: string }
export interface CurriculumItem { id: string; code: string; credits: number; period: number; group: boolean }
export interface Curriculum { id: string; name: string; totalCredits: number; note?: string; items: CurriculumItem[] }
export interface Program { id: string; name: string; center: string; source: string; curricula: Curriculum[] }
export interface ProgressData { updated: string; courses: Record<string, CourseInfo>; groups: Record<string, { name: string; members: string[] }>; programs: Program[] }
export interface ProgressState {
  completed: ReadonlySet<string>
  extraCredits: number
  assumeLevels: boolean
  /** Disciplinas do currículo: ao explicar o que falta, preferimos alternativas com elas (ex.: INF1018 em vez de INF1008). */
  preferred?: ReadonlySet<string>
}

export type Status = 'done' | 'available' | 'corequisite' | 'blocked' | 'open-group'
export interface Evaluation {
  status: Status
  /** Itens que faltam na alternativa mais próxima de ser cumprida (para disciplinas bloqueadas). */
  missing: Requirement[]
  /** Disciplinas a cursar junto (co-requisito ainda não cumprido). */
  together: string[]
}

const CODE = /^[A-Z]{3}\d{4}$/

/** Converte "A | (B & C) | 120cr | NIVEL:PORTUGUÊS:3" em DNF. */
export function parseRequirement(expression: string): Dnf {
  const tokens = expression.match(/\(|\)|\||&|[^\s()|&]+/g) ?? []
  let position = 0
  const peek = () => tokens[position]
  function atom(): Dnf {
    const token = tokens[position++]
    if (token === undefined) throw new Error(`Requisito incompleto: "${expression}"`)
    if (token === '(') {
      const inner = or()
      if (tokens[position++] !== ')') throw new Error(`Parêntese não fechado: "${expression}"`)
      return inner
    }
    if (CODE.test(token)) return [[{ kind: 'course', code: token }]]
    const credits = /^(\d+)cr$/.exec(token)
    if (credits) return [[{ kind: 'credits', min: Number(credits[1]) }]]
    const level = /^NIVEL:(.+):(\d+)$/.exec(token)
    if (level) return [[{ kind: 'level', area: level[1], level: Number(level[2]) }]]
    throw new Error(`Item de requisito desconhecido "${token}" em "${expression}"`)
  }
  function and(): Dnf {
    let result = atom()
    while (peek() === '&') {
      position++
      const right = atom()
      result = result.flatMap((left) => right.map((option) => [...left, ...option]))
    }
    return result
  }
  function or(): Dnf {
    const result = and()
    while (peek() === '|') { position++; result.push(...and()) }
    return result
  }
  if (!tokens.length) return []
  const result = or()
  if (position !== tokens.length) throw new Error(`Requisito mal formado: "${expression}"`)
  return result
}

export function buildProgressData(raw: RawProgressData): ProgressData {
  const courses: Record<string, CourseInfo> = {}
  for (const [code, item] of Object.entries(raw.requisitos.disciplinas)) {
    courses[code] = { code, name: item.nome, credits: item.creditos, pre: parseRequirement(item.pre), co: parseRequirement(item.co), preText: item.pre, coText: item.co }
  }
  const groups = Object.fromEntries(Object.entries(raw.curriculos.grupos).map(([code, group]) => [code, { name: group.nome, members: group.membros }]))
  const programs = raw.curriculos.cursos.map((program) => ({
    id: program.id, name: program.nome, center: program.centro, source: program.fonte,
    curricula: program.curriculos.map((curriculum) => ({
      id: curriculum.id, name: curriculum.nome, totalCredits: curriculum.creditosTotais, note: curriculum.nota,
      items: curriculum.periodos.flatMap((period) => period.itens.map(([code, credits], index) => {
        const group = code in groups
        // Um grupo (ex.: Eletivas de Orientação) pode aparecer em vários períodos: cada vaga é um item próprio.
        return { id: group ? `${code}@${period.periodo}.${index}` : code, code, credits, period: period.periodo, group }
      })),
    })),
  }))
  return { updated: raw.curriculos.atualizado, courses, groups, programs }
}

/** Créditos cumpridos: itens (e vagas de grupo) do currículo marcados + créditos extras informados. */
export function completedCredits(curriculum: Curriculum, state: ProgressState): number {
  return curriculum.items.reduce((total, item) => total + (state.completed.has(item.id) ? item.credits : 0), state.extraCredits)
}

function meets(requirement: Requirement, state: ProgressState, credits: number): boolean {
  if (requirement.kind === 'course') return state.completed.has(requirement.code)
  if (requirement.kind === 'credits') return credits >= requirement.min
  return state.assumeLevels
}
export function satisfied(dnf: Dnf, state: ProgressState, credits: number): boolean {
  return !dnf.length || dnf.some((option) => option.every((requirement) => meets(requirement, state, credits)))
}
function closestMissing(dnf: Dnf, state: ProgressState, credits: number): Requirement[] {
  const outside = (missing: Requirement[]) => missing.filter((requirement) => requirement.kind === 'course' && !state.preferred?.has(requirement.code)).length
  let best: Requirement[] | null = null
  for (const option of dnf) {
    const missing = option.filter((requirement) => !meets(requirement, state, credits))
    if (!best || missing.length < best.length || (missing.length === best.length && outside(missing) < outside(best))) best = missing
  }
  return best ?? []
}

/** Situação de uma disciplina (código) para o estado informado. */
export function evaluateCourse(data: ProgressData, code: string, state: ProgressState, credits: number): Evaluation {
  if (state.completed.has(code)) return { status: 'done', missing: [], together: [] }
  const course = data.courses[code]
  if (!course) return { status: 'blocked', missing: [], together: [] }
  if (!satisfied(course.pre, state, credits)) return { status: 'blocked', missing: closestMissing(course.pre, state, credits), together: [] }
  if (satisfied(course.co, state, credits)) return { status: 'available', missing: [], together: [] }
  // Co-requisito: cada disciplina que falta precisa poder ser cursada no mesmo período.
  let best: string[] | null = null
  for (const option of course.co) {
    const pending = option.filter((requirement) => !meets(requirement, state, credits))
    if (!pending.every((requirement) => requirement.kind === 'course' && data.courses[requirement.code] && satisfied(data.courses[requirement.code].pre, state, credits))) continue
    const codes = pending.map((requirement) => (requirement as { code: string }).code)
    if (!best || codes.length < best.length) best = codes
  }
  if (best) return { status: 'corequisite', missing: [], together: best }
  return { status: 'blocked', missing: closestMissing(course.co, state, credits), together: [] }
}

/** Situação de um item do currículo; grupos dependem dos membros conhecidos. */
export function evaluateItem(data: ProgressData, item: CurriculumItem, state: ProgressState, credits: number): Evaluation & { members?: { code: string; evaluation: Evaluation }[] } {
  if (!item.group) return evaluateCourse(data, item.code, state, credits)
  if (state.completed.has(item.id)) return { status: 'done', missing: [], together: [] }
  const members = (data.groups[item.code]?.members ?? []).map((code) => ({ code, evaluation: evaluateCourse(data, code, state, credits) }))
  if (!members.length) return { status: 'open-group', missing: [], together: [] }
  const status: Status = members.some((member) => member.evaluation.status === 'available') ? 'available'
    : members.some((member) => member.evaluation.status === 'corequisite') ? 'corequisite' : 'blocked'
  return { status, missing: [], together: [], members }
}

/** Códigos de disciplinas cujo pré ou co-requisito menciona `code`. */
export function dependents(data: ProgressData, code: string): { code: string; as: 'pre' | 'co' }[] {
  const result: { code: string; as: 'pre' | 'co' }[] = []
  for (const course of Object.values(data.courses)) {
    if (course.pre.some((option) => option.some((requirement) => requirement.kind === 'course' && requirement.code === code))) result.push({ code: course.code, as: 'pre' })
    else if (course.co.some((option) => option.some((requirement) => requirement.kind === 'course' && requirement.code === code))) result.push({ code: course.code, as: 'co' })
  }
  return result.sort((a, b) => a.code.localeCompare(b.code))
}

/** Disciplinas do currículo (incluindo membros de grupos) que deixam de estar bloqueadas ao concluir `code`. */
export function unlockedBy(data: ProgressData, curriculum: Curriculum, code: string, state: ProgressState): string[] {
  const credits = completedCredits(curriculum, state)
  const after: ProgressState = { ...state, completed: new Set([...state.completed, code]) }
  const creditsAfter = completedCredits(curriculum, after) + (curriculum.items.some((item) => item.id === code) ? 0 : data.courses[code]?.credits ?? 0)
  return curriculumCodes(data, curriculum).filter((candidate) => candidate !== code
    && evaluateCourse(data, candidate, state, credits).status === 'blocked'
    && ['available', 'corequisite'].includes(evaluateCourse(data, candidate, after, creditsAfter).status))
}

/** Todas as disciplinas concretas do currículo: obrigatórias e membros conhecidos dos grupos. */
export function curriculumCodes(data: ProgressData, curriculum: Curriculum): string[] {
  const codes = new Set<string>()
  for (const item of curriculum.items) {
    if (!item.group) codes.add(item.code)
    else for (const member of data.groups[item.code]?.members ?? []) codes.add(member)
  }
  return [...codes]
}

/** Inclui os co-requisitos pendentes de cada disciplina escolhida, para enviá-las juntas ao gerador. */
export function withCorequisites(data: ProgressData, codes: string[], state: ProgressState, credits: number): string[] {
  const result = new Set(codes)
  for (const code of codes) for (const partner of evaluateCourse(data, code, state, credits).together) result.add(partner)
  return [...result]
}

export function describeRequirement(requirement: Requirement): string {
  if (requirement.kind === 'course') return requirement.code
  if (requirement.kind === 'credits') return `${requirement.min} créditos`
  return `${requirement.area.charAt(0)}${requirement.area.slice(1).toLocaleLowerCase('pt-BR')} (nível ${requirement.level})`
}

/** Texto legível de um requisito em DNF: "INF1007 ou INF1037", "(A e B) ou C". */
export function describeDnf(dnf: Dnf): string {
  if (!dnf.length) return 'Nenhum'
  return dnf.map((option) => {
    const text = option.map(describeRequirement).join(' e ')
    return dnf.length > 1 && option.length > 1 ? `(${text})` : text
  }).join(' ou ')
}

/**
 * Lê o texto colado da página "Falta Cursar" do SAU. Cada linha com código de disciplina
 * vira uma entrada; "Sim"/"Não" na linha indicam a coluna "Cumpriu pré-req".
 */
export function parseSauText(text: string): { code: string; prerequisiteMet: boolean | null }[] {
  const result = new Map<string, boolean | null>()
  for (const line of text.split(/\r?\n/)) {
    const codes = line.match(/\b[A-Z]{3}\s?\d{4}\b/g)
    if (!codes) continue
    const answer = /\bn[aã]o\b/i.test(line) ? false : /\bsim\b/i.test(line) ? true : null
    for (const raw of codes) {
      const code = raw.replace(/\s/g, '')
      if (!result.has(code) || result.get(code) === null) result.set(code, answer)
    }
  }
  return [...result].map(([code, prerequisiteMet]) => ({ code, prerequisiteMet }))
}
