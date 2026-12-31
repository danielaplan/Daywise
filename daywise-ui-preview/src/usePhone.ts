import { useSyncExternalStore } from 'react'

const phone = window.matchMedia('(max-width: 767px), (max-width: 932px) and (max-height: 500px)')
function subscribe(change: () => void) {
  phone.addEventListener('change', change)
  return () => phone.removeEventListener('change', change)
}
export function usePhone() {
  return useSyncExternalStore(subscribe, () => phone.matches)
}

const portrait = window.matchMedia('(orientation: portrait) and (max-width: 1024px)')
function subscribePortrait(change: () => void) {
  portrait.addEventListener('change', change)
  return () => portrait.removeEventListener('change', change)
}
export function useCompactPortrait() {
  return useSyncExternalStore(subscribePortrait, () => portrait.matches)
}
