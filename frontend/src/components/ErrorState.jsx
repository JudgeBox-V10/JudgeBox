export default function ErrorState({ title = "We hit a snag", message, onRetry, children }) {
  return <section className="state-card state-error" role="alert"><span className="state-icon" aria-hidden="true">!</span><h2>{title}</h2><p>{message}</p>{onRetry && <button className="button button-secondary" onClick={onRetry}>Try again</button>}{children}</section>;
}
