// Signed-in user (with role and permissions). The token stays in localStorage as before;
// the user record is kept alongside it and refreshed from /users/me.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api from "../api";

export const AuthContext = createContext({ currentUser: null, loading: false });

const readStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(readStoredUser);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem("token")));

  const refresh = useCallback(async () => {
    if (!localStorage.getItem("token")) {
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

  const login = useCallback((token, user) => {
    localStorage.setItem("token", token);
    if (user) localStorage.setItem("user", JSON.stringify(user));
    setCurrentUser(user || null);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("userRole");
    setCurrentUser(null);
  }, []);

  const value = useMemo(() => ({ currentUser, loading, login, logout, refresh }), [currentUser, loading, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
