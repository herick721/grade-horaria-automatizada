import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui.tsx'
import { WELCOME_KEY } from './theme.ts'

const PROGRESS_KEY = 'gradelia.progress.v1'
const REPO_URL = 'https://github.com/herick721/grade-horaria-automatizada'

/** Guarda o curso escolhido para a aba Meu Progresso e avisa a aba, se ela já estiver aberta. */
function chooseProgram(id: string) {
  try {
    const previous = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null')
    const keep = previous && previous.program === id
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ completed: [], extraCredits: 0, assumeLevels: true, ...previous, program: id, curriculum: keep ? previous.curriculum : '' }))
  } catch { /* sem armazenamento: a aba começa no primeiro curso */ }
  window.dispatchEvent(new CustomEvent('gradelia:program', { detail: id }))
}

/** Apresentação de primeira visita: como funciona, qual o curso e o que fazemos (e não fazemos) com os dados. */
export function Welcome({ open, onClose }: { open: boolean; onClose: (goTo?: 'progress') => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState(0)
  const [programs, setPrograms] = useState<{ id: string; name: string }[]>([])
  const [program, setProgram] = useState('')

  useEffect(() => {
    if (!open) { dialog.current?.close(); return }
    dialog.current?.showModal()
    if (programs.length) return
    const controller = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/progress.json`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((raw: { curriculos?: { cursos?: { id: string; nome: string }[] } } | null) => setPrograms((raw?.curriculos?.cursos ?? []).map((item) => ({ id: item.id, name: item.nome })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))))
      .catch(() => { /* sem a lista, o passo do curso só sugere escolher depois */ })
    return () => controller.abort()
  }, [open, programs.length])

  function finish(goTo?: 'progress') {
    try { localStorage.setItem(WELCOME_KEY, 'seen') } catch { /* mostra de novo na próxima visita */ }
    if (program) chooseProgram(program)
    setStep(0)
    onClose(goTo)
  }

  const steps = [
    <>
      <span className="welcome-icon"><Icon name="spark" size={26} /></span>
      <h2 id="welcome-title">Boas-vindas ao GradeLIA</h2>
      <p className="welcome-lead">Um planejador de horários para quem estuda na PUC-Rio. Funciona assim:</p>
      <ol className="welcome-list">
        <li><Icon name="cap" /><span><strong>Meu progresso</strong>Marque o que você já cursou e veja o que está liberado no seu currículo.</span></li>
        <li><Icon name="calendar" /><span><strong>Montar grade</strong>Escolha as disciplinas e compare grades sem choque de horário.</span></li>
        <li><Icon name="sliders" /><span><strong>Do seu jeito</strong>Bloqueie compromissos e diga o que importa: menos dias, começar mais tarde…</span></li>
      </ol>
    </>,
    <>
      <span className="welcome-icon"><Icon name="cap" size={26} /></span>
      <h2 id="welcome-title">Qual é o seu curso?</h2>
      <p className="welcome-lead">Assim a aba Meu progresso já abre no seu currículo. Por enquanto temos os cursos do CTC.</p>
      <label className="welcome-field"><span>Curso</span>
        <select value={program} onChange={(event) => setProgram(event.target.value)}>
          <option value="">Prefiro escolher depois</option>
          {programs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <p className="welcome-note">Dá para trocar a qualquer momento em Meu progresso.</p>
    </>,
    <>
      <span className="welcome-icon"><Icon name="shield" size={26} /></span>
      <h2 id="welcome-title">Seus dados ficam com você</h2>
      <ul className="welcome-list">
        <li><Icon name="lock" /><span><strong>Sem cadastro e sem rastreamento</strong>O que você marca fica salvo só neste navegador. Nada é enviado para nenhum servidor.</span></li>
        <li><Icon name="info" /><span><strong>Dados públicos</strong>Oferta do LIA Impact Lab e ementas da PUC-Rio. Confira no SAU antes da matrícula.</span></li>
        <li><Icon name="code" /><span><strong>Código aberto</strong><a href={REPO_URL} target="_blank" rel="noreferrer">Conheça o repositório no GitHub <Icon name="external" size={13} /></a></span></li>
      </ul>
    </>,
  ]
  const last = step === steps.length - 1

  return <dialog ref={dialog} className="detail-dialog welcome-dialog" aria-labelledby="welcome-title" onCancel={(event) => { event.preventDefault(); finish() }}>
    <button className="icon-button dialog-close" aria-label="Fechar apresentação" onClick={() => finish()}><Icon name="close" /></button>
    <div className="welcome-step" key={step}>{steps[step]}</div>
    <div className="welcome-footer">
      <span className="welcome-dots" aria-label={`Passo ${step + 1} de ${steps.length}`}>{steps.map((_, index) => <span key={index} className={index === step ? 'on' : ''} />)}</span>
      <div>
        {step > 0 ? <button className="ghost-button" onClick={() => setStep(step - 1)}><Icon name="back" size={16} />Voltar</button> : <button className="ghost-button" onClick={() => finish()}>Pular</button>}
        {last
          ? <button className="primary" onClick={() => finish(program ? 'progress' : undefined)}>{program ? 'Ver meu progresso' : 'Começar'}<Icon name="arrow" size={16} /></button>
          : <button className="primary" autoFocus onClick={() => setStep(step + 1)}>Próximo<Icon name="arrow" size={16} /></button>}
      </div>
    </div>
  </dialog>
}
