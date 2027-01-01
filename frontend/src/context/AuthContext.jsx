import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "../api/auth.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  const refresh = useCallback(async (signal) => {
    try {
      const data = await authApi.me({ signal });
      if (signal?.aborted) return;
      setUser(data?.user ?? null);
      setSessionError("");
    } catch (error) {
      if (signal?.aborted) return;
      setUser(null);
      setSessionError(error.status === 401 ? "" : error.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    function expire() {
      setUser(null);
      setSessionError("Your session expired. Sign in again to continue.");
    }
    window.addEventListener("judgebox:session-expired", expire);
    return () => window.removeEventListener("judgebox:session-expired", expire);
  }, []);

  const login = useCallback(async (credentials, { signal } = {}) => {
    const data = await authApi.login(credentials, { signal });
    setUser(data.user);
    setSessionError("");
    return data.user;
  }, []);
  const startDemo = useCallback(async (role, { signal } = {}) => {
    const data = await authApi.startDemo(role, { signal });
    setUser(data.user);
    setSessionError("");
    return data.user;
  }, []);
  const register = useCallback(async (details, { signal } = {}) => {
    const data = await authApi.register(details, { signal });
    setUser(data.user);
    setSessionError("");
    return data.user;
  }, []);
  const logout = useCallback(async ({ signal } = {}) => {
    await authApi.logout({ signal });
    setUser(null);
    setSessionError("");
  }, []);

  const value = useMemo(() => ({ user, loading, sessionError, login, startDemo, register, logout, refresh }),
    [user, loading, sessionError, login, startDemo, register, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
