import { describe, expect, it } from "vitest";
import type { TelemetryHistory, TelemetryLatest } from "../types";
import { mergePackHistories, sortPacksBySlot } from "../components/telemetry/multiPackUtils";

function pack(assetId: string, slot: number, sample = true): TelemetryLatest {
  return {
    battery_id: slot + 1,
    asset_id: assetId,
    battery_classification: "real",
    has_real_telemetry: sample,
    telemetry_source: sample ? "REAL_BMS" : null,
    latest_any_source: sample ? "REAL_BMS" : null,
    latest_any_at: null,
    gateway: {
      gateway_id: "GW-000001",
      name: "Gateway",
      battery_slot: slot,
      organization_id: 1,
      assigned_at: null,
      connectivity: {
        status: "online",
        last_seen_at: null,
        freshness_seconds: 2,
        online_after_seconds: 30,
        stale_after_seconds: 300,
      },
    },
    sample: null,
    server_time: "2026-12-19T15:00:00Z",
  };
}

function history(start: number, offsetMs: number, values: number[], bucketSeconds = 0, stepMs = 30_000): TelemetryHistory {
  return {
    battery_id: 1,
    asset_id: "PL-APESS-0001",
    range: "1h",
    from_at: new Date(start).toISOString(),
    to_at: new Date(start + 3600_000).toISOString(),
    bucket_seconds: bucketSeconds,
    point_count: values.length,
    pack: values.map((value, index) => ({
      measured_at: new Date(start + offsetMs + index * stepMs).toISOString(),
      pack_voltage_v: 52.7 + value * 0.001,
      pack_current_a: -5 - value * 0.01,
      soc_pct: value,
      capacity_remaining_ah: 200,
      capacity_full_ah: 280,
      cell_min_mv: 3282,
      cell_max_mv: 3290,
      cell_avg_mv: 3287,
      cell_delta_mv: 8,
    })),
    cells: [],
    temperatures: [],
    generated_at: new Date(start + 3600_000).toISOString(),
  };
}

describe("multi-pack telemetry transforms", () => {
  it("sorts packs by gateway slot", () => {
    const sorted = sortPacksBySlot([pack("B", 2), pack("A", 0), pack("C", 1)]);
    expect(sorted.map((item) => item.asset_id)).toEqual(["A", "C", "B"]);
  });

  it("aligns pack histories with a small timestamp offset into one bucket grid", () => {
    const start = Date.UTC(2026, 11, 19, 14, 0, 0);
    const data = mergePackHistories([
      { slot: 1, assetId: "P2", history: history(start + 1200, 0, [70, 71], 0, 60_000) },
      { slot: 0, assetId: "P1", history: history(start, 0, [80, 81], 0, 60_000) },
      { slot: 2, assetId: "P3", history: history(start + 2400, 0, [60, 61], 0, 60_000) },
    ]);
    expect(data.bucketSeconds).toBe(60);
    expect(data.rows).toHaveLength(2);
    expect(data.rows[0].t).toBe(Math.floor(start / 60_000) * 60_000);
    expect(data.rows[0].soc_0).toBe(80);
    expect(data.rows[0].soc_1).toBe(70);
    expect(data.rows[0].soc_2).toBe(60);
    expect(data.rows[1].soc_2).toBe(61);
    expect(data.series.soc.map((series) => series.name)).toEqual(["P1 · S0", "P2 · S1", "P3 · S2"]);
    expect(data.series.voltage[0].key).toBe("voltage_0");
  });

  it("averages multiple samples in the same bucket and leaves missing packs null", () => {
    const start = Date.UTC(2026, 11, 19, 14, 0, 0);
    const data = mergePackHistories([
      { slot: 0, assetId: "P1", history: history(start, 0, [80, 82]) },
      { slot: 1, assetId: "P2", history: null },
    ]);
    expect(data.rows).toHaveLength(1);
    expect(data.rows[0].soc_0).toBe(81);
    expect(data.rows[0].soc_1).toBeNull();
  });

  it("uses the history bucket size when the backend already buckets", () => {
    const start = Date.UTC(2026, 11, 19, 14, 0, 0);
    const data = mergePackHistories([
      { slot: 0, assetId: "P1", history: history(start, 0, [80], 300) },
    ]);
    expect(data.bucketSeconds).toBe(300);
    expect(data.rows[0].t).toBe(Math.floor(start / 300_000) * 300_000);
  });
});
