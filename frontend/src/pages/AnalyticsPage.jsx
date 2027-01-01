import { useEffect, useMemo, useState } from "react";
import { analyticsApi } from "../api/analytics.js";
import EmptyState from "../components/EmptyState.jsx";
import "./analytics.css";

const PAGE_SIZE = 20;
const VERDICT_LABELS = {
  AC: "Accepted",
  WA: "Wrong Answer",
  CE: "Compilation Error",
  TLE: "Time Limit Exceeded",
  RE: "Runtime Error",
  IE: "Internal Error",
};
const SECTION_KEYS = ["overview", "verdicts", "activity", "students", "problems", "execution"];
const SHARED_SECTION_KEYS = ["overview", "verdicts", "activity", "problems", "execution"];

function initialSections() {
  return Object.fromEntries(SECTION_KEYS.map(key => [key, { data: null, error: "", loading: true }]));
}

function isValidResponse(key, value) {
  if (key === "overview") return value?.overview && typeof value.overview === "object";
  if (key === "verdicts") return Array.isArray(value?.verdicts?.verdicts);
  if (key === "activity") return Array.isArray(value?.activity?.days);
  if (key === "students") return Array.isArray(value?.students) && value?.pagination && typeof value.pagination === "object";
  if (key === "problems") return Array.isArray(value?.problems);
  return key === "execution" && value?.execution && typeof value.execution === "object";
}

function mergeOptions(current, incoming, idKey) {
  const options = new Map(current.map(item => [item[idKey], item]));
  for (const item of incoming) {
    if (typeof item?.[idKey] === "string" && typeof item?.name === "string" && item.name.trim()) {
      options.set(item[idKey], { [idKey]: item[idKey], name: item.name });
    }
  }
  return [...options.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function count(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat().format(value) : "Not available";
}

function percent(value) {
  return Number.isFinite(value) ? `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)}%` : "Not available";
}

function duration(value) {
  return Number.isFinite(value) ? `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)} ms` : "Not available";
}

function bytes(value) {
  if (!Number.isFinite(value)) return "Not available";
  if (value === 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value / (1024 ** exponent))} ${units[exponent]}`;
}

function dateLabel(value) {
  if (typeof value !== "string" || !value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function Panel({ id, title, state, onRetry, children, emptyMessage }) {
  return <section className="analytics-panel" aria-labelledby={`${id}-heading`} aria-busy={state.loading}>
    <div className="analytics-panel-heading"><h2 id={`${id}-heading`}>{title}</h2>{state.loading && state.data && <span className="analytics-refreshing" role="status">Updating…</span>}</div>
    {state.loading && !state.data && <p className="analytics-inline-status" role="status">Loading {title.toLowerCase()}…</p>}
    {state.error && <div className="analytics-error" role="alert"><p>{state.error}</p><button className="button button-secondary" type="button" onClick={onRetry}>Retry {title.toLowerCase()}</button></div>}
    {state.data && children(state.data)}
    {!state.loading && !state.error && !state.data && <EmptyState title={`${title} unavailable`}>{emptyMessage || "No data is available."}</EmptyState>}
  </section>;
}

function Overview({ data }) {
  const metrics = [
    ["Registered students", data.totalStudents],
    ["Problems", data.totalProblems],
    ["Submissions", data.totalSubmissions],
    ["Acceptance rate", data.acceptanceRatePercent, true],
  ];
  return <div className="analytics-metric-grid">{metrics.map(([label, value, isPercent]) => <article className="analytics-metric-card" key={label}>
    <p>{label}</p><strong>{isPercent ? percent(value) : count(value)}</strong>
  </article>)}</div>;
}

function VerdictChart({ data }) {
  const rows = data.verdicts;
  if (!rows.length) return <EmptyState title="No verdicts yet">Final submission verdicts will appear here after evaluation.</EmptyState>;
  const maxCount = Math.max(1, ...rows.map(row => Number(row.count) || 0));
  return <figure className="analytics-chart">
    <figcaption>Final submission verdict distribution</figcaption>
    <div className="analytics-chart-legend" aria-label="Verdict legend">
      {rows.map(row => <span key={row.verdict}><i className={`analytics-swatch verdict-${row.verdict.toLowerCase()}`} aria-hidden="true" />{VERDICT_LABELS[row.verdict] || row.verdict}</span>)}
    </div>
    <div className="analytics-verdict-list" aria-label="Verdict counts and percentages">
      {rows.map(row => <div className="analytics-verdict-row" key={row.verdict}>
        <span className="analytics-verdict-label">{VERDICT_LABELS[row.verdict] || row.verdict}</span>
        <span className="analytics-bar-track" aria-hidden="true"><span className={`analytics-bar verdict-${row.verdict.toLowerCase()}`} style={{ width: `${Math.max(0, Math.min(100, (Number(row.count) || 0) / maxCount * 100))}%` }} /></span>
        <strong>{count(Number(row.count))}</strong><span>{percent(Number(row.percentage))}</span>
      </div>)}
    </div>
  </figure>;
}

function ActivityChart({ data }) {
  const days = data.days;
  if (!days.length) return <EmptyState title="No submission activity">No submissions match the selected date and filter range.</EmptyState>;
  const maxCount = Math.max(1, ...days.map(day => Number(day.count) || 0));
  return <figure className="analytics-chart">
    <figcaption>Submissions by creation date (UTC)</figcaption>
    <div className="analytics-activity-list" aria-label="Submission activity by UTC date">
      {days.map(day => <div className="analytics-activity-row" key={day.date}>
        <time dateTime={day.date}>{day.date}</time>
        <span className="analytics-bar-track" aria-hidden="true"><span className="analytics-bar" style={{ width: `${Math.max(0, Math.min(100, (Number(day.count) || 0) / maxCount * 100))}%` }} /></span>
        <strong>{count(Number(day.count))}</strong>
      </div>)}
    </div>
    <p className="analytics-axis-label">Date (UTC) <span>Submissions</span></p>
  </figure>;
}

function StudentsTable({ data, page, onPageChange }) {
  if (!data.students.length) return <EmptyState title="No student results">No students have eligible completed submissions in this filter range.</EmptyState>;
  const totalPages = Math.max(1, Number(data.pagination?.totalPages) || 0);
  return <>
    <div className="analytics-table-scroll" role="region" aria-label="Student performance table" tabIndex={0}>
      <table className="analytics-table"><caption>Student performance</caption>
        <thead><tr><th scope="col">Student</th><th scope="col">Attempts</th><th scope="col">Accepted</th><th scope="col">Unsuccessful</th><th scope="col">Acceptance rate</th><th scope="col">Problems solved</th><th scope="col">Last submission (UTC)</th></tr></thead>
        <tbody>{data.students.map(student => <tr key={student.studentId}>
          <th scope="row">{student.name}</th><td>{count(student.totalAttempts)}</td><td>{count(student.acceptedSubmissions)}</td>
          <td>{count(student.unsuccessfulSubmissions)}</td><td>{percent(student.acceptanceRatePercent)}</td>
          <td>{count(student.problemsSolved)}</td><td>{dateLabel(student.lastSubmissionAt)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <nav className="analytics-pagination" aria-label="Student performance pages">
      <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page} of {totalPages} · {count(data.pagination.total)} students</span>
      <button className="button button-secondary" type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
    </nav>
  </>;
}

function ProblemsTable({ data }) {
  if (!data.problems.length) return <EmptyState title="No problem results">No problems match the selected filters.</EmptyState>;
  return <div className="analytics-table-scroll" role="region" aria-label="Problem performance table" tabIndex={0}>
    <table className="analytics-table"><caption>Problem performance</caption>
      <thead><tr><th scope="col">Problem</th><th scope="col">Difficulty</th><th scope="col">Attempts</th><th scope="col">Accepted</th><th scope="col">Unsuccessful</th><th scope="col">Acceptance rate</th><th scope="col">Students attempted</th><th scope="col">Students solved</th><th scope="col">Solve rate</th></tr></thead>
      <tbody>{data.problems.map(problem => <tr key={problem.problemId}>
        <th scope="row">{problem.title}</th><td>{problem.difficulty}</td><td>{count(problem.totalAttempts)}</td>
        <td>{count(problem.acceptedSubmissions)}</td><td>{count(problem.unsuccessfulSubmissions)}</td>
        <td>{percent(problem.acceptanceRatePercent)}</td><td>{count(problem.distinctStudentsAttempted)}</td>
        <td>{count(problem.distinctStudentsSolved)}</td><td>{percent(problem.solveRatePercent)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function ExecutionMetrics({ data }) {
  const items = [
    ["Average execution duration", duration(data.averageExecutionTimeMs)],
    ["Maximum execution duration", duration(data.maximumExecutionTimeMs)],
    ["Timed out submissions", count(data.timeLimitExceededSubmissions)],
    ["Runtime errors", count(data.runtimeErrorSubmissions)],
    ["Compilation errors", count(data.compilationErrorSubmissions)],
    ["Timeout rate", percent(data.timeoutRatePercent)],
    ["Average memory", bytes(data.averageMemoryBytes)],
    ["Maximum memory", bytes(data.maximumMemoryBytes)],
    ["Average CPU time", duration(data.averageCpuTimeMs)],
    ["Maximum CPU time", duration(data.maximumCpuTimeMs)],
  ];
  return <>
    <div className="analytics-execution-grid">{items.map(([label, value]) => <article className="analytics-execution-card" key={label}>
      <p>{label}</p><strong>{value}</strong>
    </article>)}</div>
    <p className="analytics-measurement-note">{count(data.executionDurationSubmissionCount)} submissions have recorded execution duration measurements. {count(data.executionTimeMeasurementCount)} per-test duration measurements are available. {data.measurementScope}</p>
  </>;
}

export default function AnalyticsPage() {
  const [studentId, setStudentId] = useState("");
  const [problemId, setProblemId] = useState("");
  const [verdict, setVerdict] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [sections, setSections] = useState(initialSections);
  const [studentOptions, setStudentOptions] = useState([]);
  const [problemOptions, setProblemOptions] = useState([]);
  const filters = useMemo(() => ({ studentId, problemId, verdict, from, to }), [studentId, problemId, verdict, from, to]);
  const invalidDateRange = Boolean(from && to && from > to);
  const sharedRequestKey = JSON.stringify({ filters, retry });
  const studentsRequestKey = JSON.stringify({ filters, page, retry });

  useEffect(() => {
    if (invalidDateRange) return undefined;
    const controller = new AbortController();
    const calls = {
      overview: analyticsApi.getOverview(filters, { signal: controller.signal }),
      verdicts: analyticsApi.getVerdicts(filters, { signal: controller.signal }),
      activity: analyticsApi.getActivity(filters, { signal: controller.signal }),
      problems: analyticsApi.getProblems(filters, { signal: controller.signal }),
      execution: analyticsApi.getExecution(filters, { signal: controller.signal }),
    };
    Promise.allSettled(SHARED_SECTION_KEYS.map(key => calls[key])).then(results => {
      if (controller.signal.aborted) return;
      const next = {};
      results.forEach((result, index) => {
        const key = SHARED_SECTION_KEYS[index];
        if (result.status === "fulfilled" && isValidResponse(key, result.value)) {
          next[key] = { data: result.value, error: "", loading: false };
          if (key === "problems") {
            const options = result.value.problems.map(problem => ({ problemId: problem.problemId, name: problem.title }));
            setProblemOptions(current => mergeOptions(current, options, "problemId"));
          }
        } else {
          const message = result.status === "rejected" ? result.reason?.message : "The backend returned an incomplete analytics response.";
          next[key] = { error: message || `${key} analytics could not be loaded.`, loading: false };
        }
      });
      setSections(previous => ({ ...previous, ...Object.fromEntries(SHARED_SECTION_KEYS.map(key => [key, {
        data: next[key].data ?? previous[key].data,
        error: next[key].error,
        loading: false,
        requestKey: sharedRequestKey,
      }])) }));
    });
    return () => controller.abort();
  }, [filters, retry, invalidDateRange, sharedRequestKey]);

  useEffect(() => {
    if (invalidDateRange) return undefined;
    const controller = new AbortController();
    analyticsApi.getStudents({ ...filters, page, pageSize: PAGE_SIZE }, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (!isValidResponse("students", data)) throw new Error("The backend returned an incomplete analytics response.");
        setStudentOptions(current => mergeOptions(current, data.students, "studentId"));
        setSections(previous => ({
          ...previous,
          students: { data, error: "", loading: false, requestKey: studentsRequestKey },
        }));
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setSections(previous => ({
          ...previous,
          students: {
            data: previous.students.data,
            error: error.message || "student analytics could not be loaded.",
            loading: false,
            requestKey: studentsRequestKey,
          },
        }));
      });
    return () => controller.abort();
  }, [filters, page, retry, invalidDateRange, studentsRequestKey]);

  function updateFilter(setter, value) {
    setter(value);
    setPage(1);
  }

  function resetFilters() {
    setStudentId(""); setProblemId(""); setVerdict(""); setFrom(""); setTo(""); setPage(1);
  }

  const reload = () => setRetry(value => value + 1);
  const retrySection = () => reload();
  const visibleSections = Object.fromEntries(SECTION_KEYS.map(key => {
    const expectedRequestKey = key === "students" ? studentsRequestKey : sharedRequestKey;
    const matchesCurrentRequest = sections[key].requestKey === expectedRequestKey;
    return [key, {
      ...sections[key],
      loading: !invalidDateRange && !matchesCurrentRequest,
      error: matchesCurrentRequest ? sections[key].error : "",
    }];
  }));

  return <main className="page-main analytics-page">
    <header className="hero-row analytics-hero">
      <div><p className="eyebrow">INSTRUCTOR WORKSPACE</p><h1>Instructor analytics</h1><p className="lead">Review student outcomes, problem performance, and recorded judge execution metrics.</p></div>
      <button className="button button-secondary" type="button" onClick={reload} disabled={Object.values(visibleSections).some(section => section.loading)}>Refresh analytics</button>
    </header>

    {invalidDateRange && <p className="analytics-date-error" role="alert">Start date must be on or before end date. Dashboard data has not been refreshed.</p>}
    <section className="analytics-filters" aria-labelledby="analytics-filters-heading">
      <div className="analytics-filters-heading"><div><p className="eyebrow">FILTERS</p><h2 id="analytics-filters-heading">Explore analytics</h2></div><button className="button button-quiet" type="button" onClick={resetFilters}>Reset filters</button></div>
      <div className="analytics-filter-grid">
        <label>Student<select aria-label="Student" value={studentId} onChange={event => updateFilter(setStudentId, event.target.value)}>
          <option value="">All students</option>{studentOptions.map(student => <option value={student.studentId} key={student.studentId}>{student.name}</option>)}
        </select><small className="analytics-filter-note">Student choices come from eligible result pages; browse student pages to load more.</small></label>
        <label>Problem<select aria-label="Problem" value={problemId} onChange={event => updateFilter(setProblemId, event.target.value)}>
          <option value="">All problems</option>{problemOptions.map(problem => <option value={problem.problemId} key={problem.problemId}>{problem.name}</option>)}
        </select></label>
        <label>Verdict<select aria-label="Verdict" value={verdict} onChange={event => updateFilter(setVerdict, event.target.value)}>
          <option value="">All verdicts</option>{Object.entries(VERDICT_LABELS).map(([value, label]) => <option key={value} value={value}>{label} ({value})</option>)}
        </select></label>
        <label>Start date<input aria-label="Start date" type="date" value={from} onChange={event => updateFilter(setFrom, event.target.value)} /></label>
        <label>End date<input aria-label="End date" type="date" value={to} onChange={event => updateFilter(setTo, event.target.value)} /></label>
      </div>
    </section>

    <div className="analytics-dashboard-grid">
      <Panel id="overview" title="Overview" state={visibleSections.overview} onRetry={retrySection} emptyMessage="Overview metrics are unavailable.">{data => <Overview data={data.overview} />}</Panel>
      <Panel id="verdicts" title="Verdict distribution" state={visibleSections.verdicts} onRetry={retrySection}>{data => <VerdictChart data={data.verdicts} />}</Panel>
      <Panel id="activity" title="Submission activity" state={visibleSections.activity} onRetry={retrySection}>{data => <ActivityChart data={data.activity} />}</Panel>
      <Panel id="students" title="Student performance" state={visibleSections.students} onRetry={retrySection}>{data => <StudentsTable data={data} page={page} onPageChange={setPage} />}</Panel>
      <Panel id="problems" title="Problem performance" state={visibleSections.problems} onRetry={retrySection}>{data => <ProblemsTable data={data} />}</Panel>
      <Panel id="execution" title="Execution statistics" state={visibleSections.execution} onRetry={retrySection}>{data => <ExecutionMetrics data={data.execution} />}</Panel>
    </div>
  </main>;
}
