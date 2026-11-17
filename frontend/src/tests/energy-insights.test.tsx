import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EnergyAllocation } from "../energy/components/EnergyAllocation";
import { SavingsCard } from "../energy/components/SavingsCard";
import type { EnergyBreakdown, SavingsEstimate } from "../energy/types";

const LABELS: Record<string, string> = {
  consumptionBySource: "Consumption",
  pvDestination: "PV production",
  fromPv: "From PV",
  fromBattery: "From battery",
  fromGrid: "From grid",
  toLoad: "To load",
  toBattery: "To battery",
  toGrid: "To grid",
  selfConsumption: "Self-consumption",
  selfSufficiency: "Self-sufficiency",
  notMetered: "not metered",
  unavailableBanner: "No recent telemetry for this inverter.",
  savingsTitle: "Estimated savings",
  savingsDemo: "Estimate",
  savingsFormula: "avoided grid import",
  tariffAssumption: "Tariff assumption",
  savingsDisclaimer: "Estimated avoided grid import at a demo tariff. Not a bill.",
  billWithoutPv: "Bill without PV",
  billWithPv: "Bill with PV",
};

const breakdown: EnergyBreakdown = {
  production_kwh: 100,
  consumption_kwh: 60,
  pv_to_load_kwh: 20,
  pv_to_batt_kwh: 30,
  pv_to_grid_kwh: 50,
  batt_to_load_kwh: 35,
  grid_to_load_kwh: 5,
  batt_from_grid_kwh: 0,
  grid_import_kwh: 5,
  grid_export_kwh: 50,
  battery_charge_kwh: 30,
  battery_discharge_kwh: 35,
  self_consumption_pct: 50,
  self_sufficiency_pct: 91.7,
};

const savings: SavingsEstimate = {
  savings_vnd: 117_865,
  bill_without_pv_vnd: 128_580,
  bill_with_pv_vnd: 10_715,
  self_supplied_kwh: 60,
  assumptions: {
    tariff_import_vnd_per_kwh: 2143,
    currency: "VND",
    assumption_source: "demo_assumption",
    billable: false,
    export_credit_vnd: 0,
    export_reason: "no_feed_in_tariff_source",
  },
  disclaimer: "Estimated avoided grid import at a demo tariff. Not a bill.",
};

describe("daily energy summary", () => {
  it("shows both allocations with their totals", () => {
    render(<EnergyAllocation breakdown={breakdown} labels={LABELS} />);
    expect(screen.getByText("Consumption")).toBeTruthy();
    expect(screen.getByText("PV production")).toBeTruthy();
    expect(screen.getByText("60.0")).toBeTruthy();
    expect(screen.getByText("100.0")).toBeTruthy();
  });

  it("never turns a missing breakdown into zeros", () => {
    const { container } = render(<EnergyAllocation breakdown={null} labels={LABELS} />);
    expect(container.querySelector(".alloc-track")).toBeNull();
    expect(screen.getByText(LABELS.unavailableBanner)).toBeTruthy();
  });

  it("does not double count battery charging as consumption", () => {
    render(<EnergyAllocation breakdown={breakdown} labels={LABELS} />);
    const rows = [...document.querySelectorAll(".alloc-row")];
    const consumption = rows[0].textContent ?? "";
    // pv_to_batt (30) belongs to the production bar only
    expect(consumption).toContain("20.0");
    expect(consumption).toContain("35.0");
    expect(consumption).not.toContain("30.0");
  });

  it("renders ratios as percentages and dashes when undefined", () => {
    const { rerender } = render(<EnergyAllocation breakdown={breakdown} labels={LABELS} />);
    expect(screen.getByText("91.7%")).toBeTruthy();
    rerender(
      <EnergyAllocation
        breakdown={{ ...breakdown, self_consumption_pct: null, self_sufficiency_pct: null }}
        labels={LABELS}
      />,
    );
    expect(screen.getAllByText("—").length).toBe(2);
  });
});

describe("savings estimate", () => {
  it("labels the amount as an estimate and states the tariff assumption", () => {
    render(<SavingsCard savings={savings} labels={LABELS} />);
    expect(screen.getByText("Estimate")).toBeTruthy();
    expect(screen.getByText(/117\.865/)).toBeTruthy();
    // savings must differ from the raw bill
    expect(screen.getByText(/128\.580/)).toBeTruthy();
    expect(screen.getByText(/2143 VND\/kWh/)).toBeTruthy();
    expect(screen.getByText(/Not a bill/)).toBeTruthy();
  });

  it("shows the avoided import formula, not a tariff claim", () => {
    render(<SavingsCard savings={savings} labels={LABELS} />);
    expect(screen.getByText(/60\.0 kWh ×/)).toBeTruthy();
    expect(screen.getByText("avoided grid import")).toBeTruthy();
  });

  it("renders an unavailable state instead of a zero amount", () => {
    const { container } = render(<SavingsCard savings={null} labels={LABELS} />);
    expect(container.querySelector(".savings-amount")).toBeNull();
    expect(screen.getByText(LABELS.unavailableBanner)).toBeTruthy();
  });
});
