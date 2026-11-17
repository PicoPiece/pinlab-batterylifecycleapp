import type { EnergySite } from "../types";

export function SiteSelector({
  sites,
  value,
  onChange,
  label,
  compact = false,
}: {
  sites: EnergySite[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  /** Title-bar variant: no visible label, site name only, full name in a tooltip. */
  compact?: boolean;
}) {
  return (
    <label className={`energy-site-select ${compact ? "is-compact" : ""}`}>
      {compact ? null : <span>{label}</span>}
      <select
        value={value}
        aria-label={label}
        title={sites.find((site) => site.id === value)?.name}
        onChange={(event) => onChange(event.target.value)}
      >
        {sites.map((site) => (
          <option key={site.id} value={site.id} title={site.location}>
            {compact ? site.name : `${site.name} — ${site.location}`}
          </option>
        ))}
      </select>
    </label>
  );
}
