import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import type { Block, Course, Dataset, Preferences, Section, SolveResult } from './types.ts'
import { searchCourses, splitOffered } from './solver.ts'
import { Calendar, Icon, WeekStrip } from './ui.tsx'
import { Progress } from './Progress.tsx'
import { Welcome } from './Welcome.tsx'
import { useTheme, welcomeSeen } from './theme.ts'
import { COLORS, DAYS, SHORT_DAYS, duration, gradeDays, plural, seatTotal, sectionTimes, stamp, time } from './format.ts'
import './App.css'

// latest: oferta mais nova que a pessoa já viu; quando sai uma mais nova, o app passa para ela.
interface Config { period: string; latest?: string; selected: string[]; locks: Record<string, string>; blocks: Block[]; preferences: Preferences }
const STORAGE_KEY = 'gradelia.config.v1'
const MAX_COURSES = 12
const MAX_RESULTS = 12
const PRESETS: { id: string; label: string; description: string; preferences: Preferences }[] = [
  { id: 'compact', label: 'Menos intervalos', description: 'Prioriza aulas em sequência e menos dias no campus.', preferences: { gaps: 5, days: 2, start: 0, finish: 0, startMode: 'neutral' } },
  { id: 'early', label: 'Começar cedo', description: 'Prioriza a primeira aula mais cedo, em média, nos dias de aula.', preferences: { gaps: 2, days: 1, start: 5, finish: 0, startMode: 'early' } },
  { id: 'late', label: 'Começar tarde', description: 'Prioriza a primeira aula mais tarde, em média, nos dias de aula.', preferences: { gaps: 2, days: 1, start: 5, finish: 0, startMode: 'late' } },
  { id: 'finish', label: 'Terminar cedo', description: 'Prioriza sair mais cedo, em média, nos dias de aula.', preferences: { gaps: 2, days: 1, start: 0, finish: 5, startMode: 'neutral' } },
  { id: 'days', label: 'Menos dias', description: 'Prioriza concentrar as aulas em menos dias da semana.', preferences: { gaps: 2, days: 5, start: 0, finish: 0, startMode: 'neutral' } },
]
const DEFAULT_CONFIG: Config = { period: '', selected: [], locks: {}, blocks: [], preferences: PRESETS[0].preferences }
function restoreConfig(): Config {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (!value || typeof value.period !== 'string' || !Array.isArray(value.selected) || !Array.isArray(value.blocks)) return DEFAULT_CONFIG
    const prefs = value.preferences
    if (!prefs || !['early', 'late', 'neutral'].includes(prefs.startMode) || !['gaps', 'days', 'start', 'finish'].every((key) => Number.isFinite(prefs[key]) && prefs[key] >= 0 && prefs[key] <= 5)) return DEFAULT_CONFIG
    return {
      period: value.period, latest: typeof value.latest === 'string' ? value.latest : undefined, selected: [...new Set<string>(value.selected.filter((item: unknown) => typeof item === 'string'))].slice(0, MAX_COURSES),
      locks: value.locks && typeof value.locks === 'object' ? Object.fromEntries(Object.entries(value.locks).filter(([, item]) => typeof item === 'string')) as Record<string, string> : {},
      blocks: value.blocks.filter((block: Block) => block && typeof block.id === 'string' && typeof block.label === 'string' && Number.isInteger(block.day) && block.day >= 0 && block.day <= 5 && Number.isFinite(block.start) && Number.isFinite(block.end) && block.start >= 0 && block.end <= 1440 && block.start < block.end).slice(0, 60),
      preferences: prefs,
    }
  } catch { return DEFAULT_CONFIG }
}
const MICROHORARIO = 'https://www.puc-rio.br/microhorario'
function presetFor(prefs: Preferences) { return PRESETS.find((preset) => JSON.stringify(preset.preferences) === JSON.stringify(prefs)) }

function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null)
  const [dataError, setDataError] = useState(false)
  const [config, setConfig] = useState<Config>(restoreConfig)
  const [view, setView] = useState<'planner' | 'progress'>(() => location.hash === '#progresso' ? 'progress' : 'planner')
  const [tab, setTab] = useState<'courses' | 'blocks' | 'preferences'>('courses')
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const [result, setResult] = useState<SolveResult | null>(null)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [periodNote, setPeriodNote] = useState('')
  const [details, setDetails] = useState<{ section: Section; course: Course } | null>(null)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [blockDay, setBlockDay] = useState('weekdays')
  const [blockLabel, setBlockLabel] = useState('')
  const [stale, setStale] = useState(false)
  const [welcomeOpen, setWelcomeOpen] = useState(() => !welcomeSeen())
  const [theme, toggleTheme] = useTheme()
  const worker = useRef<Worker | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const workspace = useRef<HTMLElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/offering.json`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Dados indisponíveis'); return response.json() as Promise<Dataset> })
      .then((data) => {
        if (!data.periods?.length) throw new Error('Base sem períodos')
        setDataset(data)
        setConfig((previous) => {
          const latest = data.periods[0]
          const isNew = previous.latest !== latest.id
          const period = (!isNew && data.periods.find((item) => item.id === previous.period)) || latest
          const selected = splitOffered(previous.selected, period.courses).kept
          const locks = Object.fromEntries(Object.entries(period.id === previous.period ? previous.locks : {}).filter(([code, id]) => selected.includes(code) && period.courses.some((course) => course.code === code && course.sections.some((section) => section.id === id))))
          return { ...previous, period: period.id, latest: latest.id, selected, locks }
        })
      }).catch((error: Error) => { if (error.name !== 'AbortError') setDataError(true) })
    return () => controller.abort()
  }, [])
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)) } catch { /* A aplicação também funciona sem armazenamento. */ } }, [config])
  useEffect(() => () => worker.current?.terminate(), [])
  useEffect(() => { history.replaceState(null, '', view === 'progress' ? '#progresso' : location.pathname + location.search) }, [view])
  useEffect(() => {
    if (details || sourceOpen) dialog.current?.showModal()
    else dialog.current?.close()
  }, [details, sourceOpen])

  const period = dataset?.periods.find((item) => item.id === config.period)
  const courses = config.selected.map((code) => period?.courses.find((course) => course.code === code)).filter((course): course is Course => !!course)
  const grade = result?.grades[active]
  const found = period && query.trim() ? searchCourses(period.courses, query) : []
  const matches = found.filter((course) => !config.selected.includes(course.code))
  const full = config.selected.length >= MAX_COURSES
  const shown = full ? [] : matches.slice(0, MAX_RESULTS)
  const searchCaption = full ? `Limite de ${MAX_COURSES} disciplinas atingido. Remova uma para adicionar outra.`
    : matches.length ? plural(matches.length, 'disciplina encontrada', 'disciplinas encontradas')
    : found.length === 1 ? `${found[0].code} já está nas suas disciplinas`
    : found.length ? 'Todas as disciplinas com esse termo já estão na sua lista'
    : 'Nenhuma disciplina disponível com esse termo'
  const preset = presetFor(config.preferences)

  // keep: bloqueios e preferências não mudam as disciplinas, então a grade anterior continua na tela até gerar de novo.
  function update(next: Config, keep = false) {
    worker.current?.terminate(); worker.current = null
    setBusy(false); setNotice(''); setPeriodNote(''); setConfig(next)
    if (keep && result?.grades.length) setStale(true)
    else { setResult(null); setActive(0); setStale(false) }
  }
  // As disciplinas que também existem no novo período continuam; as turmas fixadas não, porque os horários são outros.
  function changePeriod(id: string) {
    const next = dataset?.periods.find((item) => item.id === id)
    if (!next || id === config.period) return
    const { kept, dropped } = splitOffered(config.selected, next.courses)
    const unlocked = kept.some((code) => config.locks[code])
    update({ ...config, period: id, selected: kept, locks: {} }); search('')
    setPeriodNote([
      dropped.length ? `Sem turma em ${next.label}, ${dropped.length === 1 ? 'saiu' : 'saíram'} da lista: ${dropped.join(', ')}.` : '',
      unlocked ? 'Escolha de novo as turmas que estavam fixadas.' : '',
    ].filter(Boolean).join(' '))
  }
  function run(next: Config = config) {
    if (!dataset || !next.selected.length) return
    worker.current?.terminate()
    setBusy(true); setResult(null); setActive(0); setNotice(''); setStale(false)
    const nextPeriod = dataset.periods.find((item) => item.id === next.period)!
    const selectedCourses = next.selected.map((code) => nextPeriod.courses.find((course) => course.code === code)).filter((course): course is Course => !!course)
    const instance = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
    worker.current = instance
    instance.onmessage = (event: MessageEvent<{ result?: SolveResult; error?: string }>) => {
      if (worker.current !== instance) return
      setBusy(false)
      if (event.data.result) {
        setResult(event.data.result)
        // No celular o resultado fica abaixo do painel: leva a pessoa até ele.
        if (window.matchMedia('(max-width: 900px)').matches) requestAnimationFrame(() => workspace.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      } else setNotice(event.data.error || 'Erro ao montar a grade.')
      instance.terminate(); worker.current = null
    }
    instance.onerror = () => { if (worker.current !== instance) return; setBusy(false); setNotice('Não foi possível iniciar a busca. Recarregue a página e tente novamente.'); instance.terminate(); worker.current = null }
    instance.postMessage({ courses: selectedCourses, blocks: next.blocks, locks: next.locks, preferences: next.preferences })
  }
  function addCourse(course: Course) {
    if (full) return
    update({ ...config, selected: [...config.selected, course.code] }); search('')
  }
  function search(value: string) { setQuery(value); setHighlighted(0) }
  // Setas escolhem o resultado, Enter adiciona o destacado (o primeiro, se nada mudou) e Esc limpa a busca.
  function searchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { search(''); return }
    if (!shown.length || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Enter') { addCourse(shown[highlighted]); return }
    const next = (highlighted + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length
    setHighlighted(next)
    document.getElementById(`search-option-${next}`)?.scrollIntoView({ block: 'nearest' })
  }
  function removeCourse(code: string) {
    const locks = { ...config.locks }; delete locks[code]
    update({ ...config, selected: config.selected.filter((item) => item !== code), locks })
  }
  function addBlock(event: FormEvent) {
    event.preventDefault()
    const form = new FormData(event.currentTarget as HTMLFormElement)
    const from = String(form.get('start')), until = String(form.get('end'))
    const dayValue = String(form.get('day')), label = String(form.get('label')).trim()
    setBlockDay(dayValue)
    const toMinutes = (value: string) => { const [hours, minutes] = value.split(':').map(Number); return hours * 60 + minutes }
    const start = toMinutes(from), end = toMinutes(until)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) { setNotice('O horário final precisa ser depois do inicial.'); return }
    const days = (dayValue === 'weekdays' ? [0, 1, 2, 3, 4] : [Number(dayValue)]).filter((day) => !config.blocks.some((item) => item.day === day && item.start === start && item.end === end))
    if (!days.length) { setNotice('Esse intervalo já está bloqueado nos dias escolhidos.'); return }
    if (config.blocks.length + days.length > 60) { setNotice('Limite de 60 bloqueios atingido. Remova algum antes de adicionar.'); return }
    const blocks = days.map((day) => ({ id: crypto.randomUUID(), day, start, end, label: label || 'Indisponível' }))
    update({ ...config, blocks: [...config.blocks, ...blocks] }, true); setBlockLabel('')
  }
  function example() {
    if (!dataset) return
    const examplePeriod = period ?? dataset.periods[0]
    const selected = ['MAT4162', 'INF1383', 'FIS4002', 'CRE1227'].filter((code) => examplePeriod.courses.some((course) => course.code === code))
    const next = { ...DEFAULT_CONFIG, period: examplePeriod.id, latest: config.latest, selected }
    update(next); setTab('courses'); run(next)
  }
  // Recebe as disciplinas liberadas da aba Meu Progresso e já monta as grades.
  function sendFromProgress(codes: string[]) {
    if (!dataset) return
    const selected = codes.filter((code) => period?.courses.some((course) => course.code === code)).slice(0, MAX_COURSES)
    const next = { ...config, selected, locks: {} }
    update(next); setTab('courses'); setView('planner'); search(''); run(next)
    window.scrollTo({ top: 0 })
  }
  function saveGrade() {
    if (!grade) return
    const file = JSON.stringify({ application: 'GradeLIA', period: period?.label, source: period?.updatedAt ? MICROHORARIO : dataset?.meta.sourceUrl, sourceDate: period?.updatedAt ?? dataset?.meta.sourceDate, optimalSearchComplete: result?.complete, preferences: config.preferences, blocks: config.blocks, metrics: grade.metrics, courses: grade.sections.map((section) => ({ code: courses.find((course) => course.sections.some((item) => item.id === section.id))?.code, ...section })) }, null, 2)
    const url = URL.createObjectURL(new Blob([file], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = `grade-${period?.label}.json`; link.click(); URL.revokeObjectURL(url)
  }

  if (dataError) return <main className="loading-page"><Icon name="info" size={36} /><h1>Não conseguimos carregar a oferta</h1><p>Confira sua conexão e tente novamente.</p><button className="primary" onClick={() => location.reload()}>Tentar novamente</button></main>
  if (!dataset || !period) return <main className="loading-page"><div className="spinner" /><h1>Preparando sua semana</h1><p>Carregando a oferta de disciplinas…</p></main>

  const days = grade ? gradeDays(grade) : new Set<number>()
  const best = result?.grades[0]
  // O que muda numa alternativa em relação à mais alinhada, em linguagem de gente.
  function differences(index: number): string {
    const item = result!.grades[index]
    if (!best || index === 0) return 'Melhor pelos seus critérios'
    const notes: string[] = []
    const dayDiff = item.metrics.days - best.metrics.days
    if (dayDiff) notes.push(`${plural(Math.abs(dayDiff), 'dia', 'dias')} a ${dayDiff > 0 ? 'mais' : 'menos'}`)
    const gapDiff = item.metrics.gapMinutes - best.metrics.gapMinutes
    if (gapDiff) notes.push(`${gapDiff > 0 ? '+' : '−'}${duration(Math.abs(gapDiff))} de intervalo`)
    if (item.metrics.earliest !== best.metrics.earliest) notes.push(`começa ${time(item.metrics.earliest)}`)
    if (item.metrics.latest !== best.metrics.latest) notes.push(`termina ${time(item.metrics.latest)}`)
    return notes.length ? notes.slice(0, 2).join(' · ') : 'Mesmos números, outras turmas'
  }
  const closeDialog = () => { setDetails(null); setSourceOpen(false) }

  return <>
    <header className="app-header">
      <a className="brand" href={import.meta.env.BASE_URL} aria-label="GradeLIA, início"><span className="brand-mark"><Icon name="calendar" size={21} /></span>Grade<span>LIA</span></a>
      <nav className="view-switch" aria-label="Seções do GradeLIA">
        <button aria-pressed={view === 'planner'} onClick={() => setView('planner')}><Icon name="calendar" size={16} />Montar grade</button>
        <button aria-pressed={view === 'progress'} onClick={() => setView('progress')}><Icon name="cap" size={16} />Meu progresso</button>
      </nav>
      <div className="header-actions">
        <button className="icon-button header-icon" onClick={() => setWelcomeOpen(true)} aria-label="Como funciona" title="Como funciona"><Icon name="help" size={19} /></button>
        <button className="icon-button header-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'} title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={19} /></button>
        <button className="text-button source-button" onClick={() => setSourceOpen(true)}><Icon name="info" /><span>Sobre os dados</span></button>
      </div>
    </header>
    {view === 'progress' ? <Progress offering={dataset} periodId={config.period} onPeriod={changePeriod} onSend={sendFromProgress} /> : <main className="app-layout">
      <div className="page-title">
        <div><h1>{grade ? 'Encontramos seu encaixe' : 'Monte sua grade sem choques'}</h1><p>{grade ? 'Uma turma por disciplina, com todos os encontros no calendário. Clique numa aula para ver os detalhes.' : 'Escolha as disciplinas, bloqueie seus compromissos e compare as grades possíveis.'}</p></div>
        <span className="period-badge"><Icon name="calendar" size={15} />Oferta {period.label} · {period.updatedAt ? `atualizada em ${stamp(period.updatedAt)}` : 'histórica'}</span>
      </div>
      <aside className="planner">
        <label className="period-field"><span>Período da oferta</span><select value={config.period} onChange={(event) => changePeriod(event.target.value)}>{dataset.periods.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <div aria-live="polite">{periodNote && <p className="period-note"><Icon name="info" size={16} /><span>{periodNote}</span></p>}</div>
        <div className="planner-tabs" role="tablist" aria-label="Configurar grade">
          <button role="tab" id="tab-courses" aria-selected={tab === 'courses'} aria-controls="planner-panel" onClick={() => setTab('courses')}><Icon name="calendar" size={16} />Disciplinas{config.selected.length > 0 && <span className="tab-count">{config.selected.length}</span>}</button>
          <button role="tab" id="tab-blocks" aria-selected={tab === 'blocks'} aria-controls="planner-panel" onClick={() => setTab('blocks')}><Icon name="lock" size={16} />Bloqueios{config.blocks.length > 0 && <span className="tab-count">{config.blocks.length}</span>}</button>
          <button role="tab" id="tab-preferences" aria-selected={tab === 'preferences'} aria-controls="planner-panel" onClick={() => setTab('preferences')}><Icon name="sliders" size={16} />Preferências</button>
        </div>
        <div className="planner-content" id="planner-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} key={tab}>
          {tab === 'courses' && <>
            <label className="search-field"><Icon name="search" /><input value={query} onChange={(event) => search(event.target.value)} onKeyDown={searchKey} placeholder="Nome ou código da disciplina" autoComplete="off" enterKeyHint="done" role="combobox" aria-label="Buscar disciplina" aria-autocomplete="list" aria-expanded={shown.length > 0} aria-controls="search-options" aria-activedescendant={shown.length ? `search-option-${highlighted}` : undefined} /></label>
            {query.trim() && <div className="search-results"><div className="search-caption" aria-live="polite">{searchCaption}</div><div id="search-options" role="listbox" aria-label="Disciplinas encontradas">{shown.map((course, index) => <button key={course.code} id={`search-option-${index}`} role="option" aria-selected={index === highlighted} className="search-result" onClick={() => addCourse(course)}><span><strong>{course.code}</strong><span>{course.name}</span><small>{plural(course.sections.length, 'turma', 'turmas')}</small></span><Icon name="plus" /></button>)}</div>{shown.length < matches.length && !full && <p className="small-muted">Refine a busca para ver as demais disciplinas.</p>}</div>}
            <div className="section-label"><span>Suas disciplinas <b>{courses.length}</b></span>{courses.length > 0 && <button className="text-button" onClick={() => update({ ...config, selected: [], locks: {} })}>Limpar</button>}</div>
            {!courses.length ? <div className="selection-empty"><Icon name="plus" size={24} /><p>Adicione sua primeira disciplina</p><small>Busque por nome ou código, como INF1383.</small></div> : <div className="selected-list">{courses.map((course, index) => <article className="selected-course" key={course.code}>
              <div className="course-heading"><span className={`course-dot color-${COLORS[index % COLORS.length]}`} /><strong>{course.code}</strong><span className="credits-tag">{course.sections[0].credits} créd.</span><button className="icon-button remove-course" aria-label={`Remover ${course.code}`} onClick={() => removeCourse(course.code)}><Icon name="close" size={16} /></button></div>
              <p>{course.name}</p>
              <label className="section-selector"><Icon name={config.locks[course.code] ? 'lock' : 'sliders'} size={14} /><select aria-label={`Turma de ${course.code}`} value={config.locks[course.code] || ''} onChange={(event) => update({ ...config, locks: { ...config.locks, [course.code]: event.target.value } })}><option value="">Qualquer turma · {plural(course.sections.length, 'opção', 'opções')}</option>{course.sections.map((section) => <option key={section.id} value={section.id}>{section.label} · {sectionTimes(section)}{seatTotal(section) !== null && ` · ${plural(seatTotal(section)!, 'vaga', 'vagas')}`}</option>)}</select></label>
            </article>)}</div>}
            <div className="tip"><Icon name="info" size={16} /><p>Uma disciplina inclui todos os encontros da turma. Você também pode fixar uma turma específica.</p></div>
          </>}
          {tab === 'blocks' && <>
            <h2 className="panel-heading">Quando você não pode?</h2><p className="panel-description">Reserve seu estágio, trabalho ou outros compromissos. Esses horários serão sempre respeitados.</p>
            <form className="block-form" onSubmit={addBlock}>
              <label>Dia<select name="day" value={blockDay} onChange={(event) => setBlockDay(event.target.value)}><option value="weekdays">Segunda a sexta</option>{DAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
              <div className="time-inputs"><label>Das<input name="start" aria-label="Início do bloqueio" type="time" required defaultValue="13:00" /></label><span>até</span><label>Às<input name="end" aria-label="Fim do bloqueio" type="time" required defaultValue="18:00" /></label></div>
              <label><span>Nome <span className="optional">opcional</span></span><input name="label" value={blockLabel} onChange={(event) => setBlockLabel(event.target.value)} maxLength={40} placeholder="Ex.: estágio" /></label>
              <button className="secondary" type="submit"><Icon name="plus" />Adicionar bloqueio</button>
            </form>
            <div className="section-label"><span>Horários bloqueados</span>{config.blocks.length > 0 && <button className="text-button" onClick={() => update({ ...config, blocks: [] }, true)}>Limpar</button>}</div>
            <div className="block-list">{config.blocks.length ? config.blocks.map((block) => <div className="block-item" key={block.id}><Icon name="lock" size={16} /><div><strong>{block.label}</strong><span>{SHORT_DAYS[block.day]} · {time(block.start)}–{time(block.end)}</span></div><button className="icon-button" aria-label={`Remover bloqueio ${SHORT_DAYS[block.day]} ${time(block.start)} ${block.label}`} onClick={() => update({ ...config, blocks: config.blocks.filter((item) => item.id !== block.id) }, true)}><Icon name="close" size={16} /></button></div>) : <p className="small-muted">Você ainda não adicionou bloqueios.</p>}</div>
          </>}
          {tab === 'preferences' && <>
            <h2 className="panel-heading">O que faz uma boa semana?</h2><p className="panel-description">Escolha uma prioridade ou ajuste os pesos. Preferências ordenam apenas grades sem choque.</p>
            <div className="presets" role="group" aria-label="Prioridade">{PRESETS.map((item) => <button className={preset?.id === item.id ? 'preset active-preset' : 'preset'} key={item.id} aria-pressed={preset?.id === item.id} onClick={() => update({ ...config, preferences: item.preferences }, true)}>{preset?.id === item.id && <Icon name="check" size={15} />}<span>{item.label}</span></button>)}</div>
            <p className="preset-description">{preset?.description ?? 'Preferências personalizadas. Ajuste a importância de cada critério.'}</p>
            <div className="section-label"><span>Ajuste fino</span><span className="custom-tag">{preset ? 'Perfil pronto' : 'Personalizado'}</span></div>
            <label className="start-mode">Primeira aula do dia<select value={config.preferences.startMode} onChange={(event) => update({ ...config, preferences: { ...config.preferences, startMode: event.target.value as Preferences['startMode'] } }, true)}><option value="neutral">Sem preferência</option><option value="early">Começar mais cedo</option><option value="late">Começar mais tarde</option></select></label>
            {(['gaps', 'days', 'start', 'finish'] as const).map((key) => <label className="weight-field" key={key}><span>{({ gaps: 'Menos intervalos', days: 'Menos dias no campus', start: 'Horário da primeira aula', finish: 'Terminar mais cedo' })[key]}<b>{key === 'start' && config.preferences.startMode === 'neutral' ? '—' : config.preferences[key]}</b></span><input type="range" min="0" max="5" step="1" disabled={key === 'start' && config.preferences.startMode === 'neutral'} value={config.preferences[key]} onChange={(event) => update({ ...config, preferences: { ...config.preferences, [key]: Number(event.target.value) } }, true)} /><small><span>Sem importância</span><span>Muito importante</span></small></label>)}
            <details className="method-details"><summary>Como comparamos as grades?</summary><p>A pontuação soma horas de intervalo, dias no campus e a média diária do início e do fim das aulas, multiplicados pelos pesos. Menor pontuação é melhor. Para começar tarde, usamos o tempo entre a primeira aula e meia-noite. Em empate, priorizamos menos intervalos e menos dias. O tempo antes da primeira e depois da última aula não conta como intervalo.</p></details>
          </>}
        </div>
        <div className="planner-footer"><button className="primary generate-button" disabled={!courses.length || busy} onClick={() => run()}>{busy ? <><span className="button-spinner" />Buscando combinações…</> : <><Icon name={stale ? 'refresh' : 'spark'} />{stale ? 'Atualizar grades' : 'Gerar minhas grades'}<Icon name="arrow" /></>}</button><span className="saved-hint">Escolhas salvas neste navegador</span></div>
      </aside>
      <section className="workspace" ref={workspace}>
        <div aria-live="polite" className="announcements">
          {notice && <div className="notice"><Icon name="info" /><span>{notice}</span></div>}
          {result && !result.grades.length && <div className="no-solution"><div><Icon name="info" /><h3>{result.complete ? 'Não há um encaixe com essas escolhas' : 'A busca precisa de uma seleção menor'}</h3></div>{result.issues.map((issue) => <p key={issue}>{issue}</p>)}{config.blocks.length > 0 && <button className="text-button" onClick={() => setTab('blocks')}>Revisar meus bloqueios <Icon name="arrow" size={14} /></button>}</div>}
          {grade && result && stale && <div className="result-status stale-status"><Icon name="refresh" size={16} /><span>Você mudou bloqueios ou preferências. Estas grades ainda são as anteriores.</span><button className="secondary" onClick={() => run()}>Atualizar grades</button></div>}
          {grade && result && !stale && <div className={`result-status ${result.complete ? '' : 'limited-status'}`}><Icon name={result.complete ? 'check' : 'info'} size={16} /><span>{result.complete ? `Busca concluída · ${plural(result.feasibleCount, 'combinação válida', 'combinações válidas')}` : `Busca limitada · ${plural(result.feasibleCount, 'combinação válida encontrada', 'combinações válidas encontradas')}`}</span><small>{result.complete ? result.feasibleCount === 1 ? 'A única possível com essas escolhas' : 'Ordenadas pelos seus critérios' : 'O melhor resultado global ainda não foi comprovado'}</small></div>}
        </div>
        {grade && <div className="metrics" key={grade.signature}>
          <div><span className="metric-icon"><Icon name="calendar" /></span><div><strong>{plural(grade.metrics.days, 'dia', 'dias')}</strong><span>no campus</span></div></div>
          <div><span className="metric-icon"><Icon name="clock" /></span><div><strong>{grade.metrics.gapMinutes ? duration(grade.metrics.gapMinutes) : 'Nenhum'}</strong><span>intervalo na semana</span></div></div>
          <div><span className="metric-icon"><Icon name="spark" /></span><div><strong>{plural(grade.metrics.credits, 'crédito', 'créditos')}</strong><span>{plural(courses.length, 'disciplina', 'disciplinas')}</span></div></div>
          <div><span className="metric-icon"><Icon name="clock" /></span><div><strong>{time(grade.metrics.earliest)}–{time(grade.metrics.latest)}</strong><span>primeira e última aula</span></div></div>
        </div>}
        {result && result.grades.length > 0 && <div className="alternatives"><div className="alternatives-title"><h2>Explore os encaixes</h2><span>{plural(result.grades.length, 'grade possível', 'grades com horários diferentes')}</span></div><div className="alternative-cards">{result.grades.map((item, index) => <button key={item.signature} className={`alternative ${active === index ? 'chosen-alternative' : ''}`} onClick={() => setActive(index)} aria-pressed={active === index} title={`Pontuação ${item.cost.toFixed(1)} (menor é melhor)`}><span className="alternative-head"><strong>{index === 0 ? 'Mais alinhada' : `Alternativa ${index + 1}`}</strong>{active === index && <Icon name="check" size={15} />}</span><WeekStrip days={gradeDays(item)} /><span className="alternative-times">{time(item.metrics.earliest)}–{time(item.metrics.latest)} · {item.metrics.gapMinutes ? `${duration(item.metrics.gapMinutes)} de intervalo` : 'sem intervalos'}</span><small>{differences(index)}</small></button>)}</div></div>}
        <div className="calendar-card">
          <div className="calendar-toolbar"><h2><Icon name="calendar" />Grade semanal{grade && <span className="calendar-days">{plural(days.size, 'dia', 'dias')} de aula</span>}</h2><div>{grade ? <><button className="text-button" onClick={() => window.print()} title="Imprimir"><Icon name="print" size={16} /><span className="tool-label">Imprimir</span></button><button className="text-button" onClick={saveGrade} title="Salvar grade (JSON)"><Icon name="download" size={16} /><span className="tool-label">Salvar grade</span></button></> : <span className="calendar-hint">Cada bloco é um encontro</span>}</div></div>
          <div className="calendar-container"><Calendar grade={grade} courses={courses} blocks={config.blocks} onSection={(section, course) => setDetails({ section, course })} />
            {!grade && !busy && !result && !config.blocks.length && <div className="calendar-empty"><div className="empty-calendar-icon"><Icon name="calendar" size={28} /></div><h3>Sua próxima semana começa aqui</h3><p>Adicione disciplinas e bloqueios para encontrar uma grade que faça sentido para você.</p><button className="secondary" onClick={example}>Experimentar um exemplo <Icon name="arrow" size={16} /></button><small>Disciplinas reais da oferta {period.label}</small></div>}
            {busy && <div className="calendar-busy"><div className="spinner" /><strong>Encontrando os melhores encaixes</strong><span>Testando turmas e respeitando seus bloqueios…</span></div>}
          </div>
          <div className="calendar-footer"><div className="legend"><span className="legend-class" /> Aula<span className="legend-block" /> Horário bloqueado</div><span>{grade ? 'Clique em uma aula para ver os detalhes' : 'Sua grade aparecerá aqui'}{(days.has(5) || config.blocks.some((block) => block.day === 5)) && <span className="mobile-scroll-note"> · Deslize para ver o sábado</span>}</span></div>
        </div>
        <footer className="workspace-footer"><span>Feito para o LIA Impact Lab · PUC-Rio</span><button className="text-button" onClick={() => setSourceOpen(true)}>{period.updatedAt ? 'Dados do microhorário, sem integração de matrícula' : 'Oferta histórica, sem integração de matrícula'} <Icon name="info" size={14} /></button></footer>
      </section>
    </main>}
    <dialog ref={dialog} className="detail-dialog" aria-label={details ? `Detalhes de ${details.course.code}` : 'Sobre os dados'} onCancel={closeDialog} onClick={(event) => { if (event.target === dialog.current) closeDialog() }}><button className="icon-button dialog-close" aria-label="Fechar" onClick={closeDialog}><Icon name="close" /></button>
      {details && <><span className="eyebrow">{details.course.code} · Oferta {period.label}</span><h2>{details.course.name}</h2><div className="detail-tags"><span>Turma {details.section.label}</span><span>{plural(details.section.credits, 'crédito', 'créditos')}</span></div><h3>Todos os encontros desta turma</h3><ul className="meeting-list">{details.section.slots.map((slot) => <li key={`${slot.day}/${slot.start}`}><span>{DAYS[slot.day]}</span><strong>{time(slot.start)}–{time(slot.end)}</strong></li>)}</ul>{details.section.seats && <><h3>Vagas oferecidas por destino</h3><ul className="meeting-list">{details.section.seats.map(([target, seats]) => <li key={target}><span>{target === 'QQC' ? 'QQC · qualquer curso' : target === 'CCI' ? 'CCI · intercâmbio' : target || 'Sem bloqueio'}</span><strong>{seats}</strong></li>)}</ul><p className="small-muted">Total oferecido pela PUC, não quantas ainda estão livres. Na matrícula, cada vaga só vale para o curso ou habilitação de destino.</p></>}<p className="small-muted">A escolha da turma inclui todos esses encontros. {period.updatedAt ? <>Professor e sala: veja no <a href={MICROHORARIO} target="_blank" rel="noreferrer">microhorário</a>.</> : 'Nomes de professores e salas não são exibidos porque a base do case usa identificadores anônimos.'}</p>{!details.course.catalogMatched && <p className="small-muted">Nome abreviado da oferta: esta disciplina não está no catálogo complementar.</p>}</>}
      {sourceOpen && <><span className="eyebrow">Dados e limites</span><h2>Uma oferta real.<br />Um recorte transparente.</h2>
        {period.updatedAt && period.skipped ? <><p>A oferta {period.label} vem do microhorário da PUC-Rio, consultado automaticamente várias vezes ao dia. Última atualização informada pela PUC: <strong>{stamp(period.updatedAt)}</strong>. Os horários podem mudar: confira no microhorário antes da matrícula.</p>
          <div className="source-stats"><div><strong>{period.courses.length.toLocaleString('pt-BR')}</strong><span>disciplinas</span></div><div><strong>{period.courses.reduce((sum, course) => sum + course.sections.length, 0).toLocaleString('pt-BR')}</strong><span>turmas com horário</span></div></div>
          <p>Ficam de fora da busca {period.skipped.withoutSchedule.toLocaleString('pt-BR')} turmas sem horário fixo (estágio, orientação, TCC){period.skipped.conflicting + period.skipped.unread > 0 && ` e ${period.skipped.conflicting + period.skipped.unread} com horário inconsistente`}. As vagas são o total oferecido por destino, não quantas ainda estão livres.</p></>
          : <><p>A oferta {period.label} vem dos CSVs oficiais do Case 3 do LIA Impact Lab, extraídos em 17/08/2026. É histórica e não representa a matrícula atual.</p><div className="source-stats"><div><strong>{dataset.meta.rawRows.toLocaleString('pt-BR')}</strong><span>linhas de origem</span></div><div><strong>{dataset.meta.logicalSlots.toLocaleString('pt-BR')}</strong><span>blocos distintos</span></div></div><p>Linhas repetidas de horário foram agrupadas. {dataset.meta.excluded.length} turmas com encontros internos sobrepostos foram excluídas da busca. O período escolhido contém {period.courses.length.toLocaleString('pt-BR')} disciplinas com turmas utilizáveis.</p></>}
        <p>Não verificamos histórico do aluno, vagas livres ou elegibilidade para matrícula. A turma é escolhida sempre por inteiro.</p>
        <a className="source-link" href={period.updatedAt ? MICROHORARIO : dataset.meta.sourceUrl} target="_blank" rel="noreferrer">{period.updatedAt ? 'Abrir o microhorário' : 'Ver repositório oficial dos dados'} <Icon name="arrow" size={16} /></a></>}
    </dialog>
    <Welcome open={welcomeOpen} onClose={(goTo) => { setWelcomeOpen(false); if (goTo === 'progress') { setView('progress'); window.scrollTo({ top: 0 }) } }} />
  </>
}

export default App
