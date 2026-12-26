// M1: authentication.
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { api, PASSWORD, createUser, bearer } = require('./helpers');

const noSecrets = (body) => {
  const text = JSON.stringify(body);
  expect(text).not.toMatch(/passwordHash/);
  expect(text).not.toMatch(/\$2[aby]\$/); // bcrypt hash
};

describe('login', () => {
  it('returns a token and the user without the password hash', async () => {
    await createUser({ username: 'alice', role: 'staff' });
    const res = await api().post('/api/users/login').send({ username: 'alice', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.data.username).toBe('alice');
    noSecrets(res.body);
  });

  it('rejects a wrong password with the same message as an unknown user', async () => {
    await createUser({ username: 'alice' });
    const wrong = await api().post('/api/users/login').send({ username: 'alice', password: 'nope' });
    const unknown = await api().post('/api/users/login').send({ username: 'nobody', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  it('limits repeated failed logins', async () => {
    await createUser({ username: 'alice' });
    for (let i = 0; i < 10; i += 1) {
      const res = await api().post('/api/users/login').send({ username: 'alice', password: 'bad' });
      expect(res.status).toBe(401);
    }
    const blocked = await api().post('/api/users/login').send({ username: 'alice', password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });
});

describe('protect middleware', () => {
  it('returns the signed-in user from /me without the password hash', async () => {
    const user = await createUser({ username: 'bob', role: 'admin' });
    const res = await api().get('/api/users/me').set(bearer(user));
    expect(res.status).toBe(200);
    expect(res.body.data.username).toBe('bob');
    noSecrets(res.body);
  });

  it('accepts tokens only from the Authorization header', async () => {
    const user = await createUser({ username: 'bob' });
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET);
    expect((await api().get(`/api/users/me?token=${token}`)).status).toBe(401);
    expect((await api().get('/api/users/me').set('x-access-token', token)).status).toBe(401);
    expect((await api().get('/api/users/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });

  it('rejects invalid, expired and orphaned tokens with 401', async () => {
    const user = await createUser({ username: 'bob' });
    const forged = jwt.sign({ id: user._id }, 'some-other-secret');
    const expired = jwt.sign({ id: user._id, exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
    expect((await api().get('/api/users/me').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
    expect((await api().get('/api/users/me').set('Authorization', `Bearer ${expired}`)).status).toBe(401);
    const headers = bearer(user);
    await User.deleteOne({ _id: user._id });
    expect((await api().get('/api/users/me').set(headers)).status).toBe(401);
  });

  it('never leaks password hashes through populated users in sales', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const res = await api().get('/api/sales').set(bearer(owner));
    expect(res.status).toBe(200);
    noSecrets(res.body);
  });
});
