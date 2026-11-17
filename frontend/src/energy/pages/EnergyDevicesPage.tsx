import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, isAbortError } from "../../api";
import { EmptyState, ErrorState, Loading } from "../../components/States";
import { EnergySkeleton } from "../components/EnergySkeleton";
import { useEnergyLabels } from "../labels";
import type { EnergyDevice } from "../types";

function DeviceIcon({ kind }: { kind: EnergyDevice["kind"] }) {
  const cls = `device-icon is-${kind}`;
  if (kind === "inverter") {
    return (
      <span className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M7 14l2-4 2 4 2-4 2 4" /></svg>
      </span>
    );
  }
  if (kind === "battery") {
    return (
      <span className={cls} aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3" y="7" width="15" height="10" rx="2" /><path d="M20 10v4" /><path d="M6 10v4M10 10v4M14 10v4" /></svg>
      </span>
    );
  }
  return (
    <span className={cls} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M5 18l3-12h8l3 12" /><path d="M8 13h8" /><path d="M6 18h12" /></svg>
    </span>
  );
}

const KIND_ORDER: EnergyDevice["kind"][] = ["inverter", "battery", "gateway"];

export function EnergyDevicesPage() {
  const L = useEnergyLabels();
  const [devices, setDevices] = useState<EnergyDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    api.energyDevices(controller.signal)
      .then((rows) => { if (active) setDevices(rows); })
      .catch((err: Error) => { if (active && !isAbortError(err)) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, []);

  const [showAllFleet, setShowAllFleet] = useState(false);
  const grouped = useMemo(() => {
    const map: Record<string, EnergyDevice[]> = {};
    for (const device of devices) (map[device.kind] ||= []).push(device);
    return map;
  }, [devices]);

  if (error) return <ErrorState message={error} />;
  if (loading) return <EnergySkeleton hero={false} />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{L.devices}</h1>
          <p className="muted">{L.subtitle} · {devices.length} devices</p>
        </div>
      </header>

      {devices.length === 0 ? <EmptyState title={L.noData} /> : null}

      {KIND_ORDER.filter((kind) => grouped[kind]?.length).map((kind) => (
        <div className="energy-section" key={kind}>
          <div className="energy-section-head">
            <h2>{L[kind]}</h2>
            <span className="muted">{grouped[kind].length}</span>
          </div>
          <div className="energy-device-grid">
            {(showAllFleet || kind === "inverter" ? grouped[kind] : grouped[kind].slice(0, 6)).map((device) => {
              const card = (
                <>
                  <DeviceIcon kind={device.kind} />
                  <span className="device-body">
                    <span className="device-title">{device.display_name}</span>
                    <span className="device-meta">
                      {(device.detail.model as string) ||
                        (device.detail.gateway_id as string) ||
                        (device.detail.serial_number as string) ||
                        device.id}
                    </span>
                    <span className="device-chips">
                      {device.simulated
                        ? <span className="energy-pill energy-pill-sim">{L.simulated}</span>
                        : <span className="energy-pill energy-pill-neutral">{device.status}</span>}
                      {!device.simulated && device.status !== "IN_SERVICE"
                        ? <span className="energy-pill energy-pill-neutral">{device.status}</span> : null}
                    </span>
                  </span>
                </>
              );
              return device.kind === "inverter" ? (
                <Link key={device.id} className="device-card" to={`/energy/devices/${device.id}`}>{card}</Link>
              ) : (
                <div key={device.id} className="device-card">{card}</div>
              );
            })}
          </div>
          {kind !== "inverter" && grouped[kind].length > 6 ? (
            <button className="btn btn-ghost energy-more" onClick={() => setShowAllFleet((v) => !v)}>
              {showAllFleet ? L.showLess : `${L.showAll} (${grouped[kind].length})`}
            </button>
          ) : null}
        </div>
      ))}
    </section>
  );
}
