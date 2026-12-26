// First-owner setup.
//
//   OWNER_USERNAME=... OWNER_EMAIL=... OWNER_PASSWORD=... \
//     npm run create-owner -- --db <database-name>
//
// Creates the first owner account. Safety rules:
//   - --db must match the database named in MONGO_URI, so the target is always explicit.
//   - Refuses when any owner already exists (it never changes an existing account).
//   - Refuses when the username or email is already taken.
//   - The password is read from the environment only and is never printed.

const dotenv = require('dotenv');
dotenv.config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');

const MIN_PASSWORD_LENGTH = 12;

const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
};

const fail = (message) => {
  console.error(`create-owner: ${message}`);
  process.exitCode = 1;
};

const main = async () => {
  const { MONGO_URI, OWNER_USERNAME, OWNER_EMAIL, OWNER_PASSWORD } = process.env;
  const expectedDb = argValue('--db');

  if (!MONGO_URI) return fail('MONGO_URI is not set.');
  if (!expectedDb) return fail('pass --db <database-name> to confirm which database to use.');
  if (!OWNER_USERNAME || !OWNER_EMAIL || !OWNER_PASSWORD) {
    return fail('set OWNER_USERNAME, OWNER_EMAIL and OWNER_PASSWORD in the environment.');
  }
  if (OWNER_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    return fail(`OWNER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (!/^\S+@\S+\.\S+$/.test(OWNER_EMAIL)) return fail('OWNER_EMAIL is not a valid email address.');

  // No automatic index or collection creation: the only write is the new user document.
  await mongoose.connect(MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    const dbName = mongoose.connection.name;
    console.log(`Connected to database "${dbName}".`);
    if (dbName !== expectedDb) {
      return fail(`--db "${expectedDb}" does not match the connected database "${dbName}". Nothing was written.`);
    }

    if (await User.exists({ role: 'owner' })) {
      return fail('an owner account already exists. Nothing was written.');
    }
    if (await User.exists({ $or: [{ username: OWNER_USERNAME }, { email: OWNER_EMAIL }] })) {
      return fail('that username or email is already in use. Nothing was written.');
    }

    const passwordHash = await bcrypt.hash(OWNER_PASSWORD, 12);
    const owner = await User.create({
      username: OWNER_USERNAME,
      email: OWNER_EMAIL,
      passwordHash,
      role: 'owner',
      permissions: {},
    });
    console.log(`Owner account "${owner.username}" created.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch(async (err) => {
  fail(err.message);
  await mongoose.disconnect().catch(() => {});
});
