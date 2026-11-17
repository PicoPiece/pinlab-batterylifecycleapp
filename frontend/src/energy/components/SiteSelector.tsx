import type { EnergySite } from "../types";

export function SiteSelector({
  sites,
  value,
  onChange,
  label,
}: {
  sites: EnergySite[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <label className="energy-site-select">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {sites.map((site) => (
          <option key={site.id} value={site.id}>
            {site.name} — {site.location}
          </option>
        ))}
      </select>
    </label>
  );
}
