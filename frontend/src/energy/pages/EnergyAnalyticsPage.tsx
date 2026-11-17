import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { api, isAbortError } from "../../api";
import { EmptyState, ErrorState } from "../../components/States";
import { formatInZone, zoneLabel } from "../format";
import { EnergySkeleton } from "../components/EnergySkeleton";
import { EnergyBars } from "../components/EnergyBars";
import { SavingsCard } from "../components/SavingsCard";
import { useEnergyLabels } from "../labels";
import type { AnalyticsResponse, InsightsResponse, Period } from "../types";

const PERIODS: Period[] = ["day", "month", "year", "lifetime"];

const kwh = (value: number) =>
  new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

function tick(period: Period, iso: string): string {
  const d = new Date(iso);
  if (period === "day") return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (period === "month") return d.toLocaleDateString([], { day: "2-digit", month: "short" });
  if (period === "year") return d.toLocaleDateString([], { month: "short" });
  return d.toLocaleDateString([], { year: "2-digit", month: "short" });
}

export function EnergyAnalyticsPage() {
  const L = useEnergyLabels();
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [siteId, setSiteId] = useState("");
  const [period, setPeriod] = useState<Period>("day");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.energySites().then((rows) => {
      setSites(rows);
      setSiteId((current) => current || rows[0]?.id || "");
    }).catch((err: Error) => setError(err.message));
  }, []);

  const requestSeq = useRef(0);
  const insightSeq = useRef(0);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);

  useEffect(() => {
    if (!siteId) return;
    const controller = new AbortController();
    const seq = ++requestSeq.current;
    setLoading(true);
    api.energyAnalytics(siteId, period, controller.signal)
      .then((row) => {
        if (seq !== requestSeq.current) return;
        setData(row);
        setError("");
      })
      .catch((err: Error) => {
        if (isAbortError(err) || seq !== requestSeq.current) return;
        setError(err.message);
      })
      .finally(() => { if (seq === requestSeq.current) setLoading(false); });
    return () => controller.abort();
  }, [siteId, period]);

  useEffect(() => {
    if (!siteId || period === "lifetime") {
      setInsights(null);
      return;
    }
    const controller = new AbortController();
    const seq = ++insightSeq.current;
    api.energyInsights(siteId, period, undefined, controller.signal)
      .then((row) => { if (seq === insightSeq.current) setInsights(row); })
      .catch((err: Error) => {
        if (isAbortError(err) || seq !== insightSeq.current) return;
        setInsights(null);
      });
    return () => controller.abort();
  }, [siteId, period]);

  const bucketUnit: Record<string, string> = {
    day: L.bucketUnitDay,
    month: L.bucketUnitMonth,
    year: L.bucketUnitYear,
  };

  const split = useMemo(() => {
    const tot = data?.totals;
    if (!tot) return null;
    const prod = Math.max(tot.production_kwh, 0.001);
    const cons = Math.max(tot.consumption_kwh, 0.001);
    const exported = Math.min(tot.grid_export_kwh, tot.production_kwh);
    const selfUsed = Math.max(0, prod - exported);
    const fromBatt = Math.min(tot.battery_discharge_kwh, cons);
    const fromGrid = Math.min(tot.grid_import_kwh, cons);
    const fromPv = Math.max(0, cons - fromBatt - fromGrid);
    return { prod, cons, exported, selfUsed, fromPv, fromBatt, fromGrid };
  }, [data]);

  const chartData = useMemo(
    () => (data?.series ?? []).map((p) => ({ ...p, label: tick(period, p.t) })),
    [data, period],
  );

  if (error) return <ErrorState message={error} />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{L.analytics}</h1>
          <p className="muted">{L.subtitle}</p>
        </div>
        <div className="energy-head-controls">
          <label className="energy-site-select">
            <span>{L.site}</span>
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label="site">
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
      </header>

      <div className="energy-period-row" role="tablist" aria-label={L.period}>
        {PERIODS.map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={period === p}
            className={`energy-period ${period === p ? "is-active" : ""}`}
            onClick={() => setPeriod(p)}
          >
            {L[p]}
          </button>
        ))}
      </div>

      {insights && insights.buckets.length > 0 ? (
        <div className="analytics-insights">
          <div className="energy-surface">
            <div className="card-head">
              <h3>{L.energyByPeriod}</h3>
              <span className="muted small">{L[period] ?? ""} · {bucketUnit[period] ?? "kWh"}</span>
            </div>
            <EnergyBars buckets={insights.buckets} labels={L} />
            <p className="muted small">{L.chartLegendHint}</p>
          </div>
          <SavingsCard savings={insights.savings} labels={L} />
        </div>
      ) : null}

      {loading && !data ? <EnergySkeleton hero={false} /> : null}
      {data && data.series.length === 0 ? <EmptyState title={L.noData} /> : null}

      {data && data.series.length > 0 ? (
        <>
          <div className="energy-kpi-grid">
            <div className="stat-card stat-amber"><span className="stat-label">{L.production}</span>
              <strong className="stat-value">{kwh(data.totals.production_kwh)} kWh</strong></div>
            <div className="stat-card stat-teal"><span className="stat-label">{L.consumption}</span>
              <strong className="stat-value">{kwh(data.totals.consumption_kwh)} kWh</strong></div>
            <div className="stat-card stat-blue"><span className="stat-label">{L.gridImport}</span>
              <strong className="stat-value">{kwh(data.totals.grid_import_kwh)} kWh</strong></div>
            <div className="stat-card stat-blue"><span className="stat-label">{L.gridExport}</span>
              <strong className="stat-value">{kwh(data.totals.grid_export_kwh)} kWh</strong></div>
            <div className="stat-card"><span className="stat-label">{L.batteryCharge}</span>
              <strong className="stat-value">{kwh(data.totals.battery_charge_kwh)} kWh</strong></div>
            <div className="stat-card"><span className="stat-label">{L.batteryDischarge}</span>
              <strong className="stat-value">{kwh(data.totals.battery_discharge_kwh)} kWh</strong></div>
          </div>

          {split ? (
            <div className="energy-surface energy-breakdown-card">
              <div className="card-head">
                <h3>{L.breakdown}</h3>
                <span className="muted small">{L.meteredTotal}</span>
              </div>
              <div className="bd-stack-row">
                <span className="bd-name">{L.production}</span>
                <span className="bd-track bd-track-stack" role="img" aria-label={L.production}>
                  <span className="bd-seg" style={{ width: `${(split.selfUsed / split.prod) * 100}%`, background: "var(--ef-load)" }} />
                  <span className="bd-seg" style={{ width: `${(split.exported / split.prod) * 100}%`, background: "var(--ef-grid)" }} />
                </span>
                <span className="bd-value">{split.prod.toFixed(1)} kWh</span>
              </div>
              <div className="energy-legend">
                <span><i style={{ background: "var(--ef-load)" }} />{L.selfConsumed} · {split.selfUsed.toFixed(1)} kWh</span>
                <span><i style={{ background: "var(--ef-grid)" }} />{L.gridExport} · {split.exported.toFixed(1)} kWh</span>
              </div>
              <div className="bd-stack-row">
                <span className="bd-name">{L.consumption}</span>
                <span className="bd-track bd-track-stack" role="img" aria-label={L.consumption}>
                  <span className="bd-seg" style={{ width: `${(split.fromPv / split.cons) * 100}%`, background: "var(--ef-pv)" }} />
                  <span className="bd-seg" style={{ width: `${(split.fromBatt / split.cons) * 100}%`, background: "var(--ef-battery)" }} />
                  <span className="bd-seg" style={{ width: `${(split.fromGrid / split.cons) * 100}%`, background: "var(--ef-grid)" }} />
                </span>
                <span className="bd-value">{split.cons.toFixed(1)} kWh</span>
              </div>
              <div className="energy-legend">
                <span><i style={{ background: "var(--ef-pv)" }} />{L.pv} · {split.fromPv.toFixed(1)} kWh</span>
                <span><i style={{ background: "var(--ef-battery)" }} />{L.battery} · {split.fromBatt.toFixed(1)} kWh</span>
                <span><i style={{ background: "var(--ef-grid)" }} />{L.grid} · {split.fromGrid.toFixed(1)} kWh</span>
              </div>
            </div>
          ) : null}

          <div className="energy-surface energy-chart-card">
            <div className="card-head"><h3>{L.combined}</h3>
              <span className="muted small">{L.simulated} · {data.resolution}</span></div>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} unit=" kW" width={64} />
                <Tooltip
                  formatter={(value) => [`${Number(value).toFixed(2)} kW`]}
                />
                <Legend />
                <Line type="monotone" dataKey="pv_power_kw" name={L.pv} stroke="#b45309" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="grid_power_kw" name={L.grid} stroke="#1d4ed8" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="load_power_kw" name={L.load} stroke="#0f766e" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="battery_power_kw" name={L.battery} stroke="#7c3aed" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="energy-chart-grid">
            {[
              { key: "pv_power_kw", title: L.production, color: "#b45309" },
              { key: "grid_power_kw", title: L.grid, color: "#1d4ed8" },
              { key: "load_power_kw", title: L.consumption, color: "#0f766e" },
              { key: "battery_power_kw", title: L.battery, color: "#7c3aed" },
            ].map((cfg) => (
              <div className="energy-surface energy-chart-card" key={cfg.key}>
                <div className="card-head"><h3>{cfg.title}</h3></div>
                <ResponsiveContainer width="100%" height={180}>
                  <AreaChart data={chartData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={28} />
                    <YAxis tick={{ fontSize: 10 }} width={52} />
                    <Tooltip formatter={(value) => [`${Number(value).toFixed(2)} kW`]} />
                    <Area type="monotone" dataKey={cfg.key} stroke={cfg.color} fill={cfg.color} fillOpacity={0.12} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ))}
          </div>

          <div className="energy-surface energy-chart-card">
            <div className="card-head"><h3>{L.socHistory}</h3></div>
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={28} />
                <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} unit="%" width={52} />
                <Tooltip formatter={(value) => [`${Number(value).toFixed(1)} %`]} />
                <Area type="monotone" dataKey="battery_soc_pct" stroke="#0f766e" fill="#0f766e" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
            <p className="muted small">{L.lastUpdate}: {formatInZone(data.series[data.series.length - 1].t, data.site_timezone)}{zoneLabel(data.site_timezone)}</p>
          </div>
        </>
      ) : null}
    </section>
  );
}
