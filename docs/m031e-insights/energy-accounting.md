# M031E — Energy accounting audit (before any breakdown is derived)

Status: **definition** — the equations below are what the API and the UI are
implemented against. Every number shown in the Daily Summary, the grouped bars and
the savings card must be reproducible from these rules.

## 1. Quantities and units

| Symbol | Meaning | Unit |
|---|---|---|
| `pv`, `grid`, `batt`, `load` | instantaneous power from `inverter-telemetry-v1` | **kW** |
| `E.*` | energy obtained by integrating power over time | **kWh** |
| `dt` | interval between two consecutive samples | hours |

**kW ≠ kWh.** A kW reading is a rate; it may only become energy through
`∫ P dt`. The API never sums kW samples — `integrate_kwh()` (trapezoidal) is the
single place energy is produced. Sample cadence in the simulator is 5 min (day),
30 min (month), 3 h (year), so naive summation would over-count by 12×, 2×, 1/3×.

Sign convention (unchanged from `inverter-telemetry-v1`):

```
pv_power_kw      ≥ 0   always production
grid_power_kw    +     import from grid      −  export to grid
battery_power_kw +     charging into battery −  discharging from battery
load_power_kw    ≥ 0   site consumption
balance: pv + grid = load + batt   (|error| ≤ 0.15 kW)
```

## 2. Flow allocation (no double counting)

At **every** sample the measured powers are decomposed into the actual energy paths.
This is an allocation, not a second measurement — the paths must sum back to the
measured powers exactly.

Let `chg = max(batt, 0)`, `dis = max(-batt, 0)`, `imp = max(grid, 0)`,
`exp = max(-grid, 0)`.

```
# PV destination
pv_to_load  = min(pv, load)
pv_to_batt  = min(chg, pv - pv_to_load)          # only surplus PV may charge
pv_to_grid  = max(0, pv - pv_to_load - pv_to_batt)

# Battery charging not covered by PV (grid charging). Not used by this plant,
# but the term exists so the identity holds for any future topology.
batt_from_grid = chg - pv_to_batt

# Load sources
grid_to_load = min(imp, load - pv_to_load)
batt_to_load = dis
residual     = load - pv_to_load - grid_to_load - batt_to_load   # must be ~0
```

Identities enforced by tests after integration:

```
E.production      = E.pv_to_load + E.pv_to_batt + E.pv_to_grid
E.consumption     = E.pv_to_load + E.batt_to_load + E.grid_to_load
E.grid_import     = E.grid_to_load  + E.batt_from_grid
E.grid_export     = E.pv_to_grid
E.battery_charge  = E.pv_to_batt    + E.batt_from_grid
E.battery_discharge = E.batt_to_load
```

**The double-count trap.** `pv_to_batt` and `batt_to_load` are the *same physical
kWh* later in the day. They appear on **different sides** of the ledger:

- `pv_to_batt` belongs to the *production destination* bar (where PV went);
- `batt_to_load` belongs to the *consumption source* bar (where load came from).

They must never be added together, and the savings formula (§4) must not credit both.

## 3. Derived ratios

```
self_consumption = (E.pv_to_load + E.pv_to_batt) / E.production      # PV not exported
self_sufficiency = (E.pv_to_load + E.batt_to_load) / E.consumption   # load not imported
```

Both are 0–100 %, clamped, and return `null` when the denominator is 0 (e.g. night
with no PV, or an unmetered channel) — **not** 0 %, which would read as "0 % self
sufficient" instead of "not applicable".

## 4. Savings (estimated, never a bill)

The card answers one question: *how much grid import did the PV + battery avoid?*

```
bill_without_pv = E.consumption  × tariff_import
bill_with_pv    = E.grid_import  × tariff_import
savings         = bill_without_pv − bill_with_pv
                = (E.consumption − E.grid_import) × tariff_import
                = (E.pv_to_load + E.batt_to_load) × tariff_import
```

Export revenue is **not** added: the contract has no feed-in tariff source, so any
export credit would be invented. The API returns `export_credit = 0` with
`export_reason: "no_feed_in_tariff_source"`.

`tariff_import` is an **assumption**, not a fact:

- returned by the API as `assumptions`, never hard-coded in the UI;
- labelled `assumption_source: "demo_assumption"` and `billable: false`;
- the UI must display "DEMO" and the tariff value + unit next to the amount;
- changing the tariff must change the number without a code change.

## 5. Missing / degraded data

| Situation | Behaviour |
|---|---|
| `quality = UNAVAILABLE` | breakdown values are `null`; UI shows `—`; no savings amount |
| `quality = STALE` | values kept, flagged stale, savings marked "cập nhật cuối" |
| a channel is not metered (e.g. no backup-load meter) | the channel is `null`, never 0 |
| period with no samples | `null`, not a zero-filled gap |

A zero means *measured zero*. Absence of data is never rendered as zero.

## 6. Period bucketing

Day → 24 hourly buckets, Month → one bucket per day, Year → one bucket per month.
An interval that crosses a bucket boundary is split proportionally, so

```
Σ buckets.production_kwh == E.production_kwh   (±0.01 rounding)
```

is exact and asserted by tests. Bucket sums feed the grouped bar chart; totals feed
the summary panel. Both come from the same allocation, so the chart can never
disagree with the panel.
