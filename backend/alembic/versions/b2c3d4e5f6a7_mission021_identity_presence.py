"""Mission 021 device identity and battery screen presence.

Adds gateway/BMS identity tables and short-lived viewer sessions. No existing
telemetry, Gateway assignment or Battery Passport data is rewritten.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "gateway_identities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("gateway_id", sa.Integer(), sa.ForeignKey("gateways.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mac", sa.String(length=64), nullable=True),
        sa.Column("hardware_model", sa.String(length=120), nullable=True),
        sa.Column("hardware_revision", sa.String(length=80), nullable=True),
        sa.Column("firmware_version", sa.String(length=120), nullable=True),
        sa.Column("firmware_commit", sa.String(length=120), nullable=True),
        sa.Column("identity_source", sa.String(length=80), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("raw_payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("gateway_id", name="uq_gateway_identities_gateway_id"),
    )
    op.create_index("ix_gateway_identities_gateway_id", "gateway_identities", ["gateway_id"])

    op.create_table(
        "bms_identities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("gateway_id", sa.Integer(), sa.ForeignKey("gateways.id", ondelete="CASCADE"), nullable=False),
        sa.Column("serial_number", sa.String(length=120), nullable=True),
        sa.Column("device_type", sa.String(length=80), nullable=True),
        sa.Column("hardware_version", sa.String(length=80), nullable=True),
        sa.Column("firmware_version", sa.String(length=120), nullable=True),
        sa.Column("protocol", sa.String(length=64), nullable=True),
        sa.Column("identity_source", sa.String(length=80), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("raw_payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("gateway_id", name="uq_bms_identities_gateway_id"),
        sa.UniqueConstraint("serial_number", name="uq_bms_identities_serial_number"),
    )
    op.create_index("ix_bms_identities_gateway_id", "bms_identities", ["gateway_id"])
    op.create_index("ix_bms_identities_serial_number", "bms_identities", ["serial_number"])

    op.create_table(
        "battery_presence_sessions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("session_id", sa.String(length=128), nullable=False),
        sa.Column("battery_id", sa.Integer(), sa.ForeignKey("batteries.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("session_id", name="uq_battery_presence_sessions_session_id"),
    )
    op.create_index("ix_battery_presence_sessions_session_id", "battery_presence_sessions", ["session_id"])
    op.create_index("ix_battery_presence_sessions_battery_id", "battery_presence_sessions", ["battery_id"])
    op.create_index("ix_battery_presence_active_lookup", "battery_presence_sessions", ["battery_id", "is_active", "last_seen_at"])


def downgrade() -> None:
    op.drop_index("ix_battery_presence_active_lookup", table_name="battery_presence_sessions")
    op.drop_index("ix_battery_presence_sessions_battery_id", table_name="battery_presence_sessions")
    op.drop_index("ix_battery_presence_sessions_session_id", table_name="battery_presence_sessions")
    op.drop_table("battery_presence_sessions")

    op.drop_index("ix_bms_identities_serial_number", table_name="bms_identities")
    op.drop_index("ix_bms_identities_gateway_id", table_name="bms_identities")
    op.drop_table("bms_identities")

    op.drop_index("ix_gateway_identities_gateway_id", table_name="gateway_identities")
    op.drop_table("gateway_identities")
