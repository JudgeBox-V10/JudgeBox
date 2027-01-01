import { useEffect, useRef, useState } from 'react';
import { problemsApi } from '../api/problems.js';
import './problem-management.css';
import TestCaseManager from './TestCaseManager.jsx';
import { instructorApi } from '../api/instructor.js';

const EMPTY_FORM = {
  title: '', description: '', difficulty: 'Easy', inputSpecification: '', outputSpecification: '', constraints: '',
  timeLimitMs: '5000', memoryLimitBytes: '134217728', sampleInput: '', sampleOutput: '',
};
const STATUS_LABELS = { DRAFT: 'Draft', PUBLISHED: 'Published', ARCHIVED: 'Archived' };
const dateLabel = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Not available';

function StatusBadge({ status }) {
  return <span className={`problem-status status-${String(status).toLowerCase()}`}>{STATUS_LABELS[status] || status}</span>;
}

function ProblemDetails({ problem, management, onBack, onEdit, onStatus, busy, message, statusError, initialCases }) {
  const [showCases, setShowCases] = useState(initialCases);
  return <section className="pm-panel pm-details">
    <div className="pm-heading-row"><button className="pm-link-button" onClick={onBack}>← Back to {management ? 'problems' : 'published problems'}</button>{management && <StatusBadge status={problem.status} />}</div>
    <div className="pm-title-row"><div><span className={`pm-difficulty difficulty-${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span><h2>{problem.title}</h2></div>{management && <div className="pm-actions">{problem.status !== 'ARCHIVED' && <button className="pm-button pm-secondary" onClick={onEdit}>Edit problem</button>}{problem.status === 'DRAFT' && <button className="pm-button pm-primary" disabled={busy} onClick={() => onStatus('PUBLISHED')}>Publish</button>}{problem.status === 'PUBLISHED' && <button className="pm-button pm-secondary" disabled={busy} onClick={() => onStatus('DRAFT')}>Return to draft</button>}{problem.status !== 'ARCHIVED' && <button className="pm-button pm-danger" disabled={busy} onClick={() => onStatus('ARCHIVED')}>Archive</button>}</div>}</div>
    {message && <p className={statusError ? "pm-error" : "pm-notice"} role={statusError ? "alert" : "status"}>{message}</p>}
    <p className="pm-description">{problem.description || 'No description has been added yet.'}</p>
    <div className="pm-spec-grid"><section><h3>Input specification</h3><p>{problem.inputSpecification || 'Not specified.'}</p></section><section><h3>Output specification</h3><p>{problem.outputSpecification || 'Not specified.'}</p></section><section><h3>Constraints</h3><p>{problem.constraints || 'Not specified.'}</p></section></div>
    <div className="pm-limit-row"><span>Wall time<strong>{problem.timeLimitMs} ms</strong></span><span>Memory<strong>{(problem.memoryLimitBytes / (1024 * 1024)).toLocaleString()} MiB</strong></span><span>Updated<strong>{dateLabel(problem.updatedAt)}</strong></span></div>
    {problem.sample && <section className="pm-sample"><h3>Public sample</h3><div className="pm-sample-grid"><div><h4>Input</h4><pre>{problem.sample.input}</pre></div><div><h4>Expected output</h4><pre>{problem.sample.output}</pre></div></div></section>}
    {management && <div className="pm-testcases"><button className="button button-secondary" aria-expanded={showCases} onClick={() => setShowCases(v => !v)}>{showCases ? "Hide test cases" : "Manage test cases"}</button>{showCases && <TestCaseManager key={problem.id + problem.status} problem={problem} />}</div>}
  </section>;
}

function ProblemEditor({ problemId, onCancel, onSaved, onManageTests }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [hasSample, setHasSample] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState(problemId || null);
  const [loading, setLoading] = useState(Boolean(problemId));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!problemId) return undefined;
    const controller = new AbortController();
    problemsApi.get(problemId, { management: true, signal: controller.signal }).then(({ problem }) => {
      setForm({ title: problem.title, description: problem.description, difficulty: problem.difficulty,
        inputSpecification: problem.inputSpecification, outputSpecification: problem.outputSpecification,
        constraints: problem.constraints, timeLimitMs: String(problem.timeLimitMs), memoryLimitBytes: String(problem.memoryLimitBytes),
        sampleInput: problem.sample?.input ?? '', sampleOutput: problem.sample?.output ?? '' });
      setHasSample(Boolean(problem.sample));
      setError('');
    }).catch((requestError) => { if (!controller.signal.aborted) setError(requestError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [problemId, attempt]);

  function setField(name, value) { setForm((current) => ({ ...current, [name]: value })); }
  async function save(publish, manageTests = false) {
    if (busyRef.current) return;
    setError('');
    if (!form.title.trim()) { setError('Enter a problem title before saving.'); return; }
    if (publish) {
      const missing = ['description', 'inputSpecification', 'outputSpecification', 'constraints'].filter((key) => !form[key].trim());
      if (missing.length) { setError('Add the description, input specification, output specification, and constraints before publishing.'); return; }
      if (!window.confirm('Publish this problem? Students will be able to view it. The server will also check for a hidden evaluation test case.')) return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const payload = { ...form, timeLimitMs: Number(form.timeLimitMs), memoryLimitBytes: Number(form.memoryLimitBytes) };
      if (!hasSample) { delete payload.sampleInput; delete payload.sampleOutput; }
      const response = savedId
        ? await problemsApi.update(savedId, payload)
        : await problemsApi.create(payload);
      const problem = response.problem;
      setSavedId(problem.id);
      if (publish) {
        await problemsApi.changeStatus(problem.id, 'PUBLISHED');
        onSaved('Problem published.');
      } else {
        if (manageTests) onManageTests(problem.id);
        else onSaved(savedId ? 'Problem changes saved.' : 'Draft saved.');
      }
    } catch (requestError) {
      const fieldMessage = Array.isArray(requestError.fields) ? requestError.fields.map((item) => `${item.field}: ${item.message}`).join(' ') : '';
      setError([requestError.message || 'Problem could not be saved.', fieldMessage].filter(Boolean).join(' '));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (loading) return <div className="pm-state" role="status">Loading problem details…</div>;
  if (error && problemId && !form.title) return <div className="pm-state"><p className="pm-error" role="alert">{error}</p><button className="pm-button pm-secondary" onClick={() => { setLoading(true); setAttempt((n) => n + 1); }}>Retry</button> <button className="pm-button pm-secondary" onClick={onCancel}>Back</button></div>;

  return <form className="pm-panel pm-form" onSubmit={(event) => { event.preventDefault(); save(false); }}>
    <div className="pm-heading-row"><button type="button" className="pm-link-button" disabled={busy} onClick={onCancel}>← Back</button><span className="pm-form-status">{problemId ? 'Editing problem' : 'New draft'}</span></div>
    <h2>{problemId ? 'Edit programming problem' : 'Create a programming problem'}</h2>
    {error && <p className="pm-error" role="alert">{error}</p>}
    <label className="pm-field">Problem title <span aria-hidden="true">*</span><input value={form.title} maxLength={120} onChange={(event) => setField('title', event.target.value)} required /></label>
    <label className="pm-field">Description<textarea value={form.description} maxLength={10000} rows={5} onChange={(event) => setField('description', event.target.value)} /></label>
    <div className="pm-field-grid"><label className="pm-field">Difficulty<select value={form.difficulty} onChange={(event) => setField('difficulty', event.target.value)}><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label className="pm-field">Wall time limit (ms)<input type="number" min="10" max="5000" step="1" value={form.timeLimitMs} onChange={(event) => setField('timeLimitMs', event.target.value)} required /><small>Supported range: 10–5000 ms.</small></label><label className="pm-field">Memory limit (MiB)<input type="number" min="1" max="128" step="1" value={Number(form.memoryLimitBytes) / (1024 * 1024)} onChange={(event) => setField('memoryLimitBytes', String(Number(event.target.value) * 1024 * 1024))} required /><small>Whole MiB values from 1–128.</small></label></div>
    <label className="pm-field">Input specification<textarea value={form.inputSpecification} maxLength={10000} rows={3} onChange={(event) => setField('inputSpecification', event.target.value)} /></label>
    <label className="pm-field">Output specification<textarea value={form.outputSpecification} maxLength={10000} rows={3} onChange={(event) => setField('outputSpecification', event.target.value)} /></label>
    <label className="pm-field">Constraints<textarea value={form.constraints} maxLength={10000} rows={3} onChange={(event) => setField('constraints', event.target.value)} /></label>
    <fieldset className="pm-sample-fieldset"><legend>Public sample example</legend><label className="pm-check"><input type="checkbox" checked={hasSample} disabled={busy || Boolean(problemId && hasSample)} onChange={(event) => setHasSample(event.target.checked)} /> Include a public sample case</label>{problemId && hasSample && <p className="pm-hint">The existing sample is kept for history and can be updated here.</p>}{hasSample && <div className="pm-field-grid"><label className="pm-field">Sample input<textarea value={form.sampleInput} maxLength={1048576} rows={5} onChange={(event) => setField('sampleInput', event.target.value)} /></label><label className="pm-field">Sample expected output<textarea value={form.sampleOutput} maxLength={1048576} rows={5} onChange={(event) => setField('sampleOutput', event.target.value)} /></label></div>}</fieldset>
    <p className="pm-hint">Save your draft, open it from the problem list and choose Manage test cases before publishing.</p><div className="pm-form-actions"><button type="button" className="pm-button pm-secondary" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save draft'}</button><button type="button" className="pm-button pm-secondary" disabled={busy} onClick={() => save(false, true)}>Save and add test cases</button><button type="button" className="pm-button pm-primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Saving…' : 'Save and publish'}</button></div>
  </form>;
}

function InstructorDashboard({ onCreate, onOpen, onEdit, onMessage }) {
  const [problems, setProblems] = useState([]);
  const [status, setStatus] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    problemsApi.list({ management: true, status, difficulty }, { signal: controller.signal }).then(({ problems: rows }) => {
      setProblems(Array.isArray(rows) ? rows : []);
      setError('');
    }).catch((requestError) => { if (!controller.signal.aborted) setError(requestError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [status, difficulty, attempt]);

  async function loadStarters() {
    if (seeding) return;
    setSeeding(true); setError('');
    try {
      const response = await instructorApi.loadStarters();
      onMessage(response.added ? `${response.added} beginner problems published with public and hidden tests.` : 'Starter problems already exist. Existing edits were preserved.');
      setStatus(''); setDifficulty(''); setLoading(true); setAttempt(n => n+1);
    } catch (err) { setError(err.message); }
    finally { setSeeding(false); }
  }

  async function archive(problem) {
    if (!window.confirm(`Archive “${problem.title}”? Students will no longer see it. Existing submissions will be preserved.`)) return;
    setBusyId(problem.id);
    try { await problemsApi.changeStatus(problem.id, 'ARCHIVED'); onMessage('Problem archived. Historical submissions remain available.'); setLoading(true); setAttempt((n) => n + 1); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusyId(''); }
  }

  return <section className="pm-dashboard">
    <div className="pm-dashboard-heading"><div><p className="pm-kicker">INSTRUCTOR WORKSPACE</p><h2>Programming problems</h2><p className="pm-subtitle">Create drafts, prepare test cases, and publish problems for students.</p></div><div className="pm-actions"><button className="pm-button pm-secondary" disabled={seeding} onClick={loadStarters}>{seeding ? "Loading starter problems…" : "Load starter problems"}</button><button className="pm-button pm-primary" onClick={onCreate}>＋ Create problem</button></div></div>
    <section className="pm-workflow"><div><strong>1. Create a draft</strong><p>Add the statement and sample.</p></div><div><strong>2. Add test cases</strong><p>Include hidden evaluation tests.</p></div><div><strong>3. Publish</strong><p>Make the problem available for submission.</p></div></section>
    <div className="pm-filter-row"><label>Status<select value={status} onChange={(event) => { setLoading(true); setStatus(event.target.value); }}><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></select></label><label>Difficulty<select value={difficulty} onChange={(event) => { setLoading(true); setDifficulty(event.target.value); }}><option value="">All difficulty levels</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label></div>
    {error && <div className="pm-error-box" role="alert"><span>{error}</span><button className="pm-button pm-secondary" onClick={() => { setLoading(true); setAttempt((n) => n + 1); }}>Try again</button></div>}
    {loading ? <div className="pm-state" role="status">Loading your problems…</div> : !error && problems.length === 0 ? <div className="pm-empty"><h3>No problems match these filters</h3><p>Create a draft or adjust the filters to see more problems.</p><button className="pm-button pm-secondary" onClick={onCreate}>Create a problem</button></div> : !error && <div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Problem</th><th>Difficulty</th><th>Status</th><th>Last updated</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{problems.map((problem) => <tr key={problem.id}><td><button className="pm-title-button" onClick={() => onOpen(problem.id)}>{problem.title}</button><span className="pm-slug">{problem.slug}</span></td><td><span className={`pm-difficulty difficulty-${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span></td><td><StatusBadge status={problem.status} /></td><td>{dateLabel(problem.updatedAt)}</td><td><div className="pm-actions"><button className="pm-link-button" onClick={() => onOpen(problem.id)}>View</button><button className="pm-link-button" onClick={() => onOpen(problem.id, true)}>Test cases</button>{problem.status !== 'ARCHIVED' && <button className="pm-link-button" onClick={() => onEdit(problem.id)}>Edit</button>}{problem.status !== 'ARCHIVED' && <button className="pm-link-button pm-danger-text" disabled={busyId === problem.id} onClick={() => archive(problem)}>{busyId === problem.id ? 'Archiving…' : 'Archive'}</button>}</div></td></tr>)}</tbody></table></div>}
  </section>;
}

function StudentProblemBrowser({ onOpen }) {
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    problemsApi.list({}, { signal: controller.signal }).then(({ problems: rows }) => setProblems(Array.isArray(rows) ? rows : []))
      .catch((requestError) => { if (!controller.signal.aborted) setError(requestError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);
  return <section className="pm-dashboard"><div><p className="pm-kicker">STUDENT WORKSPACE</p><h2>Published problems</h2><p className="pm-subtitle">Choose a problem to review its statement and public sample.</p></div>{loading ? <div className="pm-state" role="status">Loading published problems…</div> : error ? <div className="pm-error-box" role="alert">{error}<button className="pm-button pm-secondary" onClick={() => { setLoading(true); setAttempt((n) => n + 1); }}>Try again</button></div> : problems.length === 0 ? <div className="pm-empty"><h3>No published problems yet</h3><p>Published problems will appear here.</p></div> : <div className="pm-student-grid">{problems.map((problem) => <article className="pm-student-card" key={problem.id}><div className="pm-title-row"><span className={`pm-difficulty difficulty-${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span><span>{problem.timeLimitMs} ms</span></div><h3>{problem.title}</h3><p>{problem.description}</p>{problem.sample && <div className="pm-sample-inline"><span>Sample</span><code>{problem.sample.input || '(empty)'} → {problem.sample.output || '(empty)'}</code></div>}<button className="pm-button pm-secondary" onClick={() => onOpen(problem.id)}>View problem</button></article>)}</div>}</section>;
}

export default function ProblemManagement({ role, initialCreate = false }) {
  const [screen, setScreen] = useState(initialCreate ? 'create' : 'list');
  const [initialCases, setInitialCases] = useState(false);
  const [problemId, setProblemId] = useState(null);
  const [problem, setProblem] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const instructor = role === 'instructor';
  function showList(notice = '') { setScreen('list'); setProblemId(null); setProblem(null); setMessage(notice); }
  async function openDetails(id, cases = false) {
    setInitialCases(cases);
    setProblemId(id); setScreen('details'); setProblem(null); setMessage('');
    try { const data = await problemsApi.get(id, { management: instructor }); setProblem(data.problem); }
    catch (error) { setMessage(error.message); }
  }
  async function changeStatus(status) {
    if (!problem) return;
    const question = status === 'ARCHIVED'
      ? `Archive “${problem.title}”? Historical submissions will be preserved.`
      : status === 'PUBLISHED'
        ? `Publish “${problem.title}”? Students will be able to view it.`
        : `Return “${problem.title}” to draft? Students will no longer be able to view it.`;
    if (!window.confirm(question)) return;
    setBusy(true); setMessage(''); setStatusError(false);
    try { const response = await problemsApi.changeStatus(problem.id, status); setProblem(response.problem); setMessage(status === 'ARCHIVED' ? 'Problem archived; historical submissions are preserved.' : status === 'PUBLISHED' ? 'Problem published.' : 'Problem returned to draft. Students can no longer view it.'); }
    catch (error) { setStatusError(true); setMessage(error.message); }
    finally { setBusy(false); }
  }

  if (screen === 'create' || screen === 'edit') return <ProblemEditor key={`${screen}-${problemId || 'new'}`} problemId={screen === 'edit' ? problemId : null} onCancel={() => showList()} onSaved={(notice) => showList(notice)} onManageTests={id => openDetails(id, true)} />;
  if (screen === 'details') return problem ? <ProblemDetails problem={problem} management={instructor} onBack={() => showList()} onEdit={() => setScreen('edit')} onStatus={changeStatus} busy={busy} message={message} statusError={statusError} initialCases={initialCases} />
    : <div className="pm-state">{message ? <><p className="pm-error" role="alert">{message}</p><button className="pm-button pm-secondary" onClick={() => showList()}>Back</button></> : 'Loading problem…'}</div>;
  if (!instructor) return <StudentProblemBrowser onOpen={openDetails} />;
  return <><InstructorDashboard onCreate={() => { setProblemId(null); setScreen('create'); }} onOpen={openDetails} onEdit={(id) => { setProblemId(id); setScreen('edit'); }} onMessage={setMessage} />{message && <p className="pm-toast" role="status">{message}</p>}</>;
}
