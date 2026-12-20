import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { DeviceIdentityCard } from "../components/DeviceIdentityCard";
import { I18nProvider } from "../i18n";

vi.mock("../api", () => ({
  api: {
    deviceIdentity: vi.fn(),
  },
}));

function renderWithI18n(node: ReactNode) {
  return render(<I18nProvider>{node}</I18nProvider>);
}

describe("DeviceIdentityCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows gateway and BMS identity fields with Unknown fallbacks", async () => {
    (api.deviceIdentity as ReturnType<typeof vi.fn>).mockResolvedValue({
      battery_id: 17,
      asset_id: "PL-APESS-0001",
      gateway_id: "GW-000001",
      battery_slot: 0,
      gateway: {
        mac: "28:84:85:87:db:ec",
        hardware_model: "ESP32-S3",
        hardware_revision: null,
        firmware_version: "0.6.0",
        firmware_commit: null,
        identity_source: "gateway_boot",
        last_seen_at: "2026-11-16T10:00:00Z",
      },
      bms: {
        serial_number: "BMS-001",
        device_type: "BMS",
        hardware_version: null,
        firmware_version: "BMS-1.2.3",
        protocol: "PYLON_485",
        identity_source: "gateway_boot",
        last_seen_at: "2026-11-16T10:00:00Z",
        model: "P16S200A",
        software: "P16S200A-31581-2.30",
        ble_mac: "24:86:02:6a:20:aa",
        rs485_address: 2,
        identity_verified: true,
      },
      last_seen_at: "2026-11-16T10:00:00Z",
      identity_source: "gateway_boot",
    });
    renderWithI18n(
      <DeviceIdentityCard batteryId={17} gatewayId="GW-000001" connectivity="online" telemetryLastSeenAt={null} />,
    );
    expect(await screen.findByText("BMS-001")).toBeTruthy();
    expect(screen.getByText("0.6.0")).toBeTruthy();
    expect(screen.getByText("BMS-1.2.3")).toBeTruthy();
    // MAC must be rendered (Mission 030 regression: it was missing from the card)
    expect(screen.getByText("28:84:85:87:db:ec")).toBeTruthy();
    expect(screen.getByText("P16S200A")).toBeTruthy();
    expect(screen.getByText("P16S200A-31581-2.30")).toBeTruthy();
    expect(screen.getByText("24:86:02:6a:20:aa")).toBeTruthy();
    expect(screen.getAllByText("Chưa rõ").length).toBeGreaterThanOrEqual(2);
  });
});
