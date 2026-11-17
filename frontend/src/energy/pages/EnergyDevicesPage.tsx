import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { EmptyState, ErrorState, Loading } from "../../components/States";
import { useEnergyLabels } from "../labels";
import type { EnergyDevice } from "../types";

const KIND_ORDER: EnergyDevice["kind"][] = ["inverter", "gateway", "battery"];

export function EnergyDevicesPage() {
  const L = useEnergyLabels();
  const [devices, setDevices] = useState<EnergyDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.energyDevices()
      .then((rows) => active && setDevices(rows))
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const grouped = useMemo(() => {
    const map: Record<string, EnergyDevice[]> = {};
    for (const device of devices) {
      (map[device.kind] ||= []).push(device);
    }
    return map;
  }, [devices]);

  if (error) return <ErrorState message={error} />;
  if (loading) return <Loading />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{L.devices}</h1>
          <p className="muted">{L.subtitle}</p>
        </div>
      </header>

      {devices.length === 0 ? <EmptyState title={L.noData} /> : null}

      {KIND_ORDER.filter((kind) => grouped[kind]?.length).map((kind) => (
        <div className="card" key={kind}>
          <div className="card-head">
            <h3>{L[kind]}</h3>
            <span className="muted small">{grouped[kind].length}</span>
          </div>
          <div className="energy-table-wrap">
            <table className="energy-table">
              <thead>
                <tr>
                  <th>{L.displayName}</th>
                  <th>{L.status}</th>
                  <th>{kind === "inverter" ? L.model : L.kind}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {grouped[kind].map((device) => (
                  <tr key={device.id}>
                    <td>
                      <strong>{device.display_name}</strong>
                      {device.simulated ? <span className="energy-pill energy-pill-sim energy-pill-inline">{L.simulated}</span> : null}
                    </td>
                    <td><span className="energy-pill energy-pill-neutral">{device.status}</span></td>
                    <td className="muted">
                      {(device.detail.model as string) || (device.detail.gateway_id as string) || (device.detail.serial_number as string) || "—"}
                    </td>
                    <td className="energy-table-action">
                      {device.kind === "inverter" ? <Link className="link" to={`/energy/devices/${device.id}`}>{L.openDetail}</Link> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
