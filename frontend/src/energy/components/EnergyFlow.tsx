import type { InverterTelemetry } from "../types";

/**
 * 2D energy flow. Motion is only enabled when the sample is VALID and the
 * corresponding power is non-trivial; otherwise the diagram renders static.
 */
export function EnergyFlow({
  telemetry,
  labels,
}: {
  telemetry: InverterTelemetry;
  labels: { pv: string; grid: string; load: string; battery: string; importLabel: string; exportLabel: string; charge: string; discharge: string; energyFlow: string };
}) {
  const live = telemetry.quality === "VALID";
  const pv = telemetry.pv_power_kw;
  const grid = telemetry.grid_power_kw;
  const load = telemetry.load_power_kw;
  const battery = telemetry.battery_power_kw;

  const edge = (value: number) => (live && Math.abs(value) > 0.05 ? "flow-edge flow-active" : "flow-edge");
  const kW = (v: number) => `${Math.abs(v).toFixed(2)} kW`;

  return (
    <figure className="energy-flow" aria-label={labels.energyFlow}>
      <svg viewBox="0 0 360 260" role="img" aria-labelledby="flow-title">
        <title id="flow-title">{labels.energyFlow}</title>

        {/* edges */}
        <line className={edge(pv)} x1="180" y1="130" x2="80" y2="60" />
        <line className={edge(grid)} x1="180" y1="130" x2="280" y2="60" />
        <line className={edge(load)} x1="180" y1="130" x2="280" y2="200" />
        <line className={edge(battery)} x1="180" y1="130" x2="80" y2="200" />

        {/* hub */}
        <circle cx="180" cy="130" r="7" className="flow-hub" />

        {/* PV */}
        <g className="flow-node flow-pv">
          <rect x="24" y="26" width="112" height="66" rx="10" />
          <text x="80" y="47" className="flow-name">{labels.pv}</text>
          <text x="80" y="70" className="flow-value">{kW(pv)}</text>
        </g>

        {/* Grid */}
        <g className="flow-node flow-grid">
          <rect x="224" y="26" width="112" height="66" rx="10" />
          <text x="280" y="47" className="flow-name">{labels.grid}</text>
          <text x="280" y="70" className="flow-value">{kW(grid)}</text>
          <text x="280" y="84" className="flow-sub">
            {grid >= 0 ? labels.importLabel : labels.exportLabel}
          </text>
        </g>

        {/* Battery */}
        <g className="flow-node flow-battery">
          <rect x="24" y="168" width="112" height="66" rx="10" />
          <text x="80" y="189" className="flow-name">{labels.battery}</text>
          <text x="80" y="212" className="flow-value">{kW(battery)}</text>
          <text x="80" y="226" className="flow-sub">
            {battery >= 0 ? labels.charge : labels.discharge}
          </text>
        </g>

        {/* Load */}
        <g className="flow-node flow-load">
          <rect x="224" y="168" width="112" height="66" rx="10" />
          <text x="280" y="189" className="flow-name">{labels.load}</text>
          <text x="280" y="212" className="flow-value">{kW(load)}</text>
        </g>
      </svg>
      {!live ? <figcaption className="flow-static-note">—</figcaption> : null}
    </figure>
  );
}
