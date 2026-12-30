import type { ReactNode } from 'react'
import AnimatedClock from './AnimatedClock'
import { formatCountdown } from '../lib/focusDuration'
import './FocusClock.css'

type FocusClockProps = {
  remaining: number
  total: number
  expanded?: boolean
  children?: ReactNode
}

export default function FocusClock({remaining, total, expanded, children}: FocusClockProps) {
  const progress = total > 0 ? Math.min(100, Math.max(0, 100 * remaining / total)) : 0
  return (
    <div className={expanded ? 'df-ring' : 'focus-clock'}>
      <svg className="focus-dial" viewBox="0 0 160 160" aria-hidden="true" focusable="false">
        <circle cx="80" cy="80" r="69" strokeWidth="8" fill="none" />
        <circle className="lit" cx="80" cy="80" r="69" strokeWidth="8" fill="none"
          transform="rotate(-90 80 80)" pathLength="100" strokeLinecap="round"
          strokeDasharray={`${progress} 100`} opacity={progress ? 1 : 0} />
      </svg>
      <div className={expanded ? 'df-clock-content' : undefined}>
        {children ?? (
          <div className={expanded ? 'df-clock' : undefined} role="timer" aria-label="Focus time remaining">
            <AnimatedClock value={formatCountdown(remaining)} />
          </div>
        )}
      </div>
    </div>
  )
}
