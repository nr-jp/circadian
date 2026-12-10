/**
 * The brand's one shape: an arc for the day and a dot for tomorrow.
 * Colour is the weekday, length is how much of the day is done, weight is how loud it is.
 */
import { useId } from 'react';
import type { Weekday } from '../domain/dates';

const RADIUS = 42;
const START = 10;
const SPAN = 280;
const LENGTH = (2 * Math.PI * RADIUS * SPAN) / 360;

const point = (degrees: number) => {
  const radians = (degrees * Math.PI) / 180;
  return `${(60 + RADIUS * Math.cos(radians)).toFixed(1)} ${(60 + RADIUS * Math.sin(radians)).toFixed(1)}`;
};
const FULL_ARC = `M ${point(START)} A ${RADIUS} ${RADIUS} 0 1 1 ${point(START + SPAN)}`;

interface ArcProps {
  size: number;
  /** Which weekday's colours to wear. */
  day: Weekday;
  /** 0 to 1. A finished day is the logo. */
  progress?: number;
  weight?: number;
  /** Draw in the surrounding text colour instead of the day's colours. */
  mono?: boolean;
  /** Show the faint path the arc will travel. */
  track?: boolean;
  /** Read out to screen readers. Decorative when omitted. */
  label?: string;
  className?: string;
}

function useGradient(day: Weekday, mono?: boolean) {
  const id = `arc${useId().replace(/[^a-z0-9]/gi, '')}`;
  const from = `var(--d${day})`;
  const to = `var(--d${(day + 1) % 7})`;
  const defs = mono ? null : (
    <defs>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="20" y1="105" x2="100" y2="15">
        <stop offset="0.15" style={{ stopColor: from }} />
        <stop offset="1" style={{ stopColor: to }} />
      </linearGradient>
    </defs>
  );
  return {
    defs,
    stroke: mono ? 'currentColor' : `url(#${id})`,
    trackColor: mono ? 'currentColor' : from,
    dotColor: mono ? 'currentColor' : to,
  };
}

export function Arc({
  size,
  day,
  progress = 1,
  weight = 16,
  mono,
  track = true,
  label,
  className,
}: ArcProps) {
  const { defs, stroke, trackColor, dotColor } = useGradient(day, mono);
  const amount = Math.max(0, Math.min(1, progress));
  return (
    <svg
      className={`arc ${className ?? ''}`}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {defs}
      {track && amount < 1 && (
        <path
          d={FULL_ARC}
          fill="none"
          stroke={trackColor}
          strokeOpacity={0.26}
          strokeWidth={weight}
          strokeLinecap="round"
        />
      )}
      <path
        className="arc-line"
        d={FULL_ARC}
        fill="none"
        stroke={stroke}
        strokeWidth={weight}
        strokeLinecap="round"
        strokeDasharray={`${(LENGTH * amount).toFixed(1)} 400`}
        opacity={amount > 0 ? 1 : 0}
      />
      <circle cx="96.4" cy="39" r={Math.max(4.5, weight * 0.656)} fill={dotColor} />
    </svg>
  );
}

/** The dot runs ahead around the circle, the arc follows, they land as the logo, and it starts again. */
export function Loader({
  size,
  day,
  mono,
  label = 'Loading',
}: {
  size: number;
  day: Weekday;
  mono?: boolean;
  label?: string;
}) {
  const { defs, stroke, trackColor, dotColor } = useGradient(day, mono);
  return (
    <svg
      className="arc loader"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      role="img"
      aria-label={label}
    >
      {defs}
      <path
        d={FULL_ARC}
        fill="none"
        stroke={trackColor}
        strokeOpacity={0.22}
        strokeWidth="16"
        strokeLinecap="round"
      />
      <path
        className="loader-arc"
        d={FULL_ARC}
        fill="none"
        stroke={stroke}
        strokeWidth="16"
        strokeLinecap="round"
      />
      <g className="loader-dot">
        <circle cx="96.4" cy="39" r="10.5" fill={dotColor} />
      </g>
    </svg>
  );
}

export function Lockup({ day, size = 20 }: { day: Weekday; size?: number }) {
  return (
    <span className="lockup" style={{ fontSize: size }}>
      <Arc size={Math.round(size * 1.28)} day={day} label="Circadian" />
      <span aria-hidden="true">Circadian</span>
    </span>
  );
}
