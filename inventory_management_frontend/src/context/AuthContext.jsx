// Signed-in user (with role and permissions). The token stays in localStorage as before;
// the user record is kept alongside it and refreshed from /users/me.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api from "../api";
import { clearSession, currentToken } from "../utils/session";
import { DEMO_FLAG_KEY } from "../utils/demo";

export const AuthContext = createContext({ currentUser: null, loading: false });

const readStoredUser = () => {
  // currentToken() also clears a session whose token has expired.
  if (!currentToken()) {
    localStorage.removeItem("user");
    return null;
  }
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(readStoredUser);
  const [loading, setLoading] = useState(() => Boolean(currentToken()));

  const refresh = useCallback(async () => {
    if (!currentToken()) {
      setCurrentUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get("/users/me");
      const user = res.data?.data || null;
      setCurrentUser(user);
      if (user) localStorage.setItem("user", JSON.stringify(user));
    } catch {
      // A 401 is handled by the api interceptor; other errors keep the stored user.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // `demo` marks a live-demo session: API calls then go to the demo backend (utils/demo.js).
  const login = useCallback((token, user, { demo = false } = {}) => {
    clearSession();
    if (demo) localStorage.setItem(DEMO_FLAG_KEY, "1");
    localStorage.setItem("token", token);
    if (user) localStorage.setItem("user", JSON.stringify(user));
    setCurrentUser(user || null);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setCurrentUser(null);
  }, []);

  const value = useMemo(() => ({ currentUser, loading, login, logout, refresh }), [currentUser, loading, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
