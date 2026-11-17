import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { ErrorState, Loading } from "../../components/States";
import { formatDateTime } from "../../format";
import { SimulatedPill } from "../components/Pills";
import { useEnergyLabels } from "../labels";
import type { ConfigurationField, ConfigurationResponse, EnergyDevice, PreviewResponse } from "../types";

function FieldRow({ field, L }: { field: ConfigurationField; L: Record<string, string> }) {
  const unsupported = !field.supported;
  return (
    <tr className={unsupported ? "energy-row-muted" : ""}>
      <td>
        <strong>{field.label}</strong>
        <div className="muted small">{field.key}{field.unit ? ` · ${field.unit}` : ""}</div>
      </td>
      <td>{field.desired ?? "—"}</td>
      <td>{field.reported ?? "—"}</td>
      <td>{field.verified ?? "—"}</td>
      <td>
        <span className={`energy-pill ${unsupported ? "energy-pill-neutral" : "energy-pill-ok"}`}>
          {unsupported ? L.notSupported : L.supported}
        </span>
      </td>
      <td className="muted small">{field.last_read_at ? formatDateTime(field.last_read_at) : "—"}</td>
    </tr>
  );
}

export function EnergyConfigurationPage() {
  const L = useEnergyLabels();
  const [params] = useSearchParams();
  const [devices, setDevices] = useState<EnergyDevice[]>([]);
  const [deviceId, setDeviceId] = useState(params.get("device") ?? "");
  const [config, setConfig] = useState<ConfigurationResponse | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [fieldKey, setFieldKey] = useState("max_export_kw");
  const [fieldValue, setFieldValue] = useState("4.5");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.energyDevices().then((rows) => {
      const inverters = rows.filter((row) => row.kind === "inverter");
      setDevices(inverters);
      setDeviceId((current) => current || inverters[0]?.id || "");
    }).catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!deviceId) return;
    let active = true;
    setLoading(true);
    setPreview(null);
    api.energyConfiguration(deviceId)
      .then((row) => active && setConfig(row))
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [deviceId]);

  const editableKeys = useMemo(
    () => [...(config?.quick ?? []), ...(config?.professional ?? [])].filter((f) => f.supported),
    [config],
  );

  const runPreview = async () => {
    if (!deviceId) return;
    setError("");
    try {
      const result = await api.energyPreview(deviceId, { [fieldKey]: fieldValue });
      setPreview(result);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (error && !config) return <ErrorState message={error} />;
  if (loading || !config) return <Loading />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{L.configuration}</h1>
          <p className="muted">{L.readOnly}</p>
        </div>
        <div className="energy-head-controls">
          <SimulatedPill labels={L} />
          <label className="energy-site-select">
            <span>{L.device}</span>
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} aria-label="inverter">
              {devices.map((d) => <option key={d.id} value={d.id}>{d.display_name}</option>)}
            </select>
          </label>
        </div>
      </header>

      <ol className="energy-stepper" aria-label={L.workflow}>
        {[L.stepRead, L.stepCompare, L.stepPreview, L.stepDryRun, L.stepVerify].map((step, index) => (
          <li key={step} className={index <= 2 ? "is-done" : ""}>
            <span className="energy-step-index">{index + 1}</span>{step}
          </li>
        ))}
      </ol>

      <p className="energy-banner energy-banner-info">{L.noWrites}</p>

      <div className="energy-surface">
        <div className="card-head">
          <h3>{L.quickSettings}</h3>
          <span className="muted small">{L.lastRead}: {formatDateTime(config.last_read_at)}</span>
        </div>
        <div className="energy-table-wrap">
          <table className="energy-table energy-table-config">
            <thead>
              <tr>
                <th>{L.field}</th><th>{L.desired}</th><th>{L.reported}</th><th>{L.verified}</th>
                <th>{L.support}</th><th>{L.lastRead}</th>
              </tr>
            </thead>
            <tbody>{config.quick.map((f) => <FieldRow key={f.key} field={f} L={L} />)}</tbody>
          </table>
        </div>
      </div>

      <div className="energy-surface">
        <div className="card-head"><h3>{L.professionalSettings}</h3></div>
        <div className="energy-table-wrap">
          <table className="energy-table energy-table-config">
            <thead>
              <tr>
                <th>{L.field}</th><th>{L.desired}</th><th>{L.reported}</th><th>{L.verified}</th>
                <th>{L.support}</th><th>{L.lastRead}</th>
              </tr>
            </thead>
            <tbody>{config.professional.map((f) => <FieldRow key={f.key} field={f} L={L} />)}</tbody>
          </table>
        </div>
      </div>

      <div className="energy-surface">
        <div className="card-head"><h3>{L.previewResult}</h3></div>
        <div className="energy-preview-form">
          <label>
            <span>{L.field}</span>
            <select value={fieldKey} onChange={(e) => setFieldKey(e.target.value)}>
              {editableKeys.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label>
            <span>{L.desired}</span>
            <input value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />
          </label>
          <button type="button" className="btn" onClick={runPreview}>{L.previewButton}</button>
        </div>
        {preview ? (
          <div className="energy-preview-result">
            <p className="muted small">{preview.note}</p>
            <ul>
              {preview.changes.map((change) => (
                <li key={change.key}><code>{change.key}</code> → {change.to} <span className="energy-pill energy-pill-neutral">{change.state}</span></li>
              ))}
              {preview.blocked.map((blocked) => (
                <li key={blocked.key}><code>{blocked.key}</code> — {blocked.reason}</li>
              ))}
            </ul>
            <p className="muted small">write_performed: {String(preview.write_performed)} · applied: {String(preview.applied)}</p>
          </div>
        ) : null}
      </div>

      <div className="energy-surface">
        <div className="card-head"><h3>{L.audit}</h3></div>
        <ul className="energy-audit">
          {config.audit.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <span className="muted small">{formatDateTime(entry.at)}</span>
              <strong>{entry.action}</strong>
              <span className="muted small">{entry.result} · {entry.note}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
