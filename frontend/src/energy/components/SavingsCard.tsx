import type { SavingsEstimate } from "../types";

const money = (value: number | null, currency: string) =>
  value === null
    ? "—"
    : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value) +
      (currency === "VND" ? "đ" : ` ${currency}`);

/**
 * Estimated savings. Every number here is derived from the accounting audit:
 * savings = (consumption − grid import) × tariff, with the tariff returned by the
 * API as an explicit, non-billable assumption. Export is never credited because
 * the contract has no feed-in tariff source.
 */
export function SavingsCard({
  savings,
  labels,
}: {
  savings: SavingsEstimate | null;
  labels: Record<string, string>;
}) {
  if (!savings) {
    return (
      <div className="savings-card is-empty">
        <div className="savings-head">
          <span className="panel-kicker">{labels.savingsTitle}</span>
          <span className="savings-demo">{labels.savingsDemo}</span>
        </div>
        <p className="muted small">{labels.unavailableBanner}</p>
      </div>
    );
  }

  const { assumptions } = savings;
  const currency = assumptions.currency;

  return (
    <div className="savings-card">
      <div className="savings-head">
        <span className="panel-kicker">{labels.savingsTitle}</span>
        <span className="savings-demo">{labels.savingsDemo}</span>
      </div>

      <strong className="savings-amount">{money(savings.savings_vnd, currency)}</strong>
      <span className="savings-formula">
        {savings.self_supplied_kwh?.toFixed(1) ?? "—"} kWh ×{" "}
        {new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(assumptions.tariff_import_vnd_per_kwh)} đ/kWh
      </span>
      <span className="savings-formula-caption">{labels.savingsFormula}</span>

      <dl className="savings-rows">
        <div>
          <dt>{labels.billWithoutPv}</dt>
          <dd>{money(savings.bill_without_pv_vnd, currency)}</dd>
        </div>
        <div>
          <dt>{labels.billWithPv}</dt>
          <dd>{money(savings.bill_with_pv_vnd, currency)}</dd>
        </div>
      </dl>

      <p className="savings-note">
        {labels.tariffAssumption}: {assumptions.tariff_import_vnd_per_kwh.toFixed(0)} {currency}/kWh ·{" "}
        {assumptions.assumption_source}
      </p>
      <p className="savings-disclaimer">{labels.savingsDisclaimer}</p>
    </div>
  );
}
