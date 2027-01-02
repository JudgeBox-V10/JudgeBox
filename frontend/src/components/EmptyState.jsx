export default function EmptyState({ title, children }) {
  return <section className="state-card"><span className="state-icon" aria-hidden="true">–</span><h2>{title}</h2><p>{children}</p></section>;
}
