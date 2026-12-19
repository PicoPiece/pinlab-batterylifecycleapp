"""Multi-battery telemetry overview (assigned gateway slots).

Lists the currently assigned battery packs for active gateways with their
latest verified REAL_BMS sample and connectivity state. Reuses the existing
``latest_telemetry`` read model so authorization, freshness thresholds and
source filtering stay identical to the per-battery dashboard.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.authorization import AccessContext, get_access_context
from app.database import get_db
from app.models import Battery, Gateway, GatewayBatteryAssignment
from app.schemas import TelemetryLatestRead
from app.telemetry import latest_telemetry

router = APIRouter(prefix="/telemetry", tags=["telemetry"])


@router.get("/packs", response_model=list[TelemetryLatestRead])
def list_pack_telemetry(
    db: Session = Depends(get_db),
    ctx: AccessContext = Depends(get_access_context),
    gateway_id: str | None = Query(default=None, max_length=80),
) -> list[TelemetryLatestRead]:
    now = datetime.now(timezone.utc)
    stmt = (
        select(GatewayBatteryAssignment)
        .join(Gateway, GatewayBatteryAssignment.gateway_id == Gateway.id)
        .join(Battery, GatewayBatteryAssignment.battery_id == Battery.id)
        .where(
            GatewayBatteryAssignment.unassigned_at.is_(None),
            Gateway.is_active.is_(True),
            Battery.is_deleted.is_(False),
        )
        .order_by(Gateway.gateway_id.asc(), GatewayBatteryAssignment.battery_slot.asc())
    )
    if gateway_id:
        stmt = stmt.where(Gateway.gateway_id == gateway_id)
    assignments = list(db.scalars(stmt).all())
    result: list[TelemetryLatestRead] = []
    for assignment in assignments:
        battery = assignment.battery
        if battery is None or not ctx.can_read_battery(battery):
            continue
        result.append(latest_telemetry(db, battery, now=now))
    return result
