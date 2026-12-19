import { useEffect, useMemo } from "react";
import { api } from "../api";

function newSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `view-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Keeps the gateway in LIVE mode while the multi-pack view is visible.
 * Each assigned battery gets its own session id; the backend aggregates and
 * authorizes presence per battery and publishes battery_view commands.
 */
export function PackPresence({ batteryIds }: { batteryIds: number[] }) {
  const key = useMemo(() => batteryIds.join(","), [batteryIds]);

  useEffect(() => {
    const ids = key ? key.split(",").map(Number).filter((id) => Number.isFinite(id)) : [];
    if (ids.length === 0) return;
    const sessions = new Map(ids.map((id) => [id, newSessionId()]));
    let stopped = false;
    let heartbeat: number | null = null;
    let active = false;

    const send = (nextActive: boolean, keepalive = false) => {
      active = nextActive;
      for (const id of ids) {
        const sessionId = sessions.get(id);
        if (!sessionId) continue;
        void api.setBatteryPresence(id, { session_id: sessionId, active: nextActive }, keepalive).catch(() => {
          // Presence is best-effort; it must never break telemetry rendering.
        });
      }
    };

    const stopHeartbeat = (notify: boolean) => {
      if (heartbeat !== null) {
        window.clearInterval(heartbeat);
        heartbeat = null;
      }
      if (notify && active) send(false, true);
      else if (!notify) active = false;
    };

    const startHeartbeat = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (heartbeat !== null) return;
      send(true);
      heartbeat = window.setInterval(() => {
        if (document.visibilityState === "visible") send(true);
      }, 15_000);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") startHeartbeat();
      else stopHeartbeat(true);
    };
    const onPageHide = () => stopHeartbeat(true);

    startHeartbeat();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      stopHeartbeat(true);
    };
  }, [key]);

  return null;
}
