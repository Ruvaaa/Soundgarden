export type IconName = 'demo' | 'file' | 'mic' | 'tab' | 'system' | 'play' | 'pause' | 'expand' | 'close' | 'sliders' | 'volume';

const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Small inline icon set (no icon library needed). */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="sg-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      {shape(name)}
    </svg>
  );
}

function shape(name: IconName) {
  switch (name) {
    case 'demo':
      return (
        <>
          <path {...common} d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z" />
          <path d="M18.5 15.5c.2 1.7.8 2.3 2.5 2.5-1.7.2-2.3.8-2.5 2.5-.2-1.7-.8-2.3-2.5-2.5 1.7-.2 2.3-.8 2.5-2.5Z" fill="currentColor" />
        </>
      );
    case 'file':
      return (
        <>
          <path {...common} d="M9 18V6l10-2v12" />
          <circle {...common} cx="6.5" cy="18" r="2.5" />
          <circle {...common} cx="16.5" cy="16" r="2.5" />
        </>
      );
    case 'mic':
      return (
        <>
          <rect {...common} x="9" y="3" width="6" height="11" rx="3" />
          <path {...common} d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
        </>
      );
    case 'tab':
      return (
        <>
          <rect {...common} x="3" y="5" width="18" height="14" rx="2.5" />
          <path {...common} d="M3 9.5h18M8 5v4.5" />
        </>
      );
    case 'system':
      return (
        <>
          <rect {...common} x="3" y="4" width="18" height="12" rx="2" />
          <path {...common} d="M9 20h6M12 16v4" />
          <path {...common} strokeWidth={1.3} d="M8 10c1.5-1.6 2.5 1.6 4 0s2.5 1.6 4 0" />
        </>
      );
    case 'play':
      return <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" />;
    case 'pause':
      return <path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" />;
    case 'expand':
      return <path {...common} strokeWidth={1.6} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />;
    case 'close':
      return <path {...common} strokeWidth={1.7} d="M6 6l12 12M18 6 6 18" />;
    case 'sliders':
      return (
        <>
          <path {...common} strokeWidth={1.6} d="M4 7h9M17 7h3M4 17h3M11 17h9" />
          <circle {...common} strokeWidth={1.6} cx="15" cy="7" r="2" />
          <circle {...common} strokeWidth={1.6} cx="9" cy="17" r="2" />
        </>
      );
    case 'volume':
      return (
        <>
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" fill="currentColor" />
          <path {...common} d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
        </>
      );
  }
}
