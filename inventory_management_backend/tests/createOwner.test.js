// M1: first-owner setup script.
const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'create-owner.js');
const PASSWORD = 'A-very-long-owner-password-42';

const run = (args, env = {}) => new Promise((resolve) => {
  const { host, port, name } = mongoose.connection;
  const child = spawn(process.execPath, [SCRIPT, ...args], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      MONGO_URI: `mongodb://${host}:${port}/${name}?directConnection=true`,
      OWNER_USERNAME: 'firstowner',
      OWNER_EMAIL: 'owner@example.test',
      OWNER_PASSWORD: PASSWORD,
      ...env,
    },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => resolve({ code, out }));
});

describe('create-owner script', () => {
  it('creates the first owner without printing the password', async () => {
    const { code, out } = await run(['--db', mongoose.connection.name]);
    expect(code).toBe(0);
    expect(out).toMatch(/Owner account "firstowner" created/);
    expect(out).not.toContain(PASSWORD);
    const owner = await User.findOne({ username: 'firstowner' });
    expect(owner.role).toBe('owner');
    expect(await bcrypt.compare(PASSWORD, owner.passwordHash)).toBe(true);
  });

  it('refuses when an owner already exists', async () => {
    await User.create({ username: 'existing', email: 'e@example.test', passwordHash: 'x', role: 'owner' });
    const { code, out } = await run(['--db', mongoose.connection.name]);
    expect(code).toBe(1);
    expect(out).toMatch(/owner account already exists/);
    expect(await User.countDocuments()).toBe(1);
  });

  it('refuses without --db or with the wrong database', async () => {
    const missing = await run([]);
    expect(missing.code).toBe(1);
    expect(missing.out).toMatch(/--db/);
    const wrong = await run(['--db', 'production']);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toMatch(/does not match/);
    expect(await User.countDocuments()).toBe(0);
  });

  it('refuses a short password', async () => {
    const { code, out } = await run(['--db', mongoose.connection.name], { OWNER_PASSWORD: 'short' });
    expect(code).toBe(1);
    expect(out).toMatch(/at least 12 characters/);
    expect(await User.countDocuments()).toBe(0);
  });
});
