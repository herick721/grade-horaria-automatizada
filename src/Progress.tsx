import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dataset } from './types.ts'
import type { Curriculum, CurriculumItem, Evaluation, ProgressData, ProgressState, RawProgressData, Requirement, Status } from './progress.ts'
import { buildProgressData, completedCredits, curriculumCodes, dependents, describeDnf, describeRequirement, evaluateCourse, evaluateItem, parseSauText, unlockedBy, withCorequisites } from './progress.ts'
import { plural } from './format.ts'
import { Icon } from './ui.tsx'
import './Progress.css'

const STORAGE_KEY = 'gradelia.progress.v1'
const MAX_COURSES = 12
/** Pré-seleção: liberadas obrigatórias dos períodos mais antigos, até uma carga típica de semestre. */
const DEFAULT_PICKS = 8
const EMENTA_URL = 'https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd='
const STATUS_LABEL: Record<Status, string> = { done: 'Cursada', available: 'Liberada', corequisite: 'Liberada com co-requisito', blocked: 'Bloqueada', 'open-group': 'Grupo aberto' }
type Filter = 'all' | 'available' | 'done' | 'blocked'

interface Saved { program: string; curriculum: string; completed: string[]; extraCredits: number; assumeLevels: boolean }
function restore(): Saved | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (!value || typeof value.program !== 'string' || typeof value.curriculum !== 'string' || !Array.isArray(value.completed)) return null
    return {
      program: value.program, curriculum: value.curriculum,
      completed: value.completed.filter((item: unknown) => typeof item === 'string'),
      extraCredits: Number.isFinite(value.extraCredits) && value.extraCredits >= 0 ? value.extraCredits : 0,
      assumeLevels: value.assumeLevels !== false,
    }
  } catch { return null }
}

interface Props {
  offering: Dataset
  periodId: string
  onPeriod: (id: string) => void
  onSend: (codes: string[]) => void
}

export function Progress({ offering, periodId, onPeriod, onSend }: Props) {
  const [data, setData] = useState<ProgressData | null>(null)
  const [error, setError] = useState(false)
  const [saved, setSaved] = useState<Saved | null>(restore)
  const [filter, setFilter] = useState<Filter>('all')
  const [picks, setPicks] = useState<Record<string, boolean>>({})
  const [detail, setDetail] = useState<CurriculumItem | { code: string } | null>(null)
  const [sauText, setSauText] = useState('')
  const [sauNotice, setSauNotice] = useState('')
  const [otherCode, setOtherCode] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/progress.json`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Currículos indisponíveis'); return response.json() as Promise<RawProgressData> })
      .then((raw) => {
        const built = buildProgressData(raw)
        setData(built)
        setSaved((previous) => {
          const program = built.programs.find((item) => item.id === previous?.program) ?? built.programs[0]
          const curriculum = program.curricula.find((item) => item.id === previous?.curriculum) ?? program.curricula[0]
          return { program: program.id, curriculum: curriculum.id, completed: previous?.completed ?? [], extraCredits: previous?.extraCredits ?? 0, assumeLevels: previous?.assumeLevels ?? true }
        })
      }).catch((reason: Error) => { if (reason.name !== 'AbortError') setError(true) })
    return () => controller.abort()
  }, [])
  useEffect(() => { if (saved && data) try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)) } catch { /* funciona sem armazenamento */ } }, [saved, data])
  useEffect(() => { if (detail) dialog.current?.showModal(); else dialog.current?.close() }, [detail])
  // Curso escolhido na apresentação de primeira visita.
  useEffect(() => {
    const choose = (event: Event) => {
      const program = data?.programs.find((item) => item.id === (event as CustomEvent<string>).detail)
      if (!program) return
      setSaved((previous) => previous && previous.program !== program.id ? { ...previous, program: program.id, curriculum: program.curricula[0].id } : previous)
      setPicks({})
    }
    window.addEventListener('gradelia:program', choose)
    return () => window.removeEventListener('gradelia:program', choose)
  }, [data])

  const period = offering.periods.find((item) => item.id === periodId) ?? offering.periods[0]
  const offered = useMemo(() => new Map(period.courses.map((course) => [course.code, course])), [period])
  const catalogNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const item of offering.periods) for (const course of item.courses) if (!names.has(course.code)) names.set(course.code, course.name)
    return names
  }, [offering])

  const program = data && saved ? data.programs.find((item) => item.id === saved.program) : undefined
  const curriculum: Curriculum | undefined = program?.curricula.find((item) => item.id === saved?.curriculum)
  const preferred = new Set(data && curriculum ? curriculumCodes(data, curriculum) : [])
  const state: ProgressState = { completed: new Set(saved?.completed ?? []), extraCredits: saved?.extraCredits ?? 0, assumeLevels: saved?.assumeLevels ?? true, preferred }
  const credits = curriculum ? completedCredits(curriculum, state) : 0
  const evaluations = new Map<string, ReturnType<typeof evaluateItem>>()
  if (data && curriculum) for (const item of curriculum.items) evaluations.set(item.id, evaluateItem(data, item, state, credits))

  if (error) return <main className="loading-page"><Icon name="info" size={36} /><h1>Não conseguimos carregar os currículos</h1><p>Confira sua conexão e tente novamente.</p><button className="primary" onClick={() => location.reload()}>Tentar novamente</button></main>
  if (!data || !saved || !program || !curriculum) return <main className="loading-page"><div className="spinner" /><h1>Abrindo seu currículo</h1><p>Carregando disciplinas e pré-requisitos…</p></main>

  const name = (code: string) => data.courses[code]?.name ?? data.groups[code]?.name ?? catalogNames.get(code) ?? code
  const setState = (next: Partial<Saved>) => setSaved({ ...saved, ...next })
  const mandatoryItems = curriculum.items.filter((item) => !item.group)
  const groupItems = curriculum.items.filter((item) => item.group)

  function toggleItem(item: CurriculumItem) {
    const completed = new Set(saved!.completed)
    if (completed.has(item.id)) completed.delete(item.id); else completed.add(item.id)
    setState({ completed: [...completed] })
  }
  // Marcar uma disciplina de um grupo também ocupa uma vaga livre do grupo (e vice-versa).
  function toggleMember(groupCode: string, code: string) {
    const completed = new Set(saved!.completed)
    const slots = groupItems.filter((item) => item.code === groupCode)
    if (completed.has(code)) {
      completed.delete(code)
      const slot = [...slots].reverse().find((item) => completed.has(item.id))
      if (slot) completed.delete(slot.id)
    } else {
      completed.add(code)
      const slot = slots.find((item) => !completed.has(item.id))
      if (slot) completed.add(slot.id)
    }
    setState({ completed: [...completed] })
  }
  function markPeriod(number: number, done: boolean) {
    const completed = new Set(saved!.completed)
    for (const item of curriculum!.items) if (item.period === number) { if (done) completed.add(item.id); else completed.delete(item.id) }
    setState({ completed: [...completed] })
  }

  // Disciplinas liberadas: obrigatórias e membros de grupos ainda não cumpridos.
  const released: { code: string; evaluation: Evaluation; optional: boolean; group?: string }[] = []
  for (const item of mandatoryItems) {
    const evaluation = evaluations.get(item.id)!
    if (evaluation.status === 'available' || evaluation.status === 'corequisite') released.push({ code: item.code, evaluation, optional: false })
  }
  const seenGroups = new Set<string>()
  for (const item of groupItems) {
    if (seenGroups.has(item.code)) continue
    const pendingSlot = groupItems.some((slot) => slot.code === item.code && !state.completed.has(slot.id))
    seenGroups.add(item.code)
    if (!pendingSlot) continue
    for (const member of evaluations.get(item.id)?.members ?? []) {
      if ((member.evaluation.status === 'available' || member.evaluation.status === 'corequisite') && !released.some((entry) => entry.code === member.code)) released.push({ code: member.code, evaluation: member.evaluation, optional: true, group: item.code })
    }
  }
  const defaultPicks = new Set<string>()
  const byPeriod = released.filter((entry) => !entry.optional && offered.has(entry.code))
    .sort((a, b) => (curriculum.items.find((item) => item.id === a.code)!.period || 99) - (curriculum.items.find((item) => item.id === b.code)!.period || 99))
  for (const entry of byPeriod) {
    const next = new Set([...defaultPicks, entry.code, ...entry.evaluation.together.filter((code) => offered.has(code))])
    if (next.size <= DEFAULT_PICKS) for (const code of next) defaultPicks.add(code)
  }
  const picked = (code: string) => picks[code] ?? defaultPicks.has(code)
  const chosen = released.filter((entry) => picked(entry.code) && offered.has(entry.code)).map((entry) => entry.code)
  const toSend = withCorequisites(data, chosen, state, credits).filter((code) => offered.has(code))
  const counts = { done: 0, available: 0, blocked: 0, groupSlots: 0 }
  for (const item of curriculum.items) {
    const status = evaluations.get(item.id)!.status
    if (status === 'done') counts.done++; else if (status === 'available' || status === 'corequisite') { counts.available++; if (item.group) counts.groupSlots++ } else if (status === 'blocked') counts.blocked++
  }
  const releasedMandatory = released.filter((entry) => !entry.optional)
  const releasedOptional = released.filter((entry) => entry.optional)
  const optionalGroups = [...new Set(releasedOptional.map((entry) => entry.group!))]
  const periods = [...new Set(curriculum.items.map((item) => item.period))].sort((a, b) => (a || 99) - (b || 99))
  const visible = (status: Status) => filter === 'all' || (filter === 'available' ? status === 'available' || status === 'corequisite' : filter === 'done' ? status === 'done' : status === 'blocked' || status === 'open-group')

  // Disciplinas cursadas fora do currículo (equivalências, códigos antigos, optativas de grupos abertos).
  const curriculumIds = new Set(curriculum.items.map((item) => item.id))
  const others = saved.completed.filter((code) => !curriculumIds.has(code) && !preferred.has(code))
  function addOthers() {
    const codes = (otherCode.toUpperCase().match(/[A-Z]{3}\s?\d{4}/g) ?? []).map((code) => code.replace(/\s/g, ''))
    if (codes.length) setState({ completed: [...new Set([...saved!.completed, ...codes])] })
    setOtherCode('')
  }
  function importSau() {
    const entries = parseSauText(sauText)
    if (!entries.length) { setSauNotice('Não encontramos códigos de disciplina no texto colado.'); return }
    const remaining = new Set(entries.map((entry) => entry.code))
    // O que não aparece em "Falta Cursar" já foi cumprido.
    const completed = curriculum!.items.filter((item) => !item.code.split('/').some((code) => remaining.has(code))).map((item) => item.id)
    const notInCurriculum = entries.filter((entry) => !curriculum!.items.some((item) => item.code.split('/').includes(entry.code))).length
    setState({ completed: [...completed, ...others] })
    const met = entries.filter((entry) => entry.prerequisiteMet).map((entry) => entry.code)
    setPicks(Object.fromEntries(met.map((code) => [code, true])))
    setSauNotice(`${plural(entries.length, 'disciplina pendente lida', 'disciplinas pendentes lidas')}; ${plural(completed.length, 'item do currículo marcado como cursado', 'itens do currículo marcados como cursados')}.${notInCurriculum ? ` ${plural(notInCurriculum, 'código não está', 'códigos não estão')} neste currículo.` : ''}${met.length ? ` ${met.length} com "Cumpriu pré-req" = Sim.` : ''}`)
    setSauText('')
  }

  const detailCode = detail?.code ?? ''
  const detailItem = detail && 'id' in detail ? detail : null
  const detailEvaluation: (Evaluation & { members?: { code: string; evaluation: Evaluation }[] }) | null = detail
    ? (detailItem ? evaluations.get(detailItem.id)! : evaluateCourse(data, detailCode, state, credits)) : null
  const detailCourse = data.courses[detailCode]
  const requirementChip = (requirement: Requirement, key: string) => {
    const ok = requirement.kind === 'course' ? state.completed.has(requirement.code) : requirement.kind === 'credits' ? credits >= requirement.min : state.assumeLevels
    return <span key={key} className={`req-chip ${ok ? 'req-ok' : ''}`} title={requirement.kind === 'course' ? name(requirement.code) : undefined}>{ok && <Icon name="check" size={11} />}{describeRequirement(requirement)}</span>
  }

  const releaseItem = (entry: (typeof released)[number]) => {
    const course = offered.get(entry.code)
    return <label key={entry.code} className={`release-item ${course ? '' : 'not-offered'}`}>
      <input type="checkbox" disabled={!course} checked={!!course && picked(entry.code)} onChange={(event) => setPicks({ ...picks, [entry.code]: event.target.checked })} />
      <span>
        <span className="release-heading"><strong>{entry.code}</strong><span className="credits-tag">{data.courses[entry.code]?.credits ?? '–'} créd.</span></span>
        <span className="release-name">{name(entry.code)}</span>
        <small>{course ? `${course.sections.length} turma${course.sections.length > 1 ? 's' : ''} em ${period.label}` : `Sem turma em ${period.label}`}{entry.evaluation.together.length > 0 && ` · cursar junto com ${entry.evaluation.together.join(', ')}`}</small>
      </span>
    </label>
  }

  return <main className="app-layout progress-layout">
    <div className="page-title">
      <div><span className="page-meta">{program.name} · {curriculum.name}</span><h1>Seu progresso no curso</h1><p>Toque no círculo para marcar o que já cursou. Toque na disciplina para ver pré-requisitos e o que ela libera.</p></div>
      <a className="period-badge" href={program.source} target="_blank" rel="noreferrer"><Icon name="external" size={15} />Currículo oficial</a>
    </div>
    <aside className="planner">
      <div className="progress-overview">
        <div className="progress-fields">
          <label className="period-field"><span>Curso</span><select value={program.id} onChange={(event) => { const next = data.programs.find((item) => item.id === event.target.value)!; setState({ program: next.id, curriculum: next.curricula[0].id }); setPicks({}) }}>{data.programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="period-field"><span>Currículo</span><select value={curriculum.id} onChange={(event) => { setState({ curriculum: event.target.value }); setPicks({}) }}>{program.curricula.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
        <div className="progress-summary">
          <p><strong>{credits}</strong> de {curriculum.totalCredits} créditos <span>{Math.round(Math.min(100, credits / curriculum.totalCredits * 100))}%</span></p>
          <div className="progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={curriculum.totalCredits} aria-valuenow={Math.min(credits, curriculum.totalCredits)} aria-label="Créditos cumpridos"><span style={{ width: `${Math.min(100, credits / curriculum.totalCredits * 100)}%` }} /></div>
          <div className="progress-counts"><span><b>{counts.done}</b>{counts.done === 1 ? 'cursada' : 'cursadas'}</span><span><b>{counts.available}</b>{counts.available === 1 ? 'liberada' : 'liberadas'}</span><span><b>{counts.blocked}</b>{counts.blocked === 1 ? 'bloqueada' : 'bloqueadas'}</span></div>
          {counts.available > 0 && <p className="progress-hint">Liberadas: {releasedMandatory.length} obrigatória{releasedMandatory.length === 1 ? '' : 's'}{counts.groupSlots > 0 && ` + ${counts.groupSlots} vaga${counts.groupSlots === 1 ? '' : 's'} de optativas`}. <a href="#liberadas" className="jump-link">Ver lista</a></p>}
        </div>
      </div>
      <div className="planner-content" id="liberadas">
        <div className="section-label"><span>Obrigatórias liberadas <b>{releasedMandatory.length}</b></span></div>
        {!released.length ? <div className="selection-empty"><Icon name="unlock" size={24} /><p>Nenhuma disciplina liberada</p><small>Marque as disciplinas que você já cursou.</small></div>
          : <div className="release-list">{releasedMandatory.map(releaseItem)}{!releasedMandatory.length && <p className="small-muted">Nenhuma obrigatória liberada agora.</p>}</div>}
        {releasedOptional.length > 0 && <details className="optional-release">
          <summary><span>Optativas liberadas</span><b>{counts.groupSlots} vaga{counts.groupSlots === 1 ? '' : 's'} · {releasedOptional.length} opç{releasedOptional.length === 1 ? 'ão' : 'ões'}</b></summary>
          {optionalGroups.map((group) => <div key={group} className="optional-group">
            <h3>{name(group)} <small>{group}</small></h3>
            <div className="release-list">{releasedOptional.filter((entry) => entry.group === group).map(releaseItem)}</div>
          </div>)}
        </details>}
        <label className="period-field offering-field"><span>Oferta usada no gerador</span><select value={period.id} onChange={(event) => onPeriod(event.target.value)}>{offering.periods.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <details className="method-details progress-options"><summary>Outras disciplinas cursadas{others.length > 0 && ` (${others.length})`}</summary>
          <p>Disciplinas fora deste currículo também contam como pré-requisito: códigos antigos (ex.: INF1007), equivalências ou optativas de grupos sem lista.</p>
          <form className="other-form" onSubmit={(event) => { event.preventDefault(); addOthers() }}><input value={otherCode} onChange={(event) => setOtherCode(event.target.value)} placeholder="Ex.: INF1007, INF1301" aria-label="Códigos de outras disciplinas cursadas" /><button className="secondary" type="submit" disabled={!otherCode.trim()}>Adicionar</button></form>
          {others.length > 0 && <div className="other-chips">{others.map((code) => <span key={code} className="req-chip req-ok" title={name(code)}>{code}<button className="icon-button" aria-label={`Remover ${code}`} onClick={() => setState({ completed: saved.completed.filter((item) => item !== code) })}><Icon name="close" size={12} /></button></span>)}</div>}
        </details>
        <details className="method-details progress-options"><summary>Créditos extras e nivelamentos</summary>
          <label className="extra-credits">Créditos cumpridos fora deste currículo<input type="number" min={0} max={400} value={saved.extraCredits} onChange={(event) => setState({ extraCredits: Math.max(0, Math.min(400, Number(event.target.value) || 0)) })} /></label>
          <label className="check-row"><input type="checkbox" checked={saved.assumeLevels} onChange={(event) => setState({ assumeLevels: event.target.checked })} />Considerar nivelamentos (Português, Matemática, CTC) cumpridos</label>
          <p>Algumas disciplinas pedem um mínimo de créditos (ex.: estágio, projeto final). Use o campo acima para créditos de disciplinas que não estão no currículo.</p>
        </details>
        <details className="method-details progress-options"><summary>Importar do SAU ("Falta Cursar")</summary>
          <p>No SAU, abra "Falta Cursar", selecione a página inteira (Ctrl+A), copie e cole aqui. Tudo que não estiver na lista será marcado como cursado.</p>
          <textarea value={sauText} onChange={(event) => setSauText(event.target.value)} rows={5} placeholder="Cole aqui o texto da página Falta Cursar" aria-label="Texto da página Falta Cursar" />
          <button className="secondary" disabled={!sauText.trim()} onClick={importSau}>Importar</button>
          {sauNotice && <p className="sau-notice" aria-live="polite">{sauNotice}</p>}
        </details>
      </div>
      <div className="planner-footer">
        <button className="primary generate-button" disabled={!toSend.length || toSend.length > MAX_COURSES} onClick={() => onSend(toSend)}><Icon name="spark" />{toSend.length ? `Montar grade com ${toSend.length} disciplina${toSend.length === 1 ? '' : 's'}` : 'Escolha disciplinas liberadas'}<Icon name="arrow" /></button>
        <span className="saved-hint">{toSend.length > MAX_COURSES ? `O gerador aceita até ${MAX_COURSES} disciplinas. Desmarque ${toSend.length - MAX_COURSES}.` : toSend.length > chosen.length ? 'Inclui co-requisitos que precisam ser cursados junto.' : 'Progresso salvo neste navegador'}</span>
      </div>
    </aside>
    <section className="workspace">
      <div className="progress-filters" role="group" aria-label="Filtrar disciplinas">{(['all', 'available', 'done', 'blocked'] as const).map((item) => <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{({ all: 'Todas', available: 'Liberadas', done: 'Cursadas', blocked: 'Bloqueadas' })[item]}</button>)}</div>
      <div className="period-grid">{periods.map((number) => {
        const items = curriculum.items.filter((item) => item.period === number)
        const shown = items.filter((item) => visible(evaluations.get(item.id)!.status))
        const allDone = items.every((item) => state.completed.has(item.id))
        if (!shown.length) return null
        return <section className="period-column" key={number} aria-label={number ? `${number}º período` : 'Período indeterminado'}>
          <header><h3>{number ? `${number}º período` : 'Sem período'}</h3><span>{items.reduce((sum, item) => sum + item.credits, 0)} créd.</span><button className="text-button" onClick={() => markPeriod(number, !allDone)}>{allDone ? 'Desmarcar' : 'Marcar todas'}</button></header>
          {shown.map((item) => {
            const evaluation = evaluations.get(item.id)!
            const done = evaluation.status === 'done'
            return <article key={item.id} className={`progress-card status-${evaluation.status}`}>
              <button className="done-toggle" aria-pressed={done} aria-label={`${done ? 'Desmarcar' : 'Marcar'} ${item.code} como cursada`} title={done ? 'Desmarcar' : 'Marcar como cursada'} onClick={() => toggleItem(item)}><Icon name="check" size={14} /></button>
              <button className="progress-card-body" onClick={() => setDetail(item)}>
                <span className="release-heading"><strong>{item.code}</strong>{item.group && <span className="optional-tag">grupo</span>}<span className="credits-tag">{item.credits} créd.</span></span>
                <span className="release-name">{name(item.code)}</span>
                {evaluation.status !== 'done' && <span className="card-status">
                  <span className={`status-chip chip-${evaluation.status}`}>{evaluation.status === 'blocked' && <Icon name="lock" size={11} />}{STATUS_LABEL[evaluation.status]}</span>
                  {evaluation.status === 'blocked' && evaluation.missing.length > 0 && <small>{evaluation.missing.length > 1 || evaluation.missing[0].kind === 'credits' ? 'Faltam' : 'Falta'} {evaluation.missing.slice(0, 3).map(describeRequirement).join(', ')}{evaluation.missing.length > 3 ? '…' : ''}</small>}
                  {evaluation.status === 'corequisite' && <small>Junto com {evaluation.together.join(', ')}</small>}
                  {evaluation.members && <small>{evaluation.members.filter((member) => member.evaluation.status === 'available' || member.evaluation.status === 'corequisite').length} de {evaluation.members.length} opções liberadas</small>}
                </span>}
              </button>
            </article>
          })}
        </section>
      })}</div>
      {curriculum.note && <p className="progress-disclaimer"><Icon name="info" size={14} />{curriculum.note}</p>}
      <p className="progress-disclaimer"><Icon name="info" size={14} />Pré-requisitos copiados das ementas da PUC-Rio em {data.updated.split('-').reverse().join('/')}. Confira no SAU antes da matrícula: equivalências, quebras de pré-requisito e nivelamentos não são verificados aqui.</p>
    </section>
    <dialog ref={dialog} className="detail-dialog progress-dialog" aria-label={detailCode ? `Detalhes de ${detailCode}` : 'Detalhes'} onCancel={() => setDetail(null)} onClick={(event) => { if (event.target === dialog.current) setDetail(null) }}>
      <button className="icon-button dialog-close" aria-label="Fechar detalhes" onClick={() => setDetail(null)}><Icon name="close" /></button>
      {detail && detailEvaluation && <>
        <span className="eyebrow">{detailCode}{detailItem ? ` · ${detailItem.period ? `${detailItem.period}º PERÍODO` : 'SEM PERÍODO'}` : ''}</span>
        <h2>{name(detailCode)}</h2>
        <div className="detail-tags"><span className={`status-chip chip-${detailEvaluation.status}`}>{STATUS_LABEL[detailEvaluation.status]}</span>{(detailCourse || detailItem) && <span>{plural(detailItem?.credits ?? detailCourse?.credits ?? 0, 'crédito', 'créditos')}</span>}{offered.has(detailCode) && <span>{plural(offered.get(detailCode)!.sections.length, 'turma', 'turmas')} em {period.label}</span>}</div>
        {detailEvaluation.members ? <>
          <h3>Opções deste grupo</h3>
          <ul className="member-list">{detailEvaluation.members.map((member) => <li key={member.code}>
            <label><input type="checkbox" checked={state.completed.has(member.code)} onChange={() => toggleMember(detailCode, member.code)} /><span><strong>{member.code}</strong> {name(member.code)}</span></label>
            <button className="text-button" onClick={() => setDetail({ code: member.code })}><span className={`status-chip chip-${member.evaluation.status}`}>{STATUS_LABEL[member.evaluation.status]}</span></button>
          </li>)}</ul>
          <p className="small-muted">Marcar uma opção como cursada também preenche uma vaga deste grupo no currículo.</p>
        </> : detailItem?.group ? <p className="small-muted">Este grupo aceita várias disciplinas e ainda não temos a lista. Consulte o currículo oficial ou o SAU e marque a vaga quando cumprir os créditos. Se a disciplina cursada for pré-requisito de outra, adicione o código em "Outras disciplinas cursadas".</p> : <>
          <h3>Pré-requisitos</h3>
          {detailCourse && detailCourse.pre.length ? <div className="req-options">{detailCourse.pre.map((option, index) => <div key={index} className="req-option">{index > 0 && <span className="req-or">ou</span>}{option.map((requirement, position) => requirementChip(requirement, `${index}-${position}`))}</div>)}</div> : <p className="small-muted">{detailCourse ? 'Nenhum pré-requisito.' : 'Não temos os requisitos desta disciplina.'}</p>}
          {detailCourse && detailCourse.co.length > 0 && <><h3>Co-requisitos <small>cursar junto ou já ter cursado</small></h3><div className="req-options">{detailCourse.co.map((option, index) => <div key={index} className="req-option">{index > 0 && <span className="req-or">ou</span>}{option.map((requirement, position) => requirementChip(requirement, `c${index}-${position}`))}</div>)}</div></>}
          {(() => {
            const now = unlockedBy(data, curriculum, detailCode, state)
            const later = dependents(data, detailCode).filter((entry) => preferred.has(entry.code) && !now.includes(entry.code))
            return <>
              <h3>O que ela libera</h3>
              {state.completed.has(detailCode) ? null : now.length ? <p className="unlock-line"><Icon name="unlock" size={14} />Ao concluir, libera agora: {now.map((code) => <button key={code} className="code-link" onClick={() => setDetail({ code })} title={name(code)}>{code}</button>)}</p> : <p className="small-muted">Concluir esta disciplina, sozinha, não libera outra agora.</p>}
              {later.length > 0 && <p className="unlock-line muted-line">Também aparece nos requisitos de: {later.map((entry) => <button key={entry.code} className="code-link" onClick={() => setDetail({ code: entry.code })} title={`${name(entry.code)}${entry.as === 'co' ? ' (co-requisito)' : ''}`}>{entry.code}{entry.as === 'co' ? '*' : ''}</button>)}</p>}
              {later.some((entry) => entry.as === 'co') && <p className="small-muted">* como co-requisito.</p>}
            </>
          })()}
          {detailCourse && <p className="small-muted">Texto original: pré {detailCourse.preText ? describeDnf(detailCourse.pre) : 'nenhum'}{detailCourse.coText ? `; co ${describeDnf(detailCourse.co)}` : ''}.</p>}
        </>}
        {!detailItem?.group && /^[A-Z]{3}\d{4}$/.test(detailCode) && !data.groups[detailCode] && <a className="source-link" href={`${EMENTA_URL}${detailCode}`} target="_blank" rel="noreferrer">Ver ementa na PUC-Rio <Icon name="arrow" size={16} /></a>}
      </>}
    </dialog>
  </main>
}
