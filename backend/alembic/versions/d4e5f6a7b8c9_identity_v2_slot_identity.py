"""identity-v2 per-slot BMS identities

Revision ID: d4e5f6a7b8c9
Revises: b2c3d4e5f6a7
Create Date: 2026-12-20
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "bms_slot_identities",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("gateway_id", sa.Integer(), nullable=False),
        sa.Column("battery_slot", sa.Integer(), nullable=False),
        sa.Column("rs485_address", sa.Integer(), nullable=True),
        sa.Column("serial_number", sa.String(length=120), nullable=True),
        sa.Column("device_type", sa.String(length=80), nullable=True),
        sa.Column("manufacturer", sa.String(length=120), nullable=True),
        sa.Column("model", sa.String(length=120), nullable=True),
        sa.Column("battery_model", sa.String(length=120), nullable=True),
        sa.Column("software", sa.String(length=120), nullable=True),
        sa.Column("software_code", sa.String(length=80), nullable=True),
        sa.Column("hardware_version", sa.String(length=80), nullable=True),
        sa.Column("firmware_version", sa.String(length=120), nullable=True),
        sa.Column("protocol", sa.String(length=64), nullable=True),
        sa.Column("ble_mac", sa.String(length=32), nullable=True),
        sa.Column("identity_source", sa.String(length=80), nullable=True),
        sa.Column("identity_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("raw_payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["gateway_id"], ["gateways.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("gateway_id", "battery_slot", name="uq_bms_slot_identity_gateway_slot"),
    )
    op.create_index(
        "ix_bms_slot_identities_gateway_id",
        "bms_slot_identities",
        ["gateway_id"],
        unique=False,
    )
    op.create_index(
        "ix_bms_slot_identity_gateway_slot",
        "bms_slot_identities",
        ["gateway_id", "battery_slot"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_bms_slot_identity_gateway_slot", table_name="bms_slot_identities")
    op.drop_index("ix_bms_slot_identities_gateway_id", table_name="bms_slot_identities")
    op.drop_table("bms_slot_identities")
