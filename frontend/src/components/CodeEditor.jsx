import { useRef } from "react";
import { MAX_SOURCE_BYTES, sourceByteLength } from "../utils/validation.js";

export const STARTER_CODE = `#include <iostream>
using namespace std;

int main() {
    // Write your solution here.
    return 0;
}
`;

export default function CodeEditor({ value, onChange, disabled = false }) {
  const bytes = sourceByteLength(value);
  const overLimit = bytes > MAX_SOURCE_BYTES;
  const input = useRef(null);
  const gutter = useRef(null);
  function insertIndent(event) {
    // Keep Tab available for normal keyboard focus navigation.
    if (event.key !== "]" || !event.ctrlKey) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    onChange(value.slice(0, selectionStart) + "    " + value.slice(selectionEnd));
    requestAnimationFrame(() => input.current?.setSelectionRange(selectionStart + 4, selectionStart + 4));
  }
  return <section className="editor-card" aria-labelledby="editor-heading">
    <div className="editor-toolbar"><div><span className="editor-language-dot" aria-hidden="true" /><h2 id="editor-heading">solution.cpp</h2></div><span className="language-tag">C++17</span></div>
    <label className="sr-only" htmlFor="source-code">C++ source code</label>
    <div className="editor-surface">
      <div className="editor-gutter" ref={gutter} aria-hidden="true">{value.split("\n").map((_, index) => <div key={index}>{index + 1}</div>)}</div>
      <textarea id="source-code" ref={input} className="code-input" wrap="off" spellCheck="false" autoCapitalize="off" autoCorrect="off" value={value} onKeyDown={insertIndent} onScroll={event => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop; }} onChange={event => onChange(event.target.value)} disabled={disabled} aria-describedby="source-size" aria-invalid={overLimit} />
    </div>
    <div className={`editor-footer${overLimit ? " text-danger" : ""}`} id="source-size"><span>Ctrl+] to indent · {value.split("\n").length} lines</span><span>{bytes.toLocaleString()} / {MAX_SOURCE_BYTES.toLocaleString()} bytes</span></div>
  </section>;
}
