import { useEffect, useState } from "react";
import { leaderboardApi } from "../api/leaderboard.js";
import LoadingState from "../components/LoadingState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EmptyState from "../components/EmptyState.jsx";
import "./leaderboard.css";

const percent = value => `${(Number(value) * 100).toFixed(1)}%`;

export default function LeaderboardPage() {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      leaderboardApi.list(page, { signal: controller.signal }),
      leaderboardApi.me({ signal: controller.signal }),
    ]).then(([list, me]) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(list?.entries) || !list?.pagination || !me?.entry) throw new Error("The leaderboard response is incomplete.");
      setData({ ...list, me: me.entry });
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message || "The leaderboard could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, refresh]);

  const reload = () => setRefresh(value => value + 1);
  return <main className="page-main leaderboard">
    <section className="hero-row">
      <div><p className="eyebrow">STUDENT RANKINGS</p><h1>Leaderboard</h1>
        <p className="lead">Compare progress across completed submissions.</p></div>
      <button className="button button-secondary" onClick={reload} disabled={loading}>Refresh</button>
    </section>
    {loading ? <LoadingState label="Loading leaderboard…" /> :
      error ? <ErrorState title="Leaderboard unavailable" message={error} onRetry={reload} /> :
      data && <>
        <section className="state-card leaderboard-personal" aria-label="Your ranking">
          <h2>Your ranking</h2>
          <p>{data.me.rank == null ? "Unranked" : `Rank #${data.me.rank}`} · {data.me.solved} solved · {data.me.accepted}/{data.me.attempts} accepted · {percent(data.me.acceptanceRate)}</p>
        </section>
        {data.entries.length === 0 ? <EmptyState title="No rankings yet">No eligible entries are available on this page.</EmptyState> :
          <div className="leaderboard-scroll" role="region" aria-label="Student rankings" tabIndex={0}>
            <table><caption className="leaderboard-caption">Student rankings</caption>
              <thead><tr><th scope="col">Rank</th><th scope="col">Student</th><th scope="col">Solved</th><th scope="col">Attempts</th><th scope="col">Accepted</th><th scope="col">Acceptance rate</th></tr></thead>
              <tbody>{data.entries.map((entry, index) => <tr key={index} className={entry.isCurrent ? "leaderboard-current" : undefined}>
                <td>#{entry.rank}</td><th scope="row">{entry.name} {entry.isCurrent && <span className="count-chip">You</span>}</th>
                <td>{entry.solved}</td><td>{entry.attempts}</td><td>{entry.accepted}</td><td>{percent(entry.acceptanceRate)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        <nav className="leaderboard-pagination" aria-label="Leaderboard pages">
          <button className="button button-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span aria-live="polite">Page {page} of {Math.max(1, data.pagination.totalPages)}</span>
          <button className="button button-secondary" disabled={page >= data.pagination.totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
        </nav>
      </>}
  </main>;
}
