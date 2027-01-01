import { useEffect, useRef, useState } from "react";
import { testCasesApi } from "../api/testCases.js";

const MAX_BYTES = 1024 * 1024;
const fresh = position => ({ position: String(position), input: "", expected_output: "", is_hidden: true });
const messageOf = error => [error.message || "Test case operation failed.", ...(Array.isArray(error.fields) ? error.fields.map(f => f.message || f.field).filter(Boolean) : [])].join(" ");

export default function TestCaseManager({ problem }) {
  const [cases, setCases] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const locking = useRef(false);
  // Prevent transient changes from invalidating an already published task.
  const editable = problem.status === "DRAFT";
  useEffect(() => {
    const c = new AbortController();
    setLoading(true); setError("");
    testCasesApi.list(problem.id, { signal: c.signal }).then(data => {
      if (c.signal.aborted) return;
      if (!Array.isArray(data?.testCases)) throw new Error("Invalid test case list.");
      setCases(data.testCases);
    }).catch(err => { if (!c.signal.aborted) setError(messageOf(err)); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [problem.id, revision]);
  const change = (field, value) => setForm(current => ({ ...current, [field]: value }));
  function start(row) {
    setError(""); setNotice(""); setEditing(row?.id || null);
    const used = new Set(cases.map(c => c.position));
    let position = 2;
    while (used.has(position)) position++;
    setForm(row ? { position: String(row.position), input: row.input, expected_output: row.expected_output, is_hidden: row.is_hidden } : fresh(position));
  }
  async function save(event) {
    event.preventDefault();
    if (!editable || locking.current) return;
    const position = Number(form.position);
    if (!Number.isInteger(position) || position < 2 || position > 2147483647) { setError("Use an integer position of at least 2. Position 1 is reserved for the public sample."); return; }
    if (cases.some(row => row.position === position && row.id !== editing)) { setError("A test case already exists at that position."); return; }
    if ([form.input, form.expected_output].some(v => new TextEncoder().encode(v).byteLength > MAX_BYTES)) { setError("Input and expected output must each be at most 1 MiB."); return; }
    locking.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const payload = { ...form, position };
      if (editing) await testCasesApi.update(editing, payload);
      else await testCasesApi.create(problem.id, payload);
      setForm(null); setEditing(null); setNotice("Test case saved."); setRevision(v => v + 1);
    } catch (err) { setError(messageOf(err)); }
    finally { locking.current = false; setBusy(false); }
  }
  async function remove(row) {
    if (!editable || locking.current || !window.confirm(`Delete test case ${row.position}? Existing evaluation snapshots are retained where supported.`)) return;
    locking.current = true; setBusy(true); setError(""); setNotice("");
    try { await testCasesApi.remove(row.id); setNotice("Test case deleted."); setRevision(v => v + 1); }
    catch (err) { setError(messageOf(err)); }
    finally { locking.current = false; setBusy(false); }
  }
  return <section className="test-case-manager" aria-labelledby="test-cases-heading">
    <div className="section-heading"><div><h3 id="test-cases-heading">Evaluation test cases</h3><p className="muted">A problem needs a public sample at position 1 and at least one hidden evaluation case to publish.</p></div>
      {editable && !loading && !form && <button className="button button-primary" onClick={() => start()}>Add test case</button>}
    </div>
    {!editable && <p className="notice notice-warn">Test cases are read-only while published or archived. Return a published problem to draft before editing.</p>}
    {error && <p className="notice notice-error" role="alert">{error} {!form && <button className="button button-secondary" onClick={() => setRevision(v => v + 1)}>Retry</button>}</p>}
    {notice && <p className="pm-notice" role="status">{notice}</p>}
    {loading ? <p role="status">Loading test cases…</p> : <>
      <div className="case-counts"><span className="count-chip">{cases.length} total</span><span className="count-chip">{cases.filter(c => c.is_hidden).length} hidden</span></div>
      {cases.length === 0 ? <p className="muted">No test cases have been added yet.</p> : <div className="pm-table-wrap"><table className="pm-table case-table"><thead><tr><th>Position</th><th>Visibility</th><th>Input</th><th>Expected output</th><th>Actions</th></tr></thead><tbody>{cases.map(row => <tr key={row.id}><td>{row.position}</td><td>{row.is_hidden ? "Hidden" : "Public"}</td><td><pre>{row.input || "(empty)"}</pre></td><td><pre>{row.expected_output || "(empty)"}</pre></td><td>{row.position === 1 ? <span className="muted">Edit in problem form</span> : editable && <div className="pm-actions"><button className="pm-link-button" disabled={busy || Boolean(form)} onClick={() => start(row)}>Edit case {row.position}</button><button className="pm-link-button pm-danger-text" disabled={busy || Boolean(form)} onClick={() => remove(row)}>Delete case {row.position}</button></div>}</td></tr>)}</tbody></table></div>}
    </>}
    {form && editable && <form className="case-form" onSubmit={save}>
      <h4>{editing ? "Edit test case" : "New evaluation case"}</h4>
      <div className="pm-field-grid"><label className="pm-field">Position<input type="number" min="2" max="2147483647" step="1" required value={form.position} onChange={e => change("position", e.target.value)} disabled={busy} /></label><label className="pm-check"><input type="checkbox" checked={form.is_hidden} onChange={e => change("is_hidden", e.target.checked)} disabled={busy} />Hidden evaluation test</label></div>
      <div className="pm-field-grid"><label className="pm-field">Test input<textarea rows={5} value={form.input} onChange={e => change("input", e.target.value)} disabled={busy} /></label><label className="pm-field">Expected output<textarea rows={5} value={form.expected_output} onChange={e => change("expected_output", e.target.value)} disabled={busy} /></label></div>
      <div className="pm-form-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={() => {setForm(null); setError("");}}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? "Saving…" : "Save test case"}</button></div>
    </form>}
  </section>;
}
