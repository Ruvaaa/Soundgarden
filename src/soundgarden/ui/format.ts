import type { Rgb } from '../types';

export function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '0:00';
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function rgbCss(c: Rgb, alpha = 1): string {
  const r = Math.round(c[0] * 255);
  const g = Math.round(c[1] * 255);
  const b = Math.round(c[2] * 255);
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Plain-language name for a hue angle (degrees), used when describing the generated colour. */
export function hueName(h: number): string {
  const d = ((h % 360) + 360) % 360;
  if (d < 20 || d >= 350) return 'rose';
  if (d < 50) return 'amber';
  if (d < 90) return 'gold';
  if (d < 135) return 'lime';
  if (d < 175) return 'green';
  if (d < 215) return 'teal';
  if (d < 255) return 'blue';
  if (d < 295) return 'violet';
  return 'magenta';
}

/** Fill percentage for a range input's track. */
export function rangeFill(value: number, min: number, max: number): string {
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return `${Math.max(0, Math.min(100, p))}%`;
}
