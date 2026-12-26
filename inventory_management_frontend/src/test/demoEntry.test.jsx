// Live demo entry with a demo server configured (VITE_DEMO_API_URL). Modules are loaded after
// the environment is stubbed, because the demo origin is read once at load time.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const DEMO = 'https://demo-api.example.test';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_DEMO_API_URL', `${DEMO}/`);
  vi.stubEnv('VITE_API_URL', 'https://api.example.test');
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('demo session request', () => {
  it('asks the demo server, with no credentials', async () => {
    const { requestDemoSession, DEMO_AVAILABLE } = await import('../utils/demo');
    expect(DEMO_AVAILABLE).toBe(true);
    const client = { post: vi.fn().mockResolvedValue({ data: { token: 't', data: { username: 'demo_visitor', isDemo: true } } }) };
    const session = await requestDemoSession({ client });
    expect(client.post).toHaveBeenCalledWith(`${DEMO}/api/demo/session`, {}, expect.anything());
    expect(JSON.stringify(client.post.mock.calls[0])).not.toMatch(/password|username/i);
    expect(session.token).toBe('t');
  });

  it('refuses a session for an account that is not a demo account', async () => {
    const { requestDemoSession } = await import('../utils/demo');
    const client = { post: vi.fn().mockResolvedValue({ data: { token: 't', data: { username: 'owner', role: 'owner' } } }) };
    await expect(requestDemoSession({ client })).rejects.toThrow(/demo session/);
  });
});

describe('API routing during a demo session', () => {
  it('sends requests to the demo server only while a demo session is active', async () => {
    const { currentApiBase, API_BASE_URL, DEMO_API_BASE_URL } = await import('../api');
    const { clearSession } = await import('../utils/session');
    expect(API_BASE_URL).toBe('https://api.example.test/api');
    expect(DEMO_API_BASE_URL).toBe(`${DEMO}/api`);
    expect(currentApiBase()).toBe(API_BASE_URL);
    localStorage.setItem('demoSession', '1');
    expect(currentApiBase()).toBe(DEMO_API_BASE_URL);
    clearSession();
    expect(localStorage.getItem('demoSession')).toBeNull();
    expect(currentApiBase()).toBe(API_BASE_URL);
  });
});

describe('demo page', () => {
  it('enters the demo with one click and opens the dashboard', async () => {
    const axios = (await import('axios')).default;
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { token: 'demo-token', data: { username: 'demo_visitor', role: 'admin', isDemo: true } } });
    const { AuthContext } = await import('../context/AuthContext');
    const { default: DemoPage } = await import('../components/LandingPage/pages/DemoPage');
    const login = vi.fn();
    render(
      <AuthContext.Provider value={{ currentUser: null, loading: false, login, logout() {}, refresh() {} }}>
        <MemoryRouter initialEntries={['/demo']}>
          <Routes>
            <Route path="/demo" element={<DemoPage />} />
            <Route path="/owner/dashboard/overview" element={<p>dashboard opened</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Enter the live demo/ }));
    await waitFor(() => expect(screen.getByText('dashboard opened')).toBeTruthy());
    expect(axios.post).toHaveBeenCalledWith(`${DEMO}/api/demo/session`, {}, expect.anything());
    expect(login).toHaveBeenCalledWith('demo-token', expect.objectContaining({ isDemo: true }), { demo: true });
  });

  it('shows a clear message when the demo server refuses', async () => {
    const axios = (await import('axios')).default;
    vi.spyOn(axios, 'post').mockRejectedValue({ response: { status: 429, data: {} } });
    const { default: DemoPage } = await import('../components/LandingPage/pages/DemoPage');
    render(<MemoryRouter><DemoPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Enter the live demo/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Too many demo sessions/));
  });
});
