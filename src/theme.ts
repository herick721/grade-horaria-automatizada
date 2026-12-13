import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'
const STORAGE_KEY = 'gradelia.theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

function saved(): Theme | null {
  try { const value = localStorage.getItem(STORAGE_KEY); return value === 'light' || value === 'dark' ? value : null } catch { return null }
}

/** Tema do site: segue o sistema até a pessoa escolher um pelo botão; a escolha fica salva neste navegador. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => saved() ?? (media().matches ? 'dark' : 'light'))
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', theme === 'dark' ? '#0e171c' : '#f4f6f8'))
  }, [theme])
  useEffect(() => {
    const query = media()
    const follow = (event: MediaQueryListEvent) => { if (!saved()) setTheme(event.matches ? 'dark' : 'light') }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* sem armazenamento, vale só nesta visita */ }
    setTheme(next)
  }
  return [theme, toggle]
}

/** Apresentação de primeira visita: aparece até a pessoa fechar ou concluir uma vez. */
export const WELCOME_KEY = 'gradelia.welcome.v1'
export function welcomeSeen(): boolean {
  try { return localStorage.getItem(WELCOME_KEY) === 'seen' } catch { return true }
}
