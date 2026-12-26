// Every test file gets its own in-memory MongoDB replica set (transactions need one).
// Set MONGOMS_SYSTEM_BINARY to reuse an existing mongod binary instead of downloading.
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-not-for-production';
process.env.TRUST_PROXY_HOPS = '0';

let replSet;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri('inventory_test'));
});

afterEach(async () => {
  const { collections } = mongoose.connection;
  for (const name of Object.keys(collections)) {
    await collections[name].deleteMany({});
  }
  require('../middleware/loginLimiter').reset();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});
