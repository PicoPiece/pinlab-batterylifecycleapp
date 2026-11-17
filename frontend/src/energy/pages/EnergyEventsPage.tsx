import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { EmptyState, ErrorState, Loading } from "../../components/States";
import { formatDateTime } from "../../format";
import { SimulatedPill } from "../components/Pills";
import { useEnergyLabels } from "../labels";
import type { EnergyDevice, EnergyEvent } from "../types";

const TYPE_KEYS = ["alarm", "fault", "gateway", "configuration"] as const;

export function EnergyEventsPage() {
  const L = useEnergyLabels();
  const [devices, setDevices] = useState<EnergyDevice[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [type, setType] = useState<string>("all");
  const [events, setEvents] = useState<EnergyEvent[]>([]);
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
    api.energyEvents(deviceId)
      .then((row) => active && setEvents(row.events))
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [deviceId]);

  const filtered = useMemo(
    () => (type === "all" ? events : events.filter((event) => event.kind === type)),
    [events, type],
  );

  if (error) return <ErrorState message={error} />;

  return (
    <section className="energy-page">
      <header className="energy-head">
        <div>
          <span className="eyebrow">{L.title}</span>
          <h1>{L.eventsTitle}</h1>
          <p className="muted">{L.subtitle}</p>
        </div>
        <div className="energy-head-controls">
          <SimulatedPill labels={L} />
          <label className="energy-site-select">
            <span>{L.filterDevice}</span>
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} aria-label="device">
              {devices.map((d) => <option key={d.id} value={d.id}>{d.display_name}</option>)}
            </select>
          </label>
          <label className="energy-site-select">
            <span>{L.filterType}</span>
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="event type">
              <option value="all">{L.allTypes}</option>
              {TYPE_KEYS.map((key) => <option key={key} value={key}>{L[key]}</option>)}
            </select>
          </label>
        </div>
      </header>

      {loading ? <Loading /> : null}
      {!loading && filtered.length === 0 ? <EmptyState title={L.noEvents} /> : null}

      <ol className="energy-timeline">
        {filtered.map((event) => (
          <li key={event.id} className={`energy-event energy-event-${event.severity}`}>
            <div className="energy-event-head">
              <strong>{event.title}</strong>
              <span className={`energy-pill energy-pill-${event.severity === "critical" ? "bad" : event.severity === "warning" ? "warn" : "neutral"}`}>
                {event.severity}
              </span>
              <span className="energy-pill energy-pill-neutral">{event.kind}</span>
              <span className="energy-pill energy-pill-sim">{event.source}</span>
            </div>
            <p className="muted small">{event.detail}</p>
            <span className="muted small">{formatDateTime(event.at)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
