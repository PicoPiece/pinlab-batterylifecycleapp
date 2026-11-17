import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, isAbortError } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { EnergyScene } from "../components/EnergyScene";
import { SimulatedPill } from "../components/Pills";
import { SiteSelector } from "../components/SiteSelector";
import { formatTimeInZone, freshnessLabel, zoneLabel } from "../format";
import { useAutoRefresh, useIsDesktop, useNow, useOnlineStatus, usePrefersReducedMotion } from "../hooks";
import { EnergySkeleton } from "../components/EnergySkeleton";
import { useEnergyLabels } from "../labels";
import type { EnergyQuality, EnergySite, OverviewResponse } from "../types";

const QUALITY_OPTIONS: EnergyQuality[] = ["VALID", "STALE", "UNAVAILABLE"];

export function EnergyOverviewPage() {
  const L = useEnergyLabels();
  const desktop = useIsDesktop();
  const reducedMotion = usePrefersReducedMotion();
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

  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // A monotonically increasing token: a late response can never overwrite a
  // newer site/quality selection, and the previous request is aborted.
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!siteId) return;
    const controller = new AbortController();
    const seq = ++requestSeq.current;
    setLoading(true);
    api.energyOverview(siteId, quality, controller.signal)
      .then((row) => {
        if (seq !== requestSeq.current) return;
        setData(row);
        setError("");
        setLastSynced(Date.now());
      })
      .catch((err: Error) => {
        if (isAbortError(err) || seq !== requestSeq.current) return;
        setError(err.message);
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
    return () => controller.abort();
  }, [siteId, quality, reloadKey]);

  const online = useOnlineStatus();
  const now = useNow(1000);

  useAutoRefresh(
    () => setReloadKey((key) => key + 1),
    { enabled: online && quality === "VALID", intervalMs: 30_000 },
  );

  const t = data?.telemetry;
  const totals = data?.today;
  const ageSeconds = lastSynced ? Math.max(0, Math.round((now - lastSynced) / 1000)) : null;

  const modeLabel = useMemo(() => {
    if (!t) return "";
    if (t.quality === "UNAVAILABLE") return "—";
    return {
      self_use: L.modeSelfUse,
      backup: L.modeBackup,
      charge: L.modeCharge,
      discharge: L.modeDischarge,
      idle: L.modeIdle,
      fault: L.modeFault,
    }[t.operating_mode] ?? t.operating_mode;
  }, [t, L]);

  // Plain-language summary of what is happening right now, derived from telemetry.
  const flowSummary = useMemo(() => {
    if (!t) return "";
    if (t.quality === "UNAVAILABLE") return L.unavailableBanner;
    const parts: string[] = [];
    if (t.battery_power_kw > 0.5) parts.push(`${L.charge} ${t.battery_power_kw.toFixed(1)} kW`);
    if (t.battery_power_kw < -0.5) parts.push(`${L.discharge} ${Math.abs(t.battery_power_kw).toFixed(1)} kW`);
    if (t.grid_power_kw < -0.5) parts.push(`${L.exportLabel} ${Math.abs(t.grid_power_kw).toFixed(1)} kW`);
    if (t.grid_power_kw > 0.5) parts.push(`${L.importLabel} ${t.grid_power_kw.toFixed(1)} kW`);
    if (parts.length === 0) parts.push(`${L.pv} ${t.pv_power_kw.toFixed(1)} kW`);
    return parts.join(" · ");
  }, [t, L]);

  if (error) return <ErrorState message={error} />;
  if (loading && !data) return <EnergySkeleton />;
  if (!data || !t) return <ErrorState message={L.errorTitle} />;

  const alarms = t.alarms ?? [];
  const todayCard = (
    <div className="scene-card-panel today-panel">
      <div className="panel-head">
        <span className="panel-kicker">{L.todayTitle}</span>
        <Link className="panel-link" to="/energy/analytics">{L.viewAnalytics} ›</Link>
      </div>
      <div className="today-split">
        <div className="today-metric">
          <span className="today-dot today-dot-pv" aria-hidden="true" />
          <span className="today-metric-body">
            <strong>{(totals?.production_kwh ?? 0).toFixed(2)} <i>kWh</i></strong>
            <span className="today-caption">{L.produced}</span>
          </span>
        </div>
        <div className="today-metric">
          <span className="today-dot today-dot-load" aria-hidden="true" />
          <span className="today-metric-body">
            <strong>{(totals?.consumption_kwh ?? 0).toFixed(2)} <i>kWh</i></strong>
            <span className="today-caption">{L.consumed}</span>
          </span>
        </div>
      </div>
    </div>
  );

  const modeCard = (
    <div className="scene-card-panel">
      <span className="panel-kicker">{L.statusTitle}</span>
      <strong className={`mode-value ${t.operating_mode === "fault" && t.quality !== "UNAVAILABLE" ? "is-fault" : ""}${t.quality === "UNAVAILABLE" ? " is-muted" : ""}`}>{modeLabel}</strong>
      <span className="mode-caption">{flowSummary}</span>
    </div>
  );

  const alarmCard = (
    <div className="scene-card-panel">
      <div className="panel-head">
        <span className="panel-kicker">{L.alarmSummary}</span>
        <Link className="panel-link" to="/energy/events">›</Link>
      </div>
      {alarms.length === 0 ? (
        <span className="mode-caption">{L.noAlarms}</span>
      ) : (
        <ul className="alarm-list">
          {alarms.slice(0, 2).map((alarm) => (
            <li key={alarm}><span className="alarm-dot" aria-hidden="true" />{alarm}</li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <section className="energy-page energy-scene-page" aria-busy={loading}>
      <header className="scene-head">
        <span className="scene-eyebrow">Cergy Energy</span>
        <div className="scene-head-main">
          <div className="scene-head-title">
            <h1>{data.site.name}</h1>
            <p className="scene-head-sub">
              {data.site.capacity_kwp.toFixed(0)} kWp · {data.site.location} · {formatTimeInZone(t.measured_at, data.site.timezone)}
              {ageSeconds !== null && !loading ? (
                <span className="freshness"> · {freshnessLabel(ageSeconds, L)}</span>
              ) : null}
              {loading ? <span className="freshness refresh-chip">{L.refreshing}…</span> : null}
            </p>
          </div>
          <div className="scene-head-actions">
            <SiteSelector sites={sites} value={siteId} onChange={setSiteId} label={L.site} compact />
            <SimulatedPill labels={L} />
          </div>
        </div>
      </header>

      {!online ? (
        <p className="energy-banner energy-banner-offline" role="status">
          {L.offlineBanner}
        </p>
      ) : null}
      {online && ageSeconds !== null && ageSeconds > 90 && t.quality === "VALID" ? (
        <p className="energy-banner energy-banner-warn" role="status">{L.staleBanner}</p>
      ) : null}
      {t.quality === "STALE" ? <p className="energy-banner energy-banner-warn">{L.staleBanner}</p> : null}
      {t.quality === "UNAVAILABLE" ? <p className="energy-banner energy-banner-bad">{L.unavailableBanner}</p> : null}

      <div className="scene-layout">
        <div className="scene-hero">
          <EnergyScene
            telemetry={t}
            labels={L}
            variant={desktop ? "desktop" : "mobile"}
            motion={!reducedMotion && online}
          />
        </div>
        <aside className="scene-side">
          {modeCard}
          {alarmCard}
          {todayCard}
        </aside>
      </div>

      <section className="scene-card-panel scene-analytics">
        <div className="panel-head">
          <span className="panel-kicker">{L.analytics}</span>
          <Link className="panel-link" to="/energy/analytics">{L.viewAnalytics} ›</Link>
        </div>
        <div className="scene-analytics-grid">
          {[
            { key: L.gridImport, value: totals?.grid_import_kwh ?? 0, dot: "var(--ef-grid)" },
            { key: L.gridExport, value: totals?.grid_export_kwh ?? 0, dot: "var(--ef-grid)" },
            { key: L.batteryCharge, value: totals?.battery_charge_kwh ?? 0, dot: "var(--ef-battery)" },
            { key: L.batteryDischarge, value: totals?.battery_discharge_kwh ?? 0, dot: "var(--ef-battery)" },
          ].map((row) => (
            <div className="scene-analytics-item" key={row.key}>
              <span className="today-dot" style={{ background: `radial-gradient(circle, ${row.dot} 0 3.2px, #eef2f7 3.2px 100%)` }} aria-hidden="true" />
              <span className="scene-analytics-body">
                <strong>{row.value.toFixed(2)} <i>kWh</i></strong>
                <span className="today-caption">{row.key}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="scene-foot">
        <span className="muted small">
          {L.source}: {t.source} · {t.contract_version}
        </span>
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
        <span className="muted small">{L.backupNotMetered}</span>
        <Link className="panel-link" to={`/energy/devices/${t.device_id}`}>{L.openDetail} ›</Link>
      </div>
    </section>
  );
}
