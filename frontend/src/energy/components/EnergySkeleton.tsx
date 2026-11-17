export function EnergySkeleton({ hero = true }: { hero?: boolean }) {
  return (
    <div className="energy-skeleton" role="status" aria-live="polite" aria-label="loading">
      {hero ? <span className="sk-hero" /> : null}
      <span className="sk-row" />
      <span className="sk-row" />
    </div>
  );
}
