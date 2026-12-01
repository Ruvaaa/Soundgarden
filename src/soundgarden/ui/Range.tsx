import type { ChangeEvent, CSSProperties } from 'react';
import { rangeFill } from './format';

interface RangeProps {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onChange: (value: number) => void;
  id?: string;
}

/** Controlled range input with a filled track. */
export function Range({ value, min, max, step, label, onChange, id }: RangeProps) {
  return (
    <input
      id={id}
      className="sg-range"
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      style={{ '--p': rangeFill(value, min, max) } as CSSProperties}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(Number(e.target.value))}
    />
  );
}
