// CORS configured from the environment.
//   CORS_ORIGINS=https://app.example.com,https://staging.example.com
// When unset, only local development origins are allowed (Vite on 5173 and preview on
// 4173). Requests without an Origin header (curl, server-to-server, health checks) are
// not affected by CORS.

const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const allowedOrigins = () => {
  const configured = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map(o => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return configured.length ? configured : DEV_ORIGINS;
};

const corsOptions = () => {
  const origins = allowedOrigins();
  return {
    origin(origin, callback) {
      if (!origin || origins.includes(origin)) return callback(null, true);
      return callback(null, false); // no CORS headers: the browser blocks the response
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  };
};

module.exports = { corsOptions, allowedOrigins, DEV_ORIGINS };
