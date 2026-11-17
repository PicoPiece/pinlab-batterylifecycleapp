import type { EnergyQuality, EnergySource } from "../types";

export function QualityPill({ quality, labels }: { quality: EnergyQuality; labels: Record<string, string> }) {
  const tone = quality === "VALID" ? "ok" : quality === "STALE" ? "warn" : "bad";
  const text = labels[quality === "VALID" ? "valid" : quality === "STALE" ? "stale" : quality === "UNAVAILABLE" ? "unavailable" : "stale"];
  return <span className={`energy-pill energy-pill-${tone}`}>{text}</span>;
}

export function SimulatedPill({ labels }: { labels: Record<string, string> }) {
  return <span className="energy-pill energy-pill-sim" title={labels.demoNotice}>{labels.simulated}</span>;
}

export function SourcePill({ source, labels }: { source: EnergySource; labels: Record<string, string> }) {
  const tone = source === "SIMULATED" ? "sim" : "ok";
  return <span className={`energy-pill energy-pill-${tone}`}>{source}</span>;
}
