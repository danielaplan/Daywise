import { createContext, useContext, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'

export type Appearance = 'light' | 'dark' | 'system'
const key = 'daywise.appearance'
const query = '(prefers-color-scheme: dark)'
function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(key)
    if (value === 'light' || value === 'dark') return value
  } catch { /* Use system when storage is unavailable. */ }
  return 'system'
}
const AppearanceContext = createContext<{ appearance: Appearance; setAppearance: (value: Appearance) => void; persistent: boolean } | null>(null)
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, update] = useState(readAppearance)
  const [persistent, setPersistent] = useState(true)
  useLayoutEffect(() => {
    const media = window.matchMedia(query)
    const apply = () => {
      const dark = appearance === 'dark' || (appearance === 'system' && media.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#101D18' : '#F8F8F3')
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [appearance])
  function setAppearance(value: Appearance) {
    update(value)
    try { localStorage.setItem(key, value); setPersistent(true) }
    catch { setPersistent(false) }
  }
  return <AppearanceContext.Provider value={{ appearance, setAppearance, persistent }}>{children}</AppearanceContext.Provider>
}
export function useAppearance() {
  const context = useContext(AppearanceContext)
  if (!context) throw new Error('AppearanceProvider is missing')
  return context
}
