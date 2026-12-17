import { useEffect, useMemo } from "react";
import { api } from "../api";

function newSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `view-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Presence is intentionally presentation/session-level: it only tells the
 * backend whether this Battery Detail screen is visible. The backend remains
 * responsible for battery authorization and MQTT command publication.
 */
export function BatteryPresence({ batteryId }: { batteryId: number }) {
  const sessionId = useMemo(() => newSessionId(), [batteryId]);

  useEffect(() => {
    let stopped = false;
    let heartbeat: number | null = null;
    let active = false;

    const send = (nextActive: boolean, keepalive = false) => {
      active = nextActive;
      void api.setBatteryPresence(batteryId, { session_id: sessionId, active: nextActive }, keepalive).catch(() => {
        // Presence is best-effort; it must never break the Passport screen.
      });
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
  }, [batteryId, sessionId]);

  return null;
}
