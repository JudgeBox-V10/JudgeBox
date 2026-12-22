export default function LoadingState({ label = "Loading…" }) {
  return <main className="page-shell"><div className="state-card" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{label}</div></main>;
}
