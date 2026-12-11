/**
 * The small moment when a task is ticked off. The logo's arc sweeps round the tick box, and its dot scatters
 * into the seven weekday colours and fades. Under a second, and switched off for people who ask for less motion.
 */
import type { CSSProperties } from 'react';
import type { Weekday } from '../domain/dates';

/** Angle, distance and size of each dot. Uneven on purpose, so it reads as a scatter and not a firework. */
const DOTS: [angle: number, reach: number, size: number][] = [
  [-98, 27, 5],
  [-44, 31, 4],
  [6, 25, 5],
  [58, 30, 4],
  [112, 26, 5],
  [164, 31, 4],
  [-150, 25, 5],
];

export function Cheer({ day }: { day: Weekday }) {
  return (
    <span className={`cheer day-${day}`} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <circle className="cheer-ring" cx="32" cy="32" r="17" pathLength="100" />
      </svg>
      {DOTS.map(([angle, reach, size], index) => (
        <i
          key={index}
          style={
            {
              '--a': `${angle}deg`,
              '--r': `${reach}px`,
              '--s': `${size}px`,
              '--c': `var(--d${index})`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
