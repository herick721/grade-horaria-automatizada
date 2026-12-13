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

/** Dias da semana com aula em uma grade (0 = segunda … 5 = sábado). */
export function gradeDays(grade: Grade): Set<number> {
  return new Set(grade.sections.flatMap((section) => section.slots.map((slot) => slot.day)))
}
