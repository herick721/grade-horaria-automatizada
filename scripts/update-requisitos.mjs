// Atualiza data/progress/requisitos.json (e os membros dos grupos de optativas em curriculos.json)
// a partir das ementas da PUC-Rio (https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd=CODIGO).
//
// Uso (no seu computador, com acesso a puc-rio.br):
//   node scripts/update-requisitos.mjs            → mostra o que mudaria
//   node scripts/update-requisitos.mjs --write    → grava as mudanças
//   node scripts/update-requisitos.mjs INF1040    → só as disciplinas (ou grupos) indicadas
// Atrás de um proxy HTTP(S), rode com NODE_USE_ENV_PROXY=1.
//
// Disciplinas novas (de currículos ou grupos adicionados em curriculos.json) entram com o nome da ementa,
// que às vezes vem abreviado (ex.: "Proj Prog Modular"): ajuste o nome se quiser.
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const EMENTA = 'https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd='
const CODE = /\b[A-Z]{3}\d{4}\b/g
const IS_CODE = /^[A-Z]{3}\d{4}$/

export function htmlToText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|td|th|h\d|span|legend)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (entity, name) => ({ aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', atilde: 'ã', otilde: 'õ', ccedil: 'ç', ecirc: 'ê', acirc: 'â', ocirc: 'ô', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Ecirc: 'Ê' })[name] ?? entity)
    .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

/** As páginas de ementa vêm em ISO-8859-1: decodifica pelo charset do cabeçalho. */
export function decodeBody(buffer, contentType = '') {
  const charset = /charset=([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8'
  return new TextDecoder(charset).decode(buffer)
}

const atomOrder = (atom) => (IS_CODE.test(atom) ? 0 : atom.endsWith('cr') ? 1 : 2)
const byAtom = (a, b) => atomOrder(a) - atomOrder(b) || a.localeCompare(b)

/** Alternativas que são todas as combinações de grupos de opções: [[A, C], [A, D], [B, C], [B, D]] → [[A, B], [C, D]]. */
function productFactors(options) {
  const atoms = [...new Set(options.flat())]
  const together = (a, b) => options.some((option) => option.includes(a) && option.includes(b))
  const factors = []
  for (const atom of atoms) {
    const factor = factors.find((candidate) => candidate.every((other) => !together(atom, other)))
    if (factor) factor.push(atom)
    else factors.push([atom])
  }
  const isProduct = factors.length > 1 && factors.reduce((total, factor) => total * factor.length, 1) === options.length
    && options.every((option) => option.length === factors.length && factors.every((factor) => option.filter((atom) => factor.includes(atom)).length === 1))
  return isProduct ? factors.map((factor) => factor.sort(byAtom)) : null
}

/** Monta a expressão como árvore ("e"/"ou"), pondo em evidência o que se repete entre as alternativas. */
function factorTree(options) {
  if (options.length === 1) return { and: options[0].sort(byAtom) }
  const common = options[0].filter((atom) => options.every((option) => option.includes(atom)))
  if (common.length) {
    const inner = factorTree(options.map((option) => option.filter((atom) => !common.includes(atom))))
    const codes = common.filter((atom) => IS_CODE.test(atom)).sort(byAtom)
    const others = common.filter((atom) => !IS_CODE.test(atom)).sort(byAtom)
    return { and: [...codes, ...(inner.and ?? [inner]), ...others] }
  }
  if (options.every((option) => option.length === 1)) return { or: options.map((option) => option[0]).sort(byAtom) }
  const factors = productFactors(options)
  if (factors) return { and: factors.map((factor) => (factor.length > 1 ? { or: factor } : factor[0])) }
  // Separa pelo item que aparece em mais alternativas: (X & …) | (resto).
  const count = new Map()
  for (const atom of options.flat()) count.set(atom, (count.get(atom) ?? 0) + 1)
  const [pivot] = [...count.entries()].sort(([a, x], [b, y]) => y - x || byAtom(a, b))[0]
  const withPivot = options.filter((option) => option.includes(pivot))
  const without = options.filter((option) => !option.includes(pivot))
  if (withPivot.length === 1) return { or: options.map((option) => ({ and: option.sort(byAtom) })) }
  const parts = [factorTree(withPivot), factorTree(without)]
  return { or: parts.flatMap((part) => part.or ?? [part]) }
}

function printTree(node, parent) {
  if (typeof node === 'string') return node
  if (node.and) {
    if (node.and.length === 1) return printTree(node.and[0], parent)
    const text = node.and.map((child) => printTree(child, 'and')).join(' & ')
    return parent === 'or' ? `(${text})` : text
  }
  if (node.or.length === 1) return printTree(node.or[0], parent)
  const text = node.or.map((child) => printTree(child, 'or')).join(' | ')
  return parent === 'and' ? `(${text})` : text
}

/** "(A & T) | (B & T)" → "(A | B) & T": junta alternativas que terminam com as mesmas opções. */
function mergeSharedTails(node) {
  if (typeof node === 'string') return node
  if (node.and) return { and: node.and.map(mergeSharedTails) }
  const entries = []
  const byTail = new Map()
  for (const child of node.or.map(mergeSharedTails)) {
    const parts = child.and ?? [child]
    const head = parts.filter((part) => typeof part === 'string')
    const tail = parts.filter((part) => typeof part !== 'string')
    if (!head.length || !tail.length) { entries.push(child); continue }
    const key = tail.map((part) => printTree(part, 'and')).join(' & ')
    if (!byTail.has(key)) { const entry = { tail, heads: [] }; byTail.set(key, entry); entries.push(entry) }
    byTail.get(key).heads.push(head)
  }
  const merged = entries.map((entry) => (!entry.heads ? entry
    : entry.heads.length === 1 ? { and: [...entry.heads[0], ...entry.tail] }
    : { and: [{ or: entry.heads.map((head) => (head.length === 1 ? head[0] : { and: head })) }, ...entry.tail] }))
  return merged.length === 1 ? merged[0] : { or: merged.flatMap((part) => part.or ?? [part]) }
}

/** Alternativas (conjuntos de itens) que a árvore representa, para conferir a simplificação. */
function expandTree(node) {
  if (typeof node === 'string') return [[node]]
  if (node.or) return node.or.flatMap(expandTree)
  return node.and.reduce((acc, child) => acc.flatMap((left) => expandTree(child).map((right) => [...left, ...right])), [[]])
}

function minimal(alternatives) {
  const options = [...new Map(alternatives.filter((atoms) => atoms.length).map((atoms) => {
    const unique = [...new Set(atoms)].sort(byAtom)
    return [unique.join('&'), unique]
  })).values()]
  return options.filter((option) => !options.some((other) => other !== option && other.length < option.length && other.every((atom) => option.includes(atom))))
}

/**
 * Escreve alternativas (cada uma um conjunto de itens que precisam ser cumpridos juntos) de forma compacta:
 * remove alternativas redundantes e põe em evidência o que se repete, por exemplo
 * "(A | B) & (C | D)" em vez de "(A & C) | (A & D) | (B & C) | (B & D)".
 */
export function writeAlternatives(alternatives) {
  const options = minimal(alternatives)
  if (!options.length) return ''
  const tree = mergeSharedTails(factorTree(options.map((option) => [...option])))
  const key = (list) => minimal(list).map((option) => option.join('&')).sort().join('|')
  // Garantia: a forma compacta precisa ter exatamente as mesmas alternativas; senão, lista todas.
  if (key(expandTree(tree)) !== key(options)) return printTree({ or: options.map((option) => ({ and: option })) })
  return printTree(tree)
}

/** "PORTUGUÊS P/ESTRANG." conta como o mesmo nivelamento de "PORTUGUÊS" (a aba só pergunta se os nivelamentos estão cumpridos). */
const levelArea = (name) => name.replace(/\s+P\/ESTRANG\.?$/i, '').trim().replace(/\s+/g, '_')

/** Converte o texto de uma seção ("INF1007 ou INF1037", "120 créditos e PORTUGUÊS (nivel 3)") na sintaxe de requisitos.json. */
export function sectionToExpression(section) {
  if (!section || /nenhum/i.test(section)) return ''
  const options = section.split(/(?:^|\s)ou(?=\s|$)/m).map((alternative) => {
    const atoms = []
    for (const match of alternative.matchAll(/(\d+)\s*cr[ée]ditos?/gi)) atoms.push(`${match[1]}cr`)
    for (const match of alternative.matchAll(/([A-ZÀ-Ý][A-ZÀ-Ý /.]*?)\s*\(\s*n[ií]vel\s*(\d+)\s*\)/g)) atoms.push(`NIVEL:${levelArea(match[1])}:${match[2]}`)
    for (const code of alternative.match(CODE) ?? []) atoms.push(code)
    return atoms
  })
  return writeAlternatives(options)
}

const SMALL_WORDS = new Set(['a', 'à', 'ao', 'aos', 'as', 'às', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'p', 'para', 'por', 'sem'])
const KEEP_UPPER = /^(?:[IVX]+|IA|TI|CTC|CAD|BIM|SIG|GIS|ESG|ERP|API|IOT|CLP|PLC|FAR|SPR|POA|PUC|LIBRAS|[A-Z]?\d+[A-Z]*)$/
/** "CONTROLE DE SISTEMAS II" → "Controle de Sistemas II" (nomes das ementas vêm em maiúsculas). */
export function titleCase(name) {
  const parts = name.split(/(\s+|[/:(),.-])/)
  const last = parts.findLastIndex((part) => /\p{L}|\d/u.test(part))
  let first = true
  return parts.map((word, index) => {
    if (!/\p{L}|\d/u.test(word)) { if (word === ':') first = true; return word }
    const lower = word.toLocaleLowerCase('pt-BR')
    const small = !first && index !== last && SMALL_WORDS.has(lower)
    first = false
    return KEEP_UPPER.test(word) ? word : small ? lower : lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1)
  }).join('')
}

/**
 * Lê a página de ementa (como texto): nome, créditos, pré e co-requisitos — ou, se for um grupo de optativas,
 * a lista de disciplinas do grupo. Retorna null se não reconhecer a página.
 */
export function parseEmenta(text) {
  const lines = text.split('\n')
  const header = lines.map((line) => /^(?:[A-Z]{3}\d{4}\s*)?\|\s*(.+)$/.exec(line)).find(Boolean)
  const name = header ? header[1].trim() : ''
  const groupIndex = lines.findIndex((line) => /^grupo de disciplinas$/i.test(line))
  if (groupIndex >= 0) return { name, members: [...new Set(lines.slice(groupIndex + 1).join('\n').match(CODE) ?? [])].sort() }
  const preIndex = lines.findIndex((line) => /^pr[ée]-?requisitos?:?$/i.test(line))
  const coIndex = lines.findIndex((line) => /^co-?requisitos?:?$/i.test(line))
  const credits = /(\d+)\s*cr[ée]ditos/i.exec(lines.slice(0, preIndex < 0 ? 8 : preIndex).join(' '))
  if (preIndex < 0 || coIndex < preIndex) {
    // Algumas disciplinas não têm ementa cadastrada: só nome e créditos, sem requisitos publicados.
    if (credits && lines.some((line) => /sem ementa cadastrada/i.test(line))) return { name, pre: '', co: '', credits: Number(credits[1]), noSyllabus: true }
    return null
  }
  let end = coIndex + 1
  while (end < lines.length && !/^(ementa|objetivos?|bibliografia|programa|fechar|carga hor[áa]ria|última atualização)\b/i.test(lines[end])) end++
  const pre = sectionToExpression(lines.slice(preIndex + 1, coIndex).join('\n'))
  const co = sectionToExpression(lines.slice(coIndex + 1, end).join('\n'))
  return { name, pre, co, credits: credits ? Number(credits[1]) : null }
}

async function fetchText(code) {
  const response = await fetch(`${EMENTA}${code}`, { headers: { 'user-agent': 'GradeLIA (atualizacao de requisitos)' } })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return htmlToText(decodeBody(await response.arrayBuffer(), response.headers.get('content-type') ?? ''))
}

async function inBatches(items, worker) {
  for (let i = 0; i < items.length; i += 4) {
    await Promise.all(items.slice(i, i + 4).map(worker))
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
}

async function main() {
  const write = process.argv.includes('--write')
  const only = process.argv.slice(2).filter((arg) => IS_CODE.test(arg))
  const reqPath = new URL('data/progress/requisitos.json', root)
  const curPath = new URL('data/progress/curriculos.json', root)
  const requisitos = JSON.parse(await readFile(reqPath, 'utf8'))
  const curriculos = JSON.parse(await readFile(curPath, 'utf8'))
  const failures = []
  let changedGroups = 0
  let changed = 0

  // 1. Grupos de optativas: a página do grupo lista as disciplinas que contam para ele.
  const groupCodes = Object.keys(curriculos.grupos).filter((code) => IS_CODE.test(code) && (!only.length || only.includes(code)))
  await inBatches(groupCodes.sort(), async (code) => {
    try {
      const parsed = parseEmenta(await fetchText(code))
      if (!parsed?.members?.length) return // grupo sem lista publicada (ex.: eletivas livres): continua aberto
      const group = curriculos.grupos[code]
      if (JSON.stringify(parsed.members) !== JSON.stringify([...group.membros].sort())) {
        changedGroups++
        console.log(`${code} (grupo)\n  membros: ${group.membros.length} → ${parsed.members.length}`)
        group.membros = parsed.members
      }
    } catch (error) { failures.push(`${code}: ${error.message}`) }
  })

  // 2. Disciplinas: as já conhecidas, as dos currículos e as dos grupos.
  const codes = new Set(Object.keys(requisitos.disciplinas))
  for (const program of curriculos.cursos) for (const curriculum of program.curriculos) for (const period of curriculum.periodos) for (const [code] of period.itens) if (!curriculos.grupos[code]) codes.add(code)
  for (const group of Object.values(curriculos.grupos)) for (const member of group.membros) codes.add(member)
  const queue = (only.length ? only.filter((code) => !curriculos.grupos[code]) : [...codes]).sort()
  await inBatches(queue, async (code) => {
    try {
      const parsed = parseEmenta(await fetchText(code))
      if (!parsed || parsed.members) { failures.push(`${code}: seções de requisitos não encontradas`); return }
      const current = requisitos.disciplinas[code] ?? { nome: titleCase(parsed.name) || code, creditos: parsed.credits ?? 0, pre: '', co: '' }
      const next = { ...current, creditos: parsed.credits ?? current.creditos, pre: parsed.pre, co: parsed.co }
      if (JSON.stringify(next) !== JSON.stringify(requisitos.disciplinas[code])) {
        changed++
        console.log(`${code}${requisitos.disciplinas[code] ? '' : ` (nova: ${next.nome})`}\n  pré: ${current.pre || '—'}  →  ${next.pre || '—'}\n  co:  ${current.co || '—'}  →  ${next.co || '—'}${next.creditos !== current.creditos ? `\n  créditos: ${current.creditos} → ${next.creditos}` : ''}${parsed.noSyllabus ? '\n  (sem ementa cadastrada: requisitos não publicados)' : ''}`)
        requisitos.disciplinas[code] = next
      }
    } catch (error) { failures.push(`${code}: ${error.message}`) }
  })

  console.log(`\n${groupCodes.length} grupos e ${queue.length} ementas lidas: ${changedGroups} grupos e ${changed} disciplinas mudaram, ${failures.length} falhas.`)
  for (const failure of failures) console.log(`  ! ${failure}`)
  if (write && (changed || changedGroups)) {
    requisitos.disciplinas = Object.fromEntries(Object.entries(requisitos.disciplinas).sort(([a], [b]) => a.localeCompare(b)))
    await writeFile(reqPath, JSON.stringify(requisitos, null, 2) + '\n')
    if (changedGroups) await writeFile(curPath, JSON.stringify(curriculos, null, 2) + '\n')
    console.log('Arquivos atualizados. Rode npm test para validar.')
  } else if (changed || changedGroups) console.log('Nada gravado. Use --write para gravar.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
