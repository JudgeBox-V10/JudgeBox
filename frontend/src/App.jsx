import { useEffect, useState } from "react";
import ProblemManagement from "./components/ProblemManagement.jsx";

const API = import.meta.env.VITE_API_URL || "";

export default function App() {
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/auth/me`, { credentials: "include" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((data) => setUser(data?.user ?? null))
      .catch(() => setUser(null));
  }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");

    const endpoint = mode === "register" ? "register" : "login";
    const body = mode === "register"
      ? { name, email, password }
      : { email, password };

    try {
      const response = await fetch(`${API}/api/auth/${endpoint}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.error?.message || "Request failed.");
        return;
      }

      setUser(data.user);
      setPassword("");
    } catch {
      setMessage("Cannot reach the authentication service.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      const response = await fetch(`${API}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    });

    if (response.ok) {
      setUser(null);
    } else {
      setMessage("Logout could not be confirmed. Please try again.");
    }
    } catch {
      setMessage("Cannot reach the authentication service.");
    }
  }

  if (user) {
    return (
      <div className="workspace-shell">
        <header className="workspace-header"><div className="workspace-brand"><span className="workspace-mark" aria-hidden="true">J</span><span>JudgeBox</span></div><div className="workspace-account"><span>{user.name}<small>{user.role === "instructor" ? "Instructor" : "Student"}</small></span><button className="workspace-button workspace-quiet" onClick={logout}>Log out</button></div></header>
        {message && <p className="workspace-alert" role="alert">{message}</p>}
        <main className="workspace-main"><ProblemManagement role={user.role} /></main>
        <footer className="workspace-footer">JudgeBox · Programming problem workspace</footer>
      </div>
    );
  }

  return (
    <main>
      <h1>{mode === "register" ? "Create account" : "Log in"}</h1>

      <form onSubmit={submit}>
        {mode === "register" && (
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={80}
              autoComplete="name"
            />
          </label>
        )}

        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
            autoComplete="email"
          />
        </label>

        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={mode === "register" ? 12 : 1}
            autoComplete={
              mode === "register" ? "new-password" : "current-password"
            }
          />
        </label>

        <button disabled={busy}>
          {busy
            ? "Please wait…"
            : mode === "register"
              ? "Register"
              : "Log in"}
        </button>
      </form>

      {message && <p role="alert">{message}</p>}

      <button
        type="button"
        onClick={() => {
          setMessage("");
          setMode(mode === "register" ? "login" : "register");
        }}
      >
        {mode === "register"
          ? "I already have an account"
          : "Create an account"}
      </button>
    </main>
  );
}
