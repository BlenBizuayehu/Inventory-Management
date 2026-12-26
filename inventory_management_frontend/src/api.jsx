// src/api.jsx
import axios from "axios";
import { clearSession, currentToken } from "./utils/session";
import { DEMO_API_ORIGIN, isDemoSession } from "./utils/demo";

// The backend origin comes from VITE_API_URL (e.g. https://your-api.onrender.com), set at build
// time. Without it, development uses the local backend.
const fallbackOrigin = import.meta.env.DEV ? "http://localhost:5000" : "";
const origin = String(import.meta.env.VITE_API_URL || fallbackOrigin).replace(/\/+$/, "").replace(/\/api$/, "");
if (!origin && !import.meta.env.DEV) {
  console.error("VITE_API_URL is not set: API requests will go to this site's own origin.");
}

// Base for files served by the backend (uploaded images): `${ASSET_BASE_URL}/uploads/...`.
export const ASSET_BASE_URL = origin;
export const API_BASE_URL = `${origin}/api`;
// During a live-demo session every request goes to the separate demo backend (utils/demo.js).
export const DEMO_API_BASE_URL = DEMO_API_ORIGIN ? `${DEMO_API_ORIGIN}/api` : "";
export const currentApiBase = () => (isDemoSession() ? DEMO_API_BASE_URL : API_BASE_URL);

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor to add auth token
api.interceptors.request.use((config) => {
  config.baseURL = currentApiBase();
  // An expired token is dropped here rather than sent.
  const token = currentToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor to handle 401 Unauthorized errors globally
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const originalRequest = error.config;

    // Only redirect to login if 401 is NOT from the login endpoint
    if (
      error.response &&
      error.response.status === 401 &&
      !originalRequest.url.includes("/users/login")
    ) {
      const wasDemo = isDemoSession();
      clearSession();
      window.location.href = wasDemo ? "/demo?ended=1" : "/login";
    }

    return Promise.reject(error);
  }
);

// The most useful message from an API error, for showing to the user.
export const errorMessage = (err, fallback = "Something went wrong. Please try again.") =>
  err?.response?.data?.error || err?.response?.data?.message || err?.message || fallback;

export default api;
