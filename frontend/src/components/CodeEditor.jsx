import { MAX_SOURCE_BYTES, sourceByteLength } from "../utils/validation.js";

export const STARTER_CODE = `#include <iostream>\nusing namespace std;\n\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b << '\\n';\n    return 0;\n}\n`;

export default function CodeEditor({ value, onChange, disabled = false }) {
  const bytes = sourceByteLength(value);
  const overLimit = bytes > MAX_SOURCE_BYTES;
  return <section className="editor-card" aria-labelledby="editor-heading">
    <div className="editor-toolbar"><div><span className="editor-language-dot" aria-hidden="true" /><h2 id="editor-heading">Your solution</h2></div><span className="language-tag">C++17</span></div>
    <label className="sr-only" htmlFor="source-code">C++ source code</label>
    <textarea id="source-code" className="code-input" spellCheck="false" autoCapitalize="off" autoCorrect="off" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} aria-describedby="source-size" aria-invalid={overLimit} />
    <div className={`editor-footer${overLimit ? " text-danger" : ""}`} id="source-size"><span>Plain text editor · C++17</span><span>{bytes.toLocaleString()} / {MAX_SOURCE_BYTES.toLocaleString()} bytes</span></div>
  </section>;
}
