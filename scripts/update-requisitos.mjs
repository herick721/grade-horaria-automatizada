// Atualiza data/progress/requisitos.json a partir das ementas da PUC-Rio
// (https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd=CODIGO).
//
// Uso (no seu computador, com acesso a puc-rio.br):
//   node scripts/update-requisitos.mjs            → mostra o que mudaria
//   node scripts/update-requisitos.mjs --write    → grava as mudanças
//   node scripts/update-requisitos.mjs INF1040    → só as disciplinas indicadas
//
// Disciplinas novas (de currículos ou grupos adicionados em curriculos.json) entram com nome
// provisório igual ao código: ajuste o nome e confira os créditos depois.
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const EMENTA = 'https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd='
const CODE = /\b[A-Z]{3}\d{4}\b/g

export function htmlToText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|td|th|h\d|span)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (entity, name) => ({ aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', atilde: 'ã', otilde: 'õ', ccedil: 'ç', ecirc: 'ê', acirc: 'â', ocirc: 'ô', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Ecirc: 'Ê' })[name] ?? entity)
    .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

/** Converte o texto de uma seção ("INF1007 ou INF1037", "120 créditos e PORTUGUÊS (nivel 3)") na sintaxe de requisitos.json. */
export function sectionToExpression(section) {
  if (!section || /nenhum/i.test(section)) return ''
  const options = section.split(/(?:^|\s)ou(?=\s|$)/m).map((alternative) => {
    const atoms = []
    for (const match of alternative.matchAll(/(\d+)\s*cr[ée]ditos?/gi)) atoms.push(`${match[1]}cr`)
    for (const match of alternative.matchAll(/([A-ZÀ-Ý][A-ZÀ-Ý ]*?)\s*\(\s*n[ií]vel\s*(\d+)\s*\)/g)) atoms.push(`NIVEL:${match[1].trim()}:${match[2]}`)
    for (const code of alternative.match(CODE) ?? []) atoms.push(code)
    return [...new Set(atoms)]
  }).filter((atoms) => atoms.length)
  if (!options.length) return ''
  const unique = [...new Map(options.map((atoms) => [atoms.join(' & '), atoms])).values()]
  return unique.map((atoms) => (atoms.length > 1 && unique.length > 1 ? `(${atoms.join(' & ')})` : atoms.join(' & '))).join(' | ')
}

/** Lê nome, créditos, pré e co-requisitos do texto da página de ementa. */
export function parseEmenta(text) {
  const lines = text.split('\n')
  const preIndex = lines.findIndex((line) => /^pr[ée]-?requisitos?:?$/i.test(line))
  const coIndex = lines.findIndex((line) => /^co-?requisitos?:?$/i.test(line))
  if (preIndex < 0 || coIndex < preIndex) return null
  let end = coIndex + 1
  while (end < lines.length && end - coIndex < 25 && !/^(ementa|objetivos?|bibliografia|programa|fechar|carga hor[áa]ria)\b/i.test(lines[end])) end++
  const pre = sectionToExpression(lines.slice(preIndex + 1, coIndex).join('\n'))
  const co = sectionToExpression(lines.slice(coIndex + 1, end).join('\n'))
  const credits = /(\d+)\s*cr[ée]ditos/i.exec(lines.slice(0, preIndex).join(' '))
  return { pre, co, credits: credits ? Number(credits[1]) : null }
}

async function fetchText(code) {
  const response = await fetch(`${EMENTA}${code}`, { headers: { 'user-agent': 'GradeLIA (atualizacao de requisitos)' } })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return htmlToText(await response.text())
}

async function main() {
  const write = process.argv.includes('--write')
  const only = process.argv.slice(2).filter((arg) => /^[A-Z]{3}\d{4}$/.test(arg))
  const reqPath = new URL('data/progress/requisitos.json', root)
  const requisitos = JSON.parse(await readFile(reqPath, 'utf8'))
  const curriculos = JSON.parse(await readFile(new URL('data/progress/curriculos.json', root), 'utf8'))
  const codes = new Set(Object.keys(requisitos.disciplinas))
  for (const program of curriculos.cursos) for (const curriculum of program.curriculos) for (const period of curriculum.periodos) for (const [code] of period.itens) if (!curriculos.grupos[code]) codes.add(code)
  for (const group of Object.values(curriculos.grupos)) for (const member of group.membros) codes.add(member)
  const queue = (only.length ? only : [...codes]).sort()
  let changed = 0
  const failures = []
  for (let i = 0; i < queue.length; i += 4) {
    await Promise.all(queue.slice(i, i + 4).map(async (code) => {
      try {
        const parsed = parseEmenta(await fetchText(code))
        if (!parsed) { failures.push(`${code}: seções de requisitos não encontradas`); return }
        const current = requisitos.disciplinas[code] ?? { nome: code, creditos: parsed.credits ?? 0, pre: '', co: '' }
        const next = { ...current, creditos: parsed.credits ?? current.creditos, pre: parsed.pre, co: parsed.co }
        if (JSON.stringify(next) !== JSON.stringify(requisitos.disciplinas[code])) {
          changed++
          console.log(`${code}\n  pré: ${current.pre || '—'}  →  ${next.pre || '—'}\n  co:  ${current.co || '—'}  →  ${next.co || '—'}${next.creditos !== current.creditos ? `\n  créditos: ${current.creditos} → ${next.creditos}` : ''}`)
          requisitos.disciplinas[code] = next
        }
      } catch (error) { failures.push(`${code}: ${error.message}`) }
    }))
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  console.log(`\n${queue.length} ementas lidas, ${changed} mudanças, ${failures.length} falhas.`)
  for (const failure of failures) console.log(`  ! ${failure}`)
  if (write && changed) {
    requisitos.disciplinas = Object.fromEntries(Object.entries(requisitos.disciplinas).sort(([a], [b]) => a.localeCompare(b)))
    await writeFile(reqPath, JSON.stringify(requisitos, null, 2) + '\n')
    console.log('requisitos.json atualizado. Rode npm test para validar.')
  } else if (changed) console.log('Nada gravado. Use --write para gravar.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
