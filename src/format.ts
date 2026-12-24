import type { Grade, Section } from './types.ts'

export const DAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
export const SHORT_DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const COLORS = ['teal', 'blue', 'violet', 'amber', 'rose', 'green', 'indigo', 'orange', 'cyan', 'pink', 'lime', 'slate']
export function time(value: number): string { return `${Math.floor(value / 60).toString().padStart(2, '0')}:${Math.round(value % 60).toString().padStart(2, '0')}` }
export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = minutes % 60
  return hours ? `${hours}h${rest ? ` ${rest}min` : ''}` : `${rest}min`
}
export function sectionTimes(section: Section): string {
  return section.slots.map((slot) => `${SHORT_DAYS[slot.day]} ${time(slot.start)}–${time(slot.end)}`).join(' · ')
}

/** Número com o substantivo no singular ou no plural: "1 opção", "1.332 opções". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`
}

/** Dias da semana com aula em uma grade (0 = segunda … 5 = sábado). */
export function gradeDays(grade: Grade): Set<number> {
  return new Set(grade.sections.flatMap((section) => section.slots.map((slot) => slot.day)))
}

/** Total de vagas oferecidas na turma, somando os destinos. */
export function seatTotal(section: Section): number | null {
  return section.seats ? section.seats.reduce((sum, [, seats]) => sum + seats, 0) : null
}
/** "2026-12-23T11:00" → "23/12 às 11:00", sem converter fuso (a PUC informa o horário de Brasília). */
export function stamp(value: string): string {
  const [date, clock] = value.split('T'), [, month, day] = date.split('-')
  return `${day}/${month} às ${clock}`
}
