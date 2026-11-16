"""Single-process MQTT publisher for battery view presence commands.

The publisher keeps one paho client per backend process and reuses it for every
heartbeat. It is intentionally independent from the telemetry consumer process.
"""
from __future__ import annotations

import json
import ssl
import threading
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

import paho.mqtt.client as mqtt

from app.config import settings


class PublisherUnavailable(RuntimeError):
    pass


class MqttCommandPublisher:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: mqtt.Client | None = None
        self._connected = False

    def _client_or_raise(self) -> mqtt.Client:
        if not settings.mqtt_command_username or not settings.mqtt_command_password:
            raise PublisherUnavailable("MQTT command credentials are not configured")
        if self._client is not None and self._connected:
            return self._client
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=settings.mqtt_command_client_id,
            protocol=mqtt.MQTTv311,
            transport="websockets" if settings.mqtt_transport == "websockets" else "tcp",
        )
        client.username_pw_set(settings.mqtt_command_username, settings.mqtt_command_password)
        if settings.mqtt_transport == "websockets":
            client.ws_set_options(path=settings.mqtt_websocket_path)
        if settings.mqtt_tls:
            client.tls_set(cert_reqs=ssl.CERT_REQUIRED)
        client.reconnect_delay_set(min_delay=1, max_delay=60)
        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.connect(settings.mqtt_broker_host, settings.mqtt_broker_port, keepalive=30)
        client.loop_start()
        self._client = client
        self._connected = True
        return client

    def _on_connect(self, client, userdata, flags, reason_code, properties):
        self._connected = reason_code == 0

    def _on_disconnect(self, client, userdata, flags, reason_code, properties):
        self._connected = False

    def publish_battery_view(
        self,
        *,
        gateway_id: str,
        battery_id: int,
        active: bool,
        viewer_count: int,
    ) -> dict[str, Any]:
        with self._lock:
            client = self._client_or_raise()
            topic = f"pinlab/v1/gateways/{gateway_id}/commands"
            payload = {
                "schema_version": 1,
                "command": "battery_view",
                "command_id": str(uuid4()),
                "gateway_id": gateway_id,
                "battery_id": battery_id,
                "active": active,
                "viewer_sessions": viewer_count,
                "lease_seconds": settings.battery_view_lease_seconds,
                "heartbeat_seconds": settings.battery_view_heartbeat_seconds,
                "sent_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            }
            info = client.publish(topic, json.dumps(payload), qos=1, retain=False)
            if info.rc != mqtt.MQTT_ERR_SUCCESS:
                raise PublisherUnavailable(f"MQTT publish failed rc={info.rc}")
            return {"topic": topic, "mid": info.mid, "payload": payload}


publisher = MqttCommandPublisher()
