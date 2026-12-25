// M1: user management and owner protection.
const User = require('../models/User');
const { api, bearer, createUser } = require('./helpers');

const userAdminPerms = { userManagement: { view: true, editOthers: true, deleteOthers: true } };

describe('owner protection', () => {
  it('an admin with editOthers cannot modify an owner, but can modify staff', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm', role: 'admin', permissions: userAdminPerms });
    const staff = await createUser({ username: 'stf' });

    const blocked = await api().put(`/api/users/${owner._id}`).set(bearer(admin)).send({ email: 'taken-over@example.test' });
    expect(blocked.status).toBe(403);
    expect((await User.findById(owner._id)).email).toBe('own@example.test');

    const ok = await api().put(`/api/users/${staff._id}`).set(bearer(admin)).send({ email: 'new@example.test' });
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toMatch(/passwordHash/);
  });

  it('an admin cannot change roles or permissions', async () => {
    await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm', role: 'admin', permissions: userAdminPerms });
    const staff = await createUser({ username: 'stf' });
    await api().put(`/api/users/${staff._id}`).set(bearer(admin)).send({ role: 'admin', permissions: { settings: { edit: true } } });
    const after = await User.findById(staff._id).lean();
    expect(after.role).toBe('staff');
    expect(after.permissions?.settings?.edit).not.toBe(true);
  });

  it('no one can be promoted to owner, and an owner cannot be demoted', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const staff = await createUser({ username: 'stf' });
    expect((await api().put(`/api/users/${staff._id}`).set(bearer(owner)).send({ role: 'owner' })).status).toBe(400);
    expect((await api().put(`/api/users/${owner._id}`).set(bearer(owner)).send({ role: 'staff' })).status).toBe(400);
    expect((await User.findById(owner._id)).role).toBe('owner');
    const promoted = await api().put(`/api/users/${staff._id}`).set(bearer(owner)).send({ role: 'admin' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.role).toBe('admin');
  });

  it('owners cannot be deleted, and nobody can delete themselves', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm', role: 'admin', permissions: userAdminPerms });
    expect((await api().delete(`/api/users/${owner._id}`).set(bearer(admin))).status).toBe(400);
    expect((await api().delete(`/api/users/${admin._id}`).set(bearer(admin))).status).toBe(400);
    expect(await User.countDocuments()).toBe(2);
  });
});

describe('registration', () => {
  it('only the owner can register users, never as owner, and new users get no permissions', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm', role: 'admin', permissions: userAdminPerms });

    const byAdmin = await api().post('/api/users/register').set(bearer(admin)).send({ username: 'x', email: 'x@example.test', password: 'Long-enough-1' });
    expect(byAdmin.status).toBe(403);

    const asOwner = await api().post('/api/users/register').set(bearer(owner)).send({ username: 'o2', email: 'o2@example.test', password: 'Long-enough-1', role: 'owner' });
    expect(asOwner.status).toBe(400);

    const ok = await api().post('/api/users/register').set(bearer(owner)).send({ username: 'cashier1', email: 'c1@example.test', password: 'Long-enough-1' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.role).toBe('staff');
    expect(JSON.stringify(ok.body)).not.toMatch(/passwordHash/);
    const stored = await User.findOne({ username: 'cashier1' }).lean();
    expect(stored.permissions?.sales?.create).not.toBe(true);

    const dup = await api().post('/api/users/register').set(bearer(owner)).send({ username: 'cashier1', email: 'other@example.test', password: 'Long-enough-1' });
    expect(dup.status).toBe(400);
  });
});

describe('user management permissions', () => {
  it('users without a permissions object are refused, not crashed', async () => {
    const bare = await createUser({ username: 'bare', role: 'admin' });
    await User.updateOne({ _id: bare._id }, { $unset: { permissions: 1 } });
    const res = await api().get('/api/users').set(bearer(bare));
    expect(res.status).toBe(403);
  });

  it('the user list never contains password hashes', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    await createUser({ username: 'stf' });
    const res = await api().get('/api/users').set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });
});
