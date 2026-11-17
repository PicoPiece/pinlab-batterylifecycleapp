import type { InverterTelemetry } from "../types";

interface FlowLabels {
  pv: string; grid: string; load: string; battery: string;
  importLabel: string; exportLabel: string; charge: string; discharge: string;
  energyFlow: string;
}

const kW = (v: number) => `${Math.abs(v).toFixed(1)}`;
const active = (v: number, quality: string) => quality === "VALID" && Math.abs(v) > 0.05;

/* ---------- equipment icons (neutral line art, no vendor branding) ---------- */
function IconPV() {
  return (
    <g className="ef-icon">
      <rect x="-16" y="-8" width="22" height="16" rx="2" />
      <line x1="-16" y1="0" x2="6" y2="0" />
      <line x1="-5" y1="-8" x2="-5" y2="8" />
      <circle cx="14" cy="-9" r="5" />
      <line x1="14" y1="-19" x2="14" y2="-16" />
      <line x1="4" y1="-9" x2="1" y2="-9" />
      <line x1="24" y1="-9" x2="27" y2="-9" />
    </g>
  );
}

function IconGrid() {
  return (
    <g className="ef-icon">
      <path d="M-10 12 L-4 -12 L4 -12 L10 12" />
      <line x1="-7" y1="2" x2="7" y2="2" />
      <line x1="-9" y1="8" x2="9" y2="8" />
      <line x1="-4" y1="-12" x2="-9" y2="-12" />
      <line x1="4" y1="-12" x2="9" y2="-12" />
    </g>
  );
}

function IconBattery() {
  return (
    <g className="ef-icon">
      <rect x="-14" y="-11" width="24" height="22" rx="3" />
      <rect x="10" y="-5" width="4" height="10" rx="1" />
      <line x1="-9" y1="6" x2="-9" y2="-2" />
      <line x1="-3" y1="6" x2="-3" y2="-6" />
      <line x1="3" y1="6" x2="3" y2="0" />
    </g>
  );
}

function IconLoad() {
  return (
    <g className="ef-icon">
      <path d="M-14 12 L-14 -2 L0 -13 L14 -2 L14 12 Z" />
      <rect x="-4" y="2" width="8" height="10" />
    </g>
  );
}

function IconInverter() {
  return (
    <g className="ef-icon">
      <rect x="-16" y="-12" width="32" height="24" rx="4" />
      <path d="M-9 4 L-4 -5 L0 4 L5 -5 L9 4" />
    </g>
  );
}

/* ---------- desktop diagram ---------- */
export function EnergyFlow({ telemetry, labels, capacityLabel }: { telemetry: InverterTelemetry; labels: FlowLabels; capacityLabel?: string }) {
  const { pv_power_kw: pv, grid_power_kw: grid, load_power_kw: load, battery_power_kw: battery, quality } = telemetry;
  const on = (v: number) => active(v, quality);

  const gridFlowLabel = grid >= 0 ? labels.importLabel : labels.exportLabel;
  const battFlowLabel = battery >= 0 ? labels.charge : labels.discharge;

  // Each edge is a cubic curve; its direction follows the sign of the flow so the
  // arrowhead always points where the energy is actually going.
  const EDGES = [
    { key: "pv" as const, value: pv, d: "M232 108 C 300 108, 322 215, 372 215" },
    {
      key: "grid" as const,
      value: grid,
      d: grid >= 0
        ? "M232 322 C 300 322, 322 215, 372 215"
        : "M372 215 C 322 215, 300 322, 232 322",
    },
    { key: "load" as const, value: load, d: "M548 215 C 600 215, 640 108, 682 108" },
    {
      key: "battery" as const,
      value: battery,
      d: battery >= 0
        ? "M548 215 C 600 215, 640 322, 682 322"
        : "M682 322 C 640 322, 600 215, 548 215",
    },
  ];

  return (
    <figure className="ef" aria-label={labels.energyFlow}>
      <svg viewBox="0 0 920 430" role="img" aria-labelledby="ef-title" className="ef-svg">
        <title id="ef-title">{labels.energyFlow}</title>
        <defs>
          {["pv", "grid", "battery", "load"].map((k) => (
            <linearGradient key={k} id={`ef-grad-${k}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={`var(--ef-${k})`} stopOpacity="0.25" />
              <stop offset="100%" stopColor={`var(--ef-${k})`} stopOpacity="0.95" />
            </linearGradient>
          ))}
          {(["pv", "grid", "battery", "load"] as const).map((k) => (
            <marker key={k} id={`ef-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5"
                    markerWidth="16" markerHeight="16" markerUnits="userSpaceOnUse"
                    orient="auto-start-reverse">
              <path d="M1 1 L9 5 L1 9 z" fill={`var(--ef-${k})`} />
            </marker>
          ))}
          <filter id="ef-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        {/* connection paths: hub (460,215) to each node */}
        <g className="ef-paths">
          {EDGES.map((edge) => (
            <g key={edge.key} className={`ef-edge ${on(edge.value) ? "is-live" : ""}`}>
              <path className="ef-path" d={edge.d} stroke={`url(#ef-grad-${edge.key})`}
                    markerEnd={`url(#ef-arrow-${edge.key})`} />
              <path className="ef-pulse" d={edge.d} />
            </g>
          ))}
        </g>

        {/* PV node */}
        <g className="ef-node ef-node-pv">
          <rect x="30" y="56" width="190" height="104" rx="18" />
          <g transform="translate(58,88)"><IconPV /></g>
          <text x="104" y="86" className="ef-node-label">{labels.pv}</text>
          <text x="104" y="120" className="ef-node-value">{kW(pv)}<tspan className="ef-unit"> kW</tspan></text>
          <text x="104" y="148" className="ef-node-sub">{capacityLabel}</text>
        </g>

        {/* Grid node */}
        <g className="ef-node ef-node-grid">
          <rect x="30" y="270" width="190" height="104" rx="18" />
          <g transform="translate(58,302)"><IconGrid /></g>
          <text x="104" y="300" className="ef-node-label">{labels.grid}</text>
          <text x="104" y="334" className="ef-node-value">{kW(grid)}<tspan className="ef-unit"> kW</tspan></text>
          <text x="104" y="362" className="ef-node-sub">{gridFlowLabel}</text>
        </g>

        {/* Inverter hub */}
        <g className="ef-hub">
          <circle cx="460" cy="215" r="72" className="ef-hub-ring" />
          <circle cx="460" cy="215" r="58" className="ef-hub-core" filter="url(#ef-glow)" />
          <g transform="translate(460,196) scale(1.25)"><IconInverter /></g>
          <text x="460" y="246" className="ef-hub-label">INVERTER</text>
          <text x="460" y="264" className="ef-hub-sub">{telemetry.battery_soc_pct.toFixed(0)}% SOC</text>
        </g>

        {/* Load node */}
        <g className="ef-node ef-node-load">
          <rect x="700" y="56" width="190" height="104" rx="18" />
          <g transform="translate(726,88)"><IconLoad /></g>
          <text x="774" y="86" className="ef-node-label">{labels.load}</text>
          <text x="774" y="120" className="ef-node-value">{kW(load)}<tspan className="ef-unit"> kW</tspan></text>
        </g>

        {/* Battery node */}
        <g className="ef-node ef-node-battery">
          <rect x="700" y="270" width="190" height="104" rx="18" />
          <g transform="translate(726,302)"><IconBattery /></g>
          <text x="774" y="300" className="ef-node-label">{labels.battery}</text>
          <text x="774" y="334" className="ef-node-value">{kW(battery)}<tspan className="ef-unit"> kW</tspan></text>
          <text x="774" y="362" className="ef-node-sub">{battFlowLabel}</text>
        </g>
      </svg>

      {/* mobile: vertical spine, same data */}
      <ol className="ef-mobile" aria-label={labels.energyFlow}>
        {[
          { key: "pv", label: labels.pv, value: pv, sub: "", Icon: IconPV },
          { key: "grid", label: labels.grid, value: grid, sub: gridFlowLabel, Icon: IconGrid },
          { key: "load", label: labels.load, value: load, sub: "", Icon: IconLoad },
          { key: "battery", label: labels.battery, value: battery, sub: battFlowLabel, Icon: IconBattery },
        ].map(({ key, label, value, sub, Icon }) => (
          <li key={key} className={`efm-row efm-${key} ${active(value, quality) ? "is-live" : ""}`}>
            <span className="efm-icon"><svg viewBox="-30 -22 60 44"><Icon /></svg></span>
            <span className="efm-body">
              <span className="efm-label">{label}</span>
              <span className="efm-value">{kW(value)}<i> kW</i></span>
            </span>
            {sub ? <span className="efm-sub">{sub}</span> : null}
          </li>
        ))}
      </ol>
    </figure>
  );
}
