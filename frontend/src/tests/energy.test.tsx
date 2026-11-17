import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EnergyScene } from "../energy/components/EnergyScene";
import { QualityPill, SimulatedPill } from "../energy/components/Pills";
import type { InverterTelemetry } from "../energy/types";

const LABELS = {
  pv: "Solar PV",
  grid: "Grid",
  battery: "Battery",
  load: "Load",
  energyFlow: "Energy flow",
  importLabel: "import",
  exportLabel: "export",
  charge: "charging",
  discharge: "discharging",
  unavailableShort: "— —",
  simulated: "SIMULATED",
  valid: "Valid",
  stale: "Stale",
  unavailable: "Unavailable",
  demoNotice: "demo",
};

function telemetry(overrides: Partial<InverterTelemetry> = {}): InverterTelemetry {
  return {
    contract_version: "inverter-telemetry-v1",
    site_id: "site-ba-ria",
    device_id: "inv-ba-ria-01",
    gateway_id: "GW-000001",
    vendor: "Deye",
    model: "SUN-80K-G",
    serial: "SIM-1",
    source: "SIMULATED",
    quality: "VALID",
    measured_at: "2026-11-17T10:00:00Z",
    received_at: "2026-11-17T10:00:04Z",
    pv_power_kw: 54.6,
    load_power_kw: 4.0,
    battery_power_kw: 30.4,
    battery_soc_pct: 78.2,
    grid_power_kw: -20.2,
    operating_mode: "charge",
    alarms: [],
    connectivity: { can: false, ble: false, rs485: false, gateway: true },
    ...overrides,
  };
}

const edge = (container: HTMLElement, key: string) =>
  container.querySelector(`[data-edge="${key}"]`) as SVGGElement;

const arrowEnd = (container: HTMLElement, key: string): [number, number] | null => {
  const arrow = edge(container, key)?.querySelector(".scene-arrow");
  const transform = arrow?.getAttribute("transform");
  if (!transform) return null;
  const m = transform.match(/translate\(([-\d.]+) ([-\d.]+)\)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

describe("energy scene — sign convention drives the arrows", () => {
  it("imports into the inverter when grid power is positive", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry({ grid_power_kw: 12.5 })} labels={LABELS} />,
    );
    const end = arrowEnd(container, "grid");
    // arrow must land on the inverter body (x ≈ 227 at the mobile layout)
    expect(end?.[0]).toBeGreaterThan(200);
    expect(end?.[0]).toBeLessThan(260);
  });

  it("exports toward the grid card when grid power is negative", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry({ grid_power_kw: -20.2 })} labels={LABELS} />,
    );
    const end = arrowEnd(container, "grid");
    // arrow must land next to the grid card (x ≈ 282 at the mobile layout)
    expect(end?.[0]).toBeGreaterThan(270);
  });

  it("charges toward the battery and discharges toward the inverter", () => {
    const { container, rerender } = render(
      <EnergyScene telemetry={telemetry({ battery_power_kw: 30.4 })} labels={LABELS} />,
    );
    expect(arrowEnd(container, "battery")?.[0]).toBeLessThan(120);

    rerender(<EnergyScene telemetry={telemetry({ battery_power_kw: -18.3 })} labels={LABELS} />);
    // discharging: the arrow moves back to the inverter body (x ≈ 163)
    expect(arrowEnd(container, "battery")?.[0]).toBeGreaterThan(150);
    expect(arrowEnd(container, "battery")?.[0]).toBeLessThan(200);
  });

  it("draws no arrow for a channel sitting at zero", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry({ grid_power_kw: 0 })} labels={LABELS} />,
    );
    expect(edge(container, "grid").classList.contains("is-live")).toBe(false);
    expect(edge(container, "grid").querySelector(".scene-arrow")).toBeNull();
    expect(edge(container, "grid").querySelector(".scene-particle")).toBeNull();
  });
});

describe("energy scene — quality states", () => {
  it("shows dashes instead of zero when telemetry is unavailable", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry({ quality: "UNAVAILABLE" })} labels={LABELS} />,
    );
    expect(container.textContent).toContain("— —");
    expect(container.querySelectorAll(".scene-arrow").length).toBe(0);
  });

  it("suppresses the animation when telemetry is stale", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry({ quality: "STALE" })} labels={LABELS} />,
    );
    expect(container.querySelectorAll(".scene-particle").length).toBe(0);
    expect(container.querySelectorAll(".scene-edge.is-live").length).toBe(0);
    // values are still readable
    expect(container.textContent).toContain("54.6");
  });

  it("animates live flows only when motion is allowed", () => {
    const { container: moving } = render(<EnergyScene telemetry={telemetry()} labels={LABELS} motion />);
    expect(moving.querySelectorAll(".scene-particle").length).toBeGreaterThan(0);

    const { container: still } = render(
      <EnergyScene telemetry={telemetry()} labels={LABELS} motion={false} />,
    );
    expect(still.querySelectorAll(".scene-particle").length).toBe(0);
    expect(still.querySelectorAll(".scene-edge.is-live").length).toBe(4);
  });
});

describe("energy scene — content", () => {
  it("renders every node label and the commercial inverter caption", () => {
    render(<EnergyScene telemetry={telemetry()} labels={LABELS} />);
    for (const label of [LABELS.pv, LABELS.grid, LABELS.battery, LABELS.load]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("CERGY")).toBeTruthy();
  });

  it("shows SOC on the battery node only", () => {
    const { container } = render(<EnergyScene telemetry={telemetry()} labels={LABELS} />);
    const soc = container.querySelectorAll(".scene-soc");
    expect(soc.length).toBe(1);
    expect(soc[0].textContent).toBe("78.2%");
    expect(soc[0].closest("[data-node]")?.getAttribute("data-node")).toBe("battery");
  });

  it("renders the desktop composition with wider spacing, not a stretched phone", () => {
    const { container } = render(
      <EnergyScene telemetry={telemetry()} labels={LABELS} variant="desktop" />,
    );
    const viewBox = container.querySelector("svg")?.getAttribute("viewBox");
    expect(viewBox).toBe("0 0 760 440");
    const pvCard = container.querySelector('[data-node="pv"] .scene-card');
    expect(Number(pvCard?.getAttribute("width"))).toBe(108);
  });
});

describe("simulated labelling", () => {
  it("renders the simulated pill with the supplied label", () => {
    render(<SimulatedPill labels={LABELS} />);
    expect(screen.getByText("SIMULATED")).toBeTruthy();
  });

  it("maps quality to a tone", () => {
    const { container, rerender } = render(<QualityPill quality="VALID" labels={LABELS} />);
    expect(container.textContent).toBe("Valid");
    rerender(<QualityPill quality="STALE" labels={LABELS} />);
    expect(container.textContent).toBe("Stale");
  });
});
