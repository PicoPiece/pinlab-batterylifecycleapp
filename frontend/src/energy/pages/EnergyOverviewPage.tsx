import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, isAbortError } from "../../api";
import { ErrorState } from "../../components/States";
import { EnergyScene } from "../components/EnergyScene";
import { EnergyAllocation } from "../components/EnergyAllocation";
import { EnergySkeleton } from "../components/EnergySkeleton";
import { SavingsCard } from "../components/SavingsCard";
import { SimulatedPill } from "../components/Pills";
import { SiteSelector } from "../components/SiteSelector";
import { formatTimeInZone, freshnessLabel, zoneLabel } from "../format";
import { useAutoRefresh, useIsDesktop, useNow, useOnlineStatus, usePrefersReducedMotion } from "../hooks";
import { useEnergyLabels } from "../labels";
import type {
  EnergyQuality, EnergySite, InsightsResponse, OverviewResponse,
} from "../types";

const QUALITY_OPTIONS: EnergyQuality[] = ["VALID", "STALE", "UNAVAILABLE"];

export function EnergyOverviewPage() {
  const L = useEnergyLabels();
  const desktop = useIsDesktop();
  const reducedMotion = usePrefersReducedMotion();
  const [sites, setSites] = useState<EnergySite[]>([]);
  const [siteId, setSiteId] = useState("");
  const [quality, setQuality] = useState<EnergyQuality>("VALID");
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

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

  const insightSeq = useRef(0);
  useEffect(() => {
    if (!siteId) return;
    const controller = new AbortController();
    const seq = ++insightSeq.current;
    api.energyInsights(siteId, "day", quality, controller.signal)
      .then((row) => { if (seq === insightSeq.current) setInsights(row); })
      .catch((err: Error) => {
        if (isAbortError(err) || seq !== insightSeq.current) return;
        setInsights(null);
      });
    return () => controller.abort();
  }, [siteId, quality, reloadKey]);

  const online = useOnlineStatus();
  const now = useNow(1000);
  const ageSeconds = lastSynced ? Math.max(0, Math.round((now - lastSynced) / 1000)) : null;

  useAutoRefresh(
    () => setReloadKey((key) => key + 1),
    { enabled: online && quality === "VALID", intervalMs: 30_000 },
  );

  const t = data?.telemetry;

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
  if (loading && !data) {
    return (
      <section className="energy-page energy-scene-page">
        <EnergySkeleton />
      </section>
    );
  }
  if (!data || !t) return <ErrorState message={L.errorTitle} />;

  const alarms = t.alarms ?? [];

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
        <p className="energy-banner energy-banner-offline" role="status">{L.offlineBanner}</p>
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

        <section className="scene-card-panel alloc-panel">
          <div className="panel-head">
            <span className="panel-kicker">{L.dailySummary}</span>
            <Link className="panel-link" to="/energy/analytics">{L.viewAnalytics} ›</Link>
          </div>
          <EnergyAllocation breakdown={insights?.breakdown ?? null} labels={L} />
        </section>

        <SavingsCard savings={insights?.savings ?? null} labels={L} />

        <div className="scene-status">
          <div className="scene-card-panel">
            <span className="panel-kicker">{L.statusTitle}</span>
            <strong className={`mode-value ${t.operating_mode === "fault" && t.quality !== "UNAVAILABLE" ? "is-fault" : ""}${t.quality === "UNAVAILABLE" ? " is-muted" : ""}`}>
              {modeLabel}
            </strong>
            <span className="mode-caption">{flowSummary}</span>
          </div>
          <div className="scene-card-panel">
            <div className="panel-head">
              <span className="panel-kicker">{L.alarmSummary}</span>
              <Link className="panel-link" to="/energy/events">{L.viewEvents} ›</Link>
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
        </div>
      </div>

      <div className="scene-foot">
        <span className="muted small">{L.source}: {t.source} · {t.contract_version}</span>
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
