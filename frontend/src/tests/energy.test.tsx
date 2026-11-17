import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EnergyFlow } from "../energy/components/EnergyFlow";
import { QualityPill, SimulatedPill } from "../energy/components/Pills";
import type { InverterTelemetry } from "../energy/types";

const LABELS = {
  pv: "Solar PV", grid: "Grid", load: "Load", battery: "Battery",
  importLabel: "import", exportLabel: "export", charge: "charging",
  discharge: "discharging", energyFlow: "Energy flow",
  simulated: "SIMULATED", valid: "Valid", stale: "Stale", unavailable: "Unavailable",
  demoNotice: "demo",
};

function telemetry(overrides: Partial<InverterTelemetry> = {}): InverterTelemetry {
  return {
    contract_version: "inverter-telemetry-v1",
    site_id: "site-cergy",
    device_id: "inv-cergy-01",
    gateway_id: "GW-000001",
    vendor: "Deye",
    model: "SUN-5K",
    serial: "SIM-1",
    source: "SIMULATED",
    quality: "VALID",
    measured_at: "2026-11-17T10:00:00Z",
    received_at: "2026-11-17T10:00:04Z",
    pv_power_kw: 3.2,
    load_power_kw: 1.1,
    battery_power_kw: 1.4,
    battery_soc_pct: 62,
    grid_power_kw: -0.7,
    operating_mode: "charge",
    alarms: [],
    connectivity: { can: false, ble: false, rs485: false, gateway: true },
    ...overrides,
  };
}

describe("energy flow sign convention", () => {
  it("shows export when grid power is negative", () => {
    render(<EnergyFlow telemetry={telemetry({ grid_power_kw: -0.7 })} labels={LABELS} />);
    expect(screen.getByText("export")).toBeTruthy();
    expect(screen.getByText("0.70 kW")).toBeTruthy();
  });

  it("shows import when grid power is positive", () => {
    render(<EnergyFlow telemetry={telemetry({ grid_power_kw: 1.25 })} labels={LABELS} />);
    expect(screen.getByText("import")).toBeTruthy();
    expect(screen.getByText("1.25 kW")).toBeTruthy();
  });

  it("shows charging when battery power is positive and discharging when negative", () => {
    const { rerender } = render(<EnergyFlow telemetry={telemetry({ battery_power_kw: 1.4 })} labels={LABELS} />);
    expect(screen.getByText("charging")).toBeTruthy();
    rerender(<EnergyFlow telemetry={telemetry({ battery_power_kw: -2.2 })} labels={LABELS} />);
    expect(screen.getByText("discharging")).toBeTruthy();
    expect(screen.getByText("2.20 kW")).toBeTruthy();
  });

  it("does not animate when telemetry is not VALID", () => {
    const { container } = render(<EnergyFlow telemetry={telemetry({ quality: "STALE" })} labels={LABELS} />);
    expect(container.querySelectorAll(".flow-active").length).toBe(0);
  });

  it("animates valid, non-trivial flows", () => {
    const { container } = render(<EnergyFlow telemetry={telemetry()} labels={LABELS} />);
    expect(container.querySelectorAll(".flow-active").length).toBeGreaterThan(0);
  });
});

describe("simulated labelling", () => {
  it("renders the SIMULATED pill", () => {
    render(<SimulatedPill labels={LABELS} />);
    expect(screen.getByText("SIMULATED")).toBeTruthy();
  });

  it("renders quality states", () => {
    const { rerender } = render(<QualityPill quality="VALID" labels={LABELS} />);
    expect(screen.getByText("Valid")).toBeTruthy();
    rerender(<QualityPill quality="STALE" labels={LABELS} />);
    expect(screen.getByText("Stale")).toBeTruthy();
    rerender(<QualityPill quality="UNAVAILABLE" labels={LABELS} />);
    expect(screen.getByText("Unavailable")).toBeTruthy();
  });
});
