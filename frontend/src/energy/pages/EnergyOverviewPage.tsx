import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { StatCard } from "../../components/StatCard";
import { formatInZone, zoneLabel } from "../format";
import { EnergyFlow } from "../components/EnergyFlow";
import { QualityPill, SimulatedPill, SourcePill } from "../components/Pills";
import { SiteSelector } from "../components/SiteSelector";
import { useEnergyLabels } from "../labels";
import type { EnergyQuality, EnergySite, OverviewResponse } from "../types";

const QUALITY_OPTIONS: EnergyQuality[] = ["VALID", "STALE", "UNAVAILABLE"];

export function EnergyOverviewPage() {
  const L = useEnergyLabels();
  const [sites, setSites] = useState<EnergySite[]>([]);
  const [siteId, setSiteId] = useState("");
  const [quality, setQuality] = useState<EnergyQuality>("VALID");
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.energySites()
      .then((rows) => {
        if (!active) return;
        setSites(rows);
        setSiteId((current) => current || rows[0]?.id || "");
      })
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!siteId) return;
    let active = true;
    setLoading(true);
    api.energyOverview(siteId, quality)
      .then((row) => { if (active) { setData(row); setError(""); } })
      .catch((err: Error) => { if (active) setError(err.message); })
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [siteId, quality]);

  const t = data?.telemetry;
  const totals = data?.today;
  const modeLabel = useMemo(() => {
    if (!t) return "—";
    return t.operating_mode.replace("_", " ");
  }, [t]);

  if (error) return <ErrorState message={error} />;
  if (loading && !data) return <Loading label={L.loading} />;
  if (!data || !t) return <ErrorState message={L.errorTitle} />;

  const online = t.quality === "VALID";

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{data.site.name}</h1>
          <p className="muted">{L.subtitle}</p>
        </div>
        <div className="energy-head-controls">
          <SiteSelector sites={sites} value={siteId} onChange={setSiteId} label={L.site} />
          <label className="energy-site-select">
            <span>{L.quality} (demo)</span>
            <select
              aria-label="preview telemetry quality"
              value={quality}
              onChange={(event) => setQuality(event.target.value as EnergyQuality)}
            >
              {QUALITY_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <div className="energy-pill-row">
        <SimulatedPill labels={L} />
        <SourcePill source={t.source} labels={L} />
        <QualityPill quality={t.quality} labels={L} />
        <span className={`energy-pill ${online ? "energy-pill-ok" : "energy-pill-bad"}`}>
          {online ? L.online : L.offline}
        </span>
        <span className="muted small">{L.lastUpdate}: {formatInZone(t.measured_at, data.site.timezone)}{zoneLabel(data.site.timezone)}</span>
      </div>

      {t.quality === "STALE" ? <p className="energy-banner energy-banner-warn">{L.staleBanner}</p> : null}
      {t.quality === "UNAVAILABLE" ? <p className="energy-banner energy-banner-bad">{L.unavailableBanner}</p> : null}

      <div className="energy-kpi-grid">
        <StatCard label={L.pv} value={`${t.pv_power_kw.toFixed(2)} kW`} tone="amber" />
        <StatCard label={L.grid} value={`${t.grid_power_kw.toFixed(2)} kW`} tone="blue"
                   hint={t.grid_power_kw >= 0 ? L.importLabel : L.exportLabel} />
        <StatCard label={L.load} value={`${t.load_power_kw.toFixed(2)} kW`} tone="teal" />
        <StatCard label={L.battery} value={`${t.battery_power_kw.toFixed(2)} kW`}
                   hint={t.battery_power_kw >= 0 ? L.charge : L.discharge} />
        <StatCard label={L.soc} value={`${t.battery_soc_pct.toFixed(1)} %`} />
      </div>

      <div className="energy-split">
        <div className="card">
          <div className="card-head">
            <h3>{L.energyFlow}</h3>
            <Link className="link" to={`/energy/devices/${t.device_id}`}>{L.openDetail}</Link>
          </div>
          <EnergyFlow telemetry={t} labels={L} />
        </div>

        <div className="card">
          <div className="card-head"><h3>{L.breakdown}</h3></div>
          <dl className="energy-totals">
            <div><dt>{L.productionToday}</dt><dd>{(totals?.production_kwh ?? 0).toFixed(1)} kWh</dd></div>
            <div><dt>{L.consumptionToday}</dt><dd>{(totals?.consumption_kwh ?? 0).toFixed(1)} kWh</dd></div>
            <div><dt>{L.batteryCharge}</dt><dd>{(totals?.battery_charge_kwh ?? 0).toFixed(1)} kWh</dd></div>
            <div><dt>{L.batteryDischarge}</dt><dd>{(totals?.battery_discharge_kwh ?? 0).toFixed(1)} kWh</dd></div>
            <div><dt>{L.gridImport}</dt><dd>{(totals?.grid_import_kwh ?? 0).toFixed(1)} kWh</dd></div>
            <div><dt>{L.gridExport}</dt><dd>{(totals?.grid_export_kwh ?? 0).toFixed(1)} kWh</dd></div>
          </dl>
          <p className="muted small">{L.operatingMode}: <strong>{modeLabel}</strong></p>
          <p className="muted small">{L.device}: {data.device_id}</p>
        </div>
      </div>
    </section>
  );
}
