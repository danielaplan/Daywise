import type { ReactNode } from 'react'
import AnimatedClock from './AnimatedClock'
import { formatCountdown } from '../lib/focusDuration'
import './FocusClock.css'

type FocusClockProps = {
  remaining: number
  total?: number
  expanded?: boolean
  children?: ReactNode
}

export default function FocusClock({remaining, total = 0, expanded, children}: FocusClockProps) {
  const time = formatCountdown(remaining)
  return (
    <div className={expanded ? 'df-digital' : 'df-digital focus-clock'}>
      {children ?? (
        <div className="df-countdown" data-long={time.length > 5} role="timer" aria-label="Focus time remaining">
          <AnimatedClock value={time} />
          {total > 0 && (
            <div className="df-time-track" aria-hidden="true">
              <span style={{ transform: `scaleX(${Math.min(1, Math.max(0, remaining / total))})` }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
