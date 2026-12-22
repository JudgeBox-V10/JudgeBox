export default function ProblemSelector({ problems, value, onChange, disabled = false }) {
  return <label className="field-group" htmlFor="problem-select">
    <span className="field-label">Problem</span>
    <select id="problem-select" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled || problems.length === 0}>
      {problems.length === 0 && <option value="">No problems available</option>}
      {problems.map((problem) => <option value={problem.id} key={problem.id}>{problem.title}</option>)}
    </select>
  </label>;
}
