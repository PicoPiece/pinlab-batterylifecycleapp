import type { TelemetryHistory, TelemetryLatest } from "../../types";
import { epochMs } from "./telemetryUtils";

export type MultiPackMetric = "soc" | "voltage" | "current" | "delta";

export const MULTI_PACK_METRICS: MultiPackMetric[] = ["soc", "voltage", "current", "delta"];

export const SLOT_COLORS = ["#0f766e", "#b45309", "#2563eb", "#7c3aed"];

export type MultiPackRow = { t: number } & Record<string, number | null>;

export interface MultiPackSeries {
  key: string;
  name: string;
  color: string;
  slot: number;
}

export interface MultiPackHistoryEntry {
  slot: number;
  assetId: string;
  history: TelemetryHistory | null;
}

export interface MultiPackChartData {
  rows: MultiPackRow[];
  series: Record<MultiPackMetric, MultiPackSeries[]>;
  bucketSeconds: number;
}

const FIELD_BY_METRIC: Record<MultiPackMetric, "soc_pct" | "pack_voltage_v" | "pack_current_a" | "cell_delta_mv"> = {
  soc: "soc_pct",
  voltage: "pack_voltage_v",
  current: "pack_current_a",
  delta: "cell_delta_mv",
};

export function sortPacksBySlot(packs: TelemetryLatest[]): TelemetryLatest[] {
  return [...packs].sort((left, right) => {
    const leftSlot = left.gateway?.battery_slot ?? Number.MAX_SAFE_INTEGER;
    const rightSlot = right.gateway?.battery_slot ?? Number.MAX_SAFE_INTEGER;
    if (leftSlot !== rightSlot) return leftSlot - rightSlot;
    return left.asset_id.localeCompare(right.asset_id);
  });
}

function resolutionSeconds(entries: MultiPackHistoryEntry[]): number {
  const bucketed = entries.find((entry) => entry.history && entry.history.bucket_seconds > 0);
  if (bucketed?.history) return bucketed.history.bucket_seconds;
  // Raw 1h history is published per pack at a few seconds offset; 60s buckets
  // align the three packs onto one comparable timeline without inventing points.
  return 60;
}

/**
 * Merge per-pack telemetry histories onto one bucket grid.
 * Values in the same bucket are averaged; a bucket with no sample stays null.
 */
export function mergePackHistories(entries: MultiPackHistoryEntry[]): MultiPackChartData {
  const sorted = [...entries].sort((left, right) => left.slot - right.slot);
  const bucketSeconds = resolutionSeconds(sorted);
  const bucketMs = bucketSeconds * 1000;
  const series = Object.fromEntries(
    MULTI_PACK_METRICS.map((metric) => [
      metric,
      sorted.map((entry, index) => ({
        key: `${metric}_${entry.slot}`,
        name: `${entry.assetId} · S${entry.slot}`,
        color: SLOT_COLORS[index % SLOT_COLORS.length],
        slot: entry.slot,
      })),
    ]),
  ) as Record<MultiPackMetric, MultiPackSeries[]>;

  const buckets = new Map<number, Map<string, { sum: number; count: number }>>();
  for (const entry of sorted) {
    if (!entry.history) continue;
    for (const point of entry.history.pack) {
      const t = Math.floor(epochMs(point.measured_at) / bucketMs) * bucketMs;
      let bucket = buckets.get(t);
      if (!bucket) {
        bucket = new Map();
        buckets.set(t, bucket);
      }
      for (const metric of MULTI_PACK_METRICS) {
        const value = point[FIELD_BY_METRIC[metric]];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        const key = `${metric}_${entry.slot}`;
        const current = bucket.get(key) ?? { sum: 0, count: 0 };
        bucket.set(key, { sum: current.sum + value, count: current.count + 1 });
      }
    }
  }

  const rows: MultiPackRow[] = Array.from(buckets.entries())
    .sort(([left], [right]) => left - right)
    .map(([t, values]) => {
      const row: MultiPackRow = { t };
      for (const metric of MULTI_PACK_METRICS) {
        for (const entry of sorted) {
          const key = `${metric}_${entry.slot}`;
          const value = values.get(key);
          row[key] = value ? Number((value.sum / value.count).toFixed(4)) : null;
        }
      }
      return row;
    });

  return { rows, series, bucketSeconds };
}
