import { useState } from "react";
import "./AnimatedClock.css";

export default function AnimatedClock({ value }: { value: string }) {
  const [pair, setPair] = useState({ oldVal: value, newVal: value, tick: 0 });
  if (pair.newVal !== value) {
    setPair({ oldVal: pair.newVal, newVal: value, tick: pair.tick + 1 });
  }
  let stagger = 0;
  return (
    <span className="t-digit-group is-animating" key={pair.tick}>
      {pair.newVal.split("").map((ch, i) => {
        if (pair.oldVal[i] === ch) {
          return <span key={i} className="t-digit" data-same>{ch}</span>;
        }
        const st = stagger > 0 ? Math.min(stagger, 2) : 0;
        stagger++;
        return (
          <span key={i} className="t-digit-slot" data-stagger={st || undefined}>
            <span className="t-digit-old" aria-hidden="true">{pair.oldVal[i] ?? ""}</span>
            <span className="t-digit">{ch}</span>
          </span>
        );
      })}
    </span>
  );
}
