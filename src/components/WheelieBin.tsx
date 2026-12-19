// A drawn wheelie bin, used on the lookup and status pages.

// Darken a hex colour for the lid and wheel so each bin reads as a solid object.
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export default function WheelieBin({ colour, lidColour, size = 48, label }: { colour: string; lidColour?: string; size?: number; label?: string }) {
  const lid = lidColour ?? shade(colour, 0.25);
  const light = colour.toLowerCase() === '#e5e7eb';
  return (
    <svg
      className="k-bin"
      width={size}
      height={size * 1.25}
      viewBox="0 0 40 50"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <g className="k-bin-lid">
        <rect x="4" y="5" width="32" height="6" rx="2" fill={lid} />
        <rect x="15" y="2.5" width="10" height="3" rx="1.5" fill={lid} />
      </g>
      <path d="M6 11h28l-2.6 31H8.6z" fill={colour} stroke={light ? '#9ca3af' : 'none'} strokeWidth="1" />
      <path d="M11 16h2l-.9 20h-2z M27 16h2l.9 20h-2z" fill="rgba(255,255,255,0.14)" />
      <circle cx="11" cy="44.5" r="3.5" fill="#262626" />
      <circle cx="11" cy="44.5" r="1.3" fill="#8a8a8a" />
    </svg>
  );
}
