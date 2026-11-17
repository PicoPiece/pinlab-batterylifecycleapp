/** Format an ISO timestamp in a specific IANA timezone (site-local time). */
export function formatInZone(iso: string | null | undefined, timeZone: string | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return date.toLocaleString(undefined, {
      timeZone: timeZone || undefined,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return date.toLocaleString();
  }
}

export function zoneLabel(timeZone: string | undefined): string {
  return timeZone ? ` (${timeZone})` : "";
}

/** Time only, in the site's timezone — the flow header stays compact. */
export function formatTimeInZone(iso: string | null | undefined, timeZone: string | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return date.toLocaleTimeString(undefined, {
      timeZone: timeZone || undefined,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return date.toLocaleTimeString();
  }
}

/** Human freshness for mobile: "just now", "12s ago", "4 min ago". */
export function freshnessLabel(seconds: number, labels: { justNow: string; secondsAgo: string; minutesAgo: string }): string {
  if (seconds < 5) return labels.justNow;
  if (seconds < 60) return `${seconds} ${labels.secondsAgo}`;
  return `${Math.round(seconds / 60)} ${labels.minutesAgo}`;
}
