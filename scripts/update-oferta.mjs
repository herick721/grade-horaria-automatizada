// Baixa a oferta de graduação do microhorário da PUC-Rio e grava em data/oferta/<periodo>.json.
// Usa a consulta pública (a mesma de www.puc-rio.br/microhorario) e o botão "Baixar" em CSV:
// três requisições por execução, sem login.
//
// Uso:
//   node scripts/update-oferta.mjs            → baixa, confere e mostra o que mudaria
//   node scripts/update-oferta.mjs --write    → grava
// Atrás de um proxy HTTP(S), rode com NODE_USE_ENV_PROXY=1.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
// Endereço público da consulta: "sessao" só diz qual sistema abrir, não identifica ninguém.
const CONSULTA = `https://microhorario.rdc.puc-rio.br/WebMicroHorarioConsulta/MicroHorarioConsulta.aspx?sessao=${btoa('Sistema=PUCONLINE_ALUNO&Aplicacao=MICRO_HORARIO&Funcao=CONSULTA')}`
const FILTROS = {
  ddlNivel: '1', txtCodigoDptDcp: '', txtNomeDcp: '', txtQtdCreditos: '', txtNomeProfessor: '', ddlBloqueio: '-1',
  ddlDia: 'Qualquer dia', txtHoraInicio: '', txtHoraFim: '', ddlTurno: '-1', ddlDeptoSolicitante: '-1',
}
const COLUNAS = ['Disciplina', 'Nome da disciplina', 'Créd', 'Turma', 'Destino', 'Vag', 'Horário/Sala', 'Depto']
const DIAS = { SEG: 0, TER: 1, QUA: 2, QUI: 3, SEX: 4, SAB: 5 }
// Abaixo disso o arquivo veio incompleto: 2025.2, 2026.1 e 2027.1 têm mais de 2.300 turmas com horário.
const MINIMO_TURMAS = 500

const unescapeHtml = (text) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** "SEG 07-09   QUA 07-09" → encontros; null quando há um dia que não sabemos ler. */
export function parseHorario(text) {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  const days = plain.match(/\b(?:SEG|TER|QUA|QUI|SEX|SAB|DOM)\b/g) ?? []
  const minutes = (hour, minute) => Number(hour) * 60 + Number(minute ?? 0)
  const slots = [...plain.matchAll(/\b(SEG|TER|QUA|QUI|SEX|SAB)\s+(\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?/g)]
    .map(([, day, h1, m1, h2, m2]) => ({ day: DIAS[day], start: minutes(h1, m1), end: minutes(h2, m2) }))
  if (slots.length !== days.length || slots.some((slot) => slot.start >= slot.end || slot.end > 24 * 60)) return null
  return slots.sort((a, b) => a.day - b.day || a.start - b.start || a.end - b.end)
}

/** "23/12/2026 11:00h" → "2026-12-23T11:00" (horário de Brasília). */
function parseStamp(text) {
  const match = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/.exec(text)
  if (!match) throw new Error(`Data de atualização não reconhecida: "${text}"`)
  return `${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}`
}

/** CSV do microhorário (já em texto) → oferta do período. Uma turma tem uma linha por destino das vagas. */
export function parseOferta(csv) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r\n/)
  const period = /Período:\s*(20\d\d[12])\s*;/.exec(lines[0])?.[1]
  if (!period) throw new Error('O arquivo baixado não é a planilha do microhorário (período não encontrado)')
  const updatedAt = parseStamp(/última atualização:([^;]*)/i.exec(lines[0])?.[1] ?? '')
  const headerIndex = lines.findIndex((line) => line.startsWith('Disciplina;'))
  if (headerIndex < 0) throw new Error('Cabeçalho da planilha não encontrado')
  const headers = lines[headerIndex].split(';')
  const missing = COLUNAS.filter((column) => !headers.includes(column))
  if (missing.length) throw new Error(`A planilha do microhorário mudou; faltam as colunas: ${missing.join(', ')}`)
  const sections = new Map()
  for (const [index, line] of lines.slice(headerIndex + 1).entries()) {
    if (!line.trim()) continue
    const values = line.split(';').map((value) => value.trim())
    if (values.length !== headers.length) throw new Error(`Quantidade de colunas inválida na linha ${headerIndex + index + 2}`)
    const row = Object.fromEntries(headers.map((header, i) => [header, values[i]]))
    const code = row.Disciplina, label = row.Turma, id = `${code}-${label}`
    if (!/^[A-Z]{3}\d{4}$/.test(code) || !label) throw new Error(`Disciplina ou turma inválida na linha ${headerIndex + index + 2}: "${id}"`)
    if (!sections.has(id)) sections.set(id, { id, code, label, name: row['Nome da disciplina'], credits: Number(row['Créd']), schedule: row['Horário/Sala'], slots: parseHorario(row['Horário/Sala']), seats: [] })
    sections.get(id).seats.push([row.Destino, Number(row.Vag)])
  }
  const all = [...sections.values()]
  const unread = all.filter((section) => !section.slots)
  const scheduled = all.filter((section) => section.slots?.length)
  if (scheduled.length < MINIMO_TURMAS) throw new Error(`Só ${scheduled.length} turmas com horário: oferta incompleta, nada foi alterado`)
  if (unread.length > all.length * 0.02) throw new Error(`${unread.length} turmas com horário em formato desconhecido (ex.: "${unread[0].schedule}")`)
  if (scheduled.some((section) => !Number.isFinite(section.credits) || section.seats.some(([, seats]) => !Number.isInteger(seats)))) throw new Error('Créditos ou vagas em formato desconhecido')
  return {
    period, updatedAt, withoutSchedule: all.length - scheduled.length - unread.length, unread: unread.map((section) => section.id),
    sections: scheduled.map(({ id, code, label, name, credits, slots, seats }) => ({ id, code, label, name, credits, slots, seats })),
  }
}

/** Uma turma por linha: o arquivo fica legível e o diff mostra exatamente o que mudou. */
function serialize({ sections, ...meta }) {
  return `${JSON.stringify(meta).slice(0, -1)},"sections":[\n${sections.map((section) => JSON.stringify(section)).join(',\n')}\n]}\n`
}

async function download() {
  const cookies = new Map()
  async function request(url, options = {}) {
    for (let hop = 0; hop < 5; hop++) {
      const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(90_000), headers: { ...options.headers, cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') } })
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? []
        if (name) cookies.set(name, value)
      }
      const location = response.headers.get('location')
      if (response.status < 300 || response.status >= 400 || !location) {
        if (!response.ok) throw new Error(`O microhorário respondeu HTTP ${response.status}`)
        return response
      }
      url = new URL(location, url).href.replace(/^http:/, 'https:')
      options = {}
      if (/Excecao/i.test(url)) throw new Error('O microhorário recusou a consulta (página de erro)')
    }
    throw new Error('Redirecionamentos demais no microhorário')
  }
  // Página ASP.NET: cada envio devolve os campos ocultos e o endereço do formulário anterior.
  async function submit(html, url, fields) {
    const hidden = [...html.matchAll(/<input type="hidden" name="([^"]+)"[^>]*? value="([^"]*)"/g)].map(([, name, value]) => [name, unescapeHtml(value)])
    const action = /<form[^>]*action="([^"]+)"/.exec(html)?.[1]
    if (!action || !hidden.length) throw new Error('Formulário do microhorário não encontrado')
    return request(new URL(unescapeHtml(action), url).href, { method: 'POST', body: new URLSearchParams([...hidden, ...Object.entries({ ...FILTROS, ...fields })]) })
  }
  const first = await request(CONSULTA)
  const result = await submit(await first.text(), CONSULTA, { btnBuscar: 'Buscar' })
  const html = await result.text()
  if (!html.includes('btnDownload')) throw new Error('A busca no microhorário não trouxe resultados')
  const file = await submit(html, CONSULTA, { ddlNumResultados: '25', ddlExtensao: 'Texto', btnDownload: 'Baixar' })
  if (!/text\/csv/.test(file.headers.get('content-type') ?? '')) throw new Error('O microhorário não devolveu a planilha')
  return new TextDecoder('utf-16le').decode(await file.arrayBuffer())
}

async function downloadWithRetry(attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try { return await download() } catch (error) {
      if (attempt === attempts) throw error
      console.warn(`Tentativa ${attempt} falhou (${error.message}${error.cause ? `: ${error.cause.message}` : ''}). Tentando de novo…`)
      await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const oferta = parseOferta(await downloadWithRetry())
  const file = new URL(`data/oferta/${oferta.period}.json`, root)
  const before = await readFile(file, 'utf8').then(JSON.parse, () => null)
  const old = new Map(before?.sections.map((section) => [section.id, JSON.stringify(section)]))
  const added = oferta.sections.filter((section) => !old.has(section.id)).length
  const changed = oferta.sections.filter((section) => old.has(section.id) && old.get(section.id) !== JSON.stringify(section)).length
  const removed = old.size - (oferta.sections.length - added)
  console.log(`Oferta ${oferta.period}, atualizada pela PUC em ${oferta.updatedAt}: ${oferta.sections.length} turmas com horário (${added} novas, ${changed} alteradas, ${removed} retiradas), ${oferta.withoutSchedule} sem horário fixo.`)
  if (oferta.unread.length) console.warn(`Horário não reconhecido, turmas ignoradas: ${oferta.unread.join(', ')}`)
  if (process.argv.includes('--write')) {
    await mkdir(new URL('./', file), { recursive: true })
    await writeFile(file, serialize(oferta))
    console.log(`Gravado em data/oferta/${oferta.period}.json`)
  } else console.log('Nada foi gravado. Use --write para gravar.')
}
