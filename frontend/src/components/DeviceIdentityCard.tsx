import { useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { useI18n } from "../i18n";
import type { DeviceIdentity, TelemetryConnectivityStatus } from "../types";

function valueOrUnknown(value: string | null | undefined, unknown: string): string {
  return value && value.trim() ? value : unknown;
}

export function DeviceIdentityCard({
  batteryId,
  gatewayId,
  connectivity,
  telemetryLastSeenAt,
}: {
  batteryId: number;
  gatewayId: string | null;
  connectivity: TelemetryConnectivityStatus;
  telemetryLastSeenAt: string | null;
}) {
  const { t } = useI18n();
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const refresh = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await api.deviceIdentity(batteryId, controller.signal);
        if (active) {
          setIdentity(response);
          setError("");
        }
      } catch (requestError) {
        if (active) {
          const aborted = typeof requestError === "object" && requestError !== null && "name" in requestError
            && (requestError as { name?: string }).name === "AbortError";
          if (!aborted) setError(t("passport.identityUnavailable"));
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30_000);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
    };
  }, [batteryId, t]);

  const unknown = t("common.unknown");
  const resolvedGatewayId = identity?.gateway_id ?? gatewayId ?? unknown;
  const gateway = identity?.gateway;
  const bms = identity?.bms;
  const lastSeen = identity?.last_seen_at ?? telemetryLastSeenAt;

  return (
    <section className="card device-identity-card" aria-label={t("passport.deviceIdentity")}>
      <div className="card-head">
        <div>
          <span className="eyebrow">{t("passport.deviceIdentity")}</span>
          <h3>{t("passport.deviceIdentityTitle")}</h3>
        </div>
        <span className={`telemetry-status telemetry-status-${connectivity}`}>
          {t(`telemetry.${connectivity}`)}
        </span>
      </div>
      <dl className="device-identity-grid">
        <div><dt>{t("passport.gatewayId")}</dt><dd>{resolvedGatewayId}</dd></div>
        <div><dt>{t("passport.gatewayMac")}</dt><dd>{valueOrUnknown(gateway?.mac, unknown)}</dd></div>
        <div><dt>{t("passport.gatewayHwVersion")}</dt><dd>{valueOrUnknown(gateway?.hardware_revision, unknown)}</dd></div>
        <div><dt>{t("passport.gatewayFwVersion")}</dt><dd>{valueOrUnknown(gateway?.firmware_version, unknown)}</dd></div>
        <div><dt>{t("passport.bmsSerial")}</dt><dd>{valueOrUnknown(bms?.serial_number, unknown)}</dd></div>
        <div><dt>{t("passport.bmsHwVersion")}</dt><dd>{valueOrUnknown(bms?.hardware_version, unknown)}</dd></div>
        <div><dt>{t("passport.bmsFwVersion")}</dt><dd>{valueOrUnknown(bms?.firmware_version, unknown)}</dd></div>
        {bms?.model ? <div><dt>{t("passport.bmsModel")}</dt><dd>{bms.model}</dd></div> : null}
        {bms?.software ? <div><dt>{t("passport.bmsSoftware")}</dt><dd>{bms.software}</dd></div> : null}
        {bms?.ble_mac ? <div><dt>{t("passport.bmsBleMac")}</dt><dd>{bms.ble_mac}</dd></div> : null}
      </dl>
      <div className="device-identity-meta">
        <span><b>{t("passport.lastSeen")}</b> {lastSeen ? formatDateTime(lastSeen) : unknown}</span>
        {gateway?.hardware_model ? <span><b>{t("passport.gatewayModel")}</b> {gateway.hardware_model}</span> : null}
        {gateway?.firmware_commit ? <span><b>{t("passport.firmwareCommit")}</b> {gateway.firmware_commit}</span> : null}
        {bms?.rs485_address ? <span><b>{t("passport.bmsRs485Address")}</b> {bms.rs485_address}</span> : null}
        {typeof bms?.identity_verified === "boolean" ? (
          <span><b>{t("passport.bmsIdentityVerified")}</b> {bms.identity_verified ? t("common.yes") : t("common.no")}</span>
        ) : null}
        {identity?.identity_source ? <span><b>{t("passport.identitySource")}</b> {identity.identity_source}</span> : null}
      </div>
      {error ? <p className="muted small">{error}</p> : null}
    </section>
  );
}
