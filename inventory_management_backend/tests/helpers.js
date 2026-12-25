const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Shop = require('../models/Shop');
const UserShop = require('../models/UserShop');

const api = () => request(app);

const PASSWORD = 'Correct-Horse-9';
let passwordHash; // hashing is slow; reuse one hash

const createUser = async ({ username, role = 'staff', permissions = {}, password } = {}) => {
  if (!passwordHash) passwordHash = await bcrypt.hash(PASSWORD, 4);
  return User.create({
    username,
    email: `${username}@example.test`,
    passwordHash: password ? await bcrypt.hash(password, 4) : passwordHash,
    role,
    permissions,
  });
};

const tokenFor = (user) => jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
const bearer = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });

const createShop = (name) => Shop.create({ name, location: `${name} street` });

const assign = (user, shop, role = 'staff') => UserShop.create({ user: user._id, shop: shop._id, role, isActive: true });

const objectId = () => new mongoose.Types.ObjectId().toString();

// Two shops, an owner, an admin and staff assigned to shop A.
const createWorld = async ({ staffPermissions = {} } = {}) => {
  const shopA = await createShop('Shop A');
  const shopB = await createShop('Shop B');
  const owner = await createUser({ username: 'owner1', role: 'owner' });
  const admin = await createUser({ username: 'admin1', role: 'admin' });
  const staff = await createUser({ username: 'staff1', role: 'staff', permissions: staffPermissions });
  await assign(staff, shopA);
  return { shopA, shopB, owner, admin, staff };
};

module.exports = { api, PASSWORD, createUser, tokenFor, bearer, createShop, assign, objectId, createWorld };
