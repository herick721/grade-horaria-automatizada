import type { CSSProperties } from 'react'
import type { Block, Course, Grade, Section } from './types.ts'
import { COLORS, DAYS, SHORT_DAYS, time } from './format.ts'
type IconName = 'calendar' | 'search' | 'plus' | 'close' | 'clock' | 'spark' | 'lock' | 'arrow' | 'print' | 'download' | 'check' | 'info' | 'sliders' | 'chevron' | 'cap' | 'unlock' | 'external' | 'sun' | 'moon' | 'help' | 'refresh' | 'shield' | 'code' | 'back'
const paths: Record<IconName, string> = {
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 10h1m6 0h1m-8 4h1m6 0h1',
  search: 'm21 21-5-5M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z',
  plus: 'M12 5v14M5 12h14', close: 'm6 6 12 12M6 18 18 6',
  clock: 'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  spark: 'm12 3 2.7 6.3L21 12l-6.3 2.7L12 21l-2.7-6.3L3 12l6.3-2.7L12 3z',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm6 5v3',
  arrow: 'M4 12h16m-6-6 6 6-6 6', print: 'M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v8H7v-8zm10-3h.01',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', check: 'm5 12 4 4L19 6',
  info: 'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  sliders: 'M4 7h5m5 0h6M4 17h10m5 0h1M9 4v6m5 4v6', chevron: 'm9 5 7 7-7 7',
  cap: 'M22 10 12 5 2 10l10 5 10-5zM6 12v5c3 2 9 2 12 0v-5M22 10v6',
  unlock: 'M7 10V7a5 5 0 0 1 9.6-2M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm6 5v3',
  external: 'M14 4h6v6m0-6-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z',
  help: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5m.1 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.5L4 8m0-5v5h5M4 13a8 8 0 0 0 14.6 4.5L20 16m0 5v-5h-5',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3zm-3 9 2 2 4-4',
  code: 'm8 8-4 4 4 4m8-8 4 4-4 4m-2-12-4 16',
  back: 'M20 12H4m6-6-6 6 6 6',
}
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

/** Faixa "S T Q Q S S" com os dias de aula destacados, usada nos cartões de alternativas. */
export function WeekStrip({ days }: { days: Set<number> }) {
  return <span className="week-strip" aria-label={`Aulas em: ${[...days].sort().map((day) => DAYS[day]).join(', ')}`}>
    {SHORT_DAYS.map((day, index) => (index < 5 || days.has(5)) && <span key={day} className={days.has(index) ? 'on' : ''} aria-hidden="true">{day.charAt(0)}</span>)}
  </span>
}

export function Calendar({ grade, courses, blocks, onSection }: { grade?: Grade; courses: Course[]; blocks: Block[]; onSection: (section: Section, course: Course) => void }) {
  const slots = [...(grade?.sections.flatMap((section) => section.slots) ?? []), ...blocks]
  const start = Math.min(420, ...slots.map((slot) => Math.floor(slot.start / 60) * 60))
  const end = Math.max(1140, ...slots.map((slot) => Math.ceil(slot.end / 60) * 60))
  const hours = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60)
  // O sábado só aparece quando há aula ou bloqueio nele: sobra largura para os outros dias.
  const days = DAYS.map((day, index) => ({ day, index })).filter(({ index }) => index < 5 || slots.some((slot) => slot.day === 5))
  const position = (from: number, until: number): CSSProperties => ({ top: `${(from - start) / (end - start) * 100}%`, height: `${(until - from) / (end - start) * 100}%` })
  return <div className="calendar-scroll" tabIndex={0} aria-label="Grade semanal, role horizontalmente para ver todos os dias">
    <div className="calendar" style={{ '--hour-count': hours.length, '--day-count': days.length } as CSSProperties}>
      <div className="calendar-corner"><Icon name="clock" size={16} /></div>
      {days.map(({ day, index }) => <div className={`day-heading ${index === 5 ? 'weekend' : ''}`} key={day}><strong>{day}</strong><span>{SHORT_DAYS[index]}</span></div>)}
      <div className="time-axis">{hours.map((hour) => <div key={hour}>{time(hour)}</div>)}</div>
      {days.map(({ day, index: dayIndex }) => <div className={`day-column ${dayIndex === 5 ? 'weekend' : ''}`} key={day}>
        {blocks.filter((block) => block.day === dayIndex).map((block) => <div key={block.id} className="blocked-slot" style={position(block.start, block.end)} title={`${block.label || 'Indisponível'} · ${time(block.start)}–${time(block.end)}`}><span><Icon name="lock" size={12} /> {block.label || 'Bloqueado'}</span></div>)}
        {grade?.sections.flatMap((section) => {
          const course = courses.find((item) => item.sections.some((itemSection) => itemSection.id === section.id))
          if (!course) return []
          const color = COLORS[courses.indexOf(course) % COLORS.length]
          return section.slots.filter((slot) => slot.day === dayIndex).map((slot) => <button type="button" key={`${section.id}/${slot.start}`} className={`class-slot color-${color}${slot.end - slot.start < 90 ? ' short-slot' : ''}`} style={position(slot.start, slot.end)} onClick={() => onSection(section, course)} aria-label={`${course.code}, ${course.name}, turma ${section.label}, ${day}, ${time(slot.start)} a ${time(slot.end)}. Ver detalhes.`}>
            <span className="class-code">{course.code}<span>{section.label}</span></span>
            <strong>{course.name}</strong>
            <span className="class-time">{time(slot.start)}–{time(slot.end)}</span>
          </button>)
        })}
      </div>)}
    </div>
  </div>
}
