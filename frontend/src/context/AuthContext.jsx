import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "../api/auth.js";
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const refresh = useCallback(async () => {
    try { const data = await authApi.me(); setUser(data.user); setSessionError(""); }
    catch (error) { setUser(null); if (error.status && error.status !== 401) setSessionError(error.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const login = useCallback(async credentials => {
    const data = await authApi.login(credentials); setUser(data.user); setSessionError(""); return data.user;
  }, []);
  const register = useCallback(async details => {
    const data = await authApi.register(details); setUser(data.user); setSessionError(""); return data.user;
  }, []);
  const logout = useCallback(async () => {
    await authApi.logout(); setUser(null);
  }, []);
  const value = useMemo(() => ({ user, loading, sessionError, login, register, logout, refresh }), [user, loading, sessionError, login, register, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider.");
  return context;
}
