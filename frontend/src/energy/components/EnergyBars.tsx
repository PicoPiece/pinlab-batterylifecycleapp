import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { InsightBucket } from "../types";

const SERIES = [
  { key: "production_kwh", color: "#f59e0b" },
  { key: "consumption_kwh", color: "#0d9488" },
  { key: "grid_import_kwh", color: "#3b82f6" },
  { key: "grid_export_kwh", color: "#93c5fd" },
] as const;

/**
 * Grouped bars for the selected calendar period (hours / days / months).
 * Buckets come from the same allocation as the daily summary, so the chart and
 * the panel can never disagree.
 */
export function EnergyBars({
  buckets,
  labels,
  height = 300,
}: {
  buckets: InsightBucket[];
  labels: Record<string, string>;
  height?: number;
}) {
  const name: Record<string, string> = {
    production_kwh: labels.production,
    consumption_kwh: labels.consumption,
    grid_import_kwh: labels.gridImport,
    grid_export_kwh: labels.gridExport,
  };

  if (buckets.length === 0) {
    return <p className="muted small">{labels.noPeriodData}</p>;
  }

  return (
    <div className="bars-wrap">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={buckets} margin={{ top: 8, right: 8, left: -14, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={14} />
          <YAxis
            tick={{ fontSize: 11 }}
            width={64}
            tickFormatter={(value) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Number(value))}
          />
          <Tooltip
            formatter={(value) => [`${Number(value).toFixed(2)} kWh`]}
            labelStyle={{ fontWeight: 700 }}
            contentStyle={{ borderRadius: 12, border: "1px solid var(--line)", fontSize: 12 }}
          />
          <Legend iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
          {SERIES.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={name[s.key]} fill={s.color} radius={[3, 3, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
