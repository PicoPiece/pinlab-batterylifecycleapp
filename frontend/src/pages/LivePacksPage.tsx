import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, api } from "../api";
import { useI18n } from "../i18n";
import { EmptyState, ErrorState, Loading } from "../components/States";
import { PackPresence } from "../components/PackPresence";
import { formatDateTime, formatNumber } from "../format";
import { TelemetryChart } from "../components/telemetry/TelemetryCharts";
import {
  mergePackHistories,
  sortPacksBySlot,
  type MultiPackHistoryEntry,
  type MultiPackMetric,
} from "../components/telemetry/multiPackUtils";
import type { TelemetryHistory, TelemetryLatest, TelemetryRange } from "../types";

const RANGE_OPTIONS: TelemetryRange[] = ["1h", "24h", "7d"];
const REFRESH_MS = 5000;
const HISTORY_REFRESH_MS = 20000;

function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name?: string }).name === "AbortError";
}

function connectionLabelKey(status: string | undefined): string {
  if (status === "online" || status === "stale" || status === "offline") return `telemetry.${status}`;
  return "telemetry.unknown";
}

function ageLabel(seconds: number | null | undefined, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (seconds === null || seconds === undefined) return t("common.noData");
  if (seconds < 60) return t("telemetry.freshness", { n: seconds });
  if (seconds < 3600) return t("telemetry.freshness", { n: Math.floor(seconds / 60) * 60 });
  return t("telemetry.freshness", { n: Math.floor(seconds / 3600) * 3600 });
}

function maxTemperature(temperatures: number[]): number | null {
  const finite = temperatures.filter((value) => typeof value === "number" && Number.isFinite(value));
  return finite.length ? Math.max(...finite) : null;
}

function rangeLabelKey(range: TelemetryRange): string {
  return `telemetry.range${range}`;
}

export function LivePacksPage() {
  const { t } = useI18n();
  const [packs, setPacks] = useState<TelemetryLatest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [range, setRange] = useState<TelemetryRange>("1h");
  const [histories, setHistories] = useState<Record<number, TelemetryHistory | null>>({});
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [historyTick, setHistoryTick] = useState(0);
  const activePacksRef = useRef<TelemetryLatest[]>([]);

  activePacksRef.current = packs;

  const refreshPacks = useCallback(async (signal?: AbortSignal) => {
    const data = await api.telemetryPacks(signal);
    return sortPacksBySlot(data);
  }, []);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const refresh = async (initial: boolean) => {
      controller?.abort();
      controller = new AbortController();
      try {
        const data = await refreshPacks(controller.signal);
        if (!active) return;
        setPacks(data);
        setError("");
        setLastRefresh(new Date());
      } catch (err) {
        if (!active || isAbort(err)) return;
        setError(err instanceof ApiError ? err.detail : t("common.error"));
      } finally {
        if (active && initial) setLoading(false);
      }
    };
    setLoading(true);
    void refresh(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(false);
    }, REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshPacks, refreshTick, t]);

  const batteryIds = useMemo(
    () => packs.map((pack) => `${pack.battery_id}:${pack.gateway?.battery_slot ?? ""}`).join(","),
    [packs],
  );

  useEffect(() => {
    if (!batteryIds) {
      setHistories({});
      setHistoryLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError("");
    const ids = activePacksRef.current.map((pack) => pack.battery_id);
    void Promise.all(
      ids.map(async (batteryId) => {
        try {
          const history = await api.telemetryHistory(batteryId, range, {
            includeCells: false,
            signal: controller.signal,
          });
          return [batteryId, history] as const;
        } catch (err) {
          if (isAbort(err)) return [batteryId, null] as const;
          throw err;
        }
      }),
    )
      .then((entries) => {
        if (!active) return;
        const next: Record<number, TelemetryHistory | null> = {};
        for (const [batteryId, history] of entries) next[batteryId] = history;
        setHistories(next);
      })
      .catch((err) => {
        if (!active || isAbort(err)) return;
        setHistoryError(err instanceof ApiError ? err.detail : t("common.error"));
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [batteryIds, range, historyTick, t]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setHistoryTick((value) => value + 1);
    }, HISTORY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const sortedPacks = useMemo(() => sortPacksBySlot(packs), [packs]);
  const gatewayIds = useMemo(
    () => Array.from(new Set(sortedPacks.map((pack) => pack.gateway?.gateway_id).filter((value): value is string => Boolean(value)))),
    [sortedPacks],
  );
  const samplePacks = useMemo(() => sortedPacks.filter((pack) => pack.sample !== null), [sortedPacks]);
  const onlineCount = sortedPacks.filter((pack) => pack.gateway?.connectivity.status === "online").length;
  const combinedCurrent = samplePacks.reduce((sum, pack) => sum + (pack.sample?.pack_current_a ?? 0), 0);
  const averageSoc = samplePacks.length
    ? samplePacks.reduce((sum, pack) => sum + (pack.sample?.soc_pct ?? 0), 0) / samplePacks.length
    : null;

  const chartEntries: MultiPackHistoryEntry[] = useMemo(
    () =>
      sortedPacks.map((pack, index) => ({
        slot: pack.gateway?.battery_slot ?? index,
        assetId: pack.asset_id,
        history: histories[pack.battery_id] ?? null,
      })),
    [sortedPacks, histories],
  );
  const chartData = useMemo(() => mergePackHistories(chartEntries), [chartEntries]);

  const charts: Array<{ metric: MultiPackMetric; title: string; unit: string; syncId: string }> = [
    { metric: "soc", title: t("live.chartSoc"), unit: "%", syncId: "live-packs" },
    { metric: "voltage", title: t("live.chartVoltage"), unit: "V", syncId: "live-packs" },
    { metric: "current", title: t("live.chartCurrent"), unit: "A", syncId: "live-packs" },
    { metric: "delta", title: t("live.chartDelta"), unit: "mV", syncId: "live-packs" },
  ];

  if (loading && packs.length === 0) return <Loading label={t("common.loading")} />;
  if (error && packs.length === 0) return <ErrorState message={error} />;

  return (
    <div className="stack-lg live-packs-page">
      <PackPresence batteryIds={sortedPacks.map((pack) => pack.battery_id)} />
      <div className="page-intro">
        <div>
          <span className="eyebrow">{t("live.kicker")}</span>
          <h2>{t("live.title")}</h2>
          <p className="muted">{t("live.subtitle")}</p>
        </div>
        <div className="button-row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setRefreshTick((value) => value + 1);
              setHistoryTick((value) => value + 1);
            }}
          >
            {t("live.refresh")}
          </button>
        </div>
      </div>

      <div className="live-summary-grid">
        <div className="metric-card">
          <span className="metric-label">{t("live.gateway")}</span>
          <strong className="metric-value">{gatewayIds.length ? gatewayIds.join(", ") : "—"}</strong>
          <span className="metric-time">{t("live.autoRefresh")}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">{t("live.online")}</span>
          <strong className="metric-value">{onlineCount} / {sortedPacks.length}</strong>
          <span className="metric-time">{t("live.lastRefresh")}: {lastRefresh ? formatDateTime(lastRefresh.toISOString()) : "—"}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">{t("live.combinedCurrent")}</span>
          <strong className="metric-value">{samplePacks.length ? formatNumber(combinedCurrent, " A") : "—"}</strong>
          <span className="metric-time">{t("live.combinedCurrentHint")}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">{t("live.averageSoc")}</span>
          <strong className="metric-value">{averageSoc === null ? "—" : formatNumber(averageSoc, "%")}</strong>
          <span className="metric-time">{t("live.packsWithData", { n: samplePacks.length, total: sortedPacks.length })}</span>
        </div>
      </div>

      {error ? <div className="note-box"><strong>{t("common.error")}</strong><div>{error}</div></div> : null}

      {sortedPacks.length === 0 ? (
        <EmptyState title={t("live.noPacks")} detail={t("live.noPacksHint")} />
      ) : (
        <>
          <section className="live-pack-grid" aria-label={t("live.packs")}>
            {sortedPacks.map((pack, index) => {
              const slot = pack.gateway?.battery_slot ?? index;
              const sample = pack.sample;
              const status = pack.gateway?.connectivity.status ?? "unknown";
              const hottest = sample ? maxTemperature(sample.temperatures_c) : null;
              return (
                <article className={`card live-pack-card${status === "offline" ? " is-offline" : ""}`} key={pack.battery_id}>
                  <div className="live-pack-head">
                    <div>
                      <span className="eyebrow">{t("live.slot", { n: slot })}</span>
                      <h3>{pack.asset_id}</h3>
                    </div>
                    <span className={`telemetry-status telemetry-status-${status}`}>{t(connectionLabelKey(status))}</span>
                  </div>
                  <div className="live-pack-meta">
                    <span>{t("live.measuredAt")}: {sample ? formatDateTime(sample.measured_at) : "—"}</span>
                    <span>{ageLabel(pack.gateway?.connectivity.freshness_seconds, t)}</span>
                  </div>
                  {sample ? (
                    <>
                      <div className="live-pack-kpis">
                        <div className="telemetry-kpi">
                          <span>{t("telemetry.soc")}</span>
                          <strong>{formatNumber(sample.soc_pct, "%")}</strong>
                        </div>
                        <div className="telemetry-kpi">
                          <span>{t("telemetry.packVoltage")}</span>
                          <strong>{formatNumber(sample.pack_voltage_v, " V")}</strong>
                        </div>
                        <div className="telemetry-kpi">
                          <span>{t("telemetry.packCurrent")}</span>
                          <strong>{formatNumber(sample.pack_current_a, " A")}</strong>
                        </div>
                        <div className="telemetry-kpi">
                          <span>{t("live.cellDelta")}</span>
                          <strong>{formatNumber(sample.cell_delta_mv, " mV")}</strong>
                        </div>
                      </div>
                      <dl className="live-pack-detail">
                        <div>
                          <dt>{t("live.capacity")}</dt>
                          <dd>{formatNumber(sample.capacity_remaining_ah, " Ah")} / {formatNumber(sample.capacity_full_ah, " Ah")}</dd>
                        </div>
                        <div>
                          <dt>{t("live.maxTemp")}</dt>
                          <dd>{hottest === null ? "—" : formatNumber(hottest, " °C")}</dd>
                        </div>
                        <div>
                          <dt>{t("telemetry.cellMin")} / {t("telemetry.cellMax")}</dt>
                          <dd>{formatNumber(sample.cell_min_mv, " mV")} / {formatNumber(sample.cell_max_mv, " mV")}</dd>
                        </div>
                      </dl>
                    </>
                  ) : (
                    <p className="muted">{t("live.noSample")}</p>
                  )}
                  <div className="live-pack-actions">
                    <Link className="btn btn-primary" to={`/batteries/${pack.battery_id}?tab=analytics`}>
                      {t("live.openAnalytics")}
                    </Link>
                    <Link className="btn btn-ghost" to={`/batteries/${pack.battery_id}`}>
                      {t("live.openPassport")}
                    </Link>
                  </div>
                </article>
              );
            })}
          </section>

          <section className="live-comparison">
            <div className="live-comparison-head">
              <div>
                <span className="eyebrow">{t("live.comparison")}</span>
                <h3>{t("live.comparisonHint")}</h3>
              </div>
              <div className="telemetry-range" role="group" aria-label={t("live.comparison")}>
                {RANGE_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={option === range ? "active" : ""}
                    aria-pressed={option === range}
                    onClick={() => setRange(option)}
                  >
                    {t(rangeLabelKey(option))}
                  </button>
                ))}
              </div>
            </div>
            {historyError ? (
              <div className="note-box"><strong>{t("live.historyError")}</strong><div>{historyError}</div></div>
            ) : null}
            {historyLoading && chartData.rows.length === 0 ? (
              <Loading label={t("common.loading")} />
            ) : chartData.rows.length === 0 ? (
              <EmptyState title={t("live.noHistory")} />
            ) : (
              <div className="telemetry-chart-grid live-chart-grid">
                {charts.map((chart) => (
                  <TelemetryChart
                    key={chart.metric}
                    title={chart.title}
                    unit={chart.unit}
                    data={chartData.rows}
                    series={chartData.series[chart.metric]}
                    range={range}
                    syncId={chart.syncId}
                    height={230}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
