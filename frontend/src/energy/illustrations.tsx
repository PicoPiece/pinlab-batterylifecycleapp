/**
 * M031D — original equipment illustration kit.
 *
 * Rules shared by every asset (see docs/m031d/reference-decomposition.md):
 *  - 64 x 64 grid, flat front elevation, no perspective, no gradients.
 *  - Two-tone steel palette (mid / light) + one state accent.
 *  - Outline 2.6, internal detail 1.4-1.6, corner radius 2-6.
 *  - Silhouette first: each device must be recognisable without its label.
 *
 * These are original PinLab drawings. No vendor artwork is reproduced.
 */

export const IL = {
  line: "var(--il-line, #3f5b78)",
  mid: "var(--il-mid, #7ba7d4)",
  light: "var(--il-light, #d3e3f2)",
  paper: "var(--il-paper, #ffffff)",
  soc: "var(--il-soc, #2fae7d)",
  screen: "var(--il-screen, #0f766e)",
};

type Props = {
  className?: string;
  soc?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
};

const grid = (p: Props) => ({
  x: p.x, y: p.y,
  width: p.width ?? 64, height: p.height ?? 64,
});

export function SolarPanel({ className, ...p }: Props) {
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="solar array">
      <rect x="8.5" y="11" width="47" height="28" rx="3.5" fill={IL.mid} stroke={IL.line} strokeWidth="2.6" />
      <path
        d="M24.2 11v28M39.8 11v28M8.5 25h47"
        stroke={IL.paper}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M32 39v9" stroke={IL.line} strokeWidth="2.6" strokeLinecap="round" />
      <rect x="20" y="48" width="24" height="5.5" rx="2.75" fill={IL.light} stroke={IL.line} strokeWidth="2.2" />
    </svg>
  );
}

export function HybridInverter({ className, ...p }: Props) {
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="hybrid inverter">
      <rect x="7" y="4" width="50" height="52" rx="7" fill={IL.light} stroke={IL.line} strokeWidth="2.8" />
      <rect x="16" y="12" width="32" height="18" rx="3" fill={IL.paper} stroke={IL.line} strokeWidth="1.7" />
      <circle cx="48" cy="17" r="2" fill={IL.screen} />
      <path
        d="M16 38h32M16 43h32M16 48h32"
        stroke={IL.line}
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity="0.5"
      />
      <path d="M20 56v4M44 56v4" stroke={IL.line} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M7.5 21H4M7.5 27H4M56.5 21H60M56.5 27H60" stroke={IL.line} strokeWidth="1.7" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

export function BatteryCabinet({ className, soc = 60, ...p }: Props) {
  const level = Math.max(0, Math.min(100, soc));
  const trackY = 13;
  const trackH = 38;
  const fillH = (trackH * level) / 100;
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="LFP battery cabinet">
      <rect x="12" y="6" width="40" height="52" rx="5" fill={IL.light} stroke={IL.line} strokeWidth="2.6" />
      <rect x="17" y="13" width="22" height="10.5" rx="2" fill={IL.paper} stroke={IL.line} strokeWidth="1.4" />
      <rect x="17" y="26" width="22" height="10.5" rx="2" fill={IL.paper} stroke={IL.line} strokeWidth="1.4" />
      <rect x="17" y="39" width="22" height="10.5" rx="2" fill={IL.paper} stroke={IL.line} strokeWidth="1.4" />
      <rect x="42.5" y={trackY} width="4" height={trackH} rx="2" fill={IL.paper} stroke={IL.line} strokeWidth="1.2" opacity="0.9" />
      <rect
        x="42.5"
        y={trackY + trackH - fillH}
        width="4"
        height={fillH}
        rx="2"
        fill={IL.soc}
      />
      <path d="M20 55.5v2.5M44 55.5v2.5" stroke={IL.line} strokeWidth="2.2" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

export function GridTower({ className, ...p }: Props) {
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="utility grid">
      <path
        d="M22.5 57 27.5 10M41.5 57 36.5 10"
        stroke={IL.line}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M17.5 17.5h29M20.5 26h23"
        stroke={IL.line}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path d="M27 10h10" stroke={IL.line} strokeWidth="2.8" strokeLinecap="round" />
      <path
        d="M22.5 17.5 32 26l9.5-8.5M20.5 26 32 35l-5.5 6.5M21.5 43 32 35l10.5 8"
        stroke={IL.mid}
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill="none"
        opacity="0.85"
      />
      <path d="M19 33h8M37 33h8" stroke={IL.mid} strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
      <rect x="14.5" y="54" width="14" height="4" rx="2" fill={IL.light} />
      <rect x="35.5" y="54" width="14" height="4" rx="2" fill={IL.light} />
    </svg>
  );
}

export function Building({ className, ...p }: Props) {
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="site load">
      <path
        d="M9 30.5 32 10l23 20.5"
        fill={IL.mid}
        stroke={IL.line}
        strokeWidth="2.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <rect x="14.5" y="30" width="35" height="25.5" rx="2.5" fill={IL.light} stroke={IL.line} strokeWidth="2.6" />
      <rect x="27" y="41.5" width="10" height="14" rx="1.8" fill={IL.mid} stroke={IL.line} strokeWidth="1.6" />
      <rect x="18.5" y="34.5" width="6.5" height="6.5" rx="1.4" fill={IL.paper} stroke={IL.line} strokeWidth="1.4" />
      <rect x="39" y="34.5" width="6.5" height="6.5" rx="1.4" fill={IL.paper} stroke={IL.line} strokeWidth="1.4" />
    </svg>
  );
}

export function BackupPanel({ className, ...p }: Props) {
  return (
    <svg className={className} {...grid(p)} viewBox="0 0 64 64" role="img" aria-label="backup load panel">
      <rect x="16" y="7" width="32" height="46" rx="4.5" fill={IL.light} stroke={IL.line} strokeWidth="2.6" />
      <rect x="21.5" y="12.5" width="21" height="6" rx="1.6" fill={IL.paper} stroke={IL.line} strokeWidth="1.3" />
      <rect x="21.5" y="21.5" width="21" height="6" rx="1.6" fill={IL.paper} stroke={IL.line} strokeWidth="1.3" />
      <rect x="21.5" y="30.5" width="21" height="6" rx="1.6" fill={IL.paper} stroke={IL.line} strokeWidth="1.3" />
      <circle cx="27" cy="15.5" r="1.5" fill={IL.mid} />
      <circle cx="27" cy="24.5" r="1.5" fill={IL.mid} />
      <circle cx="27" cy="33.5" r="1.5" fill={IL.mid} />
      <circle cx="32" cy="46" r="6.5" fill={IL.paper} stroke={IL.line} strokeWidth="1.5" />
      <path d="M29.5 45v-2M34.5 45v-2M29 47.5h6" stroke={IL.line} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export const ILLUSTRATIONS = {
  pv: SolarPanel,
  inverter: HybridInverter,
  battery: BatteryCabinet,
  grid: GridTower,
  load: Building,
  backup: BackupPanel,
};
