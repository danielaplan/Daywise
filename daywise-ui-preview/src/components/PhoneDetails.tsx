import type { ReactNode } from 'react'
import { usePhone } from '../usePhone'

export function PhoneDetails({ label, children }: { label: string; children: ReactNode }) {
  const phone = usePhone()
  if (!phone) return <>{children}</>
  return <details className="phone-disclosure"><summary>{label}</summary>{children}</details>
}
