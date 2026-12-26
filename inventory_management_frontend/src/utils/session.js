// Session helpers for the JWT kept in localStorage.

const decodePayload = (token) => {
  const part = String(token).split('.')[1];
  if (!part) return null;
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(padded));
};

// True when the token carries an `exp` claim that has passed. A token we cannot read is
// left for the server to judge (it answers 401, which the api interceptor handles).
export const tokenExpired = (token, now = Date.now()) => {
  if (!token) return false;
  try {
    const payload = decodePayload(token);
    return typeof payload?.exp === 'number' && payload.exp * 1000 <= now;
  } catch {
    return false;
  }
};

export const clearSession = () => {
  ['token', 'user', 'userRole', 'demoSession'].forEach((key) => localStorage.removeItem(key));
};

// The stored token, or null. An expired token is removed together with the stored user.
export const currentToken = () => {
  const token = localStorage.getItem('token');
  if (!token) return null;
  if (tokenExpired(token)) {
    clearSession();
    return null;
  }
  return token;
};
