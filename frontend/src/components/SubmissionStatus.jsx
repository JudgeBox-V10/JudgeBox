const LABELS = { QUEUED: "Waiting in queue", COMPILING: "Compiling your solution", RUNNING: "Running test cases", COMPLETED: "Evaluation complete", FAILED: "Evaluation failed" };

export default function SubmissionStatus({ status, polling = false }) {
  if (!status) return null;
  const terminal = status === "COMPLETED" || status === "FAILED";
  return <section className={`status-banner status-${status.toLowerCase()}`} aria-live="polite">
    <span className={`status-pip${terminal ? "" : " status-pip-active"}`} aria-hidden="true" />
    <div><p className="status-label">{LABELS[status] || "Submission status"}</p><p className="status-detail">{terminal ? `Lifecycle status: ${status}` : `Lifecycle status: ${status}${polling ? " · updating automatically" : ""}`}</p></div>
    <span className="status-code">{status}</span>
  </section>;
}
