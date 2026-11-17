import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { StatCard } from "../../components/StatCard";
import { formatDateTime } from "../../format";
import { QualityPill, SimulatedPill, SourcePill } from "../components/Pills";
import { useEnergyLabels } from "../labels";
import type { InverterDetail } from "../types";

export function InverterDetailPage() {
  const L = useEnergyLabels();
  const { id = "" } = useParams();
  const [data, setData] = useState<InverterDetail | null>(null);
  const [engineering, setEngineering] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.energyInverter(id)
      .then((row) => active && setData(row))
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  if (error) return <ErrorState message={error} />;
  if (loading || !data) return <Loading />;

  const t = data.telemetry;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.devices}</span>
          <h1>{data.device.display_name}</h1>
          <p className="muted">{data.device.vendor} {data.device.model} · {data.device.serial}</p>
        </div>
        <div className="energy-head-controls">
          <SimulatedPill labels={L} />
          <Link className="link" to="/energy/devices">{L.devices}</Link>
        </div>
      </header>

      <div className="energy-pill-row">
        <SourcePill source={t.source} labels={L} />
        <QualityPill quality={t.quality} labels={L} />
        <span className="muted small">{L.lastUpdate}: {formatDateTime(t.measured_at)}</span>
        <span className="muted small">{L.gateway}: {t.gateway_id ?? "—"}</span>
      </div>

      <div className="energy-kpi-grid">
        <StatCard label={L.pv} value={`${t.pv_power_kw.toFixed(2)} kW`} tone="amber" />
        <StatCard label={L.grid} value={`${t.grid_power_kw.toFixed(2)} kW`} tone="blue" />
        <StatCard label={L.load} value={`${t.load_power_kw.toFixed(2)} kW`} tone="teal" />
        <StatCard label={L.battery} value={`${t.battery_power_kw.toFixed(2)} kW`} />
        <StatCard label={L.soc} value={`${t.battery_soc_pct.toFixed(1)} %`} />
      </div>

      <div className="energy-split">
        <div className="card">
          <div className="card-head"><h3>{L.connectivity}</h3></div>
          <ul className="energy-conn-list">
            {Object.entries(data.connectivity).map(([key, state]) => (
              <li key={key}>
                <div>
                  <strong>{key.toUpperCase()}</strong>
                  <p className="muted small">{state.note}</p>
                </div>
                <span className={`energy-pill ${state.available ? "energy-pill-ok" : "energy-pill-neutral"}`}>
                  {state.available ? state.state : (state.state === "protocol_unverified" ? L.protocolUnverified : L.notImplemented)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>{L.engineering}</h3>
            <label className="energy-toggle">
              <input type="checkbox" checked={engineering} onChange={(e) => setEngineering(e.target.checked)} />
              <span>{L.capability}</span>
            </label>
          </div>
          {engineering ? (
            <div className="energy-table-wrap">
              <table className="energy-table">
                <thead><tr><th>{L.capability}</th><th>{L.support}</th><th>{L.provenance}</th></tr></thead>
                <tbody>
                  {data.capabilities.map((cap) => (
                    <tr key={cap.key}>
                      <td>{cap.key}</td>
                      <td>
                        <span className={`energy-pill ${cap.supported ? "energy-pill-ok" : "energy-pill-neutral"}`}>
                          {cap.supported ? L.supported : L.notSupported}
                        </span>
                      </td>
                      <td className="muted">{cap.provenance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">{L.demoNotice}</p>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>{L.configTitle}</h3>
          <Link className="link" to={`/energy/configuration?device=${data.device.id}`}>{L.configuration}</Link></div>
        <p className="muted small">{L.readOnly}</p>
      </div>
    </section>
  );
}
