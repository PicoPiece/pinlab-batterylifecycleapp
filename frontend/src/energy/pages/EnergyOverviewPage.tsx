import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { EnergyFlow } from "../components/EnergyFlow";
import { SimulatedPill } from "../components/Pills";
import { SiteSelector } from "../components/SiteSelector";
import { formatInZone, zoneLabel } from "../format";
import { useEnergyLabels } from "../labels";
import type { EnergyQuality, EnergySite, OverviewResponse } from "../types";

const QUALITY_OPTIONS: EnergyQuality[] = ["VALID", "STALE", "UNAVAILABLE"];

function SocRing({ value }: { value: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <svg viewBox="0 0 120 120" className="soc-ring" role="img" aria-label={`SOC ${pct}%`}>
      <circle cx="60" cy="60" r={r} className="soc-ring-track" />
      <circle
        cx="60" cy="60" r={r}
        className="soc-ring-fill"
        strokeDasharray={`${(c * pct) / 100} ${c}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" className="soc-ring-value">{pct.toFixed(0)}<tspan className="soc-ring-unit">%</tspan></text>
      <text x="60" y="78" className="soc-ring-label">SOC</text>
    </svg>
  );
}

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
  const modeLabel = useMemo(() => (t ? t.operating_mode.replace("_", " ") : "—"), [t]);

  if (error) return <ErrorState message={error} />;
  if (loading && !data) return <Loading label={L.loading} />;
  if (!data || !t) return <ErrorState message={L.errorTitle} />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{data.site.name}</h1>
          <p className="muted">{L.subtitle} · {data.site.capacity_kwp.toFixed(0)} kWp · {data.site.location}</p>
        </div>
        <div className="energy-head-controls">
          <SiteSelector sites={sites} value={siteId} onChange={setSiteId} label={L.site} />
        </div>
      </header>

      <div className="energy-pill-row">
        <SimulatedPill labels={L} />
        <label className="energy-inline-select">
          <span>{L.quality}</span>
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
        <span className="muted small">
          {L.lastUpdate} {formatInZone(t.measured_at, data.site.timezone)}{zoneLabel(data.site.timezone)}
        </span>
      </div>

      {t.quality === "STALE" ? <p className="energy-banner energy-banner-warn">{L.staleBanner}</p> : null}
      {t.quality === "UNAVAILABLE" ? <p className="energy-banner energy-banner-bad">{L.unavailableBanner}</p> : null}

      <EnergyFlow telemetry={t} labels={L} capacityLabel={`${data.site.capacity_kwp.toFixed(0)} kWp`} />

      <div className="energy-section">
        <div className="energy-section-head">
          <h2>{L.breakdown}</h2>
          <span className="muted">{L.productionToday} · {L.consumptionToday}</span>
        </div>
        <div className="energy-today">
          <div className="today-card today-pv">
            <span className="today-label">{L.productionToday}</span>
            <span className="today-value">{(totals?.production_kwh ?? 0).toFixed(1)}<small>kWh</small></span>
          </div>
          <div className="today-card today-load">
            <span className="today-label">{L.consumptionToday}</span>
            <span className="today-value">{(totals?.consumption_kwh ?? 0).toFixed(1)}<small>kWh</small></span>
          </div>
          <div className="today-card today-batt">
            <span className="today-label">{L.batteryCharge}</span>
            <span className="today-value">{(totals?.battery_charge_kwh ?? 0).toFixed(1)}<small>kWh</small></span>
            <span className="today-sub">{L.batteryDischarge} · {(totals?.battery_discharge_kwh ?? 0).toFixed(1)} kWh</span>
          </div>
          <div className="today-card today-grid">
            <span className="today-label">{L.gridImport}</span>
            <span className="today-value">{(totals?.grid_import_kwh ?? 0).toFixed(1)}<small>kWh</small></span>
            <span className="today-sub">{L.gridExport} · {(totals?.grid_export_kwh ?? 0).toFixed(1)} kWh</span>
          </div>
        </div>
      </div>

      <div className="energy-chart-grid">
        <div className="energy-surface">
          <div className="card-head"><h3>{L.battery}</h3>
            <span className="muted small">{L.operatingMode}: <strong>{modeLabel}</strong></span></div>
          <div className="soc-panel">
            <SocRing value={t.battery_soc_pct} />
            <div className="soc-meta">
              <div><span className="strip-label">{L.battery}</span><span className="strip-value">
                {Math.abs(t.battery_power_kw).toFixed(1)}<small>kW</small></span></div>
              <div><span className="strip-label">{L.power}</span><span className="strip-sub">
                {t.battery_power_kw >= 0 ? L.charge : L.discharge}</span></div>
            </div>
          </div>
        </div>

        <div className="energy-surface">
          <div className="card-head"><h3>{L.device}</h3></div>
          <ul className="energy-conn-list">
            <li>
              <div><strong>{data.device_id}</strong>
                <p className="muted small">{data.site.name} · {L.inverter}</p></div>
              <Link className="link" to={`/energy/devices/${t.device_id}`}>{L.openDetail}</Link>
            </li>
            <li>
              <div><strong>{L.source}</strong>
                <p className="muted small">{t.source} · {t.contract_version}</p></div>
              <span className={`energy-pill ${t.quality === "VALID" ? "energy-pill-ok" : "energy-pill-warn"}`}>
                {t.quality}
              </span>
            </li>
            <li>
              <div><strong>{L.gateway}</strong>
                <p className="muted small">{t.gateway_id ?? "—"}</p></div>
              <span className="energy-pill energy-pill-neutral">{t.connectivity.gateway ? "linked" : "no link"}</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
