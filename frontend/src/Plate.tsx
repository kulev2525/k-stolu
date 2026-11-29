import type { ReactNode } from "react";
import { elapsedClock } from "./timeText";

/** Тарелка ужина: блюдо занимает свою треть, в готовом ужине (full) — равную долю. */
export function DinnerPlate({
  colors,
  className,
  full = false,
  children,
}: {
  colors: number[];
  className: string;
  full?: boolean;
  children?: ReactNode;
}) {
  const shares = full ? colors.length : 3;
  return (
    <svg
      className={`dinner-plate ${className}`}
      viewBox="0 0 120 120"
      aria-hidden="true"
    >
      <circle className="plate-rim" cx="60" cy="60" r="57" />
      <circle className="plate-well" cx="60" cy="60" r="42" />
      {colors.map((color, index) => (
        <circle
          key={color}
          className={`plate-portion dish-tone-${color}`}
          cx="60"
          cy="60"
          r="18"
          pathLength={shares}
          transform={`rotate(${((full ? index : color - 1) * 360) / shares - 86} 60 60)`}
        />
      ))}
      {children}
    </svg>
  );
}

/** Таймер шага: ободок тарелки убывает вместе со временем. */
export function CountdownRing({
  seconds,
  total,
  label,
  tone,
  expired,
}: {
  seconds: number;
  total: number;
  label: string;
  tone: string;
  expired: boolean;
}) {
  const text = elapsedClock(seconds);
  const left = total > 0 ? Math.min(1, seconds / total) : 0;
  return (
    <div className={`countdown ${tone}${expired ? " is-expired" : ""}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="countdown-track" cx="60" cy="60" r="55" />
        <circle
          className="countdown-left"
          cx="60"
          cy="60"
          r="55"
          pathLength="1"
          strokeDashoffset={expired ? 0 : 1 - left}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="countdown-text">
        <span
          className={text.length > 5 ? "is-long" : undefined}
          role="timer"
          aria-label={label}
        >
          {text}
        </span>
        <span>{label}</span>
      </div>
    </div>
  );
}
