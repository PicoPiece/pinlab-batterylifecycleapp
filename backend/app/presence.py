"""Battery Detail presence -> battery_view MQTT command aggregation."""
from __future__ import annotations

import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Battery, BatteryPresenceSession, GatewayBatteryAssignment
from app.mqtt.publisher import PublisherUnavailable, publisher
from app.schemas import BatteryPresenceRead


class PresenceConflict(ValueError):
    pass


# Presence aggregation is read-after-write. Serialize it within the API process
# so concurrent heartbeats cannot publish an inconsistent viewer count.
_PRESENCE_LOCK = threading.Lock()


def _utc(value: datetime | None = None) -> datetime:
    value = value or datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _current_gateway(db: Session, battery_id: int) -> GatewayBatteryAssignment | None:
    return db.scalar(
        select(GatewayBatteryAssignment)
        .where(
            GatewayBatteryAssignment.battery_id == battery_id,
            GatewayBatteryAssignment.unassigned_at.is_(None),
        )
        .order_by(GatewayBatteryAssignment.assigned_at.desc(), GatewayBatteryAssignment.id.desc())
        .limit(1)
    )


def _active_viewer_count(db: Session, battery_id: int, now: datetime) -> int:
    cutoff = now - timedelta(seconds=settings.battery_view_lease_seconds)
    return int(
        db.scalar(
            select(func.count(BatteryPresenceSession.id)).where(
                BatteryPresenceSession.battery_id == battery_id,
                BatteryPresenceSession.is_active.is_(True),
                BatteryPresenceSession.last_seen_at >= cutoff,
            )
        )
        or 0
    )


def update_presence(
    db: Session,
    *,
    battery: Battery,
    user_id: int,
    session_id: str,
    active: bool,
    now: datetime | None = None,
) -> BatteryPresenceRead:
    with _PRESENCE_LOCK:
        return _update_presence_locked(
            db,
            battery=battery,
            user_id=user_id,
            session_id=session_id,
            active=active,
            now=now,
        )


def _update_presence_locked(
    db: Session,
    *,
    battery: Battery,
    user_id: int,
    session_id: str,
    active: bool,
    now: datetime | None = None,
) -> BatteryPresenceRead:
    current = _utc(now)
    session = db.scalar(
        select(BatteryPresenceSession).where(BatteryPresenceSession.session_id == session_id)
    )
    if session is not None and session.battery_id != battery.id:
        raise PresenceConflict("Session belongs to another battery")
    if session is None:
        session = BatteryPresenceSession(
            session_id=session_id,
            battery_id=battery.id,
            user_id=user_id,
            is_active=active,
            last_seen_at=current,
        )
        db.add(session)
    else:
        session.user_id = user_id
        session.is_active = active
        session.last_seen_at = current
    try:
        db.commit()
    except IntegrityError:
        # Two simultaneous heartbeats for a new viewer can race on the unique
        # session_id. Re-read and update the winner instead of returning 500.
        db.rollback()
        session = db.scalar(
            select(BatteryPresenceSession).where(BatteryPresenceSession.session_id == session_id)
        )
        if session is None or session.battery_id != battery.id:
            raise PresenceConflict("Session belongs to another battery")
        session.user_id = user_id
        session.is_active = active
        session.last_seen_at = current
        db.commit()

    viewer_count = _active_viewer_count(db, battery.id, current)
    if active and viewer_count < 1:
        viewer_count = 1
    assignment = _current_gateway(db, battery.id)
    gateway_id = assignment.gateway.gateway_id if assignment is not None else None
    published = False
    reason: str | None = None

    if gateway_id is None:
        reason = "no_active_gateway"
    elif not active and viewer_count > 0:
        reason = "other_viewers_active"
    else:
        try:
            publisher.publish_battery_view(
                gateway_id=gateway_id,
                battery_id=battery.id,
                active=active,
                viewer_count=viewer_count,
                session_id=session_id,
            )
            published = True
        except PublisherUnavailable as exc:
            reason = str(exc)
        except Exception as exc:  # pragma: no cover - defensive broker failure path
            reason = f"publish_failed: {exc}"

    return BatteryPresenceRead(
        battery_id=battery.id,
        session_id=session_id,
        active=active,
        viewer_count=viewer_count,
        gateway_id=gateway_id,
        published=published,
        reason=reason,
        lease_seconds=settings.battery_view_lease_seconds,
        heartbeat_seconds=settings.battery_view_heartbeat_seconds,
    )
