# M031E — Data platform audit & proposed inverter telemetry path

Status: **PROPOSED** — nothing in this document has been applied to production.
All measurements were taken read-only against the production cluster or on a
synthetic table inside the isolated preview database (`pinlab_m031_preview`).

## 1. What production actually contains (measured 2026-11-17)

| Fact | Value |
|---|---|
| Alembic head | `b2c3d4e5f6a7` |
| `telemetry_samples` rows | 59,885 |
| Time span | 2026-11-09 → 2026-11-17 |
| Ingestion cadence | **10.7 s** (8,640 rows/day = one battery) |
| Table size | **75 MB** total (61 MB heap, 14 MB indexes) → **~1.25 KB/row** |
| Growth (current) | ~10.8 MB/day → **~3.9 GB/year** at 7-day retention |
| Batteries / gateways / orgs | 17 / 1 / 3 |
| Raw retention | **7 days** (`app/retention.py`, cron 03:45 daily, `--days 7`) |

`telemetry_samples` is **battery-centric**: `(gateway_id, battery_id, organization_id,
message_id UNIQUE per gateway, measured_at, received_at, time_quality, source,
protocol, pack_voltage_v, pack_current_a, soc_pct, soh_pct, capacity_*, cell_voltages_mv
JSON, temperatures_c JSON, raw_payload JSON)`.

Existing indexes:

```
PRIMARY KEY (id)
UNIQUE (gateway_id, message_id)          -- idempotent ingest
(battery_id, measured_at)                -- per-battery latest + history
(measured_at)                            -- global recency / retention
(organization_id, measured_at)           -- org scoped ranges
(battery_id) (gateway_id) (organization_id)
```

**There is no site table, no inverter table and no energy aggregate table.**
Sites and inverters currently exist only as fixtures in `app/energy/simulator.py`.

## 2. Measured query behaviour (evidence)

Production, 60k rows:

| Query | Plan | Time |
|---|---|---|
| Org 24 h slice, ordered, limit 500 | `Index Scan Backward (measured_at)` + filter | **0.6 ms** |
| Latest per battery, whole site (`DISTINCT ON`) | Seq Scan + external merge sort, 2.3 MB temp | **91 ms** |

Synthetic 1,000,000 rows (17 batteries × 10 s ≈ 6.8 days) in the preview DB:

| Query | Baseline | After change |
|---|---|---|
| Latest per battery (`DISTINCT ON`) | **1,034 ms** (seq scan + 30 MB temp) | **410 ms** with `(organization_id, battery_id, measured_at DESC)` |
| Latest snapshot from a snapshot table | — | **0.18 ms** |
| 24 h series, one battery | **36 ms** (time index, 138k rows filtered) | ~4 ms with `(battery_id, measured_at)` only |
| 7-day daily rollup, whole site | **250 ms** (parallel seq scan) | ~2 ms with a daily rollup table |

Interpretation:

1. Per-battery queries are fine today — production already has `(battery_id, measured_at)`.
2. **Any "latest across all devices of a site" query is the danger.** It is linear in
   rows and needs a temp sort; at 17 batteries × 7 days it is already 1 s.
3. The correct primitive for the overview is a **snapshot row per device**, not a
   "latest" query over history — 0.18 ms vs 1,034 ms.
4. Historical analytics beyond "day" must not scan raw samples; a rollup table makes
   it two orders of magnitude cheaper and bounds the payload.

## 3. Proposed data path

```
CAN adapter (inverter/battery)     ── raw vendor frames
        │  normalises to inverter-telemetry-v1 (no vendor bytes leave the adapter)
        ▼
MQTT topic  pinlab/<org>/<gateway>/inverter/telemetry      (QoS 1, retained=false)
        │
        ▼
Ingestion worker (consumer)
        │  1. schema validate + sign-convention check + balance check
        │  2. idempotency: UNIQUE (gateway_id, message_id)
        │  3. write history row  ──────────────► inverter_telemetry_samples
        │  4. upsert snapshot row (one/device) ► inverter_latest
        │  5. rollup accumulator (5 min → hour → day) ► energy_rollups
        ▼
FastAPI
        ├── /energy/sites/{id}/overview      ← inverter_latest + energy_rollups(today)
        ├── /energy/inverters/{id}/telemetry/latest ← inverter_latest
        ├── /energy/sites/{id}/series        ← rollups / sample downsample
        └── /energy/sites/{id}/daily         ← energy_rollups(day)
```

Rules that must hold end-to-end:

- `source` (`SIMULATED|CAN|RS485|BLE`) travels with every reading — no mixing.
- `quality` (`VALID|STALE|INVALID|UNAVAILABLE`) is computed at ingestion from
  `received_at - measured_at`, never at render time.
- `measured_at` (device clock) and `received_at` (server clock) are both stored and
  both returned. Freshness uses `received_at`; trend uses `measured_at`.
- Sign convention is preserved: `grid_power_kw` +import/−export,
  `battery_power_kw` +charge/−discharge, `pv + grid = load + battery ± 0.15 kW`.
- Simulated data never enters these tables in production (`source` CHECK constraint
  plus a separate `simulated` flag on the writer only for non-production builds).

## 4. Backward-compatible schema proposal (not applied)

`telemetry_samples` stays untouched — it is battery BMS data and its contract is
already in use. Inverter energy data is a **different measurement shape** (AC/DC
powers, SOC, mode), so it gets its own tables:

```sql
-- one row per device (the read path for every screen)
CREATE TABLE inverter_latest (
  device_id        text PRIMARY KEY,
  site_id          text NOT NULL,
  organization_id  integer NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  gateway_id       integer REFERENCES gateways(id) ON DELETE SET NULL,
  source           text NOT NULL CHECK (source IN ('CAN','RS485','BLE','SIMULATED')),
  quality          text NOT NULL CHECK (quality IN ('VALID','STALE','INVALID','UNAVAILABLE')),
  measured_at      timestamptz NOT NULL,
  received_at      timestamptz NOT NULL,
  pv_power_kw      numeric(9,3) NOT NULL,
  grid_power_kw    numeric(9,3) NOT NULL,
  battery_power_kw numeric(9,3) NOT NULL,
  load_power_kw    numeric(9,3) NOT NULL,
  battery_soc_pct  numeric(5,2) NOT NULL,
  operating_mode   text NOT NULL,
  alarms           jsonb NOT NULL DEFAULT '[]'::jsonb,
  contract_version text NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inverter_balance CHECK (
    abs(pv_power_kw + grid_power_kw - load_power_kw - battery_power_kw) <= 0.15
  )
);
CREATE INDEX ix_inverter_latest_site ON inverter_latest (site_id);

-- history, same envelope, append-only
CREATE TABLE inverter_telemetry_samples (
  id               bigserial PRIMARY KEY,
  device_id        text NOT NULL,
  site_id          text NOT NULL,
  organization_id  integer NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  message_id       text NOT NULL,
  source           text NOT NULL,
  quality          text NOT NULL,
  measured_at      timestamptz NOT NULL,
  received_at      timestamptz NOT NULL DEFAULT now(),
  pv_power_kw      numeric(9,3) NOT NULL,
  grid_power_kw    numeric(9,3) NOT NULL,
  battery_power_kw numeric(9,3) NOT NULL,
  load_power_kw    numeric(9,3) NOT NULL,
  battery_soc_pct  numeric(5,2) NOT NULL,
  operating_mode   text NOT NULL,
  raw_payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (device_id, message_id)
);
CREATE INDEX ix_inv_samples_device_time ON inverter_telemetry_samples (device_id, measured_at DESC);
CREATE INDEX ix_inv_samples_site_time   ON inverter_telemetry_samples (site_id, measured_at DESC);
CREATE INDEX ix_inv_samples_org_time    ON inverter_telemetry_samples (organization_id, measured_at DESC);

-- pre-aggregated energy, written by the ingestion worker
CREATE TABLE energy_rollups (
  site_id        text NOT NULL,
  device_id      text NOT NULL,
  bucket         text NOT NULL CHECK (bucket IN ('5m','1h','1d')),
  bucket_start   timestamptz NOT NULL,
  production_kwh numeric(12,3) NOT NULL,
  consumption_kwh numeric(12,3) NOT NULL,
  grid_import_kwh numeric(12,3) NOT NULL,
  grid_export_kwh numeric(12,3) NOT NULL,
  battery_charge_kwh numeric(12,3) NOT NULL,
  battery_discharge_kwh numeric(12,3) NOT NULL,
  sample_seconds integer NOT NULL,     -- coverage, so a gap is visible
  source         text NOT NULL,
  PRIMARY KEY (site_id, device_id, bucket, bucket_start)
);
```

Why this is backward compatible:

- No existing table or column changes; `telemetry_samples` keeps its contract.
- New tables are additive; old clients keep working.
- `site_id`/`device_id` are text like the current contract, so the frontend types
  do not change.
- Rollups are derived data and can be rebuilt from history at any time.

## 5. API contracts (proposed, versioned)

All responses carry `contract_version`, and every reading carries
`source`, `quality`, `measured_at`, `received_at`.

### 5.1 Site energy overview

`GET /api/v1/energy/sites/{site_id}/overview`

```json
{
  "contract_version": "site-energy-v1",
  "site": { "id": "site-ba-ria", "name": "Bà Rịa Pilot", "capacity_kwp": 60.0, "timezone": "Asia/Ho_Chi_Minh" },
  "flow": {
    "pv_power_kw": 48.5, "grid_power_kw": -18.0, "battery_power_kw": 27.0, "load_power_kw": 3.5,
    "battery_soc_pct": 74.6, "operating_mode": "charge",
    "source": "CAN", "quality": "VALID",
    "measured_at": "2026-11-17T07:12:40Z", "received_at": "2026-11-17T07:12:41Z"
  },
  "devices": [
    { "device_id": "inv-ba-ria-01", "vendor": "Deye", "model": "SUN-80K-G",
      "source": "CAN", "quality": "VALID", "measured_at": "…", "received_at": "…" }
  ],
  "today": { "production_kwh": 432.7, "consumption_kwh": 200.9, "grid_import_kwh": 10.2,
             "grid_export_kwh": 133.5, "battery_charge_kwh": 200.3, "battery_discharge_kwh": 91.8 },
  "alarms": [{ "code": "GRID_OV", "severity": "WARNING", "raised_at": "…", "cleared_at": null }]
}
```

Rules: `flow` is omitted (not zeroed) when every device is `UNAVAILABLE`; `quality` is
the worst device quality; `today` comes from rollups, never from summing live kW.

### 5.2 Inverter latest snapshot

`GET /api/v1/energy/inverters/{device_id}/telemetry/latest` → the existing
`inverter-telemetry-v1` envelope, unchanged (already implemented in M031).

### 5.3 Bounded historical series

`GET /api/v1/energy/sites/{site_id}/series?from=…&to=…&resolution=5m|15m|1h|1d&device_id=…`

- `from`/`to` required, server clamps the span (`max_points=1000`).
- `resolution` is chosen server-side from the span if omitted.
- Response: `{ "contract_version", "site_id", "resolution", "from", "to", "points": [...] }`
  with `points[].t`, the four powers, SOC, plus `sample_seconds` coverage per bucket.
- Never returns more than 1000 points; the server refuses unbounded ranges (`422`).

### 5.4 Daily summary

`GET /api/v1/energy/sites/{site_id}/daily?from=YYYY-MM-DD&to=YYYY-MM-DD`

```json
{ "contract_version": "site-energy-v1", "site_id": "site-ba-ria", "days": [
  { "day": "2026-11-16", "production_kwh": 430.2, "consumption_kwh": 200.8,
    "grid_import_kwh": 10.2, "grid_export_kwh": 132.5,
    "battery_charge_kwh": 198.8, "battery_discharge_kwh": 91.8,
    "coverage_pct": 99.4, "source": "CAN" } ] }
```

`coverage_pct` makes ingestion gaps explicit instead of hiding them as "low production".

Sign convention is identical in all four endpoints; the existing
`tests/test_energy_contract.py` assertions apply unchanged.

## 6. Retention policy (proposed)

| Tier | Data | Keep | Reason |
|---|---|---|---|
| Raw samples | `inverter_telemetry_samples` | **30 days** | enough for incident forensics at 10 s |
| 5-minute rollups | `energy_rollups` bucket `5m` | **180 days** | month/year charts |
| Hourly rollups | bucket `1h` | **3 years** | warranty + degradation trends |
| Daily rollups | bucket `1d` | **lifetime** | device lifetime energy, tiny rows |
| Snapshot | `inverter_latest` | 1 row/device | read path |

The BMS table keeps the current **7-day** raw policy (unchanged) because the passport
screens only need the latest diagnosis window. If a longer BMS window is ever needed,
add hourly BMS rollups rather than extending raw retention.

Retention runs as a second cron entry (`--apply --days 30`) after the existing
`retention.sh`, and must run **before** the nightly backup so the dump stays small.

## 7. Optimisation recommendations (evidence based)

| # | Finding | Recommendation | Expected effect |
|---|---|---|---|
| 1 | Latest-per-battery is 91 ms at 60k rows / 1,034 ms at 1M | `inverter_latest` snapshot table, upserted on ingest | 0.18 ms (≈5,000×) |
| 2 | Month analytics = **103 KB** uncompressed, 19 KB gzipped | keep the nginx gzip path; add `GZipMiddleware` for direct API clients | −81 % payload |
| 3 | `lifetime` = **1.09 s** because it is generated per request | cache per (site, period) for 60 s + serve from rollups | <50 ms |
| 4 | 7-day rollup query = 250 ms over 1M rows | daily `energy_rollups` | ~2 ms |
| 5 | 24 h series planner picks the time index and filters 138k rows | keep `(device_id, measured_at DESC)` and always include `device_id` | 36 ms → ~4 ms |
| 6 | 1.25 KB/row is dominated by `raw_payload` JSON | store raw payload for 7 days only, or drop cell/temperature JSON from inverter rows | −40 % storage |
| 7 | Overview payload 904 B | already small; add `Cache-Control: private, max-age=10` | fewer refetches |

## 8. Follow-up tasks for CAN integration

1. **CAN adapter** (`gateway-firmware`): decode vendor frames → publish
   `inverter-telemetry-v1` with `source=CAN`; reject frames that break the balance
   invariant at the adapter, not at the server.
2. **Contract test**: replay recorded frames into the adapter and assert the emitted
   JSON against `Contract-Inverter-Telemetry-v1`.
3. **Ingestion worker**: add the inverter topic, idempotency on `(device_id,
   message_id)`, snapshot upsert and rollup accumulation — one PR, feature-flagged.
4. **Migration**: create the three tables above; no changes to existing tables.
5. **Retention job**: second cron entry for 30-day raw + rollup tiers.
6. **Backfill**: none — history starts when CAN goes live; the UI must show
   "no history before <date>" rather than inventing a baseline.
7. **Alarm mapping**: vendor fault codes → the existing event model; unknown codes
   pass through as `vendor_<code>` instead of being dropped.
