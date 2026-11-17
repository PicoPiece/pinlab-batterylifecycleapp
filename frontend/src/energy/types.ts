export type EnergySource = "SIMULATED" | "CAN" | "RS485" | "BLE";
export type EnergyQuality = "VALID" | "STALE" | "INVALID" | "UNAVAILABLE";
export type Period = "day" | "month" | "year" | "lifetime";
export type OperatingMode = "self_use" | "backup" | "charge" | "discharge" | "idle" | "fault";

export interface EnergySite {
  id: string;
  name: string;
  location: string;
  timezone: string;
  capacity_kwp: number;
}

export interface ConnectivityState {
  can: boolean;
  ble: boolean;
  rs485: boolean;
  gateway: boolean;
}

export interface InverterTelemetry {
  contract_version: string;
  site_id: string;
  device_id: string;
  gateway_id: string | null;
  vendor: string;
  model: string;
  serial: string;
  source: EnergySource;
  quality: EnergyQuality;
  measured_at: string;
  received_at: string;
  pv_power_kw: number;
  load_power_kw: number;
  battery_power_kw: number;
  battery_soc_pct: number;
  grid_power_kw: number;
  operating_mode: OperatingMode;
  alarms: string[];
  connectivity: ConnectivityState;
}

export interface EnergyTotals {
  production_kwh: number;
  consumption_kwh: number;
  grid_import_kwh: number;
  grid_export_kwh: number;
  battery_charge_kwh: number;
  battery_discharge_kwh: number;
}

export interface OverviewResponse {
  site: EnergySite;
  device_id: string;
  telemetry: InverterTelemetry;
  today: EnergyTotals;
  simulated: boolean;
}

export interface SeriesPoint {
  t: string;
  pv_power_kw: number;
  load_power_kw: number;
  battery_power_kw: number;
  battery_soc_pct: number;
  grid_power_kw: number;
}

export interface AnalyticsResponse {
  contract_version: string;
  site_id: string;
  period: Period;
  source: EnergySource;
  simulated: boolean;
  site_timezone?: string;
  resolution: string;
  totals: EnergyTotals;
  series: SeriesPoint[];
}

export interface EnergyDevice {
  id: string;
  kind: "battery" | "gateway" | "inverter";
  display_name: string;
  status: string;
  site_id: string | null;
  simulated: boolean;
  detail: Record<string, unknown>;
}

export interface InverterDetail {
  simulated: boolean;
  device: {
    id: string;
    display_name: string;
    vendor: string;
    model: string;
    serial: string;
    rated_kw: number;
    site_id: string;
  };
  telemetry: InverterTelemetry;
  connectivity: Record<string, { available: boolean; state: string; note: string; gateway_id?: string }>;
  capabilities: { key: string; supported: boolean; provenance: string }[];
}

export interface ConfigurationField {
  key: string;
  label: string;
  unit: string | null;
  supported: boolean;
  writable: boolean;
  value: string | null;
  desired: string | null;
  reported: string | null;
  verified: string | null;
  source: string;
  last_read_at: string | null;
}

export interface ConfigurationResponse {
  device_id: string;
  simulated: boolean;
  read_only: boolean;
  last_read_at: string;
  quick: ConfigurationField[];
  professional: ConfigurationField[];
  audit: { at: string; actor: string; action: string; result: string; note: string }[];
  workflow: string[];
}

export interface PreviewResponse {
  device_id: string;
  dry_run: boolean;
  write_performed: boolean;
  applied: boolean;
  changes: { key: string; to: string; state: string }[];
  blocked: { key: string; reason: string }[];
  requires: string[];
  note: string;
}

export interface EnergyEvent {
  id: string;
  device_id: string;
  kind: string;
  severity: "info" | "warning" | "critical";
  source: string;
  title: string;
  detail: string;
  at: string;
}

export interface EnergyBreakdown {
  production_kwh: number;
  consumption_kwh: number;
  pv_to_load_kwh: number;
  pv_to_batt_kwh: number;
  pv_to_grid_kwh: number;
  batt_to_load_kwh: number;
  grid_to_load_kwh: number;
  batt_from_grid_kwh: number;
  grid_import_kwh: number;
  grid_export_kwh: number;
  battery_charge_kwh: number;
  battery_discharge_kwh: number;
  self_consumption_pct: number | null;
  self_sufficiency_pct: number | null;
}

export interface InsightBucket {
  key: string;
  label: string;
  start: string;
  production_kwh: number;
  consumption_kwh: number;
  grid_import_kwh: number;
  grid_export_kwh: number;
  battery_charge_kwh: number;
  battery_discharge_kwh: number;
}

export interface SavingsAssumptions {
  tariff_import_vnd_per_kwh: number;
  currency: string;
  assumption_source: string;
  billable: boolean;
  export_credit_vnd: number;
  export_reason: string;
}

export interface SavingsEstimate {
  savings_vnd: number | null;
  bill_without_pv_vnd: number | null;
  bill_with_pv_vnd: number | null;
  self_supplied_kwh: number | null;
  assumptions: SavingsAssumptions;
  disclaimer: string;
}

export interface InsightsResponse {
  contract_version: string;
  site_id: string;
  device_id: string;
  period: "day" | "month" | "year";
  source: EnergySource;
  quality: EnergyQuality;
  simulated: boolean;
  site_timezone: string;
  measured_at: string;
  received_at: string;
  breakdown: EnergyBreakdown | null;
  buckets: InsightBucket[];
  savings: SavingsEstimate | null;
}
