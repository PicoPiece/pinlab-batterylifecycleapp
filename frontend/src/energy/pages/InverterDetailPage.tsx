import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, isAbortError } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { formatDateTime } from "../../format";
import { EnergyScene } from "../components/EnergyScene";
import { useIsDesktop, usePrefersReducedMotion } from "../hooks";
import { QualityPill, SimulatedPill } from "../components/Pills";
import { useEnergyLabels } from "../labels";
import type { InverterDetail } from "../types";

export function InverterDetailPage() {
  const L = useEnergyLabels();
  const { id = "" } = useParams();
  const [data, setData] = useState<InverterDetail | null>(null);
  const [engineering, setEngineering] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const desktop = useIsDesktop();
  const reducedMotion = usePrefersReducedMotion();

  const requestSeq = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++requestSeq.current;
    setLoading(true);
    api.energyInverter(id, controller.signal)
      .then((row) => {
        if (seq !== requestSeq.current) return;
        setData(row);
      })
      .catch((err: Error) => {
        if (isAbortError(err) || seq !== requestSeq.current) return;
        setError(err.message);
      })
      .finally(() => { if (seq === requestSeq.current) setLoading(false); });
    return () => controller.abort();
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
          <label className="energy-toggle energy-toggle-chip">
            <input type="checkbox" checked={engineering} onChange={(e) => setEngineering(e.target.checked)} />
            <span>{L.engineering}</span>
          </label>
          <Link className="link" to="/energy/devices">{L.devices}</Link>
        </div>
      </header>

      <div className="energy-pill-row">
        <QualityPill quality={t.quality} labels={L} />
        <span className="muted small">{L.lastUpdate}: {formatDateTime(t.measured_at)}</span>
        <span className="muted small">{L.gateway}: {t.gateway_id ?? "—"}</span>
      </div>

      <EnergyScene telemetry={t} labels={L} variant={desktop ? "desktop" : "mobile"} motion={!reducedMotion} />

      <div className="energy-split">
        <div className="energy-surface">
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

        <div className="energy-surface">
          <div className="card-head"><h3>{L.device}</h3>
            <Link className="link" to={`/energy/configuration?device=${data.device.id}`}>{L.configuration}</Link>
          </div>
          <ul className="energy-conn-list">
            <li><div><strong>{L.inverter}</strong><p className="muted small">{data.device.vendor} {data.device.model}</p></div></li>
            <li><div><strong>{L.serial}</strong><p className="muted small">{data.device.serial}</p></div></li>
            <li><div><strong>{L.source}</strong><p className="muted small">{t.source} · {t.contract_version}</p></div></li>
            <li><div><strong>{L.operatingMode}</strong><p className="muted small">{t.operating_mode.replace("_", " ")}</p></div></li>
            <li><div><strong>{L.soc}</strong><p className="muted small">{t.battery_soc_pct.toFixed(1)} %</p></div></li>
          </ul>
          <p className="muted small">{L.readOnly}</p>
        </div>
      </div>

      {engineering ? (
        <div className="energy-surface">
          <div className="card-head"><h3>{L.capability}</h3>
            <span className="muted small">{L.demoNotice}</span></div>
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
        </div>
      ) : null}
    </section>
  );
}
