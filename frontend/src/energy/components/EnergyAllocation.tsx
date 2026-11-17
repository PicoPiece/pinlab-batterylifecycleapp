import type { EnergyBreakdown } from "../types";

type Segment = { key: string; label: string; value: number; color: string };

function Row({
  title,
  total,
  segments,
  unitLabel,
  emptyLabel,
}: {
  title: string;
  total: number;
  segments: Segment[];
  unitLabel: string;
  emptyLabel: string;
}) {
  const sum = segments.reduce((acc, s) => acc + s.value, 0);
  return (
    <div className="alloc-row">
      <div className="alloc-head">
        <span className="alloc-title">{title}</span>
        <span className="alloc-total">
          {total.toFixed(1)} <i>{unitLabel}</i>
        </span>
      </div>
      {sum > 0.001 ? (
        <div className="alloc-track" role="img" aria-label={`${title}: ${total.toFixed(1)} ${unitLabel}`}>
          {segments.filter((s) => s.value > 0.0001).map((s) => (
            <span
              key={s.key}
              className="alloc-seg"
              style={{ width: `${(s.value / sum) * 100}%`, background: s.color }}
            />
          ))}
        </div>
      ) : (
        <div className="alloc-track is-empty" aria-hidden="true" />
      )}
      <div className="alloc-legend">
        {segments.map((s) => (
          <span key={s.key} className="alloc-legend-item">
            <i style={{ background: s.color }} />
            {s.label}
            <b>{s.value.toFixed(1)}</b>
            <em>{sum > 0 ? `${Math.round((s.value / sum) * 100)}%` : emptyLabel}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Two mirrored allocations of the same day: where the load came from, and where
 * the PV went. They are never summed together — see
 * docs/m031e-insights/energy-accounting.md.
 */
export function EnergyAllocation({
  breakdown,
  labels,
}: {
  breakdown: EnergyBreakdown | null;
  labels: Record<string, string>;
}) {
  if (!breakdown) {
    return (
      <div className="alloc-empty">
        <p className="muted small">{labels.unavailableBanner}</p>
      </div>
    );
  }

  const consumption: Segment[] = [
    { key: "pv", label: labels.fromPv, value: breakdown.pv_to_load_kwh, color: "var(--ef-pv)" },
    { key: "batt", label: labels.fromBattery, value: breakdown.batt_to_load_kwh, color: "var(--ef-battery)" },
    { key: "grid", label: labels.fromGrid, value: breakdown.grid_to_load_kwh, color: "var(--ef-grid)" },
  ];
  const production: Segment[] = [
    { key: "load", label: labels.toLoad, value: breakdown.pv_to_load_kwh, color: "var(--ef-load)" },
    { key: "batt", label: labels.toBattery, value: breakdown.pv_to_batt_kwh, color: "var(--ef-battery)" },
    { key: "grid", label: labels.toGrid, value: breakdown.pv_to_grid_kwh, color: "#93c5fd" },
  ];

  return (
    <div className="alloc">
      <Row
        title={labels.consumptionBySource}
        total={breakdown.consumption_kwh}
        segments={consumption}
        unitLabel="kWh"
        emptyLabel={labels.notMetered}
      />
      <Row
        title={labels.pvDestination}
        total={breakdown.production_kwh}
        segments={production}
        unitLabel="kWh"
        emptyLabel={labels.notMetered}
      />
      <div className="alloc-ratios">
        <span>
          {labels.selfConsumption}
          <b>{breakdown.self_consumption_pct === null ? "—" : `${breakdown.self_consumption_pct}%`}</b>
        </span>
        <span>
          {labels.selfSufficiency}
          <b>{breakdown.self_sufficiency_pct === null ? "—" : `${breakdown.self_sufficiency_pct}%`}</b>
        </span>
      </div>
    </div>
  );
}
