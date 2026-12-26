// Live demo access.
//
// The demo is a separate deployment of the backend (DEMO_MODE=true, its own demo database).
// Its address is the only setting, given at build time:
//   VITE_DEMO_API_URL  origin of the demo backend, e.g. https://inventory-demo-api.example.com
// No username or password is involved: "Enter the live demo" asks the demo backend for a
// short-lived session (POST /api/demo/session). While a demo session is active every API call
// goes to the demo backend, so the demo can never reach the real database.
// When VITE_DEMO_API_URL is not set, the demo page explains that the demo is not available.
import axios from 'axios';

const env = import.meta.env || {};

const cleanOrigin = (value) => String(value || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');

export const DEMO_API_ORIGIN = cleanOrigin(env.VITE_DEMO_API_URL);
export const DEMO_AVAILABLE = Boolean(DEMO_API_ORIGIN);
export const DEMO_FLAG_KEY = 'demoSession';

// True while the signed-in session is a demo session.
export const isDemoSession = () => {
  try {
    return DEMO_AVAILABLE && localStorage.getItem(DEMO_FLAG_KEY) === '1';
  } catch {
    return false;
  }
};

export const isDemoUser = (user) => Boolean(user?.isDemo);

// Asks the demo backend for a demo session. Resolves to { token, user }.
export const requestDemoSession = async ({ client = axios } = {}) => {
  if (!DEMO_AVAILABLE) throw new Error('The live demo is not available yet.');
  const res = await client.post(`${DEMO_API_ORIGIN}/api/demo/session`, {}, { headers: { 'Content-Type': 'application/json' } });
  const token = res.data?.token;
  const user = res.data?.data;
  if (!token || !user?.isDemo) throw new Error('The demo server did not return a demo session.');
  return { token, user };
};
